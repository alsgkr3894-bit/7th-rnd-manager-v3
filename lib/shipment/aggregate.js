/**
 * lib/shipment/aggregate.js — shipment_rows 집계 (순수 함수)
 *
 * 그룹: productCode 우선, 없으면 normalizedProductName
 * 정렬: totalAmount 내림차순
 *
 * 정책: actualUnitPrice = 그 달 출고 행의 합계 ÷ 배송수량(수량 가중 평균, 부가세 포함).
 *       배송수량이 0인 행은 단가를 알 수 없어 빼고, 남은 수량 합이 0이면 null(미확인).
 *       최신 가격 파일 단가로 대신하지 않는다. priceWithTax(최신 단가 lookup)는 따로 둔다.
 *       대상 제품 거르기는 호출하는 쪽이 filterTargetRows로 한다.
 */
import { normalizeManagedProductRecord } from '../jette/product-types.js';
import { asDisplayText, asFiniteNumber, asObjectArray } from '../ui/prop-guards.js';
import { createShipmentTargetMatcher } from './target-match.js';

/**
 * @param {Array} rows
 * @param {Array} managedProducts — 관리품목 (productType / isManaged 표시용)
 * @param {Map<string, number>} [priceLookup] — productCode → priceWithTax (제때 가격 비교 최신)
 * @returns {Array} aggRows — productType: 'exclusive' | 'generic', isManaged: boolean
 */

export function aggregateShipmentRows(rows, managedProducts = [], priceLookup = null) {
  const safeRows = asObjectArray(rows);
  const safeManagedProducts = asObjectArray(managedProducts).map(normalizeManagedProductRecord);
  const safePriceLookup = priceLookup instanceof Map ? priceLookup : null;
  if (safeRows.length === 0) return [];

  const matcher = createShipmentTargetMatcher(safeManagedProducts);

  const groups = new Map();
  for (const row of safeRows) {
    const matchStatus = asDisplayText(row.matchStatus);
    if (matchStatus && matchStatus !== 'matched_basic') continue;

    const productCode = asDisplayText(row.productCode);
    const productName = asDisplayText(row.productName);
    const normalizedProductName = asDisplayText(row.normalizedProductName);
    const key = productCode || normalizedProductName || productName || '(알수없음)';

    if (!groups.has(key)) {
      groups.set(key, {
        productCode,
        productName,
        normalizedProductName,
        unit: asDisplayText(row.unit),
        temperature: asDisplayText(row.temperature),
        taxType: asDisplayText(row.taxType),
        totalQuantity: 0,
        totalAmount: 0,
        pricedQuantity: 0,
        pricedAmount: 0,
        matchStatus: 'matched_basic',
      });
    }
    const g = groups.get(key);
    // 수량/금액은 합산 시 음수 그대로 — 반품 차감은 정상 동작
    const quantity = asFiniteNumber(row.quantity, 0) ?? 0;
    const amount = asFiniteNumber(row.amount, 0) ?? 0;
    g.totalQuantity += quantity;
    g.totalAmount += amount;
    if (quantity !== 0 && asFiniteNumber(row.amount, null) != null) {
      g.pricedQuantity += quantity;
      g.pricedAmount += amount;
    }
  }

  const result = [];
  for (const [, g] of groups) {
    // 업로드(filterTargetRows)는 코드 또는 이름으로 관리품목을 받는다 — 집계도 같은 규칙으로 찾는다
    const mp = matcher.find(g) ?? undefined;
    const normalizedManagedProduct = normalizeManagedProductRecord(mp);
    const productType = normalizedManagedProduct.productType;
    // 관리품목 체크 — 신규 isManaged 우선, 구 isSevenManaged fallback
    const isManaged =
      normalizedManagedProduct.isManaged ||
      (productType === 'generic' && Boolean(mp?.isSevenManaged));

    // 부가세포함가는 제때 가격 비교 최신 단가에서 productCode로 lookup
    const priceWithTax =
      safePriceLookup && g.productCode
        ? (asFiniteNumber(safePriceLookup.get(g.productCode), null) ?? null)
        : null;

    result.push({
      productCode: g.productCode,
      productName: g.productName,
      normalizedProductName: g.normalizedProductName,
      unit: g.unit,
      temperature: g.temperature,
      taxType: g.taxType,
      totalQuantity: g.totalQuantity,
      priceWithTax,
      actualUnitPrice: g.pricedQuantity !== 0 ? g.pricedAmount / g.pricedQuantity : null,
      totalAmount: g.totalAmount,
      matchStatus: g.matchStatus,
      productType,
      isManaged,
    });
  }

  result.sort(
    (a, b) => (asFiniteNumber(b.totalAmount, 0) ?? 0) - (asFiniteNumber(a.totalAmount, 0) ?? 0)
  );
  return result;
}
