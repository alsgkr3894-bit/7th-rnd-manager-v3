import { jest } from '@jest/globals';

const state = {
  recipes: [],
  prices: [],
  menus: [],
  stores: new Set(['menu_recipes', 'cost_selling_prices', 'menu_master']),
};

const getAllMenuRecipes = jest.fn(async () => state.recipes);
const getAllMenuPrices = jest.fn(async () => state.prices);
const getAllMenuMaster = jest.fn(async () => state.menus);
const hasStore = jest.fn(storeName => state.stores.has(storeName));

jest.unstable_mockModule('@/lib/menu-recipes/store', () => ({
  getAllMenuRecipes,
}));

jest.unstable_mockModule('@/lib/cost/menu-price/store', () => ({
  getAllMenuPrices,
}));

jest.unstable_mockModule('@/lib/menu-master', () => ({
  getAllMenuMaster,
}));

jest.unstable_mockModule('@/lib/db', () => ({
  hasStore,
}));

jest.unstable_mockModule('@/lib/menu-master/recipe-summary', () => ({
  loadLatestUnitPriceMap: async () => state.unitPriceMap,
  summarizeMenuEdge: () => null,
}));

jest.unstable_mockModule('@/lib/cost/edge-dough', () => ({
  getAllEdges: async () => [],
}));

jest.unstable_mockModule('@/lib/cost/recipe-groups/store', () => ({
  getAllRecipeGroups: async () => state.groups,
}));

jest.unstable_mockModule('@/lib/menu-recipes', () => ({
  normalizeSelectedRecipeGroupIds: ids => (Array.isArray(ids) ? ids : []),
}));

const { computeIngredientPriceImpact } = await import('@/lib/impact/ingredient-impact');

beforeEach(() => {
  state.recipes = [];
  state.prices = [];
  state.menus = [];
  state.groups = [];
  state.unitPriceMap = new Map();
  state.stores = new Set([
    'menu_recipes',
    'cost_selling_prices',
    'menu_master',
    'cost_recipe_groups',
  ]);
  getAllMenuRecipes.mockClear();
  getAllMenuPrices.mockClear();
  getAllMenuMaster.mockClear();
  hasStore.mockClear();
});

describe('ingredient impact preview', () => {
  test('포장가와 기준수량으로 계산한 단위단가 변화가 메뉴 원가율에 반영된다', async () => {
    state.recipes = [
      {
        menuCode: 'PZ-001',
        components: [
          { productCode: 'CHEESE', quantity: 100 },
          { productCode: 'SAUCE', quantity: 50, unitPrice: 2 },
        ],
      },
    ];
    state.prices = [{ menuCode: 'PZ-001', price: 20000 }];
    state.menus = [{ menuCode: 'PZ-001', menuName: '치즈피자' }];

    const result = await computeIngredientPriceImpact('CHEESE', 10000, 12000, {
      oldBaseQuantity: 1000,
      newBaseQuantity: 1000,
    });

    expect(result.oldUnitPrice).toBe(10);
    expect(result.newUnitPrice).toBe(12);
    expect(result.priceDelta).toBe(2000);
    expect(result.unitPriceDelta).toBe(2);
    expect(result.totalAffected).toBe(1);
    expect(result.affectedMenus[0]).toMatchObject({
      menuCode: 'PZ-001',
      menuName: '치즈피자',
      componentCount: 1,
      sellingPrice: 20000,
    });
    expect(result.affectedMenus[0].oldCostRate).toBeCloseTo(5.5);
    expect(result.affectedMenus[0].newCostRate).toBeCloseTo(6.5);
    expect(result.affectedMenus[0].delta).toBeCloseTo(1);
  });

  test('포장가는 같아도 기준수량이 바뀌면 단위단가 변화로 계산한다', async () => {
    state.recipes = [
      {
        menuCode: 'PZ-002',
        components: [{ productCode: 'CHEESE', quantity: 10 }],
      },
    ];
    state.prices = [{ menuCode: 'PZ-002', price: 10000 }];

    const result = await computeIngredientPriceImpact('CHEESE', 1234, 1234, {
      oldBaseQuantity: 100,
      newBaseQuantity: 50,
    });

    expect(result.oldUnitPrice).toBeCloseTo(12.34, 6);
    expect(result.newUnitPrice).toBeCloseTo(24.68, 6);
    expect(result.priceDelta).toBe(0);
    expect(result.unitPriceDelta).toBeCloseTo(12.34, 6);
    expect(result.affectedMenus[0].oldCostRate).toBeCloseTo(1.234, 6);
    expect(result.affectedMenus[0].newCostRate).toBeCloseTo(2.468, 6);
  });

  test('다른 재료는 최신 단가와 적용된 공통묶음까지 포함하고 단종 메뉴는 뺀다', async () => {
    state.recipes = [
      {
        menuCode: 'S-001',
        components: [
          { productCode: 'CHEESE', quantity: 100 },
          // 저장된 옛 단가 1이 아니라 최신 단가 3을 쓴다.
          { productCode: 'SAUCE', quantity: 100, unitPrice: 1 },
        ],
        selectedRecipeGroupIds: ['G1'],
      },
      { menuCode: 'S-002', components: [{ productCode: 'CHEESE', quantity: 100 }] },
    ];
    state.groups = [
      {
        id: 'G1',
        name: '포장',
        defaultCategories: ['사이드'],
        ingredients: [{ productCode: 'BOX', quantities: { 단일: 1 } }],
      },
    ];
    state.unitPriceMap = new Map([
      ['SAUCE', { unitPrice: 3 }],
      ['BOX', { unitPrice: 200 }],
    ]);
    state.prices = [{ menuCode: 'S-001', price: 10000 }];
    state.menus = [
      { menuCode: 'S-001', menuName: '사이드', category: '사이드' },
      { menuCode: 'S-002', menuName: '옛 메뉴', category: '사이드', status: 'discontinued' },
    ];

    const result = await computeIngredientPriceImpact('CHEESE', 10000, 20000, {
      oldBaseQuantity: 1000,
      newBaseQuantity: 1000,
    });

    expect(result.affectedMenus.map(menu => menu.menuCode)).toEqual(['S-001']);
    // (치즈 1000 + 소스 300 + 상자 200) / 10000
    expect(result.affectedMenus[0].oldCostRate).toBeCloseTo(15);
    expect(result.affectedMenus[0].newCostRate).toBeCloseTo(25);
  });

  test('기준수량이 없으면 잘못된 0원 영향도를 만들지 않는다', async () => {
    state.recipes = [
      {
        menuCode: 'PZ-003',
        components: [{ productCode: 'CHEESE', quantity: 10 }],
      },
    ];

    const result = await computeIngredientPriceImpact('CHEESE', 10000, 12000, {
      oldBaseQuantity: null,
      newBaseQuantity: 1000,
    });

    expect(result.totalAffected).toBe(0);
    expect(result.affectedMenus).toEqual([]);
    expect(result.oldUnitPrice).toBeNull();
    expect(result.newUnitPrice).toBe(12);
    expect(getAllMenuRecipes).not.toHaveBeenCalled();
  });
});

describe('ingredient impact — 코드 없는 옛 구성품', () => {
  test('이름으로 연결된 옛 구성품도 영향 메뉴로 잡고 새 단가로 계산한다', async () => {
    state.unitPriceMap = new Map([['CHEESE', { ingredientName: '모짜렐라', unitPrice: 10 }]]);
    state.recipes = [
      {
        menuCode: 'PZ-009',
        components: [{ ingredientName: '모짜렐라', quantity: 100, unitPrice: 10 }],
      },
    ];
    state.prices = [{ menuCode: 'PZ-009', price: 10000 }];
    state.menus = [{ menuCode: 'PZ-009', menuName: '옛 피자' }];

    const result = await computeIngredientPriceImpact('CHEESE', 10000, 20000, {
      oldBaseQuantity: 1000,
      newBaseQuantity: 1000,
    });

    expect(result.totalAffected).toBe(1);
    expect(result.affectedMenus[0].oldCostRate).toBeCloseTo(10);
    expect(result.affectedMenus[0].newCostRate).toBeCloseTo(20);
  });
});
