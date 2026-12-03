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
  return Number.isFinite(unitPrice) ? unitPrice : null;
}
