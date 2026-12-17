/**
 * lib/report/price-cost-impact.js — 가격 변동이 메뉴 원가에 준 영향 (순수)
 *
 * 기준 파일 단가와 최신 파일 단가로 같은 레시피 원가를 두 번 계산해 달라진 메뉴만 돌려준다.
 * 원가 보고서·레시피 출력과 같은 계산(buildRecipePrintRows, edgeCostResult)을 쓰므로 숫자가 같다.
 * 단가·고정 단가·기준일 단가 없음 규칙은 원가 보고서의 원가 변동과 같다(cost-comparison.js).
 */
import { buildCostComparisonPrices, compareCostRows } from '@/lib/report/cost-comparison';
import { buildRecipePrintRows } from '@/lib/report/recipe-print-rows';
import { edgeCostResult } from '@/lib/cost/edge-dough/calc';
import { componentEffectiveUnitPrice } from '@/lib/cost/shared/effective-cost';
import { dedupePriceRowsByProductCode } from '@/lib/price/duplicates';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';

/** price_rows → { productCode → { productCode, priceWithTax } } (buildUnitPriceMap 입력) */
export function priceRowMapFromRows(rows) {
  const map = new Map();
  for (const row of dedupePriceRowsByProductCode(asObjectArray(rows)).rows) {
    const productCode = asDisplayText(row?.productCode).trim();
    const priceWithTax = asFiniteNumber(row?.priceWithTax, null);
    if (productCode && priceWithTax != null) map.set(productCode, { productCode, priceWithTax });
  }
  return map;
}

function causesOf(beforeComponents, afterComponents) {
  const names = [];
  afterComponents.forEach((after, index) => {
    const before = beforeComponents[index];
    const a = asFiniteNumber(after?.unitPrice, null);
    const b = asFiniteNumber(before?.unitPrice, null);
    if ((a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-9)) return;
    const name = asDisplayText(after?.ingredientName);
    if (name && !names.includes(name)) names.push(name);
  });
  return names;
}

function rateOf(before, after) {
  return before > 0 ? ((after - before) / before) * 100 : 0;
}

/**
 * @param {{ baseRows, latestRows, ingredients, detailMaps, recipeGroups, edges, excludeMenuCodes,
 *   latestIsCurrent: boolean, dates: { base: string, latest: string } }} input
 * @returns {{ menus: object[], up: number, down: number, notComparable: object[], uncomputable: number,
 *   missingIngredients: object[], latestIsCurrent: boolean }}
 *   menus는 |변동액| 큰 순. notComparable은 어느 시점에든 단가가 없는 식자재를 써서 비교하지 않은 메뉴
 */
export function buildPriceCostImpact({
  baseRows,
  latestRows,
  ingredients,
  detailMaps,
  recipeGroups,
  edges,
  excludeMenuCodes,
  latestIsCurrent,
  dates,
} = {}) {
  const prices = buildCostComparisonPrices({
    ingredients,
    baseRowMap: priceRowMapFromRows(baseRows),
    latestRowMap: priceRowMapFromRows(latestRows),
    latestIsCurrent,
    dates,
  });
  const rowsOf = unitPriceMap => {
    const rows = new Map();
    buildRecipePrintRows({
      detailMaps,
      unitPriceMap,
      recipeGroups,
      excludeMenuCodes,
      halfHalfExcludeCodes: excludeMenuCodes,
    }).forEach((row, index) =>
      rows.set(`recipe|${index}`, {
        category: row.categoryLabel,
        code: row.menuCode,
        name: row.menuName,
        size: row.size,
        cost: row.totalCost,
        components: row.components,
      })
    );
    asObjectArray(edges).forEach((edge, index) =>
      rows.set(`edge|${index}`, {
        category: '엣지',
        code: '',
        name: asDisplayText(edge?.edgeType, '엣지'),
        size: asDisplayText(edge?.size),
        cost: edgeCostResult(edge, unitPriceMap).cost,
        components: asObjectArray(edge?.components).map(c => ({
          ...c,
          unitPrice: componentEffectiveUnitPrice(c, unitPriceMap),
        })),
      })
    );
    return rows;
  };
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

  const menus = [];
  const notComparable = [];
  let uncomputable = 0;
  for (const [key, after] of afterRows) {
    const before = beforeRows.get(key);
    const info = { category: after.category, code: after.code, name: after.name, size: after.size };
    if (missingByRow.has(key)) {
      notComparable.push({ ...info, after: after.cost, missing: missingByRow.get(key) });
      continue;
    }
    if (!before || before.cost === after.cost) continue;
    // 단가 말고 수량·구성품 문제로 원가를 못 내는 쪽이 있으면 변동으로 보지 않고 따로 센다
    if (before.cost == null || after.cost == null) {
      uncomputable += 1;
      continue;
    }
    menus.push({
      ...info,
      before: before.cost,
      after: after.cost,
      diff: after.cost - before.cost,
      rate: rateOf(before.cost, after.cost),
      causes: causesOf(before.components, after.components),
      ...(assumedByRow.has(key) ? { manualAssumed: assumedByRow.get(key) } : {}),
      ...(replacedByRow.has(key) ? { replacedPrice: replacedByRow.get(key) } : {}),
    });
  }

  menus.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.name.localeCompare(b.name, 'ko'));
  return {
    menus,
    up: menus.filter(m => m.diff > 0).length,
    down: menus.filter(m => m.diff < 0).length,
    notComparable,
    uncomputable,
    missingIngredients: missing,
    manualAssumedIngredients: assumed,
    replacedPriceIngredients: replaced,
    latestIsCurrent,
  };
}
