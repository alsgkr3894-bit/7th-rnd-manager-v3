import { describe, expect, test } from '@jest/globals';
import {
  calcHalfMinMax,
  calcSetMinMax,
  getPizzaCalorieVariants,
} from '../../lib/nutrition/values/set-calc.js';
import { addNutrition } from '../../lib/nutrition/values/calc.js';
import { buildPizzaSliceSheet } from '../../lib/nutrition/label/sheets/pizza.js';

describe('영양 내부 계산은 소수 정밀도를 유지하고 마지막에만 반올림한다', () => {
  // 손계산: A 100.06kcal/100g × 1000g = 1000.6, B 100.16 × 1000 = 1001.6
  const pizzas = [
    { menuCode: 'PA', menuName: 'A' },
    { menuCode: 'PB', menuName: 'B' },
  ];
  const rawMap = {
    PA__석쇠L: { weight: 1000, kcal: 100.06 },
    PB__석쇠L: { weight: 1000, kcal: 100.16 },
    PA__씬바사삭L: { weight: 1000, kcal: 100.06 },
    PB__씬바사삭L: { weight: 1000, kcal: 100.16 },
  };
  // 누락 없는 L 전용 후보: 씬은 석쇠와 같은 값, 엣지는 열량 0이라 모든 크러스트 총열량이 같다
  const lOnlyMaster = { 'PA-L': {}, 'PB-L': {}, 'PC-L': {} };
  const zeroEdges = {
    치즈크러스트L: { weight: 1, kcal: 0 },
    골드스윗L: { weight: 1, kcal: 0 },
  };

  test('피자 후보 한판 열량은 반올림 전 값', () => {
    const [variant] = getPizzaCalorieVariants(pizzas[0], rawMap, {});
    expect(variant.kcal).toBeCloseTo(1000.6, 9);
  });

  test('하프앤하프 L: (1000.6 + 1001.6) / 2 = 1001.1 → 1001 (중간 반올림하면 (1001+1002)/2 → 1002)', () => {
    const result = calcHalfMinMax(pizzas, rawMap, zeroEdges, lOnlyMaster);
    expect(result.bySide.L.minKcal).toBe(1001);
    expect(result.bySide.L.maxKcal).toBe(1001);
  });

  test('세트박스: 피자 1000.4 + 사이드(1회분) 50.4 = 1050.8 → 1051 (중간 반올림하면 1000 + 50 = 1050)', () => {
    const pizza = { menuCode: 'PC', menuName: 'C' };
    const side = { menuCode: 'S-1', menuName: '사이드', category: '사이드' };
    const result = calcSetMinMax(
      [{ label: '사이드', menuCodes: ['S-1'] }],
      [pizza, side],
      {
        PC__석쇠L: { weight: 1000, kcal: 100.04 },
        PC__씬바사삭L: { weight: 1000, kcal: 100.04 },
        'S-1__단품': { weight: 200, kcal: 50.4, basis: 'serving' },
      },
      lOnlyMaster,
      [pizza],
      zeroEdges
    );
    expect(result.bySize.L.minKcal).toBe(1051);
    expect(result.bySize.L.maxKcal).toBe(1051);
  });

  test('조각 표 툴팁의 1조각 열량은 반올림 전 총열량으로 나눈다', () => {
    const [sheet] = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P1', menuName: '시험 피자', category: '피자/오리지널' }],
      rawMap: { P1__석쇠L: { weight: 801, kcal: 100.07 } },
      edgeMap: {},
      masterByCode: { P1: { menuCode: 'P1', category: '피자/오리지널' } },
      menuAllergenMap: new Map(),
      edgeAllergenMap: new Map(),
      sliceCounts: {},
    });
    const row = sheet.rows.find(r => r.crustLabel === '석쇠' && r.side === 'L');
    // 100.07 × 801 / 100 = 801.5607 (중간 반올림하면 802)
    expect(row.servingTrace.totalKcal).toBeCloseTo(801.5607, 9);
    expect(row.servingTrace.perSliceKcal).toBeCloseTo(801.5607 / row.slice, 9);
  });

  test('addNutrition은 합산 중간값을 0.1 단위로 자르지 않는다', () => {
    const once = addNutrition({ kcal: 0.04 }, { kcal: 0.04 });
    expect(once.kcal).toBeCloseTo(0.08, 9);
    // 0.04 × 3 = 0.12 (중간 반올림하면 0.1 + 0.04 → 0.1)
    expect(addNutrition(once, { kcal: 0.04 }).kcal).toBeCloseTo(0.12, 9);
  });
});
