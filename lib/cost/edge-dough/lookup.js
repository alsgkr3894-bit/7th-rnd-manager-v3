/**
 * lib/cost/edge-dough/lookup.js — 판매가 행(엣지 카테고리)에 맞는 cost_edge_dough 레코드 찾기 (순수)
 *
 * 원가 보고서·원가마진표가 같은 규칙으로 엣지 원가를 찾아야 두 화면의 숫자가 같다.
 * 패밀리(치즈크러스트·골드스윗·씬도우·석쇠)로 먼저 찾고, 못 찾으면 이름 정확 일치로 폴백한다.
 */
import { resolveMenuEdgeFamily } from '@/lib/menu-master/edge-family';

const stripName = s => String(s || '').replace(/\s/g, '');

/**
 * 규격이 L·R처럼 정해져 있으면 그 규격만, 없거나 '단일'이면 메뉴마스터 원가 요약처럼 L을 먼저 쓴다.
 * 같은 엣지·규격 레코드가 여럿이면 첫 레코드를 쓴다(원가마진표·메뉴마스터도 같은 규칙).
 */
export function pickEdgeBySize(candidates, size) {
  const wanted = String(size || '').trim();
  if (wanted && wanted !== '단일') return candidates.find(e => e.size === wanted) || null;
  return candidates.find(e => e.size === 'L') || candidates[0] || null;
}

/**
 * @param {{ menuName?: string, category?: string, edgeKey?: string, size?: string }} menu
 * @param {object[]} edges - getAllEdges() 결과
 * @returns {object|null}
 */
export function findEdgeForMenu(menu, edges) {
  const list = Array.isArray(edges) ? edges : [];
  const family = resolveMenuEdgeFamily(menu);
  if (family?.costEdgeType) {
    return pickEdgeBySize(
      list.filter(e => e.edgeType === family.costEdgeType),
      menu?.size
    );
  }
  const name = stripName(menu?.menuName);
  return pickEdgeBySize(
    list.filter(e => stripName(e.edgeType) === name),
    menu?.size
  );
}
