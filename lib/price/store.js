/**
 * lib/price/store.js — price_files / price_rows / upload_log
 *
 * 핵심:
 *   - 같은 updateDate 중복 차단 (DUPLICATE_DATE)
 *   - 저장 / 삭제는 원자적 트랜잭션
 *   - 해시 중복 체크는 price 모듈에서 사용하지 않음 (날짜 기준 dedup)
 */

import { getAll, getByIndex, runTransaction, hasStore, deleteFileWithLog } from '../db';
import { asDisplayText, asObjectArray } from '../ui/prop-guards.js';
import { dedupePriceRowsByProductCode, priceProductCodeKey } from './duplicates.js';
import { withLastKnownPriceRows } from './carry-over.js';
import { emitPriceUpload } from './price-events';
import { assertActiveAdmin } from '@/lib/auth/guard';

/** 업데이트 날짜 내림차순 정렬된 price_files 목록 */
export async function getPriceFiles() {
  if (!hasStore('price_files')) return [];
  const files = asObjectArray(await getAll('price_files'));
  return files.sort((a, b) =>
    asDisplayText(b.updateDate).localeCompare(asDisplayText(a.updateDate))
  );
}

/** fileId의 price_rows 원본 순서 그대로(같은 제품코드 행을 합치지 않음) — 기준수량 동기화의 충돌 확인용 */
export async function getRawPriceRowsByFileId(fileId) {
  if (!hasStore('price_rows')) return [];
  if (fileId == null) return [];
  return asObjectArray(await getByIndex('price_rows', 'fileId', fileId));
}

/** fileId에 연결된 price_rows */
export async function getPriceRowsByFileId(fileId) {
  if (!hasStore('price_rows')) return [];
  if (fileId == null) return [];
  const rows = asObjectArray(await getByIndex('price_rows', 'fileId', fileId));
  return dedupePriceRowsByProductCode(rows).rows;
}

/** fileId의 단가 + 거기서 사라진 코드의 마지막 제때 단가 — 원가 계산·단가 표시용 */
export async function getCurrentPriceRows(fileId) {
  if (!hasStore('price_rows')) return [];
  if (fileId == null) return [];
  const [files, rows] = await Promise.all([getPriceFiles(), getAll('price_rows')]);
  return withLastKnownPriceRows(files, rows, fileId);
}

export async function getPriceHistoryByCode(productCode) {
  if (!hasStore('price_rows') || !productCode) return [];
  // 제품코드는 대소문자·앞뒤 공백을 가리지 않는다 — 색인은 정확히 같은 글자만 찾으므로 전체에서 고른다
  const [files, rows] = await Promise.all([getPriceFiles(), getAll('price_rows')]);
  const key = priceProductCodeKey(productCode);
  // 한 파일에 같은 코드가 여러 번 있으면 단가 조회(dedupePriceRowsByProductCode)처럼 마지막 행을 쓴다
  const priceByFile = new Map();
  for (const row of asObjectArray(rows)) {
    if (priceProductCodeKey(row.productCode) !== key) continue;
    priceByFile.set(row.fileId, Number(row.priceWithTax));
  }
  for (const [fileId, price] of priceByFile) {
    if (!(Number.isFinite(price) && price > 0)) priceByFile.delete(fileId);
  }
  return files
    .filter(file => priceByFile.has(file.id))
    .map(file => ({
      fileId: file.id,
      date: asDisplayText(file.updateDate),
      priceWithTax: priceByFile.get(file.id),
    }));
}

/** 같은 updateDate가 이미 있는지 */
export async function checkDateExists(updateDate) {
  if (!hasStore('price_files')) return false;
  const files = await getAll('price_files');
  return files.some(f => f.updateDate === updateDate);
}

/**
 * price_files 1건 + price_rows N건 + upload_log 1건 원자적 저장.
 *
 * @param {{ meta, rows, log }} payload
 * @returns {number} fileId
 * @throws Error('DUPLICATE_DATE')
 */
export async function savePriceUpload({ meta, rows, log }) {
  await assertActiveAdmin('제때 단가 업로드 저장');
  // 빠른 사전 차단(흔한 경우 깔끔한 에러). 트랜잭션 밖이라 멀티탭/연속클릭 race는
  // 아래 트랜잭션 내 재확인이 최종 권위를 가진다.
  if (await checkDateExists(meta.updateDate)) throw new Error('DUPLICATE_DATE');

  const { rows: rowsToSave, diagnostics } = dedupePriceRowsByProductCode(rows);
  let fileId;
  let duplicate = false;
  try {
    await runTransaction(['price_files', 'price_rows', 'upload_log'], 'readwrite', tx => {
      // 같은 트랜잭션 안에서 중복을 재확인해 TOCTOU race를 차단한다.
      const dupReq = tx.objectStore('price_files').getAll();
      dupReq.onsuccess = () => {
        if (dupReq.result.some(f => f.updateDate === meta.updateDate)) {
          duplicate = true;
          tx.abort();
          return;
        }
        const fileReq = tx
          .objectStore('price_files')
          .add({ ...meta, totalRows: rowsToSave.length });
        fileReq.onerror = () => tx.abort();
        fileReq.onsuccess = () => {
          fileId = fileReq.result;
          const rowStore = tx.objectStore('price_rows');
          for (const r of rowsToSave) {
            rowStore.add({ ...r, fileId, updateDate: meta.updateDate });
          }
          tx.objectStore('upload_log').add({
            ...log,
            totalRows: rowsToSave.length,
            duplicateCount: log?.duplicateCount ?? diagnostics.duplicateRows,
            linkedFileId: fileId,
          });
        };
      };
    });
  } catch (err) {
    if (duplicate) throw new Error('DUPLICATE_DATE');
    throw err;
  }
  emitPriceUpload();
  return fileId;
}

/** price_files 단건 삭제 + 연결된 price_rows / upload_log 모두 함께 삭제. */
export async function deletePriceFile(fileId) {
  await assertActiveAdmin('제때 단가 업로드 삭제');
  const result = await deleteFileWithLog('price_files', 'price_rows', fileId, 'price');
  emitPriceUpload();
  return result;
}
