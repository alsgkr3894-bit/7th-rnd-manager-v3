import { downloadCsv, makeFileNameWithBrand } from '@/lib/download';
import { menuAllergenLabel } from '@/lib/menu-master/allergen-summary';
import { ISSUE_LABELS } from '@/lib/menu-master/recipe-issues';

export const ALLERGEN_HEADER = '기본 레시피 기준 알레르기';

/**
 * 메뉴마스터 행 → CSV 2D 배열 (헤더 포함). 수식 인젝션 방지는 downloadCsv 내 rowsToCsv가 담당.
 * @param {Array} filteredRows
 * @param {{ menuAllergenMap?: Map, recipeSummaryMap?: Map }} [opts] - 있으면 '알레르기' 열 포함
 */
export function buildMenuMasterCsvRows(filteredRows, opts = {}) {
  const { menuAllergenMap, recipeSummaryMap } = opts;
  const includeAllergen = menuAllergenMap instanceof Map;
  const headers = [
    '메뉴코드',
    '메뉴명',
    '규격',
    '판매가',
    '상태',
    '카테고리',
    '중분류',
    // 엣지·파생 구성은 빼고 기본 레시피 재료만 집계한 값이라 열 이름에 범위를 적는다
    ...(includeAllergen ? [ALLERGEN_HEADER] : []),
  ];
  const dataRows = filteredRows.map(r => [
    r.menuCode || '',
    r.menuName || '',
    r.size || '',
    r.price != null ? r.price : '',
    r.status || '',
    r.category || '',
    r.subCategory || '',
    ...(includeAllergen
      ? [menuAllergenLabel(r.menuCode, menuAllergenMap, recipeSummaryMap?.get(r.menuCode))]
      : []),
  ]);
  return [headers, ...dataRows];
}

/** 메뉴마스터 CSV 내보내기. rowsToCsv 경유로 수식 인젝션 방지. */
export function exportMenuMasterCsv(filteredRows, opts = {}) {
  downloadCsv(
    buildMenuMasterCsvRows(filteredRows, opts),
    makeFileNameWithBrand('메뉴마스터', 'csv')
  );
}

/**
 * 이슈 탭 목록 → CSV 2D 배열. 한 메뉴에 이슈가 여럿이면 행이 나뉘고, '메뉴 이슈 수'로 합계를 보인다.
 * @param {{ menu: object, kind: string }[]} issues
 */
export function buildMenuMasterIssueCsvRows(issues) {
  const list = Array.isArray(issues) ? issues.filter(item => item && item.menu) : [];
  const countByCode = new Map();
  for (const { menu } of list) {
    countByCode.set(menu.menuCode, (countByCode.get(menu.menuCode) || 0) + 1);
  }
  return [
    ['메뉴코드', '메뉴명', '규격', '카테고리', '이슈', '메뉴 이슈 수'],
    ...list.map(({ menu, kind }) => [
      menu.menuCode || '',
      menu.menuName || '',
      menu.size || '',
      menu.category || '',
      ISSUE_LABELS[kind] || kind || '',
      countByCode.get(menu.menuCode) || 1,
    ]),
  ];
}

/** 이슈 탭 CSV 내보내기 (화면에 보이는 종류 필터 그대로) */
export function exportMenuMasterIssuesCsv(issues) {
  downloadCsv(
    buildMenuMasterIssueCsvRows(issues),
    makeFileNameWithBrand('메뉴마스터_이슈목록', 'csv')
  );
}
