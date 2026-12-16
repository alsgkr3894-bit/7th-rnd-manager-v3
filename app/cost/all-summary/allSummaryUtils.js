import { downloadCsv, makeFileNameWithBrand } from '@/lib/download';
import { CAT_ORDER } from '@/lib/cost/shared/buildSummaryRows';

export function exportAllSummaryCsv(rows) {
  const headers = ['메뉴명', '카테고리', '원가', '판매가', '원가율'];
  const body = rows.map(row => [
    row.menuName,
    row.rawCategory || row.category,
    row.cost != null ? row.cost : row.costIssue ? '계산 불가' : '',
    row.sellingPrice != null ? row.sellingPrice : '',
    row.costRate != null ? row.costRate.toFixed(1) + '%' : '',
  ]);
  downloadCsv([headers, ...body], makeFileNameWithBrand('전메뉴원가종합', 'csv'));
}

// threshold 기본값(40)은 홈 원가율 경보 위젯·원가마진표·원가계산보고서와 같은 기준
// (v3:margin-cost-crit)의 기본값과 동일 — 호출부(page.jsx)가 그 값을 읽어 넘긴다.
export function buildAllSummaryStats(rows, threshold = 40) {
  const withCost = rows.filter(row => row.hasCost);
  const rates = withCost.filter(row => row.costRate != null).map(row => row.costRate);
  const avgRate = rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
  const alertCnt = rates.filter(rate => rate > threshold).length;

  return {
    total: rows.length,
    withCost: withCost.length,
    avgRate,
    alertCnt,
    threshold,
  };
}

export function buildAllSummaryCategories(rows) {
  const present = [...new Set(rows.map(row => row.category))];
  const sorted = CAT_ORDER.filter(category => present.includes(category));
  if (present.some(category => !CAT_ORDER.includes(category))) sorted.push('기타');
  return ['전체', ...sorted];
}

export function filterAllSummaryRows(rows, category, search = '') {
  const q = String(search || '')
    .trim()
    .toLowerCase();
  if (category === '전체' && !q) return rows;
  return rows.filter(
    row =>
      (category === '전체' || row.category === category) &&
      (!q ||
        String(row.menuName || '')
          .toLowerCase()
          .includes(q) ||
        String(row.menuCode || '')
          .toLowerCase()
          .includes(q))
  );
}
