import { getCurrentPriceRows, getPriceFiles, getPriceRowsByFileId } from '@/lib/price/store';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { dedupePriceRowsByProductCode } from '@/lib/price/duplicates';
import { UnitPriceMap } from '@/lib/recipe';

/**
 * 최신 제때 단가 파일에서 productCode → priceWithTax Map을 빌드.
 * 파일이 없거나 에러 시 빈 Map 반환 (호출자가 null 여부 체크 불필요).
 *
 * @returns {Promise<Map<string, number>>}
 */
export async function buildLatestPriceLookup() {
  try {
    const files = asObjectArray(await getPriceFiles());
    if (!files.length) return new Map();
    const latestFileId = files[0]?.id;
    if (latestFileId == null) return new Map();

    const rows = dedupePriceRowsByProductCode(
      asObjectArray(await getPriceRowsByFileId(latestFileId))
    ).rows;
    const map = new UnitPriceMap();
    for (const r of rows) {
      const productCode = asDisplayText(r.productCode);
      const priceWithTax = asFiniteNumber(r.priceWithTax, null);
      if (productCode && priceWithTax != null) map.set(productCode, priceWithTax);
    }
    return map;
  } catch (e) {
    console.warn('[price-lookup] buildLatestPriceLookup 실패', e);
    return new Map();
  }
}

/**
 * 원가 계산용 productCode → 단가 행. 최신 파일에서 사라진 코드는 마지막 제때 단가를 담고
 * carriedOver로 구분한다. 읽기에 실패하면 오류를 던진다.
 */
export async function buildCurrentPriceRowMap() {
  // 단가표를 못 읽었을 때 빈 Map을 돌려주면 모든 제때 식자재가 조용히 수동·저장 단가로 계산된다 — 오류를 그대로 올린다.
  const files = asObjectArray(await getPriceFiles());
  const rows = await getCurrentPriceRows(files[0]?.id);
  const map = new UnitPriceMap();
  for (const r of asObjectArray(rows)) {
    const productCode = asDisplayText(r.productCode);
    const priceWithTax = asFiniteNumber(r.priceWithTax, null);
    if (!productCode || priceWithTax == null) continue;
    map.set(productCode, { productCode, priceWithTax, carriedOver: r.carriedOver === true });
  }
  return map;
}
