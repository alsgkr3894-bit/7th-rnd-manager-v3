/**
 * lib/price/carry-over.js — 제때에서 사라진 코드는 마지막 제때 단가를 이어 쓴다 (순수)
 *
 * 단가 우선순위: 해당 파일의 제때 단가 → 사라진 코드는 마지막 제때 단가 → 수동 단가.
 * 이어 쓴 행에는 carriedOver를 붙인다. 신규·삭제 비교처럼 파일 원본이 필요한 곳에는 쓰지 않는다.
 */
import { asDisplayText, asObjectArray } from '../ui/prop-guards.js';
import { dedupePriceRowsByProductCode, priceProductCodeKey } from './duplicates.js';

/** fileId 파일의 행 + 그 파일에 없는 코드의 이전 파일 중 가장 최근 단가(0보다 큰 것) */
export function withLastKnownPriceRows(files, allRows, fileId) {
  const rowsByFile = new Map();
  for (const row of asObjectArray(allRows)) {
    if (!rowsByFile.has(row.fileId)) rowsByFile.set(row.fileId, []);
    rowsByFile.get(row.fileId).push(row);
  }
  const rowsOf = id => dedupePriceRowsByProductCode(rowsByFile.get(id) || []).rows;
  const result = [...rowsOf(fileId)];
  const target = asObjectArray(files).find(file => file.id === fileId);
  if (!target) return result;

  const dateOf = file => asDisplayText(file.updateDate);
  const earlier = asObjectArray(files)
    .filter(file => file.id !== fileId && dateOf(file) < dateOf(target))
    .sort((a, b) => dateOf(b).localeCompare(dateOf(a)));
  const seen = new Set(result.map(row => priceProductCodeKey(row.productCode)));
  for (const file of earlier) {
    for (const row of rowsOf(file.id)) {
      const code = priceProductCodeKey(row.productCode);
      if (!code || seen.has(code) || !(Number(row.priceWithTax) > 0)) continue;
      seen.add(code);
      result.push({ ...row, carriedOver: true });
    }
  }
  return result;
}

/** productCode → 이어 쓴 마지막 제때 단가 */
export function lastKnownPriceByCode(currentRows) {
  return new Map(
    asObjectArray(currentRows)
      .filter(row => row.carriedOver)
      .map(row => [row.productCode, Number(row.priceWithTax)])
  );
}
