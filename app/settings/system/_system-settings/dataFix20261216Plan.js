/**
 * 2026-12-16 데이터 보정(대표 승인) 계획 — 행 목록을 받아 바꿀 항목 목록을 만든다(순수).
 *  1. 스프라이트355ml 레시피 → 수동 식자재 162 '스프라이트 355ml'에 연결
 *  2. 단위 g → 개 (코카콜라 제로 1.25L 기준단위·레시피 줄, 패밀리박스 R 코카콜라 500ml, 기본제공품목 삼발이)
 *  3. 코드 없이 이름으로만 수동 식자재를 가리키던 레시피 줄에 식자재 id 연결 키 저장
 *  4. 같은 코드인데 식자재 이름이 다른 줄을 식자재 관리 이름으로 통일
 */
import {
  ingredientPriceKey,
  uniqueIngredientPriceKeysByName,
} from '@/lib/cost/shared/ingredient-price-key';
import { calcUnitPrice } from '@/lib/cost/calc-unit-price';
import { pinnedPriceOf } from '@/lib/price/pinned-price';

export const DATA_FIX_ID = '2026-12-16';
export const DATA_FIX_BRAND_ID = 'main';
export const DATA_FIX_STORES = [
  'cost_ingredients',
  'menu_recipes',
  'cost_recipe_groups',
  'cost_edge_dough',
];

export const FIX_LABELS = {
  1: '스프라이트355ml 연결',
  2: '단위 g→개',
  3: '수동 식자재 연결 키',
  4: '식자재 이름 통일',
};

const EXCLUDED_NAME_PARTS = ['탈각새우', '파슬리', '체다큐브치즈', '고구마무스'];

const SPRITE = {
  menuCode: 'D-SPR-001-355',
  oldCode: '165',
  oldName: '스프라이트 500ml',
  ingredientId: 162,
  ingredientName: '스프라이트 355ml',
};

function text(value) {
  return value == null ? '' : String(value).trim();
}

function normName(value) {
  return text(value).toLowerCase().replace(/\s+/g, '');
}

function foldCode(value) {
  return text(value).toUpperCase();
}

function isExcludedName(...names) {
  return names.some(name => EXCLUDED_NAME_PARTS.some(part => normName(name).includes(part)));
}

function unitPriceOf(ingredient) {
  return calcUnitPrice(
    pinnedPriceOf(ingredient) ?? ingredient?.priceOverride ?? null,
    ingredient?.baseQuantity
  );
}

function createWorkspace(now) {
  const touched = new Map();
  return {
    record(store, row) {
      const key = `${store}:${row.id}`;
      if (!touched.has(key)) {
        touched.set(key, { store, id: row.id, before: row, after: structuredClone(row) });
      }
      return touched.get(key).after;
    },
    peek(store, row) {
      return touched.get(`${store}:${row.id}`)?.after ?? row;
    },
    rows() {
      return [...touched.values()].map(entry => ({
        ...entry,
        after: { ...entry.after, updatedAt: now },
      }));
    },
  };
}

function findSingle(rows, predicate, describe) {
  const matches = rows.filter(predicate);
  if (matches.length === 1) return { row: matches[0] };
  return { reason: `${describe} ${matches.length}건 (1건이어야 함)` };
}

/**
 * 한 칸 바꾸기. 지금 값이 새 값이면 이미 적용, 기대한 옛 값이면 변경, 그 밖이면 충돌.
 */
function setField(ctx, target, field, expectedOld, newValue) {
  const { plan, base } = ctx;
  const current = target[field];
  const entry = { ...base, field, oldValue: expectedOld, newValue };
  if (current === newValue) {
    plan.done.push(entry);
    return;
  }
  if (current !== expectedOld) {
    plan.conflicts.push({ ...entry, actual: current, reason: '현재 값이 예상한 옛 값과 다름' });
    return;
  }
  ctx.mutate()[field] = newValue;
  plan.changes.push(entry);
}

function lineCtx(plan, ws, store, row, listField, index, fix, extra = {}) {
  const label =
    store === 'menu_recipes'
      ? row.menuName
      : store === 'cost_recipe_groups'
        ? `공통묶음 ${row.name}`
        : store === 'cost_edge_dough'
          ? `엣지 ${row.edgeCode} ${row.size || ''}`.trim()
          : row.ingredientName;
  const line = ws.peek(store, row)[listField]?.[index];
  return {
    plan,
    base: {
      fix,
      store,
      recordId: row.id,
      label,
      menuCode: row.menuCode || '',
      ingredientName: text(line?.ingredientName ?? row.ingredientName),
      path: index == null ? '' : `${listField}[${index}]`,
      costImpact: null,
      ...extra,
    },
    mutate: () => {
      const after = ws.record(store, row);
      return index == null ? after : after[listField][index];
    },
  };
}

function planSprite(plan, ws, rows) {
  const ingredients = rows.cost_ingredients;
  const target = findSingle(
    ingredients,
    item => item.id === SPRITE.ingredientId,
    `식자재 id ${SPRITE.ingredientId}`
  );
  const menu = findSingle(
    rows.menu_recipes,
    item => item.menuCode === SPRITE.menuCode,
    `레시피 ${SPRITE.menuCode}`
  );
  const base = { fix: 1, store: 'menu_recipes', label: '스프라이트355ml', path: '' };
  if (target.reason || menu.reason) {
    plan.conflicts.push({ ...base, reason: target.reason || menu.reason });
    return;
  }
  const ingredient = target.row;
  if (
    ingredient.ingredientName !== SPRITE.ingredientName ||
    text(ingredient.productCode) ||
    ingredient.discontinued === true
  ) {
    plan.conflicts.push({
      ...base,
      reason: `식자재 id ${SPRITE.ingredientId}가 코드 없는 사용 중 '${SPRITE.ingredientName}'이 아님`,
    });
    return;
  }
  const newKey = ingredientPriceKey(ingredient);
  const newUnitPrice = unitPriceOf(ingredient);
  if (newUnitPrice == null) {
    plan.conflicts.push({ ...base, reason: `'${SPRITE.ingredientName}' 단가를 계산할 수 없음` });
    return;
  }
  const record = menu.row;
  const components = ws.peek('menu_recipes', record).components;
  const oldIndexes = components
    .map((line, index) =>
      text(line.productCode) === SPRITE.oldCode && line.ingredientName === SPRITE.oldName
        ? index
        : -1
    )
    .filter(index => index >= 0);
  const newIndexes = components
    .map((line, index) => (text(line.productCode) === newKey ? index : -1))
    .filter(index => index >= 0);
  if (oldIndexes.length === 0 && newIndexes.length === 1) {
    const ctx = lineCtx(plan, ws, 'menu_recipes', record, 'components', newIndexes[0], 1);
    plan.done.push({
      ...ctx.base,
      field: 'productCode',
      oldValue: SPRITE.oldCode,
      newValue: newKey,
    });
    return;
  }
  if (oldIndexes.length !== 1 || newIndexes.length !== 0) {
    plan.conflicts.push({
      ...base,
      recordId: record.id,
      reason: `'${SPRITE.oldName}'(${SPRITE.oldCode}) 줄 ${oldIndexes.length}건·${newKey} 줄 ${newIndexes.length}건`,
    });
    return;
  }
  const index = oldIndexes[0];
  const line = components[index];
  const oldIngredient = ingredients.find(item => ingredientPriceKey(item) === SPRITE.oldCode);
  const oldUnitPrice = oldIngredient ? unitPriceOf(oldIngredient) : null;
  const quantity = Number(line.quantity);
  const costImpact = {
    before: oldUnitPrice == null ? null : oldUnitPrice * quantity,
    after: newUnitPrice * quantity,
  };
  const ctx = lineCtx(plan, ws, 'menu_recipes', record, 'components', index, 1, { costImpact });
  setField(ctx, line, 'productCode', SPRITE.oldCode, newKey);
  setField(
    { ...ctx, base: { ...ctx.base, costImpact: null } },
    line,
    'ingredientName',
    SPRITE.oldName,
    SPRITE.ingredientName
  );
  setField(
    { ...ctx, base: { ...ctx.base, costImpact: null } },
    line,
    'unitPrice',
    line.unitPrice,
    newUnitPrice
  );
}

function planUnits(plan, ws, rows) {
  const coke = findSingle(rows.cost_ingredients, item => item.id === 160, '식자재 id 160');
  if (coke.reason || coke.row.ingredientName !== '코카콜라 제로 1.25L') {
    plan.conflicts.push({
      fix: 2,
      store: 'cost_ingredients',
      label: '코카콜라 제로 1.25L',
      path: '',
      reason: coke.reason || "식자재 id 160 이름이 '코카콜라 제로 1.25L'이 아님",
    });
  } else {
    const ctx = lineCtx(plan, ws, 'cost_ingredients', coke.row, null, null, 2);
    setField(ctx, ws.peek('cost_ingredients', coke.row), 'baseUnitType', 'g', '개');
  }

  const recipeLines = [
    {
      menuCode: 'D-CZ-001-1250',
      matches: line =>
        text(line.productCode) === '160' && line.ingredientName === '코카콜라 제로 1.25L',
      describe: '코카콜라 제로 1.25L 줄',
    },
    {
      menuCode: 'SET-FAM-001-R',
      matches: line =>
        ['', '111'].includes(text(line.productCode)) && line.ingredientName === '코카콜라 500ml',
      describe: '코카콜라 500ml 줄',
    },
  ];
  for (const spec of recipeLines) {
    const menu = findSingle(
      rows.menu_recipes,
      item => item.menuCode === spec.menuCode,
      `레시피 ${spec.menuCode}`
    );
    if (menu.reason) {
      plan.conflicts.push({
        fix: 2,
        store: 'menu_recipes',
        label: spec.menuCode,
        reason: menu.reason,
      });
      continue;
    }
    const components = ws.peek('menu_recipes', menu.row).components;
    const indexes = components.map((line, i) => (spec.matches(line) ? i : -1)).filter(i => i >= 0);
    if (indexes.length !== 1) {
      plan.conflicts.push({
        fix: 2,
        store: 'menu_recipes',
        label: menu.row.menuName,
        recordId: menu.row.id,
        reason: `${spec.describe} ${indexes.length}건 (1건이어야 함)`,
      });
      continue;
    }
    const ctx = lineCtx(plan, ws, 'menu_recipes', menu.row, 'components', indexes[0], 2);
    setField(ctx, components[indexes[0]], 'unit', 'g', '개');
  }

  const group = findSingle(
    rows.cost_recipe_groups,
    item => item.name === '기본제공품목',
    "공통묶음 '기본제공품목'"
  );
  if (group.reason) {
    plan.conflicts.push({
      fix: 2,
      store: 'cost_recipe_groups',
      label: '기본제공품목',
      reason: group.reason,
    });
    return;
  }
  const lines = ws.peek('cost_recipe_groups', group.row).ingredients;
  const indexes = lines
    .map((line, i) => (text(line.productCode) === 'CC111930' ? i : -1))
    .filter(i => i >= 0);
  if (indexes.length !== 1) {
    plan.conflicts.push({
      fix: 2,
      store: 'cost_recipe_groups',
      label: '공통묶음 기본제공품목',
      recordId: group.row.id,
      reason: `CC111930 줄 ${indexes.length}건 (1건이어야 함)`,
    });
    return;
  }
  const ctx = lineCtx(plan, ws, 'cost_recipe_groups', group.row, 'ingredients', indexes[0], 2);
  setField(ctx, lines[indexes[0]], 'unitType', 'g', '개');
}

function planManualLinks(plan, ws, rows) {
  const keysByName = uniqueIngredientPriceKeysByName(rows.cost_ingredients);
  const byKey = new Map(rows.cost_ingredients.map(item => [ingredientPriceKey(item), item]));
  for (const record of rows.menu_recipes) {
    const components = ws.peek('menu_recipes', record).components || [];
    components.forEach((line, index) => {
      if (text(line.productCode)) return;
      const name = text(line.ingredientName);
      if (!name) return;
      const ctx = lineCtx(plan, ws, 'menu_recipes', record, 'components', index, 3);
      if (isExcludedName(name)) {
        plan.skipped.push({ ...ctx.base, reason: '제외 지정(이미 결정된 연결)' });
        return;
      }
      const key = keysByName.get(normName(name));
      const ingredient = key ? byKey.get(key) : null;
      if (!ingredient || text(ingredient.productCode)) {
        plan.conflicts.push({
          ...ctx.base,
          field: 'productCode',
          reason:
            key === null
              ? '같은 이름의 사용 중 식자재가 여럿'
              : !ingredient
                ? '같은 이름의 사용 중 식자재 없음'
                : '이름이 가리키는 식자재가 수동(코드 없는) 식자재가 아님',
        });
        return;
      }
      setField(ctx, line, 'productCode', line.productCode, key);
    });
  }
}

function planMasterNames(plan, ws, rows) {
  const byCode = new Map(
    rows.cost_ingredients.map(item => [foldCode(ingredientPriceKey(item)), item])
  );
  const targets = [
    ['menu_recipes', 'components'],
    ['cost_recipe_groups', 'ingredients'],
    ['cost_edge_dough', 'components'],
  ];
  for (const [store, listField] of targets) {
    for (const record of rows[store]) {
      const lines = ws.peek(store, record)[listField] || [];
      lines.forEach((line, index) => {
        const code = text(line.productCode);
        const ingredient = code ? byCode.get(foldCode(code)) : null;
        if (!ingredient) return;
        if (record.menuCode === SPRITE.menuCode && code === SPRITE.oldCode) return;
        const masterName = ingredient.ingredientName;
        if (typeof masterName !== 'string' || !masterName.trim()) return;
        if (line.ingredientName === masterName) return;
        const ctx = lineCtx(plan, ws, store, record, listField, index, 4);
        if (isExcludedName(line.ingredientName, masterName)) {
          plan.skipped.push({ ...ctx.base, reason: '제외 지정(이미 결정된 연결)' });
          return;
        }
        setField(ctx, line, 'ingredientName', line.ingredientName, masterName);
      });
    }
  }
}

/**
 * @param {{ cost_ingredients: object[], menu_recipes: object[], cost_recipe_groups: object[], cost_edge_dough: object[] }} rows
 * @param {{ now: string }} options
 * @returns {{ changes: object[], done: object[], conflicts: object[], skipped: object[], rows: Array<{ store: string, id: number, before: object, after: object }> }}
 */
export function buildDataFixPlan(rows, { now }) {
  for (const store of DATA_FIX_STORES) {
    if (!Array.isArray(rows?.[store])) throw new Error(`${store} 행 목록이 없습니다.`);
  }
  if (!text(now)) throw new Error('now(변경 시각)가 필요합니다.');
  const plan = { changes: [], done: [], conflicts: [], skipped: [] };
  const ws = createWorkspace(now);
  planSprite(plan, ws, rows);
  planUnits(plan, ws, rows);
  planManualLinks(plan, ws, rows);
  planMasterNames(plan, ws, rows);
  return { ...plan, rows: ws.rows() };
}

export const FIELD_LABELS = {
  productCode: '연결 코드',
  ingredientName: '식자재명',
  unit: '단위',
  unitType: '단위',
  baseUnitType: '기준단위',
  unitPrice: '저장 단가',
};

export function formatPlanValue(value) {
  if (value == null || value === '') return '(비어 있음)';
  if (typeof value === 'number' && !Number.isInteger(value)) return value.toFixed(2);
  return String(value);
}

export function describeCostImpact(change) {
  const impact = change.costImpact;
  if (!impact) return '변화 없음';
  const won = value => (value == null ? '알 수 없음' : `${formatPlanValue(value)}원`);
  return `${won(impact.before)} → ${won(impact.after)}`;
}
