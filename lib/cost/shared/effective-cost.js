import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import {
  linkLegacyRecipeComponent,
  uniquePriceKeysByNameFromMap,
} from '@/lib/cost/shared/ingredient-price-key';

// unitPriceMap별 이름→키 색인 캐시. 맵 크기가 바뀌면(식자재 추가·삭제) 다시 만든다.
const nameIndexCache = new WeakMap();

function nameIndexOf(unitPriceMap) {
  if (!unitPriceMap || typeof unitPriceMap !== 'object' || !unitPriceMap.size) return null;
  const cached = nameIndexCache.get(unitPriceMap);
  if (cached && cached.size === unitPriceMap.size) return cached.keys;
  const keys = uniquePriceKeysByNameFromMap(unitPriceMap);
  nameIndexCache.set(unitPriceMap, { size: unitPriceMap.size, keys });
  return keys;
}

function linkedPriceInfo(component, unitPriceMap) {
  const productCode = asDisplayText(component?.productCode);
  const resolved = productCode
    ? component
    : linkLegacyRecipeComponent(component, nameIndexOf(unitPriceMap));
  const code = productCode || asDisplayText(resolved?.productCode);
  return code ? unitPriceMap.get(code) : null;
}

function positivePrice(value) {
  const n = asFiniteNumber(value, null);
  return n != null && n > 0 ? n : null;
}

// 단가표에 식자재가 있는데 단가를 낼 수 없는 상태(0원·음수·기준수량 없음)는 저장 단가로 대신하지 않는다.
function blocksStoredFallback(linked) {
  return !!linked?.unitPriceIssue && linked.unitPriceIssue !== 'no-price';
}

/**
 * 구성품의 최신 단가.
 * 제품코드가 있으면 그 식자재의 현재 단가. 코드가 없는 옛 구성품(수동 식자재 등)은 사용 중인
 * 식자재 중 이름이 정확히 하나일 때만 그 식자재에 연결해 현재 단가를 따르고, 못 찾거나
 * 이름이 겹치면 저장된 component.unitPrice를 쓴다. 모든 원가 화면이 이 한 함수를 거친다.
 * 0원·음수 단가는 정상 단가가 아니라 null(계산 불가)이다. 기본제공(무상) 식자재만 0원이 정상이다.
 */
export function componentEffectiveUnitPrice(component, unitPriceMap = new Map()) {
  const linked = linkedPriceInfo(component, unitPriceMap);
  if (linked?.freeProvided === true) return 0;
  const linkedUnitPrice = positivePrice(linked?.unitPrice);
  if (linkedUnitPrice != null) return linkedUnitPrice;
  if (unitPriceMap?.pastPricesOnly === true) return unitPriceMap.unpricedComponentPrice;
  if (blocksStoredFallback(linked)) return null;
  // 제때 단가표에서 코드가 사라지거나 단가가 비어도 원가를 없애지 않는다 —
  // 구성품에 마지막으로 저장된 단가를 그대로 쓴다(2026-12-04 주임님).
  return positivePrice(component?.unitPrice);
}

/**
 * 이 구성품이 현재 단가표가 아니라 마지막으로 저장된 단가로 계산되는지.
 * 코드가 있는데 단가표에 없거나(제때에서 사라짐) 단가가 비어 저장 단가를 쓰는 경우 true.
 * 화면에는 "단종된 식자재"로만 표시하고 원가는 그대로 낸다.
 */
export function isComponentOnLastKnownPrice(component, unitPriceMap = new Map()) {
  const productCode = asDisplayText(component?.productCode).trim();
  if (!productCode) return false;
  const linked = unitPriceMap.get(productCode);
  if (linked?.freeProvided === true) return false;
  if (positivePrice(linked?.unitPrice) != null) return linked.onLastKnownPrice === true;
  if (blocksStoredFallback(linked)) return false;
  return positivePrice(component?.unitPrice) != null;
}

const PRICE_ISSUE_REASON = {
  'no-price': '단가 없음',
  'zero-price': '단가 0원',
  'invalid-price': '단가 오류',
  'invalid-base-quantity': '기준수량 없음',
};

function priceIssueReason(component, unitPriceMap) {
  if (componentEffectiveUnitPrice(component, unitPriceMap) != null) return null;
  const linked = linkedPriceInfo(component, unitPriceMap);
  if (unitPriceMap?.pastPricesOnly === true) return PRICE_ISSUE_REASON['no-price'];
  if (blocksStoredFallback(linked)) {
    return PRICE_ISSUE_REASON[linked.unitPriceIssue] || PRICE_ISSUE_REASON['invalid-price'];
  }
  const stored = component?.unitPrice;
  if (stored == null || (typeof stored === 'string' && stored.trim() === '')) {
    return PRICE_ISSUE_REASON['no-price'];
  }
  return Number(stored) === 0
    ? PRICE_ISSUE_REASON['zero-price']
    : PRICE_ISSUE_REASON['invalid-price'];
}

/**
 * 원가를 계산할 수 없게 만드는 구성품 문제. 없으면 null.
 * 수량이 비었거나 단가를 낼 수 없으면(단가 없음·0원·음수·기준수량 없음) 이 구성품이 든 원가는 계산 불가다.
 * 메뉴 레시피 직접 구성품(requirePositiveQuantity)은 0 이하, 공통묶음 구성품은 0도 수량 없음이다.
 * 엣지·공통묶음은 기본 도우 등을 빼는 음수 수량이 정상이다.
 * 이름·코드가 모두 빈 줄은 원가에 아무것도 더하지 않으므로 보지 않는다.
 */
export function componentCostIssue(component, unitPriceMap = new Map(), options = {}) {
  const ingredientName = asDisplayText(component?.ingredientName).trim();
  const productCode = asDisplayText(component?.productCode).trim();
  if (!ingredientName && !productCode) return null;
  const quantity = asFiniteNumber(component?.quantity, null);
  // 공통묶음은 음수(차감) 수량이 정상이라 0만 수량 없음으로 본다.
  const isGroupLine = component?.source === 'recipe-group';
  const requirePositive = options.requirePositiveQuantity === true && !isGroupLine;
  if (quantity == null || (requirePositive && quantity <= 0) || (isGroupLine && quantity === 0)) {
    return { ingredientName, productCode, reason: '수량 없음' };
  }
  const reason = priceIssueReason(component, unitPriceMap);
  return reason ? { ingredientName, productCode, reason } : null;
}

/**
 * 구성품 원가와 계산 불가 사유. 사유가 하나라도 있으면 cost는 null이다(빠진 구성품을 0원으로 더하지 않는다).
 * @returns {{ cost: number|null, issues: Array<{ ingredientName: string, productCode: string, reason: string }> }}
 */
export function componentsCostResult(components, unitPriceMap = new Map(), options = {}) {
  const list = asObjectArray(components);
  const issues = list
    .map(component => componentCostIssue(component, unitPriceMap, options))
    .filter(Boolean);
  if (issues.length > 0) return { cost: null, rawCost: null, issues };
  const rawCost = effectiveComponentsRawCost(list, unitPriceMap);
  return { cost: Math.round(rawCost), rawCost, issues };
}

/** 계산 불가 사유를 한 줄로 — "모짜렐라치즈 (A123) 단가 없음, 엣지 원가 미설정" */
export function describeCostIssues(issues) {
  return asObjectArray(issues)
    .map(issue => {
      const name = asDisplayText(issue.ingredientName).trim();
      const code = asDisplayText(issue.productCode).trim();
      const label = name && code && name !== code ? `${name} (${code})` : name || code;
      return label ? `${label} ${issue.reason}` : asDisplayText(issue.reason);
    })
    .join(', ');
}

export function effectiveComponentSubtotal(component, unitPriceMap = new Map()) {
  const quantity = asFiniteNumber(component?.quantity, null);
  const unitPrice = componentEffectiveUnitPrice(component, unitPriceMap);
  if (quantity == null || unitPrice == null) return 0;
  return quantity * unitPrice;
}

export function effectiveComponentsRawCost(components, unitPriceMap = new Map()) {
  return asObjectArray(components).reduce(
    (sum, component) => sum + effectiveComponentSubtotal(component, unitPriceMap),
    0
  );
}

export function effectiveComponentsCost(components, unitPriceMap = new Map()) {
  return Math.round(effectiveComponentsRawCost(components, unitPriceMap));
}
