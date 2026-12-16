/**
 * B-15: deleteIngredient cascade — 식자재 스냅샷 + undo 복원
 * B-1:  deleteMenuMaster cascade — cost_selling_prices·menu_recipes·nutrition_menu_ref
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

// ── DB 상태 ──────────────────────────────────────────────
let stores = {};
let deleteByIdError = null;

function storeRows(name) {
  return (stores[name] ??= []);
}

function dbGetAll(name) {
  return Promise.resolve([...storeRows(name)]);
}

function dbHasStore(name) {
  return name in stores;
}

// 트랜잭션 내 getAll() 요청 큐 — work() 종료 후 onsuccess를 flush해 IDB 요청 수명을 흉내낸다.
let pendingGetAll = [];

function makeObjectStore(storeName) {
  return {
    delete(id) {
      stores[storeName] = stores[storeName].filter(r => r.id !== id);
    },
    put(record) {
      const idx = stores[storeName].findIndex(r => r.id === record.id);
      if (idx >= 0) stores[storeName][idx] = record;
      else stores[storeName].push(record);
    },
    add(record) {
      stores[storeName].push(record);
    },
    getAll() {
      // 실제 IDB처럼 호출 시점 스냅샷을 담은 요청 객체를 반환한다.
      const req = { result: [...storeRows(storeName)], onsuccess: null, onerror: null };
      pendingGetAll.push(req);
      return req;
    },
  };
}

function dbRunTransaction(storeNames, mode, work) {
  const nameList = Array.isArray(storeNames) ? storeNames : [storeNames];
  pendingGetAll = [];
  const tx = {
    objectStore(name) {
      if (!nameList.includes(name)) throw new Error(`unexpected store: ${name}`);
      return makeObjectStore(name);
    },
  };
  work(tx);
  // work()가 등록한 getAll 요청의 onsuccess를 순서대로 실행(트랜잭션 완료 전 단계).
  while (pendingGetAll.length) {
    const req = pendingGetAll.shift();
    req.onsuccess?.();
  }
  return Promise.resolve();
}

jest.unstable_mockModule('@/lib/db', () => ({
  hasStore: jest.fn(name => dbHasStore(name)),
  getAll: jest.fn(name => dbGetAll(name)),
  getByIndex: jest.fn((store, index, value) =>
    Promise.resolve(storeRows(store).filter(r => r[index] === value))
  ),
  runTransaction: jest.fn((storeNames, mode, work) => dbRunTransaction(storeNames, mode, work)),
  put: jest.fn((storeName, record) => {
    storeRows(storeName).push(record);
    return Promise.resolve();
  }),
  deleteById: jest.fn((storeName, id) => {
    if (deleteByIdError?.storeName === storeName) {
      return Promise.reject(deleteByIdError.error);
    }
    stores[storeName] = stores[storeName].filter(r => r.id !== id);
    return Promise.resolve();
  }),
}));

const emitPriceChange = jest.fn();
jest.unstable_mockModule('@/lib/price/price-events', () => ({
  emitPriceChange,
  emitPriceUpload: emitPriceChange,
  onPriceChange: jest.fn(),
  onPriceUpload: jest.fn(),
}));

jest.unstable_mockModule('@/lib/work-log', () => ({
  logWork: jest.fn().mockResolvedValue(undefined),
}));

jest.unstable_mockModule('@/lib/active-brand', () => ({
  getActiveBrandId: () => 'main',
}));

// ── 모듈 ─────────────────────────────────────────────────

jest.unstable_mockModule('@/lib/auth/guard', () => ({
  assertActiveAdmin: async () => {},
}));

const { deleteMenuRefsByMenuCode } = await import('../../lib/nutrition/values/store.js');
const dbModule = await import('@/lib/db');

const { deleteIngredient, bulkDeleteIngredients } = await import('../../lib/ingredient/store.js');
const { deleteMenuMaster, getMenuDeletePlan, upsertMenuMaster } =
  await import('../../lib/menu-master/store.js');

// ── deleteIngredient — 식자재 스냅샷 ────────────────────

describe('deleteIngredient cascade (B-15)', () => {
  beforeEach(() => {
    deleteByIdError = null;
    stores = {
      cost_ingredients: [{ id: 1, productCode: 'PC-001', ingredientName: '밀가루' }],
      nutrition_allergy_links: [],
    };
  });

  test('반환값이 { ingredient, cascadeErrors } 형태다', async () => {
    const result = await deleteIngredient(1);
    expect(result).toMatchObject({
      ingredient: { id: 1, productCode: 'PC-001', ingredientName: '밀가루' },
      cascadeErrors: [],
    });
  });

  test('식자재 삭제 후에도 반환 스냅샷은 삭제 전 원본 값을 담는다', async () => {
    const result = await deleteIngredient(1);
    expect(result.ingredient).toMatchObject({
      id: 1,
      productCode: 'PC-001',
      ingredientName: '밀가루',
    });
  });

  test('없는 id면 null 반환', async () => {
    const result = await deleteIngredient(999);
    expect(result).toBeNull();
  });

  test('productCode 없는 식자재도 원본 스냅샷만 반환한다', async () => {
    stores.cost_ingredients.push({ id: 2, ingredientName: '수동항목' });
    const result = await deleteIngredient(2);
    expect(result).toMatchObject({
      ingredient: { id: 2, ingredientName: '수동항목' },
      cascadeErrors: [],
    });
  });

  test('일괄 삭제는 항목별 실패를 삼키지 않고 failures에 담는다', async () => {
    stores.cost_ingredients.push({ id: 2, productCode: 'PC-002', ingredientName: '소스' });

    const result = await bulkDeleteIngredients([1, 999, 2]);

    expect(result.removed).toHaveLength(2);
    expect(result.failures).toEqual([{ id: 999, message: '항목을 찾을 수 없습니다' }]);
    expect(result.removed.every(item => item.cascadeErrors.length === 0)).toBe(true);
  });

  test('일괄 삭제는 단가 알림을 끝난 뒤 한 번만 보낸다', async () => {
    stores.cost_ingredients.push({ id: 2, productCode: 'PC-002', ingredientName: '소스' });
    emitPriceChange.mockClear();
    await bulkDeleteIngredients([1, 2]);
    expect(emitPriceChange).toHaveBeenCalledTimes(1);
  });

  test('지운 것이 없으면 알리지 않고, 단건 삭제는 바로 알린다', async () => {
    emitPriceChange.mockClear();
    await bulkDeleteIngredients([999]);
    expect(emitPriceChange).not.toHaveBeenCalled();
    await deleteIngredient(1);
    expect(emitPriceChange).toHaveBeenCalledTimes(1);
  });

  test('productCode를 가진 식자재 삭제 시 레시피/세트그룹/엣지도우에 남은 참조를 제거한다', async () => {
    stores.menu_recipes = [
      {
        id: 10,
        menuCode: 'PZ-001',
        components: [{ productCode: 'PC-001' }, { productCode: 'PC-999' }],
      },
      { id: 11, menuCode: 'PZ-002', components: [{ productCode: 'PC-999' }] },
    ];
    stores.cost_recipe_groups = [{ id: 20, ingredients: [{ productCode: 'pc-001' }] }];
    stores.cost_edge_dough = [{ id: 30, components: [{ productCode: 'PC-001' }] }];

    const result = await deleteIngredient(1);

    expect(result).toMatchObject({ recipeRemoved: 1, groupRemoved: 1, edgeRemoved: 1 });
    expect(stores.menu_recipes.find(r => r.id === 10).components).toEqual([
      { productCode: 'PC-999' },
    ]);
    expect(stores.menu_recipes.find(r => r.id === 11).components).toEqual([
      { productCode: 'PC-999' },
    ]);
    expect(stores.cost_recipe_groups[0].ingredients).toEqual([]);
    expect(stores.cost_edge_dough[0].components).toEqual([]);
    expect(stores.cost_ingredients.find(r => r.id === 1)).toBeUndefined();
  });
});

// ── deleteMenuRefsByMenuCode ─────────────────────────────

describe('deleteMenuRefsByMenuCode (B-1 nutrition cascade)', () => {
  beforeEach(() => {
    stores = {
      nutrition_menu_ref: [
        { id: 1, menuCode: 'PZ-001', menuName: '피자A' },
        { id: 2, menuCode: 'PZ-001', menuName: '피자A 복사본' },
        { id: 3, menuCode: 'PZ-002', menuName: '피자B' },
      ],
      nutrition_raw_values: [
        { id: 10, menuCode: 'PZ-001', crustType: '씬' },
        { id: 11, menuCode: 'PZ-001', crustType: '석쇠' },
        { id: 12, menuCode: 'PZ-002', crustType: '씬' },
      ],
    };
  });

  test('해당 menuCode의 nutrition_menu_ref 전부 삭제', async () => {
    await deleteMenuRefsByMenuCode('PZ-001');
    const refs = stores.nutrition_menu_ref;
    expect(refs.every(r => r.menuCode !== 'PZ-001')).toBe(true);
    expect(refs.find(r => r.menuCode === 'PZ-002')).toBeDefined();
  });

  test('해당 menuCode의 nutrition_raw_values 전부 삭제', async () => {
    await deleteMenuRefsByMenuCode('PZ-001');
    const rawVals = stores.nutrition_raw_values;
    expect(rawVals.every(r => r.menuCode !== 'PZ-001')).toBe(true);
    expect(rawVals.find(r => r.menuCode === 'PZ-002')).toBeDefined();
  });

  test('menuCode 없으면 no-op', async () => {
    const before = stores.nutrition_menu_ref.length;
    await deleteMenuRefsByMenuCode('');
    expect(stores.nutrition_menu_ref.length).toBe(before);
  });
});

// ── deleteMenuMaster — 판매가/원가/영양 cascade ─────────────

describe('deleteMenuMaster cascade (B-1)', () => {
  beforeEach(() => {
    deleteByIdError = null;
    dbModule.runTransaction.mockClear();
    stores = {
      menu_master: [{ id: 100, menuCode: 'PZ-001', menuName: '피자A' }],
      cost_selling_prices: [
        { id: 1, menuCode: 'PZ-001', price: 10000 },
        { id: 2, menuCode: 'PZ-002', price: 12000 },
      ],
      menu_recipes: [
        { id: 3, menuCode: 'PZ-001', recipeName: '피자A 레시피' },
        { id: 4, menuCode: 'PZ-002', recipeName: '피자B 레시피' },
      ],
      nutrition_menu_ref: [
        { id: 5, menuCode: 'PZ-001', menuName: '피자A' },
        { id: 6, menuCode: 'PZ-002', menuName: '피자B' },
      ],
      nutrition_raw_values: [
        { id: 7, menuCode: 'PZ-001', crustType: '석쇠' },
        { id: 8, menuCode: 'PZ-002', crustType: '석쇠' },
      ],
    };
  });

  test('메뉴마스터 삭제 시 연결된 판매가, 원가 레시피, 영양 참조를 정리한다', async () => {
    const result = await deleteMenuMaster(100);

    expect(result).toEqual({ cascadeErrors: [] });
    expect(stores.menu_master).toEqual([]);
    expect(stores.cost_selling_prices).toEqual([{ id: 2, menuCode: 'PZ-002', price: 12000 }]);
    expect(stores.menu_recipes).toEqual([
      { id: 4, menuCode: 'PZ-002', recipeName: '피자B 레시피' },
    ]);
    expect(stores.nutrition_menu_ref).toEqual([{ id: 6, menuCode: 'PZ-002', menuName: '피자B' }]);
    expect(stores.nutrition_raw_values).toEqual([{ id: 8, menuCode: 'PZ-002', crustType: '석쇠' }]);
  });

  test('같은 DB cascade store를 하나의 transaction으로 묶는다', async () => {
    await deleteMenuMaster(100);

    expect(dbModule.runTransaction).toHaveBeenCalledTimes(1);
    expect(dbModule.runTransaction).toHaveBeenCalledWith(
      [
        'menu_master',
        'cost_selling_prices',
        'menu_recipes',
        'nutrition_menu_ref',
        'nutrition_raw_values',
      ],
      'readwrite',
      expect.any(Function)
    );
  });

  test('삭제 전에 연결 판매가, 원가 레시피, 영양 데이터 영향 건수를 계산한다', async () => {
    const plan = await getMenuDeletePlan(100);

    expect(plan).toMatchObject({
      menuCode: 'PZ-001',
      linkedCounts: {
        cost_selling_prices: 1,
        menu_recipes: 1,
        nutrition_menu_ref: 1,
        nutrition_raw_values: 1,
      },
      totalLinkedRows: 4,
    });
  });
});

// ── upsertMenuMaster — menuCode 변경 cascade ──────────────

describe('upsertMenuMaster menuCode cascade', () => {
  beforeEach(() => {
    deleteByIdError = null;
    dbModule.runTransaction.mockClear();
    stores = {
      menu_master: [
        {
          id: 100,
          menuCode: 'PZ-OLD',
          menuName: '이전 피자',
          category: '피자',
          size: 'L',
          price: 19000,
        },
      ],
      cost_selling_prices: [
        { id: 1, menuCode: 'PZ-OLD', menuName: '이전 피자', price: 19000 },
        { id: 2, menuCode: 'PZ-KEEP', menuName: '유지 피자', price: 21000 },
      ],
      menu_recipes: [
        { id: 3, menuCode: 'PZ-OLD', menuName: '이전 피자', components: [] },
        { id: 4, menuCode: 'PZ-KEEP', menuName: '유지 피자', components: [] },
      ],
      nutrition_menu_ref: [
        { id: 5, menuCode: 'PZ-OLD', menuName: '이전 피자' },
        { id: 6, menuCode: 'PZ-KEEP', menuName: '유지 피자' },
      ],
      nutrition_raw_values: [
        { id: 7, menuCode: 'PZ-OLD', menuName: '이전 피자', crustType: '석쇠L' },
        { id: 8, menuCode: 'PZ-KEEP', menuName: '유지 피자', crustType: '석쇠L' },
      ],
    };
  });

  test('메뉴코드 변경 시 연결된 판매가, 원가 레시피, 영양 기준/원값을 함께 갱신한다', async () => {
    const result = await upsertMenuMaster({
      id: 100,
      menuCode: 'PZ-NEW',
      menuName: '새 피자',
      category: '피자',
      size: 'L',
      price: 20000,
    });

    expect(result).toMatchObject({
      id: 100,
      mode: 'update',
      cascadedMenuCode: {
        from: 'PZ-OLD',
        to: 'PZ-NEW',
        updated: {
          cost_selling_prices: 1,
          menu_recipes: 1,
          nutrition_menu_ref: 1,
          nutrition_raw_values: 1,
        },
      },
    });
    expect(stores.menu_master[0]).toMatchObject({ id: 100, menuCode: 'PZ-NEW' });
    expect(stores.cost_selling_prices.find(row => row.id === 1)).toMatchObject({
      menuCode: 'PZ-NEW',
      menuName: '새 피자',
    });
    expect(stores.menu_recipes.find(row => row.id === 3)).toMatchObject({
      menuCode: 'PZ-NEW',
      menuName: '새 피자',
    });
    expect(stores.nutrition_menu_ref.find(row => row.id === 5)).toMatchObject({
      menuCode: 'PZ-NEW',
      menuName: '새 피자',
    });
    expect(stores.nutrition_raw_values.find(row => row.id === 7)).toMatchObject({
      menuCode: 'PZ-NEW',
      menuName: '새 피자',
    });
    expect(stores.cost_selling_prices.find(row => row.id === 2)).toMatchObject({
      menuCode: 'PZ-KEEP',
    });
    expect(dbModule.runTransaction).toHaveBeenCalledWith(
      [
        'menu_master',
        'cost_selling_prices',
        'menu_recipes',
        'nutrition_menu_ref',
        'nutrition_raw_values',
      ],
      'readwrite',
      expect.any(Function)
    );
  });

  test('변경 대상 menuCode가 이미 메뉴마스터에 있으면 저장하지 않는다', async () => {
    stores.menu_master.push({ id: 101, menuCode: 'PZ-NEW', menuName: '중복 피자' });

    await expect(
      upsertMenuMaster({
        id: 100,
        menuCode: 'PZ-NEW',
        menuName: '새 피자',
        category: '피자',
      })
    ).rejects.toThrow('이미 같은 menuCode가 있습니다');

    expect(stores.menu_master.find(row => row.id === 100)).toMatchObject({ menuCode: 'PZ-OLD' });
    expect(dbModule.runTransaction).not.toHaveBeenCalled();
  });

  test('변경 대상 menuCode가 연결 데이터에 남아 있으면 저장하지 않는다', async () => {
    stores.menu_recipes.push({ id: 9, menuCode: 'PZ-NEW', menuName: '고아 레시피' });

    await expect(
      upsertMenuMaster({
        id: 100,
        menuCode: 'PZ-NEW',
        menuName: '새 피자',
        category: '피자',
      })
    ).rejects.toThrow('연결 데이터에 같은 menuCode가 이미 있습니다: menu_recipes');

    expect(stores.menu_master.find(row => row.id === 100)).toMatchObject({ menuCode: 'PZ-OLD' });
    expect(stores.menu_recipes.find(row => row.id === 3)).toMatchObject({ menuCode: 'PZ-OLD' });
    expect(dbModule.runTransaction).not.toHaveBeenCalled();
  });
});

// ── upsertMenuMaster — 영양성분 base 코드(피자 L/R 형제 규격) + 레시피 이력 캐스케이드 ──
//
// nutrition_menu_ref/nutrition_raw_values는 사이즈 접미사를 뗀 "base" 코드로 저장된다
// (P-OR-005-L, P-OR-005-R 둘 다 P-OR-005 하나를 공유). 한쪽 규격만 코드를 바꾸면 다른
// 규격이 아직 옛 base를 쓰고 있으므로 영양 데이터는 그대로 둬야 하고, 두 규격이 모두
// 옮겨졌을 때만(형제가 없을 때) 영양 데이터도 함께 옮긴다. menu_recipe_versions는
// history라 항상 함께 옮기되(충돌해도 병합), 메뉴 삭제 시에는 지우지 않는다.
describe('upsertMenuMaster — 영양성분 base 코드·레시피 이력 캐스케이드', () => {
  beforeEach(() => {
    deleteByIdError = null;
    dbModule.runTransaction.mockClear();
    stores = {
      menu_master: [
        {
          id: 100,
          menuCode: 'P-OR-005-L',
          menuName: '오리지널피자',
          category: '피자',
          size: 'L',
        },
        {
          id: 101,
          menuCode: 'P-OR-005-R',
          menuName: '오리지널피자',
          category: '피자',
          size: 'R',
        },
      ],
      cost_selling_prices: [
        { id: 1, menuCode: 'P-OR-005-L', price: 19000 },
        { id: 2, menuCode: 'P-OR-005-R', price: 15000 },
      ],
      menu_recipes: [
        { id: 3, menuCode: 'P-OR-005-L', components: [] },
        { id: 4, menuCode: 'P-OR-005-R', components: [] },
      ],
      menu_recipe_versions: [{ id: 9, menuCode: 'P-OR-005-L', menuName: '오리지널피자' }],
      nutrition_menu_ref: [{ id: 5, menuCode: 'P-OR-005', menuName: '오리지널피자' }],
      nutrition_raw_values: [{ id: 7, menuCode: 'P-OR-005', crustType: '석쇠L' }],
    };
  });

  test('1. L만 코드를 바꾸면 R이 아직 같은 base를 써서 영양성분은 옮기지 않는다', async () => {
    const result = await upsertMenuMaster({
      id: 100,
      menuCode: 'P-PS-005-L',
      menuName: '프리미엄피자',
      category: '피자',
      size: 'L',
    });

    expect(result.cascadedMenuCode).toMatchObject({
      from: 'P-OR-005-L',
      to: 'P-PS-005-L',
      updated: { cost_selling_prices: 1, menu_recipes: 1, menu_recipe_versions: 1 },
      skipped: { nutrition: 'sibling' },
    });
    expect(result.cascadedMenuCode.updated.nutrition_menu_ref).toBeUndefined();
    expect(stores.cost_selling_prices.find(r => r.id === 1)).toMatchObject({
      menuCode: 'P-PS-005-L',
    });
    expect(stores.menu_recipe_versions.find(r => r.id === 9)).toMatchObject({
      menuCode: 'P-PS-005-L',
    });
    expect(stores.nutrition_menu_ref.find(r => r.id === 5)).toMatchObject({
      menuCode: 'P-OR-005',
    });
    expect(stores.nutrition_raw_values.find(r => r.id === 7)).toMatchObject({
      menuCode: 'P-OR-005',
    });
  });

  test('2. 이어서 R도 같은 base로 바꾸면(더 이상 형제가 없음) 영양성분이 함께 옮겨간다', async () => {
    await upsertMenuMaster({
      id: 100,
      menuCode: 'P-PS-005-L',
      menuName: '프리미엄피자',
      category: '피자',
      size: 'L',
    });

    const result = await upsertMenuMaster({
      id: 101,
      menuCode: 'P-PS-005-R',
      menuName: '프리미엄피자',
      category: '피자',
      size: 'R',
    });

    expect(result.cascadedMenuCode).toMatchObject({
      updated: {
        cost_selling_prices: 1,
        menu_recipes: 1,
        nutrition_menu_ref: 1,
        nutrition_raw_values: 1,
      },
      skipped: {},
    });
    expect(stores.nutrition_menu_ref.find(r => r.id === 5)).toMatchObject({
      menuCode: 'P-PS-005',
    });
    expect(stores.nutrition_raw_values.find(r => r.id === 7)).toMatchObject({
      menuCode: 'P-PS-005',
    });
  });

  test('3. 형제 규격이 없는 단일 규격 메뉴는 코드 변경 시 영양성분도 바로 옮겨간다', async () => {
    stores.menu_master = [{ id: 200, menuCode: 'S-001', menuName: '사이드', category: '사이드' }];
    stores.nutrition_menu_ref = [{ id: 50, menuCode: 'S-001', menuName: '사이드' }];
    stores.nutrition_raw_values = [];
    stores.cost_selling_prices = [];
    stores.menu_recipes = [];
    stores.menu_recipe_versions = [];

    const result = await upsertMenuMaster({
      id: 200,
      menuCode: 'S-002',
      menuName: '사이드',
      category: '사이드',
    });

    expect(result.cascadedMenuCode.skipped).toEqual({});
    expect(stores.nutrition_menu_ref.find(r => r.id === 50)).toMatchObject({ menuCode: 'S-002' });
  });

  test('4. 옮기려는 영양성분 base 코드가 이미 다른 메뉴 것이면 저장을 막는다', async () => {
    stores.nutrition_menu_ref.push({ id: 51, menuCode: 'P-PS-005', menuName: '다른 메뉴' });
    // R도 함께 옮겨서(형제 없음) moveBase가 true가 되게 한다.
    stores.menu_master[1] = { ...stores.menu_master[1], menuCode: 'P-PS-005-R' };

    await expect(
      upsertMenuMaster({
        id: 100,
        menuCode: 'P-PS-005-L',
        menuName: '프리미엄피자',
        category: '피자',
        size: 'L',
      })
    ).rejects.toThrow('연결 데이터에 같은 menuCode가 이미 있습니다: nutrition_menu_ref');
    expect(stores.menu_master.find(r => r.id === 100)).toMatchObject({ menuCode: 'P-OR-005-L' });
  });

  test('5. 레시피 이력은 대상 코드에 이미 다른 스냅샷이 있어도 충돌 없이 병합 이동한다', async () => {
    stores.menu_recipe_versions.push({ id: 10, menuCode: 'P-PS-005-L', menuName: '이전 스냅샷' });

    const result = await upsertMenuMaster({
      id: 100,
      menuCode: 'P-PS-005-L',
      menuName: '프리미엄피자',
      category: '피자',
      size: 'L',
    });

    expect(result.cascadedMenuCode.updated.menu_recipe_versions).toBe(1);
    const versionCodes = stores.menu_recipe_versions.map(r => r.menuCode).sort();
    expect(versionCodes).toEqual(['P-PS-005-L', 'P-PS-005-L']);
  });
});

describe('getMenuDeletePlan / deleteMenuMaster — base 코드 형제 규칙 + 레시피 이력 보존', () => {
  beforeEach(() => {
    deleteByIdError = null;
    dbModule.runTransaction.mockClear();
    stores = {
      menu_master: [
        { id: 100, menuCode: 'P-OR-005-L', menuName: '오리지널피자', category: '피자', size: 'L' },
        { id: 101, menuCode: 'P-OR-005-R', menuName: '오리지널피자', category: '피자', size: 'R' },
      ],
      cost_selling_prices: [{ id: 1, menuCode: 'P-OR-005-L', price: 19000 }],
      menu_recipes: [{ id: 3, menuCode: 'P-OR-005-L', components: [] }],
      menu_recipe_versions: [{ id: 9, menuCode: 'P-OR-005-L', menuName: '오리지널피자' }],
      nutrition_menu_ref: [{ id: 5, menuCode: 'P-OR-005', menuName: '오리지널피자' }],
      nutrition_raw_values: [{ id: 7, menuCode: 'P-OR-005', crustType: '석쇠L' }],
    };
  });

  test('6. R이 남아있는 동안 L을 삭제해도 영양성분은 형제가 쓰고 있어 지우지 않는다', async () => {
    const plan = await getMenuDeletePlan(100);
    expect(plan.linkedCounts).toMatchObject({
      cost_selling_prices: 1,
      menu_recipes: 1,
      nutrition_menu_ref: 0,
      nutrition_raw_values: 0,
    });

    await deleteMenuMaster(100);
    expect(stores.menu_master.find(r => r.id === 100)).toBeUndefined();
    expect(stores.cost_selling_prices).toEqual([]);
    expect(stores.menu_recipes).toEqual([]);
    // 형제(R)가 아직 같은 base를 쓰므로 영양성분은 그대로 남는다.
    expect(stores.nutrition_menu_ref).toHaveLength(1);
    expect(stores.nutrition_raw_values).toHaveLength(1);
    // 레시피 이력은 애초에 삭제 대상이 아니다(복구 배너가 참조).
    expect(stores.menu_recipe_versions).toHaveLength(1);
  });

  test('형제가 없으면(마지막 규격) 삭제 시 영양성분도 함께 지운다', async () => {
    stores.menu_master = [stores.menu_master[0]]; // R 제거 — L이 유일한 규격

    const plan = await getMenuDeletePlan(100);
    expect(plan.linkedCounts).toMatchObject({ nutrition_menu_ref: 1, nutrition_raw_values: 1 });

    await deleteMenuMaster(100);
    expect(stores.nutrition_menu_ref).toEqual([]);
    expect(stores.nutrition_raw_values).toEqual([]);
    expect(stores.menu_recipe_versions).toHaveLength(1);
  });
});
