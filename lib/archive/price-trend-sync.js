/**
 * lib/archive/price-trend-sync.js — 메뉴마스터 판매가 변경을 가격 추이 표에 기록한다.
 *
 * - 피자: 표에 이미 있는 메뉴만이 아니라 프리미엄 스페셜·프리미엄·오리지널(→ 클래식 오리지널)이면 자동으로 올린다.
 *   하프앤하프·프로모션 피자는 표에서 제외하는 메뉴라 건드리지 않는다.
 * - 사이드: 단일 규격이라 L 칸 하나에만 기록한다. 표에 없는 메뉴는 구분(소분류)과 함께 새로 추가한다.
 * - 가격이 바뀐 달의 열이 없으면 직전 열을 복사해 만든 뒤, 바뀐 칸만 고친다.
 * - 7번가(main) 브랜드의 메뉴마스터만 반영한다(가격 추이 자료는 main DB에 공유 저장).
 */
import { getActiveBrandId } from '@/lib/active-brand';
import { PIZZA_SERIES, SIDE_SERIES, pointId } from '@/lib/archive/pizza-price-seed';
import {
  addPriceMenu,
  addPricePeriod,
  loadPriceTrendData,
  savePricePoint,
} from '@/lib/archive/price-trend-store';
import { MENU_CATEGORY } from '@/lib/menu-categories';

const PIZZA_GROUP_BY_SUBCATEGORY = {
  '프리미엄 스페셜': '프리미엄 스페셜',
  프리미엄: '프리미엄',
  오리지널: '클래식 오리지널',
};

function squash(value) {
  return String(value ?? '').replace(/\s+/g, '');
}

/** 메뉴마스터 행 → 가격 추이 칸 정보. 추이에 올리지 않는 메뉴면 null. */
export function priceTrendTarget(record) {
  if (!record || record.status !== 'active') return null;
  const category = String(record.category ?? '');
  const name = String(record.menuName ?? '').trim();
  if (!name) return null;
  if (category.startsWith(MENU_CATEGORY.PIZZA)) {
    const size = String(record.size ?? '').toUpperCase();
    const group = PIZZA_GROUP_BY_SUBCATEGORY[String(record.subCategory ?? '').trim()];
    if (!group || (size !== 'L' && size !== 'R')) return null;
    return {
      series: PIZZA_SERIES,
      group,
      name: name.replace(/\s*피자(\s*[LR])?$/i, '').trim(),
      size,
    };
  }
  if (category === MENU_CATEGORY.SIDE) {
    return {
      series: SIDE_SERIES,
      group: String(record.subCategory ?? '').trim() || '기타',
      name,
      size: 'L',
    };
  }
  return null;
}

export function currentMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * 한 메뉴의 판매가를 해당 달 열에 기록한다. 이미 같은 가격이면 아무것도 하지 않는다.
 * @returns {Promise<{ recorded: boolean, month?: string }>}
 */
export async function recordPriceInTrend(target, price, month = currentMonth()) {
  const data = await loadPriceTrendData(target.series);
  const menu = data.menus.find(item => squash(item.menuName) === squash(target.name));
  const menuId =
    menu?.id ??
    (await addPriceMenu({
      groupName: target.group,
      menuName: target.name,
      series: target.series,
    }));
  const existing = data.points.find(point => point.id === pointId(menuId, month, target.size));
  if (existing?.price === price) return { recorded: false };
  const months = new Set(data.points.map(point => point.effectiveMonth));
  if (months.size > 0 && !months.has(month)) await addPricePeriod(month, target.series);
  await savePricePoint({ menuId, month, size: target.size, price, series: target.series });
  return { recorded: true, month };
}

/** 메뉴마스터 저장 직후 호출 — 판매가가 바뀐 경우에만 가격 추이에 반영한다. */
export async function syncMenuPriceToTrend(previousPrice, record) {
  if (getActiveBrandId() !== 'main') return { recorded: false };
  const price = record?.price;
  if (price == null || price === previousPrice) return { recorded: false };
  const target = priceTrendTarget(record);
  if (!target) return { recorded: false };
  try {
    return await recordPriceInTrend(target, price);
  } catch (error) {
    throw new Error(
      `메뉴마스터는 저장됐지만 가격 추이 기록에 실패했습니다: ${error?.message || String(error)}`,
      { cause: error }
    );
  }
}

/** 사이드 가격 추이가 비어 있을 때, 지금 메뉴마스터의 사이드 판매가로 첫 열을 만든다. */
export async function importSidePricesFromMaster(menuRows, month = currentMonth()) {
  if (getActiveBrandId() !== 'main') {
    throw new Error('사이드 가격은 7번가 브랜드의 메뉴마스터에서만 불러올 수 있습니다.');
  }
  const data = await loadPriceTrendData(SIDE_SERIES);
  if (data.menus.length > 0 || data.points.length > 0) {
    throw new Error('이미 사이드 가격 추이 자료가 있어 불러오지 않았습니다.');
  }
  const targets = menuRows
    .map(row => ({ target: priceTrendTarget(row), price: row.price }))
    .filter(item => item.target?.series === SIDE_SERIES && item.price != null);
  for (const { target, price } of targets) {
    await recordPriceInTrend(target, price, month);
  }
  return targets.length;
}
