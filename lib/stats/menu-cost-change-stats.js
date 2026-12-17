/**
 * lib/stats/menu-cost-change-stats.js — 홈 대시보드 "원가 변동한 메뉴" 위젯 데이터.
 *
 * 원가 변동 이력을 위한 새 스토어는 두지 않는다 — 최근 단가파일 2건(직전/최신)의
 * price_rows를 각각 현재 menu_recipes에 대입해 그 시점 원가를 재계산하고 비교한다(시뮬레이션 원가).
 * 직전 시점은 그날 제때 단가만 쓰고(lib/report/cost-comparison.js), 그날 단가가 없는 식자재를 쓰는
 * 메뉴는 변동 목록에서 빼고 notComparable 수로 따로 돌려준다. 단가파일이 1개뿐이면 비교할 이전
 * 시점이 없다는 뜻이라 빈 목록 + reason:'NO_BASELINE'을 반환한다.
 *
 * 브랜드+파일ID 조합으로 모듈 스코프 캐시 — 단가 업로드/레시피 저장 시 무효화한다.
 */
import { getPriceFiles, getCurrentPriceRows } from '@/lib/price';
import { onPriceUpload } from '@/lib/price/price-events';
import { getAllMenuMaster } from '@/lib/menu-master';
import { loadMenuRecipeMaps } from '@/lib/menu-recipes';
import { getAllIngredients } from '@/lib/ingredient';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { getAllEdges } from '@/lib/cost/edge-dough';
import { onStoresChanged } from '@/lib/db/revision';
import { getActiveBrandId } from '@/lib/active-brand';
import { hasStore } from '@/lib/db';
import {
  buildMenuCostMapFromUnitPrices,
  buildPriceRowMap,
  diffMenuCostMaps,
} from '@/lib/cost/history/price-file-cost';
import { buildCostComparisonPrices, compareCostRows } from '@/lib/report/cost-comparison';

let cache = null; // { key, result }

/** 단가 업로드가 일어나면 다음 조회에서 새로 계산하도록 캐시를 비운다. */
onPriceUpload(() => {
  cache = null;
});

const COST_INPUT_STORES = new Set([
  'menu_master',
  'menu_recipes',
  'cost_ingredients',
  'cost_recipe_groups',
  'cost_edge_dough',
  'price_files',
  'price_rows',
]);

onStoresChanged(({ stores }) => {
  if (stores.some(store => COST_INPUT_STORES.has(store))) cache = null;
});

/** 레시피 저장 등 캐시를 무효화해야 하는 다른 이벤트에서 수동으로 호출. */
export function invalidateMenuCostChangeCache() {
  cache = null;
}

const EMPTY_RESULT = { items: [], baseDate: null, targetDate: null, total: 0 };

/**
 * @returns {Promise<{items: Array, baseDate: string|null, targetDate: string|null,
 *   total: number, notComparable?: number, missingIngredients?: object[],
 *   reason?: 'NO_BASELINE'}>}
 */
export async function getMenuCostChanges() {
  if (!hasStore('price_files') || !hasStore('price_rows') || !hasStore('menu_recipes')) {
    return EMPTY_RESULT;
  }

  const files = await getPriceFiles();
  if (files.length < 2) {
    return { ...EMPTY_RESULT, targetDate: files[0]?.updateDate ?? null, reason: 'NO_BASELINE' };
  }

  const [latestFile, prevFile] = files;
  const brandId = getActiveBrandId();
  const key = `${brandId}:${prevFile.id}:${latestFile.id}`;
  if (cache?.key === key) return cache.result;

  const [menus, recipeMaps, ingredients, recipeGroups, edges, prevRows, latestRows] =
    await Promise.all([
      getAllMenuMaster(),
      loadMenuRecipeMaps(),
      getAllIngredients(),
      getAllRecipeGroups(),
      getAllEdges(),
      getCurrentPriceRows(prevFile.id),
      getCurrentPriceRows(latestFile.id),
    ]);

  const prices = buildCostComparisonPrices({
    ingredients,
    baseRowMap: buildPriceRowMap(prevRows),
    latestRowMap: buildPriceRowMap(latestRows),
    latestIsCurrent: true,
    dates: { base: prevFile.updateDate, latest: latestFile.updateDate },
  });
  const rowsOf = unitPriceMap =>
    new Map(
      [
        ...buildMenuCostMapFromUnitPrices({
          menus,
          recipeMaps,
          unitPriceMap,
          recipeGroups,
          edges,
        }),
      ].map(([menuCode, entry]) => [menuCode, { ...entry, cost: entry.totalCost }])
    );
  const {
    beforeRows,
    afterRows,
    missingByRow,
    missing,
    assumedByRow,
    assumed,
    replacedByRow,
    replaced,
  } = compareCostRows(prices, rowsOf);
  const comparable = rows => new Map([...rows].filter(([menuCode]) => !missingByRow.has(menuCode)));

  const items = diffMenuCostMaps(comparable(beforeRows), comparable(afterRows)).map(item => ({
    ...item,
    ...(assumedByRow.has(item.menuCode) ? { manualAssumed: assumedByRow.get(item.menuCode) } : {}),
    ...(replacedByRow.has(item.menuCode)
      ? { replacedPrice: replacedByRow.get(item.menuCode) }
      : {}),
  }));
  const result = {
    items,
    baseDate: prevFile.updateDate ?? null,
    targetDate: latestFile.updateDate ?? null,
    total: items.length,
    notComparable: missingByRow.size,
    missingIngredients: missing,
    manualAssumedIngredients: assumed,
    replacedPriceIngredients: replaced,
  };
  cache = { key, result };
  return result;
}
