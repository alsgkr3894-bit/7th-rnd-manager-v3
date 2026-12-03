import { describe, expect, test } from '@jest/globals';

import { STORE_SCHEMAS, validateStoreRecord } from '../../lib/db/store-schemas.js';
import { ALL_STORES } from '../../lib/db/constants.js';
import {
  StoreRowValidationError,
  normalizeStoreRowOperations,
} from '../../lib/server/store-row-sync.js';

const upsert = (storeName, data) => ({
  operations: [{ type: 'upsert', storeName, recordKey: '1', data }],
});

describe('store별 레코드 형식 검증', () => {
  test('정상 레코드는 통과하고, 규칙에 없는 store·필드는 그대로 둔다', () => {
    expect(
      validateStoreRecord('menu_master', {
        id: 1,
        menuCode: 'P-OR-001-L',
        menuName: '불고기',
        price: 21000,
        size: null,
        extraField: { anything: true },
      })
    ).toBeNull();
    expect(validateStoreRecord('settings', { whatever: 1 })).toBeNull();
    expect(validateStoreRecord('모르는_store', 'x')).toBeNull();
  });

  test('필수 필드가 없거나 비어 있으면 위반', () => {
    expect(validateStoreRecord('menu_master', { menuName: '불고기' })).toContain(
      'menu_master.menuCode: 필수 필드가 없습니다'
    );
    expect(validateStoreRecord('menu_master', { menuCode: '  ', menuName: '불고기' })).toContain(
      '비어 있으면 안 됩니다'
    );
    expect(validateStoreRecord('menu_recipes', { menuCode: 'A', components: 'x' })).toContain(
      'menu_recipes.components: array'
    );
  });

  test('타입이 어긋나면 위반 — 숫자 자리의 NaN·문자열, null 허용 여부', () => {
    expect(validateStoreRecord('sales_rows', row({ quantity: '5' }))).toContain('quantity: number');
    expect(validateStoreRecord('sales_rows', row({ quantity: NaN }))).toContain('quantity: number');
    expect(validateStoreRecord('cost_selling_prices', { menuCode: 'A', price: null })).toBeNull();
    expect(validateStoreRecord('cost_selling_prices', { menuCode: 'A', price: '1000' })).toContain(
      'price: number 또는 null'
    );
    expect(validateStoreRecord('sample_records', { photos: {} })).toContain('photos: array');
  });

  test('메시지에는 필드 이름·타입만 담고 값은 담지 않는다', () => {
    const message = validateStoreRecord('menu_master', {
      menuCode: 'SECRET-CODE',
      menuName: '불고기',
      price: 'SECRET-PRICE',
    });
    expect(message).not.toContain('SECRET');
  });

  test('규칙이 있는 store는 모두 실제 store 목록에 있다', () => {
    const known = new Set(ALL_STORES);
    expect(Object.keys(STORE_SCHEMAS).filter(name => !known.has(name))).toEqual([]);
  });

  test('서버 저장 요청이 형식이 어긋난 행이면 영구 거절(StoreRowValidationError)한다', () => {
    expect(() =>
      normalizeStoreRowOperations(upsert('menu_master', { menuName: '불고기' }))
    ).toThrow(StoreRowValidationError);
    expect(() =>
      normalizeStoreRowOperations(upsert('menu_master', { menuName: '불고기' }))
    ).toThrow(/Operation 0 invalid record: menu_master\.menuCode/);
    const [ok] = normalizeStoreRowOperations(
      upsert('menu_master', { id: 1, menuCode: 'A', menuName: '불고기' })
    );
    expect(ok).toMatchObject({ storeName: 'menu_master', recordKey: '1' });
  });
});

function row(overrides = {}) {
  return {
    fileId: 1,
    year: 2026,
    month: 11,
    quantity: 3,
    rawMenuName: '불고기',
    status: 'classified',
    ...overrides,
  };
}
