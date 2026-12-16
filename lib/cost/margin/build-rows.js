/**
 * lib/cost/margin/build-rows.js — 원가마진표 행 빌더 순수 함수
 *
 * IO 없음, 사이드 이펙트 없음 → 단위 테스트 가능.
 * app/cost/margin/page.jsx load() 내 recipeRows·detailRows·derivedRows 생성 로직을 분리.
 */

import { hasDetailRecipeComponents } from '@/lib/cost/recipe-source-precedence';
import { componentsCostResult } from '@/lib/cost/shared/effective-cost';
import {
  edgeCostResult,
  defaultExpandInMargin,
  defaultMarginSuffix,
  normalizeMarginSuffix,
} from '@/lib/cost/edge-dough';
import { buildEffectiveRecipeComponents } from '@/lib/cost/recipe-groups/effective';
import { getMenuSubCategoryFromCode, parseCategoryFromCode } from '@/lib/cost/menu-price';
import { getMenuCodeBase } from '@/lib/menu-master/code-policy';
import { resolveMenuEdgeFamily } from '@/lib/menu-master/edge-family';
import { findEdgeForMenu } from '@/lib/cost/edge-dough/lookup';
import {
  buildHalfHalfCostBySize,
  isHalfHalfBaseCategory,
  isHalfHalfCategory,
} from '@/lib/cost/half-half';

/** 판매가 정규화: 문자열 → 숫자/null */
export const toNum = v => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

const GROUPABLE_SIZE_LABELS = new Set(['L', 'R']);

function normalizeSizeLabel(value) {
  const label = String(value ?? '').trim();
  return label || '단일';
}

function isGroupableSize(size) {
  return GROUPABLE_SIZE_LABELS.has(normalizeSizeLabel(size).toUpperCase());
}

function stripMenuNameSizeSuffix(menuName, size) {
  const name = String(menuName ?? '').trim();
  if (!name || !isGroupableSize(size)) return name;
  const label = normalizeSizeLabel(size);
  const upperName = name.toUpperCase();
  const upperLabel = label.toUpperCase();
  const suffixes = [
    ` (${upperLabel})`,
    `[${upperLabel}]`,
    ` [${upperLabel}]`,
    `（${upperLabel}）`,
    ` （${upperLabel}）`,
    `-${upperLabel}`,
    `_${upperLabel}`,
    `/${upperLabel}`,
    ` ${upperLabel}`,
  ];
  for (const suffix of suffixes) {
    if (!upperName.endsWith(suffix)) continue;
    const next = name.slice(0, name.length - suffix.length).trim();
    if (next) return next;
  }
  return name;
}

function getMarginMenuGroupInfo(menuPriceRow) {
  const size = normalizeSizeLabel(menuPriceRow?.size);
  const menuCode = String(menuPriceRow?.menuCode ?? '').trim();
  const menuName = String(menuPriceRow?.menuName ?? '').trim();
  const category = String(menuPriceRow?.category ?? '').trim();
  const displayName = stripMenuNameSizeSuffix(menuName, size) || menuName;
  const baseCode = isGroupableSize(size) ? getMenuCodeBase({ menuCode, size }) : menuCode;
  const hasSizeCode = !!menuCode && !!baseCode && baseCode !== menuCode;

  // 비-L/R(코드 그룹화 불가) 항목은 menuCode까지 키에 포함해, 동명·동카테고리의
  // 서로 다른 메뉴가 한 행으로 병합되어 원가/가격이 덮어써지는 것을 방지한다.
  // menuCode가 없는 경우에만 name||category로 폴백한다.
  const fallbackKeyBody = menuCode
    ? `${displayName}||${category}||${menuCode}`
    : `${displayName}||${category}`;

  return {
    key: hasSizeCode ? `code:${baseCode}` : `name:${fallbackKeyBody}`,
    idKey: hasSizeCode ? `code||${baseCode}` : `name||${fallbackKeyBody}`,
    baseCode: hasSizeCode ? baseCode : '',
    displayName,
    size,
  };
}

function getMenuPriceCodeMeta(menuPriceRow) {
  const parsed = parseCategoryFromCode(menuPriceRow?.menuCode);
  const subMeta = getMenuSubCategoryFromCode(menuPriceRow?.menuCode);
  return {
    category: String(parsed.category || menuPriceRow?.category || '').trim(),
    subCategory: String(parsed.subCategory || menuPriceRow?.subCategory || '').trim(),
    subCategoryCode: subMeta?.code || '',
  };
}

/**
 * 메뉴 판매가 목록에서 디테일 스토어 기반 행을 생성.
 *
 * @param {object[]} allMenuPrices - getAllMenuPrices() 결과
 * @param {{ pizzaMap: Map, personalMap: Map, sideMap: Map, setMap: Map, toppingMap: Map }} detailMaps
 * @param {Map} unitPriceMap - 최신 유효 단가 맵
 * @returns {object[]}
 */
export function buildDetailRows(
  allMenuPrices,
  { pizzaMap, personalMap, sideMap, setMap, toppingMap },
  unitPriceMap = new Map(),
  recipeGroups = []
) {
  const DETAIL_STORE_MAP = {
    피자: pizzaMap,
    '피자/프리미엄 스페셜': pizzaMap,
    '피자/프리미엄': pizzaMap,
    '피자/오리지널': pizzaMap,
    '피자/하프앤하프': pizzaMap,
    '피자/프로모션': pizzaMap,
    '1인피자': personalMap,
    세트박스: setMap,
    사이드: sideMap,
    소스: sideMap,
    음료: sideMap,
    엣지: sideMap,
    추가토핑: toppingMap,
  };

  const menuGroups = new Map();
  for (const m of allMenuPrices) {
    const meta = getMenuPriceCodeMeta(m);
    if (!DETAIL_STORE_MAP[meta.category]) continue;
    const group = getMarginMenuGroupInfo({ ...m, category: meta.category });
    if (!menuGroups.has(group.key)) {
      menuGroups.set(group.key, {
        idKey: group.idKey,
        menuCodeBase: group.baseCode,
        menuName: group.displayName || m.menuName,
        category: meta.category,
        subCategory: meta.subCategory,
        subCategoryCode: meta.subCategoryCode,
        edgeKey: '',
        entries: [],
      });
    }
    const current = menuGroups.get(group.key);
    if (!current.edgeKey && m.edgeKey) current.edgeKey = m.edgeKey;
    if (
      !current.menuName ||
      (group.displayName && group.displayName.length < current.menuName.length)
    ) {
      current.menuName = group.displayName;
    }
    if (!current.category && meta.category) current.category = meta.category;
    if (!current.subCategory && meta.subCategory) current.subCategory = meta.subCategory;
    if (!current.subCategoryCode && meta.subCategoryCode) {
      current.subCategoryCode = meta.subCategoryCode;
    }
    current.entries.push({
      menuCode: m.menuCode,
      size: group.size,
      price: m.price,
    });
  }

  const detailRows = [];
  for (const {
    idKey,
    menuCodeBase,
    menuName,
    category,
    subCategory,
    subCategoryCode,
    edgeKey,
    entries,
  } of menuGroups.values()) {
    const recMap = DETAIL_STORE_MAP[category];
    const costMap = {};
    // costMap에 키가 없는 사이즈 중 원가를 계산할 수 없는(단가·수량 누락 등) 사이즈의 사유
    const costIssues = {};
    const rawCostMap = {};
    const detailComponentSizes = new Set();
    const sizes = [];
    const sizeMenuCodes = {};
    for (const { menuCode, size, price } of entries) {
      sizes.push({ label: size, sellingPrice: price });
      if (menuCode) sizeMenuCodes[size] = menuCode;
      const recipe = recMap?.get(menuCode);
      if (recipe) {
        const effectiveComponents = buildEffectiveRecipeComponents(
          { menuCode, menuName, category, size },
          recipe,
          recipeGroups
        );
        if (hasDetailRecipeComponents(recipe) || effectiveComponents.length > 0) {
          detailComponentSizes.add(size);
        }
        if (hasDetailRecipeComponents(recipe) || effectiveComponents.length > 0) {
          const result = componentsCostResult(effectiveComponents, unitPriceMap, {
            requirePositiveQuantity: true,
          });
          if (result.cost == null) costIssues[size] = result.issues;
          else {
            costMap[size] = result.cost;
            rawCostMap[size] = result.rawCost;
          }
        }
      }
    }
    const repCode = entries.find(e => e.menuCode)?.menuCode || '';
    const menuCodes = [...new Set(entries.map(e => e.menuCode).filter(Boolean))];
    detailRows.push({
      id: `detail||${idKey}`,
      menuCode: repCode,
      menuCodeBase,
      menuCodes,
      menuName,
      menuCategory: category,
      menuSubCategory: subCategory,
      menuSubCategoryCode: subCategoryCode,
      sizes,
      sizeMenuCodes,
      edgeKey,
      costMap,
      costIssues,
      rawCostMap,
      detailComponentSizes,
      isDetailStore: true,
    });
  }
  return detailRows;
}

const EDGE_CATEGORIES = new Set(['엣지', '엣지&도우', '엣지 & 도우']);

/**
 * 엣지 카테고리 행(치즈크러스트 L/R, 골드스윗, 씬바사삭 …)의 원가를 cost_edge_dough에서 채운다.
 * 엣지는 menu_recipes에 레시피가 없어 마진표에서만 '미입력'으로 나오고 원가 보고서·메뉴마스터는
 * 원가를 보여주던 불일치를 없앤다. 원가 보고서와 같은 findEdgeForMenu 규칙을 쓴다.
 *
 * @param {object[]} detailRows - buildDetailRows 결과 (그 자리에서 고친다)
 * @param {object[]} edges - getAllEdges() 결과
 * @param {Map} unitPriceMap
 */
export function applyEdgeMenuCosts(detailRows, edges, unitPriceMap = new Map()) {
  const rows = Array.isArray(detailRows) ? detailRows : [];
  const edgeList = Array.isArray(edges) ? edges : [];
  for (const row of rows) {
    if (!EDGE_CATEGORIES.has(String(row?.menuCategory || '').trim())) continue;
    for (const { label } of row.sizes || []) {
      if (Object.prototype.hasOwnProperty.call(row.costMap || {}, label)) continue;
      if (Object.prototype.hasOwnProperty.call(row.costIssues || {}, label)) continue;
      const menu = { menuName: row.menuName, category: '엣지', edgeKey: row.edgeKey, size: label };
      // 석쇠처럼 엣지 패밀리가 추가 원가 없음(costEdgeType null)으로 정해진 기본 도우만 원가 없이 둔다.
      if (resolveMenuEdgeFamily(menu)?.costEdgeType === null) continue;
      const result = edgeCostResult(findEdgeForMenu(menu, edgeList), unitPriceMap);
      if (result.cost == null)
        row.costIssues = { ...(row.costIssues || {}), [label]: result.issues };
      else row.costMap = { ...(row.costMap || {}), [label]: result.cost };
    }
  }
  return rows;
}

/**
 * 하프앤하프 행의 원가를 오리지널 피자 (최대 원가 + 최소 원가) ÷ 2로 채운다(lib/cost/half-half.js).
 * 하프앤하프에 자체 레시피 원가가 있는 사이즈는 그대로 둔다. detailRows를 그 자리에서 고친다.
 *
 * @param {object[]} detailRows - buildDetailRows 결과
 * @param {{ discontinuedCodes?: Set<string> }} [options] - 후보에서 뺄 단종 메뉴코드
 * @returns {object[]} 같은 detailRows
 */
export function applyHalfHalfCosts(detailRows, { discontinuedCodes = new Set() } = {}) {
  const rows = Array.isArray(detailRows) ? detailRows : [];
  const candidates = [];
  for (const row of rows) {
    if (!isHalfHalfBaseCategory(row?.menuCategory)) continue;
    for (const [size, cost] of Object.entries(row.costMap || {})) {
      const menuCode = row.sizeMenuCodes?.[size] || '';
      if (menuCode && discontinuedCodes.has(menuCode)) continue;
      candidates.push({ menuCode, menuName: row.menuName, size, cost });
    }
    for (const [size, issues] of Object.entries(row.costIssues || {})) {
      const menuCode = row.sizeMenuCodes?.[size] || '';
      if (menuCode && discontinuedCodes.has(menuCode)) continue;
      candidates.push({ menuCode, menuName: row.menuName, size, cost: null, issues });
    }
  }
  const halfBySize = buildHalfHalfCostBySize(candidates);
  for (const row of rows) {
    if (!isHalfHalfCategory(row?.menuCategory)) continue;
    const halfHalf = {};
    for (const { label } of row.sizes || []) {
      const half = halfBySize[label];
      if (!half || Object.prototype.hasOwnProperty.call(row.costMap || {}, label)) continue;
      if (Object.prototype.hasOwnProperty.call(row.costIssues || {}, label)) continue;
      if (half.cost == null) {
        row.costIssues = { ...(row.costIssues || {}), [label]: half.issues };
        continue;
      }
      // 원가 보고서와 같이 마지막에 한 번만 반올림한다(정책 D3)
      row.costMap = { ...(row.costMap || {}), [label]: Math.round(half.cost) };
      halfHalf[label] = { max: half.max, min: half.min, count: half.count };
    }
    if (Object.keys(halfHalf).length) row.halfHalf = halfHalf;
  }
  return rows;
}

/**
 * 엣지 유형별 메타데이터 계산.
 *
 * @param {object[]} edges         - getAllEdges() 결과
 * @param {object[]} allMenuPrices - getAllMenuPrices() 결과
 * @param {Map} [unitPriceMap]     - 있으면 엣지 원가를 최신 제때 단가로 다시 계산
 * @returns {{ EXPAND_EDGES: string[], edgeSuffixByType: object, edgeCostByType: object, edgePriceByType: object }}
 */
export function buildEdgeMetadata(edges, allMenuPrices, unitPriceMap) {
  const isExpandEdge = e => {
    const edgeType = String(e?.edgeType || '').trim();
    if (edgeType === '씬도우') return true;
    return e.expandInMargin != null ? !!e.expandInMargin : defaultExpandInMargin(edgeType);
  };

  const EXPAND_EDGES = [...new Set(edges.filter(isExpandEdge).map(e => e.edgeType))];

  const edgeSuffixByType = {};
  for (const e of edges) {
    if (!isExpandEdge(e)) continue;
    if (!edgeSuffixByType[e.edgeType]) {
      edgeSuffixByType[e.edgeType] = normalizeMarginSuffix(
        e.edgeType,
        e.marginSuffix || defaultMarginSuffix(e.edgeType)
      );
    }
  }

  const edgeCostByType = {};
  const edgeRawCostByType = {};
  const edgeIssuesByType = {};
  for (const e of edges) {
    if (!isExpandEdge(e)) continue;
    if (!edgeCostByType[e.edgeType]) edgeCostByType[e.edgeType] = {};
    if (!edgeIssuesByType[e.edgeType]) edgeIssuesByType[e.edgeType] = {};
    if (!edgeRawCostByType[e.edgeType]) edgeRawCostByType[e.edgeType] = {};
    if (Object.prototype.hasOwnProperty.call(edgeCostByType[e.edgeType], e.size)) continue;
    if (Object.prototype.hasOwnProperty.call(edgeIssuesByType[e.edgeType], e.size)) continue;
    const result = edgeCostResult(e, unitPriceMap ?? new Map());
    if (result.cost == null) edgeIssuesByType[e.edgeType][e.size] = result.issues;
    else {
      edgeCostByType[e.edgeType][e.size] = result.cost;
      edgeRawCostByType[e.edgeType][e.size] = result.rawCost;
    }
  }

  // 엣지 판매가(cost_selling_prices)의 menuName과 cost_edge_dough의 edgeType은 서로 다른
  // 화면에서 각자 입력돼('골드스윗' vs '골드스윗크러스트' 등) 정확 일치만으로는 놓친다.
  // resolveMenuEdgeFamily로 먼저 시도하고, 그래도 못 찾으면 기존 정확 일치를 폴백으로 둔다.
  // edgeType → { L, R, single } — 치즈크러스트·골드스윗은 L/R 판매가 행이 따로 있고(edge-size-
  // split.js), 사이즈 없는 옛 행은 single로 둬 모든 사이즈의 폴백으로 쓴다.
  const edgePriceByType = {};
  const setEdgePrice = (edgeType, p) => {
    if (!edgePriceByType[edgeType]) edgePriceByType[edgeType] = {};
    const sizeKey = p.size === 'L' || p.size === 'R' ? p.size : 'single';
    edgePriceByType[edgeType][sizeKey] = p.price;
  };
  for (const p of allMenuPrices) {
    // 0원(씬바사삭처럼 추가 요금 없음)도 등록된 판매가다. 비어 있거나 숫자가 아닌 값만 뺀다.
    if (
      !EDGE_CATEGORIES.has(p.category) ||
      !(Number(p.price) >= 0) ||
      p.price === '' ||
      p.price == null
    )
      continue;
    const family = resolveMenuEdgeFamily(p);
    if (family?.costEdgeType && EXPAND_EDGES.includes(family.costEdgeType)) {
      setEdgePrice(family.costEdgeType, p);
      continue;
    }
    const name = (p.menuName || '').replace(/\s+[LR]$/i, '').replace(/\s/g, '');
    for (const edgeType of EXPAND_EDGES) {
      if (name === edgeType.replace(/\s/g, '')) {
        setEdgePrice(edgeType, p);
        break;
      }
    }
  }

  return {
    EXPAND_EDGES,
    edgeSuffixByType,
    edgeCostByType,
    edgeRawCostByType,
    edgeIssuesByType,
    edgePriceByType,
  };
}

/**
 * 피자 베이스 행에 엣지를 합성해 파생 행을 생성.
 *
 * @param {object[]} pizzaSources - enrichedDetailRows + filteredRecipeRows 중 피자 카테고리
 * @param {{ EXPAND_EDGES: string[], edgeSuffixByType: object, edgeCostByType: object, edgePriceByType: object }} edgeMeta
 * @param {Set<string>} detailKeySet - `menuName||menuCategory` 키 세트 (중복 방지)
 * @returns {object[]}
 */
export function buildDerivedRows(pizzaSources, edgeMeta, detailKeySet) {
  const { EXPAND_EDGES, edgeSuffixByType, edgeCostByType, edgeRawCostByType, edgePriceByType } =
    edgeMeta;
  const edgeIssuesByType = edgeMeta.edgeIssuesByType || {};
  const derivedRows = [];
  for (const r of pizzaSources) {
    // 하프앤하프는 엣지 파생 행을 만들지 않는다(2026-09-30 주임님 결정 — 기본 행만).
    if (isHalfHalfCategory(r?.menuCategory)) continue;
    const sourceMenuCodes =
      Array.isArray(r.menuCodes) && r.menuCodes.length
        ? r.menuCodes.filter(Boolean)
        : r.menuCode
          ? [r.menuCode]
          : [];
    for (const edgeType of EXPAND_EDGES) {
      const edgeCosts = edgeCostByType[edgeType];
      if (!edgeCosts) continue;
      // costMap은 "키가 있으면 원가 있음"이다. 베이스 피자에 그 사이즈 원가가 없거나 엣지에
      // 그 사이즈 원가가 없으면(씬도우는 L만) 키를 만들지 않는다 — 전엔 엣지 원가만, 또는
      // 피자 원가만 든 반쪽 원가가 진짜 원가율처럼 통계·엑셀에 들어갔다.
      // 베이스나 엣지 원가를 계산할 수 없으면 그 사유를 costIssues로 넘긴다(반쪽 원가를 내지 않는다).
      const edgeIssues = edgeIssuesByType[edgeType] || {};
      const newCostMap = {};
      const newCostIssues = {};
      for (const s of r.sizes || []) {
        if (!s.label) continue;
        const hasBase = Object.prototype.hasOwnProperty.call(r.costMap || {}, s.label);
        const edgeCost = edgeCosts[s.label];
        const issues = [...(r.costIssues?.[s.label] || []), ...(edgeIssues[s.label] || [])];
        if (issues.length > 0 && (hasBase || r.costIssues?.[s.label])) {
          newCostIssues[s.label] = issues;
          continue;
        }
        if (!hasBase || edgeCost == null) continue;
        // 피자·엣지 원값을 더해 한 번만 반올림한다(각각 반올림한 값을 더하면 ±1원 어긋난다).
        // 원값이 없는 행(손으로 만든 행 등)은 저장된 원가가 곧 원값이다.
        const baseRaw = r.rawCostMap?.[s.label] ?? r.costMap[s.label];
        const edgeRaw = edgeRawCostByType?.[edgeType]?.[s.label] ?? edgeCost;
        newCostMap[s.label] = Math.round(Number(baseRaw) + Number(edgeRaw));
      }
      const derivedName = `${r.menuName} ${edgeType}`;
      if (detailKeySet.has(`${derivedName}||${r.menuCategory}`)) continue;
      const edgePrices = edgePriceByType[edgeType] || {};
      const edgePriceFor = sizeLabel => edgePrices[sizeLabel] ?? edgePrices.single ?? null;
      // 엣지 판매가가 없으면 피자 판매가만으로 원가율을 내지 않는다 — 판매가 미설정으로 둔다.
      const edgeOffered = label =>
        Object.prototype.hasOwnProperty.call(edgeCosts, label) ||
        Object.prototype.hasOwnProperty.call(edgeIssues, label);
      const priceIssues = {};
      for (const s of r.sizes || []) {
        if (
          s.label &&
          s.sellingPrice != null &&
          edgeOffered(s.label) &&
          edgePriceFor(s.label) == null
        )
          priceIssues[s.label] = `${edgeType} 판매가 미설정`;
      }
      const sfx = edgeSuffixByType[edgeType];
      derivedRows.push({
        id: `derived||${r.id}||${edgeType}`,
        menuCode: r.menuCode && sfx ? `${r.menuCode}-${sfx}` : '',
        menuCodes: [...sourceMenuCodes],
        sourceRowId: r.id,
        sourceMenuCode: r.menuCode || '',
        isDerivedEdge: true,
        edgeType,
        menuName: derivedName,
        menuCategory: r.menuCategory,
        menuSubCategory: r.menuSubCategory,
        menuSubCategoryCode: r.menuSubCategoryCode,
        sizes: (r.sizes || []).map(s => ({
          ...s,
          sellingPrice:
            s.sellingPrice != null && !priceIssues[s.label]
              ? s.sellingPrice + (edgePriceFor(s.label) ?? 0)
              : null,
        })),
        costMap: newCostMap,
        costIssues: newCostIssues,
        priceIssues,
      });
    }
  }
  return derivedRows;
}
