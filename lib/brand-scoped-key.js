import { getActiveBrandId } from '@/lib/active-brand';
import { getBrands } from '@/lib/brand-master';
import { BRAND_SCOPED_SETTING_BASE_KEYS } from '@/lib/backup/brand-scoped-keys';

const MIGRATED_FLAG = 'v3:brand-scoped-settings-migrated';

function copySharedSettingsToBrands() {
  if (typeof localStorage === 'undefined') return;
  if (localStorage.getItem(MIGRATED_FLAG) === '1') return;
  const brandIds = getBrands()
    .map(brand => brand.id)
    .filter(id => id && id !== 'main');
  for (const key of BRAND_SCOPED_SETTING_BASE_KEYS) {
    const value = localStorage.getItem(key);
    if (value == null) continue;
    for (const id of brandIds) {
      const target = `${key}__${id}`;
      if (localStorage.getItem(target) == null) localStorage.setItem(target, value);
    }
  }
  localStorage.setItem(MIGRATED_FLAG, '1');
}

export function brandScopedKey(key, brandId = getActiveBrandId()) {
  copySharedSettingsToBrands();
  return !brandId || brandId === 'main' ? key : `${key}__${brandId}`;
}
