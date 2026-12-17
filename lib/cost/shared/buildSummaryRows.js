import { hasDetailRecipeComponents } from '@/lib/cost/recipe-source-precedence';
import {
  componentsCostResult,
  describeCostIssues,
  effectiveComponentsCost,
} from '@/lib/cost/shared/effective-cost';
import {
  buildHalfHalfCostBySize,
  isHalfHalfCandidateMenu,
  isHalfHalfCategory,
} from '@/lib/cost/half-half';
import { resolveMenuEdgeFamily } from '@/lib/menu-master/edge-family';
import {
  buildEffectiveRecipeComponents,
  normalizeRecipeGroupIds,
} from '@/lib/cost/recipe-groups/effective';
import { calcCostRate } from '@/lib/cost/rate-color';
import { findEdgeForMenu } from '@/lib/cost/edge-dough/lookup';
import { edgeCostResult } from '@/lib/cost/edge-dough/calc';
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
    let computed = false;
    let costIssue = '';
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
          const result = componentsCostResult(effectiveComponents, unitPriceMap, {
            requirePositiveQuantity: true,
          });
          cost = result.cost ?? 0;
          computed = result.cost != null;
          costIssue = describeCostIssues(result.issues);
        }
      }
    }

    const costRate = computed ? calcCostRate(cost, sellingPrice) : null;
    rows.push({
      id: `mp-${key}`,
      menuName,
      size,
      menuCode: firstEntry?.menuCode || '',
      rawCategory: category || '',
      category: norm,
      cost: computed ? Math.round(cost) : null,
      sellingPrice,
      costRate,
      hasCost: computed,
      ...(costIssue ? { costIssue } : {}),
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
  const edgeList = Array.isArray(edges) ? edges : [];
  for (const row of rows) {
    if (row.hasCost || row.costIssue) continue;
    if (!EDGE_SUMMARY_CATEGORIES.has(String(row.rawCategory || '').trim())) continue;
    const menu = {
      menuName: row.menuName,
      category: '엣지',
      edgeKey: masterByCode.get(row.menuCode)?.edgeKey || '',
      size: row.size,
    };
    // 석쇠처럼 추가 원가가 없는 기본 도우(costEdgeType null)는 원가 없이 둔다.
    if (resolveMenuEdgeFamily(menu)?.costEdgeType === null) continue;
    const result = edgeCostResult(findEdgeForMenu(menu, edgeList), unitPriceMap);
    if (result.cost == null) {
      row.costIssue = describeCostIssues(result.issues);
      continue;
    }
    if (!(result.cost > 0)) continue;
    row.cost = result.cost;
    row.costRate = calcCostRate(result.cost, row.sellingPrice);
    row.hasCost = true;
  }
  return rows;
}

/**
 * 자체 레시피 원가가 없는 하프앤하프 행을 오리지널 피자 (최대 + 최소) ÷ 2로 채운다
 * (lib/cost/half-half.js — 원가마진표·원가 보고서·메뉴마스터와 같은 규칙). rows를 고친다.
 * @param {Map} [masterByCode] - 단종·숨김 오리지널 피자를 후보에서 빼려고 쓴다
 */
export function applyHalfHalfSummaryCosts(rows, masterByCode = new Map()) {
  const candidates = rows
    .filter(row =>
      isHalfHalfCandidateMenu({
        ...(masterByCode.get(row.menuCode) || {}),
        category: row.rawCategory,
        menuCode: row.menuCode,
      })
    )
    .map(row => ({
      menuCode: row.menuCode,
      menuName: row.menuName,
      size: row.size || '단일',
      cost: row.hasCost ? row.cost : null,
      issues: row.costIssue
        ? [{ ingredientName: '', productCode: '', reason: row.costIssue }]
        : null,
    }));
  const halfBySize = buildHalfHalfCostBySize(candidates);
  for (const row of rows) {
    if (!isHalfHalfCategory(row.rawCategory) || row.hasCost || row.costIssue) continue;
    const half = halfBySize[row.size || '단일'];
    if (!half) continue;
    if (half.cost == null) {
      row.costIssue = describeCostIssues(half.issues);
      continue;
    }
    row.cost = Math.round(half.cost);
    row.costRate = calcCostRate(half.cost, row.sellingPrice);
    row.hasCost = true;
    row.halfHalf = { max: half.max, min: half.min, count: half.count };
  }
  return rows;
}
