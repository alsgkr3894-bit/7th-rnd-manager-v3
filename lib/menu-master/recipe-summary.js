import { getAllIngredients } from '@/lib/ingredient';
import {
  linkLegacyRecipeComponent,
  uniqueIngredientPriceKeysByName,
} from '@/lib/cost/shared/ingredient-price-key';
import { buildCurrentPriceRowMap } from '@/lib/price/price-lookup';
import { buildUnitPriceMap, calcMarginRate } from '@/lib/recipe';
import { recipeStoreKindForCategory } from '@/lib/recipe-master/sync';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { buildAppliedRecipeGroupComponents } from '@/lib/cost/recipe-groups/effective';
import {
  componentCostIssue,
  componentEffectiveUnitPrice,
  effectiveComponentsRawCost,
} from '@/lib/cost/shared/effective-cost';
import {
  buildHalfHalfCostBySize,
  isHalfHalfCandidateMenu,
  isHalfHalfCategory,
} from '@/lib/cost/half-half';
import { parseMenuCode } from '@/lib/cost/menu-price/code';
import { getAllEdges as getAllCostEdges, edgeCostResult } from '@/lib/cost/edge-dough';
import { resolveMenuEdgeFamily } from './edge-family';
import {
  loadMenuRecipeMaps as loadCanonicalMenuRecipeMaps,
  normalizeSelectedRecipeGroupIds,
} from '@/lib/menu-recipes';

export { componentEffectiveUnitPrice } from '@/lib/cost/shared/effective-cost';

export const MENU_RECIPE_SUMMARY_STATUS = {
  READY: 'ready',
  MISSING: 'missing',
  NEEDS_PRICE: 'needs-price',
  NEEDS_QUANTITY: 'needs-quantity',
  UNSUPPORTED: 'unsupported',
  // 엣지(카테고리 '엣지')는 menu_recipes 레시피가 아니라 cost_edge_dough(엣지 관리)의
  // 사이즈별 구성품 원가를 그대로 보여준다 — summarizeMenuEdge 참고.
  EDGE: 'edge',
};

/**
 * 카테고리 '엣지' 메뉴마스터 행의 원가 요약. cost_edge_dough(엣지 관리)에서 같은 패밀리의
 * L/R 원가를 가져와 보여준다 — 레시피 미지원(UNSUPPORTED)이던 것을 실제 원가로 바꾼다.
 * 석쇠(costEdgeType null)는 별도 엣지 원가가 없는 기본 도우라 0원으로 READY 취급.
 *
 * @param {{ category?: string, menuName?: string, edgeKey?: string, price?: number }} menu
 * @param {object[]} edges - getAllEdges() (cost_edge_dough)
 * @param {Map} [unitPriceMap] - 있으면 저장된 단가 대신 최신 제때 단가로 다시 계산
 * @returns {object|null} EDGE 상태 요약, 엣지 카테고리가 아니면 null
 */
export function summarizeMenuEdge(menu, edges, unitPriceMap) {
  const family = resolveMenuEdgeFamily(menu);
  if (!family) return null;

  const sizeCosts = {};
  const sizeIssues = {};
  if (family.costEdgeType) {
    for (const edge of asObjectArray(edges)) {
      if (edge.edgeType !== family.costEdgeType || !edge.size) continue;
      if (Object.prototype.hasOwnProperty.call(sizeCosts, edge.size)) continue;
      if (Object.prototype.hasOwnProperty.call(sizeIssues, edge.size)) continue;
      const result = edgeCostResult(edge, unitPriceMap);
      if (result.cost == null) sizeIssues[edge.size] = result.issues;
      else sizeCosts[edge.size] = result.cost;
    }
  }
  // 치즈크러스트·골드스윗은 L/R 행이 따로 있어(edge-size-split.js) 그 행의 사이즈 원가만 쓴다.
  // 사이즈가 없는 행(석쇠·씬바사삭)은 종전처럼 L(유일한 사이즈)을 대표값으로 쓴다.
  const size = menu?.size === 'L' || menu?.size === 'R' ? menu.size : null;
  const shownSize = size || 'L';
  // 석쇠(costEdgeType null)만 추가 원가 0원이 정상이다. 원가가 드는 엣지에 레코드·구성품·단가가
  // 없으면 0원이 아니라 계산 불가(costIssues)로 둔다.
  const hasRecord =
    !family.costEdgeType ||
    Object.prototype.hasOwnProperty.call(sizeCosts, shownSize) ||
    Object.prototype.hasOwnProperty.call(sizeIssues, shownSize);
  const costIssues = !family.costEdgeType
    ? []
    : hasRecord
      ? sizeIssues[shownSize] || []
      : edgeCostResult(null).issues;
  const totalCost = family.costEdgeType ? (sizeCosts[shownSize] ?? null) : 0;
  const sellingPrice = asFiniteNumber(menu?.price, null);
  const costRate = totalCost != null ? calcMarginRate(totalCost, sellingPrice) : null;

  return {
    kind: 'edge',
    status: MENU_RECIPE_SUMMARY_STATUS.EDGE,
    hasRecipe: hasRecord,
    costComputable: totalCost != null,
    costIssues,
    edgeFamilyKey: family.key,
    size,
    sizeCosts,
    sizeIssues,
    totalCost,
    costRate,
    missingPriceCount: 0,
    missingQuantityCount: 0,
  };
}

/**
 * 단종·제외 처리된 식자재 맵 { 대문자 productCode → 식자재명 }. 식자재 관리 화면의 단종 진단
 * (lib/ingredient/discontinued-refs.js)과 같은 기준 — 품목코드로만 판정한다.
 */
export function buildFlaggedIngredientMap(ingredients) {
  const flagged = new Map();
  for (const ing of asObjectArray(ingredients)) {
    if (!(ing?.discontinued === true || ing?.excluded === true)) continue;
    if (ing?.discontinuedReviewResolved === true) continue;
    const code = asDisplayText(ing?.productCode).trim().toUpperCase();
    if (!code || flagged.has(code)) continue;
    flagged.set(
      code,
      asDisplayText(ing?.ingredientName) || asDisplayText(ing?.displayName) || code
    );
  }
  return flagged;
}

/** 구성품 중 단종·제외 식자재의 이름(중복 제거, 등장 순서). 메뉴 자신이 단종이면 알릴 게 없다. */
export function findFlaggedComponentNames(menu, components, flaggedIngredients) {
  if (!(flaggedIngredients instanceof Map) || flaggedIngredients.size === 0) return [];
  if (asDisplayText(menu?.status) === 'discontinued') return [];
  const names = [];
  for (const component of asObjectArray(components)) {
    const code = asDisplayText(component?.productCode).trim().toUpperCase();
    const name = code ? flaggedIngredients.get(code) : null;
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function countMissingRecipeComponentInputs(components, unitPriceMap, options = {}) {
  const requirePositiveQuantity = options.requirePositiveQuantity === true;
  const rejectZeroQuantity = options.rejectZeroQuantity === true;
  let missingPriceCount = 0;
  let missingQuantityCount = 0;

  for (const component of components) {
    const quantity = asFiniteNumber(component?.quantity, null);
    const unitPrice = componentEffectiveUnitPrice(component, unitPriceMap);

    if (
      quantity == null ||
      (requirePositiveQuantity && quantity <= 0) ||
      (rejectZeroQuantity && quantity === 0)
    ) {
      missingQuantityCount += 1;
    }
    if (unitPrice == null) missingPriceCount += 1;
  }

  return { missingPriceCount, missingQuantityCount };
}

export function recipeKindForMenu(menu) {
  return recipeStoreKindForCategory(menu?.category);
}

export function summarizeMenuRecipe(menu, recipe, unitPriceMap = new Map(), options = {}) {
  const kind = options.kind ?? recipeKindForMenu(menu);
  if (!kind) {
    const edgeSummary = summarizeMenuEdge(menu, options.edges, unitPriceMap);
    if (edgeSummary) return edgeSummary;
    return {
      kind: null,
      status: MENU_RECIPE_SUMMARY_STATUS.UNSUPPORTED,
      hasRecipe: false,
      componentCount: 0,
      totalCost: 0,
      costRate: null,
      missingPriceCount: 0,
      missingQuantityCount: 0,
      missingDirectPriceCount: 0,
      missingDirectQuantityCount: 0,
      missingCommonPriceCount: 0,
      missingCommonQuantityCount: 0,
    };
  }

  const directComponents = asObjectArray(recipe?.components)
    .filter(
      component => asDisplayText(component?.ingredientName) || asDisplayText(component?.productCode)
    )
    .map(component => linkLegacyRecipeComponent(component, options.ingredientKeysByName));
  const selectedRecipeGroupIds = normalizeSelectedRecipeGroupIds(
    recipe?.selectedRecipeGroupIds ?? options.selectedRecipeGroupIds
  );
  const commonComponents = buildAppliedRecipeGroupComponents(
    menu,
    options.recipeGroups,
    selectedRecipeGroupIds
  ).map(component => linkLegacyRecipeComponent(component, options.ingredientKeysByName));
  const costableDirectComponents = directComponents.map(component => {
    const quantity = asFiniteNumber(component?.quantity, null);
    return quantity != null && quantity > 0 ? component : { ...component, quantity: null };
  });
  const components = [...costableDirectComponents, ...commonComponents];

  if (components.length === 0) {
    return {
      kind,
      status: MENU_RECIPE_SUMMARY_STATUS.MISSING,
      hasRecipe: false,
      componentCount: 0,
      directComponentCount: 0,
      commonComponentCount: 0,
      commonGroupCount: 0,
      totalCost: 0,
      costRate: null,
      missingPriceCount: 0,
      missingQuantityCount: 0,
      missingDirectPriceCount: 0,
      missingDirectQuantityCount: 0,
      missingCommonPriceCount: 0,
      missingCommonQuantityCount: 0,
    };
  }

  const directMissing = countMissingRecipeComponentInputs(directComponents, unitPriceMap, {
    requirePositiveQuantity: true,
  });
  // 공통묶음 수량 0도 수량 누락이다(0원짜리 정상 원가로 보지 않는다). 음수는 차감이라 정상이다.
  const commonMissing = countMissingRecipeComponentInputs(commonComponents, unitPriceMap, {
    rejectZeroQuantity: true,
  });
  const missingPriceCount = directMissing.missingPriceCount + commonMissing.missingPriceCount;
  const missingQuantityCount =
    directMissing.missingQuantityCount + commonMissing.missingQuantityCount;

  // totalCost는 단가가 있는 구성품만 더한 값이라, 계산 불가(costIssues)면 원가율·마진은 내지 않는다.
  const costIssues = components
    .map(component => componentCostIssue(component, unitPriceMap))
    .filter(Boolean);
  const costComputable = costIssues.length === 0;
  const totalCost = Math.round(effectiveComponentsRawCost(components, unitPriceMap));
  const directCost = Math.round(effectiveComponentsRawCost(costableDirectComponents, unitPriceMap));
  const commonGroupCost = totalCost - directCost;
  const sellingPrice = asFiniteNumber(menu?.price, null);
  const costRate = costComputable ? calcMarginRate(totalCost, sellingPrice) : null;
  const marginAmount =
    costComputable && sellingPrice != null && sellingPrice > 0
      ? Math.round(sellingPrice - totalCost)
      : null;
  const status =
    missingQuantityCount > 0
      ? MENU_RECIPE_SUMMARY_STATUS.NEEDS_QUANTITY
      : missingPriceCount > 0
        ? MENU_RECIPE_SUMMARY_STATUS.NEEDS_PRICE
        : MENU_RECIPE_SUMMARY_STATUS.READY;

  return {
    kind,
    status,
    hasRecipe: true,
    componentCount: components.length,
    directComponentCount: directComponents.length,
    commonComponentCount: commonComponents.length,
    commonGroupCount: new Set(commonComponents.map(component => component.groupId)).size,
    costComputable,
    costIssues,
    totalCost,
    directCost,
    commonGroupCost,
    costRate,
    marginAmount,
    // 식자재 관리에서 단종·제외 처리됐는데 이 메뉴 레시피(직접 + 적용된 공통 레시피)에 남은 식자재
    discontinuedIngredientNames: findFlaggedComponentNames(
      menu,
      components,
      options.flaggedIngredients
    ),
    missingPriceCount,
    missingQuantityCount,
    missingDirectPriceCount: directMissing.missingPriceCount,
    missingDirectQuantityCount: directMissing.missingQuantityCount,
    missingCommonPriceCount: commonMissing.missingPriceCount,
    missingCommonQuantityCount: commonMissing.missingQuantityCount,
  };
}

export function buildMenuRecipeSummary(
  menu,
  recipeMaps = {},
  unitPriceMap = new Map(),
  options = {}
) {
  const kind = recipeKindForMenu(menu);
  const menuCode = asDisplayText(menu?.menuCode);
  const recipe = kind && menuCode ? recipeMaps?.[kind]?.get(menuCode) || null : null;
  return summarizeMenuRecipe(menu, recipe, unitPriceMap, { ...options, kind });
}

export function buildMenuRecipeSummaryMap(
  menus,
  recipeMaps = {},
  unitPriceMap = new Map(),
  options = {}
) {
  const summaryMap = new Map();
  const summaryOptions = {
    ...options,
    ingredientKeysByName:
      options.ingredientKeysByName || uniqueIngredientPriceKeysByName(options.ingredients),
  };
  for (const menu of asObjectArray(menus)) {
    const menuCode = asDisplayText(menu?.menuCode);
    if (!menuCode) continue;
    const kind = recipeKindForMenu(menu);
    const recipe = kind && menuCode ? recipeMaps?.[kind]?.get(menuCode) || null : null;
    summaryMap.set(
      menuCode,
      summarizeMenuRecipe(menu, recipe, unitPriceMap, { ...summaryOptions, kind })
    );
  }
  applyHalfHalfSummaries(menus, summaryMap);
  return summaryMap;
}

function menuSizeOf(menu) {
  const size = asDisplayText(menu?.size).trim();
  if (size) return size;
  return asDisplayText(parseMenuCode(asDisplayText(menu?.menuCode))?.size).trim() || '단일';
}

/**
 * 자체 레시피가 없는 하프앤하프 메뉴의 원가를 오리지널 피자 (최대 + 최소) ÷ 2로 채운다
 * (lib/cost/half-half.js — 원가마진표·원가 보고서·전체 종합원가표와 같은 규칙). summaryMap을 고친다.
 */
export function applyHalfHalfSummaries(menus, summaryMap) {
  const list = asObjectArray(menus);
  const candidates = list
    .filter(menu => isHalfHalfCandidateMenu(menu))
    .map(menu => {
      const summary = summaryMap.get(asDisplayText(menu?.menuCode));
      return {
        menuCode: asDisplayText(menu?.menuCode),
        menuName: asDisplayText(menu?.menuName),
        size: menuSizeOf(menu),
        cost: summary?.hasRecipe && summary.costComputable !== false ? summary.totalCost : null,
        issues: summary?.costComputable === false ? summary.costIssues : null,
      };
    });
  const halfBySize = buildHalfHalfCostBySize(candidates);
  for (const menu of list) {
    if (!isHalfHalfCategory(menu?.category)) continue;
    const menuCode = asDisplayText(menu?.menuCode);
    const current = summaryMap.get(menuCode);
    if (!current || current.hasRecipe) continue;
    const half = halfBySize[menuSizeOf(menu)];
    if (!half) continue;
    const costComputable = half.cost != null;
    const totalCost = costComputable ? Math.round(half.cost) : null;
    const sellingPrice = asFiniteNumber(menu?.price, null);
    summaryMap.set(menuCode, {
      ...current,
      status: costComputable
        ? MENU_RECIPE_SUMMARY_STATUS.READY
        : MENU_RECIPE_SUMMARY_STATUS.NEEDS_PRICE,
      hasRecipe: true,
      halfHalf: { max: half.max, min: half.min, count: half.count },
      costComputable,
      costIssues: half.issues || [],
      totalCost,
      costRate: costComputable ? calcMarginRate(totalCost, sellingPrice) : null,
      marginAmount:
        costComputable && sellingPrice != null && sellingPrice > 0
          ? Math.round(sellingPrice - totalCost)
          : null,
    });
  }
  return summaryMap;
}

export async function loadLatestUnitPriceMap() {
  const [ingredients, priceRowMap] = await Promise.all([
    getAllIngredients(),
    buildCurrentPriceRowMap(),
  ]);
  return buildUnitPriceMap(ingredients, priceRowMap);
}

export async function loadMenuRecipeMaps() {
  return loadCanonicalMenuRecipeMaps();
}

export async function loadMenuRecipeSummaryMap(menus) {
  const [recipeMaps, unitPriceMap, recipeGroups, edges, ingredients] = await Promise.all([
    loadMenuRecipeMaps(),
    loadLatestUnitPriceMap(),
    getAllRecipeGroups(),
    getAllCostEdges(),
    getAllIngredients(),
  ]);
  return buildMenuRecipeSummaryMap(menus, recipeMaps, unitPriceMap, {
    recipeGroups,
    edges,
    ingredients,
    flaggedIngredients: buildFlaggedIngredientMap(ingredients),
  });
}
