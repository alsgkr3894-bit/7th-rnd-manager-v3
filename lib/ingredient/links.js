/**
 * lib/ingredient/links.js — 식자재 관리의 특정 식자재로 가는 주소 (해당 행을 강조한다)
 */
export function ingredientManageHref(row, { catFilter = 'all' } = {}) {
  const params = new URLSearchParams({ catFilter });
  const name = String(
    row?.ingredientName || row?.displayName || row?.productName || row?.productCode || ''
  ).trim();
  const productCode = String(row?.productCode ?? '').trim();
  if (name) params.set('query', name);
  if (row?.id != null) params.set('highlight', String(row.id));
  if (productCode) params.set('productCode', productCode);
  return `/ingredient/manage?${params}`;
}
