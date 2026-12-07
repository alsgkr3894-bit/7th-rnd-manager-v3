import { readFileSync } from 'fs';
import { resolve } from 'path';

const resultSource = readFileSync(resolve('app/nutrition/export/NutritionLabelResult.jsx'), 'utf8');
const controlsSource = readFileSync(
  resolve('app/nutrition/export/NutritionLabelControls.jsx'),
  'utf8'
);
const commonControlsSource = readFileSync(
  resolve('app/nutrition/export/ExportResultControls.jsx'),
  'utf8'
);
const tablesSource = readFileSync(resolve('app/nutrition/export/NutritionLabelTables.jsx'), 'utf8');
const pizzaTableSource = readFileSync(
  resolve('app/nutrition/export/label-tables/PizzaNutritionTable.jsx'),
  'utf8'
);
const pizzaSliceTableSource = readFileSync(
  resolve('app/nutrition/export/label-tables/PizzaSliceNutritionTable.jsx'),
  'utf8'
);
const simpleTableSource = readFileSync(
  resolve('app/nutrition/export/label-tables/SimpleNutritionTable.jsx'),
  'utf8'
);
const setHalfTableSource = readFileSync(
  resolve('app/nutrition/export/label-tables/SetHalfNutritionTable.jsx'),
  'utf8'
);
const tablePrimitivesSource = readFileSync(
  resolve('app/nutrition/export/label-tables/NutritionLabelTablePrimitives.jsx'),
  'utf8'
);
const labelContextSource = readFileSync(resolve('lib/nutrition/label/context.js'), 'utf8');
const resultDataSource = readFileSync(resolve('lib/nutrition/label/result-data.js'), 'utf8');

describe('nutrition label result structure', () => {
  test('NutritionLabelResult keeps data loading and delegates controls and table rendering', () => {
    expect(resultSource).toContain('<NutritionLabelTabs');
    expect(resultSource).toContain('<NutritionLabelActions');
    expect(resultSource).toContain('<PizzaViewControls');
    expect(resultSource).toContain('<NutritionLabelTabContent');
    expect(resultSource).toContain('buildNutritionLabelResultData({');
    expect(resultDataSource).toContain('buildPizzaSheet(ctx)');
    expect(resultSource).toContain('exportNutritionLabelToExcel');
    // 2026-09-22: 기본은 조각 기준, 엑셀은 화면의 기준 선택(basis)과 원산지 표기문까지 함께 받는다
    expect(resultSource).toContain("useState('slice'); // '150g' | 'slice'");
    expect(resultSource).toContain('basis: pizzaView,');
    // 음료는 고정표(fixed-beverages.js) — 입력값 기반 buildBeverageSheet를 쓰지 않는다
    expect(resultDataSource).toContain('beverageSheet: FIXED_BEVERAGE_SHEET');
    expect(resultSource).toContain('setBeverageSheet(result.sheets.beverageSheet)');
    expect(resultDataSource).not.toContain('buildBeverageSheet(ctx)');
    expect(resultSource).not.toContain('buildBeverageSheet(ctx)');
    expect(resultSource).toMatch(
      /exportNutritionLabelToExcel\(\{[\s\S]*?originStatementSheet,[\s\S]*?\}\)/
    );
    expect(resultSource).toContain('printNutritionLabelAll');
    expect(resultSource).toContain('saveLabelMenuNames(next)');
    expect(resultSource).toContain('LABEL_MENU_ORDER_KEY');
    expect(resultSource).toContain('LABEL_SIDE_ORDER_KEY');
    expect(resultSource).toContain('LABEL_TOPPING_ORDER_KEY');
    expect(resultSource).toContain('LABEL_SET_ORDER_KEY');
    expect(resultSource).toContain('LABEL_BEVERAGE_ORDER_KEY');
    expect(resultSource).toContain('saveOrder(entry.key, next)');
    expect(resultSource).toContain('function applyCategoryOrder(category, next)');
    expect(resultSource).toContain('<MenuNameEditModal');
    expect(resultSource).toContain('원산지 출력명 가져오기');
    expect(resultSource).toContain('setCategoryEditMenus');
    for (const source of [resultSource, resultDataSource]) {
      expect(source).not.toContain('augmentWithDerived');
      expect(source).not.toContain('getAllCompositions');
      expect(source).not.toContain('!excludedMenuCodes.has(m.menuCode)');
    }
    expect(resultDataSource).toContain(
      'buildOriginStatementSheet(origins, ingredientNameOverrides)'
    );
    expect(resultSource).not.toContain('const SUB_TABS');
    expect(resultSource).not.toContain('function PizzaTable');
    expect(resultSource).not.toContain('function PizzaSliceTable');
    expect(resultSource).not.toContain('function SimpleTable');
    expect(resultSource).not.toContain('function SetHalfTable');
    expect(resultSource).not.toContain('const BEVERAGE_COLS');
  });

  test('nutrition label allergen and origin mapping excludes legacy derived menu compositions', () => {
    // 알레르기 집계용 buildIngredientMenuMap 호출은 공용 컨텍스트(lib/nutrition/label/context.js)로
    // 옮겨져 전체 출력 페이지와 메뉴마스터의 단일 메뉴 미리보기가 같은 값을 쓴다 — 그쪽에서 확인한다.
    const allergenMapCalls = [
      ...labelContextSource.matchAll(/buildIngredientMenuMap\(\{[\s\S]*?\}\)/g),
    ].map(match => match[0]);
    expect(allergenMapCalls.length).toBeGreaterThanOrEqual(1);
    expect(allergenMapCalls[0]).toContain('edges: []');
    expect(allergenMapCalls[0]).toContain('compositions: []');

    // 원산지 집계용 호출은 전체 출력 페이지 전용 로직이라 화면의 데이터 만들기(result-data.js)에 있다.
    const originMapCalls = [
      ...resultDataSource.matchAll(/buildIngredientMenuMap\(\{[\s\S]*?\}\)/g),
    ].map(match => match[0]);
    expect(originMapCalls.length).toBeGreaterThanOrEqual(1);
    expect(originMapCalls[0]).toContain('edges: costEdges');
    expect(originMapCalls[0]).toContain('compositions: []');
  });

  test('nutrition label controls and tables own presentation details', () => {
    expect(controlsSource).toContain('export const NUTRITION_LABEL_TABS');
    expect(controlsSource).toContain('export function NutritionLabelTabs');
    expect(controlsSource).toContain('export function NutritionLabelActions');
    expect(controlsSource).toContain('extraActions');
    expect(controlsSource).toContain('출력명·순서');
    expect(controlsSource).toContain('export function PizzaViewControls');
    expect(controlsSource).toContain('<ExportResultLoading');
    expect(controlsSource).toContain('<ExportResultTabs');
    expect(controlsSource).toContain('<ExportResultActions');
    expect(commonControlsSource).toContain('export function ExportResultLoading');
    expect(commonControlsSource).toContain('export function ExportResultTabs');
    expect(commonControlsSource).toContain('export function ExportResultActions');
    expect(commonControlsSource).toContain('PDF 통합 출력');
    expect(commonControlsSource).toContain('엑셀 통합 다운로드');
    expect(tablesSource).toContain('export function NutritionLabelTabContent');
    expect(tablesSource).toContain('<PizzaNutritionTable');
    expect(tablesSource).toContain('<PizzaSliceNutritionTable');
    expect(tablesSource).toContain('<SimpleNutritionTable');
    expect(tablesSource).toContain('<SetHalfNutritionTable');
    expect(tablesSource).toContain('const BEVERAGE_COLS');
    expect(tablesSource).not.toContain('function PizzaTable');
    expect(tablesSource).not.toContain('function PizzaSliceTable');
    expect(tablesSource).not.toContain('function SimpleTable');
    expect(tablesSource).not.toContain('function SetHalfTable');

    expect(pizzaTableSource).toContain('export function PizzaNutritionTable');
    expect(pizzaTableSource).toContain('영양성분표 (피자) — 150g 기준');
    expect(pizzaTableSource).toContain('PIZZA_150_COLS');
    // 150g 표의 weight 열은 환산 기준량(150)이라 "총중량"이 아닌 "기준중량"으로 표기한다.
    expect(pizzaTableSource).toContain("label: '기준중량'");
    expect(pizzaTableSource).not.toContain("label: '총중량'");
    expect(pizzaTableSource).not.toContain('중량단위');
    expect(pizzaTableSource).toContain('GroupedMenuNameCell');
    expect(pizzaSliceTableSource).toContain('export function PizzaSliceNutritionTable');
    expect(pizzaSliceTableSource).toContain('PIZZA_SLICE_COLS');
    expect(pizzaSliceTableSource).toContain('1회 조각수');
    expect(pizzaSliceTableSource).toContain('총 조각중량');
    expect(simpleTableSource).toContain('export function SimpleNutritionTable');
    expect(simpleTableSource).toContain('NutritionLabelColumnHeader');
    expect(setHalfTableSource).toContain('export function SetHalfNutritionTable');
    expect(setHalfTableSource).toContain('영양성분표 (세트박스·하프앤하프)');
    expect(setHalfTableSource).toContain('1회 중량 299g 표기');
    expect(setHalfTableSource).not.toContain('150g 기준');
    expect(tablePrimitivesSource).toContain('export function NutritionValueText');
    expect(tablePrimitivesSource).toContain('export function NutritionLabelEmpty');
    expect(tablePrimitivesSource).toContain('export function GroupedMenuNameCell');
  });
});
