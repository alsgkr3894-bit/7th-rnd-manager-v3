import { describe, expect, test } from '@jest/globals';
import { MC } from '../../lib/cost/margin/rate-color.js';
import { isCostRateOverThreshold } from '../../lib/cost/risk-threshold.js';
import { buildCanonicalCostRateItems } from '../../lib/stats/canonical-cost-rate.js';

const GREEN = 'var(--positive, #10b981)';
const AMBER = '#f59e0b';
const RED = 'var(--negative, #ef4444)';

describe('경고선 비교 통일 (정책 D6)', () => {
  test('정확히 기준값인 원가율은 한 단계 아래 색이다(초과일 때만 바뀐다)', () => {
    expect(MC(30, 'cost', 30, 40)).toBe(GREEN);
    expect(MC(30.1, 'cost', 30, 40)).toBe(AMBER);
    expect(MC(40, 'cost', 30, 40)).toBe(AMBER);
    expect(MC(40.1, 'cost', 30, 40)).toBe(RED);
  });

  test('마진율 보기도 같은 경계를 쓴다', () => {
    expect(MC(70, 'margin', 30, 40)).toBe(GREEN); // 원가율 30 = 마진율 70
    expect(MC(60, 'margin', 30, 40)).toBe(AMBER); // 원가율 40
    expect(MC(59.9, 'margin', 30, 40)).toBe(RED);
  });

  test('홈 원가율은 반올림하지 않고 비교한다', () => {
    const upm = new Map([['A', { unitPrice: 10 }]]);
    const [item] = buildCanonicalCostRateItems({
      recipes: [
        { menuCode: 'M1', menuName: '메뉴', components: [{ productCode: 'A', quantity: 40.04 }] },
      ],
      sellingPrices: [{ menuCode: 'M1', price: 1000 }],
      unitPriceMap: upm,
    });
    // 원가 400원/1000원 = 40.0% — 합계를 반올림한 뒤 계산하므로 정확히 40
    expect(isCostRateOverThreshold(item.costRate, 40)).toBe(false);
    const [over] = buildCanonicalCostRateItems({
      recipes: [
        { menuCode: 'M1', menuName: '메뉴', components: [{ productCode: 'A', quantity: 40.14 }] },
      ],
      sellingPrices: [{ menuCode: 'M1', price: 1000 }],
      unitPriceMap: upm,
    });
    expect(over.costRate).toBeGreaterThan(40);
    expect(isCostRateOverThreshold(over.costRate, 40)).toBe(true);
  });
});
