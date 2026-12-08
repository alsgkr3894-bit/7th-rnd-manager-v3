import { describe, expect, test } from '@jest/globals';
import { buildPriceTrend, periodStartDate, PRICE_TREND_PERIODS } from '@/lib/price/trend';

const history = [
  { fileId: 4, date: '2026-12-07', priceWithTax: 11000 },
  { fileId: 3, date: '2026-10-01', priceWithTax: 13000 },
  { fileId: 2, date: '2026-09-08', priceWithTax: 10000 },
  { fileId: 1, date: '2026-06-16', priceWithTax: 9000 },
];

describe('제때 단가 변동', () => {
  test('기간은 1개월·3개월·1년·전체', () => {
    expect(PRICE_TREND_PERIODS.map(item => item.months)).toEqual([1, 3, 12, null]);
  });

  test('전체는 오래된 파일까지 모두 쓴다', () => {
    const old = { fileId: 0, date: '2025-02-25', priceWithTax: 8000 };
    const trend = buildPriceTrend([...history, old], '2026-12-08', null);
    expect(trend.points).toHaveLength(5);
    expect(trend.first.date).toBe('2025-02-25');
  });

  test('시작일은 달을 거슬러 계산하고, 없는 날은 그 달 말일', () => {
    expect(periodStartDate('2026-12-08', 3)).toBe('2026-09-08');
    expect(periodStartDate('2026-12-08', 12)).toBe('2025-12-08');
    expect(periodStartDate('2026-03-31', 1)).toBe('2026-02-28');
    expect(periodStartDate('2026-01-15', 1)).toBe('2025-12-15');
  });

  test('기간 안의 값만 오래된 순으로 쓰고 최저·최고·변동을 계산한다', () => {
    const trend = buildPriceTrend(history, '2026-12-08', 3);
    expect(trend.points.map(point => point.date)).toEqual([
      '2026-09-08',
      '2026-10-01',
      '2026-12-07',
    ]);
    expect(trend).toMatchObject({ min: 10000, max: 13000, range: 3000, delta: 1000 });
    expect(trend.deltaPct).toBeCloseTo(10);
  });

  test('기간 안에 단가가 없으면 null', () => {
    expect(buildPriceTrend(history, '2027-06-01', 1)).toBeNull();
    expect(buildPriceTrend([], '2026-12-08', 3)).toBeNull();
  });
});
