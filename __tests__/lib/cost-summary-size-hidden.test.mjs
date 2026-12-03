import { describe, expect, test } from '@jest/globals';
import { buildRows } from '@/lib/cost/shared/buildSummaryRows';
import { buildHiddenMenuCodeSet } from '@/lib/report/recipe-print-rows';

const prices = [
  {
    menuCode: 'P-OR-001-L',
    menuName: '시험 피자',
    category: '피자/오리지널',
    size: 'L',
    price: 20000,
  },
  {
    menuCode: 'P-OR-001-R',
    menuName: '시험 피자',
    category: '피자/오리지널',
    size: 'R',
    price: 14000,
  },
];
const recipe = (menuCode, size, quantity) => ({
  menuCode,
  menuName: '시험 피자',
  size,
  components: [{ productCode: 'A', ingredientName: '치즈', quantity, unit: 'g' }],
});
const detailMaps = {
  pizza: new Map([
    ['P-OR-001-L', recipe('P-OR-001-L', 'L', 100)],
    ['P-OR-001-R', recipe('P-OR-001-R', 'R', 60)],
  ]),
  personal: new Map(),
  side: new Map(),
  set: new Map(),
  topping: new Map(),
};
const unitPriceMap = new Map([['A', { unitPrice: 10 }]]);

describe('전체 요약 — 메뉴명+규격 단위 (정책 D7)', () => {
  test('같은 메뉴의 L·R은 각각 한 줄이고 자기 규격의 원가·판매가를 쓴다', () => {
    const rows = buildRows(prices, detailMaps, unitPriceMap);
    expect(rows.map(row => [row.menuCode, row.size, row.cost, row.sellingPrice])).toEqual([
      ['P-OR-001-L', 'L', 1000, 20000],
      ['P-OR-001-R', 'R', 600, 14000],
    ]);
    expect(new Set(rows.map(row => row.id)).size).toBe(2);
  });
});

describe('숨김 메뉴 코드 집합 (정책 D4)', () => {
  test('hidden이 true인 메뉴만 모은다', () => {
    const set = buildHiddenMenuCodeSet([
      { menuCode: 'A', hidden: true },
      { menuCode: 'B', hidden: false },
      { menuCode: 'C' },
      { menuCode: '', hidden: true },
      null,
    ]);
    expect([...set]).toEqual(['A']);
  });
});

describe('원가보고서 — 소스·음료 카테고리 (정책 D5)', () => {
  test('소스·음료 판매가 행도 카테고리 구역에 원가와 함께 담긴다', async () => {
    const { buildCostReportData } = await import('@/lib/report/build-cost-report');
    const sidePrices = [
      { menuCode: 'S-SAU-001', menuName: '핫소스', category: '소스', size: '단일', price: 500 },
      { menuCode: 'D-CC-001-500', menuName: '콜라', category: '음료', size: '단일', price: 2000 },
    ];
    const sideRecipe = (menuCode, quantity) => ({
      menuCode,
      components: [{ productCode: 'A', ingredientName: '치즈', quantity, unit: 'g' }],
    });
    const data = buildCostReportData(
      sidePrices,
      {
        detailMaps: {
          ...detailMaps,
          side: new Map([
            ['S-SAU-001', sideRecipe('S-SAU-001', 10)],
            ['D-CC-001-500', sideRecipe('D-CC-001-500', 50)],
          ]),
        },
        edges: [],
        recipeGroups: [],
        upm: unitPriceMap,
      },
      ['소스', '음료'],
      {
        소스: { id: 'sauce', color: '#EF4444', label: '소스' },
        음료: { id: 'drink', color: '#06B6D4', label: '음료' },
      }
    );
    expect(data.sauce.menus.map(menu => [menu.name, menu.cost])).toEqual([['핫소스', 100]]);
    expect(data.drink.menus.map(menu => [menu.name, menu.cost])).toEqual([['콜라', 500]]);
  });
});
