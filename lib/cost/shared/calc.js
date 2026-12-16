/** 원가 계산 공통 유틸 — 모든 cost 모듈에서 재사용 */

function isBlank(value) {
  return value == null || (typeof value === 'string' && value.trim() === '');
}

function finiteNumber(value) {
  if (isBlank(value)) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function componentSubtotal(c) {
  if (!c) return 0;
  return (finiteNumber(c.quantity) || 0) * (finiteNumber(c.unitPrice) || 0);
}

export function simpleTotalCost(recipe) {
  if (!recipe?.components?.length) return 0;
  return Math.round(recipe.components.reduce((acc, c) => acc + componentSubtotal(c), 0));
}

export function recipeIssues(recipe) {
  if (!recipe?.components?.length) return [{ kind: 'empty', message: '구성품 미입력' }];
  return recipe.components.flatMap((c, i) => {
    const out = [];
    if (!c.ingredientName?.trim()) out.push({ kind: 'no-name', index: i });
    if (isBlank(c.quantity)) {
      out.push({ kind: 'no-qty', index: i, name: c.ingredientName });
    } else if (finiteNumber(c.quantity) == null) {
      out.push({ kind: 'invalid-qty', index: i, name: c.ingredientName });
    }
    if (isBlank(c.unitPrice)) {
      out.push({ kind: 'no-price', index: i, name: c.ingredientName });
    } else if (finiteNumber(c.unitPrice) == null || finiteNumber(c.unitPrice) <= 0) {
      out.push({ kind: 'invalid-price', index: i, name: c.ingredientName });
    }
    return out;
  });
}
