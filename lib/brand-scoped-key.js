import { getActiveBrandId } from '@/lib/active-brand';

export function brandScopedKey(key, brandId = getActiveBrandId()) {
  return !brandId || brandId === 'main' ? key : `${key}__${brandId}`;
}
