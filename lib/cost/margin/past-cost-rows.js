/**
 * lib/cost/margin/past-cost-rows.js — 원가마진표 과거 단가 보기 행 (순수)
 *
 * 그날 제때 단가만 쓰고(고정·저장 단가 제외, 수동 단가만 있는 식자재는 지금 수동 단가를 두 시점 같게
 * 가정), 그날 단가가 없는 식자재가 든 사이즈는 행을 빼지 않고 계산 불가로 남겨 사유를 붙인다
 * (lib/report/cost-comparison.js 규칙).
 */
import {
  buildPastCostRows,
  MISSING_PRICE_LABEL,
  MISSING_REASON_LABEL,
} from '@/lib/report/cost-comparison';

/** 행의 사이즈 라벨 — 판매가 사이즈·원가·계산 불가 사유에 나온 라벨을 모두 */
function sizeLabelsOf(row) {
  return [
    ...new Set([
      ...(Array.isArray(row.sizes) ? row.sizes.map(size => size?.label) : []),
      ...Object.keys(row.costMap || {}),
      ...Object.keys(row.costIssues || {}),
    ]),
  ];
}

/** 과거 단가 보기 행 — 사이즈마다 따로 비교해, 그날 단가가 없는 식자재가 든 사이즈만 계산 불가로 만든다 */
function pastCostEntries(rows) {
  const entries = new Map();
  rows.forEach((row, index) => {
    const labels = sizeLabelsOf(row);
    if (labels.length === 0) entries.set(`${index}|`, { row, index, label: null, cost: null });
    for (const label of labels) {
      entries.set(`${index}|${label}`, { row, index, label, cost: row.costMap?.[label] ?? null });
    }
  });
  return entries;
}

const missingAsCostIssue = item => ({
  ingredientName: item.name,
  productCode: item.productCode,
  reason: `${MISSING_PRICE_LABEL[item.side] || item.side} ${item.date} 단가 없음(${
    MISSING_REASON_LABEL[item.reason] || item.reason
  })`,
});

/**
 * @param {{ ingredients: object[], rowMap: Map, latestRowMap: Map, date: string,
 *   buildRows: (unitPriceMap: Map) => object[] }} input buildRows는 같은 입력이면 같은 순서의 행을 낸다
 * @returns {{ rows: object[], pastIncomplete: { row: object, missing: object[] }[], pastAssumed: object[],
 *   pastReplaced: object[] }}
 *   pastIncomplete는 계산 불가로 표시한 사이즈가 있는 행, pastAssumed는 수동 단가 두 시점 동일 가정 식자재,
 *   pastReplaced는 대체 전 식자재 단가를 쓴 식자재
 */
export function buildMarginPastRows({ ingredients, rowMap, latestRowMap, date, buildRows }) {
  const past = buildPastCostRows({
    ingredients,
    rowMap,
    latestRowMap,
    date,
    rowsOf: upm => pastCostEntries(buildRows(upm)),
  });
  const missingByIndex = new Map();
  for (const [key, missing] of past.missingByRow) {
    const { row, index, label } = past.rows.get(key);
    row.costMap = { ...row.costMap };
    delete row.costMap[label];
    if (row.rawCostMap) {
      row.rawCostMap = { ...row.rawCostMap };
      delete row.rawCostMap[label];
    }
    // 과거 맵의 일반 "단가 없음"은 날짜·사유를 붙인 항목으로 바꾼다(다른 사유는 그대로)
    const otherIssues = (row.costIssues?.[label] || []).filter(
      issue => issue.reason !== '단가 없음'
    );
    row.costIssues = {
      ...row.costIssues,
      [label]: [...otherIssues, ...missing.map(missingAsCostIssue)],
    };
    if (!missingByIndex.has(index)) missingByIndex.set(index, { row, missing: [] });
    missingByIndex.get(index).missing.push(...missing);
  }
  for (const [key, assumed] of past.assumedByRow) {
    const { row } = past.rows.get(key);
    const known = new Set((row.manualAssumed || []).map(item => item.key));
    row.manualAssumed = [
      ...(row.manualAssumed || []),
      ...assumed.filter(item => !known.has(item.key)),
    ];
  }
  for (const [key, replaced] of past.replacedByRow) {
    const { row } = past.rows.get(key);
    const known = new Set((row.replacedPrice || []).map(item => item.key));
    row.replacedPrice = [
      ...(row.replacedPrice || []),
      ...replaced.filter(item => !known.has(item.key)),
    ];
  }
  return {
    rows: [...new Set([...past.rows.values()].map(entry => entry.row))],
    pastIncomplete: [...missingByIndex.values()],
    pastAssumed: past.assumed,
    pastReplaced: past.replaced,
  };
}
