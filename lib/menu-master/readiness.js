/**
 * lib/menu-master/readiness.js — 메뉴별 출시 준비 상태 계산
 *
 * 각 메뉴가 출시 가능한 상태인지 8개 차원을 체크한다.
 * 상태: 'ok' | 'warn' | 'missing' | 'unknown'
 */
import { hasStore } from '@/lib/db';
import { getAllMenuPrices } from '@/lib/cost/menu-price/store';
import { getAllRawValues } from '@/lib/nutrition/values/raw-values';
import { getAllIngredients } from '@/lib/ingredient';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { getAllEdges } from '@/lib/cost/edge-dough';
import {
  getAllCompositions,
  getAllToppings,
  getAllEdges as getAllNutritionEdges,
  getAllMenuRefs,
  getAllSetCompositions,
} from '@/lib/nutrition/values/store';
import { loadMenuRecipeArrays } from '@/lib/menu-recipes';
import { MENU_RECIPE_SUMMARY_STATUS } from './recipe-summary';
import { describeCostIssues } from '@/lib/cost/shared/effective-cost';
import { resolveMenuEdgeFamily } from './edge-family';
import { buildNutritionOutputCoverage } from './readiness-coverage';
import { extractExcludedMenuSets } from '@/lib/nutrition/menu-exclusion';
import { buildNutritionLinkedMenuCodeSetFrom, isMenuNutritionLinked } from './readiness-nutrition';
import { asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';

export { buildNutritionLinkedMenuCodeSet, isMenuNutritionLinked } from './readiness-nutrition';

/** 출시 준비 차원 정의 */
export const READINESS_DIMS = [
  { id: 'basic', label: '기본정보', href: null },
  { id: 'price', label: '판매가', href: null },
  { id: 'recipe', label: '레시피 구성품', href: null },
  { id: 'costRate', label: '원가율 계산', href: null },
  { id: 'nutrition', label: '영양성분', href: '/nutrition/menu' },
  { id: 'origin', label: '원산지 출력', href: '/nutrition/origin' },
  { id: 'allergen', label: '알레르기 출력', href: '/nutrition/allergen' },
];

/**
 * @typedef {'ok'|'warn'|'missing'|'unknown'} ReadinessStatus
 * @typedef {{ status: ReadinessStatus, detail?: string }} DimResult
 * @typedef {{ menuCode: string, dims: Record<string, DimResult>, overall: ReadinessStatus }} MenuReadiness
 */

function worstStatus(statuses) {
  const rank = { ok: 0, unknown: 1, warn: 2, missing: 3 };
  return statuses.reduce((worst, s) => (rank[s] > rank[worst] ? s : worst), 'ok');
}

function overallFromDims(dims) {
  return worstStatus(Object.values(dims).map(d => d.status));
}

/** 기본 정보 (menuName, menuCode, category) */
function checkBasic(menu) {
  if (!menu.menuName || !menu.menuCode || !menu.category) {
    return { status: 'missing', detail: '메뉴명·코드·카테고리 중 누락이 있습니다' };
  }
  return { status: 'ok' };
}

/** 판매가 */
function checkPrice(menuCode, priceMap, isEdge) {
  const entry = priceMap.get(menuCode);
  const price = asFiniteNumber(entry?.price, null) ?? asFiniteNumber(entry?.sellingPrice, null);
  if (!entry || price === null)
    return { status: 'missing', detail: '판매가가 등록되지 않았습니다' };
  // 엣지(석쇠·씬바사삭)는 추가 요금 0원이 정상이다 — 다른 카테고리와 같은 기준으로
  // "0 이하는 확인 필요"로 잡으면 항상 경고가 뜬다.
  if (isEdge && price === 0) return { status: 'ok', detail: '추가 요금 없음' };
  if (!price || price <= 0) return { status: 'warn', detail: '판매가가 0 이하입니다' };
  return { status: 'ok', detail: `${price.toLocaleString()}원` };
}

/** 레시피 구성품 (recipeSummaryMap 활용) */
function checkRecipe(menuCode, recipeSummaryMap) {
  const summary = recipeSummaryMap.get(menuCode);
  if (!summary) return { status: 'unknown', detail: '레시피 데이터 없음' };
  const { status, hasRecipe, missingPriceCount, missingQuantityCount } = summary;
  if (status === MENU_RECIPE_SUMMARY_STATUS.UNSUPPORTED)
    return { status: 'unknown', detail: '이 카테고리는 레시피 미지원' };
  // 엣지는 식자재 레시피가 아니라 공통원가관리(엣지 관리)의 사이즈별 구성품 원가를 그대로
  // 쓴다 — 안내 문구도 "레시피 구성품 없음"이 아니라 실제로 고칠 수 있는 화면을 가리켜야 한다.
  if (status === MENU_RECIPE_SUMMARY_STATUS.EDGE && !hasRecipe)
    return { status: 'missing', detail: '엣지 관리(공통 원가 관리)에 원가 구성이 없습니다' };
  if (!hasRecipe || status === MENU_RECIPE_SUMMARY_STATUS.MISSING)
    return { status: 'missing', detail: '레시피 구성품 없음' };
  if (missingQuantityCount > 0)
    return { status: 'warn', detail: `수량 미입력 ${missingQuantityCount}개` };
  if (missingPriceCount > 0)
    return { status: 'warn', detail: `단가 없는 식자재 ${missingPriceCount}개` };
  if (summary.costComputable === false)
    return { status: 'warn', detail: `원가 계산 불가: ${describeCostIssues(summary.costIssues)}` };
  return { status: 'ok' };
}

/** 원가율 계산 가능 여부 (레시피 READY이고 판매가 있으면 ok) */
function checkCostRate(recipeResult, priceResult) {
  if (recipeResult.status === 'unknown')
    return { status: 'unknown', detail: '레시피 미지원 카테고리' };
  if (recipeResult.status === 'missing') return { status: 'missing', detail: '레시피 필요' };
  if (recipeResult.status === 'warn') return { status: 'warn', detail: '레시피 완성 필요' };
  if (priceResult.status === 'missing') return { status: 'missing', detail: '판매가 필요' };
  if (priceResult.status === 'warn') return { status: 'warn', detail: '판매가 확인 필요' };
  return { status: 'ok' };
}

/** 원산지 출력 가능 (실제 메뉴별 원산지 출력 row가 있으면 ok) */
function checkOrigin(menuCode, originReadyCodes) {
  if (!originReadyCodes.has(menuCode)) {
    return { status: 'missing', detail: '원산지 데이터 없음' };
  }
  return { status: 'ok' };
}

/** 알레르기 (실제 메뉴별 알레르기 출력 row가 있으면 ok) */
function checkAllergen(menuCode, allergenReadyCodes) {
  if (!allergenReadyCodes.has(menuCode)) {
    return { status: 'missing', detail: '알레르기 데이터 없음' };
  }
  return { status: 'ok' };
}

async function loadOptional(storeName, loader) {
  if (!hasStore(storeName)) return [];
  return loader().catch(() => []);
}

/**
 * 모든 메뉴의 출시 준비 상태를 일괄 계산한다.
 *
 * @param {object[]} menus - getAllMenuMaster() 결과
 * @param {Map} recipeSummaryMap - loadMenuRecipeSummaryMap() 결과
 * @returns {Promise<Map<string, MenuReadiness>>} menuCode → readiness
 */
export async function buildMenuReadinessMap(menus, recipeSummaryMap = new Map()) {
  // 병렬 로드
  const [
    prices,
    rawValues,
    ingredients,
    groups,
    edges,
    recipeArrays,
    toppings,
    compositions,
    nutritionEdges,
    menuRefs,
    setComps,
  ] = await Promise.all([
    loadOptional('cost_selling_prices', getAllMenuPrices),
    loadOptional('nutrition_raw_values', getAllRawValues),
    loadOptional('cost_ingredients', getAllIngredients),
    loadOptional('cost_recipe_groups', getAllRecipeGroups),
    loadOptional('cost_edge_dough', getAllEdges),
    hasStore('menu_recipes')
      ? loadMenuRecipeArrays().catch(() => ({ pizza: [], personal: [], side: [], set: [] }))
      : Promise.resolve({ pizza: [], personal: [], side: [], set: [] }),
    loadOptional('nutrition_topping_master', getAllToppings),
    loadOptional('nutrition_pizza_composition', getAllCompositions),
    loadOptional('nutrition_edge_master', getAllNutritionEdges),
    loadOptional('nutrition_menu_ref', getAllMenuRefs),
    loadOptional('nutrition_set_composition', getAllSetCompositions),
  ]);

  // 인덱스 빌드
  const priceMap = new Map();
  asObjectArray(prices).forEach(p => {
    if (p.menuCode) priceMap.set(p.menuCode, p);
  });

  const { originReadyCodes, allergenReadyCodes } = buildNutritionOutputCoverage({
    menus,
    ingredients,
    groups,
    edges,
    recipeArrays,
    toppings,
    compositions,
  });

  // 목록 화면의 "영양 연동" 칩(isMenuNutritionLinked)과 같은 기준 — raw_values 코드
  // 정확 일치만 보던 좁은 판정 탓에 토핑명·엣지 패밀리로만 연동된 메뉴(추가토핑 전체,
  // 치즈크러스트·골드스윗 등)가 출시 준비 탭에서 "미작성"으로 잘못 표시되던 문제 수정.
  const nutritionLinkedSet = buildNutritionLinkedMenuCodeSetFrom({
    rawValues,
    toppings,
    nutritionEdges,
    menuMasters: menus,
    menuRefs,
    setComps,
  });

  // 메뉴별 계산
  const result = new Map();
  const { excludedMenuCodes, excludedMenuNames } = extractExcludedMenuSets(menus);
  const outputExcluded = { status: 'unknown', detail: '원산지·알레르기 출력 제외 설정' };

  for (const menu of menus) {
    const mc = menu.menuCode;
    // 단종 메뉴는 출시 준비 대상이 아니다.
    if (!mc || menu.status === 'discontinued') continue;
    const isOutputExcluded =
      excludedMenuCodes.has(mc) || excludedMenuNames.has(String(menu.menuName ?? '').trim());

    const edgeFamily = resolveMenuEdgeFamily(menu);
    const basic = checkBasic(menu);
    const price = menu.componentOnly
      ? { status: 'ok', detail: '구성품 전용 — 판매가 비대상' }
      : checkPrice(mc, priceMap, Boolean(edgeFamily));
    const recipe = checkRecipe(mc, recipeSummaryMap);
    const costRate = menu.componentOnly
      ? { status: 'ok', detail: '구성품 전용 — 원가율 비대상' }
      : checkCostRate(recipe, price);
    const nutrition =
      menu.nutritionExempt === true
        ? { status: 'ok', detail: '영양성분 표기대상 아님' }
        : isMenuNutritionLinked(menu, nutritionLinkedSet)
          ? edgeFamily
            ? { status: 'ok', detail: '엣지 기준 영양정보 연동' }
            : { status: 'ok' }
          : { status: 'missing', detail: '영양성분 값 미입력' };
    // OPT-EDGE 행은 메뉴마스터의 카탈로그 항목일 뿐, 원산지·알레르기는 실제 피자 메뉴
    // 행에서 엣지가 반영돼 함께 출력된다 — 엣지 코드로는 원산지/알레르기 행이 생길 수
    // 없어 '누락'으로 잡히는 것을 막는다.
    const origin = edgeFamily
      ? { status: 'unknown', detail: '피자 행에서 함께 출력' }
      : isOutputExcluded
        ? outputExcluded
        : checkOrigin(mc, originReadyCodes);
    const allergen = edgeFamily
      ? { status: 'unknown', detail: '피자 행에서 함께 출력' }
      : isOutputExcluded
        ? outputExcluded
        : checkAllergen(mc, allergenReadyCodes);

    const dims = { basic, price, recipe, costRate, nutrition, origin, allergen };
    const overall = overallFromDims(dims);
    result.set(mc, { menuCode: mc, menu, dims, overall });
  }

  return result;
}

/** overall status별 표시 텍스트 */
export const OVERALL_LABEL = {
  ok: { text: '출시 가능', color: 'var(--positive)' },
  warn: { text: '확인 필요', color: 'var(--warn)' },
  missing: { text: '미작성', color: 'var(--negative)' },
  unknown: { text: '확인 불가', color: 'var(--text-3)' },
};

export const DIM_STATUS_LABEL = {
  ok: { icon: '✅', color: 'var(--positive)' },
  warn: { icon: '⚠️', color: 'var(--warn)' },
  missing: { icon: '❌', color: 'var(--negative)' },
  unknown: { icon: '❓', color: 'var(--text-3)' },
};
