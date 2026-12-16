import { buildUnitPriceMap } from '@/lib/recipe';
import { getAllIngredients } from '@/lib/ingredient';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { getAllMenuPrices } from '@/lib/cost/menu-price';
import { loadMenuRecipeMaps } from '@/lib/menu-recipes';
import { getAllMenuMaster } from '@/lib/menu-master';
import { buildHiddenMenuCodeSet } from '@/lib/report/recipe-print-rows';
import { buildCurrentPriceRowMap } from '@/lib/price/price-lookup';
import { getMenuCodeRank } from '@/lib/menu-categories';
import {
  applyEdgeSummaryCosts,
  applyHalfHalfSummaryCosts,
  buildRows,
  catRank,
} from '@/lib/cost/shared/buildSummaryRows';
import { getAllEdges } from '@/lib/cost/edge-dough';

export function sortAllSummaryRows(rows) {
  return rows.sort((a, b) => {
    const categoryRank = catRank(a.category) - catRank(b.category);
    if (categoryRank !== 0) return categoryRank;
    const menuRank = getMenuCodeRank(a.menuCode) - getMenuCodeRank(b.menuCode);
    if (menuRank !== 0) return menuRank;
    return (a.menuName || '').localeCompare(b.menuName || '', 'ko');
  });
}

export async function loadAllSummaryRows() {
  const [allMenuPrices, allIngredients, recipeMaps, latestPriceRows, recipeGroups, masters, edges] =
    await Promise.all([
      getAllMenuPrices(),
      getAllIngredients(),
      loadMenuRecipeMaps(),
      buildCurrentPriceRowMap(),
      getAllRecipeGroups(),
      getAllMenuMaster(),
      getAllEdges(),
    ]);

  const unitPriceMap = buildUnitPriceMap(allIngredients, latestPriceRows);
  // 숨김 메뉴는 원가마진표와 같이 빼고 보여 준다(정책 D4)
  const hiddenCodes = buildHiddenMenuCodeSet(masters);
  const visiblePrices = allMenuPrices.filter(price => !hiddenCodes.has(price.menuCode));
  const rows = buildRows(visiblePrices, recipeMaps, unitPriceMap, recipeGroups);
  const masterByCode = new Map(masters.map(master => [master.menuCode, master]));
  applyEdgeSummaryCosts(rows, edges, unitPriceMap, masterByCode);
  applyHalfHalfSummaryCosts(rows, masterByCode);

  return sortAllSummaryRows(rows);
}
