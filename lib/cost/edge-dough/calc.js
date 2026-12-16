import { componentSubtotal, simpleTotalCost, recipeIssues } from '@/lib/cost/shared/calc';
import { componentsCostResult, effectiveComponentsCost } from '@/lib/cost/shared/effective-cost';

export { componentSubtotal, recipeIssues as edgeIssues };

/**
 * 엣지(도우) 원가 합계. unitPriceMap을 주면 구성품의 최신 제때 단가로 다시 계산하고
 * (componentEffectiveUnitPrice 우선순위: 최신 단가 → 저장된 component.unitPrice),
 * 안 주면 저장된 component.unitPrice 그대로 합산한다(편집 중 입력값 미리보기용).
 *
 * 2026-09-22: 엣지 원가가 EdgeEditModal 재저장 전까지 최신 식자재 단가를 반영하지 않던
 * 문제 수정 — 메뉴마스터 요약·원가보고서·원가마진표·엣지 관리 목록은 이제 unitPriceMap을
 * 넘겨 항상 최신 단가로 계산한다.
 *
 * @param {{ components?: object[] }} recipe
 * @param {Map<string, {unitPrice: number|null}>} [unitPriceMap]
 */
export function edgeTotalCost(recipe, unitPriceMap) {
  if (!recipe?.components?.length) return 0;
  if (!unitPriceMap) return simpleTotalCost(recipe);
  // 코드 없는 옛 구성품도 effectiveComponentsCost가 이름으로 최신 단가에 연결한다.
  return effectiveComponentsCost(recipe.components, unitPriceMap);
}

/**
 * 엣지 원가와 계산 불가 사유. 레코드가 없거나 구성품이 없으면 0원이 아니라 계산 불가다.
 * 추가 원가가 없는 기본 도우(석쇠)는 엣지 패밀리 costEdgeType이 null인 것으로만 구분하고,
 * 호출하는 쪽이 이 함수를 부르지 않는다.
 *
 * @returns {{ cost: number|null, issues: Array<{ ingredientName: string, productCode: string, reason: string }> }}
 */
export function edgeCostResult(edge, unitPriceMap = new Map()) {
  if (!edge) {
    return {
      cost: null,
      issues: [{ ingredientName: '', productCode: '', reason: '엣지 원가 미설정' }],
    };
  }
  if (!Array.isArray(edge.components) || edge.components.length === 0) {
    return {
      cost: null,
      issues: [{ ingredientName: '', productCode: '', reason: '엣지 구성품 없음' }],
    };
  }
  return componentsCostResult(edge.components, unitPriceMap);
}
