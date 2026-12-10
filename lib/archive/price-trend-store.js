/**
 * lib/archive/price-trend-store.js — 가격 추이 자료 저장·수정 (공유 main DB)
 *
 * 화면은 이 파일의 함수만 부른다. 쓰기는 모두 관리자만 가능하고(assertActiveAdmin),
 * 여러 행을 바꾸는 작업은 한 트랜잭션으로 처리해 중간에 멈춰도 반쪽 상태가 남지 않게 한다.
 */
import {
  initSharedDB,
  sharedBulkPut,
  sharedGetAll,
  sharedHasStore,
  sharedRunTransaction,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import {
  PIZZA_SERIES,
  SIDE_SERIES,
  buildPizzaPriceSeed,
  pointId,
} from '@/lib/archive/pizza-price-seed';
import { PRICE_SIZES, isValidMonth } from '@/lib/archive/price-trend';

const MENUS = 'archive_price_menus';
const POINTS = 'archive_price_points';

async function ready() {
  await initSharedDB();
  if (!sharedHasStore(MENUS) || !sharedHasStore(POINTS)) {
    throw new Error('아카이브 저장소를 찾을 수 없습니다. 페이지를 새로고침해 주세요.');
  }
}

function cleanText(value) {
  return String(value ?? '').trim();
}

export async function loadPriceTrendData(series = PIZZA_SERIES) {
  await initSharedDB();
  if (!sharedHasStore(MENUS) || !sharedHasStore(POINTS)) return { menus: [], points: [] };
  const [menus, points] = await Promise.all([sharedGetAll(MENUS), sharedGetAll(POINTS)]);
  return {
    menus: menus.filter(menu => menu.seriesKey === series),
    points: points.filter(point => point.seriesKey === series),
  };
}

export const loadPizzaPriceData = () => loadPriceTrendData(PIZZA_SERIES);
export const loadSidePriceData = () => loadPriceTrendData(SIDE_SERIES);

/** 비어 있을 때만 최초 자료(2026-12 기준 표)를 넣는다. 이미 자료가 있으면 덮어쓰지 않는다. */
export async function importPizzaPriceSeed() {
  await assertActiveAdmin('가격 추이 자료 불러오기');
  await ready();
  const existing = await loadPizzaPriceData();
  if (existing.menus.length > 0 || existing.points.length > 0) {
    throw new Error('이미 가격 추이 자료가 있어 불러오지 않았습니다.');
  }
  const { menus, points } = buildPizzaPriceSeed();
  await sharedBulkPut(MENUS, menus);
  await sharedBulkPut(POINTS, points);
  return { menus: menus.length, points: points.length };
}

/** 한 칸의 가격을 저장한다. price가 null이면 그 칸을 비운다(판매 안 함). */
export async function savePricePoint({ menuId, month, size, price, series = PIZZA_SERIES }) {
  await assertActiveAdmin('가격 추이 수정');
  await ready();
  if (!menuId || !isValidMonth(month) || !PRICE_SIZES.includes(size)) {
    throw new Error('수정할 칸 정보가 올바르지 않습니다.');
  }
  const id = pointId(menuId, month, size);
  await sharedRunTransaction([POINTS], 'readwrite', tx => {
    const store = tx.objectStore(POINTS);
    if (price == null) store.delete(id);
    else {
      store.put({
        id,
        seriesKey: series,
        menuId,
        effectiveMonth: month,
        size,
        price: Number(price),
        updatedAt: new Date().toISOString(),
      });
    }
  });
}

/**
 * 새 가격 시점(열)을 추가한다. 가장 가까운 이전 시점의 가격을 그대로 복사해 시작하므로,
 * 바뀐 메뉴만 고치면 된다. 같은 달이 이미 있으면 거부한다.
 */
export async function addPricePeriod(month, series = PIZZA_SERIES) {
  await assertActiveAdmin('가격 시점 추가');
  await ready();
  if (!isValidMonth(month)) throw new Error('시점은 연-월(예: 2027-03)로 입력해 주세요.');
  const { points } = await loadPriceTrendData(series);
  const months = [...new Set(points.map(point => point.effectiveMonth))].sort();
  if (months.includes(month)) throw new Error('이미 있는 시점입니다.');
  const source =
    [...months].reverse().find(value => value < month) ?? months.find(value => value > month);
  const now = new Date().toISOString();
  const copies = points
    .filter(point => point.effectiveMonth === source)
    .map(point => ({
      ...point,
      id: pointId(point.menuId, month, point.size),
      effectiveMonth: month,
      updatedAt: now,
    }));
  if (copies.length === 0)
    throw new Error('복사할 이전 시점이 없습니다. 먼저 메뉴와 가격을 입력해 주세요.');
  await sharedBulkPut(POINTS, copies);
  return { copiedFrom: source, count: copies.length };
}

export async function removePricePeriod(month, series = PIZZA_SERIES) {
  await assertActiveAdmin('가격 시점 삭제');
  await ready();
  const { points } = await loadPriceTrendData(series);
  const ids = points.filter(point => point.effectiveMonth === month).map(point => point.id);
  if (ids.length === 0) return 0;
  await sharedRunTransaction([POINTS], 'readwrite', tx => {
    const store = tx.objectStore(POINTS);
    ids.forEach(id => store.delete(id));
  });
  return ids.length;
}

/** 메뉴를 같은 구분의 맨 아래에 추가한다(새 구분이면 표의 맨 끝). 표시 순서는 1부터 다시 매긴다. */
export async function addPriceMenu({ groupName, menuName, isBase = false, series = PIZZA_SERIES }) {
  await assertActiveAdmin('가격 추이 메뉴 추가');
  await ready();
  const group = cleanText(groupName);
  const name = cleanText(menuName);
  if (!group || !name) throw new Error('구분과 메뉴명을 입력해 주세요.');
  const { menus } = await loadPriceTrendData(series);
  if (menus.some(menu => menu.groupName === group && menu.menuName === name)) {
    throw new Error('같은 구분에 같은 이름의 메뉴가 이미 있습니다.');
  }
  const ordered = [...menus].sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
  const lastInGroup = ordered.map(menu => menu.groupName).lastIndexOf(group);
  const now = new Date().toISOString();
  const created = {
    id: `pzm-${globalThis.crypto.randomUUID().slice(0, 8)}`,
    seriesKey: series,
    groupName: group,
    menuName: name,
    displayOrder: 0,
    isBase: Boolean(isBase),
    createdAt: now,
    updatedAt: now,
  };
  ordered.splice(lastInGroup < 0 ? ordered.length : lastInGroup + 1, 0, created);
  await sharedBulkPut(
    MENUS,
    ordered.map((menu, index) => ({ ...menu, displayOrder: index + 1 }))
  );
  return created.id;
}

export async function updatePriceMenu(menuId, changes, series = PIZZA_SERIES) {
  await assertActiveAdmin('가격 추이 메뉴 수정');
  await ready();
  const { menus } = await loadPriceTrendData(series);
  const menu = menus.find(item => item.id === menuId);
  if (!menu) throw new Error('수정할 메뉴를 찾지 못했습니다.');
  const next = { ...menu, updatedAt: new Date().toISOString() };
  if ('menuName' in changes) {
    const name = cleanText(changes.menuName);
    if (!name) throw new Error('메뉴명을 입력해 주세요.');
    next.menuName = name;
  }
  if ('isBase' in changes) next.isBase = Boolean(changes.isBase);
  await sharedBulkPut(MENUS, [next]);
}

/** 메뉴와 그 메뉴의 모든 가격 칸을 함께 지운다. */
export async function removePriceMenu(menuId, series = PIZZA_SERIES) {
  await assertActiveAdmin('가격 추이 메뉴 삭제');
  await ready();
  const { points } = await loadPriceTrendData(series);
  const ids = points.filter(point => point.menuId === menuId).map(point => point.id);
  await sharedRunTransaction([MENUS, POINTS], 'readwrite', tx => {
    tx.objectStore(MENUS).delete(menuId);
    const store = tx.objectStore(POINTS);
    ids.forEach(id => store.delete(id));
  });
  return ids.length;
}
