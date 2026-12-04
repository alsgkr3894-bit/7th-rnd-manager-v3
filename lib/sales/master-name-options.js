/**
 * lib/sales/master-name-options.js — 규칙 등록 폼 자동완성에 메뉴마스터 메뉴를 보태는 순수 함수.
 *
 * 규칙표(정적 규칙 + 사용자 규칙)에 아직 없는 새 메뉴는 중분류·상세 후보에 나오지 않아
 * 이름을 손으로 다시 쳐야 했다. 판매량 화면은 사이즈 없는 정규화된 판매명으로 메뉴를 식별하므로,
 * 메뉴마스터의 메뉴명에서 사이즈 접미사(L/R)를 뗀 이름을 해당 판매 카테고리의 후보로 넣는다.
 */
import { normalizeMenuName } from './normalize.js';

/** 메뉴마스터 대분류 → 판매 분류 규칙의 카테고리 (규칙을 만들 수 없는 분류는 null) */
export function salesCategoryOfMaster(masterCategory) {
  const category = String(masterCategory ?? '').trim();
  if (!category) return null;
  if (category === '피자/하프앤하프') return '하프앤하프';
  if (category === '피자' || category.startsWith('피자/')) return '피자';
  const direct = {
    '1인피자': '1인피자',
    사이드: '사이드',
    소스: '사이드(소스)',
    엣지: '엣지&도우',
    세트박스: '세트메뉴',
    추가토핑: '추가토핑',
    음료: '음료',
  };
  return direct[category] ?? null;
}

/** 판매 화면에 나오는 이름 — 정규화 후 행의 사이즈(L/R) 접미사를 뗀다 */
export function salesDisplayNameOf(row) {
  const name = normalizeMenuName(row?.menuName);
  if (!name) return '';
  const size = String(row?.size ?? '')
    .trim()
    .toUpperCase();
  if ((size === 'L' || size === 'R') && name.toUpperCase().endsWith(` ${size}`)) {
    return name.slice(0, -2).trim();
  }
  return name;
}

/**
 * @param {Array<object>} menuMasterRows
 * @returns {Map<string, Set<string>>} 판매 카테고리 → 메뉴명 집합
 */
export function menuNamesBySalesCategory(menuMasterRows) {
  const byCategory = new Map();
  for (const row of Array.isArray(menuMasterRows) ? menuMasterRows : []) {
    if (!row || typeof row !== 'object') continue;
    const category = salesCategoryOfMaster(row.category);
    const name = salesDisplayNameOf(row);
    if (!category || !name) continue;
    if (!byCategory.has(category)) byCategory.set(category, new Set());
    byCategory.get(category).add(name);
  }
  return byCategory;
}
