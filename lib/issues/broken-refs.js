/**
 * lib/issues/broken-refs.js — 식자재에 없는 제품코드를 가리키는 레시피 구성품 (순수 함수)
 */
const codeKey = value =>
  String(value ?? '')
    .trim()
    .toUpperCase();

function missingNames(components, known) {
  return (Array.isArray(components) ? components : [])
    .filter(c => codeKey(c?.productCode) && !known.has(codeKey(c.productCode)))
    .map(c => `${c.ingredientName || '이름 없음'}(${String(c.productCode).trim()})`);
}

/**
 * 판매 중인 메뉴의 레시피, 공통묶음, 엣지에서 끊어진 연결을 모은다. 단종·숨김 메뉴는 뺀다.
 * @returns {Array<{ type: 'menu'|'group'|'edge', key: string, name: string, menuCode?: string, missing: string[] }>}
 */
export function findBrokenRecipeRefs({
  ingredients = [],
  menuRecipes = [],
  recipeGroups = [],
  edges = [],
  menuMasters = [],
} = {}) {
  // 제품코드 없는 수동 식자재는 레시피가 식자재 번호(id)로 가리킨다 — 원가 계산의 단가표와 같은 열쇠
  const known = new Set(ingredients.map(i => codeKey(i?.productCode || i?.id)).filter(Boolean));
  const menus = new Map(menuMasters.map(m => [codeKey(m?.menuCode), m]));
  const found = [];

  for (const recipe of menuRecipes) {
    const menu = menus.get(codeKey(recipe?.menuCode));
    if (menu?.status === 'discontinued' || menu?.hidden === true) continue;
    const missing = missingNames(recipe?.components, known);
    if (missing.length === 0) continue;
    found.push({
      type: 'menu',
      key: `menu:${recipe.id ?? recipe.menuCode}`,
      name: menu?.menuName || recipe.menuName || recipe.menuCode,
      menuCode: menu ? menu.menuCode : '',
      missing,
    });
  }
  for (const group of recipeGroups) {
    const missing = missingNames(group?.ingredients, known);
    if (missing.length === 0) continue;
    found.push({
      type: 'group',
      key: `group:${group.id ?? group.name}`,
      name: group.name || '공통묶음',
      missing,
    });
  }
  for (const edge of edges) {
    const missing = missingNames(edge?.components, known);
    if (missing.length === 0) continue;
    const name = [edge.edgeType, edge.size].filter(Boolean).join(' ');
    found.push({
      type: 'edge',
      key: `edge:${edge.id ?? name}`,
      name: name || '엣지',
      missing,
    });
  }
  return found;
}
