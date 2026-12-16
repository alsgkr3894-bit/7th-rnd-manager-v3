/**
 * 2026-12-16 업무 결정 회귀 테스트. 기대값은 손으로 계산한 숫자다.
 *  1. 수동 단가만 있는(단가 파일 기록 없는) 식자재는 두 시점 같은 수동 단가로 비교하고 표시한다.
 *  2. 원가마진표 과거 단가 보기에서 계산 못 하는 메뉴도 표에 남겨 계산 불가 + 사유를 붙인다.
 *  3. 기본제공(freeProvided) 식자재는 0원 단가가 정상이다(플래그 없으면 0원은 계산 불가).
 *  4. 공통묶음 빈 수량 = 그 사이즈에 쓰지 않음, 0 = 오류, 모든 사이즈 빈 줄 = 저장 차단.
 *  그 밖에 외부 리뷰 지적 확인: 단가 우선순위 공용 함수(고정 단가·묶음 품목), 제품코드 대소문자,
 *  엣지 부분합, 0원 엑셀 셀, 엣지&도우 판매가.
 *
 * 재료
 *  치즈 CHZ 1000g: 기준일 10,000원 → 최신 12,000원 (g당 10 → 12원)
 *  양파(코드 없음, id 7) 수동 3,000원/1000g = g당 3원
 *  만능 MAN: 코드 있지만 어느 단가 파일에도 없음, 수동 2,000원/100개 = 개당 20원
 *  소스 SAU: 최신 파일에만 5,000원, 수동 4,000원 — 단가 기록이 있어 수동 단가만 있는 식자재가 아니다
 */
import { createRequire } from 'node:module';
import { describe, expect, jest, test } from '@jest/globals';

const workbooks = [];
const XLSX = createRequire(import.meta.url)('xlsx-js-style');
jest.unstable_mockModule('xlsx-js-style', () => ({
  default: { ...XLSX, writeFile: workbook => workbooks.push(workbook) },
}));

const { buildUnitPriceMap, buildPastUnitPriceMap, resolveIngredientPackagePrice } =
  await import('@/lib/recipe');
const { buildCostComparisonPrices, compareCostRows, describeManualAssumed, MANUAL_PRICE_RULE } =
  await import('@/lib/report/cost-comparison');
const { buildMarginPastRows } = await import('@/lib/cost/margin/past-cost-rows');
const { componentsCostResult } = await import('@/lib/cost/shared/effective-cost');
const { buildRecord } = await import('@/lib/ingredient/normalize');
const { mergeIngredientRows } = await import('@/lib/ingredient/index.js');
const { isIngredientMissingPackagePrice } = await import('@/lib/ingredient/price-status');
const { buildManageRowModel } = await import('@/components/ingredient/manage-row/manageRowUtils');
const { validateStoreRecord } = await import('@/lib/db/store-schemas');
const { buildAppliedRecipeGroupComponents } = await import('@/lib/cost/recipe-groups/effective');
const { findInvalidGroupQuantities } = await import('@/lib/cost/recipe-groups/store');
const { summarizeMenuRecipe } = await import('@/lib/menu-master/recipe-summary');
const { buildPriceLookupsByFile, listCostChangeBaselines } =
  await import('@/lib/report/cost-change');
const { buildPriceCostImpact } = await import('@/lib/report/price-cost-impact');
const { buildEdgeMetadata } = await import('@/lib/cost/margin/build-rows');
const { exportCostXlsx } = await import('@/lib/report/export-cost-xlsx');

const ingredients = [
  { id: 1, productCode: 'CHZ', ingredientName: '치즈', baseQuantity: 1000, baseUnitType: 'g' },
  { id: 7, productCode: '', ingredientName: '양파', baseQuantity: 1000, priceOverride: 3000 },
  { id: 8, productCode: 'MAN', ingredientName: '만능', baseQuantity: 100, priceOverride: 2000 },
  { id: 9, productCode: 'SAU', ingredientName: '소스', baseQuantity: 1000, priceOverride: 4000 },
];
const baseRowMap = new Map([['CHZ', { priceWithTax: 10000 }]]);
const latestRowMap = new Map([
  ['CHZ', { priceWithTax: 12000 }],
  ['SAU', { priceWithTax: 5000 }],
]);
const DATES = { base: '2026-11-20', latest: '2026-12-01' };
const line = (productCode, ingredientName, quantity) => ({ productCode, ingredientName, quantity });
const ONION = { key: '7', productCode: '', name: '양파' };
const MAN = { key: 'MAN', productCode: 'MAN', name: '만능' };

describe('1. 수동 단가(이력 없음) — 두 시점 동일 가정', () => {
  const recipes = {
    R1: [line('CHZ', '치즈', 100), line('', '양파', 50)],
    R2: [line('MAN', '만능', 2)],
    R3: [line('CHZ', '치즈', 100)],
    R4: [line('SAU', '소스', 10), line('', '양파', 10)],
  };
  const rowsOf = upm =>
    new Map(
      Object.entries(recipes).map(([key, components]) => [
        key,
        { cost: componentsCostResult(components, upm).cost },
      ])
    );

  test('결정된 규칙이 적용돼 있다', () => {
    expect(MANUAL_PRICE_RULE).toBe('same-at-both');
  });

  test('수동 단가만 있는 식자재는 두 시점 같은 단가, 단가 기록이 있는 소스는 기준일 단가 없음', () => {
    const prices = buildCostComparisonPrices({
      ingredients,
      baseRowMap,
      latestRowMap,
      latestIsCurrent: true,
      dates: DATES,
    });
    expect(prices.before.get('7').unitPrice).toBe(3);
    expect(prices.after.get('7').unitPrice).toBe(3);
    expect(prices.before.get('MAN').unitPrice).toBe(20);
    expect(prices.after.get('MAN').unitPrice).toBe(20);
    expect(prices.before.get('SAU').unitPrice).toBeNull();
    expect(prices.assumed).toEqual([ONION, MAN]);
    expect(prices.missing).toEqual([
      {
        key: 'SAU',
        productCode: 'SAU',
        name: '소스',
        side: 'base',
        date: '2026-11-20',
        reason: 'file',
      },
    ]);

    const result = compareCostRows(prices, rowsOf);
    // R1: 치즈 1,000 → 1,200 + 양파 50g × 3원 150 = 1,150 → 1,350
    expect([result.beforeRows.get('R1').cost, result.afterRows.get('R1').cost]).toEqual([
      1150, 1350,
    ]);
    // R2: 만능 2개 × 20원 = 40원 두 시점 같음
    expect([result.beforeRows.get('R2').cost, result.afterRows.get('R2').cost]).toEqual([40, 40]);
    expect([...result.missingByRow.keys()]).toEqual(['R4']);
    expect(Object.fromEntries(result.assumedByRow)).toEqual({
      R1: [ONION],
      R2: [MAN],
      R4: [ONION],
    });
    expect(result.assumed).toEqual([ONION, MAN]);
    expect(describeManualAssumed(result.assumed)).toBe(
      '수동 단가(이력 없음) — 두 시점 동일 가정: 양파, 만능(MAN)'
    );
    expect(describeManualAssumed([])).toBe('');
  });

  test('비교일이 과거여도(가격 보고서 기간 지정) 같은 수동 단가를 두 시점에 넣는다', () => {
    const prices = buildCostComparisonPrices({
      ingredients,
      baseRowMap,
      latestRowMap,
      latestIsCurrent: false,
      dates: DATES,
    });
    expect(prices.after.get('MAN').unitPrice).toBe(20);
    expect(prices.assumed.map(item => item.key)).toEqual(['7', 'MAN']);
  });
});

describe('2. 원가마진표 과거 단가 보기 — 계산 불가 메뉴도 표에 남긴다', () => {
  const recipes = [
    {
      menuName: '양파 피자',
      L: [line('CHZ', '치즈', 100), line('', '양파', 50)],
      R: [line('CHZ', '치즈', 50)],
    },
    { menuName: '소스 피자', L: [line('SAU', '소스', 10)], R: [line('CHZ', '치즈', 20)] },
  ];
  const buildRows = upm =>
    recipes.map(recipe => {
      const costMap = {};
      const costIssues = {};
      for (const label of ['L', 'R']) {
        const result = componentsCostResult(recipe[label], upm);
        if (result.cost == null) costIssues[label] = result.issues;
        else costMap[label] = result.cost;
      }
      return {
        menuName: recipe.menuName,
        sizes: [{ label: 'L' }, { label: 'R' }],
        costMap,
        costIssues,
      };
    });

  test('그날 단가가 없는 식자재가 든 사이즈만 계산 불가 + 사유, 행은 그대로 남는다', () => {
    const past = buildMarginPastRows({
      ingredients,
      rowMap: baseRowMap,
      latestRowMap,
      date: '2026-11-20',
      buildRows,
    });
    expect(past.rows.map(row => row.menuName)).toEqual(['양파 피자', '소스 피자']);
    // 양파 피자 L: 치즈 100g × 10 + 양파 50g × 3 = 1,150 / R: 치즈 50g × 10 = 500
    expect(past.rows[0].costMap).toEqual({ L: 1150, R: 500 });
    expect(past.rows[0].manualAssumed).toEqual([ONION]);
    // 소스 피자 L: 소스 기준일 단가 없음 → 계산 불가 / R: 치즈 20g × 10 = 200
    expect(past.rows[1].costMap).toEqual({ R: 200 });
    expect(past.rows[1].costIssues.L).toEqual([
      {
        ingredientName: '소스',
        productCode: 'SAU',
        reason: '기준일 2026-11-20 단가 없음(그날 단가 파일에 없음)',
      },
    ]);
    expect(past.pastIncomplete.map(item => item.row.menuName)).toEqual(['소스 피자']);
    expect(past.pastAssumed).toEqual([ONION]);
  });

  test('지금 단가 행을 주지 않으면 조용히 넘어가지 않고 오류', () => {
    expect(() =>
      buildMarginPastRows({ ingredients, rowMap: baseRowMap, date: '2026-11-20', buildRows })
    ).toThrow('latestRowMap');
  });
});

describe('3. 기본제공(무상) 식자재', () => {
  const meta = [
    {
      productCode: 'FREE',
      ingredientName: '피클',
      baseQuantity: 1,
      priceOverride: 0,
      freeProvided: true,
    },
    { productCode: 'BLANK', ingredientName: '물', baseQuantity: 1, freeProvided: true },
    { productCode: 'ZERO', ingredientName: '영', baseQuantity: 1, priceOverride: 0 },
    {
      productCode: 'PAID',
      ingredientName: '유료',
      baseQuantity: 10,
      priceOverride: 1000,
      freeProvided: true,
    },
    { productCode: 'A', ingredientName: '가', baseQuantity: 10, priceOverride: 500 },
  ];

  test('플래그가 있으면 0원·빈 단가도 원가 0원, 없으면 0원은 계산 불가', () => {
    const map = buildUnitPriceMap(meta, new Map());
    expect(map.get('FREE')).toMatchObject({
      unitPrice: 0,
      unitPriceIssue: null,
      freeProvided: true,
    });
    expect(map.get('BLANK')).toMatchObject({ unitPrice: 0, unitPriceIssue: null });
    expect(map.get('ZERO')).toMatchObject({ unitPrice: null, unitPriceIssue: 'zero-price' });
    // 실제 단가가 있으면 그 단가를 쓴다(1,000원 ÷ 10 = 100원)
    expect(map.get('PAID')).toMatchObject({ unitPrice: 100, freeProvided: false });

    // 가 2개 × 50원 = 100 + 피클 3개 × 0원
    expect(componentsCostResult([line('FREE', '피클', 3), line('A', '가', 2)], map)).toMatchObject({
      cost: 100,
      issues: [],
    });
    expect(componentsCostResult([line('ZERO', '영', 3), line('A', '가', 2)], map)).toMatchObject({
      cost: null,
      issues: [{ ingredientName: '영', productCode: 'ZERO', reason: '단가 0원' }],
    });
    expect(buildPastUnitPriceMap(meta, new Map()).get('FREE').unitPrice).toBe(0);
  });

  test('원가 비교에서 단가 없음·수동 가정으로 잡지 않는다', () => {
    const prices = buildCostComparisonPrices({
      ingredients: meta.slice(0, 1),
      baseRowMap: new Map(),
      latestRowMap: new Map(),
      latestIsCurrent: true,
      dates: DATES,
    });
    expect(prices.missing).toEqual([]);
    expect(prices.assumed).toEqual([]);
  });

  test('식자재 목록·저장·백업 검증', () => {
    const [row] = mergeIngredientRows(
      [{ productCode: 'FREE', productName: '피클', priceWithTax: 0 }],
      new Map([['FREE', { id: 1, ...meta[0] }]])
    );
    expect(row).toMatchObject({ unitPrice: 0, freeProvided: true });
    expect(buildManageRowModel(row)).toMatchObject({ priceWithTax: 0, freeProvided: true });
    expect(isIngredientMissingPackagePrice({ freeProvided: true })).toBe(false);
    expect(isIngredientMissingPackagePrice({})).toBe(true);
    expect(buildRecord({ ingredientName: '피클', freeProvided: true }).freeProvided).toBe(true);
    expect(buildRecord({ ingredientName: '피클' }).freeProvided).toBe(false);
    expect(validateStoreRecord('cost_ingredients', { freeProvided: true })).toBeNull();
    expect(validateStoreRecord('cost_ingredients', { freeProvided: 'yes' })).toContain(
      'freeProvided'
    );
  });
});

describe('4. 공통묶음 빈 수량 = 그 사이즈에 쓰지 않음', () => {
  // 실데이터 "세트박스용-슈퍼콤비네이션"과 같은 모양
  const group = {
    id: 'g1',
    name: '세트박스용-슈퍼콤비네이션',
    sizes: ['L', 'R'],
    defaultCategories: ['세트박스'],
    ingredients: [
      { productCode: 'DL', ingredientName: '도우(L)', quantities: { L: '1', R: '' } },
      { productCode: 'DR', ingredientName: '도우(R)', quantities: { L: '', R: '1' } },
      { productCode: 'BOX', ingredientName: '상자 차감', quantities: { L: '-1', R: '-1' } },
    ],
  };
  const upm = new Map([
    ['DL', { unitPrice: 1000 }],
    ['DR', { unitPrice: 800 }],
    ['BOX', { unitPrice: 100 }],
  ]);
  const menu = size => ({
    menuCode: `S-1-${size}`,
    category: '세트박스',
    size,
    price: 20000,
  });

  test('빈 칸 줄은 그 사이즈 원가에 넣지 않고 오류도 아니다', () => {
    expect(
      buildAppliedRecipeGroupComponents(menu('R'), [group], ['g1']).map(c => [
        c.productCode,
        c.quantity,
      ])
    ).toEqual([
      ['DR', 1],
      ['BOX', -1],
    ]);
    expect(findInvalidGroupQuantities(group)).toEqual([]);
    // R: 도우(R) 800 − 상자 100 = 700 / L: 도우(L) 1,000 − 100 = 900
    for (const [size, cost] of [
      ['R', 700],
      ['L', 900],
    ]) {
      const summary = summarizeMenuRecipe(
        menu(size),
        { components: [], selectedRecipeGroupIds: ['g1'] },
        upm,
        { recipeGroups: [group] }
      );
      expect(summary).toMatchObject({ status: 'ready', costComputable: true, totalCost: cost });
    }
  });

  test('명시적 0은 계산 불가·저장 차단, 모든 사이즈 빈 줄도 저장 차단', () => {
    const zero = {
      ...group,
      ingredients: [{ productCode: 'DL', ingredientName: '도우(L)', quantities: { L: 0, R: '' } }],
    };
    expect(findInvalidGroupQuantities(zero)).toEqual(['도우(L) (L)']);
    const summary = summarizeMenuRecipe(
      menu('L'),
      { components: [], selectedRecipeGroupIds: ['g1'] },
      upm,
      { recipeGroups: [zero] }
    );
    expect(summary).toMatchObject({ status: 'needs-quantity', costComputable: false });
    expect(
      findInvalidGroupQuantities({
        sizes: ['L', 'R'],
        ingredients: [{ ingredientName: '빈 줄', quantities: { L: '', R: null } }],
      })
    ).toEqual(['빈 줄 (모든 사이즈 빈 칸)']);
  });
});

describe('외부 리뷰 지적 확인', () => {
  test('단가 우선순위는 한 함수 — 고정 단가가 먼저, 묶음 품목은 구성 코드 합', () => {
    const rows = new Map([
      ['P', { priceWithTax: 700 }],
      ['A', { priceWithTax: 100 }],
      ['B', { priceWithTax: 200 }],
    ]);
    expect(
      resolveIngredientPackagePrice(
        { productCode: 'P', pinnedPrice: 900, priceOverride: 500 },
        rows
      ).priceWithTax
    ).toBe(900);
    expect(
      resolveIngredientPackagePrice(
        { productCode: 'SET', compositeOf: ['A', 'B'], priceOverride: 1 },
        rows
      ).priceWithTax
    ).toBe(300);
    // 식자재 화면도 같은 규칙 — 묶음 품목 SET의 자체 단가 50원이 아니라 구성 합 300원
    const merged = mergeIngredientRows(
      [
        { productCode: 'SET', priceWithTax: 50 },
        { productCode: 'A', priceWithTax: 100 },
        { productCode: 'B', priceWithTax: 200 },
      ],
      new Map([['SET', { id: 1, productCode: 'SET', baseQuantity: 1, compositeOf: ['A', 'B'] }]])
    );
    expect(merged[0].unitPrice).toBe(300);
  });

  test('원가 변동 기준일 자동 선택은 제품코드 대소문자·공백을 가리지 않는다', () => {
    const files = [
      { id: 3, updateDate: '2026-12-03' },
      { id: 2, updateDate: '2026-12-02' },
      { id: 1, updateDate: '2026-12-01' },
    ];
    const lookups = buildPriceLookupsByFile(
      [
        { fileId: 3, productCode: 'CHZ', priceWithTax: 120 },
        { fileId: 2, productCode: 'chz ', priceWithTax: 100 },
        { fileId: 1, productCode: 'CHZ', priceWithTax: 100 },
      ],
      files
    );
    expect(lookups.get(2).get('CHZ').priceWithTax).toBe(100);
    // 바로 앞 파일(12/02)의 'chz '가 120 → 100으로 달랐다 — 전에는 대소문자가 달라 못 보고 12/01을 골랐다
    expect(listCostChangeBaselines(files, lookups).autoId).toBe(2);
  });

  test('가격 보고서 원가 영향 — 수량 빠진 엣지는 부분합을 변동으로 내지 않는다', () => {
    const impact = buildPriceCostImpact({
      baseRows: [{ productCode: 'CHZ', priceWithTax: 10000 }],
      latestRows: [{ productCode: 'CHZ', priceWithTax: 12000 }],
      ingredients: ingredients.slice(0, 1),
      detailMaps: {},
      recipeGroups: [],
      edges: [
        {
          edgeType: '치즈크러스트',
          size: 'L',
          components: [line('CHZ', '치즈', 10), line('CHZ', '치즈', '')],
        },
      ],
      latestIsCurrent: true,
      dates: DATES,
    });
    // 전에는 치즈 10g 부분합 100 → 120원이 변동으로 나왔다
    expect(impact.menus).toEqual([]);
    expect(impact.uncomputable).toBe(0);
  });

  test("원가마진표 엣지 판매가는 '엣지&도우' 카테고리 행도 읽는다", () => {
    const meta = buildEdgeMetadata(
      [
        {
          edgeType: '치즈크러스트',
          size: 'L',
          expandInMargin: true,
          components: [line('CHZ', '치즈', 10)],
        },
      ],
      [{ menuName: '치즈크러스트', category: '엣지&도우', size: 'L', price: 3000 }],
      new Map([['CHZ', { unitPrice: 10 }]])
    );
    expect(meta.edgePriceByType['치즈크러스트']).toEqual({ L: 3000 });
  });

  test('원가 보고서 엑셀 — 0원 판매가·원가는 0으로, 계산 불가는 글자로', async () => {
    workbooks.length = 0;
    await exportCostXlsx(
      '2026년 12월',
      [
        [
          'pizza',
          {
            label: '피자',
            color: '#000',
            menus: [
              { code: 'P-1-L', name: '영원 피자', size: 'L', sale: 0, cost: 0, rate: 0 },
              {
                code: 'P-2-L',
                name: '불가 피자',
                size: 'L',
                sale: 1000,
                cost: null,
                costIssue: true,
              },
            ],
          },
        ],
      ],
      [],
      40
    );
    const rows = XLSX.utils.sheet_to_json(workbooks[0].Sheets['메뉴 상세'], { header: 1 });
    // 열: 카테고리, 메뉴명, L판매가, L원가, L원가율, …
    const zero = rows.find(row => String(row[1]).includes('영원 피자'));
    const broken = rows.find(row => String(row[1]).includes('불가 피자'));
    expect(zero.slice(2, 4)).toEqual([0, 0]);
    expect(broken.slice(2, 4)).toEqual([1000, '계산 불가']);
  });
});
