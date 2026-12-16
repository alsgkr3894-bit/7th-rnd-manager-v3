import { isRawCompleteShipmentFile, shipmentProductKey } from './target-match.js';

function rowKeys(rows) {
  const keys = new Set();
  for (const row of rows || []) {
    const key = shipmentProductKey(row);
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * 같은 달 기존 파일 중 새 파일과 품목이 겹치는 것만 교체 대상으로 고른다.
 * 품목이 겹치지 않는 파일(한 달을 두 파일로 나눠 올린 경우의 다른 쪽)은 남긴다.
 * @param {Array<{ file: object, rows: object[] }>} sameMonth
 * @param {object[]} newRows
 */
export function planSameMonthReplace(sameMonth, newRows) {
  const incoming = rowKeys(newRows);
  const replace = [];
  const keep = [];
  for (const entry of sameMonth) {
    const overlaps = [...rowKeys(entry.rows)].some(key => incoming.has(key));
    (overlaps ? replace : keep).push(entry);
  }
  return {
    replace: replace.map(entry => entry.file),
    keep: keep.map(entry => entry.file),
    replaceRows: replace.reduce((sum, entry) => sum + entry.rows.length, 0),
  };
}

/**
 * 같은 fileHash가 이미 올라가 있을 때의 처리.
 * 그 파일들이 모두 남아 있고, 모두 같은 년월이며, 업로드 당시 대상만 보관된 파일이면
 * 원본 전체로 다시 저장(교체)을 허용한다. 그 밖에는 지금처럼 막는다.
 * @param {{ logs: object[], files: object[] }} sameHash — getShipmentFilesByHash 결과
 * @param {{ year: number, month: number }} period
 * @returns {'new' | 'restore-raw' | 'blocked'}
 */
export function decideSameHashUpload(sameHash, period) {
  const { logs, files } = sameHash;
  if (logs.length === 0) return 'new';
  const allLinked = logs.every(log => files.some(file => file.id === log.linkedFileId));
  const allSameMonthLegacy = files.every(
    file =>
      file.year === period.year && file.month === period.month && !isRawCompleteShipmentFile(file)
  );
  return allLinked && allSameMonthLegacy ? 'restore-raw' : 'blocked';
}
