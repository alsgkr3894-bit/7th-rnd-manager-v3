import { beforeEach, describe, expect, jest, test } from '@jest/globals';

let activeBrand = 'main';
jest.unstable_mockModule('@/lib/active-brand', () => ({ getActiveBrandId: () => activeBrand }));
jest.unstable_mockModule('@/lib/brand-master', () => ({
  getBrands: () => [{ id: 'main' }, { id: 'edge-pizza' }],
}));

const { brandScopedKey } = await import('../../lib/brand-scoped-key.js');
const { isBrandScopedSettingKey } = await import('../../lib/backup/brand-scoped-keys.js');

function installStorage() {
  const map = new Map();
  globalThis.localStorage = {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key),
  };
  return map;
}

describe('브랜드별 설정 키', () => {
  beforeEach(() => {
    activeBrand = 'main';
  });

  test('7번가피자는 기존 키를 그대로 쓰고 다른 브랜드는 접미사가 붙는다', () => {
    installStorage();
    expect(brandScopedKey('v3:cost-platforms')).toBe('v3:cost-platforms');
    expect(brandScopedKey('v3:cost-platforms', 'edge-pizza')).toBe('v3:cost-platforms__edge-pizza');
  });

  test('처음 한 번 기존 공용 값을 다른 브랜드로 복사하고, 이미 있는 값은 덮지 않는다', () => {
    const map = installStorage();
    map.set('v3:cost-platforms', '[{"id":"a"}]');
    map.set('monthly_close_log_v1', '[1]');
    map.set('monthly_close_log_v1__edge-pizza', '[2]');
    brandScopedKey('v3:cost-platforms');
    expect(map.get('v3:cost-platforms__edge-pizza')).toBe('[{"id":"a"}]');
    expect(map.get('monthly_close_log_v1__edge-pizza')).toBe('[2]');
    expect(map.get('v3:brand-scoped-settings-migrated')).toBe('1');
  });

  test('백업·서버 설정으로 인정하는 키 형식', () => {
    expect(isBrandScopedSettingKey('v3:cost-platforms__edge-pizza')).toBe(true);
    expect(isBrandScopedSettingKey('v3:nutrition-slice-config__x1')).toBe(true);
    expect(isBrandScopedSettingKey('v3:cost-platforms')).toBe(false);
    expect(isBrandScopedSettingKey('v3:other__x1')).toBe(false);
  });
});
