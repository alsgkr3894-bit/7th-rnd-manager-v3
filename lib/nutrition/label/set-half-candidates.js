import { buildOutputAliasMap } from '@/lib/menu-master/output-alias';
import {
  buildDiscontinuedBaseCodeSet,
  isNutritionMenuDiscontinued,
} from '@/lib/nutrition/menu-master-diagnostics';
import { applyOutputAliasesToLabelInputs } from '@/lib/nutrition/label/menu-inputs';
import { isPersonalPizzaMenu, pizzaMenusWithPersonalLast } from '@/lib/nutrition/label/_utils';

export function dropDiscontinuedNutritionMenus(menus, masters) {
  const discontinuedBaseCodes = buildDiscontinuedBaseCodeSet(masters);
  return menus.filter(m => !isNutritionMenuDiscontinued(m.menuCode, discontinuedBaseCodes));
}

// 영양성분표(라벨)와 /nutrition/menu 세트 계산 화면이 같은 후보를 쓰도록: 출력 대표 연결 → 단종 제외.
export function resolveSetHalfInputs({ menus, rawMap, masters }) {
  const applied = applyOutputAliasesToLabelInputs({
    menuRefs: menus,
    rawMap,
    aliasMap: buildOutputAliasMap(masters),
  });
  return {
    menus: dropDiscontinuedNutritionMenus(applied.menuRefs, masters),
    rawMap: applied.rawMap,
  };
}

// 1인용 피자는 한 사람 몫의 완제품이라 하프앤하프(반반)·세트박스(자동 피자 후보) 모두에서 제외한다.
export function setHalfPizzaMenus(menus, masterByCode) {
  return pizzaMenusWithPersonalLast(menus, masterByCode).filter(
    m => !isPersonalPizzaMenu(m, masterByCode)
  );
}
