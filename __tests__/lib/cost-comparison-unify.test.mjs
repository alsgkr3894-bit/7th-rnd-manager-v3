/**
 * 가격 보고서 "원가 영향"과 원가 보고서 "원가 변동"이 같은 규칙(lib/report/cost-comparison.js)으로
 * 같은 숫자를 내는지. 기대값은 손으로 계산한 숫자다.
 *  치즈 CHZ 1000g: 11/20 10,000원 → 12/01 12,000원 (100g → 1,000원 → 1,200원)
 *  소스 SAU 1000g: 12/01에 처음 단가가 생김(기준일 단가 없음), 수동 단가 4,000원
 *  상자 BOX: 고정 단가 5,000원/100개, 파일 단가는 3,000 → 6,000원으로 바뀜
 * 2026-12-16 규칙: 과거(기준일) 원가는 그날 제때 단가만 쓴다. 고정 단가는 날짜별 기록이 없어
 * 그 식자재를 쓰는 메뉴는 비교 불가다. 소스는 12/01 파일에 단가 기록이 있어 "수동 단가만 있는" 식자재가
 * 아니므로 기준일 단가 없음(그날 단가 파일에 없음)으로 비교 불가다.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { withLastKnownPriceRows } from '@/lib/price/carry-over';
import { buildUnitPriceMap } from '@/lib/recipe';
import {
  buildCostComparisonPrices,
  describeMissingPrices,
  PAST_COST_SIMULATION_LABEL,
} from '@/lib/report/cost-comparison';
import { buildCostChange, buildPriceLookupsByFile } from '@/lib/report/cost-change';
import { buildPriceCostImpact } from '@/lib/report/price-cost-impact';
import { buildPriceReportWorkbookSheets } from '@/lib/report/price-export';

const CAT_KEYS = ['피자'];
const CAT_META = { 피자: { id: 'pizza', label: '피자', color: '#000' } };
const ingredients = [
  { id: 1, productCode: 'CHZ', ingredientName: '치즈', baseQuantity: 1000, baseUnitType: 'g' },
  {
    id: 2,
    productCode: 'SAU',
    ingredientName: '소스',
    baseQuantity: 1000,
    baseUnitType: 'g',
    priceOverride: 4000,
  },
  {
    id: 3,
    productCode: 'BOX',
    ingredientName: '상자',
    baseQuantity: 100,
    baseUnitType: '개',
    pinnedPrice: 5000,
  },
];
const priceFiles = [
  { id: 2, updateDate: '2026-12-01' },
  { id: 1, updateDate: '2026-11-20' },
];
const priceRows = [
  { fileId: 2, productCode: 'CHZ', priceWithTax: 12000 },
  { fileId: 2, productCode: 'SAU', priceWithTax: 5000 },
  { fileId: 2, productCode: 'BOX', priceWithTax: 6000 },
  { fileId: 1, productCode: 'CHZ', priceWithTax: 10000 },
  { fileId: 1, productCode: 'BOX', priceWithTax: 3000 },
];
const line = (productCode, ingredientName, quantity) => ({ productCode, ingredientName, quantity });
const menus = [
  {
    menuCode: 'P-OR-001-L',
    menuName: '치즈 피자',
    components: [line('CHZ', '치즈', 100), line('BOX', '상자', 1)],
  },
  {
    menuCode: 'P-OR-002-L',
    menuName: '소스 피자',
    components: [line('CHZ', '치즈', 50), line('SAU', '소스', 100)],
  },
  { menuCode: 'P-OR-003-L', menuName: '상자 피자', components: [line('BOX', '상자', 2)] },
  { menuCode: 'P-OR-004-L', menuName: '치즈만 피자', components: [line('CHZ', '치즈', 100)] },
];
const detailMaps = {
  pizza: new Map(
    menus.map(menu => [
      menu.menuCode,
      { ...menu, category: '피자/오리지널', size: 'L', components: menu.components },
    ])
  ),
};
const prices = menus.map(menu => ({
  menuCode: menu.menuCode,
  menuName: menu.menuName,
  category: '피자/오리지널',
  size: 'L',
  price: 20000,
}));
const halfHalf = {
  menuCode: 'P-HH-001-L',
  menuName: '하프앤하프',
  category: '피자/하프앤하프',
  size: 'L',
  price: 22000,
};
const DATES = { base: '2026-11-20', latest: '2026-12-01' };
const SAU_BASE = {
  key: 'SAU',
  productCode: 'SAU',
  name: '소스',
  side: 'base',
  date: '2026-11-20',
  reason: 'file',
};
const BOX_LATEST = {
  key: 'BOX',
  productCode: 'BOX',
  name: '상자',
  side: 'latest',
  date: '2026-12-01',
  reason: 'pinned',
};

function costChangeOf(priceList = prices) {
  const lookups = buildPriceLookupsByFile(priceRows, priceFiles);
  return buildCostChange({
    prices: priceList,
    ctx: {
      detailMaps,
      edges: [],
      recipeGroups: [],
      upm: buildUnitPriceMap(ingredients, lookups.get(2)),
    },
    ingredients,
    priceFiles,
    lookups,
    baseFileId: 1,
    catKeys: CAT_KEYS,
    catMeta: CAT_META,
  });
}

function priceImpactOf() {
  return buildPriceCostImpact({
    baseRows: withLastKnownPriceRows(priceFiles, priceRows, 1),
    latestRows: withLastKnownPriceRows(priceFiles, priceRows, 2),
    ingredients,
    detailMaps,
    recipeGroups: [],
    edges: [],
    latestIsCurrent: true,
    dates: DATES,
  });
}

describe('원가 비교 공통 규칙', () => {
  test('두 보고서가 같은 메뉴에 같은 기준일·최신 원가를 낸다', () => {
    const change = costChangeOf();
    const impact = priceImpactOf();
    // 치즈만 피자: 치즈 100g 1,000 → 1,200
    expect(change.menus.map(m => [m.code, m.beforeCost, m.afterCost, m.delta])).toEqual([
      ['P-OR-004-L', 1000, 1200, 200],
    ]);
    expect(impact.menus.map(m => [m.code, m.before, m.after, m.diff])).toEqual([
      ['P-OR-004-L', 1000, 1200, 200],
    ]);
    expect(impact.menus[0].causes).toEqual(['치즈']);
    expect(impact).toMatchObject({ up: 1, down: 0 });
  });

  test('고정 단가는 날짜별 기록이 없어, 그 식자재를 쓰는 메뉴는 두 보고서 모두 비교 불가', () => {
    const change = costChangeOf();
    const impact = priceImpactOf();
    for (const code of ['P-OR-001-L', 'P-OR-003-L']) {
      expect(change.menus.some(m => m.code === code)).toBe(false);
      expect(impact.menus.some(m => m.code === code)).toBe(false);
    }
    // 치즈 피자 현재 원가: 치즈 100g 1,200 + 상자 고정 50
    expect(change.notComparable.find(m => m.code === 'P-OR-001-L')).toMatchObject({
      afterCost: 1250,
      missing: [BOX_LATEST],
    });
    expect(change.ingredients.map(item => item.name)).toEqual(['치즈']);
  });

  test('기준일 단가가 없는 식자재를 쓰는 메뉴는 수동·현재 단가로 대신하지 않고 두 보고서 모두 비교 불가', () => {
    const change = costChangeOf();
    const impact = priceImpactOf();
    expect(change.missingIngredients).toEqual([SAU_BASE, BOX_LATEST]);
    expect(impact.missingIngredients).toEqual([SAU_BASE, BOX_LATEST]);
    // 소스 피자 최신 원가: 치즈 50g 600원 + 소스 100g 500원
    expect(change.notComparable.find(m => m.code === 'P-OR-002-L')).toMatchObject({
      afterCost: 1100,
      missing: [SAU_BASE],
    });
    expect(impact.notComparable.find(m => m.code === 'P-OR-002-L')).toMatchObject({
      after: 1100,
      missing: [SAU_BASE],
    });
    expect(describeMissingPrices([SAU_BASE])).toBe(
      '기준일 2026-11-20 단가 없음: 소스(SAU, 그날 단가 파일에 없음)'
    );
  });

  test('하프앤하프처럼 다른 메뉴 원가로 정해지는 메뉴도 그 식자재에 걸리면 비교 불가', () => {
    const change = costChangeOf([...prices, halfHalf]);
    expect(change.notComparable.map(m => m.code)).toContain('P-HH-001-L');
    expect(change.menus.some(m => m.code === 'P-HH-001-L')).toBe(false);
  });

  test('최신 파일에만 없는 쪽은 비교일 단가 없음으로 표시한다', () => {
    const { missing } = buildCostComparisonPrices({
      ingredients: [ingredients[0]],
      baseRowMap: new Map([['CHZ', { priceWithTax: 10000 }]]),
      latestRowMap: new Map(),
      latestIsCurrent: true,
      dates: DATES,
    });
    expect(missing).toEqual([
      {
        key: 'CHZ',
        productCode: 'CHZ',
        name: '치즈',
        side: 'latest',
        date: '2026-12-01',
        reason: 'file',
      },
    ]);
    expect(describeMissingPrices(missing)).toBe(
      '비교일 2026-12-01 단가 없음: 치즈(CHZ, 그날 단가 파일에 없음)'
    );
  });

  test('묶음 품목은 구성 코드가 하나라도 빠진 쪽을 단가 없음으로 본다', () => {
    const { missing } = buildCostComparisonPrices({
      ingredients: [
        { productCode: 'SET', ingredientName: '묶음', compositeOf: ['A', 'B'], baseQuantity: 1 },
      ],
      baseRowMap: new Map([['A', { priceWithTax: 100 }]]),
      latestRowMap: new Map([
        ['A', { priceWithTax: 100 }],
        ['B', { priceWithTax: 200 }],
      ]),
      latestIsCurrent: true,
      dates: DATES,
    });
    expect(missing).toEqual([
      {
        key: 'SET',
        productCode: 'SET',
        name: '묶음',
        side: 'base',
        date: '2026-11-20',
        reason: 'file',
      },
    ]);
  });

  test('비교일이 현재인지·날짜를 주지 않으면 조용히 기본값을 쓰지 않고 오류', () => {
    expect(() =>
      buildCostComparisonPrices({
        ingredients,
        baseRowMap: new Map(),
        latestRowMap: new Map(),
        dates: DATES,
      })
    ).toThrow('latestIsCurrent');
    expect(() =>
      buildCostComparisonPrices({
        ingredients,
        baseRowMap: new Map(),
        latestRowMap: new Map(),
        latestIsCurrent: true,
      })
    ).toThrow('날짜');
  });

  test('가격 보고서 엑셀의 원가 영향 시트에 시뮬레이션 표시·비교 불가 메뉴와 사유가 들어간다', () => {
    const sheet = buildPriceReportWorkbookSheets({
      dateRange: '2026-11-20 ~ 2026-12-01',
      changes: [],
      catSummary: [],
      costImpact: priceImpactOf(),
      opts: { costImpact: true },
    }).find(s => s.name === '원가 영향 메뉴');
    expect(sheet.rows[0][4]).toBe(`이전 ${PAST_COST_SIMULATION_LABEL}(원)`);
    expect(sheet.rows[0][9]).toBe('비고');
    expect(sheet.rows.find(row => row[1] === 'P-OR-002-L')).toEqual([
      '피자',
      'P-OR-002-L',
      '소스 피자',
      'L',
      '',
      1100,
      '',
      '',
      '',
      '비교 불가 — 기준일 2026-11-20 단가 없음: 소스(SAU, 그날 단가 파일에 없음)',
    ]);
    expect(sheet.rows[sheet.rows.length - 1][9]).toContain('실제 과거 원가가 아니라');
  });

  test('가격 보고서도 숨김 메뉴를 빼고, 두 화면 모두 비교 불가 메뉴와 시뮬레이션 표시를 보여 준다', () => {
    const read = path => readFileSync(resolve(path), 'utf8');
    expect(read('app/report/price/page.jsx')).toContain('...buildHiddenMenuCodeSet(masters)');
    for (const file of [
      'components/report/price/PriceReportPreview.jsx',
      'components/report/cost/report-view/CostReportChangeSection.jsx',
    ]) {
      expect(read(file)).toContain('describeMissingPrices(menu.missing)');
      expect(read(file)).toContain('{PAST_COST_SIMULATION_LABEL}');
    }
  });
});
