/**
 * lib/cost/recipe-groups/store.js — cost_recipe_groups CRUD
 *
 * 레코드 구조:
 *   id                autoIncrement PK
 *   name              묶음 이름 (예: '피자L 공통', '피자LR 공통')
 *   description       설명 (선택)
 *   sizes             사용하는 사이즈 레이블 배열 (예: ['L', 'R'])
 *   defaultCategories 메뉴 레시피에서 선택 후보로 노출할 카테고리 배열
 *   ingredients       [{ productCode, ingredientName, quantities:{L,R,...}, unitType }]
 *   updatedAt         ISO string
 */

import { getAll, put, deleteById, hasStore } from '@/lib/db';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { normalizeCostBaseUnit } from '@/lib/cost/unit-policy';
import { isBlankGroupQuantity } from '@/lib/cost/recipe-groups/effective';

const STORE = 'cost_recipe_groups';

export async function getAllRecipeGroups() {
  if (!hasStore(STORE)) return [];
  const rows = await getAll(STORE);
  return rows.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
}

/**
 * 공통묶음 구성품의 잘못된 수량 칸. 빈 칸은 "그 사이즈에는 쓰지 않음"이라 정상이고(2026-12-16 결정),
 * 0·숫자가 아닌 값은 오류다(저장하면 그 묶음을 쓰는 메뉴 원가가 계산 불가). 모든 사이즈가 빈 줄도
 * 어디에도 쓰지 않는 줄이라 막는다. 음수는 차감(기본 구성 빼기)이라 정상이다.
 * @returns {string[]} "식자재명 (L)" · "식자재명 (모든 사이즈 빈 칸)" 목록
 */
export function findInvalidGroupQuantities(data) {
  const sizes = Array.isArray(data?.sizes) ? data.sizes.map(size => String(size ?? '').trim()) : [];
  const invalid = [];
  for (const line of Array.isArray(data?.ingredients) ? data.ingredients : []) {
    const name = String(line?.ingredientName || line?.productCode || '').trim();
    if (!name) continue;
    const quantities =
      line?.quantities && typeof line.quantities === 'object' ? line.quantities : {};
    const labels = sizes.length > 0 ? sizes : Object.keys(quantities);
    let used = 0;
    for (const label of labels) {
      const raw = quantities[label];
      if (isBlankGroupQuantity(raw)) continue;
      used += 1;
      const quantity = Number(raw);
      if (!Number.isFinite(quantity) || quantity === 0) invalid.push(`${name} (${label})`);
    }
    if (used === 0) invalid.push(`${name} (모든 사이즈 빈 칸)`);
  }
  return invalid;
}

export async function saveRecipeGroup(data) {
  await assertActiveAdmin('공통 레시피 그룹 저장');
  if (!hasStore(STORE)) throw new Error(`${STORE} store 없음`);
  const invalid = findInvalidGroupQuantities(data);
  if (invalid.length > 0) {
    throw new Error(
      `수량이 0이거나 숫자가 아닌 구성품(또는 모든 사이즈가 빈 줄)이 있어 저장할 수 없습니다: ${invalid.join(', ')} — 그 사이즈에 쓰지 않는 식자재면 수량 칸을 비워 두세요`
    );
  }
  const ingredients = Array.isArray(data.ingredients)
    ? data.ingredients.map(line => ({ ...line, unitType: normalizeCostBaseUnit(line?.unitType) }))
    : [];
  const record = { ...data, ingredients, updatedAt: new Date().toISOString() };
  if (record.id == null) delete record.id;
  return await put(STORE, record);
}

export async function deleteRecipeGroup(id) {
  await assertActiveAdmin('공통 레시피 그룹 삭제');
  if (!hasStore(STORE)) throw new Error(`${STORE} store 없음`);
  await deleteById(STORE, id);
}
