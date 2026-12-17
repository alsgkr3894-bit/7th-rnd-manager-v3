/**
 * lib/ingredient/product-replace.js — 제때 제품코드 변경/대체 연결
 */
import { getAll, hasStore, runTransaction } from '@/lib/db';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { emitPriceChange } from '@/lib/price/price-events';
import { normalizeCostBaseUnit } from '@/lib/cost/unit-policy';
import { getPrimaryIngredientPhoto, normalizeIngredientPhotos } from './photos';

const STORES = [
  'cost_ingredients',
  'menu_recipes',
  'cost_recipe_groups',
  'cost_edge_dough',
  'nutrition_topping_master',
];

function text(value) {
  return String(value ?? '').trim();
}

function codeKey(value) {
  return text(value).toUpperCase();
}

function readStore(name) {
  return hasStore(name) ? getAll(name) : Promise.resolve([]);
}

function replacementName(row, fallback = '') {
  return (
    text(row?.ingredientName) ||
    text(row?.displayName) ||
    text(row?.productName) ||
    text(row?.name) ||
    fallback
  );
}

function hasValue(value) {
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null && value !== '';
}

/**
 * 대체 대상(newRow)에 값이 있으면 새 항목을 우선한다 — 대체 연결 모달이 사용자에게
 * "선택한 식자재의 정보가 없으면 기존 항목의 정보를 이어받습니다"라고 안내하기 때문에,
 * newRow에 이미 값이 있다면 oldRow가 그걸 덮어써서는 안 된다. newRow가 아예 없을 때만
 * (새 코드로 이관하는 경우) oldRow 값을 그대로 쓴다.
 */
function preferNew(oldRow, newRow, key) {
  if (!newRow) return oldRow?.[key];
  return hasValue(newRow[key]) ? newRow[key] : oldRow?.[key];
}

/**
 * 원산지·알레르기는 값과 "해당 없음" 표시가 짝이라 따로 이어받으면 서로 어긋난다.
 * 새 항목이 직접 정한 쪽(값 또는 해당 없음)이 먼저이고, 둘 다 없을 때만 기존 것을 잇는다.
 */
function mergeWithNoneFlag(oldRow, newRow, valueKey, noneKey, emptyValue) {
  if (hasValue(newRow?.[valueKey])) return { value: newRow[valueKey], none: false };
  if (newRow?.[noneKey] === true) return { value: emptyValue, none: true };
  if (hasValue(oldRow?.[valueKey])) return { value: oldRow[valueKey], none: false };
  return { value: emptyValue, none: oldRow?.[noneKey] === true };
}

/**
 * photos는 배열이 아니라 {packaging,detail,actual} 슬롯 객체라 preferNew의 hasValue가
 * "슬롯이 전부 비어 있는 객체"도 값 있음으로 오판한다(normalizeIngredientPhotos가 항상
 * non-null 객체를 반환하므로). 슬롯 단위로 새 항목에 값이 있으면 새 값, 없으면 기존 값을
 * 쓴다 — 대체 대상에 사진이 없을 때 기존 항목 사진이 사라지지 않게 한다.
 */
function mergePhotos(oldRow, newRow) {
  const oldPhotos = normalizeIngredientPhotos(oldRow?.photos, oldRow?.photo);
  if (!newRow) return oldPhotos;
  const newPhotos = normalizeIngredientPhotos(newRow?.photos, newRow?.photo);
  const merged = {};
  for (const key of Object.keys(oldPhotos)) {
    merged[key] = newPhotos[key] || oldPhotos[key] || null;
  }
  return merged;
}

function mergeIngredientRecord(oldRow, newRow, nextCode, nextName, now) {
  const base = newRow || oldRow || {};
  const photos = mergePhotos(oldRow, newRow);
  const origin = mergeWithNoneFlag(oldRow, newRow, 'origin', 'originNone', null);
  const allergens = mergeWithNoneFlag(oldRow, newRow, 'allergens', 'allergenNone', []);
  return {
    ...base,
    ingredientName: nextName || base.ingredientName || oldRow?.ingredientName || '',
    productCode: nextCode,
    category: preferNew(oldRow, newRow, 'category') || '',
    tags: preferNew(oldRow, newRow, 'tags') || [],
    manufacturer: newRow?.manufacturer || '',
    baseQuantity: preferNew(oldRow, newRow, 'baseQuantity') ?? null,
    baseUnitType: preferNew(oldRow, newRow, 'baseUnitType') || 'g',
    pieceWeightGrams: preferNew(oldRow, newRow, 'pieceWeightGrams') ?? null,
    taxType: preferNew(oldRow, newRow, 'taxType') || '과세',
    priceOverride: preferNew(oldRow, newRow, 'priceOverride') ?? null,
    scope: preferNew(oldRow, newRow, 'scope') || '',
    note: newRow?.note || '',
    photos,
    photo: null,
    temperature: preferNew(oldRow, newRow, 'temperature') || null,
    originHidden: preferNew(oldRow, newRow, 'originHidden') === true,
    originNone: origin.none,
    origin: origin.value,
    allergenNone: allergens.none,
    allergens: allergens.value,
    discontinued: false,
    excluded: false,
    replacedFromProductCode: text(oldRow?.productCode),
    replacedByProductCode: null,
    replacementAppliedAt: now,
    updatedAt: now,
  };
}

function appendReplacedNote(note, newName, newCode) {
  const message = `${newName}(${newCode})(으)로 변경됨`;
  const current = text(note);
  if (current.includes(message)) return current;
  return current ? `${current} / ${message}` : message;
}

function replaceProductCodeInComponents(components, oldCode, newCode, newName) {
  let changed = false;
  const next = (Array.isArray(components) ? components : []).map(component => {
    if (codeKey(component?.productCode) !== oldCode) return component;
    changed = true;
    return {
      ...component,
      productCode: newCode,
      ingredientName: newName || component?.ingredientName || newCode,
    };
  });
  return { changed, components: next };
}

function replaceProductCodeInIngredientLines(ingredients, oldCode, newCode, newName) {
  let changed = false;
  const next = (Array.isArray(ingredients) ? ingredients : []).map(line => {
    if (codeKey(line?.productCode) !== oldCode) return line;
    changed = true;
    return {
      ...line,
      productCode: newCode,
      ingredientName: newName || line?.ingredientName || newCode,
    };
  });
  return { changed, ingredients: next };
}

/**
 * 대체 연결 실행 전 영향 범위를 읽기 전용으로 반환한다 (admin 가드 없음).
 * 확인 다이얼로그에 "레시피 N개가 변경됩니다" 같은 안내를 보여주기 위한 미리보기.
 * @returns {Promise<{menuRecipeCount:number, recipeGroupCount:number, edgeCount:number, totalCount:number}>}
 */
export async function planIngredientKeyRelink(oldKey, newKey, name, { renameOnly = false } = {}) {
  const from = codeKey(oldKey);
  const to = text(newKey);
  const plan = {
    menu_recipes: [],
    cost_recipe_groups: [],
    cost_edge_dough: [],
    nutrition_topping_master: [],
  };
  if (!from || !to) return plan;
  if (from === codeKey(to) && !renameOnly) return plan;
  const [menuRecipes, recipeGroups, edges, toppings] = await Promise.all(
    STORES.slice(1).map(readStore)
  );
  const now = new Date().toISOString();
  for (const recipe of menuRecipes) {
    const result = replaceProductCodeInComponents(recipe.components, from, to, name);
    if (result.changed)
      plan.menu_recipes.push({ ...recipe, components: result.components, updatedAt: now });
  }
  for (const group of recipeGroups) {
    const result = replaceProductCodeInIngredientLines(group.ingredients, from, to, name);
    if (result.changed)
      plan.cost_recipe_groups.push({ ...group, ingredients: result.ingredients, updatedAt: now });
  }
  for (const edge of edges) {
    const result = replaceProductCodeInComponents(edge.components, from, to, name);
    if (result.changed)
      plan.cost_edge_dough.push({ ...edge, components: result.components, updatedAt: now });
  }
  plan.nutrition_topping_master = replaceProductCodeInIngredientLines(
    toppings.filter(topping => codeKey(topping.productCode) === from),
    from,
    to,
    name
  ).ingredients.map(row => ({ ...row, updatedAt: now }));
  return plan;
}

export async function previewIngredientProductReplace(oldProductCode) {
  const oldCode = codeKey(oldProductCode);
  if (!oldCode)
    return {
      menuRecipeCount: 0,
      recipeGroupCount: 0,
      edgeCount: 0,
      toppingCount: 0,
      totalCount: 0,
    };

  const [menuRecipes, recipeGroups, edges, toppings] = await Promise.all(
    STORES.slice(1).map(readStore)
  );

  const referencesCode = components =>
    (Array.isArray(components) ? components : []).some(c => codeKey(c?.productCode) === oldCode);

  const menuRecipeCount = menuRecipes.filter(recipe => referencesCode(recipe.components)).length;
  const recipeGroupCount = recipeGroups.filter(group => referencesCode(group.ingredients)).length;
  const edgeCount = edges.filter(edge => referencesCode(edge.components)).length;
  const toppingCount = toppings.filter(topping => referencesCode([topping])).length;

  return {
    menuRecipeCount,
    recipeGroupCount,
    edgeCount,
    toppingCount,
    totalCount: menuRecipeCount + recipeGroupCount + edgeCount + toppingCount,
  };
}

export async function replaceIngredientProductCode(oldProductCode, replacement) {
  await assertActiveAdmin('식자재 제품 대체 연결');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');

  const oldCode = codeKey(oldProductCode);
  const newCode = text(replacement?.productCode);
  const newCodeKey = codeKey(newCode);
  if (!oldCode || !newCodeKey) throw new Error('기존/대체 제품코드가 필요합니다.');
  if (oldCode === newCodeKey) throw new Error('같은 제품코드로는 대체할 수 없습니다.');

  const stores = STORES.filter(hasStore);
  const [ingredients, menuRecipes, recipeGroups, edges, toppings] = await Promise.all(
    STORES.map(readStore)
  );

  const oldRows = ingredients.filter(row => codeKey(row.productCode) === oldCode);
  if (!oldRows.length) throw new Error('기존 제품코드를 가진 식자재를 찾을 수 없습니다.');
  const oldRow = oldRows[0];
  const newRow = ingredients.find(row => codeKey(row.productCode) === newCodeKey);
  if (newRow && (newRow.discontinued || newRow.excluded)) {
    throw new Error('이미 단종되었거나 숨김 처리된 제품으로는 대체할 수 없습니다.');
  }
  if (
    newRow &&
    hasValue(oldRow.baseUnitType) &&
    hasValue(newRow.baseUnitType) &&
    normalizeCostBaseUnit(oldRow.baseUnitType) !== normalizeCostBaseUnit(newRow.baseUnitType)
  ) {
    throw new Error(
      `단가 단위가 다른 제품(${normalizeCostBaseUnit(oldRow.baseUnitType)} → ${normalizeCostBaseUnit(newRow.baseUnitType)})으로는 대체할 수 없습니다. 레시피 수량이 그대로 남아 원가가 틀어집니다.`
    );
  }
  // 이 old 코드를 대체 대상으로 이미 가리키고 있던 상위 행(A→old였던 A)이 있다면,
  // old가 지금 new로 대체되므로 A의 배지도 new를 가리키도록 함께 갱신한다.
  const upstreamRows = ingredients.filter(row => codeKey(row.replacedByProductCode) === oldCode);
  const now = new Date().toISOString();
  const nextName = replacementName(replacement, oldRow.ingredientName || oldRow.productName);
  const mergedRecord = mergeIngredientRecord(oldRow, newRow, newCode, nextName, now);

  const recipeUpdates = [];
  for (const recipe of menuRecipes) {
    const result = replaceProductCodeInComponents(recipe.components, oldCode, newCode, nextName);
    if (result.changed)
      recipeUpdates.push({ ...recipe, components: result.components, updatedAt: now });
  }

  const groupUpdates = [];
  for (const group of recipeGroups) {
    const result = replaceProductCodeInIngredientLines(
      group.ingredients,
      oldCode,
      newCode,
      nextName
    );
    if (result.changed)
      groupUpdates.push({ ...group, ingredients: result.ingredients, updatedAt: now });
  }

  const edgeUpdates = [];
  for (const edge of edges) {
    const result = replaceProductCodeInComponents(edge.components, oldCode, newCode, nextName);
    if (result.changed)
      edgeUpdates.push({ ...edge, components: result.components, updatedAt: now });
  }

  // 추가토핑 마스터는 알레르기·원산지·영양성분 출력이 직접 읽는다.
  const { ingredients: toppingUpdates } = replaceProductCodeInIngredientLines(
    toppings.filter(topping => codeKey(topping.productCode) === oldCode),
    oldCode,
    newCode,
    nextName
  );

  await runTransaction(stores, 'readwrite', tx => {
    const ingredientStore = tx.objectStore('cost_ingredients');
    if (newRow) {
      ingredientStore.put({ ...mergedRecord, id: newRow.id });
    } else {
      const { id: _oldId, replacedByProductCode: _oldTarget, ...created } = mergedRecord;
      ingredientStore.add(created);
    }
    for (const row of oldRows) {
      if (row.id === newRow?.id) continue;
      ingredientStore.put({
        ...row,
        note: appendReplacedNote(row.note, nextName, newCode),
        discontinued: true,
        excluded: true,
        replacedByProductCode: newCode,
        replacementAppliedAt: now,
        updatedAt: now,
      });
    }

    if (hasStore('menu_recipes')) {
      const store = tx.objectStore('menu_recipes');
      for (const row of recipeUpdates) store.put(row);
    }
    if (hasStore('cost_recipe_groups')) {
      const store = tx.objectStore('cost_recipe_groups');
      for (const row of groupUpdates) store.put(row);
    }
    if (hasStore('cost_edge_dough')) {
      const store = tx.objectStore('cost_edge_dough');
      for (const row of edgeUpdates) store.put(row);
    }
    if (hasStore('nutrition_topping_master')) {
      const store = tx.objectStore('nutrition_topping_master');
      for (const row of toppingUpdates) store.put({ ...row, updatedAt: now });
    }

    const handledIds = new Set([oldRow.id, newRow?.id].filter(id => id != null));
    for (const row of upstreamRows) {
      if (handledIds.has(row.id)) continue;
      ingredientStore.put({ ...row, replacedByProductCode: newCode, updatedAt: now });
    }
  });
  // 레시피 구성품이 새 식자재로 바뀌었으니 원가를 쓰는 화면이 다시 읽게 알린다
  emitPriceChange();

  return {
    oldProductCode: text(oldProductCode),
    newProductCode: newCode,
    ingredientUpdated: true,
    menuRecipeUpdated: recipeUpdates.length,
    recipeGroupUpdated: groupUpdates.length,
    edgeUpdated: edgeUpdates.length,
    toppingUpdated: toppingUpdates.length,
  };
}
