/**
 * 메뉴 단종일(discontinuedAt) — 저장 검증, 상태 해제 시 삭제, 단종일 이후 판매 경고,
 * 같은 계열 신·구 메뉴(고구마 피자 P-PR-001 / 땅끝달콤고구마 피자 P-PR-004) 구분.
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

let rows = [];

jest.unstable_mockModule('@/lib/db', () => ({
  hasStore: jest.fn(store => store === 'menu_master'),
  getAll: jest.fn(store => Promise.resolve(store === 'menu_master' ? [...rows] : [])),
  runTransaction: jest.fn((_stores, _mode, work) => {
    work({
      objectStore: () => ({
        put(record) {
          const idx = rows.findIndex(r => r.id === record.id);
          if (idx >= 0) rows[idx] = record;
          else rows.push(record);
        },
        add(record) {
          const req = {};
          rows.push({ ...record, id: rows.length + 1 });
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
      }),
    });
    return Promise.resolve();
  }),
}));

jest.unstable_mockModule('@/lib/auth/guard', () => ({
  assertActiveAdmin: jest.fn().mockResolvedValue(undefined),
}));

const { upsertMenuMaster, setMenuMasterStatusMany } =
  await import('../../lib/menu-master/store.js');
const {
  buildDiscontinuedMenuNameSet,
  findSalesAfterDiscontinued,
  isDiscontinuedMenuName,
  isDiscontinuedWithoutDate,
  monthStartDate,
} = await import('../../lib/menu-master/discontinued-lookup.js');
const { validateStoreRecord } = await import('../../lib/db/store-schemas.js');
const { findStoreSchemaIssues } = await import('../../lib/backup/store-schema.js');

const OPTS = { skipAdminGuard: true };
const base = { id: 1, menuCode: 'P-PR-001-L', menuName: '고구마 피자', size: 'L', price: 20000 };

beforeEach(() => {
  rows = [];
});

describe('단종일 저장', () => {
  test('단종이면 단종일을 저장하고, 활성으로 돌리면 지운다', async () => {
    rows = [{ ...base, status: 'active' }];
    await upsertMenuMaster({ ...base, status: 'discontinued', discontinuedAt: '2026-11-10' }, OPTS);
    expect(rows[0]).toMatchObject({ status: 'discontinued', discontinuedAt: '2026-11-10' });
    await upsertMenuMaster({ ...rows[0], status: 'active' }, OPTS);
    expect(rows[0].status).toBe('active');
    expect(rows[0].discontinuedAt).toBeUndefined();
  });

  test('실제 날짜가 아니면 저장을 막는다', async () => {
    rows = [{ ...base, status: 'active' }];
    await expect(
      upsertMenuMaster({ ...base, status: 'discontinued', discontinuedAt: '2026-02-30' }, OPTS)
    ).rejects.toThrow('단종일');
    await expect(
      upsertMenuMaster({ ...base, status: 'discontinued', discontinuedAt: '20261110' }, OPTS)
    ).rejects.toThrow('단종일');
  });

  test('단종일을 넘기지 않은 저장은 기존 단종일을 그대로 둔다(자동으로 채우지 않는다)', async () => {
    rows = [{ ...base, status: 'discontinued', discontinuedAt: '2026-11-10' }];
    await upsertMenuMaster({ ...base, status: 'discontinued', note: '메모' }, OPTS);
    expect(rows[0].discontinuedAt).toBe('2026-11-10');
    rows = [{ ...base, status: 'discontinued' }];
    await upsertMenuMaster({ ...base, status: 'discontinued', note: '메모' }, OPTS);
    expect('discontinuedAt' in rows[0]).toBe(false);
  });

  test('일괄 단종 해제는 단종일도 지운다', async () => {
    rows = [{ ...base, status: 'discontinued', discontinuedAt: '2026-11-10' }];
    await setMenuMasterStatusMany([1], 'active');
    expect('discontinuedAt' in rows[0]).toBe(false);
  });

  test('서버 저장 형식 검사와 백업 필수값 검사를 통과한다', () => {
    const record = { ...base, status: 'discontinued', discontinuedAt: '2026-11-10' };
    expect(validateStoreRecord('menu_master', record)).toBeNull();
    expect(findStoreSchemaIssues({ menu_master: [record] })).toEqual([]);
  });
});

describe('단종일 미등록 안내', () => {
  test('단종인데 단종일이 없을 때만 true', () => {
    expect(isDiscontinuedWithoutDate({ status: 'discontinued' })).toBe(true);
    expect(
      isDiscontinuedWithoutDate({ status: 'discontinued', discontinuedAt: '2026-11-10' })
    ).toBe(false);
    expect(isDiscontinuedWithoutDate({ status: 'active' })).toBe(false);
  });

  test('monthStartDate는 그 달 1일을 돌려주고 잘못된 달은 막는다', () => {
    expect(monthStartDate(2026, 11)).toBe('2026-11-01');
    expect(() => monthStartDate(2026, 13)).toThrow();
  });
});

describe('단종일 이후 판매 경고', () => {
  const sale = (month, quantity, groupName = '고구마') => ({
    year: 2026,
    month,
    status: 'classified',
    quantity,
    category: '피자',
    groupName,
  });
  const menus = discontinuedAt => [
    { ...base, status: 'discontinued', discontinuedAt },
    { ...base, id: 2, menuCode: 'P-PR-001-R', size: 'R', status: 'discontinued', discontinuedAt },
    { id: 3, menuCode: 'P-PR-004-L', menuName: '땅끝달콤고구마 피자', size: 'L', status: 'active' },
  ];
  const sales = [sale(11, 7114), sale(12, 3), sale(12, 2, '땅끝달콤고구마 피자')];

  test('단종일 2026-12-01: 11월 판매는 정상, 12월 판매만 경고', () => {
    const nov = findSalesAfterDiscontinued(menus('2026-12-01'), sales, [{ year: 2026, month: 11 }]);
    expect(nov).toEqual([]);
    const dec = findSalesAfterDiscontinued(menus('2026-12-01'), sales, [{ year: 2026, month: 12 }]);
    expect(dec).toEqual([
      {
        name: '고구마',
        quantity: 3,
        months: ['2026-12'],
        menuCodes: ['P-PR-001-L', 'P-PR-001-R'],
        discontinuedAt: '2026-12-01',
      },
    ]);
  });

  test('단종일이 달 중간(2026-11-10)이면 그 달은 경고하지 않는다', () => {
    const result = findSalesAfterDiscontinued(menus('2026-11-10'), sales, [
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
    ]);
    expect(result.map(r => [r.name, r.quantity, r.months])).toEqual([['고구마', 3, ['2026-12']]]);
  });

  test('단종일이 없으면 경고하지 않는다', () => {
    expect(
      findSalesAfterDiscontinued(menus(undefined), sales, [{ year: 2026, month: 12 }])
    ).toEqual([]);
  });

  test('새 메뉴(땅끝달콤고구마 피자) 판매는 옛 고구마 피자에 합쳐지지 않는다', () => {
    const set = buildDiscontinuedMenuNameSet(menus('2026-11-10'));
    expect(isDiscontinuedMenuName('고구마', set)).toBe(true);
    expect(isDiscontinuedMenuName('땅끝달콤고구마 피자', set)).toBe(false);
    const result = findSalesAfterDiscontinued(menus('2026-11-10'), sales, [
      { year: 2026, month: 12 },
    ]);
    expect(result.find(r => r.name.includes('땅끝'))).toBeUndefined();
  });
});
