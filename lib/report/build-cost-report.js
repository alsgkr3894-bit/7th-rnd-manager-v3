import { componentsCostResult, describeCostIssues } from '@/lib/cost/shared/effective-cost';
import { edgeCostResult } from '@/lib/cost/edge-dough';
import { resolveMenuEdgeFamily } from '@/lib/menu-master/edge-family';
import { buildEffectiveRecipeComponents } from '@/lib/cost/recipe-groups/effective';
import { hasDetailRecipeComponents } from '@/lib/cost/recipe-source-precedence';
import { getMenuCodeRank } from '@/lib/menu-categories';
import {
  isPizzaCategory,
  isPersonalPizzaCategory,
  isSetCategory,
  isSideCategory,
  isBeverageCategory,
  isExtraToppingCategory,
} from '@/lib/menu-master/category-policy';
import { findEdgeForMenu } from '@/lib/cost/edge-dough/lookup';
import { getCostReportMenuDisplayInfo } from './cost-menu-display';
import {
  buildHalfHalfCostBySize,
  isHalfHalfBaseCategory,
  isHalfHalfCategory,
} from '@/lib/cost/half-half';

// 레시피 출력(presentation) 빌더는 ./recipe-print-rows로 분리 — 기존 import 경로 보존을 위해 re-export.
export {
  buildRecipePrintRows,
  buildRecipePrintMenus,
  RECIPE_PRINT_KINDS,
  recipeKindFromCategoryLabel,
  recipePrintMenuId,
} from './recipe-print-rows';

const matchEdge = cat => cat === '엣지' || cat === '엣지&도우' || cat === '엣지 & 도우';

function detailStoreFor(rawCat, maps) {
  if (isPersonalPizzaCategory(rawCat)) return maps.personal;
  if (isSetCategory(rawCat)) return maps.set;
  // 추가토핑은 '사이드'라는 이름에 우연히 걸리지 않지만, recipeStoreKindForCategory
  // (lib/recipe-master/sync.js)와 판정 순서를 그대로 맞춰 kind 도출과 store 조회가
  // 항상 일치하게 유지한다(personal → set → topping → side → pizza).
  if (isExtraToppingCategory(rawCat)) return maps.topping;
  if (isSideCategory(rawCat) || isBeverageCategory(rawCat)) return maps.side;
  if (isPizzaCategory(rawCat, { includePersonal: false })) return maps.pizza;
  return null;
}

/**
 * 메뉴 원가와 계산 불가 사유. 원가가 드는 엣지에 설정이 없거나 구성품 단가·수량이 빠지면
 * cost null + issues다(0원으로 두지 않는다). 레시피가 없으면 종전대로 0(원가 미연결 진단).
 */
function costForPrice(p, ctx) {
  if (matchEdge(p.category)) {
    // 석쇠처럼 추가 원가가 없는 기본 도우(costEdgeType null)만 0원이 정상이다.
    const family = resolveMenuEdgeFamily({ ...p, category: '엣지' });
    if (family && family.costEdgeType === null) return { cost: 0, issues: [] };
    return edgeCostResult(findEdgeForMenu(p, ctx.edges), ctx.upm);
  }
  const map = detailStoreFor(p.category, ctx.detailMaps);
  let baseCost = 0;
  if (map && p.menuCode) {
    const rec = map.get(p.menuCode);
    if (rec) {
      const effectiveComponents = buildEffectiveRecipeComponents(
        {
          menuCode: p.menuCode,
          menuName: p.menuName,
          category: p.category,
          size: p.size,
        },
        rec,
        ctx.recipeGroups
      );
      if (hasDetailRecipeComponents(rec) || effectiveComponents.length > 0) {
        return componentsCostResult(effectiveComponents, ctx.upm, {
          requirePositiveQuantity: true,
        });
      }
    }
  }
  return { cost: baseCost, issues: [] };
}

/**
 * 원가계산 보고서용 카테고리별 메뉴 원가 데이터를 계산합니다.
 * @param {object[]} prices - getAllMenuPrices() 결과
 * @param {{ detailMaps, edges, recipeGroups, upm, discontinuedCodes? }} ctx
 *   discontinuedCodes: 하프앤하프 원가 후보(오리지널 피자)에서 뺄 단종 메뉴코드 Set
 * @param {string[]} catKeys - 카테고리 순서
 * @param {object} catMeta - catKey → { id, color, label }
 * @returns {object} catMeta.id → { label, color, menus }, plus _diagnostics: 원가 미연결 메뉴 목록
 */
export function buildCostReportData(prices, ctx, catKeys, catMeta) {
  const updated = {};
  const unconnected = [];
  const reported = new Set();
  // 하프앤하프는 레시피 대신 오리지널 피자 (최대 원가 + 최소 원가) ÷ 2 (lib/cost/half-half.js)
  const discontinuedCodes = ctx.discontinuedCodes || new Set();
  const halfBySize = buildHalfHalfCostBySize(
    prices
      .filter(p => isHalfHalfBaseCategory(p.category) && !discontinuedCodes.has(p.menuCode))
      .map(p => {
        const result = costForPrice(p, ctx);
        return {
          menuCode: p.menuCode,
          menuName: p.menuName,
          size: p.size,
          cost: result.cost,
          issues: result.issues,
        };
      })
  );
  for (const catLabel of catKeys) {
    const meta = catMeta[catLabel];
    if (!meta) continue;
    const catPrices = prices.filter(p =>
      catLabel === '엣지'
        ? matchEdge(p.category)
        : catLabel === '피자'
          ? isPizzaCategory(p.category, { includePersonal: false })
          : p.category === catLabel
    );
    for (const p of catPrices) reported.add(p);
    const menus = catPrices.map(p => {
      const displayInfo = getCostReportMenuDisplayInfo(p);
      const result = costForPrice(p, ctx);
      let cost = result.cost == null ? null : Math.round(result.cost);
      let costIssues = result.issues;
      const half = cost === 0 && isHalfHalfCategory(p.category) ? halfBySize[p.size] : null;
      if (half) {
        cost = half.cost == null ? null : Math.round(half.cost);
        costIssues = half.issues || [];
      }
      const halfHalf =
        half && half.cost != null ? { max: half.max, min: half.min, count: half.count } : null;
      const sale = p.price || 0;
      const rate = cost > 0 && sale > 0 ? (cost / sale) * 100 : 0;
      if (cost == null) {
        unconnected.push({
          catLabel: meta.label,
          code: p.menuCode || '—',
          name: displayInfo.name || p.menuName,
          category: p.category || '—',
          reason: `원가 계산 불가 — ${describeCostIssues(costIssues)}`,
        });
      } else if (cost === 0 && !matchEdge(p.category)) {
        const map = detailStoreFor(p.category, ctx.detailMaps);
        let reason;
        if (!map) reason = '분류 미매핑';
        else if (!p.menuCode) reason = '메뉴코드 없음';
        else if (!map.get(p.menuCode)) reason = '레시피 미등록';
        else reason = '레시피 원가 0';
        unconnected.push({
          catLabel: meta.label,
          code: p.menuCode || '—',
          name: displayInfo.name || p.menuName,
          category: p.category || '—',
          reason,
        });
      }
      return {
        code: p.menuCode || '',
        codeBase: displayInfo.codeBase,
        name: displayInfo.name || p.menuName,
        size: displayInfo.size,
        category: p.category || '',
        cost,
        sale,
        rate,
        ...(cost == null ? { costIssue: describeCostIssues(costIssues) } : {}),
        ...(halfHalf ? { halfHalf } : {}),
      };
    });
    menus.sort(
      (a, b) =>
        getMenuCodeRank(a.code) - getMenuCodeRank(b.code) ||
        (a.code || '').localeCompare(b.code || '', 'ko')
    );
    updated[meta.id] = { label: meta.label, color: meta.color, menus };
  }
  for (const p of prices) {
    if (reported.has(p)) continue;
    const displayInfo = getCostReportMenuDisplayInfo(p);
    unconnected.push({
      catLabel: '—',
      code: p.menuCode || '—',
      name: displayInfo.name || p.menuName,
      category: p.category || '—',
      reason: '보고서 분류 밖',
    });
  }
  return { ...updated, _diagnostics: unconnected };
}
