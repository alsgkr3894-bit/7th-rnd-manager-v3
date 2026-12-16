/**
 * lib/impact/ingredient-impact.js — 식자재 변경의 영향 메뉴 계산
 *
 * 주어진 식자재(productCode)가 사용된 레시피와 원가율 변화를 계산한다.
 * DB 쓰기 없이 read-only 계산만 한다.
 */
import { getAllMenuRecipes } from '@/lib/menu-recipes/store';
import { getAllMenuPrices } from '@/lib/cost/menu-price/store';
import { getAllMenuMaster } from '@/lib/menu-master';
import { hasStore } from '@/lib/db';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { calcUnitPrice } from '@/lib/cost/calc-unit-price';
import { componentCostIssue, effectiveComponentsRawCost } from '@/lib/cost/shared/effective-cost';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { buildAppliedRecipeGroupComponents } from '@/lib/cost/recipe-groups/effective';
import { normalizeSelectedRecipeGroupIds } from '@/lib/menu-recipes';
import { loadLatestUnitPriceMap, summarizeMenuEdge } from '@/lib/menu-master/recipe-summary';
import { UnitPriceMap } from '@/lib/recipe';
import { getAllEdges } from '@/lib/cost/edge-dough';
import { resolveMenuEdgeFamily } from '@/lib/menu-master/edge-family';
import {
  linkLegacyRecipeComponent,
  uniquePriceKeysByNameFromMap,
} from '@/lib/cost/shared/ingredient-price-key';

// 단가·수량이 빠진 구성품이 있으면 원가는 계산 불가(null)다 — 빠진 줄을 0원으로 더한 원가율을 내지 않는다.
function rawCostOrNull(components, unitPriceMap) {
  if (
    components.some(component =>
      componentCostIssue(component, unitPriceMap, { requirePositiveQuantity: true })
    )
  )
    return null;
  return effectiveComponentsRawCost(components, unitPriceMap);
}

function unitPriceFromPackage(priceWithTax, baseQuantity) {
  const price = asFiniteNumber(priceWithTax, null);
  const qty = asFiniteNumber(baseQuantity, null);
  return calcUnitPrice(price, qty);
}

function unitPriceMapWith(unitPriceMap, target, productCode, entry) {
  const map = new UnitPriceMap();
  let replaced = false;
  for (const [key, value] of unitPriceMap) {
    if (target && value === target) {
      map.set(key, entry);
      replaced = true;
    } else {
      map.set(key, value);
    }
  }
  if (!replaced) map.set(productCode, entry);
  return map;
}

function componentsUsing(components, map, entry, keysByName) {
  return asObjectArray(components).filter(c => {
    const code =
      asDisplayText(c?.productCode) ||
      asDisplayText(linkLegacyRecipeComponent(c, keysByName)?.productCode);
    return Boolean(code) && map.get(code) === entry;
  });
}

function emptyImpactResult({
  productCode,
  oldPackagePrice = null,
  newPackagePrice = null,
  oldUnit = null,
  newUnit = null,
} = {}) {
  return {
    affectedMenus: [],
    totalAffected: 0,
    productCode,
    oldPriceWithTax: oldPackagePrice,
    newPriceWithTax: newPackagePrice,
    oldUnitPrice: oldUnit,
    newUnitPrice: newUnit,
    priceDelta:
      newPackagePrice != null && oldPackagePrice != null ? newPackagePrice - oldPackagePrice : null,
    priceDeltaPct:
      oldPackagePrice && oldPackagePrice > 0 && newPackagePrice != null
        ? ((newPackagePrice - oldPackagePrice) / oldPackagePrice) * 100
        : null,
    unitPriceDelta: newUnit != null && oldUnit != null ? newUnit - oldUnit : null,
    unitPriceDeltaPct:
      oldUnit && oldUnit > 0 && newUnit != null ? ((newUnit - oldUnit) / oldUnit) * 100 : null,
  };
}

/** 단가 변경 시 영향받는 메뉴 계산
 *
 * @param {string} productCode - 변경 식자재 제품코드
 * @param {number|null} oldPriceWithTax - 이전 포장가 (부가세포함)
 * @param {number|null} newPriceWithTax - 새 포장가 (부가세포함)
 * @param {{ oldBaseQuantity?: number|null, newBaseQuantity?: number|null }} [options]
 * @returns {Promise<ImpactResult>}
 */
export async function computeIngredientPriceImpact(
  productCode,
  oldPriceWithTax,
  newPriceWithTax,
  options = {}
) {
  const oldPackagePrice = asFiniteNumber(oldPriceWithTax, null);
  const newPackagePrice = asFiniteNumber(newPriceWithTax, null);
  const oldUnit = unitPriceFromPackage(oldPackagePrice, options.oldBaseQuantity);
  const newUnit = unitPriceFromPackage(newPackagePrice, options.newBaseQuantity);

  if (!productCode) {
    return emptyImpactResult({ productCode, oldPackagePrice, newPackagePrice, oldUnit, newUnit });
  }

  if (oldUnit == null || newUnit == null) {
    return emptyImpactResult({ productCode, oldPackagePrice, newPackagePrice, oldUnit, newUnit });
  }

  const [allRecipes, allPrices, allMenus, unitPriceMap, recipeGroups, edges] = await Promise.all([
    hasStore('menu_recipes') ? getAllMenuRecipes().catch(() => []) : Promise.resolve([]),
    hasStore('cost_selling_prices') ? getAllMenuPrices().catch(() => []) : Promise.resolve([]),
    hasStore('menu_master') ? getAllMenuMaster().catch(() => []) : Promise.resolve([]),
    // 바뀌지 않는 재료는 원가 화면과 같은 최신 단가로 계산한다.
    loadLatestUnitPriceMap().catch(() => new Map()),
    hasStore('cost_recipe_groups') ? getAllRecipeGroups().catch(() => []) : Promise.resolve([]),
    hasStore('cost_edge_dough') ? getAllEdges().catch(() => []) : Promise.resolve([]),
  ]);

  const target = unitPriceMap.get(productCode);
  const oldEntry = { ...(target || {}), unitPrice: oldUnit };
  const newEntry = { ...(target || {}), unitPrice: newUnit };
  const oldMap = unitPriceMapWith(unitPriceMap, target, productCode, oldEntry);
  const newMap = unitPriceMapWith(unitPriceMap, target, productCode, newEntry);
  const keysByName = uniquePriceKeysByNameFromMap(oldMap);

  // 메뉴코드 → 판매가 매핑
  const priceMap = new Map();
  asObjectArray(allPrices).forEach(p => {
    if (p.menuCode)
      priceMap.set(
        p.menuCode,
        asFiniteNumber(p.price, null) ?? asFiniteNumber(p.sellingPrice, null)
      );
  });

  const menuByCode = new Map();
  asObjectArray(allMenus).forEach(m => {
    if (m.menuCode) menuByCode.set(m.menuCode, m);
  });

  // 이 productCode를 사용하는 레시피 찾기
  const affected = [];

  for (const recipe of asObjectArray(allRecipes)) {
    const menuCode = recipe.menuCode;
    if (!menuCode) continue;
    const menu = menuByCode.get(menuCode);
    if (menu?.status === 'discontinued') continue;

    // 직접 구성품 + 이 메뉴에 적용된 공통묶음
    const allComponents = [
      ...asObjectArray(recipe.components),
      ...buildAppliedRecipeGroupComponents(
        menu || recipe,
        recipeGroups,
        normalizeSelectedRecipeGroupIds(recipe.selectedRecipeGroupIds)
      ),
    ];
    const components = componentsUsing(allComponents, oldMap, oldEntry, keysByName);
    if (components.length === 0) continue;

    const sellingPrice = priceMap.get(menuCode);
    const menuName = menu?.menuName || menuCode;

    const oldTotalCost = rawCostOrNull(allComponents, oldMap);
    const newTotalCost = rawCostOrNull(allComponents, newMap);

    const oldCostRate =
      sellingPrice && sellingPrice > 0 && oldTotalCost != null
        ? (oldTotalCost / sellingPrice) * 100
        : null;
    const newCostRate =
      sellingPrice && sellingPrice > 0 && newTotalCost != null
        ? (newTotalCost / sellingPrice) * 100
        : null;

    const delta = oldCostRate != null && newCostRate != null ? newCostRate - oldCostRate : null;

    affected.push({
      menuCode,
      menuName,
      componentCount: components.length,
      oldCostRate,
      newCostRate,
      delta,
      sellingPrice,
    });
  }

  const counted = new Set(affected.map(a => a.menuCode));
  for (const menu of asObjectArray(allMenus)) {
    const menuCode = menu.menuCode;
    if (!menuCode || counted.has(menuCode) || menu.status === 'discontinued') continue;
    const family = resolveMenuEdgeFamily(menu);
    if (!family?.costEdgeType) continue;
    const size = menu.size === 'L' || menu.size === 'R' ? menu.size : 'L';
    const usedEdges = asObjectArray(edges).filter(
      e => e.edgeType === family.costEdgeType && e.size === size
    );
    const componentCount = usedEdges.reduce(
      (sum, e) => sum + componentsUsing(e.components, oldMap, oldEntry, keysByName).length,
      0
    );
    if (componentCount === 0) continue;
    const oldTotalCost = summarizeMenuEdge(menu, edges, oldMap)?.totalCost ?? null;
    const newTotalCost = summarizeMenuEdge(menu, edges, newMap)?.totalCost ?? null;
    const sellingPrice = priceMap.get(menuCode) ?? asFiniteNumber(menu.price, null);
    const oldCostRate =
      sellingPrice && sellingPrice > 0 && oldTotalCost != null
        ? (oldTotalCost / sellingPrice) * 100
        : null;
    const newCostRate =
      sellingPrice && sellingPrice > 0 && newTotalCost != null
        ? (newTotalCost / sellingPrice) * 100
        : null;
    affected.push({
      menuCode,
      menuName: menu.menuName || menuCode,
      componentCount,
      oldCostRate,
      newCostRate,
      delta: oldCostRate != null && newCostRate != null ? newCostRate - oldCostRate : null,
      sellingPrice,
    });
  }

  // 원가율 변화 크기 기준 정렬
  affected.sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0));

  return {
    affectedMenus: affected,
    totalAffected: affected.length,
    productCode,
    oldPriceWithTax: oldPackagePrice,
    newPriceWithTax: newPackagePrice,
    oldUnitPrice: oldUnit,
    newUnitPrice: newUnit,
    priceDelta:
      newPackagePrice != null && oldPackagePrice != null ? newPackagePrice - oldPackagePrice : null,
    priceDeltaPct:
      oldPackagePrice && oldPackagePrice > 0 && newPackagePrice != null
        ? ((newPackagePrice - oldPackagePrice) / oldPackagePrice) * 100
        : null,
    unitPriceDelta: newUnit != null && oldUnit != null ? newUnit - oldUnit : null,
    unitPriceDeltaPct:
      oldUnit && oldUnit > 0 && newUnit != null ? ((newUnit - oldUnit) / oldUnit) * 100 : null,
  };
}

/**
 * 원산지/알레르기 변경 시 영향 메뉴 계산 (간소화 버전)
 * — 해당 식자재가 포함된 레시피 메뉴 목록 반환
 */
export async function computeIngredientLinkImpact(productCode) {
  if (!productCode) return { affectedMenus: [], totalAffected: 0 };

  const allRecipes = hasStore('menu_recipes') ? await getAllMenuRecipes().catch(() => []) : [];
  const allMenus = hasStore('menu_master') ? await getAllMenuMaster().catch(() => []) : [];

  const menuNameMap = new Map();
  asObjectArray(allMenus).forEach(m => {
    if (m.menuCode) menuNameMap.set(m.menuCode, m.menuName);
  });

  const affected = [];
  for (const recipe of asObjectArray(allRecipes)) {
    const hasIngredient = asObjectArray(recipe.components).some(c => c.productCode === productCode);
    if (!hasIngredient) continue;
    const menuCode = recipe.menuCode;
    if (!menuCode) continue;
    affected.push({ menuCode, menuName: menuNameMap.get(menuCode) || menuCode });
  }

  return { affectedMenus: affected, totalAffected: affected.length };
}
