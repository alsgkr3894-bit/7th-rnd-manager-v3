/**
 * 원가 보고서의 원가 변동 비교: 기준일 단가로 다시 계산한 원가와 현재 원가의 차이.
 * 기대값은 손으로 계산한 숫자다(cost-output-chain-regression과 같은 재료).
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, jest, test } from '@jest/globals';

const workbooks = [];
const XLSX = createRequire(import.meta.url)('xlsx-js-style');
jest.unstable_mockModule('xlsx-js-style', () => ({
  default: { ...XLSX, writeFile: workbook => workbooks.push(workbook) },
}));

const { buildUnitPriceMap } = await import('@/lib/recipe');
const { buildCostReportData } = await import('@/lib/report/build-cost-report');
const { buildCostChange, buildPriceLookupsByFile, listCostChangeBaselines } =
  await import('@/lib/report/cost-change');
const { exportCostXlsx } = await import('@/lib/report/export-cost-xlsx');
const { PAST_COST_SIMULATION_LABEL } = await import('@/lib/report/cost-comparison');

const CAT_KEYS = ['피자', '사이드'];
const CAT_META = {
  피자: { id: 'pizza', label: '피자', color: '#000' },
  사이드: { id: 'side', label: '사이드', color: '#111' },
};
const PIZZA = {
  menuCode: 'P-OR-001-L',
  menuName: '시험 피자',
  category: '피자/오리지널',
  size: 'L',
  price: 20000,
};
const SIDE = { menuCode: 'S-001', menuName: '시험 사이드', category: '사이드', price: 5000 };
const ingredients = [
  { id: 1, productCode: 'CHZ', ingredientName: '치즈', baseQuantity: 1000, baseUnitType: 'g' },
  { id: 2, productCode: 'NEW', ingredientName: '새 재료', baseQuantity: 100, baseUnitType: 'g' },
  {
    id: 3,
    productCode: 'BOX',
    ingredientName: '상자',
    baseQuantity: 100,
    baseUnitType: '개',
    priceOverride: 12000,
  },
];
const detailMaps = {
  pizza: new Map([
    [
      PIZZA.menuCode,
      {
        ...PIZZA,
        components: [
          { productCode: 'CHZ', ingredientName: '치즈', quantity: 100, unit: 'g' },
          { productCode: 'BOX', ingredientName: '상자', quantity: 1, unit: '개' },
        ],
      },
    ],
  ]),
  side: new Map([
    [
      SIDE.menuCode,
      { ...SIDE, components: [{ productCode: 'NEW', ingredientName: '새 재료', quantity: 10 }] },
    ],
  ]),
};
// 최신순. 11/30은 최신과 단가가 같고, 11/20에 치즈가 달랐다. '새 재료'는 12/01에 처음 들어왔다.
// 상자는 세 파일 모두 12,000원(수동 단가와 같은 값) — 과거 원가에는 그날 제때 단가만 쓰므로
// 수동 단가만 있는 경우는 아래 따로 확인한다.
const priceFiles = [
  { id: 3, updateDate: '2026-12-01' },
  { id: 2, updateDate: '2026-11-30' },
  { id: 1, updateDate: '2026-11-20' },
];
const priceRows = [
  { fileId: 3, productCode: 'CHZ', priceWithTax: 20000 },
  { fileId: 3, productCode: 'NEW', priceWithTax: 1000 },
  { fileId: 2, productCode: 'CHZ', priceWithTax: 20000 },
  { fileId: 1, productCode: 'CHZ', priceWithTax: 12345 },
  { fileId: 3, productCode: 'BOX', priceWithTax: 12000 },
  { fileId: 2, productCode: 'BOX', priceWithTax: 12000 },
  { fileId: 1, productCode: 'BOX', priceWithTax: 12000 },
];
const NEW_BASE = {
  key: 'NEW',
  productCode: 'NEW',
  name: '새 재료',
  side: 'base',
  date: '2026-11-20',
  reason: 'file',
};

function setup(baseFileId) {
  const lookups = buildPriceLookupsByFile(priceRows);
  const ctx = {
    detailMaps,
    edges: [],
    recipeGroups: [],
    upm: buildUnitPriceMap(ingredients, lookups.get(3)),
  };
  const prices = [PIZZA, SIDE];
  const current = buildCostReportData(prices, ctx, CAT_KEYS, CAT_META);
  const change = buildCostChange({
    prices,
    ctx,
    ingredients,
    priceFiles,
    lookups,
    baseFileId,
    current,
    catKeys: CAT_KEYS,
    catMeta: CAT_META,
  });
  return { change, current, lookups };
}

describe('원가 변동 비교', () => {
  test('자동 기준은 단가가 달랐던 가장 최근 파일이다', () => {
    const { lookups } = setup();
    const { autoId, options } = listCostChangeBaselines(priceFiles, lookups);
    expect(autoId).toBe(1);
    expect(options.map(option => option.date)).toEqual(['2026-11-30', '2026-11-20']);
  });

  test('기준일 원가와 현재 원가의 차이를 낸다', () => {
    const { change, current } = setup();
    expect(change).toMatchObject({ baseDate: '2026-11-20', latestDate: '2026-12-01' });
    // 치즈 100g: 12.345원 → 20원(단가는 반올림하지 않는다), 상자 1개 120원(제때 단가 양쪽 같음)
    expect(change.menus).toHaveLength(1);
    expect(change.menus[0]).toMatchObject({
      catId: 'pizza',
      code: 'P-OR-001-L',
      beforeCost: 1355,
      afterCost: 2120,
      delta: 765,
    });
    expect(change.menus[0].afterCost).toBe(current.pizza.menus[0].cost);
    expect(change.menus[0].deltaPct).toBeCloseTo((765 / 1355) * 100, 5);
    expect(change.menus[0].beforeRate).toBeCloseTo(6.775, 5);
    expect(change.menus[0].afterRate).toBeCloseTo(10.6, 5);
  });

  test('기준일에 단가가 없던 식자재를 쓰는 메뉴는 다른 단가로 대신하지 않고 비교 불가로 낸다', () => {
    const { change } = setup();
    expect(change.missingIngredients).toEqual([NEW_BASE]);
    expect(change.menus.some(menu => menu.catId === 'side')).toBe(false);
    expect(change.notComparable).toEqual([
      expect.objectContaining({
        catId: 'side',
        code: 'S-001',
        afterCost: 100,
        missing: [NEW_BASE],
      }),
    ]);
    expect(change.unpriced).toBe(0);
  });

  test('단가가 새로 생긴 재료가 섞인 메뉴도 비교 불가다 — 나머지 재료 변동만 세지 않는다', () => {
    const components = detailMaps.pizza.get(PIZZA.menuCode).components;
    components.push({ productCode: 'NEW', ingredientName: '새 재료', quantity: 10 });
    try {
      const { change } = setup();
      expect(change.menus).toEqual([]);
      expect(change.notComparable.map(menu => [menu.code, menu.afterCost])).toEqual([
        ['P-OR-001-L', 2220],
        ['S-001', 100],
      ]);
    } finally {
      components.pop();
    }
  });

  test('단가가 달라진 식자재만 낸다', () => {
    expect(setup().change.ingredients).toEqual([
      expect.objectContaining({ name: '치즈', beforePrice: 12345, afterPrice: 20000, delta: 7655 }),
    ]);
  });

  test('그날 단가 파일에 없어 지금의 수동 단가만 있는 쪽은 단가 변동이 아니라 비교 불가다', () => {
    const items = [{ ...ingredients[0], priceOverride: 15000 }, ...ingredients.slice(1)];
    const lookups = buildPriceLookupsByFile(
      priceRows.filter(row => !(row.fileId === 1 && row.productCode === 'CHZ'))
    );
    const change = buildCostChange({
      prices: [PIZZA],
      ctx: {
        detailMaps,
        edges: [],
        recipeGroups: [],
        upm: buildUnitPriceMap(items, lookups.get(3)),
      },
      ingredients: items,
      priceFiles: [priceFiles[0], priceFiles[1], priceFiles[2]],
      lookups: new Map([...lookups, [1, new Map()]]),
      baseFileId: 1,
      catKeys: CAT_KEYS,
      catMeta: CAT_META,
    });
    expect(change.ingredients).toEqual([]);
    expect(change.menus).toEqual([]);
    // 이 경우 11/20 파일 행을 통째로 비웠으므로 상자도 그날 단가가 없다
    expect(change.notComparable.map(menu => menu.missing.map(item => item.name))).toEqual([
      ['치즈', '상자'],
    ]);
  });

  test('고정 단가 식자재는 날짜별 기록이 없어 그 메뉴는 변동이 아니라 비교 불가다', () => {
    const items = [{ ...ingredients[0], pinnedPrice: 18000 }, ...ingredients.slice(1)];
    const lookups = buildPriceLookupsByFile(priceRows);
    const ctx = {
      detailMaps,
      edges: [],
      recipeGroups: [],
      upm: buildUnitPriceMap(items, lookups.get(3)),
    };
    const change = buildCostChange({
      prices: [PIZZA],
      ctx,
      ingredients: items,
      priceFiles,
      lookups,
      baseFileId: 1,
      catKeys: CAT_KEYS,
      catMeta: CAT_META,
    });
    expect(change.menus).toEqual([]);
    expect(change.ingredients).toEqual([]);
    expect(change.notComparable.map(menu => [menu.code, menu.missing[0].reason])).toEqual([
      ['P-OR-001-L', 'pinned'],
    ]);
  });

  test('단가가 같은 날을 기준으로 고르면 변동이 없다', () => {
    const { change } = setup(2);
    expect(change.baseDate).toBe('2026-11-30');
    expect(change.menus).toEqual([]);
    expect(change.ingredients).toEqual([]);
  });

  test('이전 단가 파일이 없으면 비교하지 않는다', () => {
    const lookups = buildPriceLookupsByFile(priceRows);
    expect(
      buildCostChange({
        prices: [],
        ctx: { detailMaps, edges: [], recipeGroups: [], upm: new Map() },
        ingredients,
        priceFiles: priceFiles.slice(0, 1),
        lookups,
        current: {},
        catKeys: CAT_KEYS,
        catMeta: CAT_META,
      })
    ).toBeNull();
  });

  test('엑셀에 화면과 같은 값의 시트 두 장을 더한다', async () => {
    const { change, current } = setup();
    workbooks.length = 0;
    await exportCostXlsx('2026년 12월', [['pizza', current.pizza]], [], 40, change);
    await exportCostXlsx('2026년 12월', [['pizza', current.pizza]], [], 40);
    const [withChange, without] = workbooks;
    expect(without.SheetNames).toEqual(['카테고리 요약', '메뉴 상세', '레시피 출력']);
    expect(withChange.SheetNames.slice(3)).toEqual(['원가 변동', '단가 변동 식자재']);
    const rows = name => XLSX.utils.sheet_to_json(withChange.Sheets[name], { header: 1 });
    expect(rows('원가 변동')[0].slice(4, 6)).toEqual([
      `${PAST_COST_SIMULATION_LABEL}(원) 2026-11-20`,
      '원가(원) 2026-12-01',
    ]);
    expect(rows('원가 변동')[1].slice(0, 8)).toEqual([
      '피자',
      'P-OR-001-L',
      '시험 피자',
      'L',
      1355,
      2120,
      765,
      56.5,
    ]);
    expect(rows('원가 변동')[0][10]).toBe('비고');
    expect(rows('원가 변동')[2]).toEqual([
      '사이드',
      'S-001',
      '시험 사이드',
      '단일',
      '',
      100,
      '',
      '',
      '',
      '',
      '비교 불가 — 기준일 2026-11-20 단가 없음: 새 재료(NEW, 그날 단가 파일에 없음)',
    ]);
    expect(rows('원가 변동')[3][10]).toContain('실제 과거 원가가 아니라');
    expect(rows('단가 변동 식자재')[1].slice(0, 5)).toEqual(['치즈', 12345, 20000, 7655, 62]);
  });

  test('보고서의 별도 탭에 연결돼 있고, 겹치던 제품원가표 탭은 없다', () => {
    const read = path => readFileSync(resolve(path), 'utf8');
    const preview = read('components/report/cost/CostReportPreview.jsx');
    expect(preview).toContain("onViewTab('change')");
    expect(preview).toContain('<CostReportChangeSection');
    expect(preview).not.toContain("onViewTab('costTable')");
    expect(read('components/report/cost/report-view/CostReportChangeSection.jsx')).toContain(
      'aria-label="원가 변동 비교 기준일"'
    );
    expect(read('app/report/cost/page.jsx')).toContain('onCostChangeBase={setCostChangeBaseId}');
  });
});
