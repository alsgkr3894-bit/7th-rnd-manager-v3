/**
 * 2026-12-17 업무 결정 회귀 테스트. 기대값은 손으로 계산한 숫자다.
 *  1. "수동 단가(이력 없음) — 두 시점 동일 가정" 표시는 화면에만 — 엑셀·PDF(인쇄)에는 나오지 않는다.
 *  2. 그날 단가가 없는 식자재가 대체 연결된 식자재면 대체 전 식자재의 그날 단가로 원가를 계산한다.
 *
 * 재료(대체 연결: 구치즈2 → 구치즈1 → 새치즈, 대체할 때 위쪽 연결도 새치즈로 바뀐다)
 *  구치즈2 OLD2 1000g: 2025-03-25 9,000원 (g당 9원), 2026-11-01 새치즈로 대체
 *  구치즈1 OLD1  500g: 2026-11-23 6,000원 (g당 12원), 2026-12-05 새치즈로 대체
 *  새치즈  NEW  1000g: 최신 13,000원 (g당 13원) — 2026-11-23·2025-03-25 파일에는 없다
 *  양파(코드 없음) 수동 3,000원/1000g = g당 3원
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

const {
  buildCostComparisonPrices,
  compareCostRows,
  describeReplacedPrices,
  MANUAL_SAME_LABEL,
  PAST_COST_SIMULATION_PRINT_NOTE,
} = await import('@/lib/report/cost-comparison');
const { buildMarginPastRows } = await import('@/lib/cost/margin/past-cost-rows');
const { componentsCostResult } = await import('@/lib/cost/shared/effective-cost');
const { exportCostXlsx } = await import('@/lib/report/export-cost-xlsx');
const { buildPriceReportWorkbookSheets } = await import('@/lib/report/price-export');

const line = (productCode, ingredientName, quantity) => ({ productCode, ingredientName, quantity });
const ONION = { key: '7', productCode: '', name: '양파' };

const ingredients = [
  {
    id: 1,
    productCode: 'OLD2',
    ingredientName: '구치즈2',
    baseQuantity: 1000,
    baseUnitType: 'g',
    discontinued: true,
    replacedByProductCode: 'NEW',
    replacementAppliedAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 2,
    productCode: 'OLD1',
    ingredientName: '구치즈1',
    baseQuantity: 500,
    baseUnitType: 'g',
    discontinued: true,
    replacedByProductCode: 'NEW',
    replacedFromProductCode: 'OLD2',
    replacementAppliedAt: '2026-12-05T00:00:00.000Z',
  },
  {
    id: 3,
    productCode: 'NEW',
    ingredientName: '새치즈',
    baseQuantity: 1000,
    baseUnitType: 'g',
    replacedFromProductCode: 'OLD1',
  },
  { id: 7, productCode: '', ingredientName: '양파', baseQuantity: 1000, priceOverride: 3000 },
];
const latestRowMap = new Map([['NEW', { priceWithTax: 13000 }]]);
const rows1123 = new Map([['OLD1', { priceWithTax: 6000 }]]);
const rows0325 = new Map([['OLD2', { priceWithTax: 9000 }]]);
const recipes = { R1: [line('NEW', '새치즈', 100)], R2: [line('', '양파', 10)] };
const rowsOf = upm =>
  new Map(
    Object.entries(recipes).map(([key, components]) => [
      key,
      { cost: componentsCostResult(components, upm).cost },
    ])
  );
const compare = (baseRowMap, base) =>
  buildCostComparisonPrices({
    ingredients,
    baseRowMap,
    latestRowMap,
    latestIsCurrent: true,
    dates: { base, latest: '2026-12-16' },
  });

describe('2. 대체 연결된 식자재 — 대체 전 식자재의 그날 단가', () => {
  test('기준일 2026-11-23: 가장 가까운 대체 전 식자재(구치즈1)의 단가로 계산한다', () => {
    const prices = compare(rows1123, '2026-11-23');
    // 구치즈1 6,000원 ÷ 500g = g당 12원 (새치즈 기준수량 1000g으로 나누지 않는다)
    expect(prices.before.get('NEW').unitPrice).toBe(12);
    expect(prices.before.get('NEW').replacedFrom).toEqual({ productCode: 'OLD1', name: '구치즈1' });
    // 레시피에 안 쓰는 구치즈1·2 자체의 빈 단가는 목록에 남지만 새치즈는 없다
    expect(prices.missing.filter(item => item.key === 'NEW')).toEqual([]);
    expect(prices.replaced).toEqual([
      {
        key: 'NEW',
        productCode: 'NEW',
        name: '새치즈',
        side: 'base',
        date: '2026-11-23',
        fromProductCode: 'OLD1',
        fromName: '구치즈1',
        fromPrice: 6000,
      },
    ]);

    const result = compareCostRows(prices, rowsOf);
    // R1: 100g × 12원 = 1,200 → 100g × 13원 = 1,300
    expect([result.beforeRows.get('R1').cost, result.afterRows.get('R1').cost]).toEqual([
      1200, 1300,
    ]);
    expect(result.missingByRow.size).toBe(0);
    expect([...result.replacedByRow.keys()]).toEqual(['R1']);
    expect(describeReplacedPrices(result.replaced)).toBe(
      '대체 전 식자재 단가 사용: 기준일 2026-11-23 구치즈1(OLD1) 6,000원 → 새치즈(NEW)'
    );
    expect(describeReplacedPrices([])).toBe('');
  });

  test('기준일 2025-03-25: 구치즈1도 단가가 없으면 그 전 식자재(구치즈2)까지 따라간다', () => {
    const prices = compare(rows0325, '2025-03-25');
    // 구치즈2 9,000원 ÷ 1000g = g당 9원 → R1 900원
    expect(prices.before.get('NEW').unitPrice).toBe(9);
    expect(prices.replaced.map(item => item.fromProductCode)).toEqual(['OLD2']);
    expect(compareCostRows(prices, rowsOf).beforeRows.get('R1').cost).toBe(900);
  });

  test('대체 전 식자재에도 그날 단가가 없으면 지금처럼 비교 불가', () => {
    const prices = compare(new Map(), '2026-11-23');
    expect(prices.replaced).toEqual([]);
    expect(
      prices.missing.filter(item => item.key === 'NEW').map(item => [item.side, item.reason])
    ).toEqual([['base', 'file']]);
    expect([...compareCostRows(prices, rowsOf).missingByRow.keys()]).toEqual(['R1']);
  });

  test('대체 연결이 서로를 가리켜도(데이터 오류) 멈추지 않고 한 번씩만 살핀다', () => {
    const loop = [
      { productCode: 'A', ingredientName: '가', baseQuantity: 10, replacedByProductCode: 'B' },
      { productCode: 'B', ingredientName: '나', baseQuantity: 10, replacedByProductCode: 'A' },
    ];
    const prices = buildCostComparisonPrices({
      ingredients: loop,
      baseRowMap: new Map([['A', { priceWithTax: 100 }]]),
      latestRowMap: new Map([['B', { priceWithTax: 200 }]]),
      latestIsCurrent: true,
      dates: { base: '2026-11-23', latest: '2026-12-16' },
    });
    // B 기준일 단가 없음 → A 100원 ÷ 10 = 10원
    expect(prices.before.get('B').unitPrice).toBe(10);
    expect(prices.replaced.map(item => item.fromProductCode)).toEqual(['A']);
  });

  test('원가마진표 과거 단가 보기도 같은 규칙 — 행에 대체 전 식자재 표시', () => {
    const past = buildMarginPastRows({
      ingredients,
      rowMap: rows1123,
      latestRowMap,
      date: '2026-11-23',
      buildRows: upm => [
        {
          menuName: '치즈 피자',
          sizes: [{ label: 'L' }],
          costMap: { L: componentsCostResult(recipes.R1, upm).cost },
        },
      ],
    });
    expect(past.rows[0].costMap).toEqual({ L: 1200 });
    expect(past.pastIncomplete).toEqual([]);
    expect(past.rows[0].replacedPrice.map(item => item.fromProductCode)).toEqual(['OLD1']);
    expect(past.pastReplaced.map(item => item.fromProductCode)).toEqual(['OLD1']);
  });
});

const cellsOf = sheet => XLSX.utils.sheet_to_json(sheet, { header: 1 }).flat().map(String);

describe('1. 수동 단가 두 시점 동일 가정 표시는 출력물에 없다', () => {
  const replacedItem = compare(rows1123, '2026-11-23').replaced[0];

  test('출력용 안내 문구에는 두 시점 동일 가정 문구가 없다', () => {
    expect(PAST_COST_SIMULATION_PRINT_NOTE).not.toContain('두 시점 동일 가정');
    expect(PAST_COST_SIMULATION_PRINT_NOTE).toContain('대체 전 식자재');
  });

  test('원가 보고서 엑셀(원가 변동 시트) — 수동 가정 표시는 빠지고 대체 전 단가 표시는 남는다', async () => {
    workbooks.length = 0;
    const menu = (code, extra) => ({
      catId: 'pizza',
      catLabel: '피자',
      code,
      name: code,
      size: 'L',
      beforeCost: 1000,
      afterCost: 1100,
      delta: 100,
      deltaPct: 10,
      beforeRate: 10,
      afterRate: 11,
      ...extra,
    });
    await exportCostXlsx(
      '2026년 12월',
      [['pizza', { label: '피자', color: '#000', menus: [] }]],
      [],
      40,
      {
        baseDate: '2026-11-23',
        latestDate: '2026-12-16',
        menus: [
          menu('M-ONION', { manualAssumed: [ONION] }),
          menu('M-NEW', { replacedPrice: [replacedItem] }),
        ],
        notComparable: [],
        ingredients: [
          {
            key: 'NEW',
            name: '새치즈',
            beforePrice: 6000,
            afterPrice: 13000,
            delta: 7000,
            deltaPct: 116.7,
            beforeManual: false,
            afterManual: false,
            beforeReplacedFrom: { productCode: 'OLD1', name: '구치즈1' },
          },
        ],
        missingIngredients: [],
        manualAssumedIngredients: [ONION],
        replacedPriceIngredients: [replacedItem],
      }
    );
    const book = workbooks[0];
    const all = book.SheetNames.flatMap(name => cellsOf(book.Sheets[name]));
    expect(all.some(cell => cell.includes(MANUAL_SAME_LABEL))).toBe(false);
    expect(all.some(cell => cell.includes('두 시점 동일 가정'))).toBe(false);
    const change = XLSX.utils.sheet_to_json(book.Sheets['원가 변동'], { header: 1 });
    expect(change.find(row => row[1] === 'M-ONION')[10]).toBe('');
    expect(change.find(row => row[1] === 'M-NEW')[10]).toBe(
      '대체 전 식자재 단가 사용: 기준일 2026-11-23 구치즈1(OLD1) 6,000원 → 새치즈(NEW)'
    );
    const ingredientRows = XLSX.utils.sheet_to_json(book.Sheets['단가 변동 식자재'], { header: 1 });
    expect(ingredientRows[1][5]).toBe('기준일 대체 전 식자재 단가: 구치즈1(OLD1)');
  });

  test('가격 보고서 엑셀(원가 영향 시트)에도 수동 가정 표시가 없다', () => {
    const sheet = buildPriceReportWorkbookSheets({
      dateRange: '2026-11-23 ~ 2026-12-16',
      changes: [],
      catSummary: [],
      costImpact: {
        menus: [
          {
            category: '피자',
            code: 'M-ONION',
            name: '양파 피자',
            size: 'L',
            before: 1000,
            after: 1100,
            diff: 100,
            rate: 10,
            causes: ['치즈'],
            manualAssumed: [ONION],
          },
        ],
        notComparable: [],
        manualAssumedIngredients: [ONION],
        replacedPriceIngredients: [],
      },
      opts: { costImpact: true },
    }).find(s => s.name === '원가 영향 메뉴');
    const cells = sheet.rows.flat().map(String);
    expect(cells.some(cell => cell.includes('두 시점 동일 가정'))).toBe(false);
    expect(sheet.rows.find(row => row[1] === 'M-ONION')[9]).toBe('');
  });

  test('인쇄·PDF 미리보기는 수동 가정 표시를 no-print로 감싼다', () => {
    for (const file of [
      'components/report/cost/report-view/CostReportChangeSection.jsx',
      'components/report/price/PriceReportPreview.jsx',
    ]) {
      const lines = readFileSync(resolve(file), 'utf8').split('\n');
      expect(lines.join('\n')).not.toContain('PAST_COST_SIMULATION_NOTE');
      lines.forEach((text, index) => {
        if (!text.includes('describeManualAssumed(')) return;
        expect(lines.slice(Math.max(0, index - 4), index).join('\n')).toContain('no-print');
      });
    }
  });
});
