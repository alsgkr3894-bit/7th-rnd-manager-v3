import { describe, expect, test } from '@jest/globals';
import { parsePriceRows } from '@/lib/price/parse';
import { findMenuCostRises } from '@/lib/cost/price-rise';
import { buildRows } from '@/lib/cost/shared/buildSummaryRows';
import { calcNetRevenue, calcPlatformMargin, isNetRevenueDeficit } from '@/lib/cost/margin/calc';

describe('2026-12-17 원가 점검 반영', () => {
  test('단가 파일에서 제품코드가 빈 행은 성공이 아니라 제품코드 누락 실패로 분류한다', () => {
    const headers = ['제품코드', '제품명', '과세구분', '단가'];
    const rows = [
      { 제품코드: 'ING-001', 제품명: '치즈', 과세구분: '과세', 단가: '10000' },
      { 제품코드: '', 제품명: '코드없음', 과세구분: '면세', 단가: '5000' },
    ];
    const result = parsePriceRows(headers, rows);
    expect(result.success.map(r => r.productCode)).toEqual(['ING-001']);
    expect(result.failed).toEqual([
      expect.objectContaining({ rowIndex: 2, productName: '코드없음', reason: '제품코드 누락' }),
    ]);
  });

  test('엣지 원가가 오르면 상승 알림에 엣지 메뉴와 원인 식자재가 잡힌다', () => {
    const menus = [
      {
        menuCode: 'OPT-EDGE-001-L',
        menuName: '치즈크러스트',
        category: '엣지',
        size: 'L',
        price: 3000,
        status: 'active',
      },
    ];
    const edges = [
      {
        edgeType: '치즈크러스트',
        size: 'L',
        components: [{ productCode: 'STR', ingredientName: '스트링치즈', quantity: 10 }],
      },
    ];
    const found = findMenuCostRises({
      menus,
      recipeMaps: {},
      recipeGroups: [],
      edges,
      beforeMap: new Map([['STR', { unitPrice: 50 }]]),
      afterMap: new Map([['STR', { unitPrice: 60 }]]),
    });
    expect(found.items).toEqual([
      expect.objectContaining({
        menuCode: 'OPT-EDGE-001-L',
        beforeCost: 500,
        afterCost: 600,
        causes: [expect.objectContaining({ name: '스트링치즈', deltaCost: 100 })],
      }),
    ]);
  });

  test('전체요약은 계산된 0원·음수 원가를 원가 없음으로 숨기지 않는다', () => {
    const menuPrices = [
      { menuCode: 'S-1', menuName: '무상', category: '사이드', size: '단일', price: 1000 },
      { menuCode: 'S-2', menuName: '차감', category: '사이드', size: '단일', price: 1000 },
    ];
    const detailMaps = {
      pizza: new Map(),
      personal: new Map(),
      set: new Map(),
      topping: new Map(),
      side: new Map([
        ['S-1', { menuCode: 'S-1', components: [{ productCode: 'FREE', quantity: 1 }] }],
        [
          'S-2',
          {
            menuCode: 'S-2',
            components: [
              { productCode: 'A', quantity: 1 },
              { productCode: 'B', quantity: -3, source: 'recipe-group' },
            ],
          },
        ],
      ]),
    };
    const unitPriceMap = new Map([
      ['FREE', { unitPrice: 0, freeProvided: true }],
      ['A', { unitPrice: 100 }],
      ['B', { unitPrice: 50 }],
    ]);
    const rows = buildRows(menuPrices, detailMaps, unitPriceMap);
    const byCode = new Map(rows.map(r => [r.menuCode, r]));
    expect(byCode.get('S-1')).toEqual(
      expect.objectContaining({ cost: 0, hasCost: true, costRate: 0 })
    );
    expect(byCode.get('S-2')).toEqual(
      expect.objectContaining({ cost: -50, hasCost: true, costRate: -5 })
    );
  });
  test('수수료가 판매가보다 크면 순매출은 음수로 두고 원가율 대신 적자로 판정한다', () => {
    const fees = [{ type: 'fixed', value: 3000 }];
    const net = calcNetRevenue(2000, fees);
    expect(net).toBe(-1000);
    expect(calcPlatformMargin(500, net)).toBeNull();
    expect(isNetRevenueDeficit(2000, net)).toBe(true);
    expect(isNetRevenueDeficit(2000, calcNetRevenue(2000, []))).toBe(false);
    expect(isNetRevenueDeficit(0, calcNetRevenue(0, fees))).toBe(false);
  });
});
