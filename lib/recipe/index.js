import { resolveCompositePrice } from '@/lib/cost/composite-price';
import { calcUnitPrice, unitPriceIssueOf } from '@/lib/cost/calc-unit-price';
import { normalizeCostBaseUnit } from '@/lib/cost/unit-policy';
import { pinnedPriceOf } from '@/lib/price/pinned-price';

export const MENU_CATEGORIES = [
  '피자',
  '피자/프리미엄 스페셜',
  '피자/프리미엄',
  '피자/오리지널',
  '1인피자',
  '사이드',
  '세트박스',
  '피자/하프앤하프',
  '피자/프로모션',
  '소스',
  '음료',
  '엣지',
  '추가토핑',
  '기타',
];

/** 제품코드 비교용 키 — 앞뒤 공백을 지우고 대문자로 맞춘다(제품코드는 대소문자를 구분하지 않는다). */
function foldCode(key) {
  return String(key ?? '')
    .trim()
    .toUpperCase();
}

/**
 * 단가 맵. 정확히 같은 키를 먼저 찾고, 없으면 대소문자·앞뒤 공백만 다른 키를 찾는다.
 * 2026-10-30: 화면마다 제품코드 대소문자 처리가 달라(어떤 곳은 정확히 일치, 어떤 곳은 대문자로 비교)
 * 같은 레시피 줄이 어떤 화면에서는 단가에 연결되고 다른 화면에서는 안 되던 것을 맞춘다.
 * 순회·크기는 일반 Map과 같다(별칭 항목을 따로 넣지 않는다).
 */
export class UnitPriceMap extends Map {
  constructor() {
    super();
    this._folded = new Map();
  }

  set(key, value) {
    super.set(key, value);
    const folded = foldCode(key);
    if (folded && !this._folded.has(folded)) this._folded.set(folded, key);
    return this;
  }

  _actualKey(key) {
    if (super.has(key)) return key;
    const actual = this._folded.get(foldCode(key));
    return actual !== undefined && super.has(actual) ? actual : undefined;
  }

  get(key) {
    const actual = this._actualKey(key);
    return actual === undefined ? undefined : super.get(actual);
  }

  has(key) {
    return this._actualKey(key) !== undefined;
  }

  delete(key) {
    const removed = super.delete(key);
    const folded = foldCode(key);
    if (removed && this._folded.get(folded) === key) this._folded.delete(folded);
    return removed;
  }

  clear() {
    super.clear();
    this._folded.clear();
  }
}

/**
 * 식자재 하나의 포장 단가(세금 포함) — 원가 계산(buildUnitPriceMap)과 식자재 화면·영향 미리보기가
 * 같이 쓰는 우선순위: 고정 단가 → 묶음 품목은 구성 코드 단가 합(하나라도 없으면 수동 단가) →
 * 제때 단가(0원은 없음과 같다) → 수동 단가. 기본제공(무상) 식자재는 단가가 0원·비어 있어도 0원이 정상이다.
 * @param {Map} priceRowMap productCode → { priceWithTax } — 대소문자를 가리지 않으려면 UnitPriceMap
 * @returns {{ priceWithTax: number|null, pinned: number|null, free: boolean }}
 */
export function resolveIngredientPackagePrice(m, priceRowMap, { ignorePinned = false } = {}) {
  const pinned = ignorePinned ? null : pinnedPriceOf(m);
  let priceWithTax = null;
  if (pinned != null) {
    priceWithTax = pinned;
  } else if (m.productCode) {
    if (Array.isArray(m.compositeOf) && m.compositeOf.length > 0) {
      const resolved = resolveCompositePrice(m.compositeOf, priceRowMap, { mode: 'strict' });
      priceWithTax = resolved.priceWithTax ?? m.priceOverride ?? null;
    } else {
      const pr = priceRowMap.get(m.productCode);
      // 제때 단가 0은 '단가 없음'과 같다 — 식자재 관리의 수동 단가(priceOverride)를 쓴다
      // (식자재 화면 getIngredientPackagePrice와 같은 기준). 전엔 0이 남아 수동 단가를 가렸다.
      priceWithTax = pr?.priceWithTax > 0 ? pr.priceWithTax : (m.priceOverride ?? null);
    }
  } else {
    priceWithTax = m.priceOverride ?? null;
  }
  const free = m.freeProvided === true && !(Number(priceWithTax) > 0);
  return { priceWithTax: free ? 0 : priceWithTax, pinned, free };
}

/**
 * 식자재 마스터 + 최신 가격 파일로 단가 맵 생성.
 *
 * compositeOf 배열이 있는 품목은 구성 코드별 세금포함가를 합산하며,
 * 일부 코드 가격이 누락된 경우 priceOverride 를 폴백으로 사용합니다.
 *
 * @param {Array<{
 *   productCode: string,
 *   ingredientName?: string,
 *   baseQuantity?: number,
 *   baseUnitType?: string,
 *   compositeOf?: string[],
 *   priceOverride?: number|null
 * }>} allMeta - 식자재 마스터 배열
 * @param {Map<string, { priceWithTax: number }>} priceRowMap
 *   - productCode → 최신 가격행 (가격 파일에서 파싱)
 * @returns {Map<string, {
 *   ingredientName: string,
 *   priceWithTax: number|null,
 *   baseQuantity: number|undefined,
 *   baseUnitType: string,
 *   unitPrice: number|null
 * }>} productCode → 단가 정보 맵
 */
export function buildUnitPriceMap(allMeta, sourcePriceRowMap, { ignorePinned = false } = {}) {
  const map = new UnitPriceMap();
  // 제품코드는 대소문자·앞뒤 공백을 가리지 않는다 — 단가 행 맵도 같은 기준으로 찾는다
  const priceRowMap = new UnitPriceMap();
  for (const [code, row] of sourcePriceRowMap) priceRowMap.set(code, row);
  for (const m of allMeta) {
    const key = m.productCode || (m.id != null ? String(m.id) : null);
    if (!key) continue;
    const baseQty = m.baseQuantity;

    const { priceWithTax, pinned, free } = resolveIngredientPackagePrice(m, priceRowMap, {
      ignorePinned,
    });
    // 기본제공(무상) 식자재는 단가가 0원(또는 비어 있음)이어도 정상 — 원가 0원이다
    const unitPrice = free ? 0 : calcUnitPrice(priceWithTax, baseQty);

    map.set(key, {
      ingredientName: m.ingredientName || '',
      discontinued: m.discontinued === true,
      excluded: m.excluded === true,
      freeProvided: free,
      onLastKnownPrice: pinned == null && priceRowMap.get(m.productCode)?.carriedOver === true,
      onPinnedPrice: pinned != null,
      priceWithTax,
      baseQuantity: baseQty,
      baseUnitType: normalizeCostBaseUnit(m.baseUnitType),
      unitPrice,
      unitPriceIssue: free ? null : unitPriceIssueOf(priceWithTax, baseQty),
    });
  }
  return map;
}

/**
 * 과거 시점(기준일) 단가 맵 — 그 날짜 단가 파일의 행(그 전 파일에서 이어 쓴 행 포함)만 쓴다.
 * 고정 단가·수동 단가(priceOverride)·구성품에 저장된 단가는 지금 값이라 과거 계산에 쓰지 않는다.
 * 단가를 못 구한 식자재는 unitPrice null이고, 구성품 원가 계산(componentEffectiveUnitPrice)도
 * pastPricesOnly 맵에서는 저장 단가로 대신하지 않고 unpricedComponentPrice(null)를 쓴다.
 */
export function buildPastUnitPriceMap(allMeta, priceRowMap, { keepManualPrice = false } = {}) {
  const map = buildUnitPriceMap(
    keepManualPrice ? allMeta : allMeta.map(meta => ({ ...meta, priceOverride: null })),
    priceRowMap,
    { ignorePinned: true }
  );
  map.pastPricesOnly = true;
  map.unpricedComponentPrice = null;
  return map;
}

/**
 * 특정 사이즈의 레시피 원가 계산
 * @param {string} sizeLabel - 'L' | 'R' | ... (없으면 첫 번째 사이즈 사용)
 */
export function calcRecipeCost(recipe, unitPriceMap, sizeLabel) {
  if (!recipe?.ingredients?.length) return 0;
  const label = sizeLabel ?? recipe.sizes?.[0]?.label ?? null;
  return recipe.ingredients.reduce((acc, line) => {
    const info = unitPriceMap.get(line.productCode);
    if (!info?.unitPrice) return acc;
    const qty = label != null ? (line.quantities?.[label] ?? 0) : 0;
    if (!qty) return acc;
    return acc + info.unitPrice * qty;
  }, 0);
}

/** 사이즈별 원가 맵 반환: { L: 1200, R: 900 } */
export function calcCostBySizes(recipe, unitPriceMap) {
  const result = {};
  for (const s of recipe?.sizes || []) {
    result[s.label] = calcRecipeCost(recipe, unitPriceMap, s.label);
  }
  return result;
}

/**
 * 원가율 계산 (0 ~ 100 %).
 *
 * sellingPrice 가 0 이하이거나 없으면 null 을 반환합니다.
 * 반환값은 마진율이 아닌 원가율(cost rate)입니다.
 *
 * @param {number} cost         - 원가 (원)
 * @param {number} sellingPrice - 판매가 (원, VAT 포함 여부는 호출측이 결정)
 * @returns {number|null} 원가율(%) — sellingPrice 가 유효하지 않으면 null
 */
export function calcMarginRate(cost, sellingPrice) {
  if (!sellingPrice || sellingPrice <= 0) return null;
  return (cost / sellingPrice) * 100;
}
