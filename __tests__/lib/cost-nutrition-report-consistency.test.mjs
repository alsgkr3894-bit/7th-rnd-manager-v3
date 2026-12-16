import { describe, expect, test } from '@jest/globals';
import * as XLSX from 'xlsx';
import { buildRows } from '@/lib/cost/shared/buildSummaryRows';
import { findEdgeForMenu } from '@/lib/cost/edge-dough/lookup';
import { buildEdgeMetadata } from '@/lib/cost/margin/build-rows';
import { summarizeMenuEdge } from '@/lib/menu-master/recipe-summary';
import { buildIngredientPriceRows } from '@/lib/cost/ingredient-price/buildRows';
import { buildUnitPriceMap } from '@/lib/recipe';
import { buildMarginWorksheet } from '@/lib/cost/margin/export-sheets';
import { buildMarginExcelRows } from '@/lib/cost/margin/export-rows';
import {
  combineBaseWithEdge,
  combineBaseWithEdgeUnrounded,
  isMissingNutritionResult,
} from '@/lib/nutrition/values/calc';
import { calcSetMinMaxBySize, getPizzaCalorieVariants } from '@/lib/nutrition/values/set-calc';
import { buildPizzaSheet } from '@/lib/nutrition/label/sheets/pizza';

const component = quantity => [{ productCode: 'A', ingredientName: '치즈', quantity, unit: 'g' }];
const upm = new Map([['A', { unitPrice: 10 }]]);

describe('전체 종합 원가표 — 이름·규격이 같은 다른 메뉴', () => {
  test('사이드 콜라와 음료 콜라가 둘 다 자기 원가로 나온다', () => {
    const prices = [
      { menuCode: 'S-CC-001', menuName: '콜라', category: '사이드', size: '단일', price: 2000 },
      { menuCode: 'D-CC-001', menuName: '콜라', category: '음료', size: '단일', price: 2500 },
    ];
    const maps = {
      pizza: new Map(),
      personal: new Map(),
      set: new Map(),
      topping: new Map(),
      side: new Map([
        ['S-CC-001', { menuCode: 'S-CC-001', components: component(30) }],
        ['D-CC-001', { menuCode: 'D-CC-001', components: component(50) }],
      ]),
    };
    const rows = buildRows(prices, maps, upm);
    expect(rows.map(r => [r.menuCode, r.rawCategory, r.cost, r.sellingPrice])).toEqual([
      ['S-CC-001', '사이드', 300, 2000],
      ['D-CC-001', '음료', 500, 2500],
    ]);
    expect(new Set(rows.map(r => r.id)).size).toBe(2);
  });
});

describe('엣지 원가 찾기 — 단일 규격은 L, 같은 엣지·규격이 둘이면 첫 레코드', () => {
  const edges = [
    {
      id: 'R1',
      edgeType: '치즈크러스트',
      size: 'R',
      expandInMargin: true,
      components: component(5),
    },
    {
      id: 'L1',
      edgeType: '치즈크러스트',
      size: 'L',
      expandInMargin: true,
      components: component(10),
    },
    {
      id: 'L2',
      edgeType: '치즈크러스트',
      size: 'L',
      expandInMargin: true,
      components: component(20),
    },
  ];
  const menu = size => ({ menuName: '치즈크러스트', category: '엣지', size });

  test('findEdgeForMenu: 단일·빈 규격은 R이 앞에 있어도 L 첫 레코드', () => {
    expect(findEdgeForMenu(menu('단일'), edges)?.id).toBe('L1');
    expect(findEdgeForMenu(menu(''), edges)?.id).toBe('L1');
    expect(findEdgeForMenu(menu('L'), edges)?.id).toBe('L1');
    expect(findEdgeForMenu(menu('R'), edges)?.id).toBe('R1');
  });

  test('L이 없으면 예전처럼 첫 레코드', () => {
    expect(findEdgeForMenu(menu('단일'), [edges[0]])?.id).toBe('R1');
  });

  test('원가마진표·메뉴마스터도 같은 L 레코드 원가(100원)를 쓴다', () => {
    expect(buildEdgeMetadata(edges, [], upm).edgeCostByType['치즈크러스트'].L).toBe(100);
    expect(summarizeMenuEdge(menu('L'), edges, upm).totalCost).toBe(100);
    expect(summarizeMenuEdge(menu('단일'), edges, upm).totalCost).toBe(100);
  });
});

describe('단가 화면 — 구성코드 합산 품목은 원가 계산과 같은 규칙', () => {
  const meta = {
    id: 1,
    productCode: 'B',
    ingredientName: '묶음',
    compositeOf: ['C1', 'C2'],
    baseQuantity: 100,
    priceOverride: 900,
  };
  const rowsFor = (priceRows, inFile) =>
    buildIngredientPriceRows(
      [meta],
      new Map(priceRows.map(([code, price]) => [code, { productCode: code, priceWithTax: price }])),
      new Map(),
      null,
      new Set(inFile ? ['B'] : []),
      new Map()
    )[0];

  test.each([
    ['구성품 일부만 가격 있음 → 수동 단가 900', [['C1', 1000]], 9],
    [
      '구성품 모두 가격 있음 → 합산 3000',
      [
        ['C1', 1000],
        ['C2', 2000],
      ],
      30,
    ],
  ])('%s', (_label, componentPrices, expected) => {
    for (const inFile of [true, false]) {
      const priceRows = inFile ? [['B', 5000], ...componentPrices] : componentPrices;
      const priceRowMap = new Map(
        priceRows.map(([code, price]) => [code, { productCode: code, priceWithTax: price }])
      );
      expect(rowsFor(priceRows, inFile).unitPrice).toBe(expected);
      expect(buildUnitPriceMap([meta], priceRowMap).get('B').unitPrice).toBe(expected);
    }
  });
});

describe('원가마진표 엑셀 — 원가율은 숫자 + 백분율 서식', () => {
  test('25.6% 글자가 0.256 숫자로 저장되고 메타 행·빈칸은 그대로', () => {
    const rows = [
      {
        menuCategory: '피자',
        menuName: '시험 피자',
        sizes: [
          { label: 'L', sellingPrice: 20000 },
          { label: 'R', sellingPrice: 15000 },
        ],
        costMap: { L: 5120 },
      },
    ];
    const sheetRows = [
      ['할인', '10%'],
      [],
      ...buildMarginExcelRows(rows, ['L', 'R'], 'cost', { fees: [] }, null),
    ];
    expect(sheetRows[3][4]).toBe('25.6%');
    const ws = buildMarginWorksheet(XLSX, sheetRows, { firstRow: 2 });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '원가마진표');
    const back = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), {
      type: 'buffer',
      cellNF: true,
    }).Sheets['원가마진표'];
    expect(back.E4).toMatchObject({ t: 'n', v: 0.256, z: '0.0%' });
    expect(back.C4).toMatchObject({ t: 'n', v: 20000 });
    expect(back.H4).toMatchObject({ t: 's', v: '' });
    expect(back.B1).toMatchObject({ t: 's', v: '10%' });
  });
});

describe('영양성분표 엣지 행 — 100g 값을 중간 반올림하지 않는다', () => {
  // 손계산: 석쇠L 1000g·100g당 249.774kcal → 총 2497.74kcal, 치즈크러스트L 100g·300kcal
  // 합산 2797.74kcal / 1100g. 150g = 2797.74 × 150 / 1100 = 381.51 → 382 (중간 반올림하면 254.3×1.5=381.45 → 381)
  const base = { weight: 1000, kcal: 249.774 };
  const edge = { weight: 100, kcal: 300 };

  test('결과 화면용 100g 값은 0.1 단위 그대로, 출력용은 반올림 전 값', () => {
    expect(combineBaseWithEdge(base, edge).kcal).toBe(254.3);
    expect(combineBaseWithEdgeUnrounded(base, edge).kcal).toBeCloseTo(254.34, 6);
  });

  test('150g 표시표 치즈크러스트L 열량 382', () => {
    const [sheet] = buildPizzaSheet({
      menus: [{ menuCode: 'P1', menuName: '시험 피자', category: '피자/오리지널' }],
      rawMap: { P1__석쇠L: base },
      edgeMap: { 치즈크러스트L: edge },
      masterByCode: { P1: { menuCode: 'P1', category: '피자/오리지널' } },
      menuAllergenMap: new Map(),
      edgeAllergenMap: new Map(),
    });
    const row = sheet.rows.find(r => r.crustLabel === '치즈크러스트' && r.side === 'L');
    expect(row.kcal).toBe(Math.round((2797.74 * 150) / 1100));
    expect(row.kcal).toBe(382);
  });

  test('세트·하프 후보 한판 열량 2798 (중간 반올림하면 2797)', () => {
    const variant = getPizzaCalorieVariants(
      { menuCode: 'P1', menuName: '시험 피자' },
      { P1__석쇠L: base },
      {
        치즈크러스트L: edge,
      }
    ).find(v => v.edgeCode === '치즈크러스트L');
    expect(variant.kcal).toBeCloseTo(2797.74, 6);
    expect(Math.round(variant.kcal)).toBe(2798);
  });
});

describe('세트박스 열량 — 슬롯 후보 중 영양값 없는 메뉴', () => {
  const pizza = { menuCode: 'P1', menuName: '시험 피자', category: '피자/오리지널' };
  const drink = code => ({ menuCode: code, menuName: code, category: '음료' });
  const calc = rawMap =>
    calcSetMinMaxBySize(
      [{ label: '음료', menuCodes: ['D-1', 'D-2'] }],
      [pizza, drink('D-1'), drink('D-2')],
      {
        P1__석쇠L: { weight: 1000, kcal: 250 },
        P1__씬바사삭L: { weight: 1000, kcal: 250 },
        ...rawMap,
      },
      { 'P1-L': {} },
      [pizza],
      { 치즈크러스트L: { weight: 1, kcal: 0 }, 골드스윗L: { weight: 1, kcal: 0 } }
    );

  test('한 후보라도 비면 범위를 만들지 않는다(— 표시)', () => {
    expect(calc({ 'D-1__단품': { weight: 500, kcal: 100 } }).L.minKcal).toBeNull();
  });

  test('0kcal 제로 음료는 값이 있는 후보다', () => {
    const result = calc({
      'D-1__단품': { weight: 500, kcal: 100 },
      'D-2__단품': { weight: 500, kcal: 0 },
    }).L;
    expect([result.minKcal, result.maxKcal]).toEqual([2500, 2600]);
  });
});

describe('계산 결과 미입력 판정', () => {
  test('0은 값, 빈값만 미입력', () => {
    expect(isMissingNutritionResult({ kcal: 0, protein: 0, sodium: 15 })).toBe(false);
    expect(isMissingNutritionResult({ kcal: '', protein: null })).toBe(true);
    expect(isMissingNutritionResult({})).toBe(true);
    expect(isMissingNutritionResult({ kcal: null })).toBe(true);
  });
});
