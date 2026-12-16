/**
 * lib/cost/topping/rows.js — /cost/topping(추가토핑 원가) 화면의 행 조립·저장 페이로드
 * 변환 순수 함수. DB 접근 없음 — 원가·원가율 계산은 원가보고서·마진표와 같은
 * effectiveComponentsCost/calcCostRate를 그대로 재사용해 숫자가 어긋나지 않게 한다.
 */
import { isExtraToppingCategory } from '@/lib/menu-master/category-policy';
import {
  componentEffectiveUnitPrice,
  componentsCostResult,
  describeCostIssues,
} from '@/lib/cost/shared/effective-cost';
import { calcCostRate } from '@/lib/cost/rate-color';
import { MENU_CATEGORY, getMenuCodeRank } from '@/lib/menu-categories';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import {
  findIngredientByUniqueName,
  ingredientPriceKey,
} from '@/lib/cost/shared/ingredient-price-key';

/** menu_master 중 활성 상태의 추가토핑 카테고리 행만 추린다. */
export function filterToppingMenus(menus) {
  return asObjectArray(menus).filter(
    m => isExtraToppingCategory(m?.category) && m.status !== 'discontinued'
  );
}

/**
 * 추가토핑 메뉴 + 레시피(topping kind, 구성품 1개 원칙) + 단가맵을 조인해 화면 행을 만든다.
 * 구성품이 2개 이상인 레시피(메뉴마스터에서 직접 편집된 비정상 케이스)는 첫 구성품만
 * 표시·편집 대상으로 삼고 multiComponent:true로 표시해 덮어쓰기로 나머지가 소실되지
 * 않도록 경고한다.
 *
 * @param {{menus, recipeMap, unitPriceMap}} args
 * @returns {Array<{id, menuCode, menuName, price, component, multiComponent,
 *   unitPrice, cost, costRate, status}>}
 */
export function buildToppingCostRows({
  menus,
  recipeMap,
  unitPriceMap = new Map(),
  allIngredients = [],
}) {
  const toppingMenus = filterToppingMenus(menus);
  const map = recipeMap instanceof Map ? recipeMap : new Map();

  const rows = toppingMenus.map(menu => {
    const recipe = map.get(menu.menuCode) || null;
    const components = asObjectArray(recipe?.components);
    const component = components[0] || null;
    // 제품코드가 빈 옛 구성품(수동 식자재)은 이름이 하나로 특정될 때 식자재에 연결해 최신 단가를
    // 실시간으로 쓴다. 저장은 하지 않고(linkedProductCode만 실어 둠) 사용자가 그 행을 다음에
    // 저장할 때 buildToppingRecipePatch가 연결 키를 함께 저장한다.
    const linked =
      component && !asDisplayText(component.productCode).trim()
        ? findIngredientByUniqueName(allIngredients, component.ingredientName)
        : null;
    const linkedProductCode = linked ? ingredientPriceKey(linked) : null;
    const effective = linkedProductCode
      ? { ...component, productCode: linkedProductCode }
      : component;
    const unitPrice = effective ? componentEffectiveUnitPrice(effective, unitPriceMap) : null;
    // 구성품이 없거나 단가·수량이 빠지면 원가는 0원이 아니라 계산 불가(null)다.
    const costResult = effective
      ? componentsCostResult([effective], unitPriceMap, {
          requirePositiveQuantity: true,
        })
      : null;
    const cost = costResult?.cost ?? null;
    const price = asFiniteNumber(menu.price, null);
    const costRate = price != null && cost != null ? calcCostRate(cost, price) : null;

    return {
      id: menu.id,
      menuCode: menu.menuCode,
      menuName: asDisplayText(menu.menuName),
      price,
      component,
      extraComponents: components.slice(1),
      menuRecord: menu,
      linkedProductCode,
      multiComponent: components.length > 1,
      unitPrice,
      cost,
      costIssue: costResult?.issues.length ? describeCostIssues(costResult.issues) : '',
      costRate,
      status: menu.status || 'active',
    };
  });

  return rows.sort(
    (a, b) =>
      getMenuCodeRank(a.menuCode) - getMenuCodeRank(b.menuCode) ||
      a.menuCode.localeCompare(b.menuCode, 'ko')
  );
}

/**
 * menu_master upsert(판매가 원본)에 넘길 페이로드.
 * size는 menu_master 관례상 단일 규격이면 null(lib/menu-master/store.js).
 */
export function buildToppingMenuPatch(row, changes = {}) {
  return {
    ...(row.menuRecord || {}),
    id: row.id ?? undefined,
    menuCode: row.menuCode,
    menuName: (changes.menuName ?? row.menuName ?? '').trim(),
    category: MENU_CATEGORY.EXTRA_TOPPING,
    size: null,
    status: row.status || 'active',
    price: changes.price !== undefined ? changes.price : row.price,
  };
}

/**
 * menu_recipes upsert(topping kind, 구성품 1개)에 넘길 페이로드.
 * size는 menu_recipes 관례상 '단일'(buildMenuRecipeRecord 기본값과 동일하게 명시).
 */
export function buildToppingRecipePatch(row, componentChanges = {}) {
  const base = row.component || {};
  // 식자재를 새로 고른 게 아니면 옛 구성품의 연결 키(이름으로 찾은 식자재)를 이때 함께 저장한다
  const productCode =
    componentChanges.productCode !== undefined
      ? componentChanges.productCode
      : base.productCode || row.linkedProductCode || base.productCode;
  const component = {
    productCode,
    ingredientName:
      componentChanges.ingredientName !== undefined
        ? componentChanges.ingredientName
        : base.ingredientName || '',
    quantity:
      componentChanges.quantity !== undefined ? componentChanges.quantity : (base.quantity ?? null),
    unit: componentChanges.unit !== undefined ? componentChanges.unit : base.unit || 'g',
  };
  // 식자재를 바꾸지 않고 저장(수량 수정 등)할 때 기존 단가를 버리면 제품코드 없는 구성품의
  // 원가가 사라진다. 새 식자재를 고른 경우엔 낡은 단가를 끌고 가지 않는다.
  if (componentChanges.productCode === undefined && base.unitPrice != null) {
    component.unitPrice = base.unitPrice;
  }
  if (componentChanges.productCode === undefined && base.note) {
    component.note = base.note;
  }
  return {
    menuCode: row.menuCode,
    menuName: row.menuName,
    category: MENU_CATEGORY.EXTRA_TOPPING,
    kind: 'topping',
    size: '단일',
    components: [component, ...asObjectArray(row.extraComponents)],
  };
}

/**
 * 식자재를 골랐을 때 구성품에 저장할 값. 제품코드가 없는 수동 식자재는 id 키(unitPriceMap과 같은
 * 키)로 연결해야 최신 단가를 따라간다. 단가는 저장하지 않는다 — 화면이 unitPriceMap에서 실시간 계산.
 */
export function toppingComponentChangesForIngredient(meta, unitPriceMap = new Map()) {
  const key = ingredientPriceKey(meta);
  const info = key && unitPriceMap instanceof Map ? unitPriceMap.get(key) : null;
  return {
    productCode: key || null,
    ingredientName: meta?.ingredientName || '',
    unit: info?.baseUnitType || meta?.baseUnitType || 'g',
  };
}
