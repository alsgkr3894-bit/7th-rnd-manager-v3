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
];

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
    // 치즈 100g: 12.345원 → 20원(단가는 반올림하지 않는다), 상자 1개 120원(수동 단가는 양쪽 같음)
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

  test('기준일에 단가가 없던 식자재는 변동이 없는 것으로 맞춘다', () => {
    const { change } = setup();
    expect(change.alignedIngredients).toEqual(['새 재료']);
    // 새 재료만 쓰는 사이드는 오르지도 내리지도 않은 것으로 본다
    expect(change.menus.some(menu => menu.catId === 'side')).toBe(false);
    expect(change.unpriced).toBe(0);
  });

  test('단가가 새로 생긴 재료가 섞인 메뉴는 나머지 재료의 변동만 센다', () => {
    const components = detailMaps.pizza.get(PIZZA.menuCode).components;
    components.push({ productCode: 'NEW', ingredientName: '새 재료', quantity: 10 });
    try {
      // 새 재료 10g×10원 = 100원이 양쪽에 똑같이 들어간다
      expect(setup().change.menus[0]).toMatchObject({
        beforeCost: 1455,
        afterCost: 2220,
        delta: 765,
      });
    } finally {
      components.pop();
    }
  });

  test('단가가 달라진 식자재만 낸다', () => {
    expect(setup().change.ingredients).toEqual([
      expect.objectContaining({ name: '치즈', beforePrice: 12345, afterPrice: 20000, delta: 7655 }),
    ]);
  });

  test('그날 단가 파일에 없어 수동 단가를 쓴 쪽을 표시한다', () => {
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
      current: {},
      catKeys: CAT_KEYS,
      catMeta: CAT_META,
    });
    expect(change.ingredients[0]).toMatchObject({
      beforePrice: 15000,
      afterPrice: 20000,
      beforeManual: true,
      afterManual: false,
    });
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
      '원가(원) 2026-11-20',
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
