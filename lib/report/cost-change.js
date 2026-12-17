/**
 * lib/report/cost-change.js — 원가 보고서의 "원가 변동 비교" (순수 함수)
 *
 * 과거 원가를 따로 저장하지 않는다. 현재 레시피에 기준일의 제때 단가 파일을 넣어 보고서와 같은
 * 계산(buildCostReportData)을 한 번 더 돌리고, 현재 보고서 값과 메뉴별로 비교한다.
 * 그래서 "현재 원가"는 보고서의 원가와 항상 같고, 레시피 변경은 차이로 잡히지 않는다.
 *
 * 기준일 원가는 그날 제때 단가만 쓰는 시뮬레이션 원가다(cost-comparison.js, 가격 보고서의 원가 영향과
 * 같은 규칙). 어느 날짜에든 제때 단가가 없는 식자재를 쓰는 메뉴는 다른 단가로 대신하지 않고
 * notComparable로 따로 돌려준다.
 */
import { withLastKnownPriceRows } from '@/lib/price/carry-over';
import { UnitPriceMap } from '@/lib/recipe';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { buildCostReportData } from './build-cost-report';
import { buildCostComparisonPrices, compareCostRows } from './cost-comparison';

const EPSILON = 1e-9;

/** 단가 파일별 제품코드 → 단가 (보고서의 최신 단가 조회와 같은 규칙, 제품코드 대소문자·앞뒤 공백 무시) */
export function buildPriceLookupsByFile(priceRows, priceFiles = []) {
  const rowsByFile = new Map();
  for (const row of asObjectArray(priceRows)) {
    if (row.fileId == null) continue;
    if (!rowsByFile.has(row.fileId)) rowsByFile.set(row.fileId, []);
    rowsByFile.get(row.fileId).push(row);
  }
  const lookups = new Map();
  for (const fileId of rowsByFile.keys()) {
    const lookup = new UnitPriceMap();
    for (const row of withLastKnownPriceRows(priceFiles, priceRows, fileId)) {
      const productCode = asDisplayText(row.productCode).trim();
      const priceWithTax = asFiniteNumber(row.priceWithTax, null);
      if (productCode && priceWithTax != null)
        lookup.set(productCode, { productCode, priceWithTax });
    }
    lookups.set(fileId, lookup);
  }
  return lookups;
}

/** 이름이 비어 있는 식자재는 제품코드로 보여 준다 */
const nameOf = (after, before, key) =>
  asDisplayText(after?.ingredientName) || asDisplayText(before?.ingredientName) || String(key);

function lookupsDiffer(a, b) {
  if (!a || !b) return false;
  for (const [code, row] of a) {
    const other = b.get(code);
    if (other && Math.abs(other.priceWithTax - row.priceWithTax) > EPSILON) return true;
  }
  return false;
}

/**
 * 비교 기준으로 고를 수 있는 단가 파일(최신 제외)과 자동 기준.
 * 자동 기준은 최신 파일과 단가가 하나라도 다른 가장 가까운 파일 — 날마다 받는 파일은 대부분
 * 전날과 같아서, 바로 앞 파일과 비교하면 늘 "변동 없음"이 된다.
 * @param {object[]} priceFiles 최신순
 */
export function listCostChangeBaselines(priceFiles, lookups) {
  const [latest, ...earlier] = asObjectArray(priceFiles);
  if (!latest || earlier.length === 0) return { latest: latest || null, options: [], autoId: null };
  const latestLookup = lookups.get(latest.id);
  const changed = earlier.find(file => lookupsDiffer(latestLookup, lookups.get(file.id)));
  return {
    latest,
    options: earlier.map(file => ({ id: file.id, date: asDisplayText(file.updateDate) })),
    autoId: (changed || earlier[0]).id,
  };
}

function menuRowsOf(report, catKeys, catMeta) {
  const rows = new Map();
  for (const key of catKeys) {
    const meta = catMeta[key];
    for (const menu of report[meta?.id]?.menus || []) {
      // 같은 코드가 두 카테고리에 걸리는 일은 없지만, 코드 없는 행끼리 섞이지 않게 이름을 더한다
      rows.set(`${meta.id}|${menu.code}|${menu.name}|${menu.size || ''}`, { ...menu, meta });
    }
  }
  return rows;
}

/**
 * @param {(key: string, when: 'before'|'after') => boolean} isManual 그날 단가 파일에 없어 수동 단가를 쓴 경우
 */
function ingredientChanges(beforeMap, afterMap, isManual, missingKeys) {
  const changes = [];
  for (const [key, after] of afterMap) {
    if (missingKeys.has(key)) continue;
    const before = beforeMap.get(key);
    const beforePrice = asFiniteNumber(before?.priceWithTax, null);
    const afterPrice = asFiniteNumber(after?.priceWithTax, null);
    if (beforePrice == null || afterPrice == null) continue;
    if (Math.abs(afterPrice - beforePrice) <= EPSILON) continue;
    changes.push({
      key,
      name: nameOf(after, before, key),
      beforePrice,
      afterPrice,
      delta: afterPrice - beforePrice,
      deltaPct: beforePrice > 0 ? ((afterPrice - beforePrice) / beforePrice) * 100 : null,
      beforeManual: isManual(key, 'before'),
      afterManual: isManual(key, 'after'),
      ...(before?.replacedFrom ? { beforeReplacedFrom: before.replacedFrom } : {}),
    });
  }
  return changes.sort((a, b) => Math.abs(b.deltaPct ?? 0) - Math.abs(a.deltaPct ?? 0));
}

/**
 * @param {{ prices: object[], ctx: object, ingredients: object[], priceFiles: object[],
 *   lookups: Map, baseFileId?: any, catKeys: string[], catMeta: object }} input
 * @returns {null | { baseDate: string, latestDate: string, baseFileId: any, autoId: any,
 *   options: object[], menus: object[], ingredients: object[], unpriced: number,
 *   notComparable: object[], missingIngredients: object[], manualAssumedIngredients: object[],
 *   replacedPriceIngredients: object[] }}
 *   수동 단가 두 시점 동일 가정 식자재가 들어간 메뉴는 menus[].manualAssumed에, 대체 전 식자재 단가를
 *   쓴 메뉴는 menus[].replacedPrice에 그 식자재 목록이 있다
 *   비교할 이전 단가 파일이 없으면 null
 */
export function buildCostChange({
  prices,
  ctx,
  ingredients,
  priceFiles,
  lookups,
  baseFileId = null,
  catKeys,
  catMeta,
}) {
  const { latest, options, autoId } = listCostChangeBaselines(priceFiles, lookups);
  if (!latest || options.length === 0) return null;
  const base =
    options.find(option => option.id === baseFileId) || options.find(o => o.id === autoId);
  const latestRowMap = lookups.get(latest.id);
  if (!latestRowMap) {
    throw new Error(`최신 단가 파일(${asDisplayText(latest.updateDate)})에 단가 행이 없어요.`);
  }
  const baseRowMap = lookups.get(base.id);
  if (!baseRowMap) {
    throw new Error(`기준일 단가 파일(${base.date})에 단가 행이 없어요.`);
  }
  const comparison = buildCostComparisonPrices({
    ingredients,
    baseRowMap,
    latestRowMap,
    latestIsCurrent: true,
    dates: { base: base.date, latest: asDisplayText(latest.updateDate) },
  });
  const {
    beforeRows,
    afterRows,
    missingByRow,
    missing,
    assumedByRow,
    assumed,
    replacedByRow,
    replaced,
  } = compareCostRows(comparison, upm =>
    menuRowsOf(buildCostReportData(prices, { ...ctx, upm }, catKeys, catMeta), catKeys, catMeta)
  );

  // 묶음 품목은 구성 코드의 단가를 합쳐 쓰므로 수동 단가로 표시하지 않는다
  const composites = new UnitPriceMap();
  for (const item of asObjectArray(ingredients)) {
    if (Array.isArray(item.compositeOf) && item.compositeOf.length > 0) {
      composites.set(asDisplayText(item.productCode), true);
    }
  }
  const sides = { before: lookups.get(base.id), after: latestRowMap };
  const mapOf = { before: comparison.before, after: comparison.after };
  const isManual = (key, when) =>
    !composites.has(key) &&
    !(sides[when]?.get(key)?.priceWithTax > 0) &&
    !mapOf[when].get(key)?.replacedFrom;

  const menus = [];
  const notComparable = [];
  let unpriced = 0;
  for (const [key, after] of afterRows) {
    const info = {
      catId: after.meta.id,
      catLabel: after.meta.label,
      catColor: after.meta.color,
      code: after.code,
      name: after.name,
      size: after.size || '',
      sale: after.sale,
    };
    if (missingByRow.has(key)) {
      notComparable.push({ ...info, afterCost: after.cost, missing: missingByRow.get(key) });
      continue;
    }
    const prev = beforeRows.get(key);
    if (!prev || prev.cost === after.cost) continue;
    // 한쪽 원가가 0이면 그 시점에 단가가 없던 것이라 오르내림으로 볼 수 없다
    if (!(prev.cost > 0) || !(after.cost > 0)) {
      unpriced += 1;
      continue;
    }
    menus.push({
      ...info,
      beforeCost: prev.cost,
      afterCost: after.cost,
      delta: after.cost - prev.cost,
      deltaPct: ((after.cost - prev.cost) / prev.cost) * 100,
      beforeRate: prev.rate,
      afterRate: after.rate,
      ...(assumedByRow.has(key) ? { manualAssumed: assumedByRow.get(key) } : {}),
      ...(replacedByRow.has(key) ? { replacedPrice: replacedByRow.get(key) } : {}),
    });
  }
  menus.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    baseDate: base.date,
    latestDate: asDisplayText(latest.updateDate),
    baseFileId: base.id,
    autoId,
    options,
    menus,
    ingredients: ingredientChanges(
      comparison.before,
      comparison.after,
      isManual,
      new Set(comparison.missing.map(item => item.key))
    ),
    unpriced,
    notComparable,
    missingIngredients: missing,
    manualAssumedIngredients: assumed,
    replacedPriceIngredients: replaced,
  };
}
