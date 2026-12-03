/**
 * lib/sales/ranking.js — 단일 월 중분류 순위 (사이즈별 detail 포함)
 */

import { STATUS_CLASSIFIED } from './_stat-helpers.js';
import { asArray, asDisplayText, asFiniteNumber, asObjectArray } from '../ui/prop-guards.js';
import { safeRevenue } from './revenue.js';

/**
 * detailName에서 사이즈 라벨 추출 ('L', 'R', '피자', '변경', '기본' 등).
 * groupName을 접두어로 제거.
 */
export function extractSize(detailName, groupName) {
  const safeDetailName = asDisplayText(detailName);
  const safeGroupName = asDisplayText(groupName);
  if (!safeDetailName) return '기타';
  if (!safeGroupName) return safeDetailName;
  const rest = safeDetailName.startsWith(safeGroupName)
    ? safeDetailName.slice(safeGroupName.length).trim()
    : safeDetailName;
  if (!rest) return '기본';
  return rest;
}

/**
 * 중분류(groupName) 단위 순위 + 각 그룹의 사이즈별 detail 포함.
 *
 * @returns [{ name, category, quantity, revenue, sizes: [{ size, quantity, revenue, share }] }]
 */
export function buildGroupRanking(rows, period) {
  const safeRows = asObjectArray(rows);
  const safePeriod =
    period && typeof period === 'object' && !Array.isArray(period)
      ? {
          year: asFiniteNumber(period.year, 0) ?? 0,
          month: asFiniteNumber(period.month, 0) ?? 0,
        }
      : { year: 0, month: 0 };
  const map = new Map();

  for (const r of safeRows) {
    if (r.status !== STATUS_CLASSIFIED) continue;
    if (
      asFiniteNumber(r.year, 0) !== safePeriod.year ||
      asFiniteNumber(r.month, 0) !== safePeriod.month
    ) {
      continue;
    }
    const groupName =
      asDisplayText(r.groupName) ||
      asDisplayText(r.mappedMenuName) ||
      asDisplayText(r.normalizedMenuName) ||
      asDisplayText(r.rawMenuName) ||
      '(미상)';
    const category = asDisplayText(r.category, '미분류') || '미분류';
    const key = `${groupName}|${category}`;

    let entry = map.get(key);
    if (!entry) {
      entry = { name: groupName, category, quantity: 0, revenue: 0, sizes: new Map() };
      map.set(key, entry);
    }
    const qty = asFiniteNumber(r.quantity, 0) ?? 0;
    const revenue = safeRevenue(r.revenue ?? r.amount ?? r.salesAmount ?? r.totalAmount);
    entry.quantity += qty;
    entry.revenue += revenue;

    const size = extractSize(r.detailName, groupName);
    const sizeEntry = entry.sizes.get(size) || { quantity: 0, revenue: 0 };
    sizeEntry.quantity += qty;
    sizeEntry.revenue += revenue;
    entry.sizes.set(size, sizeEntry);
  }

  return Array.from(map.values())
    .map(g => {
      const sizes = Array.from(g.sizes, ([size, item]) => ({
        size,
        quantity: item.quantity,
        revenue: item.revenue,
        share: g.quantity > 0 ? item.quantity / g.quantity : 0,
      })).sort((a, b) => b.quantity - a.quantity);
      return {
        name: g.name,
        category: g.category,
        quantity: g.quantity,
        revenue: g.revenue,
        sizes,
      };
    })
    .sort((a, b) => b.quantity - a.quantity);
}

const rankKey = menu => `${asDisplayText(menu.name)}|${asDisplayText(menu.category)}`;

/**
 * 순위 변동 비교에 쓰는 순위표. 화면의 순위와 같은 방식(카테고리를 고르면 그 안에서 1위부터)으로 센다.
 * 판매량이 0 이하인 메뉴는 순위에 든 것으로 보지 않는다.
 *
 * @param {Array<object>} ranking buildGroupRanking() 결과
 * @param {string|null} [category]
 * @returns {Map<string, number>} 키는 rankKeyOf 와 같은 '이름|카테고리'
 */
export function buildRankMap(ranking, category) {
  const selected = asDisplayText(category);
  const ranked = asObjectArray(ranking).filter(
    menu =>
      (!selected || asDisplayText(menu.category) === selected) &&
      (asFiniteNumber(menu.quantity, 0) ?? 0) > 0
  );
  return new Map(ranked.map((menu, index) => [rankKey(menu), index + 1]));
}

export function findRank(rankMap, menu) {
  return rankMap?.get(rankKey(menu ?? {})) ?? null;
}

/**
 * @returns {{ type: 'up'|'down'|'same'|'new', steps: number }} 순위 숫자가 작아지면 상승
 */
export function describeRankChange(rank, prevRank) {
  const current = asFiniteNumber(rank, null);
  const previous = asFiniteNumber(prevRank, null);
  if (current == null || previous == null) return { type: 'new', steps: 0 };
  const diff = previous - current;
  if (diff === 0) return { type: 'same', steps: 0 };
  return { type: diff > 0 ? 'up' : 'down', steps: Math.abs(diff) };
}

/**
 * 표·엑셀·공유 글에 쓰는 짧은 순위 변동 표기. prevRank가 undefined면 비교할 기간 자료가
 * 없는 것이라 빈 문자열을 돌려준다(null은 '직전 기간에 판매 없음' = 신규 진입).
 *
 * @returns {string} '▲1' | '▼2' | '–' | '신규' | ''
 */
export function formatRankChange(rank, prevRank) {
  if (prevRank === undefined) return '';
  const { type, steps } = describeRankChange(rank, prevRank);
  if (type === 'up') return `▲${steps}`;
  if (type === 'down') return `▼${steps}`;
  return type === 'same' ? '–' : '신규';
}

/**
 * 여러 buildGroupRanking() 결과(월별)를 그룹명+카테고리 기준으로 합산한다.
 * 분기·연 단위처럼 여러 달을 하나의 기간으로 묶어 보여줄 때 사용한다.
 * @param {Array<Array<object>>} rankingArrays
 */
export function mergeGroupRankings(rankingArrays) {
  const map = new Map();

  for (const ranking of asArray(rankingArrays)) {
    for (const g of asObjectArray(ranking)) {
      const key = `${g.name}|${g.category}`;
      let entry = map.get(key);
      if (!entry) {
        entry = { name: g.name, category: g.category, quantity: 0, revenue: 0, sizes: new Map() };
        map.set(key, entry);
      }
      entry.quantity += asFiniteNumber(g.quantity, 0) ?? 0;
      entry.revenue += asFiniteNumber(g.revenue, 0) ?? 0;
      for (const s of asObjectArray(g.sizes)) {
        const sizeEntry = entry.sizes.get(s.size) || { quantity: 0, revenue: 0 };
        sizeEntry.quantity += asFiniteNumber(s.quantity, 0) ?? 0;
        sizeEntry.revenue += asFiniteNumber(s.revenue, 0) ?? 0;
        entry.sizes.set(s.size, sizeEntry);
      }
    }
  }

  return Array.from(map.values())
    .map(g => {
      const sizes = Array.from(g.sizes, ([size, item]) => ({
        size,
        quantity: item.quantity,
        revenue: item.revenue,
        share: g.quantity > 0 ? item.quantity / g.quantity : 0,
      })).sort((a, b) => b.quantity - a.quantity);
      return {
        name: g.name,
        category: g.category,
        quantity: g.quantity,
        revenue: g.revenue,
        sizes,
      };
    })
    .sort((a, b) => b.quantity - a.quantity);
}
