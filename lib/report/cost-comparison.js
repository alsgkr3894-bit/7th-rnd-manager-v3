/**
 * lib/report/cost-comparison.js — 두 시점 단가로 같은 레시피 원가를 비교하는 공통 규칙 (순수)
 *
 * 가격 보고서 "원가 영향"(price-cost-impact.js), 원가 보고서 "원가 변동"(cost-change.js),
 * 홈 "원가 변동한 메뉴", 단가 상승 알림, 원가마진표 과거 단가 보기가 함께 쓴다.
 *  - 과거 시점 단가: 그 단가 파일 + 그 파일에 없는 코드는 그 전 마지막 제때 단가(호출자가 만든 행 맵)만 쓴다.
 *    고정 단가·수동 단가·구성품에 저장된 단가는 지금 값이라 과거 단가로 쓰지 않는다(buildPastUnitPriceMap).
 *  - 현재 시점 단가(최신 파일이 지금 단가일 때): 원가 화면과 같은 규칙(buildUnitPriceMap).
 *  - 어느 한쪽 시점에 제때 단가가 없는 식자재: 다른 단가로 대신하지 않는다. 그 식자재가 원가에
 *    들어가는 메뉴는 "비교 불가"로 따로 돌려준다.
 *  - 수동 단가만 있고 두 시점 모두 단가 파일 기록이 없는 식자재: 지금 수동 단가를 두 시점에 같게 넣고,
 *    그 식자재가 들어가는 메뉴는 "수동 단가(이력 없음) — 두 시점 동일 가정"으로 표시한다(2026-12-16 결정).
 *  - 과거 원가는 현재 레시피·기준수량·판매가로 다시 계산한 시뮬레이션 원가다(그 시점 레시피 기록이 아니다).
 */
import { resolveCompositePrice } from '@/lib/cost/composite-price';
import { pinnedPriceOf } from '@/lib/price/pinned-price';
import { buildPastUnitPriceMap, buildUnitPriceMap, UnitPriceMap } from '@/lib/recipe';
import { buildPredecessorLookup } from '@/lib/ingredient/replacement-links';
import { asDisplayText, asObjectArray } from '@/lib/ui/prop-guards';

export const MISSING_PRICE_LABEL = { base: '기준일', latest: '비교일' };

export const MISSING_REASON_LABEL = {
  file: '그날 단가 파일에 없음',
  manual: '수동 단가만 있음·날짜별 기록 없음',
  pinned: '고정 단가·날짜별 기록 없음',
  'invalid-base-quantity': '기준수량 오류로 단가 계산 불가',
  unlinked: '식자재 목록에 연결되지 않은 구성품',
};

/*
 * 수동 단가(날짜별 기록 없음) 식자재를 과거 원가에서 어떻게 볼지 — 2026-12-16 결정: 'same-at-both'.
 *  'missing'      : 기준일 단가 없음 → 그 식자재를 쓰는 메뉴는 비교 불가
 *  'same-at-both' : 수동 단가(이력 없음) — 두 시점 동일 가정으로 지금 수동 단가를 두 시점에 넣는다
 * 이 값 하나만 바꾸면 보고서·홈·알림·원가마진표 과거 보기에 함께 적용된다.
 */
export const MANUAL_PRICE_RULE = 'same-at-both';

export const MANUAL_SAME_LABEL = '수동 단가(이력 없음) — 두 시점 동일 가정';

export const REPLACED_PRICE_LABEL = '대체 전 식자재 단가 사용';

export const PAST_COST_SIMULATION_LABEL = '시뮬레이션 원가 (현재 레시피 × 기준일 단가)';

const PAST_COST_SIMULATION_HEAD =
  '실제 과거 원가가 아니라 현재 레시피·기준수량·판매가에 그날 제때 단가만 넣어 다시 계산한 값입니다. ' +
  '그날 단가가 없는 식자재가 대체 연결된 식자재면 대체 전 식자재의 그날 단가를 씁니다. ';

export const PAST_COST_SIMULATION_NOTE =
  PAST_COST_SIMULATION_HEAD +
  (MANUAL_PRICE_RULE === 'same-at-both'
    ? '수동 단가(이력 없음) — 두 시점 동일 가정으로 지금 수동 단가를 넣었습니다. 그 밖에 그날 단가가 없는 식자재(고정 단가 포함)를 쓰는 메뉴는 원가·원가율을 내지 않고 비교 불가로 따로 표시합니다.'
    : '그날 단가가 없는 식자재(수동·고정 단가 포함)를 쓰는 메뉴는 원가·원가율을 내지 않고 비교 불가로 따로 표시합니다.');

/** 출력(엑셀·PDF·인쇄)용 안내 — 수동 단가 두 시점 동일 가정 문구는 화면에서만 보인다(2026-12-17 결정) */
export const PAST_COST_SIMULATION_PRINT_NOTE =
  PAST_COST_SIMULATION_HEAD +
  '그날 단가가 없는 식자재를 쓰는 메뉴는 원가·원가율을 내지 않고 비교 불가로 따로 표시합니다.';

const keepManualPrice = MANUAL_PRICE_RULE === 'same-at-both';

// 메뉴가 그 식자재를 쓰는지 알아보려고 단가를 크게 바꿔 본다 — 0.001 단위만 써도 원가가 달라지는 크기
const PROBE_UNIT_PRICE = 1e6;

/** 제품코드는 대소문자·앞뒤 공백을 가리지 않는다 — 단가 행 맵도 그 기준으로 찾는다 */
function foldedRows(rowMap) {
  const folded = new UnitPriceMap();
  for (const [code, row] of rowMap) folded.set(code, row);
  return folded;
}

function hasFilePrice(meta, rowMap) {
  if (Array.isArray(meta.compositeOf) && meta.compositeOf.length > 0) {
    return resolveCompositePrice(meta.compositeOf, rowMap, { mode: 'strict' }).priceWithTax != null;
  }
  return rowMap.get(meta.productCode)?.priceWithTax > 0;
}

/** 기본제공(무상) 식자재 — 0원이 정상이라 날짜와 상관없이 두 시점 모두 0원이다 */
function isFreeProvided(meta) {
  return (
    meta.freeProvided === true && !(Number(meta.priceOverride) > 0) && pinnedPriceOf(meta) == null
  );
}

/** 수동 단가만 있는 식자재 — 고정 단가가 아니고, 코드가 없거나 두 시점 단가 파일 어디에도 단가가 없다 */
function isManualOnly(meta, baseRows, latestRows) {
  if (pinnedPriceOf(meta) != null || isFreeProvided(meta)) return false;
  if (!meta.productCode) return true;
  return (
    meta.priceOverride != null && !hasFilePrice(meta, baseRows) && !hasFilePrice(meta, latestRows)
  );
}

/**
 * 그날 단가 파일에 없는 (지금 쓰는) 식자재가 대체 연결된 식자재면, 그날 단가가 있는 가장 가까운 대체 전 식자재의
 * 단가(그 식자재의 기준수량으로 계산한 단위 단가)를 넣는다. 넣은 식자재 목록을 돌려준다.
 */
function fillFromPredecessors({ list, map, rowMap, side, date, predecessorsOf }) {
  const filled = [];
  for (const meta of list) {
    const key = meta.productCode || (meta.id != null ? String(meta.id) : null);
    if (!key || !meta.productCode || map.get(key)?.unitPrice != null) continue;
    if (meta.discontinued === true || meta.excluded === true || hasFilePrice(meta, rowMap))
      continue;
    for (const pred of predecessorsOf(meta)) {
      if (!hasFilePrice(pred, rowMap)) continue;
      const entry = buildPastUnitPriceMap([pred], rowMap).get(pred.productCode);
      if (entry?.unitPrice == null) break;
      const fromProductCode = asDisplayText(pred.productCode);
      const fromName = asDisplayText(pred.ingredientName) || fromProductCode;
      map.set(key, {
        ...map.get(key),
        priceWithTax: entry.priceWithTax,
        unitPrice: entry.unitPrice,
        unitPriceIssue: null,
        replacedFrom: { productCode: fromProductCode, name: fromName },
      });
      filled.push({
        key,
        productCode: asDisplayText(meta.productCode),
        name: asDisplayText(meta.ingredientName) || asDisplayText(meta.productCode),
        side,
        date,
        fromProductCode,
        fromName,
        fromPrice: entry.priceWithTax,
      });
      break;
    }
  }
  return filled;
}

function missingReasonOf(meta, rowMap, manualOnly) {
  if (pinnedPriceOf(meta) != null) return 'pinned';
  if (manualOnly) return 'manual';
  return hasFilePrice(meta, rowMap) ? 'invalid-base-quantity' : 'file';
}

/**
 * @param {{ ingredients: object[], baseRowMap: Map, latestRowMap: Map, latestIsCurrent: boolean,
 *   dates: { base: string, latest: string } }} input
 *   행 맵은 productCode → { priceWithTax } (buildUnitPriceMap 입력). latestIsCurrent는 비교일이
 *   가장 최근 단가 파일(=지금 원가)인지 — 아니면 비교일도 과거 규칙으로 계산한다.
 * @returns {{ before: Map, after: Map, latestIsCurrent: boolean, dates: object,
 *   missing: { key: string, productCode: string, name: string, side: 'base'|'latest',
 *   date: string, reason: string }[], assumed: { key: string, productCode: string, name: string }[] }}
 *   assumed는 수동 단가를 두 시점에 같게 넣은 식자재(MANUAL_PRICE_RULE 'same-at-both'일 때만),
 *   replaced는 그날 단가가 없어 대체 전 식자재의 그날 단가를 넣은 식자재
 */
export function buildCostComparisonPrices({
  ingredients,
  baseRowMap,
  latestRowMap,
  latestIsCurrent,
  dates,
}) {
  if (typeof latestIsCurrent !== 'boolean') {
    throw new Error('원가 비교: 비교일이 현재 단가인지(latestIsCurrent)를 정해야 합니다.');
  }
  if (!asDisplayText(dates?.base) || !asDisplayText(dates?.latest)) {
    throw new Error('원가 비교: 기준일·비교일 날짜가 없습니다.');
  }
  const list = asObjectArray(ingredients);
  const baseRows = foldedRows(baseRowMap);
  const latestRows = foldedRows(latestRowMap);
  const manualOnlyMetas = new Set();
  for (const meta of list) {
    if (isManualOnly(meta, baseRows, latestRows)) manualOnlyMetas.add(meta);
  }
  const pastList = list.map(meta =>
    keepManualPrice && manualOnlyMetas.has(meta) ? meta : { ...meta, priceOverride: null }
  );
  const before = buildPastUnitPriceMap(pastList, baseRows, { keepManualPrice: true });
  const after = latestIsCurrent
    ? buildUnitPriceMap(list, latestRows)
    : buildPastUnitPriceMap(pastList, latestRows, { keepManualPrice: true });
  const pastSides = latestIsCurrent
    ? [['base', baseRows, before]]
    : [
        ['base', baseRows, before],
        ['latest', latestRows, after],
      ];
  const predecessorsOf = buildPredecessorLookup(list);
  const replaced = pastSides.flatMap(([side, rowMap, map]) =>
    fillFromPredecessors({
      list,
      map,
      rowMap,
      side,
      date: asDisplayText(dates[side]),
      predecessorsOf,
    })
  );
  const missing = [];
  const assumed = [];
  for (const meta of list) {
    const key = meta.productCode || (meta.id != null ? String(meta.id) : null);
    if (!key) continue;
    const name = asDisplayText(meta.ingredientName) || asDisplayText(meta.productCode);
    const manualOnly = manualOnlyMetas.has(meta);
    let baseMissing = false;
    for (const [side, rowMap, map] of pastSides) {
      if (map.get(key)?.unitPrice != null) continue;
      if (side === 'base') baseMissing = true;
      missing.push({
        key,
        productCode: asDisplayText(meta.productCode),
        name,
        side,
        date: asDisplayText(dates[side]),
        reason: missingReasonOf(meta, rowMap, manualOnly),
      });
    }
    if (keepManualPrice && manualOnly && !baseMissing) {
      assumed.push({ key, productCode: asDisplayText(meta.productCode), name });
    }
    // 지금 원가 쪽은 원가 화면 규칙을 따르되, 제때 단가가 아닌 값(수동·고정 단가)이면 두 시점 단가 변동으로 볼 수 없다
    if (latestIsCurrent && (!hasFilePrice(meta, latestRows) || pinnedPriceOf(meta) != null)) {
      if (baseMissing || isFreeProvided(meta)) continue;
      if (keepManualPrice && manualOnly) continue;
      missing.push({
        key,
        productCode: asDisplayText(meta.productCode),
        name,
        side: 'latest',
        date: asDisplayText(dates.latest),
        reason: missingReasonOf(meta, latestRows, manualOnly),
      });
    }
  }
  return { before, after, latestIsCurrent, dates, missing, assumed, replaced };
}

const missingItemLabel = item => {
  const code = item.productCode ? `${item.productCode}` : '코드 없음';
  return `${item.name}(${code}, ${MISSING_REASON_LABEL[item.reason] || item.reason})`;
};

/** "수동 단가(이력 없음) — 두 시점 동일 가정: 양파, 소스(SAU)" — 빈 목록이면 빈 글자 */
export function describeManualAssumed(assumed) {
  const names = asObjectArray(assumed).map(item =>
    item.productCode ? `${item.name}(${item.productCode})` : asDisplayText(item.name)
  );
  return names.length > 0 ? `${MANUAL_SAME_LABEL}: ${names.join(', ')}` : '';
}

/**
 * "대체 전 식자재 단가 사용: 기준일 2026-11-23 구(OLD) 6,138원 → 신(NEW)" — 빈 목록이면 빈 글자
 */
export function describeReplacedPrices(replaced) {
  const names = asObjectArray(replaced).map(
    item =>
      `${MISSING_PRICE_LABEL[item.side] || item.side} ${asDisplayText(item.date)} ${asDisplayText(
        item.fromName
      )}(${asDisplayText(item.fromProductCode)}) ${Number(item.fromPrice).toLocaleString(
        'ko-KR'
      )}원 → ${asDisplayText(item.name)}(${asDisplayText(item.productCode)})`
  );
  return names.length > 0 ? `${REPLACED_PRICE_LABEL}: ${names.join(', ')}` : '';
}

/** "기준일 2026-11-20 단가 없음: 가(CODE, 사유), 나(…)" — 비교하지 못한 까닭 */
export function describeMissingPrices(missing) {
  const groups = new Map();
  for (const item of asObjectArray(missing)) {
    const head = `${MISSING_PRICE_LABEL[item.side] || item.side} ${asDisplayText(item.date)} 단가 없음`;
    if (!groups.has(head)) groups.set(head, []);
    groups.get(head).push(missingItemLabel(item));
  }
  return [...groups].map(([head, names]) => `${head}: ${names.join(', ')}`).join(' / ');
}

function cloneMap(source, override) {
  const probe = new UnitPriceMap();
  for (const [key, info] of source) probe.set(key, override(key, info));
  if (source.pastPricesOnly === true) {
    probe.pastPricesOnly = true;
    probe.unpricedComponentPrice = source.unpricedComponentPrice;
  }
  return probe;
}

function changedRows(rowsOf, reference, map) {
  const changed = new Set();
  for (const [rowKey, row] of rowsOf(map)) {
    if (row.cost !== reference.get(rowKey)?.cost) changed.add(rowKey);
  }
  return changed;
}

/*
 * 단가 없는 식자재가 하나라도 있으면 원가가 계산 불가(null)인 행도 있어, 한 식자재만 바꿔 보면
 * 다른 빈 단가 때문에 변화가 안 보일 수 있다. 그래서 빈 단가를 모두 PROBE_FILL로 채운 맵을 기준으로
 * 삼고, 살펴볼 묶음만 PROBE_MARK로 바꿔 달라지는 행을 찾는다.
 */
const PROBE_FILL = PROBE_UNIT_PRICE;
const PROBE_MARK = PROBE_UNIT_PRICE * 2;

function attacher(byRow, used) {
  return (rowKeys, item) => {
    if (rowKeys.size === 0) return;
    used.push(item);
    for (const rowKey of rowKeys) {
      if (!byRow.has(rowKey)) byRow.set(rowKey, []);
      byRow.get(rowKey).push(item);
    }
  };
}

/** items(식자재) 각각이 원가에 들어가는 행을 찾아 attach한다. 빈 단가(fillKeys)는 PROBE_FILL로 채운다. */
function searchUsedRows({ map, fillKeys, items, rowsOf, attach }) {
  const probeOf = (markKeys, unpricedPrice) => {
    const probe = cloneMap(map, (key, info) => {
      if (markKeys.has(key)) return { ...info, unitPrice: PROBE_MARK };
      return fillKeys.has(key) ? { ...info, unitPrice: PROBE_FILL } : info;
    });
    if (probe.pastPricesOnly === true) probe.unpricedComponentPrice = unpricedPrice;
    return probe;
  };
  const reference = rowsOf(probeOf(new Set(), PROBE_FILL));
  const search = group => {
    if (group.length === 0) return;
    const keys = new Set(group.map(item => item.key));
    const rowKeys = changedRows(rowsOf, reference, probeOf(keys, PROBE_FILL));
    if (rowKeys.size === 0) return;
    if (group.length === 1) {
      attach(rowKeys, group[0]);
      return;
    }
    const half = Math.ceil(group.length / 2);
    search(group.slice(0, half));
    search(group.slice(half));
  };
  search(items);
  return { reference, probeOf };
}

function attachMissingRows({ map, items, side, date, rowsOf, missingByRow, used }) {
  const attach = attacher(missingByRow, used);
  const { reference, probeOf } = searchUsedRows({
    map,
    fillKeys: new Set(items.map(item => item.key)),
    items,
    rowsOf,
    attach,
  });

  // 식자재 목록에 없는 코드·이름으로 연결 못 한 구성품은 과거 맵에서 단가가 없다
  if (map.pastPricesOnly !== true) return;
  attach(changedRows(rowsOf, reference, probeOf(new Set(), PROBE_MARK)), {
    key: '',
    productCode: '',
    name: '연결 안 된 구성품',
    side,
    date,
    reason: 'unlinked',
  });
}

/** 수동 단가를 두 시점에 같게 넣은 식자재(prices.assumed)가 원가에 들어가는 행 — 기준일 맵으로 찾는다 */
function findAssumedRows(prices, rowsOf) {
  const assumedByRow = new Map();
  const assumed = [];
  if (prices.assumed.length > 0) {
    searchUsedRows({
      map: prices.before,
      fillKeys: new Set(prices.missing.filter(m => m.side === 'base').map(m => m.key)),
      items: prices.assumed,
      rowsOf,
      attach: attacher(assumedByRow, assumed),
    });
  }
  return { assumedByRow, assumed };
}

/** 대체 전 식자재 단가를 넣은 식자재(prices.replaced)가 원가에 들어가는 행 — 그 시점 맵으로 찾는다 */
function findReplacedRows(prices, rowsOf, sides) {
  const replacedByRow = new Map();
  const replaced = [];
  const attach = attacher(replacedByRow, replaced);
  for (const [side, map] of sides) {
    const items = prices.replaced.filter(item => item.side === side);
    if (items.length === 0) continue;
    searchUsedRows({
      map,
      fillKeys: new Set(prices.missing.filter(m => m.side === side).map(m => m.key)),
      items,
      rowsOf,
      attach,
    });
  }
  return { replacedByRow, replaced };
}

/**
 * 두 시점 단가로 같은 행을 계산하고, 어느 시점에든 단가가 없는 식자재가 원가에 들어가는 행을 찾는다.
 * 식자재를 반씩 묶어 단가를 크게 바꿔 보며 실제로 쓰이는 것만 좁혀 간다(안 쓰는 묶음은 한 번에 건너뜀).
 * @param {ReturnType<typeof buildCostComparisonPrices>} prices
 * @param {(unitPriceMap: Map) => Map<string, { cost: any }>} rowsOf 같은 입력이면 같은 키를 내야 한다
 * @returns {{ beforeRows: Map, afterRows: Map, missingByRow: Map<string, object[]>, missing: object[],
 *   assumedByRow: Map<string, object[]>, assumed: object[], replacedByRow: Map<string, object[]>,
 *   replaced: object[] }}
 *   missing은 실제로 어느 행의 원가에 들어가는 단가 없는 식자재만. assumed·assumedByRow는 수동 단가
 *   두 시점 동일 가정 식자재와 그 식자재가 들어가는 행. replaced·replacedByRow는 대체 전 식자재 단가를
 *   넣은 식자재와 그 식자재가 들어가는 행
 */
export function compareCostRows(prices, rowsOf) {
  const beforeRows = rowsOf(prices.before);
  const afterRows = rowsOf(prices.after);
  const missingByRow = new Map();
  const used = [];
  for (const [side, map] of [
    ['base', prices.before],
    ['latest', prices.after],
  ]) {
    attachMissingRows({
      map,
      items: prices.missing.filter(item => item.side === side),
      side,
      date: asDisplayText(prices.dates[side]),
      rowsOf,
      missingByRow,
      used,
    });
  }
  return {
    beforeRows,
    afterRows,
    missingByRow,
    missing: used,
    ...findAssumedRows(prices, rowsOf),
    ...findReplacedRows(prices, rowsOf, [
      ['base', prices.before],
      ['latest', prices.after],
    ]),
  };
}

/**
 * 한 과거 시점(기준일) 단가만으로 행을 계산하고, 그날 단가가 없는 식자재가 들어가는 행을 찾는다
 * (원가마진표 과거 단가 보기). 규칙은 buildCostComparisonPrices의 기준일 쪽과 같다.
 * latestRowMap(지금 단가 행)은 "수동 단가만 있는(단가 파일 기록이 없는)" 식자재를 가리는 데만 쓴다.
 * @returns {{ unitPriceMap: Map, rows: Map, missingByRow: Map<string, object[]>, missing: object[],
 *   assumedByRow: Map<string, object[]>, assumed: object[], replacedByRow: Map<string, object[]>,
 *   replaced: object[] }}
 */
export function buildPastCostRows({ ingredients, rowMap, latestRowMap, date, rowsOf }) {
  if (!(latestRowMap instanceof Map)) {
    throw new Error(
      '과거 원가: 수동 단가만 있는 식자재를 가리려면 지금 단가 행(latestRowMap)이 필요합니다.'
    );
  }
  const prices = buildCostComparisonPrices({
    ingredients,
    baseRowMap: rowMap,
    latestRowMap,
    latestIsCurrent: false,
    dates: { base: date, latest: date },
  });
  const rows = rowsOf(prices.before);
  const missingByRow = new Map();
  const used = [];
  attachMissingRows({
    map: prices.before,
    items: prices.missing.filter(item => item.side === 'base'),
    side: 'base',
    date: asDisplayText(date),
    rowsOf,
    missingByRow,
    used,
  });
  return {
    unitPriceMap: prices.before,
    rows,
    missingByRow,
    missing: used,
    ...findAssumedRows(prices, rowsOf),
    ...findReplacedRows(prices, rowsOf, [['base', prices.before]]),
  };
}
