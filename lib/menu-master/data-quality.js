import { MENU_RECIPE_SUMMARY_STATUS } from './recipe-summary.js';
import { resolveMenuEdgeFamily } from './edge-family.js';
import { asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { describeCostIssues } from '@/lib/cost/shared/effective-cost';

export const QUALITY_KINDS = {
  DUPLICATE_CODE: 'duplicate-code',
  DISCONTINUED_INGREDIENT: 'discontinued-ingredient',
  MISSING_SELLING_PRICE: 'missing-selling-price',
  MISSING_UNIT_PRICE: 'missing-unit-price',
  MISSING_EDGE_COST: 'missing-edge-cost',
  MISSING_RECIPE: 'missing-recipe',
  MISSING_NUTRITION: 'missing-nutrition',
  MISSING_ORIGIN: 'missing-origin',
  MISSING_ALLERGEN: 'missing-allergen',
};

export const QUALITY_KIND_ORDER = [
  QUALITY_KINDS.DUPLICATE_CODE,
  QUALITY_KINDS.DISCONTINUED_INGREDIENT,
  QUALITY_KINDS.MISSING_SELLING_PRICE,
  QUALITY_KINDS.MISSING_UNIT_PRICE,
  QUALITY_KINDS.MISSING_EDGE_COST,
  QUALITY_KINDS.MISSING_RECIPE,
  QUALITY_KINDS.MISSING_NUTRITION,
  QUALITY_KINDS.MISSING_ORIGIN,
  QUALITY_KINDS.MISSING_ALLERGEN,
];

export const QUALITY_LABELS = {
  [QUALITY_KINDS.DUPLICATE_CODE]: '중복 코드',
  [QUALITY_KINDS.DISCONTINUED_INGREDIENT]: '단종 식자재',
  [QUALITY_KINDS.MISSING_SELLING_PRICE]: '판매가 없음',
  [QUALITY_KINDS.MISSING_UNIT_PRICE]: '단가 없음',
  [QUALITY_KINDS.MISSING_EDGE_COST]: '엣지 원가 누락',
  [QUALITY_KINDS.MISSING_RECIPE]: '레시피 없음',
  [QUALITY_KINDS.MISSING_NUTRITION]: '영양 누락',
  [QUALITY_KINDS.MISSING_ORIGIN]: '원산지 누락',
  [QUALITY_KINDS.MISSING_ALLERGEN]: '알레르기 누락',
};

export const QUALITY_TONE = {
  [QUALITY_KINDS.DUPLICATE_CODE]: { background: 'var(--negative-soft)', color: 'var(--negative)' },
  [QUALITY_KINDS.DISCONTINUED_INGREDIENT]: {
    background: 'var(--negative-soft)',
    color: 'var(--negative)',
  },
  [QUALITY_KINDS.MISSING_SELLING_PRICE]: {
    background: 'var(--negative-soft)',
    color: 'var(--negative)',
  },
  [QUALITY_KINDS.MISSING_UNIT_PRICE]: { background: 'var(--warn-soft)', color: 'var(--warn)' },
  [QUALITY_KINDS.MISSING_EDGE_COST]: {
    background: 'var(--negative-soft)',
    color: 'var(--negative)',
  },
  [QUALITY_KINDS.MISSING_RECIPE]: { background: 'var(--negative-soft)', color: 'var(--negative)' },
  [QUALITY_KINDS.MISSING_NUTRITION]: { background: 'var(--warn-soft)', color: 'var(--warn)' },
  [QUALITY_KINDS.MISSING_ORIGIN]: { background: 'var(--warn-soft)', color: 'var(--warn)' },
  [QUALITY_KINDS.MISSING_ALLERGEN]: { background: 'var(--warn-soft)', color: 'var(--warn)' },
};

function text(value) {
  return String(value ?? '').trim();
}

function menuKey(menu, index) {
  return text(menu?.menuCode) || `row-${index}`;
}

function menuPrice(menu) {
  return asFiniteNumber(menu?.price, null) ?? asFiniteNumber(menu?.sellingPrice, null);
}

function addIssue(issues, kind, menu, detail = '') {
  issues.push({
    kind,
    label: QUALITY_LABELS[kind] || kind,
    menu,
    menuCode: text(menu?.menuCode),
    menuName: text(menu?.menuName),
    category: text(menu?.category),
    detail,
  });
}

function isMissingReadinessDim(readiness, dimId) {
  return readiness?.dims?.[dimId]?.status === 'missing';
}

function dimDetail(readiness, dimId, fallback) {
  return text(readiness?.dims?.[dimId]?.detail) || fallback;
}

function isRecipeMissing(summary, readiness) {
  if (summary?.status === MENU_RECIPE_SUMMARY_STATUS.UNSUPPORTED) return false;
  // 엣지는 레시피가 아니라 엣지 관리 원가라 '엣지 원가 누락'으로 따로 잡는다.
  if (summary?.status === MENU_RECIPE_SUMMARY_STATUS.EDGE) return false;
  if (summary && summary.hasRecipe === false) return true;
  return isMissingReadinessDim(readiness, 'recipe');
}

/**
 * 엣지(석쇠·씬바사삭)는 추가 요금 0원이 정상이라, 다른 카테고리처럼 "0 이하는 누락"으로
 * 잡으면 항상 오탐이 뜬다 — readiness.js checkPrice와 같은 예외를 여기서도 반영한다.
 */
function isMissingSellingPrice(menu, price, readiness) {
  if (menu?.componentOnly === true) return false;
  const priceDim = readiness?.dims?.price;
  if (priceDim) return priceDim.status === 'missing' || priceDim.status === 'warn';
  if (price == null) return true;
  if (price <= 0) {
    if (price === 0 && resolveMenuEdgeFamily(menu))
      return isMissingReadinessDim(readiness, 'price');
    return true;
  }
  return isMissingReadinessDim(readiness, 'price');
}

export function buildMenuDataQualityReport(
  menus = [],
  recipeSummaryMap = new Map(),
  readinessMap = new Map()
) {
  const safeMenus = asObjectArray(menus);
  const issues = [];
  const codeGroups = new Map();

  safeMenus.forEach((menu, index) => {
    const code = text(menu?.menuCode);
    if (!code) return;
    if (!codeGroups.has(code)) codeGroups.set(code, []);
    codeGroups.get(code).push({ menu, index });
  });

  for (const [code, group] of codeGroups) {
    if (group.length <= 1) continue;
    group.forEach(({ menu }) => {
      addIssue(
        issues,
        QUALITY_KINDS.DUPLICATE_CODE,
        menu,
        `${code} 코드가 ${group.length}개 있습니다`
      );
    });
  }

  safeMenus.forEach((menu, index) => {
    // 단종·숨김 메뉴는 판매 대상이 아니다. 중복 코드만 위에서 함께 본다(레시피 이슈 탭과 같은 기준).
    if (menu?.status === 'discontinued' || menu?.hidden === true) return;
    const key = menuKey(menu, index);
    const code = text(menu?.menuCode);
    const readiness = code ? readinessMap.get(code) : null;
    const summary = code ? recipeSummaryMap.get(code) : null;
    const price = menuPrice(menu);

    const discontinuedNames = Array.isArray(summary?.discontinuedIngredientNames)
      ? summary.discontinuedIngredientNames
      : [];
    if (discontinuedNames.length > 0) {
      addIssue(
        issues,
        QUALITY_KINDS.DISCONTINUED_INGREDIENT,
        menu,
        `단종 처리된 식자재가 레시피에 있습니다 — 교체하거나 삭제하세요: ${discontinuedNames.join(', ')}`
      );
    }

    if (isMissingSellingPrice(menu, price, readiness)) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_SELLING_PRICE,
        menu,
        dimDetail(readiness, 'price', '판매가를 입력해야 합니다')
      );
    }

    const isEdgeSummary = summary?.status === MENU_RECIPE_SUMMARY_STATUS.EDGE;
    if (isEdgeSummary && (summary.hasRecipe === false || summary.costComputable === false)) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_EDGE_COST,
        menu,
        `엣지 원가를 계산할 수 없습니다(0원으로 보지 않음) — 엣지 관리에서 확인하세요: ${describeCostIssues(summary.costIssues)}`
      );
    } else if ((summary?.missingPriceCount || 0) > 0) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_UNIT_PRICE,
        menu,
        `레시피 구성품 ${summary.missingPriceCount}개 단가가 없습니다: ${describeCostIssues(summary.costIssues)}`
      );
    } else if (summary?.costComputable === false && (summary.missingQuantityCount || 0) === 0) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_UNIT_PRICE,
        menu,
        `원가를 계산할 수 없습니다: ${describeCostIssues(summary.costIssues)}`
      );
    }

    if (isRecipeMissing(summary, readiness)) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_RECIPE,
        menu,
        dimDetail(readiness, 'recipe', '레시피 구성이 없습니다')
      );
    }

    if (isMissingReadinessDim(readiness, 'nutrition')) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_NUTRITION,
        menu,
        dimDetail(readiness, 'nutrition', '영양성분 값이 없습니다')
      );
    }

    if (isMissingReadinessDim(readiness, 'origin')) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_ORIGIN,
        menu,
        dimDetail(readiness, 'origin', '원산지 출력 데이터가 없습니다')
      );
    }

    if (isMissingReadinessDim(readiness, 'allergen')) {
      addIssue(
        issues,
        QUALITY_KINDS.MISSING_ALLERGEN,
        menu,
        dimDetail(readiness, 'allergen', '알레르기 출력 데이터가 없습니다')
      );
    }

    if (!code && key) {
      addIssue(
        issues,
        QUALITY_KINDS.DUPLICATE_CODE,
        menu,
        '메뉴코드가 비어 있어 중복 판정을 할 수 없습니다'
      );
    }
  });

  const categories = QUALITY_KIND_ORDER.map(kind => ({
    kind,
    label: QUALITY_LABELS[kind],
    count: issues.filter(issue => issue.kind === kind).length,
    items: issues.filter(issue => issue.kind === kind),
  }));

  return {
    total: issues.length,
    menus: safeMenus.length,
    issues,
    categories,
    ok: issues.length === 0,
  };
}
