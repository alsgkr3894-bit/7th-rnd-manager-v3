import { beforeEach, describe, expect, jest, test } from '@jest/globals';

let stores = {};

function rows(name) {
  return (stores[name] ??= []);
}

function makeObjectStore(name) {
  return {
    put(record) {
      const idx = rows(name).findIndex(r => r.id === record.id);
      if (idx >= 0) rows(name)[idx] = record;
      else rows(name).push(record);
    },
    add(record) {
      if ('id' in record) throw new Error('add에는 id가 없어야 함');
      const nextId = Math.max(0, ...rows(name).map(r => r.id)) + 1;
      rows(name).push({ ...record, id: nextId });
    },
    delete(id) {
      stores[name] = rows(name).filter(r => r.id !== id);
    },
  };
}

const runTransaction = jest.fn((storeNames, mode, work) => {
  const allowed = Array.isArray(storeNames) ? storeNames : [storeNames];
  const tx = {
    objectStore(name) {
      if (!allowed.includes(name)) throw new Error(`unexpected store: ${name}`);
      return makeObjectStore(name);
    },
  };
  work(tx);
  return Promise.resolve();
});
const assertActiveAdmin = jest.fn();

jest.unstable_mockModule('@/lib/db', () => ({
  hasStore: jest.fn(name => name in stores),
  getAll: jest.fn(name => Promise.resolve([...rows(name)])),
  runTransaction,
}));

jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin }));

const { replaceIngredientProductCode, previewIngredientProductReplace } =
  await import('../../lib/ingredient/product-replace.js');

describe('replaceIngredientProductCode', () => {
  beforeEach(() => {
    runTransaction.mockClear();
    assertActiveAdmin.mockReset();
    assertActiveAdmin.mockResolvedValue();
    stores = {
      cost_ingredients: [],
      menu_recipes: [],
      cost_recipe_groups: [],
      cost_edge_dough: [],
      nutrition_topping_master: [],
    };
  });

  test('추가토핑 마스터의 연결도 새 제품코드로 옮긴다', async () => {
    stores.cost_ingredients = [{ id: 1, productCode: 'OLD01', ingredientName: '옛제품' }];
    stores.nutrition_topping_master = [
      { id: 1, toppingCode: 'T-1', toppingName: '치즈 추가', productCode: 'old01' },
      { id: 2, toppingCode: 'T-2', toppingName: '다른 토핑', productCode: 'ETC01' },
    ];

    await expect(previewIngredientProductReplace('OLD01')).resolves.toMatchObject({
      toppingCount: 1,
      totalCount: 1,
    });
    const result = await replaceIngredientProductCode('OLD01', {
      productCode: 'NEW01',
      ingredientName: '새제품',
    });

    expect(result.toppingUpdated).toBe(1);
    expect(stores.nutrition_topping_master[0]).toMatchObject({
      toppingName: '치즈 추가',
      productCode: 'NEW01',
      ingredientName: '새제품',
    });
    expect(stores.nutrition_topping_master[1]).toMatchObject({ productCode: 'ETC01' });
  });

  test('원산지·알레르기의 값과 해당 없음 표시가 어긋나지 않게 이어받는다', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'OLD01',
        ingredientName: '옛제품',
        originNone: true,
        allergens: ['AL01'],
        allergenNone: false,
      },
      {
        id: 2,
        productCode: 'NEW01',
        ingredientName: '새제품',
        origin: [{ country: '국내산' }],
        originNone: false,
        allergens: [],
        allergenNone: true,
      },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    expect(stores.cost_ingredients.find(r => r.id === 2)).toMatchObject({
      originNone: false,
      origin: [{ country: '국내산' }],
      allergenNone: true,
      allergens: [],
    });
  });

  test('새 항목에 값도 해당 없음도 없으면 기존의 해당 없음을 잇는다', async () => {
    stores.cost_ingredients = [
      { id: 1, productCode: 'OLD01', ingredientName: '옛제품', originNone: true },
      { id: 2, productCode: 'NEW01', ingredientName: '새제품', originNone: false },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    expect(stores.cost_ingredients.find(r => r.id === 2)).toMatchObject({
      originNone: true,
      origin: null,
    });
  });

  test('제조사·비고는 넘기지 않고, 기존 항목 비고에 바뀐 식자재를 남긴다', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'OLD01',
        ingredientName: '옛제품',
        manufacturer: '옛회사',
        note: '냉장',
      },
      { id: 2, productCode: 'NEW01', ingredientName: '새제품' },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });
    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    expect(stores.cost_ingredients.find(r => r.id === 2)).toMatchObject({
      manufacturer: '',
      note: '',
    });
    expect(stores.cost_ingredients.find(r => r.id === 1)).toMatchObject({
      manufacturer: '옛회사',
      note: '냉장 / 새제품(NEW01)(으)로 변경됨',
    });
  });

  test('미등록 코드로 연결하면 새 항목을 만들고 기존 항목은 남긴다', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'OLD01',
        ingredientName: '옛제품',
        manufacturer: '옛회사',
        note: '냉장',
        category: '치즈',
      },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    expect(stores.cost_ingredients).toHaveLength(2);
    expect(stores.cost_ingredients[0]).toMatchObject({
      id: 1,
      productCode: 'OLD01',
      discontinued: true,
      excluded: true,
      replacedByProductCode: 'NEW01',
      note: '냉장 / 새제품(NEW01)(으)로 변경됨',
    });
    expect(stores.cost_ingredients[1]).toMatchObject({
      id: 2,
      productCode: 'NEW01',
      category: '치즈',
      manufacturer: '',
      note: '',
      discontinued: false,
      replacedFromProductCode: 'OLD01',
    });
    expect(stores.cost_ingredients[1].replacedByProductCode).toBeUndefined();
  });

  test('이미 단종된 제품으로는 대체할 수 없다 (resurrection 방지)', async () => {
    stores.cost_ingredients = [
      { id: 1, productCode: 'OLD01', ingredientName: '옛제품' },
      { id: 2, productCode: 'NEW01', ingredientName: '이미단종', discontinued: true },
    ];

    await expect(
      replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '이미단종' })
    ).rejects.toThrow('이미 단종되었거나 숨김 처리된 제품으로는 대체할 수 없습니다.');

    expect(stores.cost_ingredients.find(r => r.id === 1)).toMatchObject({ productCode: 'OLD01' });
  });

  test('숨김 처리된 제품으로는 대체할 수 없다', async () => {
    stores.cost_ingredients = [
      { id: 1, productCode: 'OLD01', ingredientName: '옛제품' },
      { id: 2, productCode: 'NEW01', ingredientName: '숨김항목', excluded: true },
    ];

    await expect(
      replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '숨김항목' })
    ).rejects.toThrow('이미 단종되었거나 숨김 처리된 제품으로는 대체할 수 없습니다.');
  });

  test('연쇄 대체(A→B→C) 시 A의 배지도 최종 목적지 C로 갱신된다', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'A',
        ingredientName: 'A',
        discontinued: true,
        replacedByProductCode: 'B',
      },
      { id: 2, productCode: 'B', ingredientName: 'B', replacedFromProductCode: 'A' },
      { id: 3, productCode: 'C', ingredientName: 'C' },
    ];

    await replaceIngredientProductCode('B', { productCode: 'C', ingredientName: 'C' });

    const a = stores.cost_ingredients.find(r => r.productCode === 'A');
    const b = stores.cost_ingredients.find(r => r.productCode === 'B');
    const c = stores.cost_ingredients.find(r => r.productCode === 'C');
    expect(a.replacedByProductCode).toBe('C');
    expect(b.discontinued).toBe(true);
    expect(b.replacedByProductCode).toBe('C');
    expect(c.replacedFromProductCode).toBe('B');
  });

  test('되돌려 대체(B→A였다가 다시 A로)하면 A에 남은 "B로 대체됨" 표시를 지운다', async () => {
    stores.cost_ingredients = [
      { id: 1, productCode: 'A', ingredientName: 'A', replacedByProductCode: 'B' },
      { id: 2, productCode: 'B', ingredientName: 'B', replacedFromProductCode: 'A' },
    ];

    await replaceIngredientProductCode('B', { productCode: 'A', ingredientName: 'A' });

    const a = stores.cost_ingredients.find(r => r.productCode === 'A');
    const b = stores.cost_ingredients.find(r => r.productCode === 'B');
    expect(a.replacedByProductCode).toBeNull();
    expect(a.replacedFromProductCode).toBe('B');
    expect(b.replacedByProductCode).toBe('A');
  });

  test('대체 대상에 이미 있는 분류·알레르기 정보는 기존 항목이 덮어쓰지 않는다', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'OLD01',
        ingredientName: '옛제품',
        category: '토핑',
        allergens: ['AL01'],
        baseQuantity: 500,
      },
      {
        id: 2,
        productCode: 'NEW01',
        ingredientName: '새제품',
        category: '치즈',
        allergens: ['AL05'],
        baseQuantity: null,
      },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    const merged = stores.cost_ingredients.find(r => r.id === 2);
    // 대체 대상(새제품)이 이미 가진 분류·알레르기는 옛제품 값으로 덮어써지지 않는다
    expect(merged.category).toBe('치즈');
    expect(merged.allergens).toEqual(['AL05']);
    // 대체 대상에 없는 값(baseQuantity)만 기존 항목에서 이어받는다
    expect(merged.baseQuantity).toBe(500);
  });

  test('대체 대상에 없는 값만 기존 항목에서 이어받는다', async () => {
    stores.cost_ingredients = [
      { id: 1, productCode: 'OLD01', ingredientName: '옛제품', origin: [{ country: '국내산' }] },
      { id: 2, productCode: 'NEW01', ingredientName: '새제품' },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    const merged = stores.cost_ingredients.find(r => r.id === 2);
    expect(merged.origin).toEqual([{ country: '국내산' }]);
  });

  test('대체 대상에 사진이 없으면 기존 항목 사진을 유지한다 (슬롯 객체는 항상 non-null이라 통째로 덮어쓰면 안 됨)', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'OLD01',
        ingredientName: '옛제품',
        photos: { packaging: { data: 'old-packaging', name: 'a.jpg' }, detail: null, actual: null },
      },
      { id: 2, productCode: 'NEW01', ingredientName: '새제품' },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    const merged = stores.cost_ingredients.find(r => r.id === 2);
    expect(merged.photos.packaging).toMatchObject({ data: 'old-packaging' });
    expect(merged.photo).toBeNull();
  });

  test('대체 대상에 있는 사진 슬롯은 기존 항목 사진이 덮어쓰지 않고, 없는 슬롯만 이어받는다', async () => {
    stores.cost_ingredients = [
      {
        id: 1,
        productCode: 'OLD01',
        ingredientName: '옛제품',
        photos: {
          packaging: { data: 'old-packaging', name: 'a.jpg' },
          detail: { data: 'old-detail', name: 'b.jpg' },
          actual: null,
        },
      },
      {
        id: 2,
        productCode: 'NEW01',
        ingredientName: '새제품',
        photos: {
          packaging: { data: 'new-packaging', name: 'c.jpg' },
          detail: null,
          actual: null,
        },
      },
    ];

    await replaceIngredientProductCode('OLD01', { productCode: 'NEW01', ingredientName: '새제품' });

    const merged = stores.cost_ingredients.find(r => r.id === 2);
    expect(merged.photos.packaging).toMatchObject({ data: 'new-packaging' });
    expect(merged.photos.detail).toMatchObject({ data: 'old-detail' });
  });
});
