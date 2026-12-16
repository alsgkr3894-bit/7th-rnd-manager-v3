/**
 * lib/cost/menu-price/store.js — cost_selling_prices CRUD
 *
 * 레코드 구조:
 *   id         autoIncrement PK
 *   menuName   메뉴명 (예: '슈퍼콤비네이션')
 *   category   분류 ('피자' | '1인피자' | '사이드' | '세트박스' | '')
 *   size       규격 ('L' | 'R' | '단일')
 *   price      판매가 (정수원, 부가세포함)
 *   note       비고
 *   updatedAt  ISO
 */

import { getAll, runTransaction, hasStore } from '@/lib/db';
import { generateMenuCode, generateMenuCodesForBatch } from './code';
import {
  planMenuMasterSyncFromPrices,
  syncMasterPriceTrends,
  syncMenuMasterFromPrices,
  writeMenuMasterSyncPlan,
} from '@/lib/menu-master';
import {
  checkMenuPriceItems,
  findMenuPriceExistingConflicts,
  normalizeMenuPriceCode,
} from './parse';
import { getMenuCodeRank } from '@/lib/menu-categories';
import { assertActiveAdmin } from '@/lib/auth/guard';

const STORE = 'cost_selling_prices';
const s = tx => tx.objectStore(STORE);

function optionalRoundedPrice(value) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

async function _syncAfter(rows) {
  try {
    return await syncMenuMasterFromPrices(rows, { skipAdminGuard: true });
  } catch (err) {
    const message = err?.message || String(err);
    console.error('[menu-master sync]', err);
    return {
      synced: 0,
      created: 0,
      priceUpdated: 0,
      unchanged: 0,
      duplicateMenuCodes: [],
      error: `메뉴마스터 동기화 실패: ${message}`,
    };
  }
}

export async function getAllMenuPrices() {
  if (!hasStore(STORE)) return [];
  const rows = await getAll(STORE);
  return rows.sort((a, b) => {
    const ra = getMenuCodeRank(a.menuCode);
    const rb = getMenuCodeRank(b.menuCode);
    if (ra !== rb) return ra - rb;
    const na = a.menuName || '',
      nb = b.menuName || '';
    if (na !== nb) return na.localeCompare(nb, 'ko');
    return (a.size || '').localeCompare(b.size || '', 'ko');
  });
}

export async function addMenuPrice(data) {
  await assertActiveAdmin('판매가 추가');
  if (!hasStore(STORE)) throw new Error(`${STORE} store 없음`);
  const existing = await getAll(STORE);
  const menuCode = data.menuCode || generateMenuCode(data, existing);
  await runTransaction([STORE], 'readwrite', tx => {
    s(tx).add(buildRecord({ ...data, menuCode }));
  });
  const allAfter = await getAll(STORE);
  const sync = await _syncAfter(allAfter);
  return { menuCode, sync };
}

export async function updateMenuPrice(id, data) {
  await assertActiveAdmin('판매가 수정');
  if (!hasStore(STORE)) throw new Error(`${STORE} store 없음`);
  const all = await getAll(STORE);
  const existing = all.find(r => r.id === id);
  if (!existing) throw new Error('항목을 찾을 수 없습니다');
  await runTransaction([STORE], 'readwrite', tx => {
    s(tx).put({ ...existing, ...buildRecord(data), id });
  });
  const allAfter = await getAll(STORE);
  const sync = await _syncAfter(allAfter);
  return { sync };
}

export async function deleteMenuPrice(id) {
  await assertActiveAdmin('판매가 삭제');
  if (!hasStore(STORE)) throw new Error(`${STORE} store 없음`);
  await runTransaction([STORE], 'readwrite', tx => {
    s(tx).delete(id);
  });
  const allAfter = await getAll(STORE);
  const sync = await _syncAfter(allAfter);
  return { sync };
}

/** 전체 초기화 (업로드 일괄 교체 전 호출) */
export async function resetAllMenuPrices() {
  await assertActiveAdmin('판매가 전체 초기화');
  if (!hasStore(STORE)) return { deleted: 0 };
  const all = await getAll(STORE);
  const count = all.length;
  await runTransaction([STORE], 'readwrite', tx => {
    tx.objectStore(STORE).clear();
  });
  return { deleted: count };
}

async function existingMenuMasterRows() {
  return hasStore('menu_master') ? getAll('menu_master') : [];
}

class MenuPriceUploadError extends Error {
  constructor(failed) {
    super(
      `판매가 업로드 오류 ${failed.length}건 — 반영하지 않았습니다: ${failed
        .slice(0, 3)
        .map(f => `${f.rowIndex}행 ${f.reason}`)
        .join(' / ')}`
    );
    this.name = 'MenuPriceUploadError';
    this.failed = failed;
  }
}

async function loadReplacementContext(items) {
  const existingMaster = await existingMenuMasterRows();
  const existingPrices = hasStore(STORE) ? await getAll(STORE) : [];
  const normalized = (items || []).map(item => ({
    ...item,
    menuCode: normalizeMenuPriceCode(item.menuCode),
  }));
  const failed = [
    ...checkMenuPriceItems(normalized),
    ...findMenuPriceExistingConflicts(normalized, existingMaster, existingPrices),
  ].sort((a, b) => a.rowIndex - b.rowIndex);
  const records = generateMenuCodesForBatch(normalized, existingMaster).map(buildRecord);
  return { existingMaster, existingPrices, failed, records };
}

/**
 * 일괄 교체 — 기존 데이터를 모두 삭제하고 새 행 추가.
 * 업로드 미리보기 확인 후 사용자가 명시적으로 호출.
 * 한 행이라도 규칙에 어긋나면 아무것도 쓰지 않고 던진다. 판매가 교체와 메뉴마스터 판매가 반영을
 * 한 트랜잭션에서 써서, 중간에 실패하면 기존 판매가·메뉴마스터가 그대로 남는다.
 * @param {Array<object>} items - parseMenuPriceRows().success
 */
export async function replaceAllMenuPrices(items) {
  await assertActiveAdmin('판매가 일괄 교체');
  if (!hasStore(STORE)) throw new Error(`${STORE} store 없음`);
  const { existingMaster, failed, records } = await loadReplacementContext(items);
  if (failed.length > 0) throw new MenuPriceUploadError(failed);
  const withMaster = hasStore('menu_master');
  const plan = withMaster ? planMenuMasterSyncFromPrices(existingMaster, records) : null;
  await runTransaction(withMaster ? [STORE, 'menu_master'] : [STORE], 'readwrite', tx => {
    const store = tx.objectStore(STORE);
    store.clear();
    for (const r of records) store.add(r);
    if (plan) writeMenuMasterSyncPlan(tx.objectStore('menu_master'), plan);
  });
  const sync = plan
    ? { ...plan.result }
    : { synced: 0, created: 0, priceUpdated: 0, unchanged: 0, duplicateMenuCodes: [] };
  if (plan) {
    try {
      await syncMasterPriceTrends(plan);
    } catch (err) {
      console.error('[menu-price] price trend sync failed', err);
      sync.error = `가격 추이 기록 실패: ${err?.message || String(err)}`;
    }
  }
  return { replaced: records.length, sync };
}

function previewItem(record, prev) {
  return {
    menuCode: record.menuCode,
    menuName: record.menuName,
    size: record.size,
    price: record.price,
    previousPrice: prev ? (prev.price ?? null) : null,
  };
}

/**
 * 전체 교체 미리보기 — 신규·수정(가격·이름 등 변경)·유지·삭제 목록과 기존 데이터 충돌 오류.
 */
export async function previewMenuPriceReplacement(items) {
  const { existingPrices, failed, records } = await loadReplacementContext(items);
  const existingByCode = new Map(
    existingPrices
      .filter(row => normalizeMenuPriceCode(row.menuCode))
      .map(row => [normalizeMenuPriceCode(row.menuCode), row])
  );
  const nextCodes = new Set(records.map(row => row.menuCode).filter(Boolean));
  const createdItems = [];
  const updatedItems = [];
  let unchanged = 0;
  for (const record of records) {
    const prev = existingByCode.get(record.menuCode);
    if (!prev) createdItems.push(previewItem(record, null));
    else if (
      ['menuName', 'category', 'size', 'price', 'note'].some(
        field => String(prev[field] ?? '') !== String(record[field] ?? '')
      )
    )
      updatedItems.push(previewItem(record, prev));
    else unchanged++;
  }
  const removedItems = existingPrices
    .filter(row => !nextCodes.has(normalizeMenuPriceCode(row.menuCode)))
    .map(row => previewItem({ ...row, price: null }, row));
  return {
    existing: existingPrices.length,
    replacement: records.length,
    retained: records.length - createdItems.length,
    created: createdItems.length,
    removed: removedItems.length,
    unchanged,
    createdItems,
    updatedItems,
    removedItems,
    conflicts: failed,
  };
}

function buildRecord(data) {
  return {
    menuCode: (data.menuCode || '').trim(),
    menuName: (data.menuName || '').trim(),
    category: (data.category || '').trim(),
    size: (data.size || '단일').trim(),
    price: optionalRoundedPrice(data.price),
    note: (data.note || '').trim(),
    updatedAt: new Date().toISOString(),
  };
}
