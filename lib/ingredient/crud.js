/**
 * lib/ingredient/crud.js — 식자재 조회 / 추가 / 수정 CRUD
 */
import { getAll, runTransaction, hasStore } from '@/lib/db';
import { logWork } from '@/lib/work-log';
import { getPrimaryIngredientPhoto, normalizeIngredientPhotos } from './photos';
import {
  recordsByProductCode,
  compareIngredientKeep,
  findIngredientByProductCode,
  assertUniqueProductCode,
} from './product-code';
import { findMissingRefs, validateCompositeRefs } from './composite-refs';
import { normalizeOrigin, normalizeTags, readCategory, readTags, buildRecord } from './normalize';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { emitPriceChange } from '@/lib/price/price-events';
import { ingredientPriceKey } from '@/lib/cost/shared/ingredient-price-key';
import { planIngredientKeyRelink } from './product-replace';

function store(tx) {
  return tx.objectStore('cost_ingredients');
}

export async function getAllIngredients() {
  if (!hasStore('cost_ingredients')) return [];
  const rows = await getAll('cost_ingredients');
  return rows
    .map(r => {
      const photos = normalizeIngredientPhotos(r.photos, r.photo);
      return {
        ...r,
        origin: normalizeOrigin(r.origin),
        photos,
        photo: getPrimaryIngredientPhoto({ photos, photo: r.photo }),
      };
    })
    .sort((a, b) => {
      const ca = a.category || 'ㅎ',
        cb = b.category || 'ㅎ';
      if (ca !== cb) return ca.localeCompare(cb, 'ko');
      return (a.ingredientName || '').localeCompare(b.ingredientName || '', 'ko');
    });
}

export async function getIngredientMetaMap() {
  if (!hasStore('cost_ingredients')) return new Map();
  const rows = await getAll('cost_ingredients');
  const map = new Map();
  for (const [, items] of recordsByProductCode(rows)) {
    const keep = [...items].sort(compareIngredientKeep)[0];
    if (!keep?.productCode) continue;
    for (const item of items) {
      if (item?.productCode) map.set(item.productCode, keep);
    }
  }
  return map;
}

export async function addIngredient(data) {
  await assertActiveAdmin('식자재 추가');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const record = buildRecord(data);
  if (record.productCode) {
    const all = await getAll('cost_ingredients');
    assertUniqueProductCode(all, record.productCode);
  }
  if (Array.isArray(data.compositeOf) && data.compositeOf.length) {
    validateCompositeRefs(data.compositeOf)
      .then(({ ok, missing }) => {
        if (!ok)
          console.warn('[ingredient/crud] addIngredient: compositeOf 참조 코드 없음:', missing);
      })
      .catch(e => console.warn('[ingredient/crud] validateCompositeRefs 실패', e));
  }
  // 새 레코드의 ID는 저장이 끝난 뒤 요청 결과로 알 수 있다 — 최근 작업에서 바로 열 때 쓴다
  const addRequest = await runTransaction(['cost_ingredients'], 'readwrite', tx =>
    store(tx).add(record)
  );
  emitPriceChange();
  logWork('INGREDIENT_SAVE', data.ingredientName || '식자재 등록', {
    ref: addRequest?.result ?? null,
  }).catch(e => console.warn('[ingredient/crud] logWork 실패', e));
}

export async function updateIngredient(id, data) {
  await assertActiveAdmin('식자재 수정');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const all = await getAll('cost_ingredients');
  const existing = all.find(r => r.id === id);
  if (!existing) throw new Error('항목을 찾을 수 없습니다');
  const nextRecord = buildRecord(data);
  if (nextRecord.productCode) assertUniqueProductCode(all, nextRecord.productCode, id);
  if (Array.isArray(data.compositeOf) && data.compositeOf.length) {
    validateCompositeRefs(data.compositeOf)
      .then(({ ok, missing }) => {
        if (!ok)
          console.warn('[ingredient/crud] updateIngredient: compositeOf 참조 코드 없음:', missing);
      })
      .catch(e => console.warn('[ingredient/crud] validateCompositeRefs 실패', e));
  }
  const nextFull = { ...existing, ...nextRecord, id };
  const relink = await planIngredientKeyRelink(
    ingredientPriceKey(existing),
    ingredientPriceKey(nextFull),
    nextFull.ingredientName || existing.ingredientName,
    {
      renameOnly:
        !nextFull.productCode &&
        String(nextFull.ingredientName || '').trim() !== '' &&
        nextFull.ingredientName !== existing.ingredientName,
    }
  );
  const relinkStores = Object.keys(relink).filter(name => hasStore(name) && relink[name].length);
  await runTransaction(['cost_ingredients', ...relinkStores], 'readwrite', tx => {
    store(tx).put(nextFull);
    for (const name of relinkStores) {
      const target = tx.objectStore(name);
      for (const row of relink[name]) target.put(row);
    }
  });
  emitPriceChange();
  logWork('INGREDIENT_SAVE', data.ingredientName || existing.ingredientName || '식자재 수정', {
    ref: id,
  }).catch(e => console.warn('[ingredient/crud] logWork 실패', e));
}

/**
 * 대체품 없이 완전 단종된 식자재의 참조 검토를 완료 처리한다.
 * 레시피 원본은 이력·복구를 위해 보존하고 진단 배너에서만 제외한다.
 */
export async function setIngredientDiscontinuedReviewResolved(productCode, resolved = true) {
  await assertActiveAdmin('완전 단종 식자재 검토 처리');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const code = String(productCode ?? '')
    .trim()
    .toUpperCase();
  if (!code) throw new Error('제품코드가 필요합니다');
  const all = await getAll('cost_ingredients');
  const targets = all.filter(
    row =>
      String(row?.productCode ?? '')
        .trim()
        .toUpperCase() === code
  );
  if (!targets.length) throw new Error('식자재를 찾을 수 없습니다');
  const now = new Date().toISOString();
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    const st = store(tx);
    targets.forEach(row =>
      st.put({
        ...row,
        discontinuedReviewResolved: resolved === true,
        discontinuedReviewResolvedAt: resolved === true ? now : null,
        updatedAt: now,
      })
    );
  });
  emitPriceChange();
  return { updated: targets.length };
}

/**
 * 제때 미연동 + 수동 단가입력 항목을 "단가 미연동 확인" 처리(또는 해제)한다.
 * buildRecord의 고정 필드 화이트리스트를 거치지 않고 해당 항목만 직접 patch한다.
 */
export async function setIngredientPriceManualConfirmed(id, confirmed) {
  await assertActiveAdmin('단가 미연동 확인');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const all = await getAll('cost_ingredients');
  const existing = all.find(r => r.id === id);
  if (!existing) throw new Error('항목을 찾을 수 없습니다');
  const now = new Date().toISOString();
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    store(tx).put({ ...existing, priceManualConfirmed: confirmed === true, updatedAt: now });
  });
  logWork(
    'INGREDIENT_SAVE',
    `${existing.ingredientName || '식자재'} 단가 미연동 ${confirmed ? '확인' : '확인 해제'}`,
    { ref: id }
  ).catch(e => console.warn('[ingredient/crud] logWork 실패', e));
}

export async function setIngredientPinnedPrice(id, pin) {
  await assertActiveAdmin('과거 단가 고정');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const price = pin == null ? null : Number(pin.price);
  if (pin != null && !(Number.isFinite(price) && price > 0)) {
    throw new Error('고정할 단가는 0보다 커야 합니다');
  }
  const all = await getAll('cost_ingredients');
  const existing = all.find(r => r.id === id);
  if (!existing) throw new Error('항목을 찾을 수 없습니다');
  const now = new Date().toISOString();
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    store(tx).put({
      ...existing,
      pinnedPrice: price,
      pinnedPriceFileId: pin == null ? null : pin.fileId,
      pinnedPriceDate: pin == null ? null : String(pin.fileDate || ''),
      updatedAt: now,
    });
  });
  emitPriceChange();
  logWork(
    'INGREDIENT_SAVE',
    pin == null
      ? `${existing.ingredientName || '식자재'} 고정 단가 해제`
      : `${existing.ingredientName || '식자재'} 단가 고정 ${price}원(${pin.fileDate || ''} 파일)`,
    { ref: id }
  ).catch(e => console.warn('[ingredient/crud] logWork 실패', e));
}

/**
 * "단가 인상/인하" 이슈를 확인 처리한다 — 확인 시점의 priceWithTax를 레코드에 저장해두고,
 * computeIngredientIssues가 그 값과 현재 priceWithTax가 같으면 이슈에서 제외한다.
 * 다음 단가파일에서 또 값이 바뀌면 조건이 깨져 자동으로 다시 표시된다(영구 확인이 아님).
 * setIngredientPriceManualConfirmed와 같은 패턴 — buildRecord 화이트리스트를 거치지 않고
 * 해당 항목만 직접 patch한다.
 */
export async function setIngredientPriceChangeAcked(id, price) {
  await assertActiveAdmin('단가 변동 확인');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const all = await getAll('cost_ingredients');
  const existing = all.find(r => r.id === id);
  if (!existing) throw new Error('항목을 찾을 수 없습니다');
  const now = new Date().toISOString();
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    store(tx).put({
      ...existing,
      priceChangeAckedPrice: Number.isFinite(Number(price)) ? Number(price) : null,
      priceChangeAckedAt: now,
      updatedAt: now,
    });
  });
  logWork('INGREDIENT_SAVE', `${existing.ingredientName || '식자재'} 단가 변동 확인`, {
    ref: id,
  }).catch(e => console.warn('[ingredient/crud] logWork 실패', e));
}

/** 여러 건을 한 번에 확인 처리 — 단일 트랜잭션. */
export async function setIngredientPriceChangeAckedMany(entries) {
  await assertActiveAdmin('단가 변동 일괄 확인');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  const safeEntries = (Array.isArray(entries) ? entries : []).filter(
    e => e && Number.isFinite(Number(e.id))
  );
  if (safeEntries.length === 0) return { acked: 0 };
  const all = await getAll('cost_ingredients');
  const byId = new Map(all.map(r => [r.id, r]));
  const now = new Date().toISOString();
  let acked = 0;
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    const s = store(tx);
    for (const entry of safeEntries) {
      const existing = byId.get(entry.id);
      if (!existing) continue;
      s.put({
        ...existing,
        priceChangeAckedPrice: Number.isFinite(Number(entry.price)) ? Number(entry.price) : null,
        priceChangeAckedAt: now,
        updatedAt: now,
      });
      acked++;
    }
  });
  logWork('INGREDIENT_SAVE', `단가 변동 일괄 확인 (${acked}건)`).catch(e =>
    console.warn('[ingredient/crud] logWork 실패', e)
  );
  return { acked };
}

export async function upsertIngredientMeta({ productCode: rawProductCode, ...patch }) {
  await assertActiveAdmin('식자재 메타 저장');
  if (!hasStore('cost_ingredients')) throw new Error('cost_ingredients store 없음');
  // buildRecord와 같은 규칙 — 저장값은 제때 코드 표기(대문자)로 통일한다.
  const productCode = String(rawProductCode ?? '')
    .trim()
    .toUpperCase();
  // 음수 포장수량·단가·1개당 무게는 단가를 뒤집거나 0원 줄을 만든다 — 다른 저장 경로(buildRecord)처럼 막는다
  for (const [field, label] of [
    ['baseQuantity', '포장수량'],
    ['pieceWeightGrams', '1개당 무게'],
    ['priceOverride', '수동 단가'],
  ]) {
    const raw = patch[field];
    if (raw != null && raw !== '' && Number.isFinite(Number(raw)) && Number(raw) < 0) {
      throw new Error(`${label}은(는) 0 이상이어야 합니다`);
    }
    if (field === 'baseQuantity' && raw != null && raw !== '' && Number(raw) === 0) {
      throw new Error('포장수량은 0보다 커야 합니다');
    }
  }
  const all = await getAll('cost_ingredients');
  const existing = findIngredientByProductCode(all, productCode);
  const category = (patch.category ?? existing?.category ?? readCategory(existing) ?? '').trim();
  const tags = normalizeTags(patch.tags ?? existing?.tags ?? readTags(existing));
  const photos =
    patch.photos !== undefined || patch.photo !== undefined
      ? normalizeIngredientPhotos(patch.photos, patch.photo)
      : normalizeIngredientPhotos(existing?.photos, existing?.photo);
  const record = {
    ...(existing || {}),
    productCode,
    ingredientName: patch.ingredientName ?? existing?.ingredientName ?? '',
    category,
    tags,
    manufacturer: patch.manufacturer ?? existing?.manufacturer ?? '',
    discontinued: patch.discontinued ?? existing?.discontinued ?? false,
    freeProvided: patch.freeProvided ?? existing?.freeProvided ?? false,
    // baseQuantity/pieceWeightGrams는 "빈 값으로 지우기"가 정상 동작이다 — 폼이 필드를 비우면
    // null을 명시적으로 보낸다. `!= null`로 걸러내면 그 null이 existing 값으로 되돌아가
    // 포장수량/1개당 g을 지울 수 없게 된다. patch에 키가 아예 없을 때만(undefined) 기존값을 쓴다.
    // (Number(null) === 0은 유한값이라 곧장 Number.isFinite로 넘기면 null이 0으로 바뀐다 — 먼저 걸러낸다.)
    baseQuantity:
      patch.baseQuantity !== undefined
        ? patch.baseQuantity === null || patch.baseQuantity === ''
          ? null
          : Number.isFinite(Number(patch.baseQuantity))
            ? Number(patch.baseQuantity)
            : null
        : (existing?.baseQuantity ?? null),
    baseUnitType: patch.baseUnitType ?? existing?.baseUnitType ?? 'g',
    pieceWeightGrams:
      patch.pieceWeightGrams !== undefined
        ? patch.pieceWeightGrams === null || patch.pieceWeightGrams === ''
          ? null
          : Number.isFinite(Number(patch.pieceWeightGrams))
            ? Number(patch.pieceWeightGrams)
            : null
        : (existing?.pieceWeightGrams ?? null),
    taxType: patch.taxType ?? existing?.taxType ?? '과세',
    note: patch.note ?? existing?.note ?? '',
    photos,
    photo: null,
    priceOverride:
      patch.priceOverride != null && patch.priceOverride !== ''
        ? Number.isFinite(Number(patch.priceOverride))
          ? Number(patch.priceOverride)
          : null
        : patch.priceOverride === '' || patch.priceOverride === null
          ? null
          : (existing?.priceOverride ?? null),
    supplierId: patch.supplierId ?? existing?.supplierId ?? null,
    supplierName: patch.supplierName ?? existing?.supplierName ?? null,
    isManual: existing?.isManual ?? false,
    isSeeded: existing?.isSeeded ?? false,
    temperature:
      patch.temperature !== undefined
        ? (patch.temperature || '').trim() || null
        : (existing?.temperature ?? null),
    originHidden:
      patch.originHidden !== undefined
        ? patch.originHidden === true
        : (existing?.originHidden ?? false),
    originNone:
      patch.originNone !== undefined ? patch.originNone === true : (existing?.originNone ?? false),
    scope: patch.scope !== undefined ? (patch.scope || '').trim() : (existing?.scope ?? ''),
    origin:
      patch.origin !== undefined
        ? normalizeOrigin(patch.origin)
        : normalizeOrigin(existing?.origin),
    allergenNone:
      patch.allergenNone !== undefined
        ? patch.allergenNone === true
        : (existing?.allergenNone ?? false),
    allergens:
      patch.allergens !== undefined
        ? Array.isArray(patch.allergens)
          ? [...patch.allergens]
          : []
        : (existing?.allergens ?? []),
    updatedAt: new Date().toISOString(),
  };
  await runTransaction(['cost_ingredients'], 'readwrite', tx => {
    store(tx).put(record);
  });
  emitPriceChange();
}
