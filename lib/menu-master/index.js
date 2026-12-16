/**
 * lib/menu-master/index.js
 *
 * 메뉴 마스터가 모든 모듈의 메인 데이터 소스.
 * 흐름: 메뉴 마스터 → cost_selling_prices (단방향)
 *
 * 다른 모듈은 menuCode를 키로 마스터를 참조.
 */

import {
  getAllMenuMaster,
  getMenuMasterMap,
  getMenuNameToCodeMap,
  upsertMenuMaster,
  deleteMenuMaster,
  getMenuDeletePlan,
  resetAllMenuMaster,
  setMenuMasterStatus,
  setMenuMasterStatusMany,
} from './store';

import { getAll, runTransaction, hasStore } from '@/lib/db';
import { parseCategoryFromCode } from '@/lib/cost/menu-price/code';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { syncMenuPriceToTrend } from '@/lib/archive/price-trend-sync';

export {
  getAllMenuMaster,
  getMenuMasterMap,
  getMenuNameToCodeMap,
  upsertMenuMaster,
  deleteMenuMaster,
  getMenuDeletePlan,
  resetAllMenuMaster,
  setMenuMasterStatus,
  setMenuMasterStatusMany,
};

function optionalFinitePrice(value) {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * cost_selling_prices 배열로 menu_master를 동기화.
 * 단가 테이블 CRUD 직후 자동 호출됨.
 * 효율을 위해 기존 마스터를 한 번만 읽고 단일 트랜잭션으로 일괄 처리.
 * 기존 메뉴는 menu_master를 기준으로 삼고 price만 갱신한다.
 * 메뉴명/분류/규격/상태/메모/숨김 같은 운영 필드는 판매가 업로드로 덮지 않는다.
 *
 * @param {object[]} priceRows - cost_selling_prices 의 현재 전체 레코드
 * @returns {Promise<{ synced: number, created: number, priceUpdated: number, unchanged: number, duplicateMenuCodes: string[] }>}
 */
export async function syncMenuMasterFromPrices(priceRows, options = {}) {
  if (!options?.skipAdminGuard) await assertActiveAdmin('메뉴마스터 판매가 동기화');
  if (!hasStore('menu_master')) return emptyMasterSyncResult();
  if (!(priceRows || []).some(p => p.menuCode)) return emptyMasterSyncResult();

  const plan = planMenuMasterSyncFromPrices(await getAll('menu_master'), priceRows);
  if (plan.toUpsert.length > 0) {
    await runTransaction(['menu_master'], 'readwrite', tx => {
      writeMenuMasterSyncPlan(tx.objectStore('menu_master'), plan);
    });
  }
  await syncMasterPriceTrends(plan);
  return plan.result;
}

function emptyMasterSyncResult() {
  return {
    synced: 0,
    created: 0,
    priceUpdated: 0,
    unchanged: 0,
    duplicateMenuCodes: [],
  };
}

/** 계획한 메뉴마스터 변경을 (호출한 쪽의) 트랜잭션 store에 쓴다 */
export function writeMenuMasterSyncPlan(store, plan) {
  for (const r of plan.toUpsert) {
    if (r.id != null) store.put(r);
    else store.add(r);
  }
}

/** 메뉴마스터 판매가가 바뀐 메뉴를 가격 추이에 남긴다(메뉴마스터 저장이 끝난 뒤) */
export async function syncMasterPriceTrends(plan) {
  for (const { previousPrice, record } of plan.trendChanges) {
    await syncMenuPriceToTrend(previousPrice, record);
  }
}

/**
 * syncMenuMasterFromPrices의 순수 계산 — DB를 쓰지 않는다. 판매가 일괄 교체는 이 계획을
 * 판매가와 같은 트랜잭션에서 써서, 중간에 실패하면 둘 다 바뀌지 않게 한다.
 */
export function planMenuMasterSyncFromPrices(existing, priceRows, now = new Date().toISOString()) {
  const rows = (priceRows || []).filter(p => p.menuCode);
  const masterByCode = new Map((existing || []).filter(r => r.menuCode).map(r => [r.menuCode, r]));

  // priceRows 내 중복 menuCode 는 마지막 항목만 사용 (unique index 충돌 방지)
  const deduped = new Map();
  const duplicateCodes = new Set();
  for (const p of rows) {
    const code = (p.menuCode || '').trim();
    if (!code) continue;
    if (deduped.has(code)) duplicateCodes.add(code);
    deduped.set(code, p);
  }

  let created = 0;
  let priceUpdated = 0;
  let unchanged = 0;
  const toUpsert = [];
  const trendChanges = [];

  for (const p of deduped.values()) {
    const code = (p.menuCode || '').trim();
    const parsed = parseCategoryFromCode(code);
    const prev = masterByCode.get(code);
    const price = optionalFinitePrice(p.price);
    const size = p.size && p.size !== '단일' ? p.size : null;
    if (prev) {
      const prevPrice = optionalFinitePrice(prev.price);
      const category = (parsed.category || prev.category || p.category || '').trim();
      const subCategory = (parsed.subCategory || prev.subCategory || '').trim();
      if (prevPrice === price && prev.category === category && prev.subCategory === subCategory) {
        unchanged++;
        continue;
      }
      priceUpdated++;
      const next = { ...prev, category, subCategory, price, updatedAt: now };
      toUpsert.push(next);
      if (prevPrice !== price) trendChanges.push({ previousPrice: prevPrice, record: next });
      continue;
    }

    created++;
    const record = {
      menuCode: code,
      menuName: (p.menuName || '').trim(),
      category: (parsed.category || p.category || '').trim(),
      subCategory: parsed.subCategory || '',
      size,
      price,
      status: 'active',
      source: 'price-sync',
      displayOrder: 0,
      note: '',
      updatedAt: now,
    };
    toUpsert.push(record);
  }

  // priceRows에서 사라진(코드가 더 이상 없는) 기존 마스터는 판매가가 없어졌다는 뜻이므로
  // 옛 price를 그대로 두면 원가율/마진 계산이 존재하지 않는 가격을 기준으로 틀어진다.
  for (const [code, prev] of masterByCode) {
    if (deduped.has(code)) continue;
    if (prev.status === 'discontinued') continue;
    if (optionalFinitePrice(prev.price) == null) continue;
    priceUpdated++;
    toUpsert.push({ ...prev, price: null, updatedAt: now });
  }

  return {
    toUpsert,
    trendChanges,
    result: {
      synced: created + priceUpdated,
      created,
      priceUpdated,
      unchanged,
      duplicateMenuCodes: [...duplicateCodes],
    },
  };
}

const PRICE_RECORD_FIELDS = ['menuName', 'category', 'size', 'price', 'note'];

/** 판매가 행이 마스터에서 만든 값과 같은지(수정 시각 제외). 빈 값(undefined/null/'')은 같은 것으로 본다 */
function isSamePriceRecord(existing, record) {
  return PRICE_RECORD_FIELDS.every(
    field => String(existing[field] ?? '') === String(record[field] ?? '')
  );
}

/**
 * 메뉴 마스터 → cost_selling_prices 동기화 (마스터가 메인).
 * price가 있는 항목만 판매가 테이블에 반영.
 * status=discontinued 항목은 판매가 테이블에서 제거.
 *
 * menuCodes를 주면 그 메뉴만 반영한다.
 *
 * @returns {{ pushed: number, removed: number }}
 */
export async function pushMasterToPrices(options = {}) {
  if (!options?.skipAdminGuard) await assertActiveAdmin('메뉴마스터 판매가 반영');
  if (!hasStore('menu_master') || !hasStore('cost_selling_prices')) {
    return { pushed: 0, removed: 0 };
  }

  const onlyCodes = options?.menuCodes ? new Set(options.menuCodes) : null;
  const masters = (await getAllMenuMaster()).filter(m => !onlyCodes || onlyCodes.has(m.menuCode));
  const priceRows = await getAll('cost_selling_prices');
  const priceMap = new Map(priceRows.filter(r => r.menuCode).map(r => [r.menuCode, r]));

  const now = new Date().toISOString();
  const toPut = [];
  const toAdd = [];
  const toDelete = [];

  for (const m of masters) {
    if (!m.menuCode) continue;

    if (m.status === 'discontinued') {
      const existing = priceMap.get(m.menuCode);
      if (existing) toDelete.push(existing.id);
      continue;
    }

    const existing = priceMap.get(m.menuCode);
    const record = {
      menuCode: m.menuCode,
      menuName: m.menuName,
      category: m.category || '',
      size: m.size || '단일',
      price: m.price,
      note: m.note || '',
      updatedAt: now,
    };
    // 이미 같은 값이면 다시 쓰지 않는다. 전부 다시 쓰면 메뉴 하나만 저장해도 판매가 전체(약 90건)가
    // 서버 전송 대기열에 들어가고, 바뀌지 않은 행의 수정 시각까지 모두 오늘로 바뀐다.
    if (existing) {
      if (!isSamePriceRecord(existing, record)) toPut.push({ ...existing, ...record });
    } else {
      toAdd.push(record);
    }
  }

  if (toPut.length + toAdd.length + toDelete.length > 0) {
    await runTransaction(['cost_selling_prices'], 'readwrite', tx => {
      const store = tx.objectStore('cost_selling_prices');
      for (const r of toPut) store.put(r);
      for (const r of toAdd) store.add(r);
      for (const id of toDelete) store.delete(id);
    });
  }

  return { pushed: toPut.length + toAdd.length, removed: toDelete.length };
}

/** 단종 해제: 상태를 되돌리고, 단종 때 지운 판매가를 메뉴마스터에서 다시 만든다. */
export async function reactivateMenus(ids) {
  const result = await setMenuMasterStatusMany(ids, 'active');
  await pushMasterToPrices({ menuCodes: result.menuCodes });
  return result;
}

/**
 * [레거시 / 일회성 가져오기]
 * cost_selling_prices → menu_master 로 가격 정보를 역으로 임포트.
 * 기존 판매가 데이터를 마스터에 병합할 때 한 번만 사용.
 */
export async function importPricesToMaster() {
  await assertActiveAdmin('판매가 메뉴마스터 가져오기');
  if (!hasStore('cost_selling_prices')) return { imported: 0 };
  const prices = await getAll('cost_selling_prices');
  let imported = 0;
  for (const p of prices) {
    if (!p.menuCode) continue;
    await upsertMenuMaster(
      {
        menuCode: p.menuCode,
        menuName: p.menuName,
        category: p.category || '',
        size: p.size !== '단일' ? p.size : null,
        price: p.price,
        status: 'active',
        source: 'price-import',
      },
      { skipAdminGuard: true }
    );
    imported++;
  }
  return { imported };
}
