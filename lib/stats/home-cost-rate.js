/**
 * lib/stats/home-cost-rate.js — 홈 원가율 항목 (정책 D1)
 *
 * 메뉴마스터가 있으면 마진표·메뉴마스터와 같은 공용 계산(공통묶음·엣지 포함)으로 원가를 구한다.
 * 단종·숨김 메뉴는 뺀다(마진표와 같은 규칙, 정책 D4). 메뉴마스터가 비어 있으면(빈 DB·옛 데이터)
 * 레시피 직접 구성만 보는 종전 계산으로 돌아간다.
 *
 * 공용 계산 모듈은 db·레시피 로더를 줄줄이 끌고 와서, 메뉴마스터가 있을 때만 불러온다.
 */
import { calcMarginRate } from '@/lib/recipe';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import {
  buildCanonicalCostRateItems,
  buildSellingPriceLookup,
  sellingPriceForRecipe,
} from './canonical-cost-rate';

export async function buildHomeCostRateItems({
  menus,
  recipes,
  sellingPrices,
  unitPriceMap,
  recipeGroups,
  edges,
  ingredients,
}) {
  const activeMenus = asObjectArray(menus).filter(
    menu => menu?.status !== 'discontinued' && menu?.hidden !== true
  );
  if (asObjectArray(menus).length === 0) {
    return buildCanonicalCostRateItems({ recipes, sellingPrices, unitPriceMap });
  }

  const { buildMenuRecipeSummaryMap } = await import('@/lib/menu-master/recipe-summary');
  const { mergeCanonicalRecipeMaps } = await import('@/lib/menu-recipes/legacy');
  const priceLookup = buildSellingPriceLookup(sellingPrices);
  const summaries = buildMenuRecipeSummaryMap(
    activeMenus,
    mergeCanonicalRecipeMaps(asObjectArray(recipes)),
    unitPriceMap,
    {
      recipeGroups: asObjectArray(recipeGroups),
      edges: asObjectArray(edges),
      ingredients: asObjectArray(ingredients),
    }
  );

  const items = [];
  for (const menu of activeMenus) {
    const summary = summaries.get(asDisplayText(menu?.menuCode));
    if (!summary?.hasRecipe || summary.costComputable === false) continue;

    const sellingPrice =
      sellingPriceForRecipe(menu, priceLookup) ?? asFiniteNumber(menu?.price, null);
    if (!(sellingPrice > 0)) continue;

    const cost = summary.totalCost;
    if (!(cost > 0)) continue;

    const costRate = calcMarginRate(cost, sellingPrice);
    if (costRate == null) continue;

    items.push({
      menuName: asDisplayText(menu?.menuName, '메뉴명 없음'),
      menuCategory: asDisplayText(menu?.category, '기타'),
      // 경보 비교는 반올림 전 값으로 한다(마진표와 같은 기준, 정책 D6)
      costRate,
      cost: Math.round(cost),
      sellingPrice,
      size: asDisplayText(menu?.size, '단일') || '단일',
      menuCode: asDisplayText(menu?.menuCode),
    });
  }
  return items;
}
