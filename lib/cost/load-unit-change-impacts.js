/**
 * lib/cost/load-unit-change-impacts.js — 기준 단위가 바뀌는 식자재의 사용처를 DB에서 읽어 찾는다 (정책 D10)
 * 순수 계산은 sync-base-quantity.js의 findUnitChangeImpacts.
 */
import { getAllMenuRecipes } from '@/lib/menu-recipes';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { getAllEdges } from '@/lib/cost/edge-dough';
import { findUnitChangeImpacts } from '@/lib/cost/sync-base-quantity';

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
