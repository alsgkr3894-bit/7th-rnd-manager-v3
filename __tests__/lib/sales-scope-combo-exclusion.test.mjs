import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { buildSalesStats, salesScopeIncludes } from '@/lib/report/build-sales-report';
import { VALID_SCOPES, normalizeScope } from '@/lib/report/period';
import { buildSalesReportWorkbookSheets } from '@/lib/report/sales-export';
import { CATEGORY_INPUT_OPTIONS } from '@/lib/sales/categories';
import { SALES_RULES } from '@/lib/sales/classify-rules';
import { buildComboVirtualRow } from '@/lib/sales/classify';
import { buildGroupRanking } from '@/lib/sales/ranking';
import { buildCategoryDetails, buildCategoryShare } from '@/lib/sales/category';
import { buildPeriodCompare } from '@/lib/sales/compare';
import { buildCompareSeries } from '@/lib/report/build-compare-report';

const SCOPES = VALID_SCOPES.filter(scope => scope !== 'all');

const CODE_CATEGORIES = [
  ...new Set([
    ...CATEGORY_INPUT_OPTIONS,
    ...SALES_RULES.map(rule => rule.category),
    buildComboVirtualRow({ status: 'classified', rawMenuName: 'A+콘코울슬로', quantity: 1 })
      .category,
    '세트박스',
    '피자/세트',
    '1인피자 세트',
    '미분류',
    '',
  ]),
];

function row(category, quantity, extra = {}) {
  return {
    status: 'classified',
    year: 2026,
    month: 11,
    category,
    groupName: `${category}-메뉴`,
    rawMenuName: `${category}-메뉴`,
    quantity,
    revenue: quantity * 100,
    ...extra,
  };
}

describe('판매량 보고서 대상 범위', () => {
  test('코드에 있는 모든 카테고리는 전체를 뺀 범위 중 정확히 하나에 속한다', () => {
    for (const category of CODE_CATEGORIES) {
      const owners = SCOPES.filter(scope => salesScopeIncludes(scope, category));
      expect({ category, owners: owners.length }).toEqual({ category, owners: 1 });
      expect(salesScopeIncludes('all', category)).toBe(true);
    }
  });

  test('하프앤하프·추가토핑은 각자의 범위로 나뉜다', () => {
    expect(SCOPES).toEqual(expect.arrayContaining(['하프앤하프', '추가토핑']));
    expect(salesScopeIncludes('하프앤하프', '하프앤하프')).toBe(true);
    expect(salesScopeIncludes('기타', '하프앤하프')).toBe(false);
    expect(salesScopeIncludes('추가토핑', '추가토핑')).toBe(true);
    expect(salesScopeIncludes('기타', '추가토핑')).toBe(false);
    expect(salesScopeIncludes('기타', '엣지&도우')).toBe(true);
    expect(salesScopeIncludes('세트박스', '세트메뉴')).toBe(true);
    expect(salesScopeIncludes('사이드', '사이드(소스)')).toBe(true);
  });

  test('범위별 합계는 전체와 같다(판매량·매출·카테고리 비중)', () => {
    const rows = CODE_CATEGORIES.map((category, i) => row(category, (i + 1) * 7));
    rows.push(row('사이드', 30, { rawMenuName: '텐더+콘코울슬로', groupName: '텐더' }));
    rows.push(buildComboVirtualRow(rows.at(-1)));
    const params = { year: 2026, month: 11, periodMode: 'month' };
    const all = buildSalesStats(rows, { ...params, scope: 'all' });
    const parts = SCOPES.map(scope => buildSalesStats(rows, { ...params, scope }));
    const sum = key => parts.reduce((s, p) => s + p.kpi[key], 0);
    expect(sum('current')).toBe(all.kpi.current);
    expect(sum('revenue')).toBe(all.kpi.revenue);
    const shareSum = parts.reduce((s, p) => s + p.catShares.reduce((t, c) => t + c.value, 0), 0);
    expect(shareSum).toBe(all.catShares.reduce((t, c) => t + c.value, 0));
    expect(parts.reduce((s, p) => s + p.groupRanking.length, 0)).toBe(all.groupRanking.length);
  });

  test('범위 값 정규화 — 새 범위는 유지, 모르는 옛 값은 전체로', () => {
    expect(normalizeScope('하프앤하프')).toBe('하프앤하프');
    expect(normalizeScope('추가토핑')).toBe('추가토핑');
    expect(normalizeScope('없어진범위')).toBe('all');
    expect(normalizeScope(undefined)).toBe('all');
  });

  test('범위 선택 화면에 모든 범위가 있고 엑셀 대상에 범위 이름이 들어간다', () => {
    const controls = readFileSync('components/report/SalesReportControls.jsx', 'utf8');
    for (const scope of SCOPES) expect(controls).toContain(`value: '${scope}'`);
    const sheets = buildSalesReportWorkbookSheets({
      periodLabel: '2026년 11월',
      scope: '추가토핑',
    });
    expect(sheets[0].rows).toContainEqual(['대상', '추가토핑']);
  });
});

describe('콤보 가상 행(○○+콘코울슬로)은 판매량에 넣지 않는다', () => {
  const source = row('사이드', 40, {
    rawMenuName: '케이준 치킨텐더 5PCS + 콘코울슬로',
    mappedMenuName: '케이준치킨텐더',
    groupName: '케이준치킨텐더',
  });
  const standalone = row('사이드', 5, {
    rawMenuName: '콘코울슬로',
    mappedMenuName: '콘코울슬로',
    groupName: '콘코울슬로',
  });
  const virtualNew = buildComboVirtualRow(source);
  const virtualOld = { ...virtualNew };
  delete virtualOld.isCombo;
  const rows = [source, standalone, virtualNew, virtualOld];
  const period = { year: 2026, month: 11 };

  test('순위·카테고리·비교·KPI 모두 실제 판매 행만 센다', () => {
    const ranking = buildGroupRanking(rows, period);
    expect(ranking.find(m => m.name === '콘코울슬로').quantity).toBe(5);
    expect(ranking.reduce((s, m) => s + m.quantity, 0)).toBe(45);
    expect(buildCategoryShare(rows, period).total).toBe(45);
    expect(buildCategoryDetails(rows, period).total).toBe(45);
    expect(buildPeriodCompare(rows, period, { year: 2026, month: 10 }).totalA).toBe(45);
    expect(buildCompareSeries(rows, period, { year: 2026, month: 10 }, 'all', 11)[0].data).toEqual([
      45,
    ]);
    const stats = buildSalesStats(rows, { ...period, scope: 'all' });
    expect(stats.kpi.current).toBe(45);
    expect(stats.catShares.reduce((s, c) => s + c.value, 0)).toBe(45);
  });

  test('구성품 사용량: 데이터가 없거나 콤보가 없으면 빈 배열, 판매량은 그대로', () => {
    expect(buildSalesStats([], { ...period, scope: 'all' }).componentUsage).toEqual([]);
    const plain = buildSalesStats([source, standalone], { ...period, scope: 'all' });
    expect(plain.componentUsage).toEqual([]);
    const withVirtual = buildSalesStats(rows, { ...period, scope: 'all' });
    expect(withVirtual.kpi).toEqual(plain.kpi);
    expect(withVirtual.catShares).toEqual(plain.catShares);
    expect(withVirtual.groupRanking).toEqual(plain.groupRanking);
  });

  test('구성품 사용량은 따로 남고 엑셀 요약에 따로 적힌다', () => {
    const stats = buildSalesStats(rows, { ...period, scope: 'all' });
    expect(stats.componentUsage).toEqual([{ name: '콘코울슬로', quantity: 80 }]);
    expect(buildSalesStats(rows, { ...period, scope: '피자' }).componentUsage).toEqual([]);
    const sheets = buildSalesReportWorkbookSheets({
      periodLabel: '2026년 11월',
      scope: 'all',
      componentUsage: stats.componentUsage,
      opts: { rankTable: true },
    });
    expect(sheets[0].rows).toContainEqual(['구성품 사용량(판매량 미포함) · 콘코울슬로', 80]);
  });
});
