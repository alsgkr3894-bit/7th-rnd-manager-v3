/**
 * lib/report/cost-change.js — 원가 보고서의 "원가 변동 비교" (순수 함수)
 *
 * 과거 원가를 따로 저장하지 않는다. 현재 레시피에 기준일의 제때 단가 파일을 넣어 보고서와 같은
 * 계산(buildCostReportData)을 한 번 더 돌리고, 현재 보고서 값과 메뉴별로 비교한다.
 * 그래서 "현재 원가"는 보고서의 원가와 항상 같고, 수동 단가·레시피 변경은 차이로 잡히지 않는다.
 *
 * 한쪽 날짜에만 단가가 있는 식자재는 양쪽을 현재 값으로 맞춘다. 그대로 두면 단가가 없던 날의
 * 원가가 그만큼 작게 나와, 단가가 새로 생긴 것이 큰 폭의 인상처럼 보인다.
 */
import { withLastKnownPriceRows } from '@/lib/price/carry-over';
import { buildUnitPriceMap } from '@/lib/recipe';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { buildCostReportData } from './build-cost-report';

const EPSILON = 1e-9;

/** 단가 파일별 제품코드 → 단가 (보고서의 최신 단가 조회와 같은 규칙) */
export function buildPriceLookupsByFile(priceRows, priceFiles = []) {
  const rowsByFile = new Map();
  for (const row of asObjectArray(priceRows)) {
    if (row.fileId == null) continue;
    if (!rowsByFile.has(row.fileId)) rowsByFile.set(row.fileId, []);
    rowsByFile.get(row.fileId).push(row);
  }
  const lookups = new Map();
  for (const fileId of rowsByFile.keys()) {
    const lookup = new Map();
    for (const row of withLastKnownPriceRows(priceFiles, priceRows, fileId)) {
      const productCode = asDisplayText(row.productCode);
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

/**
 * 기준일 단가표에서 한쪽에만 단가가 있는 식자재를 현재 값으로 바꾼다.
 * @returns {string[]} 그렇게 맞춘 식자재 이름
 */
function alignMissingPrices(beforeMap, afterMap) {
  const aligned = [];
  for (const [key, after] of afterMap) {
    const before = beforeMap.get(key);
    const hasBefore = asFiniteNumber(before?.unitPrice, null) != null;
    const hasAfter = asFiniteNumber(after?.unitPrice, null) != null;
    if (hasBefore === hasAfter) continue;
    beforeMap.set(key, after);
    aligned.push(nameOf(after, before, key));
  }
  return aligned;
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
function ingredientChanges(beforeMap, afterMap, isManual) {
  const changes = [];
  for (const [key, after] of afterMap) {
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
    });
  }
  return changes.sort((a, b) => Math.abs(b.deltaPct ?? 0) - Math.abs(a.deltaPct ?? 0));
}

/**
 * @param {{ prices: object[], ctx: object, ingredients: object[], priceFiles: object[],
 *   lookups: Map, baseFileId?: any, current: object, catKeys: string[], catMeta: object }} input
 *   current는 화면에 표시 중인 buildCostReportData 결과
 * @returns {null | { baseDate: string, latestDate: string, baseFileId: any, autoId: any,
 *   options: object[], menus: object[], ingredients: object[], unpriced: number,
 *   alignedIngredients: string[] }}
 *   비교할 이전 단가 파일이 없으면 null
 */
export function buildCostChange({
  prices,
  ctx,
  ingredients,
  priceFiles,
  lookups,
  baseFileId = null,
  current,
  catKeys,
  catMeta,
}) {
  const { latest, options, autoId } = listCostChangeBaselines(priceFiles, lookups);
  if (!latest || options.length === 0) return null;
  const base =
    options.find(option => option.id === baseFileId) || options.find(o => o.id === autoId);
  const beforeUpm = buildUnitPriceMap(
    asObjectArray(ingredients),
    lookups.get(base.id) || new Map(),
    { ignorePinned: true }
  );
  const alignedIngredients = alignMissingPrices(beforeUpm, ctx.upm);
  const before = menuRowsOf(
    buildCostReportData(prices, { ...ctx, upm: beforeUpm }, catKeys, catMeta),
    catKeys,
    catMeta
  );

  // 묶음 품목은 구성 코드의 단가를 합쳐 쓰므로 수동 단가로 표시하지 않는다
  const composites = new Set(
    asObjectArray(ingredients)
      .filter(item => Array.isArray(item.compositeOf) && item.compositeOf.length > 0)
      .map(item => item.productCode)
  );
  const sides = { before: lookups.get(base.id), after: lookups.get(latest.id) };
  const isManual = (key, when) =>
    !composites.has(key) && !(sides[when]?.get(key)?.priceWithTax > 0);

  const menus = [];
  let unpriced = 0;
  for (const [key, after] of menuRowsOf(current, catKeys, catMeta)) {
    const prev = before.get(key);
    if (!prev || prev.cost === after.cost) continue;
    // 한쪽 원가가 0이면 그 시점에 단가가 없던 것이라 오르내림으로 볼 수 없다
    if (!(prev.cost > 0) || !(after.cost > 0)) {
      unpriced += 1;
      continue;
    }
    menus.push({
      catId: after.meta.id,
      catLabel: after.meta.label,
      catColor: after.meta.color,
      code: after.code,
      name: after.name,
      size: after.size || '',
      sale: after.sale,
      beforeCost: prev.cost,
      afterCost: after.cost,
      delta: after.cost - prev.cost,
      deltaPct: ((after.cost - prev.cost) / prev.cost) * 100,
      beforeRate: prev.rate,
      afterRate: after.rate,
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
    ingredients: ingredientChanges(beforeUpm, ctx.upm, isManual),
    unpriced,
    alignedIngredients,
  };
}
