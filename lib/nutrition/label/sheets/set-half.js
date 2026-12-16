import { calcHalfMinMax, calcSetMinMax } from '../_utils.js';
import { setHalfPizzaMenus } from '../set-half-candidates.js';
import { applyOrder } from '@/lib/nutrition/order';
import { applyMenuName } from '@/lib/nutrition/menu-name-override';
import { formatMissingNutrition, MISSING_NUTRITION_LABEL } from '@/lib/nutrition/values/set-calc';

// 세트박스·하프앤하프의 "1회 중량"은 계산된 총중량 범위가 아니라 매장 표기 기준 299g으로
// 고정한다(2026-09-22 주임님 지시). 최소/최대 열량은 구성 전체 기준 그대로.
export const SET_HALF_SERVING_WEIGHT_G = 299;

// 세트·하프앤하프는 고른 구성에 따라 알레르기가 달라 한 칸으로 합치지 않는다. 빈칸이면
// "해당 없음"으로 읽힐 수 있어 안내 문구를 넣는다(2026-11-26 주임님 결정).
export const SET_HALF_ALLERGEN_NOTE = '개별 메뉴 표시 참조';

export function buildSetHalfSheet({
  menus,
  rawMap,
  edgeMap,
  masterByCode,
  menuAllergenMap,
  setComps,
  setOrder = [],
  nameOverrides = {},
}) {
  const pizzaMenus = setHalfPizzaMenus(menus, masterByCode);
  const halfResult = calcHalfMinMax(pizzaMenus, rawMap, edgeMap || {}, masterByCode);

  const rows = [];

  ['L', 'R'].forEach(side => {
    const sideResult = halfResult.bySide?.[side] || {};
    rows.push({
      kind: 'half',
      side,
      menuName: `하프앤하프 ${side}`,
      weight: SET_HALF_SERVING_WEIGHT_G,
      ...kcalCells(sideResult),
      allergen: SET_HALF_ALLERGEN_NOTE,
    });
  });

  // 세트박스는 "출력명·순서" 편집에서 저장한 setOrder(세트명 기준)로 정렬한다.
  const setRows = (setComps || [])
    .filter(c => c.kind === 'set')
    .filter(c => ['L', 'R'].includes(c.setSide));
  const setNames = [...new Set(setRows.map(c => String(c.setName || '')).filter(Boolean))];
  const orderedSetNames = applyOrder(
    setNames.map(setName => ({ setName })),
    setOrder,
    item => item.setName,
    item => item.setName
  ).map(item => item.setName);

  orderedSetNames.forEach(setName => {
    ['L', 'R'].forEach(side => {
      const comp = setRows.find(c => c.setName === setName && c.setSide === side);
      if (!comp) return;
      const result = calcSetMinMax(
        comp.slots || [],
        menus,
        rawMap,
        masterByCode,
        pizzaMenus,
        edgeMap || {}
      );
      const sideResult = result.bySize?.[side] || {};
      const displayName = applyMenuName(setName, setName, nameOverrides);
      rows.push({
        kind: 'set',
        setName,
        side,
        menuName: `${displayName} ${side}세트`,
        weight: SET_HALF_SERVING_WEIGHT_G,
        ...kcalCells(sideResult),
        allergen: SET_HALF_ALLERGEN_NOTE,
      });
    });
  });

  return rows;
}

// 영양값 누락이 있으면 일부 메뉴만으로 낸 범위를 쓰지 않고 계산 불가 + 누락 목록을 남긴다.
function kcalCells(result) {
  const missing = result.missing || [];
  if (missing.length) {
    return {
      minKcal: MISSING_NUTRITION_LABEL,
      maxKcal: MISSING_NUTRITION_LABEL,
      missing,
      missingNote: formatMissingNutrition(missing),
    };
  }
  return { minKcal: result.minKcal ?? '—', maxKcal: result.maxKcal ?? '—' };
}
