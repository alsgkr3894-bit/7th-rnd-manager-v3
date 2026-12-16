import { describe, expect, test } from '@jest/globals';
import fs from 'node:fs';
import { resolve } from 'node:path';
import {
  buildPizzaSheet,
  buildPizzaSliceSheet,
  buildSetHalfSheet,
} from '../../lib/nutrition/label/build.js';
import { pizzaEdgeMissingNotes } from '../../lib/nutrition/label/poster.js';
import { buildNutritionLabelWorkbook } from '../../lib/nutrition/label/export.js';
import { buildNutritionLabelPrintHtml } from '../../lib/nutrition/label/print.js';
import {
  resolveSetHalfInputs,
  setHalfPizzaMenus,
} from '../../lib/nutrition/label/set-half-candidates.js';
import { calcHalfMinMax, calcSetMinMax } from '../../lib/nutrition/values/set-calc.js';
import { combineBaseWithEdgeUnrounded, calcAllResults } from '../../lib/nutrition/values/calc.js';
import { describeShipmentMonthCoverage } from '../../lib/shipment/target-match.js';

const src = file => fs.readFileSync(resolve(file), 'utf8');

const zeroEdges = {
  치즈크러스트L: { weight: 1, kcal: 0 },
  치즈크러스트R: { weight: 1, kcal: 0 },
  골드스윗L: { weight: 1, kcal: 0 },
  골드스윗R: { weight: 1, kcal: 0 },
};

function missingRows() {
  return buildSetHalfSheet({
    menus: [
      { menuCode: 'P-A', menuName: '가 피자', category: '피자' },
      { menuCode: 'P-B', menuName: '나 피자', category: '피자' },
    ],
    rawMap: {
      'P-A__석쇠L': { weight: 100, kcal: 100 },
      'P-A__석쇠R': { weight: 100, kcal: 90 },
      'P-A__씬바사삭L': { weight: 100, kcal: 80 },
      'P-B__석쇠L': { weight: 100, kcal: 200 },
      'P-B__씬바사삭L': { weight: 100, kcal: 160 },
    },
    edgeMap: zeroEdges,
    masterByCode: {},
    menuAllergenMap: new Map(),
    setComps: [],
  });
}

describe('고객용 포스터에는 계산 불가 누락 안내가 없다', () => {
  test('포스터 인쇄는 셀이 "—"뿐이고, 엑셀·화면 표는 누락 목록을 유지한다', () => {
    const rows = missingRows();
    const html = buildNutritionLabelPrintHtml({ setHalfSheet: rows });
    expect(html).not.toMatch(/누락|계산 불가|poster-missing-note/);
    expect(html).toContain('—');
    const cells = buildNutritionLabelWorkbook({ setHalfSheet: rows }).rows.flat().map(String);
    expect(cells.some(c => c.includes('누락: 나 피자'))).toBe(true);
    expect(src('app/nutrition/export/_posterTables.jsx')).not.toContain('setHalfMissingNotes');
    expect(src('app/nutrition/export/label-tables/SetHalfNutritionTable.jsx')).toContain(
      'setHalfMissingNotes'
    );
  });
});

describe('세트 계산 화면과 라벨의 하프앤하프 후보', () => {
  const masters = [
    { menuCode: 'P-A-L', menuName: '가 피자', category: '피자', status: 'active' },
    { menuCode: 'P-B-L', menuName: '나 피자', category: '피자', status: 'discontinued' },
    { menuCode: 'P-C-L', menuName: '다 피자', category: '피자', status: 'active' },
  ];
  const menus = [
    { menuCode: 'P-A', menuName: '가 피자', category: '피자' },
    { menuCode: 'P-B', menuName: '나 피자', category: '피자' },
    { menuCode: 'P-C', menuName: '다 피자', category: '피자' },
  ];
  const rawMap = {};
  const full = (code, kcal) => {
    ['석쇠L', '석쇠R', '씬바사삭L'].forEach(c => {
      rawMap[`${code}__${c}`] = { weight: 100, kcal };
    });
  };
  full('P-A', 100);
  full('P-B', 900);
  full('P-C', 300);

  test('단종 피자를 뺀 같은 후보로 라벨과 화면이 같은 범위를 낸다', () => {
    const masterByCode = Object.fromEntries(masters.map(m => [m.menuCode, m]));
    const screen = resolveSetHalfInputs({ menus, rawMap, masters });
    expect(screen.menus.map(m => m.menuCode)).toEqual(['P-A', 'P-C']);
    const screenPizzas = setHalfPizzaMenus(screen.menus, masterByCode);
    const screenHalf = calcHalfMinMax(screenPizzas, screen.rawMap, zeroEdges, masterByCode);

    const label = buildSetHalfSheet({
      menus: screen.menus,
      rawMap: screen.rawMap,
      edgeMap: zeroEdges,
      masterByCode,
      menuAllergenMap: new Map(),
      setComps: [],
    });
    const labelL = label.find(r => r.menuName === '하프앤하프 L');
    expect(labelL.minKcal).toBe(screenHalf.bySide.L.minKcal);
    expect(labelL.maxKcal).toBe(screenHalf.bySide.L.maxKcal);
    expect(labelL.maxKcal).toBeLessThan(900);
  });

  test('화면 컴포넌트는 공용 함수를 쓴다', () => {
    const tab = src('components/nutrition/menu/TabSetCalc.jsx');
    expect(tab).toContain('resolveSetHalfInputs');
    expect(tab).toContain('setHalfPizzaMenus');
  });
});

describe('엣지 중량 미입력', () => {
  const base = { weight: 300, kcal: 200 };
  const edgeNoWeight = { kcal: 50 };

  test('베이스 중량이 없으면 석쇠 값을 돌려주지 않고 빈 결과다', () => {
    expect(combineBaseWithEdgeUnrounded({ kcal: 200 }, { weight: 10, kcal: 5 })).toEqual({});
  });

  test('세트 계산과 하프앤하프가 중량 없는 엣지를 똑같이 누락으로 본다', () => {
    const menus = [{ menuCode: 'P-A', menuName: '가 피자', category: '피자' }];
    const rawMap = {
      'P-A__석쇠L': base,
      'P-A__석쇠R': base,
      'P-A__씬바사삭L': base,
    };
    const edgeMap = { ...zeroEdges, 치즈크러스트L: edgeNoWeight };
    const half = calcHalfMinMax(menus, rawMap, edgeMap, {});
    const set = calcSetMinMax([], menus, rawMap, {}, menus, edgeMap);
    expect(half.bySide.L.missing.map(m => m.item)).toEqual(['치즈크러스트L']);
    expect(set.bySize.L.missing.map(m => m.item)).toEqual(['치즈크러스트L']);
  });

  test('피자 라벨·계산 결과·엑셀에 "엣지 중량 미입력"이 보이고 포스터는 "—"이다', () => {
    const menus = [{ menuCode: 'P-A', menuName: '가 피자', category: '피자' }];
    const rawMap = { 'P-A__석쇠L': base, 'P-A__석쇠R': base, 'P-A__씬바사삭L': base };
    const edgeMap = { ...zeroEdges, 치즈크러스트L: edgeNoWeight };
    const args = {
      menus,
      rawMap,
      edgeMap,
      masterByCode: {},
      menuAllergenMap: new Map(),
      edgeAllergenMap: new Map(),
      sliceCounts: {},
    };
    const pizzaSheet = buildPizzaSheet(args);
    const sliceSheet = buildPizzaSliceSheet(args);
    const edgeRow = pizzaSheet[0].rows.find(r => r.crustLabel === '치즈크러스트' && r.side === 'L');
    expect(edgeRow).toMatchObject({ kcal: '계산 불가', missingNote: '엣지 중량 미입력' });
    const sliceRow = sliceSheet[0].rows.find(
      r => r.crustLabel === '치즈크러스트' && r.side === 'L'
    );
    expect(sliceRow).toMatchObject({ kcal: '계산 불가', missingNote: '엣지 중량 미입력' });
    const trulyEmptyRow = pizzaSheet[0].rows.find(
      r => r.crustLabel === '골드스윗' && r.side === 'L'
    );
    expect(trulyEmptyRow.missingNote).toBeUndefined();
    expect(pizzaEdgeMissingNotes(pizzaSheet)).toEqual([
      '※ 가 피자 치즈크러스트L 계산 불가 — 엣지 중량 미입력',
    ]);

    const cells = buildNutritionLabelWorkbook({ pizzaSheet, pizzaSliceSheet: sliceSheet })
      .rows.flat()
      .map(String);
    expect(cells).toContain('계산 불가');
    expect(cells.some(c => c.includes('엣지 중량 미입력'))).toBe(true);

    const html = buildNutritionLabelPrintHtml({ pizzaSheet, pizzaSliceSheet: sliceSheet });
    expect(html).not.toMatch(/계산 불가|엣지 중량 미입력/);

    const results = calcAllResults({ menus, rawMap, edgeMap, compositions: [], masterByCode: {} });
    expect(results.find(r => r.crustType === '치즈크러스트L').edgeWeightMissing).toBe(true);
    expect(results.find(r => r.crustType === '골드스윗L').edgeWeightMissing).toBeUndefined();
  });
});

describe('출고 보고서 화면의 미반영 안내', () => {
  test('원본 전체 보관이 아닌 달은 안내 대상이 되고 이후 추가 제품 수를 센다', () => {
    const files = [{ rawComplete: false, uploadedAt: '2026-01-10T00:00:00Z' }];
    const products = [{ createdAt: '2026-02-01T00:00:00Z' }, { createdAt: '2025-12-01T00:00:00Z' }];
    expect(describeShipmentMonthCoverage(files, products)).toEqual({
      legacyFileCount: 1,
      missedProductCount: 1,
    });
    expect(describeShipmentMonthCoverage([{ rawComplete: true }], products)).toEqual({
      legacyFileCount: 0,
      missedProductCount: 0,
    });
  });

  test('보고서 화면은 공용 칩을 옵션 패널에 쓰고 출력물에는 넣지 않는다', () => {
    expect(src('components/report/shipment/ShipmentReportOptions.jsx')).toContain(
      'ShipmentCoverageChips'
    );
    expect(src('app/jette/shipment/page.jsx')).toContain('ShipmentCoverageChips');
    expect(src('components/report/shipment/ShipmentReportPreview.jsx')).not.toContain('Coverage');
    expect(src('lib/report/shipment-export.js') || '').not.toContain('Coverage');
  });
});
