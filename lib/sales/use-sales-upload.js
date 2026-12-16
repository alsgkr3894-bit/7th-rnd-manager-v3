'use client';
import { useEffect, useState } from 'react';
import { getByIndex, initDB } from '@/lib/db';
import { readSpreadsheetFile } from '@/lib/excel';
import { showToast } from '@/components/Toast';
import { formatNumber, formatPeriodKor } from '@/lib/format';
import { safeRevenue } from '@/lib/sales/revenue';
import { UPLOAD_EXT, UPLOAD_MAX_MB, checkFileExt, checkFileSize } from '@/lib/upload-policy';
import {
  validateSalesFile,
  classifyAndPrepare,
  saveSalesUpload,
  checkMonthExists,
  getSalesFilesByMonth,
  getUploadedFiles,
  deleteSalesFile,
  buildClassifierFromDB,
  canFillRevenue,
  planRevenueFill,
  fillFileRevenue,
} from './index.js';
import { countSourceRows } from './classify.js';

/**
 * useSalesUpload — 메뉴판매량 업로드 페이지의 상태와 액션 통합 hook.
 *
 * 반환:
 *   { ready, stage, error, preview, history,
 *     handleFile, handleConfirm, handleCancel, handleDeleteFile }
 *
 * stage: idle | parsing | preview | saving | fill-preview | fill-saving
 *   (fill-*: 매출액이 비어 있던 달을 다시 올려 매출액만 채우는 흐름)
 */
/**
 * 업로드 확인 시 DB에 저장할 meta·log 객체를 생성하는 순수 함수.
 * @param {object} preview
 * @param {string} [now] - ISO 타임스탬프 (테스트 시 고정값 주입 가능)
 */
function buildUploadArtifacts(preview, now = new Date().toISOString()) {
  const classifiedRows = Array.isArray(preview?.classifiedRows) ? preview.classifiedRows : [];
  const validRows = Array.isArray(preview?.validRows) ? preview.validRows : [];
  const groupedIssues = Array.isArray(preview?.groupedIssues) ? preview.groupedIssues : [];
  const revenueSummary =
    preview?.revenueSummary && typeof preview.revenueSummary === 'object'
      ? preview.revenueSummary
      : {};
  const totalRevenue = classifiedRows.reduce((sum, row) => sum + safeRevenue(row?.revenue), 0);
  const meta = {
    year: preview.period.year,
    month: preview.period.month,
    fileName: preview.fileName,
    uploadedAt: now,
    totalRows: countSourceRows(classifiedRows),
    totalRevenue,
    hasRevenueColumn: revenueSummary.hasRevenueColumn === true,
    revenueWarningCount: Number(revenueSummary.warningCount) || 0,
    issueGroupCount: groupedIssues.length,
  };
  const log = {
    module: 'menu-sales',
    fileName: preview.fileName,
    uploadedAt: now,
    at: now,
    totalRows: countSourceRows(classifiedRows),
    validCount: validRows.length,
    invalidCount: 0,
    year: preview.period.year,
    month: preview.period.month,
    totalRevenue,
    hasRevenueColumn: revenueSummary.hasRevenueColumn === true,
    revenueWarningCount: Number(revenueSummary.warningCount) || 0,
    summary: `${classifiedRows.length}건 · 매출 ${formatNumber(totalRevenue)}원 · 미매칭 ${groupedIssues.length}그룹`,
  };
  return { meta, log };
}

export function useSalesUpload({ canEdit = false } = {}) {
  const [ready, setReady] = useState(false);
  const [stage, setStage] = useState('idle');
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);
  const [fillPreview, setFillPreview] = useState(null);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        await initDB();
        setReady(true);
        await refreshHistory();
      } catch (err) {
        console.error('[upload] DB 초기화 실패:', err);
        showToast('DB 초기화에 실패했습니다.', 'error');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function refreshHistory() {
    try {
      const files = await getUploadedFiles();
      setHistory(files);
    } catch (err) {
      console.warn('[upload] 이력 조회 실패:', err);
    }
  }

  async function handleFile(file, fileError) {
    if (!canEdit) return;
    if (fileError) {
      showToast(fileError, 'error');
      return;
    }
    if (!file) return;
    const extErr = checkFileExt(file, UPLOAD_EXT.excelOrCsv);
    if (extErr) {
      showToast(extErr, 'error');
      return;
    }
    const sizeErr = checkFileSize(file, UPLOAD_MAX_MB.excel);
    if (sizeErr) {
      showToast(sizeErr, 'error');
      return;
    }

    setError(null);
    setFillPreview(null);
    setStage('parsing');

    try {
      // 1. 파일 파싱 — rawRows는 2D 배열 (헤더 포함 원본 그대로)
      const parsed = await readSpreadsheetFile(file);
      const rawRows = parsed.rawRows;

      // 2. 헤더/기간/행 검증
      const result = validateSalesFile(rawRows);
      if (!result.success) {
        setError({ reason: result.reason, invalidRows: result.invalidRows });
        setStage('idle');
        showToast('검증 실패: ' + result.reason, 'error');
        return;
      }

      // 3. 월 중복 사전 확인 — 매출액이 비어 있던 달이면 매출액만 채우기로 이어간다
      const dup = await checkMonthExists(result.period.year, result.period.month);
      if (dup) {
        const [existing] = await getSalesFilesByMonth(result.period.year, result.period.month);
        if (canFillRevenue(existing, result.revenueSummary)) {
          const storedRows = await getByIndex('sales_rows', 'fileId', existing.id);
          const plan = planRevenueFill(storedRows, result.validRows);
          if (!plan.ok) {
            setError({
              reason: `${formatPeriodKor(result.period)} 매출액을 채울 수 없습니다 — ${plan.reason}. 같은 달에 올렸던 엑셀이 맞는지 확인해 주세요.`,
              invalidRows: plan.mismatches.map(m => ({
                originalIndex: '',
                reason: `기존 ${m.storedName} ${formatNumber(m.storedQuantity)}개`,
                rawMenuName: `새 파일 ${m.fileName} ${formatNumber(m.fileQuantity)}개`,
                quantity: m.fileQuantity,
              })),
            });
            setStage('idle');
            showToast('기존 데이터와 달라 매출액을 채우지 않았습니다.', 'error');
            return;
          }
          setFillPreview({
            period: result.period,
            file: existing,
            plan,
            fileName: file.name,
            revenueColumnName: result.headerColumns?.revenueColumnName || '',
            revenueWarningCount: Number(result.revenueSummary?.warningCount) || 0,
          });
          setStage('fill-preview');
          showToast('매출액이 비어 있는 달입니다 — 매출액만 채울 수 있어요', 'ok');
          return;
        }
        const alreadyHasRevenue = existing?.hasRevenueColumn === true;
        setError({
          reason: `${formatPeriodKor(result.period)} 데이터가 이미 업로드되어 있습니다. 기존 데이터를 삭제한 뒤 다시 시도해주세요.${
            alreadyHasRevenue
              ? ' (이 달은 매출액도 이미 들어 있습니다)'
              : result.revenueSummary?.hasRevenueColumn
                ? ''
                : ' (새 파일에 금액 칸이 없어 매출액만 채우기도 할 수 없습니다)'
          }`,
        });
        setStage('idle');
        showToast('이미 업로드된 월입니다.', 'error');
        return;
      }

      // 4. 분류 파이프라인 — DB 룰(사용자 추가) 우선 적용
      const classifier = await buildClassifierFromDB();
      const { classifiedRows, groupedIssues } = classifyAndPrepare(
        result.validRows,
        result.period.year,
        result.period.month,
        classifier
      );

      setPreview({
        period: result.period,
        headerColumns: result.headerColumns,
        revenueSummary: result.revenueSummary,
        revenueWarningRows: result.revenueWarningRows,
        validRows: result.validRows,
        classifiedRows,
        groupedIssues,
        fileName: file.name,
      });
      setStage('preview');
      showToast(`검증 완료 — ${result.summary.totalRows}건 처리됐어요`, 'ok');
    } catch (err) {
      console.error('[upload] 처리 실패:', err);
      setError({ reason: err.message || '파일 처리 중 오류가 발생했습니다.' });
      setStage('idle');
      showToast('업로드 처리 실패', 'error');
    }
  }

  async function handleConfirm() {
    if (!canEdit) return;
    if (!preview) return;
    setStage('saving');

    try {
      const { meta, log } = buildUploadArtifacts(preview);

      await saveSalesUpload({
        meta,
        classifiedRows: preview.classifiedRows,
        groupedIssues: preview.groupedIssues,
        log,
      });

      showToast(`${formatPeriodKor(meta)} 데이터 반영 완료`, 'ok');
      import('@/lib/work-log')
        .then(m =>
          m.logWork(
            'UPLOAD',
            `판매량 업로드: ${formatPeriodKor(meta)} (${meta?.totalRows ?? preview.classifiedRows?.length ?? ''}건)`
          )
        )
        .catch(() => {});
      setPreview(null);
      setStage('idle');
      await refreshHistory();
    } catch (err) {
      console.error('[upload] 저장 실패:', err);
      if (err.message === 'DUPLICATE_MONTH') {
        showToast('이미 업로드된 월입니다.', 'error');
      } else {
        showToast('저장에 실패했습니다.', 'error');
      }
      setStage('preview');
    }
  }

  async function handleFillConfirm() {
    if (!canEdit) return;
    if (!fillPreview) return;
    setStage('fill-saving');
    const { period, file, plan, revenueWarningCount } = fillPreview;
    try {
      await fillFileRevenue(file, plan.updates, {
        totalRevenue: plan.totalRevenue,
        revenueWarningCount,
      });
      showToast(`${formatPeriodKor(period)} 매출액을 채웠습니다`, 'ok');
      import('@/lib/work-log')
        .then(m =>
          m.logWork(
            'UPLOAD',
            `판매량 매출액 채우기: ${formatPeriodKor(period)} (${plan.updates.length}행 · ${formatNumber(plan.totalRevenue)}원)`
          )
        )
        .catch(err => console.warn('[upload] 작업 기록 실패:', err));
      setFillPreview(null);
      setStage('idle');
      await refreshHistory();
    } catch (err) {
      console.error('[upload] 매출액 채우기 실패:', err);
      showToast('매출액 채우기에 실패했습니다.', 'error');
      setStage('fill-preview');
    }
  }

  function handleCancel() {
    setPreview(null);
    setFillPreview(null);
    setError(null);
    setStage('idle');
  }

  async function handleDeleteFile(fileId, year, month) {
    if (!canEdit) return;
    try {
      await deleteSalesFile(fileId);
      showToast(`${formatPeriodKor({ year, month })} 데이터를 삭제했습니다`, 'ok');
      await refreshHistory();
    } catch (err) {
      console.error('[upload] 삭제 실패:', err);
      showToast('삭제 중 오류가 발생했습니다', 'error');
    }
  }

  return {
    ready,
    stage,
    error,
    preview,
    fillPreview,
    history,
    handleFile,
    handleConfirm,
    handleFillConfirm,
    handleCancel,
    handleDeleteFile,
  };
}
