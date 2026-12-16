import { componentsCostResult } from '@/lib/cost/shared/effective-cost';
import { calcMarginRate } from '@/lib/recipe';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';

const priceKey = (menuCode, menuName, size) => {
  const code = asDisplayText(menuCode);
  const name = asDisplayText(menuName);
  const label = asDisplayText(size, '단일') || '단일';
  return code ? `code:${code}` : `name:${name}|${label}`;
};

export function buildSellingPriceLookup(sellingPrices = []) {
  const lookup = new Map();
  for (const row of asObjectArray(sellingPrices)) {
    const price = asFiniteNumber(row?.price, null);
    if (!(price > 0)) continue;
    const code = asDisplayText(row?.menuCode);
    const name = asDisplayText(row?.menuName);
    const size = asDisplayText(row?.size, '단일') || '단일';
    if (code) lookup.set(`code:${code}`, price);
    if (name) lookup.set(`name:${name}|${size}`, price);
  }
  return lookup;
}

export function sellingPriceForRecipe(recipe, lookup) {
  return asFiniteNumber(
    lookup.get(priceKey(recipe?.menuCode, recipe?.menuName, recipe?.size)),
    null
  );
}

export function buildCanonicalCostRateItems({ recipes, sellingPrices, unitPriceMap }) {
  const priceLookup = buildSellingPriceLookup(sellingPrices);
  const items = [];

  for (const recipe of asObjectArray(recipes)) {
    const components = asObjectArray(recipe?.components);
    if (!components.length) continue;

    const sellingPrice = sellingPriceForRecipe(recipe, priceLookup);
    if (!(sellingPrice > 0)) continue;

    // 단가·수량이 빠진 레시피는 일부 구성품만 더한 원가라 원가율 경보에서 뺀다.
    const { cost } = componentsCostResult(components, unitPriceMap, {
      requirePositiveQuantity: true,
    });
    if (!(cost > 0)) continue;

    const costRate = calcMarginRate(cost, sellingPrice);
    if (costRate == null) continue;

    items.push({
      menuName: asDisplayText(recipe?.menuName, '메뉴명 없음'),
      menuCategory: asDisplayText(recipe?.category, '기타'),
      // 경보 비교는 반올림 전 값으로 한다(마진표와 같은 기준, 정책 D6)
      costRate,
      cost: Math.round(cost),
      sellingPrice,
      size: asDisplayText(recipe?.size, '단일') || '단일',
      menuCode: asDisplayText(recipe?.menuCode),
    });
  }

  return items;
}
