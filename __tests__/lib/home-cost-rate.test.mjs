import { describe, expect, test } from '@jest/globals';

const { buildUnitPriceMap } = await import('@/lib/recipe');
const { buildHomeCostRateItems } = await import('@/lib/stats/home-cost-rate');
const { buildCanonicalCostRateItems } = await import('@/lib/stats/canonical-cost-rate');

// 직접 구성품 100g×10원 = 1000원, 공통묶음 50g×10원 = 500원 → 마진표·메뉴마스터는 1500원
const ingredients = [
  {
    id: 1,
    productCode: 'A',
    ingredientName: '치즈',
    baseQuantity: 1000,
    baseUnitType: 'g',
    priceOverride: 10000,
  },
];
const unitPriceMap = buildUnitPriceMap(ingredients, new Map());
const menu = {
  menuCode: 'P-OR-001-L',
  menuName: '시험 피자',
  category: '피자/오리지널',
  size: 'L',
  price: 10000,
  status: 'active',
};
const recipes = [
  {
    menuCode: 'P-OR-001-L',
    menuName: '시험 피자',
    size: 'L',
    category: '피자/오리지널',
    components: [{ productCode: 'A', ingredientName: '치즈', quantity: 100, unit: 'g' }],
    selectedRecipeGroupIds: ['G1'],
  },
];
const recipeGroups = [
  {
    id: 'G1',
    name: '공통 토핑',
    defaultCategories: ['피자/오리지널'],
    ingredients: [{ productCode: 'A', ingredientName: '치즈', quantities: { L: 50 }, unit: 'g' }],
  },
];
const base = {
  recipes,
  sellingPrices: [{ menuCode: 'P-OR-001-L', menuName: '시험 피자', size: 'L', price: 10000 }],
  unitPriceMap,
  recipeGroups,
  ingredients,
};

describe('홈 원가율 항목 (정책 D1)', () => {
  test('메뉴마스터가 있으면 공통묶음 원가까지 포함한다', async () => {
    const [item] = await buildHomeCostRateItems({ ...base, menus: [menu] });
    expect(item).toMatchObject({ menuCode: 'P-OR-001-L', cost: 1500, costRate: 15 });
  });

  test('예전 계산은 직접 구성품만 봐서 공통묶음이 빠졌다', () => {
    const [item] = buildCanonicalCostRateItems(base);
    expect(item.cost).toBe(1000);
  });

  test('단종·숨김 메뉴는 뺀다', async () => {
    const items = await buildHomeCostRateItems({
      ...base,
      menus: [
        menu,
        { ...menu, menuCode: 'X-1', status: 'discontinued' },
        { ...menu, menuCode: 'X-2', hidden: true },
      ],
    });
    expect(items.map(item => item.menuCode)).toEqual(['P-OR-001-L']);
  });

  test('메뉴마스터가 비어 있으면 레시피 기준 종전 계산으로 돌아간다', async () => {
    const items = await buildHomeCostRateItems({ ...base, menus: [] });
    expect(items).toHaveLength(1);
    expect(items[0].cost).toBe(1000);
  });
});
