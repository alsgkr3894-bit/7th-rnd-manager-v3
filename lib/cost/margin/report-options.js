import { applyDiscount, calcNetRevenue, calcPlatformMargin } from '@/lib/cost/margin/platforms';

export const BASE_EDGE_KEY = 'base';
export const BASE_EDGE_LABEL = '석쇠기본';
export const SINGLE_SIZE_GROUP = '단일';

const SIZE_ORDER = ['L', 'R', SINGLE_SIZE_GROUP];

function asRows(rows) {
  return Array.isArray(rows) ? rows.filter(row => row && typeof row === 'object') : [];
}

function normalizeLabel(value, fallback = '') {
  return String(value ?? '').trim() || fallback;
}

function normalizeCategory(value) {
  return normalizeLabel(value, '기타');
}

function normalizeSizeLabel(value) {
  return normalizeLabel(value, SINGLE_SIZE_GROUP);
}

function createMetricBucket() {
  return { sum: 0, count: 0 };
}

function addMetric(bucket, value) {
  if (!bucket || !Number.isFinite(value)) return;
  bucket.sum += value;
  bucket.count += 1;
}

function toMetric(bucket) {
  return {
    avg: bucket?.count ? bucket.sum / bucket.count : 0,
    count: bucket?.count || 0,
  };
}

export function normalizeMarginSizeGroup(value) {
  const label = normalizeSizeLabel(value).toUpperCase();
  if (label === 'L') return 'L';
  if (label === 'R') return 'R';
  return SINGLE_SIZE_GROUP;
}

export function isMarginPizzaCategory(value) {
  const category = normalizeCategory(value);
  return category === '피자' || category.startsWith('피자/');
}

function sortSizeGroups(values) {
  return [...values].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a);
    const ib = SIZE_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'ko');
  });
}

function hasConfiguredSelection(selection) {
  return selection && typeof selection === 'object' && Object.keys(selection).length > 0;
}

function isSelected(selection, key) {
  if (!hasConfiguredSelection(selection)) return true;
  return selection[key] !== false;
}

/** 카테고리·엣지·사이즈·플랫폼 등 "체크 해제 시에만 제외" 방식 선택 상태를 판별한다 */
export const isMarginReportOptionSelected = isSelected;

function hasOwnCost(costMap, label) {
  return Object.prototype.hasOwnProperty.call(costMap || {}, label);
}

function getCostForLabel(costMap, label) {
  const rawLabel = normalizeSizeLabel(label);
  return hasOwnCost(costMap, rawLabel) ? costMap[rawLabel] : undefined;
}

export function getMarginReportEdgeKey(row) {
  if (row?.isDerivedEdge && row?.edgeType) return normalizeLabel(row.edgeType);
  const id = String(row?.id ?? '');
  if (id.startsWith('derived||')) return normalizeLabel(id.split('||').pop());
  return BASE_EDGE_KEY;
}

export function getMarginReportEdgeLabel(key) {
  return key === BASE_EDGE_KEY ? BASE_EDGE_LABEL : key;
}

export function collectMarginReportCategories(rows) {
  const categories = new Set(asRows(rows).map(row => normalizeCategory(row.menuCategory)));
  return [...categories].sort((a, b) => a.localeCompare(b, 'ko'));
}

export function collectMarginReportEdgeOptions(rows) {
  const keys = new Set([BASE_EDGE_KEY]);
  for (const row of asRows(rows)) {
    const key = getMarginReportEdgeKey(row);
    if (key) keys.add(key);
  }
  return [...keys]
    .sort((a, b) => {
      if (a === BASE_EDGE_KEY) return -1;
      if (b === BASE_EDGE_KEY) return 1;
      return a.localeCompare(b, 'ko');
    })
    .map(key => ({ key, label: getMarginReportEdgeLabel(key) }));
}

export function collectMarginReportSizeOptions(rows) {
  const groups = new Set();
  for (const row of asRows(rows)) {
    for (const size of Array.isArray(row.sizes) ? row.sizes : []) {
      groups.add(normalizeMarginSizeGroup(size?.label));
    }
  }
  return sortSizeGroups(groups);
}

function sizeIssueFor(map, label) {
  const rawLabel = normalizeSizeLabel(label);
  return hasOwnCost(map, rawLabel) ? map[rawLabel] : undefined;
}

function buildLrRow(row, sizes) {
  const costMap = {};
  const costIssues = {};
  const priceIssues = {};
  for (const size of sizes) {
    const label = normalizeMarginSizeGroup(size?.label);
    const cost = getCostForLabel(row.costMap, size?.label);
    if (cost !== undefined) costMap[label] = cost;
    const costIssue = sizeIssueFor(row.costIssues, size?.label);
    if (costIssue !== undefined) costIssues[label] = costIssue;
    const priceIssue = sizeIssueFor(row.priceIssues, size?.label);
    if (priceIssue !== undefined) priceIssues[label] = priceIssue;
  }
  return {
    ...row,
    sizes: sizes.map(size => ({ ...size, label: normalizeMarginSizeGroup(size?.label) })),
    costMap,
    costIssues,
    priceIssues,
  };
}

function buildSingleRows(row, sizes) {
  const multi = sizes.length > 1;
  return sizes.map((size, index) => {
    const originalLabel = normalizeSizeLabel(size?.label);
    const cost = getCostForLabel(row.costMap, originalLabel);
    const costIssue = sizeIssueFor(row.costIssues, originalLabel);
    const priceIssue = sizeIssueFor(row.priceIssues, originalLabel);
    return {
      ...row,
      id: multi ? `${row.id ?? ''}::${originalLabel || index}` : row.id,
      menuName: multi ? `${row.menuName ?? ''} (${originalLabel})` : row.menuName,
      sizes: [{ ...size, label: SINGLE_SIZE_GROUP }],
      costMap: cost !== undefined ? { [SINGLE_SIZE_GROUP]: cost } : {},
      costIssues: costIssue !== undefined ? { [SINGLE_SIZE_GROUP]: costIssue } : {},
      priceIssues: priceIssue !== undefined ? { [SINGLE_SIZE_GROUP]: priceIssue } : {},
    };
  });
}

export function filterMarginReportRows(
  rows,
  { categorySelection, edgeSelection, sizeSelection, includeHidden = false } = {}
) {
  const output = [];
  for (const row of asRows(rows)) {
    if (!includeHidden && row.hidden) continue;
    const category = normalizeCategory(row.menuCategory);
    if (!isSelected(categorySelection, category)) continue;

    // "엣지별 출력"·"사이즈별 출력"은 UI 힌트대로 피자 전용 컨트롤이다(엣지=크러스트/도우
    // 종류, 사이즈=L/R). 사이드·1인피자·세트박스 등은 전부 BASE_EDGE_KEY/단일로 묶이므로,
    // 이 필터를 전 카테고리에 적용하면 "석쇠기본"이나 "단일"을 해제했을 때 카테고리
    // 체크박스는 그대로인데도 비-피자 항목 전체가 조용히 사라진다.
    const isPizza = isMarginPizzaCategory(category);
    if (isPizza && !isSelected(edgeSelection, getMarginReportEdgeKey(row))) continue;

    const rowSizes = Array.isArray(row.sizes) ? row.sizes : [];
    const selectedSizes = isPizza
      ? rowSizes.filter(size => isSelected(sizeSelection, normalizeMarginSizeGroup(size?.label)))
      : rowSizes;
    if (!selectedSizes.length) continue;

    const lrSizes = selectedSizes.filter(size =>
      ['L', 'R'].includes(normalizeMarginSizeGroup(size?.label))
    );
    const singleSizes = selectedSizes.filter(
      size => normalizeMarginSizeGroup(size?.label) === SINGLE_SIZE_GROUP
    );

    if (lrSizes.length) output.push(buildLrRow(row, lrSizes));
    output.push(...buildSingleRows(row, singleSizes));
  }
  return output;
}

export function buildMarginReportSummary(rows, activePlatform, discount, viewMode = 'cost') {
  let metricSum = 0;
  let metricCount = 0;
  const categories = new Set();
  const edges = new Set();
  const sizes = new Set();

  for (const row of asRows(rows)) {
    categories.add(normalizeCategory(row.menuCategory));
    edges.add(getMarginReportEdgeKey(row));
    for (const size of Array.isArray(row.sizes) ? row.sizes : []) {
      const label = normalizeMarginSizeGroup(size?.label);
      sizes.add(label);
      const cost = Number(row.costMap?.[label]);
      const sellingPrice = Number(size?.sellingPrice);
      if (!Number.isFinite(cost) || !Number.isFinite(sellingPrice) || sellingPrice <= 0) continue;
      const net = calcNetRevenue(
        applyDiscount(sellingPrice, discount),
        activePlatform?.fees,
        label
      );
      const costRate = calcPlatformMargin(cost, net);
      if (costRate == null) continue;
      metricSum += viewMode === 'margin' ? 100 - costRate : costRate;
      metricCount += 1;
    }
  }

  return {
    rowCount: asRows(rows).length,
    categoryCount: categories.size,
    edgeCount: edges.size,
    sizeCount: sizes.size,
    avgMetric: metricCount ? metricSum / metricCount : 0,
    metricCount,
  };
}

export function buildMarginPizzaCostRateSummary(rows, activePlatform, discount) {
  const total = createMetricBucket();
  const sizeBuckets = {
    L: createMetricBucket(),
    R: createMetricBucket(),
  };
  const categoryBuckets = new Map();

  for (const row of asRows(rows)) {
    const category = normalizeCategory(row.menuCategory);
    if (!isMarginPizzaCategory(category)) continue;

    if (!categoryBuckets.has(category)) {
      categoryBuckets.set(category, {
        category,
        total: createMetricBucket(),
        sizes: {
          L: createMetricBucket(),
          R: createMetricBucket(),
        },
      });
    }
    const categoryBucket = categoryBuckets.get(category);

    for (const size of Array.isArray(row.sizes) ? row.sizes : []) {
      const label = normalizeMarginSizeGroup(size?.label);
      if (label !== 'L' && label !== 'R') continue;
      const cost = Number(row.costMap?.[label]);
      const sellingPrice = Number(size?.sellingPrice);
      if (!Number.isFinite(cost) || !Number.isFinite(sellingPrice) || sellingPrice <= 0) {
        continue;
      }
      const net = calcNetRevenue(
        applyDiscount(sellingPrice, discount),
        activePlatform?.fees,
        label
      );
      const costRate = calcPlatformMargin(cost, net);
      if (costRate == null) continue;

      addMetric(total, costRate);
      addMetric(sizeBuckets[label], costRate);
      addMetric(categoryBucket.total, costRate);
      addMetric(categoryBucket.sizes[label], costRate);
    }
  }

  return {
    total: toMetric(total),
    sizes: {
      L: toMetric(sizeBuckets.L),
      R: toMetric(sizeBuckets.R),
    },
    categories: [...categoryBuckets.values()]
      .map(bucket => ({
        category: bucket.category,
        total: toMetric(bucket.total),
        sizes: {
          L: toMetric(bucket.sizes.L),
          R: toMetric(bucket.sizes.R),
        },
      }))
      .filter(bucket => bucket.total.count > 0)
      .sort((a, b) => {
        if (a.category === '피자') return -1;
        if (b.category === '피자') return 1;
        return a.category.localeCompare(b.category, 'ko');
      }),
  };
}
