function rowKeys(rows) {
  const keys = new Set();
  for (const row of rows || []) {
    if (row?.productCode) keys.add(`code:${row.productCode}`);
    else if (row?.normalizedProductName) keys.add(`name:${row.normalizedProductName}`);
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
