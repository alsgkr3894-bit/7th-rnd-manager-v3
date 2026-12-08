export function pinnedPriceOf(meta) {
  if (meta?.pinnedPrice == null || meta.pinnedPrice === '') return null;
  const price = Number(meta.pinnedPrice);
  return Number.isFinite(price) && price > 0 ? price : null;
}
