import { describe, expect, test } from '@jest/globals';
import { planSameMonthReplace } from '../../lib/shipment/replace-plan.js';

const file = id => ({ id, year: 2026, month: 1 });
describe('같은 달 출고 파일 교체 범위', () => {
  test('품목이 겹치는 파일만 교체하고, 나눠 올린 다른 쪽 파일은 남긴다', () => {
    const plan = planSameMonthReplace(
      [
        { file: file(1), rows: [{ productCode: 'A' }, { productCode: 'B' }] },
        { file: file(2), rows: [{ productCode: 'C' }] },
      ],
      [{ productCode: 'A' }, { productCode: 'Z' }]
    );
    expect(plan.replace.map(f => f.id)).toEqual([1]);
    expect(plan.keep.map(f => f.id)).toEqual([2]);
    expect(plan.replaceRows).toBe(2);
  });

  test('코드가 없는 행은 정규화 이름으로 겹침을 판단한다', () => {
    const plan = planSameMonthReplace(
      [{ file: file(3), rows: [{ normalizedProductName: '치즈' }] }],
      [{ normalizedProductName: '치즈' }]
    );
    expect(plan.replace.map(f => f.id)).toEqual([3]);
  });

  test('같은 달 파일이 없으면 교체할 것이 없다', () => {
    expect(planSameMonthReplace([], [{ productCode: 'A' }])).toEqual({
      replace: [],
      keep: [],
      replaceRows: 0,
    });
  });
});
