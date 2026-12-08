export const PRICE_TREND_PERIODS = [
  { id: 'month', label: '1개월', months: 1 },
  { id: 'quarter', label: '분기(3개월)', months: 3 },
  { id: 'year', label: '1년', months: 12 },
  { id: 'all', label: '전체', months: null },
];

/** today('YYYY-MM-DD')에서 months개월 전 날짜. 없는 날(2월 30일 등)은 그 달 말일 */
export function periodStartDate(today, months) {
  const [year, month, day] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/**
 * @param {{ date: string, priceWithTax: number }[]} history getPriceHistoryByCode 결과
 * @returns {null | { points, first, last, min, max, range, delta, deltaPct }}
 *   기간 안에 단가가 없으면 null. points는 오래된 날짜부터
 */
export function buildPriceTrend(history, today, months) {
  const start = months == null ? '' : periodStartDate(today, months);
  const points = history
    .filter(item => item.date >= start && item.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (points.length === 0) return null;
  const prices = points.map(item => item.priceWithTax);
  const first = points[0];
  const last = points[points.length - 1];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const delta = last.priceWithTax - first.priceWithTax;
  return {
    points,
    first,
    last,
    min,
    max,
    range: max - min,
    delta,
    deltaPct: (delta / first.priceWithTax) * 100,
  };
}
