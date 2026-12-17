/**
 * 과거(기준일) 원가 규칙 재현·회귀 테스트 (2026-12-16)
 *  - 기준일 원가에는 그날(또는 그 전) 제때 단가만 쓴다. 미래 파일 단가, 고정 단가(pinnedPrice),
 *    레시피 구성품에 저장된 최신 단가(component.unitPrice)는 쓰지 않는다.
 *  - 2026-12-16 결정(same-at-both): 단가 파일 기록이 없는 수동 단가만 있는 식자재(양파)는 지금 수동 단가를
 *    두 시점에 같게 넣고 "수동 단가(이력 없음) — 두 시점 동일 가정"으로 표시한다.
 *  - 그날 단가가 없는 식자재를 쓰는 메뉴는 원가·원가율을 확정값처럼 내지 않고 비교 불가로 뺀다.
 *  - 홈 "원가 변동한 메뉴"·단가 상승 알림·가격 보고서·원가 보고서가 같은 규칙을 쓴다.
 * 기대값은 손으로 계산한 숫자다.
 *  치즈 CHEESE 1000g: 10/20 10,000원 → 10/27 12,000원 (100g → 1,000 → 1,200원)
 *  양파 101: 제때 코드 없음, 수동 단가 3,000원/1000g
 *  새소스 NEWSAUCE 1000g: 10/27 파일에만 5,000원
 *  유령 GHOST: 식자재 목록에 없는 코드, 구성품에 저장된 단가 5원/g
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

jest.unstable_mockModule('@/lib/active-brand', () => ({ getActiveBrandId: () => 'main' }));
const actualDb = await import('../../lib/db/index.js');
jest.unstable_mockModule('@/lib/db', () => ({ ...actualDb, hasStore: () => true }));

const files = [
  { id: 2, updateDate: '2026-10-27' },
  { id: 1, updateDate: '2026-10-20' },
];
const rowsByFile = {
  1: [{ fileId: 1, productCode: 'CHEESE', priceWithTax: 10000 }],
  2: [
    { fileId: 2, productCode: 'CHEESE', priceWithTax: 12000 },
    { fileId: 2, productCode: 'NEWSAUCE', priceWithTax: 5000 },
  ],
};
const ingredients = [
  { id: 1, productCode: 'CHEESE', ingredientName: '치즈', baseQuantity: 1000, baseUnitType: 'g' },
  { id: 101, productCode: '', ingredientName: '양파', baseQuantity: 1000, priceOverride: 3000 },
  { id: 3, productCode: 'NEWSAUCE', ingredientName: '새소스', baseQuantity: 1000 },
];
const c = (productCode, ingredientName, quantity, unitPrice) => ({
  productCode,
  ingredientName,
  quantity,
  unit: 'g',
  ...(unitPrice != null ? { unitPrice } : {}),
});
const recipes = {
  'P-1-L': [c('CHEESE', '치즈', 100)],
  'P-2-L': [c('CHEESE', '치즈', 100), c('', '양파', 50)],
  'P-3-L': [c('NEWSAUCE', '새소스', 10, 5)],
  'P-4-L': [c('CHEESE', '치즈', 100), c('GHOST', '유령', 10, 5)],
};
const menus = Object.keys(recipes).map(menuCode => ({
  menuCode,
  menuName: `${menuCode} 피자`,
  category: '피자/오리지널',
  price: 20000,
  status: 'active',
}));
const recipeMaps = {
  pizza: new Map(
    Object.entries(recipes).map(([menuCode, components]) => [menuCode, { menuCode, components }])
  ),
};

jest.unstable_mockModule('@/lib/price', () => ({
  getPriceFiles: jest.fn(async () => files),
  getPriceRowsByFileId: jest.fn(async id => rowsByFile[id] || []),
  getCurrentPriceRows: jest.fn(async id => rowsByFile[id] || []),
}));
jest.unstable_mockModule('@/lib/ingredient', () => ({
  getAllIngredients: jest.fn(async () => ingredients),
}));
jest.unstable_mockModule('@/lib/menu-master', () => ({
  getAllMenuMaster: jest.fn(async () => menus),
}));
const actualMenuRecipes = await import('../../lib/menu-recipes/index.js');
jest.unstable_mockModule('@/lib/menu-recipes', () => ({
  ...actualMenuRecipes,
  loadMenuRecipeMaps: jest.fn(async () => recipeMaps),
}));
jest.unstable_mockModule('@/lib/cost/recipe-groups/store', () => ({
  getAllRecipeGroups: jest.fn(async () => []),
}));
const actualEdgeDough = await import('../../lib/cost/edge-dough/index.js');
jest.unstable_mockModule('@/lib/cost/edge-dough', () => ({
  ...actualEdgeDough,
  getAllEdges: jest.fn(async () => []),
}));

const { buildPastUnitPriceMap, buildUnitPriceMap } = await import('../../lib/recipe/index.js');
const { componentEffectiveUnitPrice } = await import('../../lib/cost/shared/effective-cost.js');
const { withLastKnownPriceRows } = await import('../../lib/price/carry-over.js');
const { buildPriceCostImpact } = await import('../../lib/report/price-cost-impact.js');
const { pickPriceReportFiles } = await import('../../lib/report/price-period.js');
const { getMenuCostChanges, invalidateMenuCostChangeCache } =
  await import('../../lib/stats/menu-cost-change-stats.js');
const { computeJetteUploadRises } = await import('../../lib/cost/price-rise-service.js');

const rowMap = rows => new Map(rows.map(row => [row.productCode, row]));
const pastRows = rowsByFile[1];
const allRows = [...rowsByFile[1], ...rowsByFile[2]];

beforeEach(() => invalidateMenuCostChangeCache());

describe('과거 단가 맵', () => {
  test('수동·고정 단가와 묶음 품목의 수동 대체 단가를 쓰지 않는다', () => {
    const meta = [
      ...ingredients,
      { id: 4, productCode: 'PIN', ingredientName: '고정', baseQuantity: 10, pinnedPrice: 900 },
      {
        id: 5,
        productCode: 'SET',
        ingredientName: '묶음',
        baseQuantity: 1,
        compositeOf: ['CHEESE', 'NONE'],
        priceOverride: 777,
      },
    ];
    const current = buildUnitPriceMap(meta, rowMap(pastRows));
    const past = buildPastUnitPriceMap(meta, rowMap(pastRows));
    expect(current.get('101').unitPrice).toBe(3);
    expect(current.get('PIN').unitPrice).toBe(90);
    expect(current.get('SET').priceWithTax).toBe(777);
    expect(past.get('CHEESE').unitPrice).toBe(10);
    expect(past.get('101').unitPrice).toBeNull();
    expect(past.get('PIN').unitPrice).toBeNull();
    expect(past.get('SET').unitPrice).toBeNull();
  });

  test('구성품에 저장된 최신 단가는 현재 원가에만 쓰고 과거 원가에는 쓰지 않는다', () => {
    const ghost = c('GHOST', '유령', 10, 5);
    expect(componentEffectiveUnitPrice(ghost, buildUnitPriceMap(ingredients, new Map()))).toBe(5);
    expect(componentEffectiveUnitPrice(ghost, buildPastUnitPriceMap(ingredients, new Map()))).toBe(
      null
    );
  });

  test('이어 쓰는 단가는 그 날짜 이전 파일에서만 가져온다(미래 파일 단가 금지)', () => {
    const rows = withLastKnownPriceRows(files, allRows, 1);
    expect(rows.map(row => row.productCode)).toEqual(['CHEESE']);
    expect(rows[0].priceWithTax).toBe(10000);
    const later = withLastKnownPriceRows(files, rowsByFile[2].slice(0, 1).concat(pastRows), 2);
    expect(later.map(row => [row.productCode, row.priceWithTax])).toEqual([['CHEESE', 12000]]);
  });
});

describe('홈 원가 변동한 메뉴 · 단가 상승 알림', () => {
  test('그날 단가가 없는 식자재를 쓰는 메뉴는 변동 목록에서 빼고 비교 불가로 센다', async () => {
    const result = await getMenuCostChanges();
    // 새소스 피자(기준일 단가 없음)·유령 피자(연결 안 된 구성품)는 비교 불가.
    // 양파 피자: 치즈 1,000 → 1,200 + 양파 50g × 3원(수동, 두 시점 동일) 150 = 1,150 → 1,350
    expect(result.items.map(item => [item.menuCode, item.beforeCost, item.afterCost])).toEqual([
      ['P-1-L', 1000, 1200],
      ['P-2-L', 1150, 1350],
    ]);
    expect(result.notComparable).toBe(2);
    expect(result.missingIngredients.map(item => [item.name, item.reason])).toEqual([
      ['새소스', 'file'],
      ['연결 안 된 구성품', 'unlinked'],
    ]);
    expect(result.missingIngredients[0]).toMatchObject({ side: 'base', date: '2026-10-20' });
    expect(result.items[0].manualAssumed).toBeUndefined();
    expect(result.items[1].manualAssumed).toEqual([{ key: '101', productCode: '', name: '양파' }]);
    expect(result.manualAssumedIngredients).toEqual([
      { key: '101', productCode: '', name: '양파' },
    ]);
  });

  test('단가 상승 알림도 같은 규칙으로 비교 가능한 메뉴만 상승으로 센다', async () => {
    const result = await computeJetteUploadRises('2026-10-27');
    expect(result.items.map(item => [item.menuCode, item.beforeCost, item.afterCost])).toEqual([
      ['P-1-L', 1000, 1200],
      ['P-2-L', 1150, 1350],
    ]);
    expect(result.notComparable).toBe(2);
    expect(result.items[1].manualAssumed.map(item => item.name)).toEqual(['양파']);
  });
});

describe('가격 보고서 기간 지정(과거 → 과거)', () => {
  test('기간 끝이 최신 파일이 아니면 비교일도 과거 규칙 — 수동 단가만 있는 식자재는 양쪽 같은 수동 단가', () => {
    const three = [{ id: 3, updateDate: '2026-11-03' }, ...files];
    const picked = pickPriceReportFiles(three, {
      mode: 'custom',
      from: '2026-10-21',
      to: '2026-10-30',
    });
    expect(picked).toMatchObject({ latestIsCurrent: false });
    expect([picked.base.id, picked.latest.id]).toEqual([1, 2]);
    expect(pickPriceReportFiles(three, { mode: 'week' }).latestIsCurrent).toBe(true);

    const impact = buildPriceCostImpact({
      baseRows: pastRows,
      latestRows: rowsByFile[2],
      ingredients,
      detailMaps: {
        pizza: new Map(
          [...recipeMaps.pizza].map(([code, recipe]) => [
            code,
            { ...recipe, menuName: `${code} 피자`, category: '피자/오리지널', size: 'L' },
          ])
        ),
      },
      recipeGroups: [],
      edges: [],
      latestIsCurrent: false,
      dates: { base: '2026-10-20', latest: '2026-10-27' },
    });
    // 치즈 100g 1,000 → 1,200 · 양파 50g × 3원 = 150원 두 시점 동일
    expect(impact.menus.map(menu => [menu.code, menu.before, menu.after])).toEqual([
      ['P-1-L', 1000, 1200],
      ['P-2-L', 1150, 1350],
    ]);
    expect(impact.menus[1].manualAssumed.map(item => item.name)).toEqual(['양파']);
    expect(impact.notComparable.some(menu => menu.code === 'P-2-L')).toBe(false);
  });
});
