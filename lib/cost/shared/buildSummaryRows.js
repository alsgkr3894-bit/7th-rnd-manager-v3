import { hasDetailRecipeComponents } from '@/lib/cost/recipe-source-precedence';
import { effectiveComponentsCost } from '@/lib/cost/shared/effective-cost';
import {
  buildEffectiveRecipeComponents,
  normalizeRecipeGroupIds,
} from '@/lib/cost/recipe-groups/effective';
import { calcCostRate } from '@/lib/cost/rate-color';
import { findEdgeForMenu } from '@/lib/cost/edge-dough/lookup';
import { edgeTotalCost } from '@/lib/cost/edge-dough/calc';
import { MENU_CATEGORY } from '@/lib/menu-categories';
import {
  isExtraToppingCategory,
  isPersonalPizzaCategory,
  isPizzaCategory,
  isSetCategory,
  isSideCategory,
} from '@/lib/menu-master/category-policy';

export const CAT_ORDER = [
  MENU_CATEGORY.PIZZA,
  MENU_CATEGORY.PERSONAL,
  MENU_CATEGORY.SIDE,
  MENU_CATEGORY.SET,
  MENU_CATEGORY.EXTRA_TOPPING,
  MENU_CATEGORY.ETC,
];

export function normalizeCategory(cat) {
  if (!cat) return '기타';
  if (isPizzaCategory(cat, { includePersonal: false })) return '피자';
  if (isPersonalPizzaCategory(cat)) return '1인피자';
  if (isExtraToppingCategory(cat)) return MENU_CATEGORY.EXTRA_TOPPING;
  if (isSideCategory(cat) || cat === '음료' || cat === '엣지') return '사이드';
  if (isSetCategory(cat)) return '세트박스';
  return '기타';
}

export function catRank(cat) {
  const i = CAT_ORDER.indexOf(cat);
  return i === -1 ? 99 : i;
}

export function detailStoreFor(rawCat, maps) {
  const c = rawCat || '';
  if (c === '1인피자') return maps.personal;
  if (c === '세트박스') return maps.set;
  if (isExtraToppingCategory(c)) return maps.topping;
  if (c === '사이드' || c === '소스' || c === '음료' || c === '엣지') return maps.side;
  if (c === '피자' || c.startsWith('피자/')) return maps.pizza;
  return null;
}

export function detailComponentCost(components, unitPriceMap = new Map()) {
  return effectiveComponentsCost(components, unitPriceMap);
}

/**
 * 전체 종합 원가표 행. 메뉴(메뉴코드) + 규격(L·R·단일)마다 한 줄이다(정책 D7).
 * 예전에는 메뉴명으로만 묶어 L/R 중 첫 줄만 보였고, 이름·규격이 같은 다른 메뉴(사이드 콜라·음료 콜라)도
 * 한 줄로 합쳐져 하나가 사라졌다 — 원가마진표처럼 메뉴코드로 묶는다(코드가 없을 때만 이름+규격+카테고리).
 */
export function buildRows(menuPrices, detailMaps, unitPriceMap = new Map(), recipeGroups = []) {
  const rows = [];

  const byMenu = new Map();
  for (const mp of menuPrices) {
    if (!mp.menuName) continue;
    const size = String(mp.size ?? '').trim();
    const menuCode = String(mp.menuCode ?? '').trim();
    const key = menuCode
      ? `code:${menuCode}|${size}`
      : `name:${mp.menuName}|${size}|${String(mp.category ?? '').trim()}`;
    if (!byMenu.has(key))
      byMenu.set(key, { menuName: mp.menuName, size, category: mp.category || '', entries: [] });
    const g = byMenu.get(key);
    if (!g.category && mp.category) g.category = mp.category;
    g.entries.push({ menuCode: mp.menuCode, size: mp.size, price: mp.price });
  }

  for (const [key, { menuName, size, category, entries }] of byMenu) {
    const firstEntry = entries[0];
    const norm = normalizeCategory(category);
    const detailMap = detailStoreFor(category, detailMaps);

    let cost = 0;
    let sellingPrice = firstEntry?.price ?? null;

    if (detailMap) {
      const detailRecipes = entries.map(e => detailMap.get(e.menuCode)).filter(Boolean);
      const rec =
        detailRecipes.find(
          recipe =>
            hasDetailRecipeComponents(recipe) ||
            normalizeRecipeGroupIds(recipe?.selectedRecipeGroupIds).length > 0
        ) || detailRecipes[0];
      if (rec) {
        const entry = entries.find(e => e.menuCode === rec.menuCode) || firstEntry;
        const effectiveComponents = buildEffectiveRecipeComponents(
          {
            menuCode: rec.menuCode || entry?.menuCode,
            menuName,
            category,
            size: rec.size || entry?.size,
          },
          rec,
          recipeGroups
        );
        if (hasDetailRecipeComponents(rec) || effectiveComponents.length > 0) {
          cost = detailComponentCost(effectiveComponents, unitPriceMap);
        }
      }
    }

    const costRate = cost > 0 ? calcCostRate(cost, sellingPrice) : null;
    rows.push({
      id: `mp-${key}`,
      menuName,
      size,
      menuCode: firstEntry?.menuCode || '',
      rawCategory: category || '',
      category: norm,
      cost: cost > 0 ? Math.round(cost) : null,
      sellingPrice,
      costRate,
      hasCost: cost > 0,
    });
  }

  return rows;
}

const EDGE_SUMMARY_CATEGORIES = new Set(['엣지', '엣지&도우', '엣지 & 도우']);

export function applyEdgeSummaryCosts(
  rows,
  edges,
  unitPriceMap = new Map(),
  masterByCode = new Map()
) {
  if (!Array.isArray(edges) || edges.length === 0) return rows;
  for (const row of rows) {
    if (row.hasCost || !EDGE_SUMMARY_CATEGORIES.has(String(row.rawCategory || '').trim())) continue;
    const edge = findEdgeForMenu(
      {
        menuName: row.menuName,
        category: '엣지',
        edgeKey: masterByCode.get(row.menuCode)?.edgeKey || '',
        size: row.size,
      },
      edges
    );
    if (!edge) continue;
    const cost = edgeTotalCost(edge, unitPriceMap);
    if (!(cost > 0)) continue;
    row.cost = Math.round(cost);
    row.costRate = calcCostRate(cost, row.sellingPrice);
    row.hasCost = true;
  }
  return rows;
}
