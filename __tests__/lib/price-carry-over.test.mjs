import { describe, expect, test } from '@jest/globals';
import { lastKnownPriceByCode, withLastKnownPriceRows } from '../../lib/price/carry-over.js';
import { buildUnitPriceMap } from '../../lib/recipe/index.js';
import { isComponentOnLastKnownPrice } from '../../lib/cost/shared/effective-cost.js';
import { buildMetaOnlyRow } from '../../lib/ingredient/index.js';

const files = [
  { id: 3, updateDate: '2026-12-03' },
  { id: 2, updateDate: '2026-12-01' },
  { id: 1, updateDate: '2026-11-23' },
];
const rows = [
  { fileId: 1, productCode: 'GONE', priceWithTax: 5000 },
  { fileId: 2, productCode: 'GONE', priceWithTax: 6138 },
  { fileId: 2, productCode: 'ZERO', priceWithTax: 0 },
  { fileId: 2, productCode: 'STAY', priceWithTax: 100 },
  { fileId: 3, productCode: 'STAY', priceWithTax: 200 },
];

describe('사라진 코드의 마지막 제때 단가', () => {
  const current = withLastKnownPriceRows(files, rows, 3);
  const priceRowMap = new Map(current.map(row => [row.productCode, row]));
  const meta = code => ({ productCode: code, baseQuantity: 100, priceOverride: 5203 });

  test('현재 파일 → 마지막 제때 단가 → 수동 단가 순서로 쓴다', () => {
    const upm = buildUnitPriceMap(['STAY', 'GONE', 'ZERO', 'MANUAL'].map(meta), priceRowMap);
    expect(upm.get('STAY').priceWithTax).toBe(200);
    expect(upm.get('GONE').priceWithTax).toBe(6138);
    expect(upm.get('ZERO').priceWithTax).toBe(5203);
    expect(upm.get('MANUAL').priceWithTax).toBe(5203);
    expect(isComponentOnLastKnownPrice({ productCode: 'GONE' }, upm)).toBe(true);
    expect(isComponentOnLastKnownPrice({ productCode: 'STAY' }, upm)).toBe(false);
  });

  test('이전 시점 파일에는 그 뒤의 단가를 끌어오지 않는다', () => {
    const first = withLastKnownPriceRows(files, rows, 1);
    expect(first.map(row => row.priceWithTax)).toEqual([5000]);
  });

  test('식자재 목록의 사라진 행도 마지막 제때 단가를 보여 준다', () => {
    const last = lastKnownPriceByCode(current);
    const row = buildMetaOnlyRow(meta('GONE'), { lastJettePrice: last.get('GONE') });
    expect(row).toMatchObject({ priceWithTax: 6138, priceOverride: 5203 });
    expect(buildMetaOnlyRow(meta('MANUAL')).priceWithTax).toBe(5203);
  });
});
