import { buildIngredientMenuMap } from '@/lib/cost/ingredient-menu-map';
import { dropDiscontinuedToppings, extractExcludedMenuSets } from '@/lib/nutrition/menu-exclusion';
import {
  buildDiscontinuedBaseCodeSet,
  isNutritionMenuDiscontinued,
} from '@/lib/nutrition/menu-master-diagnostics';
import { applyMenuName } from '@/lib/nutrition/menu-name-override';
import { resolveNutritionGroup } from '@/lib/nutrition/menu-group';
import { buildOriginsFromIngredients } from '@/lib/nutrition/origin/build';
import { foldIngredientToMenus } from '@/lib/menu-master/output-alias';
import { buildOriginStatementSheet } from '@/lib/nutrition/origin/output-sheets';
import { buildAllergenCoverageWarnings } from '@/lib/nutrition/allergen/coverage';
import { asDisplayText, asObjectArray } from '@/lib/ui/prop-guards';
import {
  buildPizzaSheet,
  buildPizzaSliceSheet,
  buildToppingSheet,
  buildSideSheet,
  buildSetHalfSheet,
  sortNutritionLabelMenus,
} from '@/lib/nutrition/label/build';
import { FIXED_BEVERAGE_SHEET } from '@/lib/nutrition/label/fixed-beverages';

export function buildNutritionLabelResultData({
  labelCtx,
  setComps,
  menuNameOverrides,
  originNameOverrides,
  ingredientNameOverrides,
  sliceCounts,
  orders,
}) {
  const {
    menuRefs,
    rawMap,
    edgeMap,
    masterByCode,
    menuAllergenMap,
    edgeAllergenMap,
    toppingAllergenMap,
    toppings: toppingList,
    masters,
    ings,
    groups,
    costEdges,
    detailRecipes,
  } = labelCtx;

  // 출력 메뉴 전처리: 제외 필터 → 메뉴명 오버라이드 → 피자/사이드 우선 가나다 정렬
  const { excludedMenuCodes, excludedMenuNames } = extractExcludedMenuSets(masters);
  const labelNameOverrides = menuNameOverrides;
  // nutrition_menu_ref 기반 카테고리(피자/사이드·파스타/음료)는 하나의 목록을 함께 정렬하므로
  // 각 카테고리 순서를 이어붙여도(orderRank가 그룹 순위보다 우선하지만, 그룹 순서대로 이어붙였으므로
  // 결과적으로 그룹 순서와 충돌하지 않는다) 카테고리별 순서가 그대로 반영된다.
  const menuOrder = [...orders.pizza, ...orders.side, ...orders.drink];
  const { ingredientToMenus: originIngredientToMenusRaw } = buildIngredientMenuMap({
    menuMasters: masters,
    detailRecipes,
    groups,
    edges: costEdges,
    compositions: [],
  });
  // 출력 대표 메뉴 연결: 변형(매장별 재료 차이) 행의 재료를 대표 메뉴에 합친다
  const originIngredientToMenus = foldIngredientToMenus(
    originIngredientToMenusRaw,
    labelCtx.aliasMap
  );
  const origins = buildOriginsFromIngredients(
    asObjectArray(ings),
    originIngredientToMenus,
    excludedMenuCodes,
    excludedMenuNames,
    originNameOverrides,
    masterByCode
  );
  // 메뉴마스터에서 단종된 메뉴는 영양성분표에서 자동 제외 — /nutrition/menu와 같은 규칙
  // (베이스 코드에 묶인 L/R 행이 전부 단종일 때만; 하나라도 판매 중이면 유지).
  const discontinuedBaseCodes = buildDiscontinuedBaseCodeSet(masters);
  const activeMenuRefs = menuRefs.filter(
    m => !isNutritionMenuDiscontinued(m.menuCode, discontinuedBaseCodes)
  );
  const baseMenus = sortNutritionLabelMenus(activeMenuRefs, masterByCode, menuOrder);

  const orderedOriginalMenus = sortNutritionLabelMenus(baseMenus, masterByCode, menuOrder);
  const orderedMenus = orderedOriginalMenus.map(menu => {
    const menuCode = asDisplayText(menu.menuCode);
    const originalMenuName = asDisplayText(menu.originalMenuName ?? menu.menuName);
    return {
      ...menu,
      originalMenuName,
      menuName: applyMenuName(menuCode, originalMenuName, labelNameOverrides),
    };
  });

  const ctx = {
    menus: orderedMenus,
    rawMap,
    edgeMap,
    masterByCode,
    menuAllergenMap,
    edgeAllergenMap,
    toppingAllergenMap,
    toppings: dropDiscontinuedToppings(toppingList, masters),
    toppingOrder: orders.topping,
    setComps,
    setOrder: orders.set,
    nameOverrides: labelNameOverrides,
    menuOrder,
  };

  // 카테고리별 "출력명·순서" 편집 목록 — 각 탭에서 그 카테고리 항목만 보이게 분리한다.
  const toEditItem = (code, name, index) => ({
    menuCode: asDisplayText(code),
    menuName: asDisplayText(name, `항목 ${index + 1}`),
  });
  const byGroup = group =>
    orderedOriginalMenus.filter(m => resolveNutritionGroup(m, masterByCode) === group);
  const pizzaEditMenus = byGroup('피자')
    .map((m, i) => toEditItem(m.menuCode, m.originalMenuName ?? m.menuName, i))
    .filter(m => m.menuCode);
  const sideEditMenus = byGroup('사이드')
    .map((m, i) => toEditItem(m.menuCode, m.originalMenuName ?? m.menuName, i))
    .filter(m => m.menuCode);
  const beverageEditMenus = byGroup('음료')
    .map((m, i) => toEditItem(m.menuCode, m.originalMenuName ?? m.menuName, i))
    .filter(m => m.menuCode);
  const toppingEditMenus = ctx.toppings
    .map((t, i) => toEditItem(t.toppingCode, t.toppingName, i))
    .filter(m => m.menuCode);
  const setNames = [
    ...new Set(
      asObjectArray(setComps)
        .filter(c => c.kind === 'set')
        .map(c => asDisplayText(c.setName))
        .filter(Boolean)
    ),
  ];
  const setEditMenus = setNames.map((name, i) => toEditItem(name, name, i));

  return {
    ctx,
    categoryEditMenus: {
      pizza: pizzaEditMenus,
      side: sideEditMenus,
      topping: toppingEditMenus,
      set: setEditMenus,
      drink: beverageEditMenus,
    },
    sheets: {
      pizzaSheet: buildPizzaSheet(ctx),
      toppingSheet: buildToppingSheet(ctx),
      sideSheet: buildSideSheet(ctx),
      setHalfSheet: buildSetHalfSheet(ctx),
      // 음료는 매장 양식의 고정표를 그대로 쓴다(2026-09-22 주임님 지시) — 입력값과 무관
      beverageSheet: FIXED_BEVERAGE_SHEET,
      pizzaSliceSheet: buildPizzaSliceSheet({ ...ctx, sliceCounts }),
      originStatementSheet: buildOriginStatementSheet(origins, ingredientNameOverrides),
    },
    allergenWarnings: buildAllergenCoverageWarnings({
      menus: orderedMenus,
      masterByCode,
      ingredients: ings,
      detailRecipes,
      costEdges,
    }),
  };
}
