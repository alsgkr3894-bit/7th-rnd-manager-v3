'use client';
import { useEffect, useRef, useState } from 'react';
import { initDB } from '@/lib/db';
import { readSpreadsheetFromBuffer, computeBufferHash } from '@/lib/excel';
import { showToast } from '@/components/Toast';
import { logShipmentUpload } from '@/lib/change-log';
import { UPLOAD_EXT, UPLOAD_MAX_MB, checkFileExt, checkFileSize } from '@/lib/upload-policy';
import {
  parseShipmentRows,
  filterTargetRows,
  aggregateShipmentRows,
  getShipmentFiles,
  getShipmentRowsByFileId,
  getShipmentFilesByHash,
  getManagedProducts,
  saveShipmentUpload,
  deleteShipmentFile,
  seedManagedProductsIfEmpty,
  onManagedProductsChange,
} from './index.js';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import { decideSameHashUpload, planSameMonthReplace } from './replace-plan';
import { buildShipmentUploadErrorMessage } from './parse.js';
import { describeShipmentMonthCoverage } from './target-match.js';

/**
 * useJetteShipment — 출고량 페이지 hook
 */
export function useJetteShipment() {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState([]);
  const [selectedYM, setSelectedYM] = useState(null); // { year, month }
  const [managedProducts, setManagedProducts] = useState([]);
  const [aggRows, setAggRows] = useState([]);
  // 선택 월의 대상/원본 행 수와, 업로드 당시 대상만 보관한 파일 안내
  const [monthInfo, setMonthInfo] = useState(null);
  const mountedRef = useRef(true);
  const { showConfirm, confirmElement } = useConfirmDialog();

  useEffect(() => {
    mountedRef.current = true;

    (async () => {
      try {
        await initDB();
        await seedManagedProductsIfEmpty();
        await refreshFiles(true);
        const products = await getManagedProducts();
        if (!mountedRef.current) return;
        setManagedProducts(products);
        setReady(true);
      } catch (err) {
        if (!mountedRef.current) return;
        console.error('[jette-shipment] 초기 로드 실패:', err);
        showToast('DB 초기화 실패', 'error');
      }
    })();

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 다른 화면(대상 제품 관리·가격비교)에서 분류를 바꾸면 즉시 재집계
  useEffect(
    () =>
      onManagedProductsChange(() => {
        getManagedProducts()
          .then(products => {
            if (mountedRef.current) setManagedProducts(products);
          })
          .catch(() => {});
      }),
    []
  );

  async function refreshFiles(autoSelect = false) {
    const all = await getShipmentFiles();
    if (!mountedRef.current) return all;
    setFiles(all);
    if (autoSelect) {
      setSelectedYM(all.length > 0 ? { year: all[0].year, month: all[0].month } : null);
    }
    return all;
  }

  // 선택 (year, month) → 같은 월의 모든 파일 rows 합쳐서, 지금 대상 목록으로 거른 뒤 집계
  // 부가세포함가는 그 달 출고 행의 합계÷수량(aggregate의 actualUnitPrice)
  useEffect(() => {
    let alive = true;

    (async () => {
      if (!selectedYM) {
        setAggRows([]);
        setMonthInfo(null);
        return;
      }
      try {
        const sameMonth = files.filter(
          f => f.year === selectedYM.year && f.month === selectedYM.month
        );
        const all = [];
        for (const f of sameMonth) {
          const rs = await getShipmentRowsByFileId(f.id);
          all.push(...rs);
        }
        const targetRows = filterTargetRows(all, managedProducts);
        if (alive && mountedRef.current) {
          setAggRows(aggregateShipmentRows(targetRows, managedProducts));
          setMonthInfo({
            targetRows: targetRows.length,
            sourceRows: all.length,
            ...describeShipmentMonthCoverage(sameMonth, managedProducts),
          });
        }
      } catch (err) {
        // DB 읽기 실패가 unhandled rejection으로 새어 집계 테이블이 멈추지 않도록 방어.
        console.error('[jette-shipment] 집계 실패:', err);
        if (alive && mountedRef.current) {
          setAggRows([]);
          setMonthInfo(null);
        }
      }
    })();

    return () => {
      alive = false;
    };
  }, [selectedYM, files, managedProducts]);

  /**
   * @param {File} file
   * @param {{ year: number, month: number }} period
   */
  async function handleFile(file, period) {
    if (!file) return;
    const extErr = checkFileExt(file, UPLOAD_EXT.excelOrCsv);
    if (extErr) {
      showToast(extErr, 'error');
      return;
    }
    const sizeErr = checkFileSize(file, UPLOAD_MAX_MB.jette);
    if (sizeErr) {
      showToast(sizeErr, 'error');
      return;
    }
    if (!period?.year || !period?.month) {
      showToast('년도/월을 선택하세요', 'error');
      return;
    }
    setBusy(true);
    try {
      // 파일을 한 번만 읽어 파싱·해시에 공유(이전엔 readSpreadsheetFile + computeFileHash가
      // 각각 파일 전체를 읽어 30MB 파일을 두 번 읽었다).
      const buffer = await file.arrayBuffer();
      const parsed = await readSpreadsheetFromBuffer(buffer, file.name);
      const fileHash = await computeBufferHash(buffer);

      const { ok, success, failed, error } = parseShipmentRows(parsed.headers, parsed.rows);
      if (!ok) {
        showToast(error || '파일을 파싱할 수 없습니다. 형식을 확인해주세요.', 'error');
        return;
      }
      if (failed.length > 0) {
        await showConfirm({
          title: '출고량 업로드 중단',
          message: buildShipmentUploadErrorMessage(failed),
          confirmLabel: '확인',
          cancelLabel: '닫기',
        });
        return;
      }
      if (success.length === 0) {
        showToast('저장할 행이 없습니다', 'error');
        return;
      }

      // 원본 행은 대상 여부와 상관없이 전부 저장한다. 대상 거르기는 읽을 때 한다.
      const targetRows = filterTargetRows(success, managedProducts);

      // 같은 파일 재업로드는 막는다. 단 같은 달에 "업로드 당시 대상만" 보관된 그 파일을
      // 원본 전체로 다시 저장하는 경우만 확인 후 교체한다.
      const sameHash = await getShipmentFilesByHash(fileHash);
      const sameHashDecision = decideSameHashUpload(sameHash, period);
      const canRestoreRaw = sameHashDecision === 'restore-raw';
      if (sameHashDecision === 'blocked') {
        showToast('같은 내용의 파일이 이미 업로드됐어요', 'error');
        return;
      }

      const now = new Date();
      const meta = {
        year: period.year,
        month: period.month,
        fileName: file.name,
        uploadedAt: now.toISOString(),
        rawComplete: true,
        totalRows: success.length,
        targetRowsAtUpload: targetRows.length,
      };
      const log = {
        module: 'shipment',
        fileName: file.name,
        fileHash,
        at: now.toISOString(),
        year: period.year,
        month: period.month,
        rawComplete: true,
        totalRows: success.length,
        targetRowsAtUpload: targetRows.length,
        failedCount: failed.length,
        summary: `대상 ${targetRows.length}건 / 원본 ${success.length}건 (원본 전체 저장)`,
      };
      const sameMonth = await Promise.all(
        files
          .filter(f => f.year === period.year && f.month === period.month)
          .map(async f => ({ file: f, rows: await getShipmentRowsByFileId(f.id) }))
      );
      const plan = planSameMonthReplace(sameMonth, success);
      const replaceIds = new Set(plan.replace.map(f => f.id));
      for (const f of sameHash.files) replaceIds.add(f.id);
      const replaceRows = sameMonth
        .filter(entry => replaceIds.has(entry.file.id))
        .reduce((sum, entry) => sum + entry.rows.length, 0);
      const keepCount = sameMonth.length - replaceIds.size;
      if (canRestoreRaw) {
        const ok = await showConfirm({
          title: '원본 전체로 다시 저장',
          message:
            `이 파일은 ${period.year}년 ${period.month}월에 이미 올라가 있지만, 그때는 대상 제품 행만 저장됐습니다.\n` +
            `기존 파일 ${replaceIds.size}개(${replaceRows.toLocaleString()}행)를 지우고 원본 전체(대상 ${targetRows.length.toLocaleString()} / 원본 ${success.length.toLocaleString()}행)로 다시 저장합니다.` +
            (keepCount > 0
              ? `\n품목이 겹치지 않는 같은 달 파일 ${keepCount}개는 그대로 둡니다.`
              : ''),
          confirmLabel: '원본 전체로 다시 저장',
          danger: true,
        });
        if (!ok) return;
      } else if (replaceIds.size > 0) {
        const ok = await showConfirm({
          title: '같은 달 출고 파일 교체',
          message:
            `${period.year}년 ${period.month}월 기존 파일 ${plan.replace.length}개(${plan.replaceRows.toLocaleString()}행)를 지우고 새 파일로 바꿉니다.` +
            (plan.keep.length
              ? `\n품목이 겹치지 않는 같은 달 파일 ${plan.keep.length}개는 그대로 둡니다.`
              : ''),
          confirmLabel: '교체',
          danger: true,
        });
        if (!ok) return;
      }
      await saveShipmentUpload({ meta, rows: success, log, replaceFileIds: [...replaceIds] });

      if (targetRows.length === 0) {
        showToast(
          `${period.year}년 ${period.month}월 — 관리 대상 제품에 해당하는 행이 없습니다. 원본 ${success.length}건은 저장했어요(대상 제품을 추가하면 바로 반영)`,
          'warn',
          15000
        );
      } else {
        showToast(
          `${period.year}년 ${period.month}월 — 대상 ${targetRows.length}건 / 원본 ${success.length}건 저장` +
            (replaceIds.size ? ` · 같은 달 기존 파일 ${replaceIds.size}개는 교체했어요` : ''),
          'ok'
        );
      }
      logShipmentUpload(file.name, targetRows.length);
      import('@/lib/work-log')
        .then(m => m.logWork('UPLOAD', `출고량 업로드: ${file.name} (${targetRows.length}건)`))
        .catch(() => {});
      await refreshFiles(true);
    } catch (err) {
      console.error('[jette-shipment] 업로드 실패:', err);
      if (err.message === 'DUPLICATE_HASH')
        showToast('같은 내용의 파일이 이미 업로드됐어요', 'error');
      else showToast(err.message || '업로드 실패', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(fileId) {
    try {
      await deleteShipmentFile(fileId);
      showToast('삭제됐어요', 'ok');
      const remaining = await refreshFiles(false);
      if (selectedYM) {
        const stillExists = remaining.some(
          f => f.year === selectedYM.year && f.month === selectedYM.month
        );
        if (!stillExists) {
          setSelectedYM(
            remaining[0] ? { year: remaining[0].year, month: remaining[0].month } : null
          );
        }
      }
    } catch (err) {
      console.error('[jette-shipment] 삭제 실패:', err);
      showToast('삭제 실패', 'error');
    }
  }

  return {
    ready,
    busy,
    files,
    selectedYM,
    setSelectedYM,
    managedProducts,
    aggRows,
    monthInfo,
    handleFile,
    handleDelete,
    confirmElement,
  };
}
