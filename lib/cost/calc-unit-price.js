/**
 * 총가격과 기준수량으로 단위당 가격을 계산한다. 유효하지 않은 입력이면 null.
 *
 * 반올림하지 않는다(정책 D2, 2026-12-03). 단가를 0.1원 단위로 먼저 반올림하고 수량을 곱하면
 * 양파 100g 같은 저가·소량은 원가가 4.7%까지 어긋났다. 원가는 합계에서 한 번만 반올림한다.
 * 화면에 단가를 보일 때는 formatUnitPrice(소수 1자리)나 roundUnitPrice를 쓴다.
 *
 * @param {number|null} price   - 총가격 (예: 제때 priceWithTax)
 * @param {number|null} baseQty - 기준수량 (예: 1000g)
 * @returns {number|null}
 */
export function calcUnitPrice(price, baseQty) {
  if (!price || price <= 0 || !baseQty || baseQty <= 0) return null;
  const unitPrice = price / baseQty;
  return Number.isFinite(unitPrice) && unitPrice > 0 ? unitPrice : null;
}

/**
 * calcUnitPrice가 null인 이유. 'no-price'(단가 없음)만 구성품에 저장된 마지막 단가로 대신할 수 있고,
 * 나머지는 식자재 정보를 고쳐야 하는 계산 불가 상태다. 단가가 정상이면 null.
 */
export function unitPriceIssueOf(price, baseQty) {
  if (calcUnitPrice(price, baseQty) != null) return null;
  if (price == null || price === '') return 'no-price';
  const p = Number(price);
  if (!Number.isFinite(p) || p < 0) return 'invalid-price';
  if (p === 0) return 'zero-price';
  return 'invalid-base-quantity';
}
