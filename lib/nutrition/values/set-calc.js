/**
 * lib/nutrition/values/set-calc.js — 세트박스·하프앤하프 최소/최대 열량 산출 (순수 함수)
 *
 * 모든 열량은 "총열량 = kcal_per_100g × rawMap[key].weight / 100" 기준.
 * 150g 고정이 아니라 각 메뉴에 입력된 실제 총중량을 사용.
 *
 * 세트박스:
 *   min = 최저 피자 총열량 + Σ(각 슬롯 최저 총열량)
 *   max = 최고 피자 총열량 + Σ(각 슬롯 최고 총열량)
 *
 * 하프앤하프:
 *   모든 피자 메뉴의 한판 총열량을 구한 뒤, 같은 크러스트의 서로 다른 피자 2종만 조합해
 *   min = 열량 최저 2가지의 반씩 합 = (low1 + low2) / 2
 *   max = 열량 최고 2가지의 반씩 합 = (hi1 + hi2) / 2
 */

import { combineBaseWithEdgeUnrounded } from './calc';
import { isBeverageCategory, isPizzaCategory } from '@/lib/menu-master/category-policy';
import {
  EDGE_VARIANTS,
  PERSONAL_PIZZA_CRUST_CODE,
  SERVING_CRUST_TYPE,
  SIDE_BASE_CRUST,
  THIN_CRUST_CODE,
  THIN_CRUST_LABEL,
} from '@/lib/nutrition/crust-config';
import { asDisplayText } from '@/lib/ui/prop-guards';

/**
 * @private rawMap에서 메뉴의 총열량 + 총중량 반환
 * (단품 → 석쇠L → 1인용피자 → 씬바샤삭L 순 폴백)
 * 1인용피자가 세트박스 슬롯에 들어갈 때를 위해 전용 슬롯을 먼저 찾고,
 * 아직 이관 전 데이터가 남아있을 경우를 대비해 옛 슬롯도 폴백으로 둔다.
 */
function menuFullData(menu, rawMap, masterByCode) {
  const menuCode = asDisplayText(menu?.menuCode);
  const raw =
    rawMap[`${menuCode}__${SERVING_CRUST_TYPE}`] ||
    rawMap[`${menuCode}__석쇠L`] ||
    rawMap[`${menuCode}__${PERSONAL_PIZZA_CRUST_CODE}`] ||
    rawMap[`${menuCode}__${THIN_CRUST_CODE}`] ||
    {};
  // 사이드(basis 'serving')·음료는 저장된 kcal이 100g당이 아니라 1회 제공량(1병) 총열량이다
  // — 사이드·음료 출력표(side.js/beverage.js)와 같은 규칙. 2026-09-22 전엔 여기서도 ×중량/100을
  // 해서 패밀리박스 열량이 3~4배(콜라 1.25L 550kcal → 6875kcal)로 부풀려졌다.
  const category = masterByCode?.[menuCode]?.category || menu?.category || '';
  const servingTotal =
    raw.basis === 'serving' || isBeverageCategory(category) || /^D-/.test(menuCode);
  if (!servingTotal) return rawFullData(raw);
  const w = parseFloat(raw.weight);
  const k = parseFloat(raw.kcal);
  // 제로 음료(0kcal)는 값이 있는 것이다 — 빈값만 미입력으로 본다
  if (isNaN(w) || w <= 0 || isNaN(k) || k < 0) return null;
  return { kcal: k, weight: w };
}

function rawFullData(raw) {
  const w = parseFloat(raw.weight);
  const k = parseFloat(raw.kcal);
  if (isNaN(w) || w <= 0 || isNaN(k) || k <= 0) return null;
  return { kcal: (k * w) / 100, weight: w };
}

/**
 * 세트박스 슬롯의 "부분 수량" 비율.
 * 등록된 완제품(기준 수량 baseQty)이 세트박스에는 더 적은 수량(qty)으로 들어갈 때
 * 영양값을 qty/baseQty 배로 반영한다. 둘 다 유효한 양수일 때만 적용, 아니면 1(전체값).
 * @param {{ qty?: number|string, baseQty?: number|string }} slot
 * @returns {number}
 */
function slotRatio(slot) {
  const qty = parseFloat(slot?.qty);
  const base = parseFloat(slot?.baseQty);
  if (!isNaN(qty) && qty > 0 && !isNaN(base) && base > 0) return qty / base;
  return 1;
}

const BASE_VARIANTS = [
  { crustType: '석쇠L', crustLabel: '석쇠', side: 'L' },
  { crustType: '석쇠R', crustLabel: '석쇠', side: 'R' },
  { crustType: THIN_CRUST_CODE, crustLabel: THIN_CRUST_LABEL, side: 'L' },
];

const SET_SIDES = ['L', 'R'];

function variantSortDesc(a, b) {
  return (
    b.kcal - a.kcal ||
    a.menuName.localeCompare(b.menuName, 'ko') ||
    a.label.localeCompare(b.label, 'ko')
  );
}

// 하프앤하프 조합 기준(2026-12 확정): 서로 다른 피자 2종만, 한 판 크러스트는 동일.
function pickPair(items, mode) {
  const byCrust = new Map();
  items.forEach(item => {
    byCrust.set(item.crustType, [...(byCrust.get(item.crustType) || []), item]);
  });
  let best = null;
  byCrust.forEach(group => {
    const sorted = [...group].sort((a, b) => (mode === 'high' ? b.kcal - a.kcal : a.kcal - b.kcal));
    const first = sorted[0];
    const second = sorted.find(item => item.menuCode !== first.menuCode);
    if (!second) return;
    const kcal = (first.kcal + second.kcal) / 2;
    if (!best || (mode === 'high' ? kcal > best.kcal : kcal < best.kcal)) {
      best = { kcal, pair: [first, second] };
    }
  });
  if (!best) return { kcal: null, weight: null, items: [] };
  return {
    kcal: Math.round(best.kcal),
    weight: Math.round((best.pair[0].weight + best.pair[1].weight) / 2),
    items: best.pair,
  };
}

/**
 * 피자 메뉴의 한판 총열량 후보를 크러스트·엣지·사이즈별로 반환한다.
 * 엣지 행은 해당 사이즈 석쇠 값과 엣지 조정값을 합산한 중량으로 총열량을 계산한다.
 */
export function getPizzaCalorieVariants(menu, rawMap, edgeMap = {}) {
  const menuCode = asDisplayText(menu?.menuCode);
  if (!menuCode) return [];
  const menuName = asDisplayText(menu?.menuName, menuCode);
  const variants = [];

  BASE_VARIANTS.forEach(def => {
    const raw = rawMap?.[`${menuCode}__${def.crustType}`] || {};
    const full = rawFullData(raw);
    if (!full) return;
    variants.push({
      menuCode,
      menuName,
      crustType: def.crustType,
      crustLabel: def.crustLabel,
      edgeCode: null,
      side: def.side,
      label: `${def.crustLabel}${def.side}`,
      kcal: full.kcal,
      weight: full.weight,
    });
  });

  EDGE_VARIANTS.forEach(({ edgeCode, side }) => {
    const baseCrust = SIDE_BASE_CRUST[side];
    const base = rawMap?.[`${menuCode}__${baseCrust}`] || {};
    const edge = edgeMap?.[edgeCode] || {};
    const combined = combineBaseWithEdgeUnrounded(base, edge);
    const full = rawFullData(combined);
    if (!full) return;
    const crustLabel = edgeCode.replace(/[LR]$/, '');
    variants.push({
      menuCode,
      menuName,
      crustType: edgeCode,
      crustLabel,
      edgeCode,
      side,
      label: `${crustLabel}${side}`,
      kcal: full.kcal,
      weight: full.weight,
    });
  });

  return variants.sort(variantSortDesc);
}

const PIZZA_CANDIDATE_DEFS = [
  ...BASE_VARIANTS,
  ...EDGE_VARIANTS.map(({ edgeCode, side }) => ({
    crustType: edgeCode,
    crustLabel: edgeCode.replace(/[LR]$/, ''),
    side,
  })),
];

export const MISSING_NUTRITION_LABEL = '계산 불가';

// 메뉴마스터에 사이즈 행(-L/-R)이 있으면 판매 중인 사이즈만, 하나도 없으면 L·R 모두 필요한 것으로 본다.
function pizzaSaleSides(menu, masterByCode) {
  const menuCode = asDisplayText(menu?.menuCode);
  const sized = SET_SIDES.filter(side => masterByCode?.[`${menuCode}-${side}`]);
  if (!sized.length) return SET_SIDES;
  return sized.filter(side => masterByCode[`${menuCode}-${side}`].status !== 'discontinued');
}

/**
 * 피자 후보와 함께, 판매 사이즈의 크러스트·엣지 중 영양값이 없어 후보가 되지 못한 항목을 반환한다.
 * @returns {{ variants: Array, missing: Array<{ menuCode: string, menuName: string, side: string, item: string }> }}
 */
export function collectPizzaCandidates(pizzaMenus, rawMap, edgeMap, masterByCode) {
  const variants = [];
  const missing = [];
  (pizzaMenus || []).forEach(menu => {
    const menuCode = asDisplayText(menu?.menuCode);
    const menuName = asDisplayText(menu?.menuName, menuCode);
    const sides = pizzaSaleSides(menu, masterByCode);
    const found = getPizzaCalorieVariants(menu, rawMap, edgeMap).filter(v =>
      sides.includes(v.side)
    );
    variants.push(...found);
    PIZZA_CANDIDATE_DEFS.filter(
      def => sides.includes(def.side) && !found.some(v => v.crustType === def.crustType)
    ).forEach(def =>
      missing.push({ menuCode, menuName, side: def.side, item: `${def.crustLabel}${def.side}` })
    );
  });
  return { variants, missing };
}

/** 누락 목록 → "가 피자(석쇠R·치즈크러스트R), 사이드(영양값)" */
export function formatMissingNutrition(missing) {
  const byMenu = new Map();
  (missing || []).forEach(entry => {
    const key = entry.menuName || entry.menuCode;
    byMenu.set(key, [...new Set([...(byMenu.get(key) || []), entry.item])]);
  });
  return [...byMenu].map(([name, items]) => `${name}(${items.join('·')})`).join(', ');
}

/**
 * 세트박스 min/max 계산.
 * 피자는 pizzaMenus(또는 masterByCode 기반 자동 판별)에서 자동 결정.
 * slots는 피자 외 구성품 — menuCodes 배열로 특정 메뉴 지정.
 *
 * @param {Array<{ label: string, menuCodes?: string[], category?: string }>} slots
 * @param {Array} menuRefs
 * @param {object} rawMap
 * @param {object} masterByCode
 * @param {Array} [pizzaMenus]
 * @returns {{ minKcal: number|null, maxKcal: number|null }}
 */
export function calcSetMinMax(slots, menuRefs, rawMap, masterByCode, pizzaMenus, edgeMap = {}) {
  const bySize = calcSetMinMaxBySize(slots, menuRefs, rawMap, masterByCode, pizzaMenus, edgeMap);
  const missing = dedupeMissing(SET_SIDES.flatMap(side => bySize[side].missing));
  const sizeResults = Object.values(bySize).filter(
    v => v && v.minKcal != null && v.maxKcal != null
  );
  if (missing.length || !sizeResults.length)
    return { minKcal: null, maxKcal: null, bySize, missing };
  return {
    minKcal: Math.round(Math.min(...sizeResults.map(v => v.minKcal))),
    maxKcal: Math.round(Math.max(...sizeResults.map(v => v.maxKcal))),
    bySize,
    missing,
  };
}

function dedupeMissing(missing) {
  const seen = new Set();
  return missing.filter(entry => {
    const key = `${entry.menuCode}__${entry.side ?? ''}__${entry.item}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function slotMissing(slot, candidates, fullRows) {
  if (!candidates.length) {
    const label = asDisplayText(slot?.label) || (slot?.menuCodes || []).join(', ');
    return [
      { menuCode: (slot?.menuCodes || []).join(','), menuName: label, item: '구성 메뉴 없음' },
    ];
  }
  return candidates
    .filter((_, index) => !fullRows[index])
    .map(menu => ({
      menuCode: asDisplayText(menu.menuCode),
      menuName: asDisplayText(menu.menuName, menu.menuCode),
      item: '영양값',
    }));
}

export function calcSetMinMaxBySize(
  slots,
  menuRefs,
  rawMap,
  masterByCode,
  pizzaMenus,
  edgeMap = {}
) {
  const allPizzas =
    pizzaMenus ||
    menuRefs.filter(m => {
      const cat = masterByCode?.[m.menuCode]?.category || m.category || '';
      return isPizzaCategory(cat);
    });

  const { variants: pizzaVariants, missing: pizzaMissing } = collectPizzaCandidates(
    allPizzas,
    rawMap,
    edgeMap,
    masterByCode
  );

  let slotMin = 0,
    slotMax = 0,
    slotMinWeight = 0,
    slotMaxWeight = 0;
  const componentMissing = [];
  for (const slot of slots || []) {
    const candidates = getCandidateMenus(slot, menuRefs, masterByCode);
    const fullRows = candidates.map(m => menuFullData(m, rawMap, masterByCode));
    // 후보 중 하나라도 영양값이 없으면 범위를 일부 후보만으로 지어내지 않고 누락 목록과 함께 계산 불가로 둔다
    const missingRows = slotMissing(slot, candidates, fullRows);
    if (missingRows.length) {
      componentMissing.push(...missingRows);
      continue;
    }
    const kcals = fullRows.map(row => row.kcal);
    const weights = fullRows.map(row => row.weight);
    const ratio = slotRatio(slot);
    slotMin += Math.min(...kcals) * ratio;
    slotMax += Math.max(...kcals) * ratio;
    slotMinWeight += Math.min(...weights) * ratio;
    slotMaxWeight += Math.max(...weights) * ratio;
  }

  const result = {};
  SET_SIDES.forEach(side => {
    const sideVariants = pizzaVariants.filter(v => v.side === side);
    const sideKcals = sideVariants.map(v => v.kcal);
    const sideWeights = sideVariants.map(v => v.weight).filter(v => v != null && v > 0);
    const missing = [...pizzaMissing.filter(entry => entry.side === side), ...componentMissing];
    if (missing.length) {
      result[side] = { minKcal: null, maxKcal: null, minWeight: null, maxWeight: null, missing };
      return;
    }
    result[side] = sideKcals.length
      ? {
          minKcal: Math.round(Math.min(...sideKcals) + slotMin),
          maxKcal: Math.round(Math.max(...sideKcals) + slotMax),
          minWeight: sideWeights.length
            ? Math.round(Math.min(...sideWeights) + slotMinWeight)
            : null,
          maxWeight: sideWeights.length
            ? Math.round(Math.max(...sideWeights) + slotMaxWeight)
            : null,
          missing,
        }
      : { minKcal: null, maxKcal: null, missing };
  });
  return result;
}

/**
 * 하프앤하프 min/max 계산.
 * 각 피자 메뉴의 한판 총열량을 구한 뒤, 같은 크러스트 안에서 서로 다른 피자 2종을 반반 조합한다.
 *   min = 크러스트별 열량 가장 낮은 서로 다른 2종 반반 중 최저
 *   max = 크러스트별 열량 가장 높은 서로 다른 2종 반반 중 최고
 * 어느 크러스트에도 서로 다른 피자 2종이 없으면 미산출(null).
 * 판매 사이즈의 크러스트·엣지 중 영양값이 없는 피자가 있으면 그 사이즈는 계산 불가(null)이고 missing에 목록을 담는다.
 *
 * @param {Array} pizzaMenuRefs
 * @param {object} rawMap
 * @param {object} edgeMap
 * @param {object} masterByCode  판매 사이즈(-L/-R 행) 판정용
 * @returns {{ minKcal: number|null, maxKcal: number|null, minWeight: number|null, maxWeight: number|null, missing: Array }}
 */
export function calcHalfMinMax(pizzaMenuRefs, rawMap, edgeMap, masterByCode) {
  if (!pizzaMenuRefs?.length)
    return {
      minKcal: null,
      maxKcal: null,
      minWeight: null,
      maxWeight: null,
      variants: [],
      bySide: {},
      missing: [],
    };

  const { variants, missing } = collectPizzaCandidates(
    pizzaMenuRefs,
    rawMap,
    edgeMap,
    masterByCode
  );

  const low = missing.length ? pickPair([], 'low') : pickPair(variants, 'low');
  const high = missing.length ? pickPair([], 'high') : pickPair(variants, 'high');
  const bySide = {};
  SET_SIDES.forEach(side => {
    const sideItems = variants.filter(v => v.side === side);
    const sideMissing = missing.filter(entry => entry.side === side);
    const sideLow = pickPair(sideMissing.length ? [] : sideItems, 'low');
    const sideHigh = pickPair(sideMissing.length ? [] : sideItems, 'high');
    bySide[side] = {
      minKcal: sideLow.kcal,
      maxKcal: sideHigh.kcal,
      minWeight: sideLow.weight,
      maxWeight: sideHigh.weight,
      lowItems: sideLow.items,
      highItems: sideHigh.items,
      variants: sideItems.sort(variantSortDesc),
      missing: sideMissing,
    };
  });

  const highSet = new Set(SET_SIDES.flatMap(side => bySide[side].highItems));
  const lowSet = new Set(SET_SIDES.flatMap(side => bySide[side].lowItems));
  return {
    minKcal: low.kcal,
    maxKcal: high.kcal,
    minWeight: low.weight,
    maxWeight: high.weight,
    lowItems: low.items,
    highItems: high.items,
    variants: variants.sort(variantSortDesc).map((item, index) => ({
      ...item,
      rank: index + 1,
      highRank: highSet.has(item),
      lowRank: lowSet.has(item),
    })),
    bySide,
    missing,
  };
}

/**
 * 세트박스 목록을 "계산 결과" 미리보기용 평탄 행 배열로 변환한다.
 * 세트박스는 열량·중량만 최소/최대 범위로 계산되고(다른 영양소는 산출 불가),
 * 각 세트의 L/R 사이드별로 한 행씩 반환한다.
 * @returns {Array<{ setName:string, side:'L'|'R', minKcal:number|null, maxKcal:number|null, minWeight:number|null, maxWeight:number|null }>}
 */
export function buildSetPreviewRows(
  setComps,
  menuRefs,
  rawMap,
  masterByCode,
  pizzaMenus,
  edgeMap = {}
) {
  const sets = (setComps || []).filter(
    comp => comp?.kind === 'set' && SET_SIDES.includes(asDisplayText(comp.setSide))
  );
  return sets.map(comp => {
    const side = asDisplayText(comp.setSide, 'L') === 'R' ? 'R' : 'L';
    const bySize = calcSetMinMaxBySize(
      Array.isArray(comp.slots) ? comp.slots : [],
      menuRefs,
      rawMap,
      masterByCode,
      pizzaMenus,
      edgeMap
    );
    const result = bySize[side] || { minKcal: null, maxKcal: null };
    return {
      setName: asDisplayText(comp.setName, '세트'),
      side,
      minKcal: result.minKcal ?? null,
      maxKcal: result.maxKcal ?? null,
      minWeight: result.minWeight ?? null,
      maxWeight: result.maxWeight ?? null,
      missing: result.missing,
    };
  });
}

/** @private 슬롯 정의에서 후보 메뉴 목록 추출 (피자 카테고리 제외 — 피자는 항상 자동) */
function getCandidateMenus(slot, menuRefs, masterByCode) {
  if (slot.menuCodes?.length) {
    // 슬롯이 "출력 대표 메뉴" 연결된 변형 코드(예: 오븐 스파게티 (건면))를 가리키면 라벨
    // 컨텍스트가 그 코드를 대표 코드로 바꿔 두므로(label/context.js), 대표 코드로도 찾는다.
    const codes = new Set(
      slot.menuCodes.flatMap(code => {
        const rep = asDisplayText(masterByCode?.[code]?.outputMenuCode);
        return rep ? [code, rep] : [code];
      })
    );
    return menuRefs.filter(m => codes.has(m.menuCode));
  }
  if (slot.category && slot.category !== '피자') {
    return menuRefs.filter(m => {
      const cat = masterByCode?.[m.menuCode]?.category || m.category || '';
      return cat === slot.category || cat.startsWith(slot.category);
    });
  }
  return [];
}
