import { describe, expect, test } from '@jest/globals';
import {
  buildSetPreviewRows,
  calcHalfMinMax,
  calcSetMinMax,
  formatMissingNutrition,
  getPizzaCalorieVariants,
} from '../../lib/nutrition/values/set-calc.js';

const pizzaMenus = [
  { menuCode: 'P-A', menuName: '가 피자', category: '피자' },
  { menuCode: 'P-B', menuName: '나 피자', category: '피자' },
];

const rawMap = {
  'P-A__석쇠L': { weight: 100, kcal: 100 },
  'P-A__석쇠R': { weight: 100, kcal: 90 },
  'P-A__씬바사삭L': { weight: 100, kcal: 80 },
  'P-B__석쇠L': { weight: 100, kcal: 200 },
  'P-B__석쇠R': { weight: 100, kcal: 180 },
  'P-B__씬바사삭L': { weight: 100, kcal: 160 },
  'S-1__석쇠L': { weight: 100, kcal: 10 },
};

const edgeMap = {
  치즈크러스트L: { weight: 20, kcal: 50 },
  치즈크러스트R: { weight: 15, kcal: 40 },
  골드스윗L: { weight: 10, kcal: 20 },
  골드스윗R: { weight: 8, kcal: 15 },
};

describe('nutrition set calc', () => {
  test('하프앤하프 후보는 엣지 포함 총열량 높은순으로 산출한다', () => {
    const result = calcHalfMinMax(pizzaMenus, rawMap, edgeMap, {});
    expect(result.variants[0]).toMatchObject({
      menuCode: 'P-B',
      crustType: '치즈크러스트L',
      kcal: 250,
      highRank: true,
    });
    expect(result.variants[result.variants.length - 1]).toMatchObject({
      menuCode: 'P-A',
      crustType: '씬바사삭L',
      crustLabel: '씬바샤삭',
      label: '씬바샤삭L',
      kcal: 80,
      lowRank: true,
    });
    // 같은 크러스트의 서로 다른 피자만 조합: L 치즈크러스트 (나 250 + 가 150)/2 = 200,
    // R 치즈크러스트 (나 220 + 가 130)/2 = 175 (과거 규칙은 나 피자 치즈+골드 반반 235/208)
    expect(result.bySide.L.maxKcal).toBe(200);
    expect(result.bySide.R.maxKcal).toBe(175);
    // L 씬바샤삭 (가 80 + 나 160)/2 = 120, R 석쇠 (가 90 + 나 180)/2 = 135
    expect(result.bySide.L.minKcal).toBe(120);
    expect(result.bySide.R.minKcal).toBe(135);
    expect(result.missing).toEqual([]);
  });

  describe('하프앤하프 조합 기준: 서로 다른 피자 2종, 같은 크러스트', () => {
    const halfMenus = [
      { menuCode: 'P-A', menuName: '가 피자' },
      { menuCode: 'P-B', menuName: '나 피자' },
      { menuCode: 'P-C', menuName: '다 피자' },
    ];
    // L 사이즈만 판매 — R 값은 필요 없다
    const lOnly = codes =>
      Object.fromEntries(codes.map(code => [`${code}-L`, { menuCode: `${code}-L` }]));
    // 엣지 총열량 = 석쇠 한판 + 엣지 절대량(치즈 +1000, 골드 +2000), 중량 +10
    const edgeL = {
      치즈크러스트L: { weight: 10, kcal: 1000 },
      골드스윗L: { weight: 10, kcal: 2000 },
    };

    test('크러스트가 다른 두 쪽은 조합하지 않는다', () => {
      // 석쇠L: 가 300, 나 200 / 씬바사삭L: 가 100, 나 500
      // 과거: 최저 (가 씬 100 + 나 석쇠 200)/2 = 150 — 크러스트 혼합
      // 기준: 석쇠 (300+200)/2 = 250, 씬 (100+500)/2 = 300, 치즈 1250, 골드 2250 → 최저 250
      const result = calcHalfMinMax(
        halfMenus.slice(0, 2),
        {
          'P-A__석쇠L': { weight: 100, kcal: 300 },
          'P-A__씬바사삭L': { weight: 100, kcal: 100 },
          'P-B__석쇠L': { weight: 100, kcal: 200 },
          'P-B__씬바사삭L': { weight: 100, kcal: 500 },
        },
        edgeL,
        lOnly(['P-A', 'P-B'])
      );
      expect(result.bySide.L).toMatchObject({ minKcal: 250, maxKcal: 2250, missing: [] });
      expect(result.bySide.L.lowItems.map(item => item.crustType)).toEqual(['석쇠L', '석쇠L']);
      expect(result.bySide.L.highItems.map(item => item.crustType)).toEqual([
        '골드스윗L',
        '골드스윗L',
      ]);
    });

    test('같은 크러스트 안에서 서로 다른 피자 2종의 최저/최고 조합을 고른다', () => {
      // 석쇠L 총열량(=중량): 가 100, 나 300, 다 200 / 씬은 1000대라 최저에 안 걸린다
      // 최저 석쇠 (100 + 200)/2 = 150, 중량 150
      // 최고 골드 (나 2300 + 다 2200)/2 = 2250, 중량 (310 + 210)/2 = 260
      const result = calcHalfMinMax(
        halfMenus,
        {
          'P-A__석쇠L': { weight: 100, kcal: 100 },
          'P-B__석쇠L': { weight: 300, kcal: 100 },
          'P-C__석쇠L': { weight: 200, kcal: 100 },
          'P-A__씬바사삭L': { weight: 100, kcal: 1000 },
          'P-B__씬바사삭L': { weight: 100, kcal: 1100 },
          'P-C__씬바사삭L': { weight: 100, kcal: 1200 },
        },
        edgeL,
        lOnly(['P-A', 'P-B', 'P-C'])
      );
      expect(result.bySide.L).toMatchObject({
        minKcal: 150,
        maxKcal: 2250,
        minWeight: 150,
        maxWeight: 260,
      });
      expect(result.bySide.L.lowItems.map(item => item.menuCode)).toEqual(['P-A', 'P-C']);
      expect(result.bySide.L.highItems.map(item => item.menuCode)).toEqual(['P-B', 'P-C']);
    });

    test('같은 피자는 두 쪽에 쓰지 않는다 (후보 목록에 같은 메뉴가 겹쳐도)', () => {
      // 석쇠L 가 300, 나 100 / 씬 가 500, 나 600 / 골드 가 2300, 나 2100
      // 같은 피자 반반이면 최고 2300, 기준은 (2300 + 2100)/2 = 2200. 최저 석쇠 (100 + 300)/2 = 200
      const result = calcHalfMinMax(
        [halfMenus[0], halfMenus[0], halfMenus[1]],
        {
          'P-A__석쇠L': { weight: 100, kcal: 300 },
          'P-B__석쇠L': { weight: 100, kcal: 100 },
          'P-A__씬바사삭L': { weight: 100, kcal: 500 },
          'P-B__씬바사삭L': { weight: 100, kcal: 600 },
        },
        edgeL,
        lOnly(['P-A', 'P-B'])
      );
      expect(result.bySide.L).toMatchObject({ minKcal: 200, maxKcal: 2200 });
      expect(result.bySide.L.highItems.map(item => item.menuCode)).toEqual(['P-A', 'P-B']);
    });

    test('피자가 1종뿐이면 조합이 없어 숫자 대신 미산출(null)이다', () => {
      const result = calcHalfMinMax(
        [halfMenus[0]],
        {
          'P-A__석쇠L': { weight: 100, kcal: 300 },
          'P-A__씬바사삭L': { weight: 100, kcal: 100 },
        },
        edgeL,
        lOnly(['P-A'])
      );
      expect(result.variants).toHaveLength(4);
      expect(result).toMatchObject({ minKcal: null, maxKcal: null, missing: [] });
      expect(result.bySide.L).toMatchObject({ minKcal: null, maxKcal: null, lowItems: [] });
      expect(result.bySide.R).toMatchObject({ minKcal: null, maxKcal: null, highItems: [] });
      expect(result.variants.some(item => item.highRank || item.lowRank)).toBe(false);
    });
  });

  describe('영양값 누락은 일부 메뉴만으로 범위를 내지 않고 계산 불가 + 누락 목록', () => {
    const halfMenus = [
      { menuCode: 'P-A', menuName: '가 피자' },
      { menuCode: 'P-B', menuName: '나 피자' },
    ];
    const completeRaw = {
      'P-A__석쇠L': { weight: 100, kcal: 100 },
      'P-A__석쇠R': { weight: 100, kcal: 90 },
      'P-A__씬바사삭L': { weight: 100, kcal: 80 },
      'P-B__석쇠L': { weight: 100, kcal: 200 },
      'P-B__석쇠R': { weight: 100, kcal: 180 },
      'P-B__씬바사삭L': { weight: 100, kcal: 160 },
    };
    const withoutKey = key =>
      Object.fromEntries(Object.entries(completeRaw).filter(([k]) => k !== key));

    test('하프앤하프: 한 피자의 씬바샤삭 값이 없으면 L은 계산 불가, R은 정상', () => {
      const result = calcHalfMinMax(halfMenus, withoutKey('P-B__씬바사삭L'), edgeMap, {});
      expect(result.bySide.L).toMatchObject({ minKcal: null, maxKcal: null, lowItems: [] });
      expect(result.bySide.L.missing).toEqual([
        { menuCode: 'P-B', menuName: '나 피자', side: 'L', item: '씬바샤삭L' },
      ]);
      expect(result.bySide.R).toMatchObject({ minKcal: 135, maxKcal: 175, missing: [] });
      expect(result).toMatchObject({ minKcal: null, maxKcal: null });
      expect(formatMissingNutrition(result.missing)).toBe('나 피자(씬바샤삭L)');
    });

    test('하프앤하프: 엣지 영양값이 없으면 피자마다 그 엣지 후보가 누락으로 잡힌다', () => {
      const { 골드스윗R: _omit, ...edgeWithoutGoldR } = edgeMap;
      const result = calcHalfMinMax(halfMenus, completeRaw, edgeWithoutGoldR, {});
      expect(result.bySide.L).toMatchObject({ minKcal: 120, maxKcal: 200, missing: [] });
      expect(result.bySide.R.minKcal).toBeNull();
      expect(formatMissingNutrition(result.bySide.R.missing)).toBe(
        '가 피자(골드스윗R), 나 피자(골드스윗R)'
      );
    });

    test('메뉴마스터에 R 행이 없는 피자(L 전용)는 R 값이 없어도 누락이 아니다', () => {
      const raw = withoutKey('P-B__석쇠R');
      const master = { 'P-A-L': {}, 'P-A-R': {}, 'P-B-L': {} };
      const result = calcHalfMinMax(halfMenus, raw, edgeMap, master);
      expect(result.missing).toEqual([]);
      // R 후보는 가 피자 1종뿐 → 조합 없음(누락 아님)
      expect(result.bySide.R).toMatchObject({ minKcal: null, maxKcal: null, missing: [] });
      expect(result.bySide.L).toMatchObject({ minKcal: 120, maxKcal: 200 });
    });

    test('메뉴마스터에 R 행이 있으면(또는 사이즈 행이 아예 없으면) R 값 누락은 누락이다', () => {
      const raw = withoutKey('P-B__석쇠R');
      const withR = calcHalfMinMax(halfMenus, raw, edgeMap, {
        'P-A-L': {},
        'P-A-R': {},
        'P-B-L': {},
        'P-B-R': {},
      });
      // 석쇠R이 없으면 R 엣지(석쇠R 베이스)도 만들 수 없다
      expect(formatMissingNutrition(withR.bySide.R.missing)).toBe(
        '나 피자(석쇠R·치즈크러스트R·골드스윗R)'
      );
      const noSizeRows = calcHalfMinMax(halfMenus, raw, edgeMap, {});
      expect(noSizeRows.bySide.R.missing).toHaveLength(3);
      // 단종된 R 행은 판매 사이즈가 아니다
      const discontinuedR = calcHalfMinMax(halfMenus, raw, edgeMap, {
        'P-B-L': {},
        'P-B-R': { status: 'discontinued' },
      });
      expect(discontinuedR.bySide.R.missing).toEqual([]);
    });

    test('세트박스: 구성품 영양값이 없으면 양 사이즈 모두 계산 불가 + 구성품 누락 목록', () => {
      const result = calcSetMinMax(
        [
          { label: '사이드', menuCodes: ['S-1'] },
          { label: '음료', menuCodes: ['D-X'] },
        ],
        [
          ...halfMenus,
          { menuCode: 'S-1', menuName: '사이드', category: '사이드' },
          { menuCode: 'D-X', menuName: '음료X', category: '음료' },
        ],
        { ...completeRaw, 'S-1__석쇠L': { weight: 100, kcal: 10 } },
        {},
        halfMenus,
        edgeMap
      );
      expect(result).toMatchObject({ minKcal: null, maxKcal: null });
      expect(result.bySize.L).toMatchObject({ minKcal: null, maxKcal: null });
      expect(result.bySize.R.missing).toEqual([
        { menuCode: 'D-X', menuName: '음료X', item: '영양값' },
      ]);
      expect(result.missing).toEqual([{ menuCode: 'D-X', menuName: '음료X', item: '영양값' }]);
    });

    test('세트박스: 슬롯 메뉴를 못 찾으면 구성 메뉴 없음으로 잡는다', () => {
      const result = calcSetMinMax(
        [{ label: '사이드', menuCodes: ['S-GONE'] }],
        halfMenus,
        completeRaw,
        {},
        halfMenus,
        edgeMap
      );
      expect(result.bySize.L.missing).toEqual([
        { menuCode: 'S-GONE', menuName: '사이드', item: '구성 메뉴 없음' },
      ]);
    });

    test('세트박스: R 피자 후보만 누락이면 R세트만 계산 불가, L세트는 정상', () => {
      const result = calcSetMinMax([], halfMenus, withoutKey('P-A__석쇠R'), {}, halfMenus, edgeMap);
      // L 피자 후보 80(가 씬)~250(나 치즈)
      expect(result.bySize.L).toMatchObject({ minKcal: 80, maxKcal: 250, missing: [] });
      expect(result.bySize.R).toMatchObject({ minKcal: null, maxKcal: null });
      expect(formatMissingNutrition(result.bySize.R.missing)).toBe(
        '가 피자(석쇠R·치즈크러스트R·골드스윗R)'
      );
      expect(result).toMatchObject({ minKcal: null, maxKcal: null });
    });
  });

  test('세트박스는 피자 자동 후보를 L세트/R세트로 나누고 엣지를 반영한다', () => {
    const result = calcSetMinMax(
      [{ label: '사이드', menuCodes: ['S-1'] }],
      [...pizzaMenus, { menuCode: 'S-1', menuName: '사이드', category: '사이드' }],
      rawMap,
      {},
      pizzaMenus,
      edgeMap
    );

    expect(result.bySize.L).toMatchObject({ minKcal: 90, maxKcal: 260 });
    expect(result.bySize.R).toMatchObject({ minKcal: 100, maxKcal: 230 });
    expect(result.minKcal).toBe(90);
    expect(result.maxKcal).toBe(260);
  });

  test('세트박스 구성품은 비피자 단품 슬롯을 우선 사용한다', () => {
    const result = calcSetMinMax(
      [{ label: '사이드', menuCodes: ['S-1'] }],
      [...pizzaMenus, { menuCode: 'S-1', menuName: '사이드', category: '사이드' }],
      {
        ...rawMap,
        'S-1__단품': { weight: 100, kcal: 20 },
      },
      {},
      pizzaMenus,
      edgeMap
    );

    expect(result.bySize.L).toMatchObject({ minKcal: 100, maxKcal: 270 });
    expect(result.bySize.R).toMatchObject({ minKcal: 110, maxKcal: 240 });
  });

  test('엣지 후보 총열량은 베이스 한판 총량에 엣지 절대 총량을 더하고 중량도 합산한다', () => {
    const variants = getPizzaCalorieVariants(
      { menuCode: 'P-W', menuName: '중량 피자' },
      {
        'P-W__석쇠L': { weight: 100, kcal: 100 },
      },
      {
        치즈크러스트L: { weight: 20, kcal: 50 },
      }
    );

    // 한판 총 100kcal + 엣지 절대 50kcal = 150kcal (과거 밀도 합산이면 180으로 부풀려짐)
    expect(variants.find(row => row.crustType === '치즈크러스트L')).toMatchObject({
      weight: 120,
      kcal: 150,
    });
  });

  // 2026-09-22: 사이드(basis 'serving')·음료의 저장 kcal은 1회 제공량 총열량 — 100g당으로 보고
  // ×중량/100을 하면 패밀리박스 열량이 3~4배로 부풀려졌다(콜라 1.25L 550kcal → 6875kcal).
  test('세트박스 구성품 중 사이드(serving)·음료는 저장 kcal을 총열량으로 그대로 더한다', () => {
    const result = calcSetMinMax(
      [{ menuCodes: ['S-SIDE'] }, { menuCodes: ['D-CC-001-1250'] }],
      [
        ...pizzaMenus,
        { menuCode: 'S-SIDE', menuName: '스파게티', category: '사이드' },
        { menuCode: 'D-CC-001-1250', menuName: '콜라 1.25L', category: '음료' },
      ],
      {
        ...rawMap,
        'S-SIDE__석쇠L': { weight: 432, kcal: 627, basis: 'serving' },
        'D-CC-001-1250__단품': { weight: 1250, kcal: 550 },
      },
      {},
      pizzaMenus,
      edgeMap
    );

    // L 피자 80(씬)~250(나 피자+치즈크러스트) + 627 + 550, R 피자 90~220 + 1177
    expect(result.bySize.L).toMatchObject({ minKcal: 1257, maxKcal: 1427 });
    expect(result.bySize.R).toMatchObject({ minKcal: 1267, maxKcal: 1397 });
  });

  test('세트박스 슬롯이 출력 대표 메뉴로 연결된 변형 코드를 가리키면 대표 코드의 행으로 찾는다', () => {
    const result = calcSetMinMax(
      [{ menuCodes: ['S-SPG-002-1'] }],
      [...pizzaMenus, { menuCode: 'S-SPG-002', menuName: '오븐 스파게티', category: '사이드' }],
      { ...rawMap, 'S-SPG-002__석쇠L': { weight: 432, kcal: 627, basis: 'serving' } },
      { 'S-SPG-002-1': { menuCode: 'S-SPG-002-1', outputMenuCode: 'S-SPG-002' } },
      pizzaMenus,
      edgeMap
    );
    expect(result.bySize.L).toMatchObject({ minKcal: 707, maxKcal: 877 });
  });

  test('세트박스 구성품에 부분 수량(qty/baseQty)이 있으면 영양값을 비율만큼만 반영한다', () => {
    // S-1__석쇠L = weight 100, kcal 10 → 완제품 기여분 10kcal/100g. qty 2 / baseQty 4 = 절반만 반영.
    const result = calcSetMinMax(
      [{ menuCodes: ['S-1'], qty: 2, baseQty: 4 }],
      [...pizzaMenus, { menuCode: 'S-1', menuName: '사이드', category: '사이드' }],
      rawMap,
      {},
      pizzaMenus,
      edgeMap
    );

    // 전체 수량 기준 결과(90/260, 100/230)에서 사이드 기여분(10)의 절반(5)만큼만 줄어든다.
    expect(result.bySize.L).toMatchObject({ minKcal: 85, maxKcal: 255 });
    expect(result.bySize.R).toMatchObject({ minKcal: 95, maxKcal: 225 });
  });

  test('세트박스 구성품에 qty/baseQty가 없으면 기존과 동일하게 전체 수량을 반영한다', () => {
    const withoutRatio = calcSetMinMax(
      [{ menuCodes: ['S-1'] }],
      [...pizzaMenus, { menuCode: 'S-1', menuName: '사이드', category: '사이드' }],
      rawMap,
      {},
      pizzaMenus,
      edgeMap
    );
    expect(withoutRatio.bySize.L).toMatchObject({ minKcal: 90, maxKcal: 260 });
    expect(withoutRatio.bySize.R).toMatchObject({ minKcal: 100, maxKcal: 230 });
  });

  test('세트박스는 피자 후보와 구성품 중량 범위를 함께 계산한다', () => {
    const result = calcSetMinMax(
      [{ label: '사이드', menuCodes: ['S-1'] }],
      [...pizzaMenus, { menuCode: 'S-1', menuName: '사이드', category: '사이드' }],
      {
        ...rawMap,
        'P-B__석쇠L': { weight: 120, kcal: 200 },
        'S-1__단품': { weight: 80, kcal: 10 },
      },
      {},
      pizzaMenus,
      {
        ...edgeMap,
        치즈크러스트L: { weight: 20, kcal: 50 },
      }
    );

    expect(result.bySize.L).toMatchObject({
      minWeight: 180,
      maxWeight: 220,
    });
  });
});

describe('buildSetPreviewRows', () => {
  const menuRefs = [...pizzaMenus, { menuCode: 'S-1', menuName: '사이드', category: '사이드' }];
  const setComps = [
    {
      kind: 'set',
      setName: '세트A',
      setSide: 'L',
      slots: [{ label: '사이드', menuCodes: ['S-1'] }],
    },
    {
      kind: 'set',
      setName: '세트A',
      setSide: 'R',
      slots: [{ label: '사이드', menuCodes: ['S-1'] }],
    },
  ];

  test('세트박스 L/R 사이드별로 한 행씩 min/max 열량을 반환한다 ("계산 결과" 미리보기용)', () => {
    const rows = buildSetPreviewRows(setComps, menuRefs, rawMap, {}, pizzaMenus, edgeMap);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ setName: '세트A', side: 'L', minKcal: 90, maxKcal: 260 });
    expect(rows[1]).toMatchObject({ setName: '세트A', side: 'R', minKcal: 100, maxKcal: 230 });
  });

  test('kind가 set이 아니거나 setSide가 L/R이 아니면 제외한다', () => {
    const rows = buildSetPreviewRows(
      [
        { kind: 'half', setSide: 'L' },
        { kind: 'set', setSide: 'X' },
      ],
      menuRefs,
      rawMap,
      {},
      pizzaMenus,
      edgeMap
    );
    expect(rows).toEqual([]);
  });

  test('setComps가 비어있으면 빈 배열을 반환한다', () => {
    expect(buildSetPreviewRows([], menuRefs, rawMap, {}, pizzaMenus, edgeMap)).toEqual([]);
    expect(buildSetPreviewRows(null, menuRefs, rawMap, {}, pizzaMenus, edgeMap)).toEqual([]);
  });
});
