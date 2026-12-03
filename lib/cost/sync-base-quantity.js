/**
 * lib/cost/sync-base-quantity.js — 제때 단가 파일 수량 → 식자재 기준수량 동기화
 *
 * 분리 원칙:
 *   - buildSyncPlan : 순수 함수 (DB 접근 없음, 테스트 가능)
 *   - applySyncPlan : DB 기록 함수 (cost_ingredients.baseQuantity 만 덮어씀)
 *
 * 매칭 기준: price_rows.productCode ↔ cost_ingredients.productCode
 *             (trim + 소문자 정규화, 대소문자·앞뒤공백 무시)
 *
 * 스킵 조건 (buildSyncPlan):
 *   - price row의 quantity가 null / 0 / 음수 / NaN
 *   - price row의 salesUnit을 g/개 기준으로 환산할 수 없는 경우
 *   - 매칭되는 ingredient가 없는 price row
 *   - 이미 동일한 값인 경우 (unchanged 로 집계)
 */

import { getById, bulkPut, hasStore } from '@/lib/db';
import { normalizePurchaseQuantity } from '@/lib/cost/unit-policy';
import { assertActiveAdmin } from '@/lib/auth/guard';

// ── 내부 헬퍼 ────────────────────────────────────────────────

/** productCode 정규화: trim + 소문자. 매칭 키 생성용. */
function normalizeCode(s) {
  return (s == null ? '' : String(s)).trim().toLowerCase();
}

/**
 * 수량 값을 파싱. 유효하지 않으면 null 반환.
 * - null / undefined / '' / NaN → null
 * - 0 이하 → null (포장단위가 0인 것은 의미 없음)
 *
 * @param {*} raw
 * @returns {number|null}
 */
function parseQty(raw) {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim());
  if (!isFinite(n) || isNaN(n) || n <= 0) return null;
  return n;
}

// ── 공개 API ─────────────────────────────────────────────────

/**
 * 제때 단가 파일 rows와 cost_ingredients 목록을 비교해 동기화 계획을 반환.
 * 순수 함수 — DB 접근 없음.
 *
 * @param {Array<{
 *   productCode: string,
 *   quantity:    number|null,
 *   salesUnit?:  string,
 *   productName?: string,
 * }>} priceRows  - getPriceRowsByFileId() 결과
 *
 * @param {Array<{
 *   id:            number,
 *   productCode:   string,
 *   ingredientName?: string,
 *   baseQuantity?: number|null,
 *   baseUnitType?: string,
 * }>} ingredients - getAllIngredients() 결과 (cost_ingredients)
 *
 * @returns {{
 *   changes:   { id: number, productCode: string, name: string,
 *                oldQty: number|null, newQty: number, unit: string }[],
 *   unchanged: number,
 *   unmatched: number,
 *   unsupported: number,
 * }}
 */
export function buildSyncPlan(priceRows, ingredients) {
  if (!Array.isArray(priceRows)) priceRows = [];
  if (!Array.isArray(ingredients)) ingredients = [];

  // cost_ingredients를 정규화 코드 → record 맵으로 인덱싱
  const ingMap = new Map();
  for (const ing of ingredients) {
    if (!ing.productCode) continue;
    ingMap.set(normalizeCode(ing.productCode), ing);
  }

  const changes = [];
  let unchanged = 0;
  let unmatched = 0;
  let unsupported = 0;

  for (const row of priceRows) {
    const sourceQty = parseQty(row.quantity);
    if (sourceQty === null) continue; // 수량 없음 → 스킵

    const key = normalizeCode(row.productCode);
    const ing = ingMap.get(key);
    if (!ing) {
      unmatched++;
      continue;
    }

    const normalized = normalizePurchaseQuantity(
      sourceQty,
      row.salesUnit || ing.baseUnitType || 'g'
    );
    if (!normalized) {
      unsupported++;
      continue;
    }

    const oldQty = ing.baseQuantity ?? null;
    const newQty = normalized.quantity;
    const unit = normalized.unit;

    // 이미 동일하면 unchanged
    if (oldQty === newQty && ing.baseUnitType === unit) {
      unchanged++;
      continue;
    }

    changes.push({
      id: ing.id,
      productCode: ing.productCode || row.productCode,
      name: ing.ingredientName || row.productName || ing.productCode || row.productCode,
      oldQty,
      newQty,
      unit,
      oldUnit: ing.baseUnitType || null,
    });
  }

  return { changes, unchanged, unmatched, unsupported };
}

function usageLabel(...parts) {
  return parts
    .map(part => (part == null ? '' : String(part).trim()))
    .filter(Boolean)
    .join(' ');
}

/**
 * 기준 단위(g↔개)가 바뀌는 식자재를 쓰는 레시피·공통묶음·엣지를 찾는다 (정책 D10).
 * 단위가 바뀌면 레시피 줄의 수량(예: 100g)이 그대로 "100개"로 읽혀 원가가 크게 틀어질 수 있어,
 * 적용 전에 어디에 쓰이는지 보여 주려는 용도다. 순수 함수 — DB 접근 없음.
 *
 * @returns {{ unitChangeCount: number, items: { id, productCode, name, oldUnit, newUnit, usages: string[] }[] }}
 *   items: 단위가 바뀌고 어딘가에서 쓰이는 식자재만(사용처가 없으면 unitChangeCount에만 센다)
 */
export function findUnitChangeImpacts(
  changes,
  { recipes = [], recipeGroups = [], edges = [] } = {}
) {
  const unitChanges = (Array.isArray(changes) ? changes : []).filter(
    change => change.oldUnit && change.oldUnit !== change.unit
  );
  const usageByCode = new Map(unitChanges.map(change => [normalizeCode(change.productCode), []]));
  const note = (components, label) => {
    const seen = new Set();
    for (const component of Array.isArray(components) ? components : []) {
      const key = normalizeCode(component?.productCode);
      if (!usageByCode.has(key) || seen.has(key)) continue;
      seen.add(key);
      usageByCode.get(key).push(label);
    }
  };
  for (const recipe of Array.isArray(recipes) ? recipes : []) {
    note(
      recipe?.components,
      `레시피 ${usageLabel(recipe?.menuName, recipe?.size) || recipe?.menuCode || ''}`
    );
  }
  for (const group of Array.isArray(recipeGroups) ? recipeGroups : []) {
    note(group?.ingredients, `공통묶음 ${usageLabel(group?.name)}`);
  }
  for (const edge of Array.isArray(edges) ? edges : []) {
    note(edge?.components, `엣지 ${usageLabel(edge?.edgeType, edge?.edgeCode, edge?.size)}`);
  }

  const items = unitChanges
    .map(change => ({
      id: change.id,
      productCode: change.productCode,
      name: change.name,
      oldUnit: change.oldUnit,
      newUnit: change.unit,
      usages: usageByCode.get(normalizeCode(change.productCode)) || [],
    }))
    .filter(item => item.usages.length > 0);
  return { unitChangeCount: unitChanges.length, items };
}

/**
 * buildSyncPlan().changes 배열을 cost_ingredients에 적용.
 * baseQuantity 필드만 덮어쓰고 updatedAt을 갱신한다. 다른 필드는 보존.
 *
 * @param {{ id: number }[]} changes - buildSyncPlan의 changes 배열
 * @returns {Promise<number>} 실제로 적용된 레코드 수
 */
export async function applySyncPlan(changes) {
  if (!Array.isArray(changes) || changes.length === 0) return 0;
  await assertActiveAdmin('제때 수량 기준수량 동기화');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');

  const now = new Date().toISOString();

  // 현재 레코드를 병렬 조회 (혹시 사이에 변경된 경우 대비)
  const existing = await Promise.all(changes.map(c => getById('cost_ingredients', c.id)));

  const records = [];
  for (let i = 0; i < changes.length; i++) {
    const rec = existing[i];
    if (!rec) continue; // 조회 중 삭제된 레코드는 스킵
    records.push({
      ...rec,
      baseQuantity: changes[i].newQty,
      baseUnitType: changes[i].unit,
      updatedAt: now,
    });
  }

  if (records.length === 0) return 0;
  await bulkPut('cost_ingredients', records);
  return records.length;
}
