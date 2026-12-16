/**
 * 2026-12-16 원가 계산 정확성 — 누락·비정상 값을 0원으로 계산하지 않는다(재현 + 회귀).
 * 기대값은 앱 계산 함수가 아니라 손으로 계산한 값이다.
 */
import { describe, expect, test } from '@jest/globals';
import { calcUnitPrice, unitPriceIssueOf } from '@/lib/cost/calc-unit-price';
import { buildUnitPriceMap } from '@/lib/recipe';
import {
  componentCostIssue,
  componentEffectiveUnitPrice,
  componentsCostResult,
} from '@/lib/cost/shared/effective-cost';
import { edgeCostResult } from '@/lib/cost/edge-dough/calc';
import {
  buildMenuRecipeSummaryMap,
  summarizeMenuEdge,
  summarizeMenuRecipe,
} from '@/lib/menu-master/recipe-summary';
import {
  applyEdgeMenuCosts,
  applyHalfHalfCosts,
  buildDerivedRows,
  buildDetailRows,
  buildEdgeMetadata,
} from '@/lib/cost/margin/build-rows';
import { buildMarginExcelRows } from '@/lib/cost/margin/export-rows';
import { buildCostReportData, buildRecipePrintRows } from '@/lib/report/build-cost-report';
import { buildRecipePrintMenus } from '@/lib/report/recipe-print-rows';
import { buildHalfHalfCostBySize } from '@/lib/cost/half-half';
import { applyHalfHalfSummaryCosts, buildRows } from '@/lib/cost/shared/buildSummaryRows';
import { buildMenuDataQualityReport, QUALITY_KINDS } from '@/lib/menu-master/data-quality';
import { findInvalidGroupQuantities } from '@/lib/cost/recipe-groups/store';
import { buildRecord } from '@/lib/ingredient/normalize';

const CAT_KEYS = ['피자', '엣지'];
const CAT_META = {
  피자: { id: 'pizza', color: '#000', label: '피자' },
  엣지: { id: 'edge', color: '#000', label: '엣지 & 도우' },
};

describe('단가 계산 — 0·음수·빈값·NaN·Infinity·기준수량 0 이하', () => {
  test.each([
    [0, 1000, 'zero-price'],
    [-500, 1000, 'invalid-price'],
    [null, 1000, 'no-price'],
    ['', 1000, 'no-price'],
    [NaN, 1000, 'invalid-price'],
    [Infinity, 1000, 'invalid-price'],
    [5000, 0, 'invalid-base-quantity'],
    [5000, -1, 'invalid-base-quantity'],
    [5000, null, 'invalid-base-quantity'],
    [5000, Infinity, 'invalid-base-quantity'],
  ])('단가 %p / 기준수량 %p → 단가 없음(null), 사유 %s', (price, qty, reason) => {
    expect(calcUnitPrice(price, qty)).toBeNull();
    expect(unitPriceIssueOf(price, qty)).toBe(reason);
  });

  test('정상·경계값: 1원/1000g = 0.001원/g', () => {
    expect(calcUnitPrice(1, 1000)).toBeCloseTo(0.001);
    expect(unitPriceIssueOf(1, 1000)).toBeNull();
  });

  test('기준수량이 없는 식자재는 구성품에 저장된 옛 단가로 대신하지 않는다(계산 불가)', () => {
    const map = buildUnitPriceMap(
      [{ productCode: 'A', ingredientName: '치즈', baseQuantity: null, priceOverride: 5000 }],
      new Map()
    );
    expect(map.get('A')).toMatchObject({
      unitPrice: null,
      unitPriceIssue: 'invalid-base-quantity',
    });
    const component = { productCode: 'A', ingredientName: '치즈', quantity: 10, unitPrice: 4 };
    expect(componentEffectiveUnitPrice(component, map)).toBeNull();
    expect(componentCostIssue(component, map)).toEqual({
      ingredientName: '치즈',
      productCode: 'A',
      reason: '기준수량 없음',
    });
  });

  test('수동 단가 0원은 정상 단가가 아니다(무상 지정 기능 없음)', () => {
    const map = buildUnitPriceMap(
      [{ productCode: 'Z', ingredientName: '무', baseQuantity: 1000, priceOverride: 0 }],
      new Map()
    );
    const component = { productCode: 'Z', ingredientName: '무', quantity: 10, unitPrice: 3 };
    expect(componentCostIssue(component, map)?.reason).toBe('단가 0원');
  });

  test('단가표에서 단가가 빈 식자재(no-price)는 종전대로 저장된 단가를 쓴다(2026-12-04 규칙 유지)', () => {
    const map = buildUnitPriceMap(
      [{ productCode: 'B', ingredientName: '양파', baseQuantity: 1000 }],
      new Map()
    );
    expect(map.get('B').unitPriceIssue).toBe('no-price');
    expect(
      componentEffectiveUnitPrice({ productCode: 'B', quantity: 10, unitPrice: 2.5 }, map)
    ).toBe(2.5);
  });

  test('저장 단가 0·음수는 단가 없음으로 본다', () => {
    const map = new Map();
    expect(
      componentCostIssue({ ingredientName: '수동', quantity: 5, unitPrice: 0 }, map)?.reason
    ).toBe('단가 0원');
    expect(
      componentCostIssue({ ingredientName: '수동', quantity: 5, unitPrice: -3 }, map)?.reason
    ).toBe('단가 오류');
  });

  test('일부 구성품 단가가 없으면 합계는 부분합이 아니라 null + 누락 목록', () => {
    const map = new Map([['A', { unitPrice: 10 }]]);
    const result = componentsCostResult(
      [
        { productCode: 'A', ingredientName: '치즈', quantity: 10 },
        { productCode: 'X', ingredientName: '소스', quantity: 5 },
      ],
      map
    );
    expect(result.cost).toBeNull();
    expect(result.issues).toEqual([
      { ingredientName: '소스', productCode: 'X', reason: '단가 없음' },
    ]);
    expect(
      componentsCostResult([{ productCode: 'A', ingredientName: '치즈', quantity: 10 }], map).cost
    ).toBe(100);
  });

  test('직접 레시피 수량 0 이하·공통묶음 수량 0은 수량 없음, 공통묶음·엣지 음수는 정상 차감', () => {
    const map = new Map([['A', { unitPrice: 10 }]]);
    const opt = { requirePositiveQuantity: true };
    expect(componentCostIssue({ productCode: 'A', quantity: 0 }, map, opt)?.reason).toBe(
      '수량 없음'
    );
    expect(
      componentCostIssue({ productCode: 'A', quantity: 0, source: 'recipe-group' }, map)?.reason
    ).toBe('수량 없음');
    expect(
      componentCostIssue({ productCode: 'A', quantity: -2, source: 'recipe-group' }, map, opt)
    ).toBeNull();
    expect(componentCostIssue({ productCode: 'A', quantity: -35 }, map)).toBeNull();
  });
});

describe('유료 엣지 원가 누락 — 0원 금지', () => {
  const cheese = {
    category: '엣지',
    menuName: '치즈크러스트 L',
    edgeKey: '치즈크러스트',
    size: 'L',
  };

  test('엣지 레코드 없음·구성품 없음은 계산 불가', () => {
    expect(edgeCostResult(null).issues[0].reason).toBe('엣지 원가 미설정');
    expect(edgeCostResult({ components: [] }).issues[0].reason).toBe('엣지 구성품 없음');
  });

  test('메뉴마스터 요약: 치즈크러스트 설정 없음 → 계산 불가, 석쇠 → 추가 원가 0원(명시 예외)', () => {
    const missing = summarizeMenuEdge({ ...cheese, price: 5000 }, []);
    expect(missing).toMatchObject({ hasRecipe: false, costComputable: false, totalCost: null });
    expect(missing.costRate).toBeNull();
    const plain = summarizeMenuEdge({ category: '엣지', menuName: '석쇠', price: 0 }, []);
    expect(plain).toMatchObject({ costComputable: true, totalCost: 0, costIssues: [] });
  });

  test('메뉴마스터 요약: 엣지 구성품 단가 누락 → 부분합 대신 계산 불가', () => {
    const edges = [
      {
        edgeType: '치즈크러스트',
        size: 'L',
        components: [
          { productCode: 'M', ingredientName: '모짜', quantity: 4.5 },
          { productCode: 'D', ingredientName: '도우', quantity: -35 },
        ],
      },
    ];
    const map = new Map([['D', { unitPrice: 10 }]]);
    const summary = summarizeMenuEdge({ ...cheese, price: 5000 }, edges, map);
    expect(summary.hasRecipe).toBe(true);
    expect(summary.costComputable).toBe(false);
    expect(summary.costIssues[0]).toMatchObject({ productCode: 'M', reason: '단가 없음' });
  });

  test('원가 진단(품질 점검)에 엣지 원가 누락이 나온다', () => {
    const menu = { ...cheese, menuCode: 'OPT-EDGE-002-L', price: 5000 };
    const summaries = buildMenuRecipeSummaryMap([menu], {}, new Map(), { edges: [] });
    const report = buildMenuDataQualityReport([menu], summaries);
    const kinds = report.issues.map(issue => issue.kind);
    expect(kinds).toContain(QUALITY_KINDS.MISSING_EDGE_COST);
    expect(kinds).not.toContain(QUALITY_KINDS.MISSING_RECIPE);
  });

  test('원가마진표: 설정 없는 유료 엣지는 원가 0이 아니라 costIssues, 석쇠는 원가 없이 둔다', () => {
    const rows = [
      {
        menuCategory: '엣지',
        menuName: '치즈크러스트',
        edgeKey: '치즈크러스트',
        sizes: [{ label: 'L' }],
        costMap: {},
      },
      { menuCategory: '엣지', menuName: '석쇠', sizes: [{ label: '단일' }], costMap: {} },
    ];
    applyEdgeMenuCosts(rows, []);
    expect(rows[0].costMap).toEqual({});
    expect(rows[0].costIssues.L[0].reason).toBe('엣지 원가 미설정');
    expect(rows[1].costIssues).toBeUndefined();
    const [, , , costCell] = buildMarginExcelRows([rows[0]], ['L'], 'cost', { fees: [] }, null)[1];
    expect(costCell).toBe('계산 불가');
  });

  test('원가 보고서: 설정 없는 유료 엣지 → cost null + 진단 목록, 석쇠 → 0원·진단 없음', () => {
    const report = buildCostReportData(
      [
        {
          menuCode: 'OPT-EDGE-002-L',
          menuName: '치즈크러스트 L',
          category: '엣지',
          size: 'L',
          price: 5000,
        },
        { menuCode: 'OPT-EDGE-001', menuName: '석쇠', category: '엣지', price: 0 },
      ],
      { detailMaps: {}, edges: [], recipeGroups: [], upm: new Map() },
      CAT_KEYS,
      CAT_META
    );
    const byCode = Object.fromEntries(report.edge.menus.map(m => [m.code, m]));
    expect(byCode['OPT-EDGE-002-L'].cost).toBeNull();
    expect(byCode['OPT-EDGE-002-L'].costIssue).toContain('엣지 원가 미설정');
    expect(byCode['OPT-EDGE-001'].cost).toBe(0);
    expect(report._diagnostics.map(d => d.code)).toEqual(['OPT-EDGE-002-L']);
  });
});

describe('엣지 판매가 없는 파생 행 — 피자 판매가로 원가율을 내지 않는다', () => {
  const base = {
    id: 'detail||P-001',
    menuCode: 'P-001-L',
    menuName: '피자',
    menuCategory: '피자',
    sizes: [{ label: 'L', sellingPrice: 20000 }],
    costMap: { L: 5000 },
  };
  const edges = [
    {
      edgeType: '치즈크러스트',
      size: 'L',
      expandInMargin: true,
      components: [{ quantity: 1, unitPrice: 1000 }],
    },
  ];

  test('치즈크러스트 판매가 없음 → 판매가 미설정(원가 6,000원은 유지)', () => {
    const meta = buildEdgeMetadata(edges, []);
    const [row] = buildDerivedRows([base], meta, new Set());
    expect(row.costMap).toEqual({ L: 6000 });
    expect(row.sizes[0].sellingPrice).toBeNull();
    expect(row.priceIssues.L).toBe('치즈크러스트 판매가 미설정');
  });

  test('판매가 5,000원이 있으면 25,000원', () => {
    const meta = buildEdgeMetadata(edges, [
      { category: '엣지', menuName: '치즈크러스트 L', size: 'L', price: 5000 },
    ]);
    const [row] = buildDerivedRows([base], meta, new Set());
    expect(row.sizes[0].sellingPrice).toBe(25000);
    expect(row.priceIssues).toEqual({});
  });

  test('빈 엣지 레시피는 0원이 아니라 계산 불가', () => {
    const meta = buildEdgeMetadata(
      [{ ...edges[0], components: [] }],
      [{ category: '엣지', menuName: '치즈크러스트 L', size: 'L', price: 5000 }]
    );
    expect(meta.edgeCostByType.치즈크러스트).toEqual({});
    const [row] = buildDerivedRows([base], meta, new Set());
    expect(row.costMap).toEqual({});
    expect(row.costIssues.L[0].reason).toBe('엣지 구성품 없음');
  });
});

describe('하프앤하프 — 모든 화면 같은 공용 규칙(B안: 서로 다른 피자 2종)', () => {
  const unitPriceMap = new Map([
    ['A', { unitPrice: 10 }],
    ['B', { unitPrice: 30 }],
  ]);
  const recipe = (menuCode, code, quantity) => ({
    menuCode,
    size: 'L',
    components: [{ productCode: code, ingredientName: code, quantity }],
  });
  const menus = [
    { menuCode: 'P-OR-001-L', menuName: '갑', category: '피자/오리지널', size: 'L', price: 20000 },
    { menuCode: 'P-OR-002-L', menuName: '을', category: '피자/오리지널', size: 'L', price: 20000 },
    {
      menuCode: 'P-OR-003-L',
      menuName: '병(숨김)',
      category: '피자/오리지널',
      size: 'L',
      price: 20000,
      hidden: true,
    },
    {
      menuCode: 'P-HH-001-L',
      menuName: '하프',
      category: '피자/하프앤하프',
      size: 'L',
      price: 21000,
    },
  ];
  const pizza = new Map([
    ['P-OR-001-L', recipe('P-OR-001-L', 'A', 300)], // 3,000원
    ['P-OR-002-L', recipe('P-OR-002-L', 'B', 200)], // 6,000원
    ['P-OR-003-L', recipe('P-OR-003-L', 'B', 1000)], // 30,000원 — 숨김이라 후보 아님
  ]);
  // (6,000 + 3,000) ÷ 2 = 4,500원
  const EXPECTED = 4500;

  test('메뉴마스터 요약·원가마진표·원가 보고서·전체 종합원가표가 같은 4,500원', () => {
    const summary = buildMenuRecipeSummaryMap(menus, { pizza }, unitPriceMap).get('P-HH-001-L');
    expect(summary).toMatchObject({ hasRecipe: true, totalCost: EXPECTED, costComputable: true });

    const prices = menus.map(m => ({ ...m }));
    const margin = buildDetailRows(prices, { pizzaMap: pizza }, unitPriceMap);
    applyHalfHalfCosts(margin, { discontinuedCodes: new Set(['P-OR-003-L']) });
    expect(margin.find(r => r.menuCode === 'P-HH-001-L').costMap.L).toBe(EXPECTED);

    const report = buildCostReportData(
      prices.filter(p => !p.hidden),
      { detailMaps: { pizza }, edges: [], recipeGroups: [], upm: unitPriceMap },
      CAT_KEYS,
      CAT_META
    );
    expect(report.pizza.menus.find(m => m.code === 'P-HH-001-L').cost).toBe(EXPECTED);

    const rows = buildRows(prices, { pizza }, unitPriceMap);
    applyHalfHalfSummaryCosts(rows, new Map(menus.map(m => [m.menuCode, m])));
    expect(rows.find(r => r.menuCode === 'P-HH-001-L').cost).toBe(EXPECTED);
  });

  test('오리지널 피자가 하나뿐이면(같은 피자 두 쪽) 계산 불가', () => {
    const half = buildHalfHalfCostBySize([{ menuName: '갑', size: 'L', cost: 3000 }]);
    expect(half.L.cost).toBeNull();
  });

  test('후보 중 원가 계산 불가 피자가 있으면 하프앤하프도 계산 불가(최대·최소가 틀릴 수 있다)', () => {
    const half = buildHalfHalfCostBySize([
      { menuName: '갑', size: 'L', cost: 3000 },
      { menuName: '을', size: 'L', cost: 6000 },
      { menuName: '정', size: 'L', cost: null, issues: [{ reason: '단가 없음' }] },
    ]);
    expect(half.L.cost).toBeNull();
    expect(half.L.issues[0].reason).toContain('정');
  });
});

describe('레시피 출력 — 줄 소계 표시값 합 = 메뉴 합계, 누락은 계산 불가', () => {
  const rowsFor = components =>
    buildRecipePrintRows({
      detailMaps: {
        pizza: new Map([['P-1-L', { menuCode: 'P-1-L', menuName: '피자', size: 'L', components }]]),
      },
      unitPriceMap: new Map(),
    });

  test('원값 합 9,630.6 → 합계 9,631, 표시 줄 합도 9,631', () => {
    const [row] = rowsFor([
      { ingredientName: 'a', quantity: 1, unitPrice: 3210.2 },
      { ingredientName: 'b', quantity: 1, unitPrice: 3210.2 },
      { ingredientName: 'c', quantity: 1, unitPrice: 3210.2 },
    ]);
    expect(row.totalCost).toBe(9631);
    expect(row.components.reduce((sum, c) => sum + c.subtotal, 0)).toBe(9631);
    expect(row.components.map(c => c.subtotal).sort()).toEqual([3210, 3210, 3211]);
  });

  test('단가 없는 줄이 있으면 합계·메뉴 합계는 0이 아니라 null(계산 불가)', () => {
    const rows = rowsFor([
      { ingredientName: 'a', quantity: 10, unitPrice: 5 },
      { ingredientName: 'b', quantity: 10 },
    ]);
    expect(rows[0].totalCost).toBeNull();
    const [menu] = buildRecipePrintMenus(rows);
    expect(menu.totalCost).toBeNull();
    expect(menu.sizeTotals.L).toBeNull();
    expect(menu.components.find(c => c.ingredientName === 'b').sizeSubtotals.L).toBeNull();
  });
});

describe('메뉴마스터 요약 — 단가 누락 메뉴의 원가율·마진을 확정값처럼 내지 않는다', () => {
  test('단가 없는 구성품 → costComputable false, 원가율·마진 null', () => {
    const summary = summarizeMenuRecipe(
      { menuCode: 'P-1-L', category: '피자/오리지널', size: 'L', price: 10000 },
      { components: [{ productCode: 'X', ingredientName: '소스', quantity: 5 }] },
      new Map()
    );
    expect(summary).toMatchObject({
      status: 'needs-price',
      costComputable: false,
      costRate: null,
      marginAmount: null,
    });
  });

  test('공통묶음 수량 0 → 수량 누락(0원 정상 원가로 보지 않음)', () => {
    const summary = summarizeMenuRecipe(
      { menuCode: 'P-1-L', category: '피자/오리지널', size: 'L', price: 10000 },
      { components: [], selectedRecipeGroupIds: ['g1'] },
      new Map([['A', { unitPrice: 10 }]]),
      {
        recipeGroups: [
          {
            id: 'g1',
            sizes: ['L'],
            defaultCategories: ['피자'],
            ingredients: [{ productCode: 'A', ingredientName: '박스', quantities: { L: 0 } }],
          },
        ],
      }
    );
    expect(summary.status).toBe('needs-quantity');
    expect(summary.costComputable).toBe(false);
  });
});

describe('입력 단계 차단', () => {
  // 2026-12-16 결정: 빈 칸은 "그 사이즈에 쓰지 않음"(정상), 0은 차단, 모든 사이즈가 빈 줄도 차단
  test('공통묶음: 0·모든 사이즈 빈 줄은 저장 차단, 한 사이즈 빈 칸·음수(차감)는 허용', () => {
    expect(
      findInvalidGroupQuantities({
        sizes: ['L', 'R'],
        ingredients: [
          { ingredientName: '박스', quantities: { L: 1, R: '' } },
          { ingredientName: '도우', quantities: { L: 0, R: -1 } },
          { ingredientName: '소스', quantities: { L: '', R: ' ' } },
        ],
      })
    ).toEqual(['도우 (L)', '소스 (모든 사이즈 빈 칸)']);
  });

  test('식자재 포장수량 0은 저장 차단, 빈 값은 허용', () => {
    expect(() => buildRecord({ ingredientName: 'A', baseQuantity: 0 })).toThrow('0보다 커야');
    expect(buildRecord({ ingredientName: 'A', baseQuantity: '' }).baseQuantity).toBeNull();
  });
});

describe('엣지 파생 행 원가 — 피자·엣지 원값을 더해 한 번만 반올림', () => {
  test('피자 5,000.4 + 엣지 1,000.4 = 6,000.8 → 6,001 (각각 반올림하면 6,000)', () => {
    const map = new Map([
      ['A', { unitPrice: 5000.4 }],
      ['E', { unitPrice: 1000.4 }],
    ]);
    const pizza = new Map([
      [
        'P-001-L',
        { menuCode: 'P-001-L', size: 'L', components: [{ productCode: 'A', quantity: 1 }] },
      ],
    ]);
    const detail = buildDetailRows(
      [
        {
          menuCode: 'P-001-L',
          menuName: '피자',
          category: '피자/오리지널',
          size: 'L',
          price: 20000,
        },
      ],
      { pizzaMap: pizza },
      map
    );
    expect(detail[0].costMap.L).toBe(5000);
    const meta = buildEdgeMetadata(
      [
        {
          edgeType: '치즈크러스트',
          size: 'L',
          expandInMargin: true,
          components: [{ productCode: 'E', quantity: 1 }],
        },
      ],
      [{ category: '엣지', menuName: '치즈크러스트 L', size: 'L', price: 5000 }],
      map
    );
    expect(meta.edgeCostByType.치즈크러스트.L).toBe(1000);
    const [row] = buildDerivedRows(detail, meta, new Set());
    expect(row.costMap.L).toBe(6001);
  });
});

describe('레시피 출력 — 하프앤하프는 공용 규칙(B안)으로, 0원 금지', () => {
  const recipe = (menuCode, category, components) => ({
    menuCode,
    menuName: menuCode,
    category,
    size: 'L',
    components,
  });
  const map = new Map([['A', { unitPrice: 10 }]]);
  const detailMapsWith = (...recipes) => ({ pizza: new Map(recipes.map(r => [r.menuCode, r])) });
  const hh = recipe('P-HH-001-L', '피자/하프앤하프', []);

  test('오리지널 3,000·6,000(숨김 30,000 제외) → (6,000+3,000)÷2 = 4,500', () => {
    const rows = buildRecipePrintRows({
      detailMaps: detailMapsWith(
        recipe('P-OR-001-L', '피자/오리지널', [{ productCode: 'A', quantity: 300 }]),
        recipe('P-OR-002-L', '피자/오리지널', [{ productCode: 'A', quantity: 600 }]),
        recipe('P-OR-003-L', '피자/오리지널', [{ productCode: 'A', quantity: 3000 }]),
        hh
      ),
      unitPriceMap: map,
      halfHalfExcludeCodes: new Set(['P-OR-003-L']),
    });
    expect(rows.find(r => r.menuCode === 'P-HH-001-L').totalCost).toBe(4500);
  });

  test('오리지널 피자가 1종뿐이면 0원이 아니라 계산 불가', () => {
    const rows = buildRecipePrintRows({
      detailMaps: detailMapsWith(
        recipe('P-OR-001-L', '피자/오리지널', [{ productCode: 'A', quantity: 300 }]),
        hh
      ),
      unitPriceMap: map,
    });
    expect(rows.find(r => r.menuCode === 'P-HH-001-L').totalCost).toBeNull();
  });
});
