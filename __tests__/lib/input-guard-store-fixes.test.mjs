import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const stores = {};
const added = [];
const hasStore = jest.fn(() => true);
const getAll = jest.fn(async name => stores[name] || []);
const getByIndex = jest.fn(async () => []);
const runTransaction = jest.fn(async (_names, _mode, fn) => {
  fn({
    objectStore: name => ({
      add: record => added.push({ name, record }),
    }),
  });
});

jest.unstable_mockModule('../../lib/db/index.js', () => ({
  hasStore: (...args) => hasStore(...args),
  getAll: (...args) => getAll(...args),
  getByIndex: (...args) => getByIndex(...args),
  runTransaction: (...args) => runTransaction(...args),
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({
  assertActiveAdmin: jest.fn(async () => {}),
}));
jest.unstable_mockModule('../../lib/active-brand.js', () => ({
  getActiveBrandId: () => 'main',
}));

const { buildClassifierFromDB } = await import('../../lib/sales/classifier-db.js');
const { addUserRule } = await import('../../lib/sales/store-user-rules.js');
const { normalizeMenuName } = await import('../../lib/sales/normalize.js');
const { addManagedProduct } = await import('../../lib/shipment/store-managed.js');

beforeEach(() => {
  for (const key of Object.keys(stores)) delete stores[key];
  added.length = 0;
});

describe('4. 사용자 규칙 — 저장된 원문 규칙도 분류기에서 맞는다', () => {
  test('괄호·+공백·대소문자가 다른 기존 규칙/별칭/제외가 정규화된 판매명과 매칭된다', async () => {
    stores.sales_rules = [
      {
        id: 1,
        matchType: 'exact',
        rawMenuName: '샘스테이크(L)',
        pattern: '샘스테이크(L)',
        category: '피자',
        groupName: '샘스테이크',
      },
    ];
    stores.ref_sales_aliases = [{ id: 1, rawName: '치킨 텐더 + 콜라', mappedName: '텐더콤보' }];
    stores.ref_excluded = [{ id: 1, menuName: '배달비(기본)' }];
    const classifier = await buildClassifierFromDB();
    expect(classifier.matchRule(normalizeMenuName('샘스테이크 (l)'))?.id).toBe(1);
    expect(classifier.mapAlias(normalizeMenuName('치킨 텐더+콜라'))).toBe('텐더콤보');
    expect(classifier.isExcluded(normalizeMenuName('배달비 (기본)'))).toBe(true);
  });

  test('같은 판매명에 다른 분류가 있으면 새 규칙 저장을 막고 기존 규칙을 알려준다', async () => {
    stores.sales_rules = [
      { id: 1, rawMenuName: '샘스테이크(L)', category: '피자', groupName: '샘스테이크' },
    ];
    await expect(
      addUserRule({ rawMenuName: '샘스테이크 L', category: '사이드', groupName: '스테이크' })
    ).rejects.toThrow('같은 판매명 "샘스테이크(L)"이(가) 이미 다른 분류(피자 / 샘스테이크)로');
    expect(added).toHaveLength(0);
  });

  test('새 규칙은 표시용 원문과 분류기 기준 pattern을 함께 저장한다', async () => {
    await addUserRule({
      rawMenuName: ' 포테이토 피자(L) + 콘코울슬로 ',
      category: '피자',
      groupName: '포테이토',
    });
    expect(added[0].record).toMatchObject({
      rawMenuName: '포테이토 피자(L) + 콘코울슬로',
      pattern: '포테이토 피자 L+콘코울슬로',
    });
  });
});

describe('5. 관리품목 추가 — 코드 대소문자·공백 정규화', () => {
  test('기존 소문자 코드와 대문자 입력은 중복으로 막는다', async () => {
    stores.ref_shipment_products = [{ id: 1, productCode: 'cc9', productName: '치즈' }];
    await expect(addManagedProduct({ productCode: ' CC9 ', productName: '치즈2' })).rejects.toThrow(
      'CODE_DUPLICATE'
    );
    expect(added).toHaveLength(0);
  });

  test('새 코드는 대문자로 저장한다', async () => {
    stores.ref_shipment_products = [];
    await addManagedProduct({ productCode: ' cc10 ', productName: '소스' });
    expect(added[0].record.productCode).toBe('CC10');
  });
});
