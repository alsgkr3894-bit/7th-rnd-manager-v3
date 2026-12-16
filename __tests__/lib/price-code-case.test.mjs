/**
 * 제품코드는 대소문자·앞뒤 공백을 가리지 않는다(2026-12-16 재현).
 *  최신 파일 `abc` 200원, 이전 파일 `ABC` 100원, 식자재 코드 `ABC` → 최신 200원을 써야 한다.
 *  전에는 이어 쓰기가 대소문자를 구분해 이전 100원이 남고, 단가 이력도 같은 글자만 찾았다.
 */
import { describe, expect, jest, test } from '@jest/globals';

const files = [
  { id: 2, updateDate: '2026-12-01' },
  { id: 1, updateDate: '2026-11-20' },
];
const rows = [
  { fileId: 2, productCode: ' abc', priceWithTax: 200 },
  { fileId: 1, productCode: 'ABC', priceWithTax: 100 },
];
const actualDb = await import('../../lib/db/index.js');
jest.unstable_mockModule('@/lib/db', () => ({
  ...actualDb,
  hasStore: () => true,
  getAll: async store => (store === 'price_files' ? files : rows),
  getByIndex: async (store, index, value) => rows.filter(row => row[index] === value),
}));

const { withLastKnownPriceRows } = await import('../../lib/price/carry-over.js');
const { getPriceHistoryByCode } = await import('../../lib/price/store.js');
const { buildUnitPriceMap, buildPastUnitPriceMap } = await import('../../lib/recipe/index.js');
const { buildCostComparisonPrices } = await import('../../lib/report/cost-comparison.js');

const ingredient = { id: 1, productCode: 'ABC', ingredientName: '에이비씨', baseQuantity: 10 };
const rowMap = list => new Map(list.map(row => [row.productCode, row]));

describe('제품코드 대소문자', () => {
  test('최신 파일의 소문자 코드가 있으면 이전 파일의 대문자 코드 단가를 이어 쓰지 않는다', () => {
    const current = withLastKnownPriceRows(files, rows, 2);
    expect(current.map(row => [row.productCode, row.priceWithTax])).toEqual([[' abc', 200]]);
    expect(buildUnitPriceMap([ingredient], rowMap(current)).get('ABC').priceWithTax).toBe(200);
  });

  test('과거 단가 맵과 원가 비교도 대소문자가 달라도 그 날짜 단가를 찾는다', () => {
    const past = withLastKnownPriceRows(files, rows, 1);
    expect(buildPastUnitPriceMap([ingredient], rowMap(past)).get('ABC').priceWithTax).toBe(100);
    const { missing } = buildCostComparisonPrices({
      ingredients: [ingredient],
      baseRowMap: rowMap(past),
      latestRowMap: rowMap(withLastKnownPriceRows(files, rows, 2)),
      latestIsCurrent: true,
      dates: { base: '2026-11-20', latest: '2026-12-01' },
    });
    expect(missing).toEqual([]);
  });

  test('단가 이력은 대소문자·공백이 달라도 같은 코드로 모은다', async () => {
    expect(await getPriceHistoryByCode('ABC')).toEqual([
      { fileId: 2, date: '2026-12-01', priceWithTax: 200 },
      { fileId: 1, date: '2026-11-20', priceWithTax: 100 },
    ]);
  });
});
