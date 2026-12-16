import { normalizeCostBaseUnit } from '@/lib/cost/unit-policy';
import { buildUnitPriceMap } from '@/lib/recipe';
import { scopeLabelFor } from '@/lib/ingredient';
import { SCOPE_UNASSIGNED } from '@/lib/ingredient/constants';

/** 원가 계산(buildUnitPriceMap)과 같은 규칙의 포장 단가·단위 단가. 키(제품코드·id)가 없으면 원가 계산에서도 빠진다. */
function costCalcPrice(meta, priceRowMap) {
  const [info] = buildUnitPriceMap([meta], priceRowMap).values();
  return { priceWithTax: info?.priceWithTax ?? null, unitPrice: info?.unitPrice ?? null };
}

/**
 * 단가 파일 + 마스터 메타 → 표시 행 배열 생성.
 * @param {object[]} allMeta - 식자재 마스터 전체
 * @param {Map} priceRowMap - productCode → price row
 * @param {Map} prevPriceMap - productCode → 이전 파일 가격 (전월 비교용)
 * @param {object|null} prev - 이전 가격 파일 객체 (신규 판단용)
 * @param {Set} priceCodeSet - 현재 파일에 있는 productCode 집합
 * @param {Map} typeMap - productCode → scope 타입
 */
export function buildIngredientPriceRows(
  allMeta,
  priceRowMap,
  prevPriceMap,
  prev,
  priceCodeSet,
  typeMap
) {
  const linkedRows = allMeta
    .filter(m => !m.discontinued && !m.excluded && m.productCode && priceCodeSet.has(m.productCode))
    .map(m => {
      const pr = priceRowMap.get(m.productCode);
      const baseQty = m.baseQuantity ?? null;
      const unitType = normalizeCostBaseUnit(m.baseUnitType || pr?.salesUnit);
      // 제때 단가 0은 '단가 없음'이라 원가 계산처럼 수동 단가를 쓴다.
      // 구성코드 합산 품목은 구성품 가격이 모두 있을 때만 합산하고 아니면 수동 단가를 쓴다(원가 계산과 같은 규칙).
      const { unitPrice } = costCalcPrice(m, priceRowMap);
      const prevPrice = prevPriceMap.get(m.productCode);
      const priceDelta = prevPrice != null ? pr.priceWithTax - prevPrice : null;
      const isNew = prevPrice == null && prev != null;
      return {
        ...pr,
        meta: m,
        isLinked: true,
        scope: scopeLabelFor(typeMap, m.productCode),
        masterName: m.ingredientName || pr?.productName || '',
        category: m.category || '',
        baseQuantity: baseQty,
        baseUnitType: unitType,
        taxType: pr?.taxType || m.taxType || '과세',
        unitPrice,
        priceDelta,
        isNew,
      };
    });

  const manualRows = allMeta
    .filter(
      m => !m.discontinued && !m.excluded && (!m.productCode || !priceCodeSet.has(m.productCode))
    )
    .map(m => {
      const baseQty = m.baseQuantity ?? null;
      const unitType = normalizeCostBaseUnit(m.baseUnitType);
      // 이 목록의 코드는 현재 파일에 없다 — 맵에 있으면 이어 쓴 마지막 제때 단가다(원가 계산과 같은 규칙)
      const { priceWithTax: effectivePrice, unitPrice } = costCalcPrice(m, priceRowMap);
      return {
        productCode: m.productCode || '',
        productName: m.ingredientName || '',
        meta: m,
        isLinked: false,
        scope: m.scope || SCOPE_UNASSIGNED,
        isComposite: Array.isArray(m.compositeOf) && m.compositeOf.length > 0,
        masterName: m.ingredientName || '',
        category: m.category || '',
        taxType: m.taxType || '과세',
        priceWithTax: effectivePrice,
        baseQuantity: baseQty,
        baseUnitType: unitType,
        unitPrice,
        priceDelta: null,
        isNew: false,
      };
    });

  return [...linkedRows, ...manualRows];
}
