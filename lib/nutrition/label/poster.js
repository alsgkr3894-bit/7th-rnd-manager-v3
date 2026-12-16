import { asDisplayText, asObjectArray } from '@/lib/ui/prop-guards';
import { ALLERGEN_SEED } from '@/lib/nutrition/allergen/store';
import { MISSING_NUTRITION_LABEL } from '@/lib/nutrition/values/set-calc';

const DASH = '—';

// mergeAllergenText는 이미 이름으로 변환된 문자열을 합치므로, 코드가 아니라
// 이름 기준 순번 맵으로 ALLERGEN_SEED의 기본 표시 순서를 따르게 한다.
const ALLERGEN_NAME_ORDER = new Map(
  ALLERGEN_SEED.map((item, index) => [asDisplayText(item.allergenName), index])
);
function allergenNameOrderOf(name) {
  return ALLERGEN_NAME_ORDER.has(name) ? ALLERGEN_NAME_ORDER.get(name) : Number.MAX_SAFE_INTEGER;
}

export function formatNutritionPosterMonth(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 기준`;
}

export function nutritionValue(value, fallback = DASH) {
  const text = asDisplayText(value);
  return text && text !== DASH ? text : fallback;
}

// 고객용 포스터는 계산 불가 문구 대신 "—"만 보인다.
export function posterCellValue(value) {
  return asDisplayText(value) === MISSING_NUTRITION_LABEL ? DASH : nutritionValue(value);
}

function normalizeMenuKey(value, index) {
  return asDisplayText(value, `메뉴 ${index + 1}`);
}

export function displayNutritionMenuName(value, fallback = '메뉴') {
  let text = asDisplayText(value, fallback);
  let previous = '';

  while (text && text !== previous) {
    previous = text;
    text = text.replace(/(?:\s+|\s*[\(（])(?:L|R)(?:\s*사이즈)?[\)）]?\s*$/iu, '').trim();
  }

  return text || fallback;
}

function servingPieces(value) {
  const text = asDisplayText(value);
  const match = text.match(/(\d+(?:\.\d+)?)/);
  const n = match ? Number(match[1]) : 0;
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function inferTotalWeight(row) {
  const weight = Number(row?.weight);
  const slice = Number(row?.slice);
  const pieces = servingPieces(row?.servingLabel);
  if (!Number.isFinite(weight) || !Number.isFinite(slice) || weight <= 0 || slice <= 0) return DASH;
  return Math.round((weight * slice) / pieces);
}

function mergeAllergenText(...values) {
  const seen = new Set();
  values
    .map(value => asDisplayText(value))
    .filter(Boolean)
    .forEach(value => {
      value
        .split(',')
        .map(part => part.trim())
        .filter(Boolean)
        .forEach(part => seen.add(part));
    });
  return seen.size
    ? [...seen].sort((a, b) => allergenNameOrderOf(a) - allergenNameOrderOf(b)).join(', ')
    : DASH;
}

export function buildPosterPizzaRows(pizzaSliceSheet, pizza150Sheet = []) {
  const byMenu = new Map();
  const menuOrder = [];

  const ensureCrustRow = (group, groupIndex, row) => {
    const menuName = displayNutritionMenuName(normalizeMenuKey(group?.menuName, groupIndex));
    const menuKey =
      asDisplayText(group?.menuCode) || `${menuName}__${asDisplayText(groupIndex) || groupIndex}`;
    if (!byMenu.has(menuKey)) {
      byMenu.set(menuKey, { menuName, byCrust: new Map() });
      menuOrder.push(menuKey);
    }
    const bucket = byMenu.get(menuKey);
    const byCrust = bucket.byCrust;
    const crustLabel = nutritionValue(row?.crustLabel);
    if (!byCrust.has(crustLabel)) {
      byCrust.set(crustLabel, {
        menuCode: asDisplayText(group?.menuCode),
        menuName: bucket.menuName,
        crustLabel,
        sides: {},
        per150Sides: {},
      });
    }
    return byCrust.get(crustLabel);
  };

  asObjectArray(pizzaSliceSheet).forEach((group, groupIndex) => {
    asObjectArray(group?.rows).forEach(row => {
      const crustRow = ensureCrustRow(group, groupIndex, row);
      const side = String(row?.side || 'L').toUpperCase() === 'R' ? 'R' : 'L';
      crustRow.sides[side] = {
        ...row,
        // buildPizzaSliceSheet가 계산한 실제 한판 총중량(totalWeight)을 우선 사용해
        // 화면 표와 엑셀·포스터 값을 일치시킨다. 총중량이 없는 경우에만 1회중량×조각수로
        // 역산(반올림 오차 있음)한다.
        totalWeight: row?.totalWeight ?? inferTotalWeight(row),
      };
    });
  });

  asObjectArray(pizza150Sheet).forEach((group, groupIndex) => {
    asObjectArray(group?.rows).forEach(row => {
      const crustRow = ensureCrustRow(group, groupIndex, row);
      const side = String(row?.side || 'L').toUpperCase() === 'R' ? 'R' : 'L';
      crustRow.per150Sides[side] = row;
    });
  });

  const rows = [];
  menuOrder.forEach(menuKey => {
    const bucket = byMenu.get(menuKey);
    const crustRows = [...bucket.byCrust.values()];
    crustRows.forEach((row, index) => {
      rows.push({
        ...row,
        rowSpan: crustRows.length,
        firstOfMenu: index === 0,
      });
    });
  });

  return rows;
}

export function pairValue(row, key, side) {
  return nutritionValue(row?.sides?.[side]?.[key]);
}

export function pair150Value(row, key, side) {
  return nutritionValue(row?.per150Sides?.[side]?.[key]);
}

export function pairAllergen(row) {
  return mergeAllergenText(
    row?.sides?.L?.allergen,
    row?.sides?.R?.allergen,
    row?.per150Sides?.L?.allergen,
    row?.per150Sides?.R?.allergen
  );
}

export function splitSideAndPastaRows(sideSheet) {
  const sideRows = [];
  const pastaRows = [];
  asObjectArray(sideSheet).forEach(row => {
    const name = asDisplayText(row?.menuName);
    if (/파스타|스파게티|리조또/i.test(name)) pastaRows.push(row);
    else sideRows.push(row);
  });
  return { sideRows, pastaRows };
}

export function splitSetHalfRows(setHalfSheet) {
  const setRows = [];
  const halfRows = [];
  asObjectArray(setHalfSheet).forEach(row => {
    if (row?.kind === 'half') halfRows.push(row);
    else setRows.push(row);
  });
  return { setRows, halfRows };
}

/** 계산 불가 행의 누락 안내 문구 — 내부 화면·엑셀용(고객용 포스터에는 싣지 않는다) — "※ 하프앤하프 R 계산 불가 — 누락: 가 피자(석쇠R)" */
export function setHalfMissingNotes(rows) {
  return asObjectArray(rows)
    .filter(row => row?.missingNote)
    .map(
      row =>
        `※ ${asDisplayText(row.menuName)} ${asDisplayText(row.minKcal)} — 누락: ${row.missingNote}`
    );
}

/** 엣지 중량 미입력으로 계산 불가인 피자 행 안내 — 내부 화면·엑셀용 */
export function pizzaEdgeMissingNotes(pizzaSheet) {
  return asObjectArray(pizzaSheet).flatMap(group =>
    asObjectArray(group?.rows)
      .filter(row => row?.missingNote)
      .map(
        row =>
          `※ ${displayNutritionMenuName(group?.menuName)} ${asDisplayText(row.crustLabel)}${asDisplayText(row.side)} ${MISSING_NUTRITION_LABEL} — ${row.missingNote}`
      )
  );
}

export function compactRows(rows, limit) {
  const safeRows = asObjectArray(rows);
  if (!Number.isFinite(limit) || limit <= 0) return safeRows;
  return safeRows.slice(0, limit);
}
