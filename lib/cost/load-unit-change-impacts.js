/**
 * lib/cost/load-unit-change-impacts.js — 기준 단위가 바뀌는 식자재의 사용처를 DB에서 읽어 찾는다 (정책 D10)
 * 순수 계산은 sync-base-quantity.js의 findUnitChangeImpacts.
 */
import { getAllMenuRecipes } from '@/lib/menu-recipes';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { getAllEdges } from '@/lib/cost/edge-dough';
import { findUnitChangeImpacts } from '@/lib/cost/sync-base-quantity';
import { getAllIngredients } from '@/lib/ingredient';
import { buildCurrentPriceRowMap } from '@/lib/price/price-lookup';
import { buildUnitPriceMap } from '@/lib/recipe';
import { getAllMenuMaster } from '@/lib/menu-master';
import {
  buildFlaggedIngredientMap,
  buildMenuRecipeSummaryMap,
  loadMenuRecipeMaps,
} from '@/lib/menu-master/recipe-summary';

/** @returns {Promise<null | ReturnType<typeof findUnitChangeImpacts>>} 단위가 바뀌는 항목이 없으면 null */
export async function loadUnitChangeImpacts(changes) {
  if (!changes.some(change => change.oldUnit && change.oldUnit !== change.unit)) return null;
  const [recipes, recipeGroups, edges] = await Promise.all([
    getAllMenuRecipes(),
    getAllRecipeGroups(),
    getAllEdges(),
  ]);
  return findUnitChangeImpacts(changes, { recipes, recipeGroups, edges });
}

/**
 * 기준수량을 바꾸면 원가가 달라지는 메뉴 — 지금 값과 바꾼 값으로 원가 요약을 각각 만들어 비교한다.
 * @returns {Promise<Array<{ menuCode, menuName, size, beforeCost, afterCost, beforeRate, afterRate }>>}
 */
export async function loadBaseQuantityMenuImpacts(changes) {
  if (!Array.isArray(changes) || changes.length === 0) return [];
  const [menus, recipeMaps, ingredients, priceRowMap, recipeGroups, edges] = await Promise.all([
    getAllMenuMaster(),
    loadMenuRecipeMaps(),
    getAllIngredients(),
    buildCurrentPriceRowMap(),
    getAllRecipeGroups(),
    getAllEdges(),
  ]);
  const changeById = new Map(changes.map(change => [change.id, change]));
  const nextIngredients = ingredients.map(ing => {
    const change = changeById.get(ing.id);
    return change ? { ...ing, baseQuantity: change.newQty, baseUnitType: change.unit } : ing;
  });
  const summarize = list =>
    buildMenuRecipeSummaryMap(menus, recipeMaps, buildUnitPriceMap(list, priceRowMap), {
      recipeGroups,
      edges,
      ingredients: list,
      flaggedIngredients: buildFlaggedIngredientMap(list),
    });
  const before = summarize(ingredients);
  const after = summarize(nextIngredients);
  return menus
    .filter(menu => menu?.menuCode && menu.status !== 'discontinued')
    .map(menu => {
      const b = before.get(menu.menuCode);
      const a = after.get(menu.menuCode);
      return {
        menuCode: menu.menuCode,
        menuName: menu.menuName || menu.menuCode,
        size: menu.size || '',
        beforeCost: b?.totalCost ?? null,
        afterCost: a?.totalCost ?? null,
        beforeRate: b?.costRate ?? null,
        afterRate: a?.costRate ?? null,
      };
    })
    .filter(item => item.beforeCost !== item.afterCost || item.beforeRate !== item.afterRate);
}
