import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const hasStore = jest.fn();
const getAll = jest.fn();

const dbMock = {
  hasStore: (...args) => hasStore(...args),
  getAll: (...args) => getAll(...args),
};

jest.unstable_mockModule('../../lib/db/index.js', () => dbMock);

const { getCategoryShare, getSalesKpi, getTopMenus, getTopMenusWithTrend } =
  await import('../../lib/stats/sales-stats.js');

beforeEach(() => {
  jest.clearAllMocks();
  hasStore.mockReturnValue(true);
  getAll.mockResolvedValue([]);
});

describe('sales stats display guards', () => {
  test('깨진 표시값과 비정상 수량을 안전하게 집계한다', async () => {
    const anchor = { year: 2026, month: 5 };

    getAll.mockResolvedValue([
      null,
      'bad',
      {
        year: 2026,
        month: 5,
        status: 'classified',
        quantity: '10',
        category: {},
        groupName: {},
        mappedMenuName: {},
        normalizedMenuName: '피자A',
      },
      {
        year: 2026,
        month: 5,
        status: 'classified',
        quantity: Infinity,
        category: '피자',
        rawMenuName: {},
      },
      {
        year: 2026,
        month: 5,
        status: 'classified',
        quantity: 'bad',
        category: '사이드',
        mappedMenuName: '감자',
      },
      {
        year: 2026,
        month: 4,
        status: 'classified',
        quantity: '5',
        category: '피자',
        mappedMenuName: '피자A',
      },
      {
        year: 2026,
        month: 5,
        status: 'unmatched',
        quantity: 999,
        category: '피자',
        mappedMenuName: '제외',
      },
    ]);

    await expect(getSalesKpi(anchor)).resolves.toMatchObject({
      current: 10,
      prev: 5,
      deltaPct: 100,
      year: 2026,
      month: 5,
    });

    await expect(getCategoryShare(anchor)).resolves.toMatchObject({
      total: 10,
      items: [
        expect.objectContaining({ name: '미분류', value: 10 }),
        expect.objectContaining({ name: '피자', value: 0 }),
        expect.objectContaining({ name: '사이드', value: 0 }),
      ],
    });

    await expect(getTopMenus(5, '미분류', true, 'desc', anchor)).resolves.toEqual([
      { rank: 1, name: '피자A', quantity: 10 },
    ]);

    await expect(getTopMenusWithTrend(5, null, true, 'desc', anchor)).resolves.toEqual([
      { rank: 1, name: '피자A', quantity: 10, spark: [0, 0, 0, 0, 5, 10] },
    ]);
  });
});

// 2026-12-16 사장님 결정: 메뉴마스터 단종 메뉴도 그 달에 실제 판매가 있으면 베스트·워스트에 넣고
// discontinued로 표시한다(단종일 유무 무관). 비정규메뉴(ref_discontinued)만 뺀다.
describe('베스트·워스트: 단종 메뉴는 표시와 함께 포함, 비정규 메뉴만 제외', () => {
  test('단종 메뉴는 판매 실적대로 순위에 들어가고 비정규 단종 판매명은 빠진다', async () => {
    const anchor = { year: 2026, month: 5 };
    const sale = (name, quantity) => ({
      year: 2026,
      month: 5,
      status: 'classified',
      quantity,
      category: '피자',
      groupName: name,
    });
    getAll.mockImplementation(async store => {
      if (store === 'sales_rows')
        return [sale('불고기', 50), sale('옛날피자', 1), sale('행사피자', 2), sale('포테이토', 30)];
      if (store === 'menu_master')
        return [{ menuName: '옛날피자', status: 'discontinued' }, { menuName: '불고기' }];
      if (store === 'ref_discontinued') return [{ menuName: '행사피자' }];
      return [];
    });
    const worst = await getTopMenus(5, '피자', true, 'asc', anchor);
    expect(worst.map(m => m.name)).toEqual(['옛날피자', '포테이토', '불고기']);
    expect(worst.map(m => m.discontinued === true)).toEqual([true, false, false]);
    const trend = await getTopMenusWithTrend(5, '피자', true, 'asc', anchor);
    expect(trend.map(m => m.name)).toEqual(['옛날피자', '포테이토', '불고기']);
    expect(trend[0].discontinued).toBe(true);
  });

  test('단종일이 다음 달이어도, 없어도 그 달 판매가 있으면 순위에 포함된다', async () => {
    const sale = (month, quantity) => ({
      year: 2026,
      month,
      status: 'classified',
      quantity,
      category: '피자',
      groupName: '고구마',
    });
    const other = month => ({ ...sale(month, 10), groupName: '불고기' });
    for (const discontinuedAt of ['2026-12-01', undefined]) {
      getAll.mockImplementation(async store => {
        if (store === 'sales_rows') return [sale(11, 7114), other(11), sale(12, 3), other(12)];
        if (store === 'menu_master')
          return [
            {
              menuCode: 'P-PR-001-L',
              menuName: '고구마 피자',
              status: 'discontinued',
              discontinuedAt,
            },
            { menuCode: 'P-OR-001-L', menuName: '불고기' },
          ];
        return [];
      });
      const nov = await getTopMenus(5, '피자', true, 'desc', { year: 2026, month: 11 });
      expect(nov[0]).toEqual({ rank: 1, name: '고구마', quantity: 7114, discontinued: true });
      const dec = await getTopMenus(5, '피자', true, 'asc', { year: 2026, month: 12 });
      expect(dec[0]).toEqual({ rank: 1, name: '고구마', quantity: 3, discontinued: true });
    }
  });
});
