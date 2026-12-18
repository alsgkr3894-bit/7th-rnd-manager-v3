/**
 * lib/cost/margin/calc.js
 * 원가·마진율 순수 계산 함수 (IO 없음 — 단위 테스트 가능)
 */

/**
 * 할인 적용 후 실효 판매가
 * @param {number} sellingPrice - 판매가
 * @param {{type: 'pct'|'fixed', value: number}|null} discount - 할인 정보
 * @returns {number} 할인 적용 후 가격
 */
export function applyDiscount(sellingPrice, discount) {
  if (!Number.isFinite(sellingPrice) || sellingPrice <= 0) return 0;
  if (!discount || !discount.value) return sellingPrice;
  const amt = discount.type === 'pct' ? (sellingPrice * discount.value) / 100 : discount.value;
  return Math.max(0, sellingPrice - amt);
}

/**
 * 고정 fee 한 항목의 실제 차감액 (사이즈 오버라이드 고려)
 */
function fixedFeeAmount(fee, sizeLabel) {
  if (sizeLabel && fee.sizeOverrides) {
    const override = fee.sizeOverrides[sizeLabel];
    if (override != null && override !== '') return parseFloat(override) || 0;
  }
  return parseFloat(fee.value) || 0;
}

/**
 * 실효 판매가에서 플랫폼 수수료 차감 후 수령액
 * @param {number} effectivePrice - 할인 적용 후 판매가
 * @param {Array<{type:'fixed'|'pct', value:number, sizeOverrides?:object}>} fees - 플랫폼 수수료 목록
 * @param {string} [sizeLabel] - 사이즈 오버라이드 조회 키
 * @returns {number} 수수료 차감 후 수령액 (수수료가 판매가보다 크면 음수)
 */
export function calcNetRevenue(effectivePrice, fees, sizeLabel) {
  if (!effectivePrice || effectivePrice <= 0) return 0;
  let deduction = 0;
  for (const f of fees || []) {
    if (f.type === 'fixed') deduction += fixedFeeAmount(f, sizeLabel);
    else if (f.type === 'pct') deduction += (effectivePrice * (f.value || 0)) / 100;
  }
  return effectivePrice - deduction;
}

/** 판매가는 있는데 수수료 차감 후 수령액이 0 이하 — 원가율 대신 '적자'로 표시한다. */
export function isNetRevenueDeficit(effectivePrice, netRevenue, cost) {
  if (!(effectivePrice > 0) || !Number.isFinite(netRevenue)) return false;
  return netRevenue <= 0 || (Number.isFinite(cost) && cost > netRevenue);
}

/**
 * 고정 fee 한 항목의 표시용 차감액 — 사이즈별 오버라이드가 있으면 L/R로 나눠서,
 * 없으면 공통값 하나로 반환한다 (플랫폼 필터 바의 "차감:" 배지 표시용).
 * @param {{value:number, sizeOverrides?:{L?:number|string, R?:number|string}}} fee
 * @returns {{common:number}|{L:number, R:number}}
 */
export function fixedFeeDisplayAmounts(fee) {
  const base = parseFloat(fee?.value) || 0;
  const lOverride = fee?.sizeOverrides?.L;
  const rOverride = fee?.sizeOverrides?.R;
  const hasL = lOverride != null && lOverride !== '' && !isNaN(parseFloat(lOverride));
  const hasR = rOverride != null && rOverride !== '' && !isNaN(parseFloat(rOverride));
  if (!hasL && !hasR) return { common: base };
  return {
    L: hasL ? parseFloat(lOverride) : base,
    R: hasR ? parseFloat(rOverride) : base,
  };
}

/**
 * 원가율: 원가 / 수령액 × 100
 * @param {number} cost - 재료원가
 * @param {number} netRevenue - 플랫폼 수수료 차감 후 수령액
 * @returns {number|null} 원가율(%), 수령액이 0 이하이면 null
 */
export function calcPlatformMargin(cost, netRevenue) {
  if (!netRevenue || netRevenue <= 0) return null;
  if (cost > netRevenue) return null;
  return (cost / netRevenue) * 100;
}
