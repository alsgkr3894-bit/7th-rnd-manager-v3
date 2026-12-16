import { beforeEach, describe, expect, jest, test } from '@jest/globals';

let stores = {};
let nextId = 1;

function rows(storeName) {
  return (stores[storeName] ??= []);
}

function makeObjectStore(storeName) {
  return {
    add(record) {
      const id = record.id ?? nextId++;
      rows(storeName).push({ ...record, id });
      return { result: id };
    },
    put(record) {
      const id = record.id ?? nextId++;
      const next = { ...record, id };
      const idx = rows(storeName).findIndex(row => row.id === id);
      if (idx >= 0) rows(storeName)[idx] = next;
      else rows(storeName).push(next);
    },
    delete(id) {
      stores[storeName] = rows(storeName).filter(row => row.id !== id);
    },
    clear() {
      stores[storeName] = [];
    },
  };
}

const syncMenuMasterFromPrices = jest.fn();
const planMenuMasterSyncFromPrices = jest.fn();
const writeMenuMasterSyncPlan = jest.fn();
const syncMasterPriceTrends = jest.fn();
const assertActiveAdmin = jest.fn();

jest.unstable_mockModule('@/lib/db', () => ({
  hasStore: jest.fn(storeName => storeName in stores),
  getAll: jest.fn(storeName => Promise.resolve([...rows(storeName)])),
  // IndexedDB처럼 작업 중 예외가 나면 그 트랜잭션의 모든 쓰기를 되돌린다
  runTransaction: jest.fn((storeNames, mode, work) => {
    const allowed = Array.isArray(storeNames) ? storeNames : [storeNames];
    const snapshot = JSON.parse(JSON.stringify(stores));
    const tx = {
      objectStore(storeName) {
        if (!allowed.includes(storeName)) throw new Error(`unexpected store: ${storeName}`);
        return makeObjectStore(storeName);
      },
    };
    try {
      work(tx);
    } catch (err) {
      stores = snapshot;
      return Promise.reject(err);
    }
    return Promise.resolve();
  }),
}));

jest.unstable_mockModule('@/lib/menu-master', () => ({
  syncMenuMasterFromPrices,
  planMenuMasterSyncFromPrices,
  writeMenuMasterSyncPlan,
  syncMasterPriceTrends,
}));

jest.unstable_mockModule('@/lib/auth/guard', () => ({
  assertActiveAdmin,
}));

const { previewMenuPriceReplacement, replaceAllMenuPrices } =
  await import('../../lib/cost/menu-price/store.js');

const pizza = overrides => ({
  menuCode: 'P-OR-001-L',
  menuName: '기존 피자',
  category: '피자/오리지널',
  size: 'L',
  price: 22000,
  ...overrides,
});

describe('menu price store safety', () => {
  beforeEach(() => {
    nextId = 100;
    stores = {
      cost_selling_prices: [
        {
          id: 1,
          menuCode: 'P-OR-001-L',
          menuName: '기존 피자',
          category: '피자/오리지널',
          size: 'L',
          price: 21000,
        },
        {
          id: 2,
          menuCode: 'S-CHK-001',
          menuName: '기존 사이드',
          category: '사이드',
          size: '단일',
          price: 7000,
        },
        { id: 3, menuCode: '', menuName: '레거시 무코드', price: 1000 },
      ],
      menu_master: [
        {
          id: 11,
          menuCode: 'P-OR-001-L',
          menuName: '기존 피자',
          category: '피자/오리지널',
          size: 'L',
          price: 21000,
        },
      ],
    };
    syncMenuMasterFromPrices.mockReset();
    planMenuMasterSyncFromPrices.mockReset();
    planMenuMasterSyncFromPrices.mockReturnValue({
      toUpsert: [{ id: 11, menuCode: 'P-OR-001-L', menuName: '기존 피자', price: 22000 }],
      trendChanges: [],
      result: { synced: 1, created: 0, priceUpdated: 1, unchanged: 0, duplicateMenuCodes: [] },
    });
    writeMenuMasterSyncPlan.mockReset();
    writeMenuMasterSyncPlan.mockImplementation((store, plan) => {
      for (const r of plan.toUpsert) store.put(r);
    });
    syncMasterPriceTrends.mockReset();
    syncMasterPriceTrends.mockResolvedValue();
    assertActiveAdmin.mockReset();
    assertActiveAdmin.mockResolvedValue();
  });

  test('전체교체 미리보기는 신규·수정·삭제 목록과 건수를 낸다', async () => {
    const impact = await previewMenuPriceReplacement([
      pizza(),
      {
        menuCode: 'd-cc-001-355 ',
        menuName: '신규 음료',
        category: '음료',
        size: '단일',
        price: 2000,
      },
    ]);

    expect(impact).toMatchObject({
      existing: 3,
      replacement: 2,
      retained: 1,
      created: 1,
      removed: 2,
      unchanged: 0,
      conflicts: [],
    });
    expect(impact.createdItems).toEqual([
      expect.objectContaining({ menuCode: 'D-CC-001-355', price: 2000, previousPrice: null }),
    ]);
    expect(impact.updatedItems).toEqual([
      expect.objectContaining({ menuCode: 'P-OR-001-L', price: 22000, previousPrice: 21000 }),
    ]);
    expect(impact.removedItems.map(item => item.menuName)).toEqual([
      '기존 사이드',
      '레거시 무코드',
    ]);
  });

  test('미리보기는 기존 코드와 메뉴명이 다르거나, 코드 없이 기존 메뉴와 같은 행을 충돌로 낸다', async () => {
    const impact = await previewMenuPriceReplacement([
      pizza({ menuName: '이름 바뀐 피자', rowIndex: 1 }),
      { menuName: '기존 사이드', category: '사이드', size: '단일', price: 7000, rowIndex: 2 },
    ]);
    expect(impact.conflicts.map(c => [c.rowIndex, c.reason])).toEqual([
      [1, expect.stringContaining('기존 메뉴코드의 메뉴명과 다름')],
      [2, expect.stringContaining('기존 메뉴코드 S-CHK-001와 같은 메뉴')],
    ]);
  });

  test('판매가 교체와 메뉴마스터 반영을 한 트랜잭션으로 쓴다', async () => {
    const result = await replaceAllMenuPrices([pizza({ price: 23000 })]);

    expect(result.replaced).toBe(1);
    expect(stores.cost_selling_prices).toEqual([
      expect.objectContaining({ menuCode: 'P-OR-001-L', price: 23000 }),
    ]);
    expect(stores.menu_master[0].price).toBe(22000);
    expect(assertActiveAdmin).toHaveBeenCalledWith('판매가 일괄 교체');
  });

  test('메뉴마스터 쓰기가 중간에 실패하면 기존 판매가·메뉴마스터가 그대로 남는다', async () => {
    writeMenuMasterSyncPlan.mockImplementation(() => {
      throw new Error('index blocked');
    });
    const before = JSON.parse(JSON.stringify(stores));

    await expect(replaceAllMenuPrices([pizza({ price: 23000 })])).rejects.toThrow('index blocked');
    expect(stores).toEqual(before);
  });

  test.each([
    ['문자 가격', { price: 'bad' }, '판매가 인식 실패'],
    ['음수 가격', { price: -1000 }, '판매가가 0보다 작음'],
    ['NaN 가격', { price: NaN }, '판매가 인식 실패'],
    ['Infinity 가격', { price: Infinity }, '판매가 인식 실패'],
    ['소수 가격', { price: 1000.5 }, '원 단위 정수'],
    ['분류 누락', { category: '' }, '분류 누락'],
    ['미등록 분류', { category: '피자/기타' }, '등록되지 않은 분류'],
    ['코드·규격 불일치', { size: 'R' }, '메뉴코드와 규격 불일치'],
  ])('%s 행이 있으면 아무것도 바꾸지 않고 거절한다', async (_label, overrides, reason) => {
    const before = JSON.parse(JSON.stringify(stores));
    await expect(replaceAllMenuPrices([pizza(overrides)])).rejects.toThrow(reason);
    expect(stores).toEqual(before);
    expect(writeMenuMasterSyncPlan).not.toHaveBeenCalled();
  });

  test('대소문자·공백만 다른 같은 코드 두 행은 거절한다', async () => {
    const before = JSON.parse(JSON.stringify(stores));
    await expect(
      replaceAllMenuPrices([pizza(), pizza({ menuCode: ' p-or-001-l ', menuName: '다른 피자' })])
    ).rejects.toThrow('메뉴코드 중복');
    expect(stores).toEqual(before);
  });
});
