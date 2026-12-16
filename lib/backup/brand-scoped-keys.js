export const BRAND_SCOPED_SETTING_BASE_KEYS = [
  'v3:nutrition-menu-name-override',
  'v3:nutrition-label-menu-name-override',
  'v3:nutrition-menu-order',
  'v3:nutrition-label-menu-order',
  'v3:nutrition-label-side-order',
  'v3:nutrition-label-topping-order',
  'v3:nutrition-label-set-order',
  'v3:nutrition-label-beverage-order',
  'v3:nutrition-allergen-menu-order',
  'v3:nutrition-allergen-order',
  'v3:nutrition-slice-config',
  'v3:cost-platforms',
  'monthly_close_log_v1',
];

const BRAND_SCOPED_KEY_RE = new RegExp(
  `^(?:${BRAND_SCOPED_SETTING_BASE_KEYS.map(key => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})__[a-z0-9-]+$`
);

export function isBrandScopedSettingKey(key) {
  return typeof key === 'string' && BRAND_SCOPED_KEY_RE.test(key);
}
