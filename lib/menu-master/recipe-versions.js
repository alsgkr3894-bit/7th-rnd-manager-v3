/**
 * lib/menu-master/recipe-versions.js — 레시피 저장 시점 스냅샷 이력 (menu_recipe_versions).
 *
 * 레시피를 저장할 때마다 그 시점의 구성품·공통원가묶음·원가·원가율을 스냅샷으로
 * 하나씩 쌓는다(append-only — 복구 목록 정리 때만 deleteRecipeVersionsForMenu로 지운다). 최신 스냅샷이 곧 현재 저장된 레시피와
 * 같은 내용이므로, "현재 vs 과거 특정 시점"을 비교하는 용도로 쓴다.
 *
 * lib/menu-recipes/store.js(canonical 레시피)와 별개 store다 — 저 store는
 * "지금" 하나만 갖고, 여기는 "지금까지" 전부를 쌓는다.
 */
import { getAll, getByIndex, runTransaction, hasStore } from '@/lib/db';
import { getActiveBrandId } from '@/lib/active-brand';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { getAllMenuMaster } from './store';
import { getAllMenuRecipes, upsertMenuRecipe } from '@/lib/menu-recipes';
import { recipeStoreKindForCategory } from '@/lib/recipe-master/sync';
import { componentSubtotal } from '@/lib/cost/shared/calc';

export const RECIPE_VERSIONS_STORE = 'menu_recipe_versions';
const RECIPE_GROUPS_STORE = 'cost_recipe_groups';
const INGREDIENTS_STORE = 'cost_ingredients';

// 오래 방치된 메뉴가 무한정 쌓이지 않도록 메뉴당 보관 개수를 제한한다.
const MAX_VERSIONS_PER_MENU = 100;

function text(value) {
  return String(value ?? '').trim();
}

function codeKey(value) {
  return text(value).toUpperCase();
}

function snapshotGroupLines(lines) {
  return (Array.isArray(lines) ? lines : []).map(line => ({
    productCode: text(line?.productCode) || null,
    ingredientName: text(line?.ingredientName),
    quantities:
      line?.quantities && typeof line.quantities === 'object' ? { ...line.quantities } : null,
    unitType: text(line?.unitType) || null,
  }));
}

async function snapshotSelectedRecipeGroups(groupIds) {
  if (groupIds.length === 0 || !hasStore(RECIPE_GROUPS_STORE)) return [];
  const groups = await getAll(RECIPE_GROUPS_STORE);
  return groupIds
    .map(id => groups.find(group => text(group?.id) === id))
    .filter(Boolean)
    .map(group => ({
      id: text(group.id),
      name: text(group.name),
      ingredients: snapshotGroupLines(group.ingredients),
    }));
}

function finiteOrNull(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function safeComponents(components) {
  return (Array.isArray(components) ? components : []).map(c => ({
    ingredientName: text(c?.ingredientName),
    productCode: text(c?.productCode) || null,
    quantity: finiteOrNull(c?.quantity),
    unit: text(c?.unit) || null,
    unitPrice: finiteOrNull(c?.unitPrice),
    ...(text(c?.note) ? { note: text(c?.note) } : {}),
  }));
}

/**
 * 레시피 저장 직후 호출 — 그 시점 상태를 스냅샷으로 한 행 추가한다.
 * 실패해도 레시피 저장 자체를 막으면 안 되므로 호출부에서 실패를 삼킨다(부수 기록).
 */
export async function saveRecipeVersionSnapshot(snapshot) {
  if (!hasStore(RECIPE_VERSIONS_STORE)) return null;
  const menuCode = text(snapshot?.menuCode);
  if (!menuCode) return null;
  const selectedRecipeGroupIds = Array.isArray(snapshot?.selectedRecipeGroupIds)
    ? snapshot.selectedRecipeGroupIds.map(text).filter(Boolean)
    : [];

  const record = {
    brandId: getActiveBrandId(),
    menuCode,
    menuName: text(snapshot?.menuName),
    size: text(snapshot?.size) || '단일',
    components: safeComponents(snapshot?.components),
    selectedRecipeGroupIds,
    recipeGroupSnapshots: await snapshotSelectedRecipeGroups(selectedRecipeGroupIds),
    totalCost: Number.isFinite(Number(snapshot?.totalCost)) ? Number(snapshot.totalCost) : null,
    costRate: Number.isFinite(Number(snapshot?.costRate)) ? Number(snapshot.costRate) : null,
    sellingPrice: Number.isFinite(Number(snapshot?.sellingPrice))
      ? Number(snapshot.sellingPrice)
      : null,
    at: new Date().toISOString(),
  };

  await runTransaction([RECIPE_VERSIONS_STORE], 'readwrite', tx => {
    tx.objectStore(RECIPE_VERSIONS_STORE).add(record);
  });

  await pruneOldVersions(menuCode);
  return record;
}

async function pruneOldVersions(menuCode) {
  const rows = await getRecipeVersionsForMenu(menuCode);
  if (rows.length <= MAX_VERSIONS_PER_MENU) return;
  const toDelete = rows.slice(MAX_VERSIONS_PER_MENU).map(r => r.id);
  if (toDelete.length === 0) return;
  await runTransaction([RECIPE_VERSIONS_STORE], 'readwrite', tx => {
    const store = tx.objectStore(RECIPE_VERSIONS_STORE);
    for (const id of toDelete) store.delete(id);
  });
}

/**
 * 메뉴코드 기준 스냅샷 목록, 최신순.
 *
 * getAll로 전체 스토어를 훑지 않고 menuCode 인덱스로 바로 조회한다(메뉴가 많아지면
 * 전체 스캔 비용이 커짐). 멀티브랜드 도입 전에 쌓인 레거시 행은 brandId가 없으므로
 * 그대로 보존하고, brandId가 있는 행은 현재 활성 브랜드와 같은 것만 남긴다 —
 * 그렇지 않으면 다른 브랜드의 이력이 이 메뉴의 변경 이력에 섞여 보인다.
 */
export async function getRecipeVersionsForMenu(menuCode) {
  if (!hasStore(RECIPE_VERSIONS_STORE)) return [];
  const code = text(menuCode);
  if (!code) return [];
  const activeBrandId = getActiveBrandId();
  const rows = await getByIndex(RECIPE_VERSIONS_STORE, 'menuCode', code);
  return rows
    .filter(r => r.brandId == null || r.brandId === activeBrandId)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function componentKey(c) {
  return c.productCode || c.ingredientName;
}

// 같은 식자재가 여러 줄(예: 랜치소스 60g + 20g)이면 코드 하나로 묶으면 마지막 줄만 남는다 —
// 코드별로 줄 목록을 모아 같은 순번끼리 비교한다.
function linesByKey(lines, keyOf) {
  const grouped = new Map();
  for (const line of lines) {
    const key = keyOf(line);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(line);
  }
  return grouped;
}

/**
 * 두 스냅샷(또는 스냅샷 형태 객체)의 구성품 차이를 계산한다.
 * @returns {{ added: [], removed: [], changed: [{key,label,line,before,after}], costDelta: number|null }}
 */
export function diffRecipeVersions(before, after) {
  const beforeLines = linesByKey(safeComponents(before?.components), componentKey);
  const afterLines = linesByKey(safeComponents(after?.components), componentKey);

  const added = [];
  const removed = [];
  const changed = [];

  for (const [key, afterGroup] of afterLines) {
    const beforeGroup = beforeLines.get(key) || [];
    const repeated = Math.max(beforeGroup.length, afterGroup.length) > 1;
    afterGroup.forEach((afterC, index) => {
      const beforeC = beforeGroup[index];
      if (!beforeC) {
        added.push(afterC);
        return;
      }
      const quantityChanged = beforeC.quantity !== afterC.quantity;
      const priceChanged = beforeC.unitPrice !== afterC.unitPrice;
      if (!quantityChanged && !priceChanged) return;
      const subtotalBefore = componentSubtotal(beforeC);
      const subtotalAfter = componentSubtotal(afterC);
      const name = afterC.ingredientName || key;
      changed.push({
        key: repeated ? `${key}#${index + 1}` : key,
        label: repeated ? `${name} (${index + 1}번째 줄)` : name,
        line: index + 1,
        before: { quantity: beforeC.quantity, unitPrice: beforeC.unitPrice },
        after: { quantity: afterC.quantity, unitPrice: afterC.unitPrice },
        quantityChanged,
        priceChanged,
        subtotalBefore,
        subtotalAfter,
        subtotalDelta: subtotalAfter - subtotalBefore,
      });
    });
  }
  for (const [key, beforeGroup] of beforeLines) {
    const afterCount = (afterLines.get(key) || []).length;
    removed.push(...beforeGroup.slice(afterCount));
  }

  const beforeCost = Number.isFinite(Number(before?.totalCost)) ? Number(before.totalCost) : null;
  const afterCost = Number.isFinite(Number(after?.totalCost)) ? Number(after.totalCost) : null;
  const costDelta = beforeCost != null && afterCost != null ? afterCost - beforeCost : null;

  const beforeCostRate = Number.isFinite(Number(before?.costRate)) ? Number(before.costRate) : null;
  const afterCostRate = Number.isFinite(Number(after?.costRate)) ? Number(after.costRate) : null;
  const costRateDelta =
    beforeCostRate != null && afterCostRate != null ? afterCostRate - beforeCostRate : null;

  return {
    added,
    removed,
    changed,
    costDelta,
    beforeCost,
    afterCost,
    beforeCostRate,
    afterCostRate,
    costRateDelta,
  };
}

/**
 * "고아" 스냅샷을 찾는다 — 메뉴코드 변경 캐스케이드 도중 구성품이 덮어써져 사라진
 * 레시피(수정 전 이 파일의 버그)처럼, 과거 스냅샷엔 구성품이 있는데 현재 저장된
 * 레시피는 비어 있는 메뉴. 메뉴마스터에서 아예 사라진 menuCode의 스냅샷도 포함한다
 * (코드가 여러 번 바뀌어 최종적으로 어느 메뉴와도 안 이어지는 경우).
 *
 * @returns {Promise<Array<{menuCode, menuName, lastGoodVersion, currentComponentCount}>>}
 */
export async function findOrphanRecipeVersions() {
  if (!hasStore(RECIPE_VERSIONS_STORE)) return [];

  const [versions, menus, recipes] = await Promise.all([
    getAll(RECIPE_VERSIONS_STORE),
    getAllMenuMaster(),
    getAllMenuRecipes(),
  ]);

  const activeBrandId = getActiveBrandId();
  const menuCodeSet = new Set(menus.map(m => text(m?.menuCode)).filter(Boolean));
  const recipeComponentCountByCode = new Map(
    recipes.map(r => [text(r?.menuCode), (r?.components || []).length])
  );

  const latestByCode = new Map();
  for (const v of versions) {
    if (v.brandId != null && v.brandId !== activeBrandId) continue;
    const code = text(v.menuCode);
    if (!code || (v.components || []).length === 0) continue;
    const current = latestByCode.get(code);
    if (!current || String(v.at) > String(current.at)) latestByCode.set(code, v);
  }

  const orphans = [];
  for (const [code, lastGoodVersion] of latestByCode) {
    const stillLinkedToMenu = menuCodeSet.has(code);
    const currentComponentCount = recipeComponentCountByCode.get(code) ?? 0;
    if (!stillLinkedToMenu || currentComponentCount === 0) {
      orphans.push({
        menuCode: code,
        menuName: lastGoodVersion.menuName,
        lastGoodVersion,
        currentComponentCount,
        menuExists: stillLinkedToMenu,
      });
    }
  }
  return orphans.sort((a, b) =>
    String(b.lastGoodVersion.at).localeCompare(String(a.lastGoodVersion.at))
  );
}

/**
 * 복구 목록에서 치우기 — 이 메뉴코드의 이력 스냅샷을 지운다(현재 브랜드 것만).
 * 메뉴가 이미 사라져 복구할 수 없는 이력이나 더 이상 필요 없는 이력을 정리하는 용도다.
 * 현재 레시피·메뉴마스터는 건드리지 않는다.
 * @returns {Promise<{ menuCode: string, deletedCount: number }>}
 */
export async function deleteRecipeVersionsForMenu(menuCode) {
  await assertActiveAdmin('레시피 이력 삭제');
  const code = text(menuCode);
  if (!code) throw new Error('menuCode가 없습니다');
  if (!hasStore(RECIPE_VERSIONS_STORE)) return { menuCode: code, deletedCount: 0 };
  const rows = await getRecipeVersionsForMenu(code);
  if (rows.length === 0) return { menuCode: code, deletedCount: 0 };
  await runTransaction([RECIPE_VERSIONS_STORE], 'readwrite', tx => {
    const store = tx.objectStore(RECIPE_VERSIONS_STORE);
    for (const row of rows) store.delete(row.id);
  });
  return { menuCode: code, deletedCount: rows.length };
}

function ingredientRowsByCode(ingredients) {
  const rowsByCode = new Map();
  for (const row of Array.isArray(ingredients) ? ingredients : []) {
    const code = codeKey(row?.productCode);
    if (!code) continue;
    if (!rowsByCode.has(code)) rowsByCode.set(code, []);
    rowsByCode.get(code).push(row);
  }
  const byCode = new Map();
  for (const [code, rows] of rowsByCode) {
    byCode.set(
      code,
      rows.find(r => text(r?.replacedByProductCode)) ||
        rows.find(r => r?.discontinued !== true && r?.excluded !== true) ||
        rows[0]
    );
  }
  return byCode;
}

// 식자재 대체(구 → 신)는 현재 레시피만 바꾸고 이력은 그대로 둔다 — 복구할 때 대체 연결을 따라가
// 지금 쓰는 코드로 바꾼다(이력 자체는 고치지 않는다).
function resolveReplacement(productCode, byCode) {
  const startKey = codeKey(productCode);
  const seen = new Set([startKey]);
  let row = byCode.get(startKey) || null;
  let code = text(productCode);
  while (row && text(row.replacedByProductCode)) {
    const nextKey = codeKey(row.replacedByProductCode);
    if (seen.has(nextKey)) {
      throw new Error(`식자재 대체 연결이 순환합니다 (${text(productCode)}) — 복구할 수 없습니다`);
    }
    seen.add(nextKey);
    code = text(row.replacedByProductCode);
    row = byCode.get(nextKey) || null;
  }
  return { code: row ? text(row.productCode) : code, row };
}

function ingredientDisplayName(row) {
  return text(row?.ingredientName) || text(row?.displayName) || text(row?.productName);
}

function mapLinesThroughReplacements(lines, byCode) {
  const substitutions = [];
  const discontinued = [];
  const mapped = (Array.isArray(lines) ? lines : []).map((line, index) => {
    if (!text(line?.productCode)) return line;
    const { code, row } = resolveReplacement(line.productCode, byCode);
    let next = line;
    if (codeKey(code) !== codeKey(line.productCode)) {
      const toName = ingredientDisplayName(row);
      substitutions.push({
        line: index + 1,
        fromCode: text(line.productCode),
        fromName: text(line.ingredientName),
        toCode: code,
        toName: toName || null,
        targetMissing: !row,
      });
      next = { ...line, productCode: code, ingredientName: toName || line.ingredientName };
    }
    if (row && (row.discontinued === true || row.excluded === true)) {
      discontinued.push({
        line: index + 1,
        productCode: text(row.productCode),
        ingredientName: ingredientDisplayName(row) || text(line.ingredientName),
      });
    }
    return next;
  });
  return { lines: mapped, substitutions, discontinued };
}

function formatGroupQuantities(line) {
  const quantities = line?.quantities && typeof line.quantities === 'object' ? line.quantities : {};
  const parts = Object.keys(quantities)
    .sort()
    .map(size => `${size} ${quantities[size] ?? '-'}`);
  const unit = text(line?.unitType);
  return (parts.length ? parts.join(' · ') : '수량 없음') + (unit ? ` ${unit}` : '');
}

function groupLineKey(line) {
  return codeKey(line?.productCode) || text(line?.ingredientName);
}

function diffGroupLines(recordedLines, currentLines) {
  const recorded = linesByKey(snapshotGroupLines(recordedLines), groupLineKey);
  const current = linesByKey(snapshotGroupLines(currentLines), groupLineKey);
  const differences = [];
  for (const [key, currentGroup] of current) {
    const recordedGroup = recorded.get(key) || [];
    currentGroup.forEach((line, index) => {
      const before = recordedGroup[index];
      const name = line.ingredientName || line.productCode || key;
      if (!before) {
        differences.push({
          kind: 'added',
          ingredientName: name,
          after: formatGroupQuantities(line),
        });
        return;
      }
      const beforeText = formatGroupQuantities(before);
      const afterText = formatGroupQuantities(line);
      if (beforeText !== afterText) {
        differences.push({
          kind: 'changed',
          ingredientName: name,
          before: beforeText,
          after: afterText,
        });
      }
    });
  }
  for (const [key, recordedGroup] of recorded) {
    const currentCount = (current.get(key) || []).length;
    for (const line of recordedGroup.slice(currentCount)) {
      differences.push({
        kind: 'removed',
        ingredientName: line.ingredientName || line.productCode || key,
        before: formatGroupQuantities(line),
      });
    }
  }
  return differences;
}

/**
 * 복구 전에 확인할 내용을 계산한다(순수 함수) — 대체된 식자재 코드 치환, 대체 없이 단종된 식자재,
 * 저장 당시와 달라진 공통묶음.
 */
export function buildRecipeRestorePlan({ version, menus = [], groups = [], ingredients = [] }) {
  const menuCode = text(version?.menuCode);
  if (!menuCode) throw new Error('menuCode가 없습니다');
  const menu = menus.find(m => text(m?.menuCode) === menuCode);
  if (!menu) throw new Error('메뉴마스터에서 이 메뉴를 찾을 수 없습니다 — 복구할 수 없습니다');

  const byCode = ingredientRowsByCode(ingredients);
  const {
    lines: components,
    substitutions,
    discontinued,
  } = mapLinesThroughReplacements(version.components || [], byCode);

  const recordedGroups = Array.isArray(version.recipeGroupSnapshots)
    ? version.recipeGroupSnapshots
    : null;
  const groupChecks = (version.selectedRecipeGroupIds || []).map(rawId => {
    const id = text(rawId);
    const current = groups.find(group => text(group?.id) === id) || null;
    const recorded = recordedGroups?.find(group => text(group?.id) === id) || null;
    const name = text(current?.name) || text(recorded?.name) || id;
    if (!current) return { id, name, status: 'deleted', differences: [] };
    if (!recorded) return { id, name, status: 'no-record', differences: [] };
    const mappedRecorded = mapLinesThroughReplacements(recorded.ingredients, byCode).lines;
    const differences = diffGroupLines(mappedRecorded, current.ingredients);
    return { id, name, status: differences.length ? 'changed' : 'same', differences };
  });

  return {
    menuCode,
    menu,
    components,
    selectedRecipeGroupIds: version.selectedRecipeGroupIds || [],
    substitutions,
    discontinued,
    groupChecks,
    needsAttention:
      substitutions.length > 0 ||
      discontinued.length > 0 ||
      groupChecks.some(check => check.status !== 'same'),
  };
}

/** 복구 확인창에 보여줄 안내 줄 목록. */
export function describeRecipeRestorePlan(plan) {
  const lines = [`저장된 구성품 ${plan.components.length}개로 현재 레시피를 덮어씁니다.`];
  if (plan.substitutions.length) {
    lines.push('', '[대체된 식자재 — 현재 코드로 바꿔 복구]');
    for (const s of plan.substitutions) {
      const target = s.targetMissing
        ? `${s.toCode} (식자재 목록에 없음)`
        : `${s.toName || s.toCode} (${s.toCode})`;
      lines.push(`· ${s.line}번째 줄 ${s.fromName || s.fromCode} (${s.fromCode}) → ${target}`);
    }
  }
  if (plan.discontinued.length) {
    lines.push('', '[대체 없이 단종·숨김된 식자재 — 그대로 복구됨]');
    for (const d of plan.discontinued) {
      lines.push(`· ${d.line}번째 줄 ${d.ingredientName || d.productCode} (${d.productCode})`);
    }
  }
  const groupNotes = plan.groupChecks.filter(check => check.status !== 'same');
  if (groupNotes.length) {
    lines.push('', '[공통묶음]');
    for (const check of groupNotes) {
      if (check.status === 'no-record') {
        lines.push(`· ${check.name}: 당시 공통묶음 구성 기록 없음 — 현재 구성 적용`);
      } else if (check.status === 'deleted') {
        lines.push(`· ${check.name}: 현재 공통묶음이 삭제되어 적용되지 않음`);
      } else {
        lines.push(`· ${check.name}: 저장 당시와 구성이 다름 — 현재 구성 적용`);
        for (const d of check.differences) {
          if (d.kind === 'added') lines.push(`   - 추가: ${d.ingredientName} ${d.after}`);
          else if (d.kind === 'removed') lines.push(`   - 삭제: ${d.ingredientName} ${d.before}`);
          else lines.push(`   - 변경: ${d.ingredientName} ${d.before} → ${d.after}`);
        }
      }
    }
  }
  return lines;
}

async function loadRestoreContext() {
  const [menus, groups, ingredients] = await Promise.all([
    getAllMenuMaster(),
    hasStore(RECIPE_GROUPS_STORE) ? getAll(RECIPE_GROUPS_STORE) : [],
    hasStore(INGREDIENTS_STORE) ? getAll(INGREDIENTS_STORE) : [],
  ]);
  return { menus, groups, ingredients };
}

export async function previewRecipeRestore(version) {
  return buildRecipeRestorePlan({ version, ...(await loadRestoreContext()) });
}

/**
 * 고아 스냅샷의 구성품을 현재 레시피로 되살린다. 대상 메뉴가 실제로 메뉴마스터에
 * 존재할 때만 허용한다(존재하지 않는 menuCode로 레시피만 되살리면 다시 고아가 됨).
 * 대체된 식자재 코드는 현재 코드로 바꿔 저장한다(previewRecipeRestore로 먼저 확인받는다).
 */
export async function restoreRecipeFromVersion(version) {
  const plan = await previewRecipeRestore(version);
  const { menuCode, menu } = plan;

  await upsertMenuRecipe({
    menuCode,
    menuName: menu.menuName || version.menuName || '',
    category: menu.category || '',
    kind: recipeStoreKindForCategory(menu.category),
    size: version.size || menu.size || '단일',
    components: plan.components,
    selectedRecipeGroupIds: plan.selectedRecipeGroupIds,
  });
  return {
    menuCode,
    restoredCount: plan.components.length,
    substitutedCount: plan.substitutions.length,
  };
}
