/**
 * lib/ingredient/replacement-link-edit.js — 식자재 관리 › 대체 연결 탭의 읽기·수정.
 * 연결 기록(cost_ingredients의 replacedFrom/replacedBy)만 고치고 레시피는 바꾸지 않는다.
 */
import { getAll, hasStore, runTransaction } from '@/lib/db';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { emitPriceChange } from '@/lib/price/price-events';
import { planReplacementLinkChange, replacementCodeKey } from './replacement-links';

const USAGE_STORES = ['menu_recipes', 'cost_recipe_groups', 'cost_edge_dough'];

function readStore(name) {
  return hasStore(name) ? getAll(name) : Promise.resolve([]);
}

export function getReplacementLinkIngredients() {
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  return getAll('cost_ingredients');
}

/** 코드별 사용처 수 — 메뉴 레시피·세트/그룹·엣지/도우 */
export async function getIngredientUsageCounts() {
  const [menuRecipes, recipeGroups, edges] = await Promise.all(USAGE_STORES.map(readStore));
  const counts = new Map();
  const bump = (lines, field) => {
    const codes = new Set(
      (Array.isArray(lines) ? lines : []).map(line => replacementCodeKey(line?.productCode))
    );
    for (const code of codes) {
      if (!code) continue;
      if (!counts.has(code)) counts.set(code, { menuRecipe: 0, recipeGroup: 0, edge: 0 });
      counts.get(code)[field] += 1;
    }
  };
  for (const recipe of menuRecipes) bump(recipe.components, 'menuRecipe');
  for (const group of recipeGroups) bump(group.ingredients, 'recipeGroup');
  for (const edge of edges) bump(edge.components, 'edge');
  return counts;
}

export async function previewReplacementLinkChange(change) {
  const ingredients = await getReplacementLinkIngredients();
  return planReplacementLinkChange(ingredients, change, new Date().toISOString());
}

async function putIngredientRows(rows) {
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    const store = tx.objectStore('cost_ingredients');
    for (const row of rows) store.put(row);
  });
  emitPriceChange();
}

/** @returns {Promise<{ changes: object[], previousRows: object[] }>} previousRows는 실행취소용 */
export async function applyReplacementLinkChange(change) {
  await assertActiveAdmin('식자재 대체 연결 수정');
  const ingredients = await getReplacementLinkIngredients();
  const plan = planReplacementLinkChange(ingredients, change, new Date().toISOString());
  await putIngredientRows(plan.rows);
  return { changes: plan.changes, previousRows: plan.previousRows };
}

export async function restoreReplacementLinkRows(previousRows) {
  await assertActiveAdmin('식자재 대체 연결 수정 실행취소');
  await putIngredientRows(previousRows);
}
