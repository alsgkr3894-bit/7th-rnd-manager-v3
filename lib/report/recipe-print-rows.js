/**
 * lib/report/recipe-print-rows.js — 원가계산 보고서의 "레시피 출력" 데이터 빌더
 *
 * menu_recipes 기준 canonical recipe를 출력(인쇄/엑셀)용 행·메뉴 구조로 변환한다.
 * 원가 계산(buildCostReportData)과 분리된 출력(presentation) 빌더 — build-cost-report.js가 re-export한다.
 */
import { componentCostIssue, componentEffectiveUnitPrice } from '@/lib/cost/shared/effective-cost';
import { buildAppliedRecipeGroupComponents } from '@/lib/cost/recipe-groups/effective';
import {
  buildHalfHalfCostBySize,
  isHalfHalfCandidateMenu,
  isHalfHalfCategory,
} from '@/lib/cost/half-half';
import { parseMenuCode } from '@/lib/cost/menu-price/code';
import { getMenuCodeRank } from '@/lib/menu-categories';

const stripName = s => (s || '').replace(/\s/g, '');
const text = value => (value == null ? '' : String(value).trim());
const sizeOrder = ['L', 'R', 'M', 'S', 'XL', '단일'];
const numOrNull = value => {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const DETAIL_RECIPE_KINDS = [
  { id: 'pizza', label: '피자' },
  { id: 'personal', label: '1인피자' },
  { id: 'set', label: '세트박스' },
  { id: 'side', label: '사이드' },
  { id: 'topping', label: '추가토핑' },
];

const COMPONENT_SOURCE = {
  DIRECT: 'direct',
  COMMON: 'common',
};

export const RECIPE_PRINT_KINDS = DETAIL_RECIPE_KINDS;

const CATEGORY_LABEL_TO_KIND = new Map(DETAIL_RECIPE_KINDS.map(meta => [meta.label, meta.id]));

/** categoryLabel('피자'/'1인피자'/...)로부터 kind('pizza'/'personal'/...)를 찾는다. 없으면 ''. */
export function recipeKindFromCategoryLabel(label) {
  return CATEGORY_LABEL_TO_KIND.get(text(label)) || '';
}

/** buildRecipePrintMenus가 그룹핑에 쓰는 것과 같은 id — 선택 상태를 이 id로 저장한다. */
export function recipePrintMenuId(row) {
  return recipeMenuGroupKey(row);
}

function normalizeReportComponent(
  component,
  index,
  unitPriceMap = new Map(),
  sourceType = 'direct'
) {
  const quantity = numOrNull(component?.quantity);
  const unitPrice = componentEffectiveUnitPrice(component, unitPriceMap);
  const isCommon = sourceType === COMPONENT_SOURCE.COMMON || component?.source === 'recipe-group';
  const groupName = text(component?.groupName);
  return {
    lineNo: index + 1,
    sourceType: isCommon ? COMPONENT_SOURCE.COMMON : COMPONENT_SOURCE.DIRECT,
    sourceLabel: isCommon ? groupName || '공통관리' : '직접 입력',
    groupName,
    productCode: text(component?.productCode),
    ingredientName: text(component?.ingredientName || component?.productName),
    quantity,
    unit: text(component?.unit || component?.unitType || 'g'),
    unitPrice,
    subtotal: quantity != null && unitPrice != null ? Math.round(quantity * unitPrice) : null,
    costIssue:
      componentCostIssue(component, unitPriceMap, { requirePositiveQuantity: true })?.reason || '',
    note: text(component?.note),
  };
}

/**
 * 줄 소계(표시값)의 합이 메뉴 합계와 같도록 반올림 차이를 나눠 준다(최대 잔여 방식, 표시 전용).
 * 합계는 원값을 더한 뒤 한 번만 반올림한 값 그대로다(정책 D2·D3). 줄마다 반올림하면 합이 1~2원 어긋났다.
 */
function allocateDisplaySubtotals(components, totalCost) {
  const priced = components.filter(c => c.quantity != null && c.unitPrice != null);
  if (priced.length === 0) return components;
  const raw = new Map(priced.map(c => [c, c.quantity * c.unitPrice]));
  let diff = totalCost - priced.reduce((sum, c) => sum + Math.round(raw.get(c)), 0);
  const step = Math.sign(diff);
  const order = [...priced].sort(
    (a, b) =>
      step * (raw.get(b) - Math.round(raw.get(b))) - step * (raw.get(a) - Math.round(raw.get(a)))
  );
  const adjust = new Map();
  for (let i = 0; diff !== 0 && i < order.length; i++) {
    adjust.set(order[i], step);
    diff -= step;
  }
  return components.map(c =>
    raw.has(c) ? { ...c, subtotal: Math.round(raw.get(c)) + (adjust.get(c) || 0) } : c
  );
}

function recipeMenuBaseCode(menuCode) {
  const code = text(menuCode);
  const parsed = parseMenuCode(code);
  if (!parsed) return code;
  if (!parsed.size) return code;
  return `${parsed.prefix}-${String(parsed.base).padStart(3, '0')}`;
}

function recipeMenuGroupKey(row) {
  const name = stripName(text(row?.menuName)).toLowerCase();
  if (name) return `${text(row?.categoryLabel)}|name:${name}`;
  return `${text(row?.categoryLabel)}|code:${recipeMenuBaseCode(row?.menuCode)}`;
}

function componentKey(component) {
  const sourceType = text(component?.sourceType || COMPONENT_SOURCE.DIRECT).toLowerCase();
  const sourceLabel = stripName(text(component?.sourceLabel || component?.groupName)).toLowerCase();
  const code = text(component?.productCode).toLowerCase();
  if (code) return `${sourceType}:${sourceLabel}:code:${code}`;
  return `${sourceType}:${sourceLabel}:name:${stripName(text(component?.ingredientName)).toLowerCase()}`;
}

function sortSizes(sizes) {
  return [...sizes].sort((a, b) => {
    const ia = sizeOrder.indexOf(a);
    const ib = sizeOrder.indexOf(b);
    if (ia !== -1 || ib !== -1) {
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    }
    return a.localeCompare(b, 'ko');
  });
}

function buildRecipeRow({ source, kind, categoryLabel, recipe, components, size }) {
  const inputComponents = Array.isArray(components) ? components : [];
  // 줄마다 반올림한 값을 더하면 원가 보고서·마진표(원값을 더한 뒤 한 번 반올림)와 1~2원씩 어긋나
  // 같은 메뉴의 원가가 화면마다 달라 보였다. 여기서도 원값을 더한 뒤 한 번만 반올림한다.
  // 단가·수량이 빠진 구성품이 있으면 합계는 계산 불가(null)다 — 빠진 줄을 0원으로 더하지 않는다.
  const costIssueCount = inputComponents.filter(component => component.costIssue).length;
  const totalCost =
    costIssueCount > 0
      ? null
      : Math.round(
          inputComponents.reduce((sum, component) => {
            const { quantity, unitPrice } = component;
            return quantity != null && unitPrice != null ? sum + quantity * unitPrice : sum;
          }, 0)
        );
  const safeComponents =
    totalCost == null ? inputComponents : allocateDisplaySubtotals(inputComponents, totalCost);
  return {
    id: `${source}-${kind}-${text(recipe?.menuCode) || text(recipe?.menuName)}-${size || '단일'}`,
    source,
    kind,
    categoryLabel,
    menuCode: text(recipe?.menuCode),
    menuName: text(recipe?.menuName || recipe?.setName),
    size: text(size || recipe?.size || '단일') || '단일',
    note: text(recipe?.note),
    components: safeComponents,
    componentCount: safeComponents.filter(
      component => component.ingredientName || component.productCode
    ).length,
    costIssueCount,
    totalCost,
  };
}

/**
 * 원가계산 보고서의 레시피 출력 탭/엑셀 시트용 데이터를 만듭니다.
 * menu_recipes 기준으로 분리된 canonical recipe map만 출력합니다.
 */
/**
 * @param {object} options
 * @param {Set<string>} [options.excludeMenuCodes] 출력에서 뺄 메뉴코드 — 단종 메뉴처럼 레시피는
 *   남아 있지만 더는 판매·출력하지 않는 메뉴. 판매가 테이블에서는 단종이 이미 빠지는데
 *   레시피 기준인 이 목록만 단종 메뉴가 섞여 나왔다(2026-09-29).
 * @param {Set<string>} [options.halfHalfExcludeCodes] 하프앤하프 원가 후보에서 더 뺄 메뉴코드(숨김 메뉴).
 */
export function buildRecipePrintRows({
  detailMaps = {},
  unitPriceMap = new Map(),
  recipeGroups = [],
  excludeMenuCodes = new Set(),
  halfHalfExcludeCodes = new Set(),
} = {}) {
  const rows = [];
  const excluded = excludeMenuCodes instanceof Set ? excludeMenuCodes : new Set();
  const halfHalfCandidates = [];
  const halfHalfRows = [];

  for (const meta of DETAIL_RECIPE_KINDS) {
    const map = detailMaps[meta.id];
    const recipes = map instanceof Map ? [...map.values()] : [];
    for (const recipe of recipes) {
      if (excluded.has(text(recipe?.menuCode))) continue;
      const directComponents = (Array.isArray(recipe?.components) ? recipe.components : []).map(
        (component, index) =>
          normalizeReportComponent(component, index, unitPriceMap, COMPONENT_SOURCE.DIRECT)
      );
      const commonComponents = buildAppliedRecipeGroupComponents(
        {
          menuCode: recipe?.menuCode,
          menuName: recipe?.menuName,
          category: recipe?.category,
          size: recipe?.size,
        },
        recipeGroups,
        recipe?.selectedRecipeGroupIds
      ).map((component, index) =>
        normalizeReportComponent(
          component,
          directComponents.length + index,
          unitPriceMap,
          COMPONENT_SOURCE.COMMON
        )
      );
      const components = [...directComponents, ...commonComponents];
      const row = buildRecipeRow({
        source: 'detail',
        kind: meta.id,
        categoryLabel: meta.label,
        recipe,
        components,
        size: recipe?.size,
      });
      rows.push(row);
      if (isHalfHalfCategory(recipe?.category) && components.length === 0) halfHalfRows.push(row);
      if (isHalfHalfCandidateMenu(recipe, halfHalfExcludeCodes)) {
        halfHalfCandidates.push({
          menuCode: row.menuCode,
          menuName: row.menuName,
          size: row.size,
          cost: row.totalCost,
          issues: row.costIssueCount > 0 ? [{ reason: '원가 계산 불가' }] : [],
        });
      }
    }
  }
  // 하프앤하프는 자체 레시피가 없다 — 다른 원가 화면과 같은 공용 규칙(최대·최소 평균, 서로 다른 2종)으로 채운다.
  const halfBySize = buildHalfHalfCostBySize(halfHalfCandidates);
  for (const row of halfHalfRows) {
    const half = halfBySize[row.size];
    row.totalCost = half?.cost == null ? null : Math.round(half.cost);
    row.halfHalf = half ? { max: half.max, min: half.min, count: half.count } : null;
    if (row.totalCost == null) row.costIssueCount = 1;
  }

  return rows.sort((a, b) => {
    const rank = getMenuCodeRank(a.menuCode) - getMenuCodeRank(b.menuCode);
    if (rank !== 0) return rank;
    const cat = (a.categoryLabel || '').localeCompare(b.categoryLabel || '', 'ko');
    if (cat !== 0) return cat;
    const name = (a.menuName || '').localeCompare(b.menuName || '', 'ko');
    if (name !== 0) return name;
    return (a.size || '').localeCompare(b.size || '', 'ko');
  });
}

export function buildRecipePrintMenus(recipeRows = []) {
  const menuMap = new Map();

  for (const row of Array.isArray(recipeRows) ? recipeRows : []) {
    const groupKey = recipeMenuGroupKey(row);
    const baseCode = recipeMenuBaseCode(row?.menuCode);
    const size = text(row?.size || '단일') || '단일';
    if (!menuMap.has(groupKey)) {
      menuMap.set(groupKey, {
        id: groupKey,
        kind: text(row?.kind) || recipeKindFromCategoryLabel(row?.categoryLabel),
        categoryLabel: text(row?.categoryLabel) || '기타',
        menuCode: baseCode,
        menuCodes: new Set(),
        menuName: text(row?.menuName),
        sizes: new Set(),
        rows: [],
        note: text(row?.note),
        components: new Map(),
        totalCost: 0,
        sizeTotals: {},
      });
    }

    const menu = menuMap.get(groupKey);
    if (baseCode) menu.menuCodes.add(baseCode);
    if (row?.menuCode) menu.menuCodes.add(text(row.menuCode));
    if (size) menu.sizes.add(size);
    menu.rows.push(row);
    // 계산 불가(null)인 행이 있으면 그 규격·메뉴 합계도 계산 불가다(0원으로 더하지 않는다).
    const rowCost = row?.totalCost == null ? null : Number(row.totalCost);
    menu.totalCost = menu.totalCost == null || rowCost == null ? null : menu.totalCost + rowCost;
    const prevSizeTotal = Object.prototype.hasOwnProperty.call(menu.sizeTotals, size)
      ? menu.sizeTotals[size]
      : 0;
    menu.sizeTotals[size] =
      prevSizeTotal == null || rowCost == null ? null : prevSizeTotal + rowCost;
    if (!menu.note && row?.note) menu.note = text(row.note);

    const components = Array.isArray(row?.components) ? row.components : [];
    components.forEach((component, index) => {
      const key = componentKey(component);
      if (!key || key === 'name:') return;
      if (!menu.components.has(key)) {
        menu.components.set(key, {
          key,
          lineNo: index + 1,
          sourceType: text(component?.sourceType || COMPONENT_SOURCE.DIRECT),
          sourceLabel: text(component?.sourceLabel || '직접 입력'),
          groupName: text(component?.groupName),
          productCode: text(component?.productCode),
          ingredientName: text(component?.ingredientName || component?.productName),
          unit: text(component?.unit || 'g') || 'g',
          unitPrice: numOrNull(component?.unitPrice),
          note: text(component?.note),
          sizeQuantities: {},
          sizeSubtotals: {},
          totalQuantity: 0,
          totalCost: 0,
        });
      }
      const item = menu.components.get(key);
      if (!item.productCode && component?.productCode)
        item.productCode = text(component.productCode);
      if (!item.ingredientName && component?.ingredientName) {
        item.ingredientName = text(component.ingredientName);
      }
      if (!item.note && component?.note) item.note = text(component.note);
      if (item.unitPrice == null) item.unitPrice = numOrNull(component?.unitPrice);
      const quantity = Number(component?.quantity);
      const safeQuantity = Number.isFinite(quantity) ? quantity : 0;
      // 단가·수량이 빠진 줄의 소계는 0이 아니라 계산 불가(null)로 남긴다.
      const subtotal = component?.costIssue ? null : Number(component?.subtotal);
      const safeSubtotal = subtotal == null ? null : Number.isFinite(subtotal) ? subtotal : 0;
      const unit = text(component?.unit || item.unit || 'g') || 'g';
      const prevQuantity = item.sizeQuantities[size]?.quantity || 0;
      const prevSubtotal = Object.prototype.hasOwnProperty.call(item.sizeSubtotals, size)
        ? item.sizeSubtotals[size]
        : 0;
      item.sizeQuantities[size] = {
        quantity: prevQuantity + safeQuantity,
        unit,
      };
      item.sizeSubtotals[size] =
        prevSubtotal == null || safeSubtotal == null ? null : prevSubtotal + safeSubtotal;
      item.totalQuantity += safeQuantity;
      item.totalCost =
        item.totalCost == null || safeSubtotal == null ? null : item.totalCost + safeSubtotal;
    });
  }

  return [...menuMap.values()]
    .map(menu => {
      const sizes = sortSizes(menu.sizes);
      const menuCodes = [...menu.menuCodes].filter(Boolean);
      const components = [...menu.components.values()].sort((a, b) => a.lineNo - b.lineNo);
      for (const component of components) {
        for (const size of sizes) {
          if (!component.sizeQuantities[size]) {
            component.sizeQuantities[size] = { quantity: 0, unit: component.unit || 'g' };
          }
          if (!Object.prototype.hasOwnProperty.call(component.sizeSubtotals, size)) {
            component.sizeSubtotals[size] = 0;
          }
        }
      }
      return {
        ...menu,
        menuCode: menu.menuCode || menuCodes[0] || '',
        menuCodes,
        sizes,
        componentCount: menu.components.size,
        components,
        totalCost: menu.totalCost == null ? null : Math.round(menu.totalCost),
        // 규격별 메뉴 원가(레시피 출력의 "메뉴 합계"는 규격이 여러 개면 규격별로 보여 준다)
        sizeTotals: Object.fromEntries(
          Object.entries(menu.sizeTotals).map(([size, value]) => [
            size,
            value == null ? null : Math.round(value),
          ])
        ),
      };
    })
    .sort((a, b) => {
      const rank = getMenuCodeRank(a.menuCode) - getMenuCodeRank(b.menuCode);
      if (rank !== 0) return rank;
      const cat = (a.categoryLabel || '').localeCompare(b.categoryLabel || '', 'ko');
      if (cat !== 0) return cat;
      return (a.menuName || '').localeCompare(b.menuName || '', 'ko');
    });
}

/** 메뉴마스터에서 숨김(hidden)인 메뉴코드 집합 — 원가마진표처럼 원가 보고서·전체 요약에서도 뺀다(정책 D4). */
export function buildHiddenMenuCodeSet(menuMasters = []) {
  const codes = new Set();
  for (const menu of Array.isArray(menuMasters) ? menuMasters : []) {
    if (menu?.hidden === true && text(menu?.menuCode)) codes.add(text(menu.menuCode));
  }
  return codes;
}

/** 메뉴마스터에서 단종(status: discontinued)인 메뉴코드 집합 — L/R은 행마다 따로 판정한다. */
export function buildDiscontinuedMenuCodeSet(menuMasters = []) {
  const codes = new Set();
  for (const menu of Array.isArray(menuMasters) ? menuMasters : []) {
    if (text(menu?.status) === 'discontinued' && text(menu?.menuCode))
      codes.add(text(menu.menuCode));
  }
  return codes;
}
