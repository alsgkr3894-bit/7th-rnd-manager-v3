/**
 * lib/menu-master/links.js — 메뉴마스터의 특정 메뉴로 가는 주소.
 * 통합 검색과 통합 이슈함이 만들고, 메뉴마스터 화면이 읽는다.
 */
import { MENU_MASTER_ROUTE } from '@/lib/cost/routes';

/** 수정 창에서 바로 이동할 수 있는 위치 */
export const MENU_LINK_FOCUS = ['recipe', 'missing-quantity', 'missing-price', 'price'];

export function menuMasterHref(menuCode, focus) {
  const params = new URLSearchParams({ menu: String(menuCode ?? '') });
  if (MENU_LINK_FOCUS.includes(focus)) params.set('focus', focus);
  return `${MENU_MASTER_ROUTE}?${params}`;
}

export function readMenuLinkQuery(searchParams) {
  const menu = searchParams.get('menu');
  if (!menu) return '';
  const params = new URLSearchParams({ menu });
  const focus = searchParams.get('focus');
  if (MENU_LINK_FOCUS.includes(focus)) params.set('focus', focus);
  return params.toString();
}

export function removeMenuLinkParams(url) {
  url.searchParams.delete('menu');
  url.searchParams.delete('focus');
  return url;
}

/**
 * 링크를 받았을 때 화면이 할 일.
 * - 없는 코드면 found: false
 * - focus가 있고 편집할 수 있으면 openFocus, 다른 입력 창이 열려 있으면 blocked
 */
export function planMenuLink({ query, rows, canEdit, editRow = null, addOpen = false }) {
  const params = new URLSearchParams(query);
  const menuCode = params.get('menu') || '';
  const row = (Array.isArray(rows) ? rows : []).find(item => item?.menuCode === menuCode);
  if (!row) return { found: false, menuCode };
  const focus = params.get('focus');
  const wantsEdit = Boolean(canEdit && MENU_LINK_FOCUS.includes(focus));
  const blocked = wantsEdit && Boolean(addOpen || (editRow && editRow.id !== row.id));
  return { found: true, menuCode, row, openFocus: wantsEdit && !blocked ? focus : null, blocked };
}
