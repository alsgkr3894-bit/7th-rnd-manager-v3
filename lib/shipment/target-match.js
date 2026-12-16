/**
 * lib/shipment/target-match.js — 출고 행 ↔ 대상 제품 연결 규칙 (업로드·집계·교체 판단 공용)
 *
 * 출고 파일은 원본 행을 전부 저장하고, 대상 제품 여부는 읽을 때 이 규칙으로 가린다.
 * 규칙: 제품코드(앞뒤 공백 제거·대문자) 일치 우선, 없으면 정규화 제품명 일치.
 */
import { normalizeProductName } from '../normalize';
import { asDisplayText, asObjectArray } from '../ui/prop-guards.js';

export function shipmentCodeKey(code) {
  return asDisplayText(code).trim().toUpperCase();
}

/** 같은 품목인지 비교하는 키 — 코드가 있으면 코드, 없으면 정규화 이름. 둘 다 없으면 ''. */
export function shipmentProductKey(row) {
  const code = shipmentCodeKey(row?.productCode);
  if (code) return `code:${code}`;
  const name = asDisplayText(row?.normalizedProductName);
  return name ? `name:${name}` : '';
}

export function createShipmentTargetMatcher(managedProducts) {
  const byCode = new Map();
  const byName = new Map();
  for (const product of asObjectArray(managedProducts)) {
    const code = shipmentCodeKey(product.productCode);
    if (code) byCode.set(code, product);
    const name =
      asDisplayText(product.normalizedProductName) ||
      normalizeProductName(asDisplayText(product.productName));
    if (name) byName.set(name, product);
  }
  const find = row => {
    const code = shipmentCodeKey(row?.productCode);
    if (code && byCode.has(code)) return byCode.get(code);
    const name = asDisplayText(row?.normalizedProductName);
    if (name && byName.has(name)) return byName.get(name);
    return null;
  };
  return { find, matches: row => find(row) !== null };
}

/** 원본 전체를 보관한 파일인지. 이전 방식 파일은 업로드 당시 대상 행만 들어 있다. */
export function isRawCompleteShipmentFile(file) {
  return file?.rawComplete === true;
}

/**
 * 파일 1건의 행 수 — 원본 전체 보관 파일은 totalRows가 원본 행 수, 이전 방식은 totalRows가 대상 행 수.
 * @returns {{ targetAtUpload: number|null, source: number|null }}
 */
export function shipmentFileRowCounts(file) {
  const num = value =>
    value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
  if (isRawCompleteShipmentFile(file)) {
    return { targetAtUpload: num(file.targetRowsAtUpload), source: num(file.totalRows) };
  }
  return { targetAtUpload: num(file?.totalRows), source: num(file?.sourceTotalRows) };
}

/**
 * 한 달 파일들 중 업로드 당시 대상만 보관한 파일이 있는지, 그 뒤에 추가한 대상 제품이 몇 개인지.
 * @returns {{ legacyFileCount: number, missedProductCount: number }}
 */
export function describeShipmentMonthCoverage(monthFiles, managedProducts) {
  const legacy = asObjectArray(monthFiles).filter(file => !isRawCompleteShipmentFile(file));
  const uploadedTimes = legacy
    .map(file => Date.parse(asDisplayText(file.uploadedAt)))
    .filter(Number.isFinite);
  const missedProductCount = asObjectArray(managedProducts).filter(product => {
    const createdAt = Date.parse(asDisplayText(product.createdAt));
    return Number.isFinite(createdAt) && uploadedTimes.some(uploadedAt => createdAt > uploadedAt);
  }).length;
  return { legacyFileCount: legacy.length, missedProductCount };
}
