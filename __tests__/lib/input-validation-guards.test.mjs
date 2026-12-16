import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

import {
  checkMenuPriceItems,
  findMenuPriceExistingConflicts,
  parseMenuPriceRows,
} from '../../lib/cost/menu-price/parse.js';
import { MENU_PRICE_CATEGORIES } from '../../lib/cost/menu-price/template.js';
import {
  findRecordValueIssues,
  validatePlatformFeeConfig,
  validateStoreRecord,
  validateStoreRecordValues,
} from '../../lib/db/store-schemas.js';
import {
  StoreRowValidationError,
  normalizeStoreRowOperations,
} from '../../lib/server/store-row-sync.js';
import { findRestoreValueIssues } from '../../lib/backup/store-schema.js';
import { restoreLocalStorage } from '../../lib/backup/local-storage-keys.js';
import {
  SettingsValidationError,
  normalizeSettingsPayload,
} from '../../lib/server/browser-settings.js';
import {
  cleanPlatformsForSave,
  platformSettingsErrors,
} from '../../components/cost/margin/platform-settings/platformSettingsState.js';
import { applyDiscount, calcNetRevenue, calcPlatformMargin } from '../../lib/cost/margin/calc.js';
import {
  BASE_QTY_SYNC_BLOCKED_REASON,
  applySyncPlan,
  buildSyncPlan,
} from '../../lib/cost/sync-base-quantity.js';

const HEADERS = ['메뉴코드', '분류', '메뉴명', '규격', '판매가'];
const row = (code, category, name, size, price) => ({
  메뉴코드: code,
  분류: category,
  메뉴명: name,
  규격: size,
  판매가: price,
});
const parse = rows => parseMenuPriceRows(HEADERS, rows);
const reasons = result => result.failed.map(f => [f.rowIndex, f.reason, f.raw]);

describe('판매가 엑셀 업로드 검증', () => {
  test('메뉴코드는 앞뒤 공백 제거 + 대문자로 정규화한다', () => {
    const result = parse([row('  p-or-005-l ', '피자/오리지널', '슈퍼콤비', 'l', '26,900')]);
    expect(result.failed).toEqual([]);
    expect(result.success[0]).toMatchObject({ menuCode: 'P-OR-005-L', size: 'L', price: 26900 });
  });

  test('정규화 뒤 같은 코드가 되면 중복으로 막는다 (행 번호·원본값 표시)', () => {
    const result = parse([
      row('P-OR-005-L', '피자/오리지널', '슈퍼콤비', 'L', '26900'),
      row(' p-or-005-l', '피자/오리지널', '다른 피자', 'L', '20000'),
    ]);
    expect(reasons(result)).toEqual([[2, '메뉴코드 중복 (1행과 같음)', 'P-OR-005-L']]);
  });

  test('분류 누락·미등록 분류는 빈값/기타로 바꾸지 않고 오류', () => {
    const result = parse([
      row('S-CHK-001', '', '치킨', '단일', '7000'),
      row('S-CHK-002', '사이드메뉴', '치킨2', '단일', '7000'),
    ]);
    expect(reasons(result)).toEqual([
      [1, '분류 누락', ''],
      [2, '등록되지 않은 분류', '사이드메뉴'],
    ]);
    expect(result.success).toEqual([]);
  });

  test.each([
    ['문자', 'abc', '판매가 인식 실패'],
    ['지수 표기', '1e3', '판매가 인식 실패'],
    ['Infinity', 'Infinity', '판매가 인식 실패'],
    ['빈칸', '', '판매가 인식 실패'],
    ['음수', '-500', '판매가가 0보다 작음'],
    ['소수', '1000.5', '판매가는 원 단위 정수여야 함'],
  ])('판매가 %s 은(는) 오류', (_label, price, reason) => {
    const result = parse([row('S-CHK-001', '사이드', '치킨', '단일', price)]);
    expect(reasons(result)).toEqual([[1, reason, price]]);
  });

  test('경계값: 0원과 큰 정수는 통과', () => {
    const result = parse([
      row('T-ETC-001', '추가토핑', '무료토핑', '단일', '0'),
      row('SET-FAM-001-L', '세트박스', '패밀리', 'L', '999,999,999'),
    ]);
    expect(result.failed).toEqual([]);
    expect(result.success.map(item => item.price)).toEqual([0, 999999999]);
  });

  test('메뉴코드와 분류·규격 불일치, 피자 코드 사이즈 누락은 오류', () => {
    const result = parse([
      row('P-OR-001-L', '피자/프리미엄', 'A', 'L', '1000'),
      row('P-OR-002-L', '피자/오리지널', 'B', 'R', '1000'),
      row('P-OR-003', '피자/오리지널', 'C', 'L', '1000'),
      row('S-SNK-001', '사이드', '감자', 'L', '1000'),
    ]);
    expect(result.failed.map(f => f.reason)).toEqual([
      '메뉴코드와 분류 불일치 (코드 기준 분류: 피자/오리지널)',
      '메뉴코드와 규격 불일치 (코드 규격: L)',
      '피자 메뉴코드는 -L 또는 -R로 끝나야 함',
    ]);
    // 실데이터에 있는 '사이드 L 규격 + 사이즈 없는 코드'는 허용
    expect(result.success.map(item => item.menuCode)).toEqual(['S-SNK-001']);
  });

  test('같은 메뉴명·규격 두 행은 오류(코드 자동 발급으로 메뉴가 둘이 되는 것 방지)', () => {
    const result = parse([
      row('', '사이드', '치킨', '단일', '7000'),
      row('', '사이드', ' 치킨 ', '단일', '8000'),
    ]);
    expect(result.failed.map(f => f.reason)).toEqual(['같은 메뉴명·규격 중복 (1행과 같음)']);
  });

  test('기존 데이터와 충돌: 코드는 같은데 메뉴명·분류·규격이 다르거나, 코드 없이 기존 메뉴와 같음', () => {
    const master = [
      { menuCode: 'P-OR-001-L', menuName: '불고기', category: '피자/오리지널', size: 'L' },
      { menuCode: 'S-CHK-001', menuName: '치킨', category: '사이드', size: null },
    ];
    const items = [
      {
        rowIndex: 1,
        menuCode: 'P-OR-001-L',
        menuName: '불고기2',
        category: '피자/오리지널',
        size: 'L',
      },
      { rowIndex: 2, menuCode: '', menuName: '치킨', category: '사이드', size: '단일' },
      { rowIndex: 3, menuCode: 'S-CHK-001', menuName: '치킨', category: '사이드', size: '단일' },
    ];
    expect(findMenuPriceExistingConflicts(items, master, []).map(f => f.rowIndex)).toEqual([1, 2]);
  });

  test('행 검사는 분류 프리셋이 없는 브랜드에서도 필수값·가격은 막는다', () => {
    const failed = checkMenuPriceItems(
      [{ menuCode: 'X', menuName: '가', category: '자유분류', size: '중', price: -1 }],
      { presetCats: [] }
    );
    expect(failed.map(f => f.reason)).toEqual(['판매가가 0보다 작음']);
    expect(MENU_PRICE_CATEGORIES.length).toBeGreaterThan(0);
  });
});

describe('서버·브라우저 저장 값 규칙', () => {
  test.each([
    ['cost_selling_prices', { menuCode: 'A', price: -1 }],
    ['cost_selling_prices', { menuCode: 'A', price: NaN }],
    ['cost_selling_prices', { menuCode: 'A', price: Infinity }],
    ['menu_master', { menuCode: 'A', menuName: '가', price: -100 }],
    ['cost_ingredients', { baseQuantity: 0 }],
    ['cost_ingredients', { baseQuantity: -5 }],
    ['cost_ingredients', { priceOverride: -1 }],
    ['price_rows', { productCode: 'A', fileId: 1, price: -1 }],
    ['price_rows', { productCode: 'A', fileId: 1, priceWithTax: Infinity }],
    ['rnd_corporate_card_entries', { amount: 'abc' }],
    ['promo_records', { title: '  ' }],
    ['promo_records', { title: '행사', kind: '할인' }],
    ['promo_records', { title: '행사', startDate: '2026-02-01', endDate: '2026-01-01' }],
    ['promo_records', { title: '행사', endDate: '2026-01-01' }],
    [
      'cost_platform_fees',
      { id: 'config', platforms: [{ id: 'a', fees: [{ id: 'f', type: 'pct', value: -1 }] }] },
    ],
  ])('%s %j 는 거절', (storeName, data) => {
    expect(validateStoreRecord(storeName, data)).not.toBeNull();
  });

  test.each([
    ['cost_selling_prices', { menuCode: 'A', price: 0 }],
    ['cost_selling_prices', { menuCode: 'A', price: null }],
    ['cost_ingredients', { baseQuantity: null, priceOverride: 0 }],
    ['cost_ingredients', { baseQuantity: 0.5 }],
    ['rnd_corporate_card_entries', { amount: -12000, vat: 0 }],
    ['promo_records', { title: '행사', kind: '기타', startDate: '2026-01-01', endDate: '' }],
  ])('%s %j 는 통과(경계값)', (storeName, data) => {
    expect(validateStoreRecord(storeName, data)).toBeNull();
  });

  test('서버 저장 요청(직접 API)도 같은 규칙으로 영구 거절', () => {
    const op = data => ({
      operations: [{ type: 'upsert', storeName: 'cost_platform_fees', recordKey: 'config', data }],
    });
    expect(() =>
      normalizeStoreRowOperations(
        op({
          id: 'config',
          platforms: [{ id: 'b', fees: [{ id: 'f', type: 'fixed', value: -3000 }] }],
        })
      )
    ).toThrow(StoreRowValidationError);
  });

  test('플랫폼 수수료: 음수·NaN·100% 초과·음수 사이즈 금액 거절, 0과 100은 통과', () => {
    const fee = f => [{ id: 'p', fees: [{ id: 'f', ...f }] }];
    expect(validatePlatformFeeConfig(fee({ type: 'pct', value: -0.1 }))).toContain('음수');
    expect(validatePlatformFeeConfig(fee({ type: 'pct', value: NaN }))).toContain('숫자');
    expect(validatePlatformFeeConfig(fee({ type: 'pct', value: '7.5' }))).toContain('숫자');
    expect(validatePlatformFeeConfig(fee({ type: 'pct', value: 100.1 }))).toContain('100%');
    expect(
      validatePlatformFeeConfig(fee({ type: 'fixed', value: 0, sizeOverrides: { L: -1 } }))
    ).toContain('음수');
    expect(validatePlatformFeeConfig(fee({ type: 'pct', value: 100 }))).toBeNull();
    expect(
      validatePlatformFeeConfig(fee({ type: 'fixed', value: 0, sizeOverrides: { L: 7000, R: 0 } }))
    ).toBeNull();
  });
});

describe('백업 복원·설정 동기화는 값 검사를 건너뛰지 못한다', () => {
  test('복원 파일의 값 오류를 store·필드별로 세고 플랫폼 수수료 localStorage도 본다', () => {
    const issues = findRestoreValueIssues({
      stores: {
        cost_selling_prices: [
          { menuCode: 'A', price: -1 },
          { menuCode: 'B', price: 1000 },
        ],
        cost_ingredients: [{ baseQuantity: 0 }],
        menu_master: [{ menuName: '' }],
      },
      localStorage: {
        'v3:cost-platforms': JSON.stringify([
          { id: 'x', fees: [{ id: 'f', type: 'pct', value: -5 }] },
        ]),
        'v3:cost-platforms__pizza': 'not-json',
      },
    });
    expect(issues).toEqual([
      { store: 'cost_selling_prices', field: 'price', rows: 1 },
      { store: 'cost_ingredients', field: 'baseQuantity', rows: 1 },
      { store: 'localStorage', field: 'v3:cost-platforms', rows: 1 },
      { store: 'localStorage', field: 'v3:cost-platforms__pizza', rows: 1 },
    ]);
    // 옛 형식 차이(필수값 누락)는 값 규칙이 아니라 복원을 막지 않는다
    expect(validateStoreRecordValues('menu_master', { menuName: '' })).toBeNull();
    expect(findRecordValueIssues({ menu_master: [{ menuName: '' }] })).toEqual([]);
  });

  test('복원 경로가 값 검사로 차단한다(구조)', () => {
    const backup = readFileSync('lib/db/backup.js', 'utf8');
    expect(backup).toContain('findRestoreValueIssues(');
    expect(backup).toContain("store: '__invalid_values__'");
  });

  test('restoreLocalStorage는 잘못된 플랫폼 수수료 값을 쓰지 않고 오류로 알린다', () => {
    const store = {};
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        get length() {
          return Object.keys(store).length;
        },
        key: index => Object.keys(store)[index] ?? null,
        getItem: key => (key in store ? store[key] : null),
        setItem: (key, value) => {
          store[key] = value;
        },
        removeItem: key => delete store[key],
      },
    });
    const errors = [];
    restoreLocalStorage(
      {
        'v3:cost-platforms': JSON.stringify([
          { id: 'x', fees: [{ id: 'f', type: 'fixed', value: -3000 }] },
        ]),
      },
      undefined,
      { onError: e => errors.push(e) }
    );
    expect(store['v3:cost-platforms']).toBeUndefined();
    expect(errors).toEqual([
      expect.objectContaining({ key: 'v3:cost-platforms', error: expect.stringContaining('음수') }),
    ]);
    delete globalThis.localStorage;
  });

  test('서버 설정 저장(/api/db/settings)도 음수 수수료를 거절', () => {
    expect(() =>
      normalizeSettingsPayload({
        values: {
          'v3:cost-platforms': JSON.stringify([
            { id: 'x', fees: [{ id: 'f', type: 'pct', value: -1 }] },
          ]),
        },
      })
    ).toThrow(SettingsValidationError);
  });
});

describe('플랫폼 수수료 화면 저장 검사와 마진 계산 독립 검증', () => {
  const plats = fees => [{ id: 'p', name: '배민', fees }];

  test('음수·문자·빈값(이름 있음)·100% 초과는 저장 전에 막는다', () => {
    expect(
      platformSettingsErrors(
        plats([
          { id: 'a', label: '수수료', type: 'pct', value: '-5' },
          { id: 'b', label: '배달비', type: 'fixed', value: 'abc' },
          { id: 'c', label: '광고비', type: 'fixed', value: '' },
          { id: 'd', label: '중개', type: 'pct', value: '150' },
          { id: 'e', label: '할인', type: 'fixed', value: '0', sizeOverrides: { L: '-1' } },
          { id: 'f', label: '', type: 'fixed', value: '-3000' },
        ])
      )
    ).toEqual([
      '배민 · 수수료: 음수는 입력할 수 없습니다',
      '배민 · 배달비: 숫자가 아닙니다',
      '배민 · 광고비: 값을 입력해주세요',
      '배민 · 중개: 100%를 넘을 수 없습니다',
      '배민 · 할인 L: 음수는 입력할 수 없습니다',
      '배민 · 이름 없는 항목: 음수는 입력할 수 없습니다',
    ]);
  });

  test('사이즈별 0원은 "공통"으로 바뀌지 않고 0원으로 저장된다', () => {
    const [p] = cleanPlatformsForSave(
      plats([{ id: 'a', label: '배달비', type: 'fixed', value: '3000', sizeOverrides: { L: '0' } }])
    );
    expect(p.fees[0]).toEqual({
      id: 'a',
      label: '배달비',
      type: 'fixed',
      value: 3000,
      sizeOverrides: { L: 0 },
    });
    expect(calcNetRevenue(20000, p.fees, 'L')).toBe(20000);
    expect(calcNetRevenue(20000, p.fees, 'R')).toBe(17000);
  });

  test('수령액·원가율을 앱 함수 없이 독립 계산해 비교 (% 입력은 7.8 = 7.8%)', () => {
    const fees = [
      { type: 'pct', value: 7.8 },
      { type: 'pct', value: 3 },
      { type: 'pct', value: 2 },
      { type: 'fixed', value: 3400 },
    ];
    for (const [price, cost] of [
      [26900, 7000],
      [20900, 5200],
      [6900, 2100],
    ]) {
      const pctTotal = 7.8 + 3 + 2;
      const expectedNet = price - (price * pctTotal) / 100 - 3400;
      const expectedRate = (cost / expectedNet) * 100;
      const net = calcNetRevenue(applyDiscount(price, null), fees);
      expect(net).toBeCloseTo(expectedNet, 6);
      expect(calcPlatformMargin(cost, net)).toBeCloseTo(expectedRate, 6);
      expect(100 - calcPlatformMargin(cost, net)).toBeCloseTo(100 - expectedRate, 6);
    }
  });

  test('재현: 음수 수수료가 저장되면 수령액이 판매가보다 커졌다(이제 저장 단계에서 막힘)', () => {
    expect(calcNetRevenue(20000, [{ type: 'pct', value: -10 }])).toBe(22000);
    expect(
      validatePlatformFeeConfig([{ id: 'p', fees: [{ id: 'f', type: 'pct', value: -10 }] }])
    ).not.toBeNull();
  });
});

describe('기준수량 동기화', () => {
  const cheddar = {
    id: 7,
    productCode: 'CC314688',
    ingredientName: '체다큐브치즈',
    baseQuantity: 500,
    baseUnitType: '개',
  };

  test('체다큐브치즈 CC314688 (1kg/PK, 500개) — 수량 0이면 건너뛰고, 수량이 있어도 바꾸지 않는다', () => {
    const zero = buildSyncPlan(
      [{ productCode: 'CC314688', quantity: 0, salesUnit: 'PK' }],
      [cheddar]
    );
    expect(zero.changes).toEqual([]);
    const ordered = buildSyncPlan(
      [{ productCode: 'CC314688', quantity: 3, salesUnit: 'PK' }],
      [cheddar]
    );
    expect(ordered.changes).toEqual([]);
    expect(ordered.protectedCount).toBe(1);
  });

  test('주문수량 열을 기준수량으로 쓰는 적용은 막혀 있다', async () => {
    await expect(applySyncPlan([{ id: 7, newQty: 3, unit: '개' }])).rejects.toThrow(
      BASE_QTY_SYNC_BLOCKED_REASON
    );
  });

  test('대소문자·공백만 다른 같은 코드, 같은 값은 한 번만 반영 계획에 넣는다', () => {
    const plan = buildSyncPlan(
      [
        { productCode: 'a001', quantity: 2, salesUnit: 'kg', price: 1000 },
        { productCode: ' A001 ', quantity: 2, salesUnit: 'kg', price: 1000 },
      ],
      [
        {
          id: 1,
          productCode: 'A001',
          ingredientName: '모짜',
          baseQuantity: 1000,
          baseUnitType: 'g',
        },
      ]
    );
    expect(plan.changes).toHaveLength(1);
    expect(plan.conflicts).toEqual([]);
  });

  test('같은 코드에 수량·단가가 다르면 마지막 행으로 덮지 않고 충돌(행 번호·값)로 남긴다', () => {
    const plan = buildSyncPlan(
      [
        { productCode: 'A001', quantity: 2, salesUnit: 'kg', price: 1000 },
        { productCode: 'B001', quantity: 1, salesUnit: 'kg', price: 500 },
        { productCode: 'a001', quantity: 2, salesUnit: 'kg', price: 1200 },
      ],
      [
        {
          id: 1,
          productCode: 'A001',
          ingredientName: '모짜',
          baseQuantity: 1000,
          baseUnitType: 'g',
        },
      ]
    );
    expect(plan.changes).toEqual([]);
    expect(plan.conflicts).toEqual([
      expect.objectContaining({
        productCode: 'A001',
        rows: [
          expect.objectContaining({ rowNumber: 1, quantity: 2, price: 1000 }),
          expect.objectContaining({ rowNumber: 3, quantity: 2, price: 1200 }),
        ],
      }),
    ]);
  });

  test('식자재 관리에 같은 제품코드가 둘이면 충돌로 남긴다', () => {
    const plan = buildSyncPlan(
      [{ productCode: 'A001', quantity: 2, salesUnit: 'kg' }],
      [
        { id: 1, productCode: 'A001', baseQuantity: 1000, baseUnitType: 'g' },
        { id: 2, productCode: 'a001 ', baseQuantity: 1000, baseUnitType: 'g' },
      ]
    );
    expect(plan.changes).toEqual([]);
    expect(plan.conflicts[0].duplicateIngredients).toBe(true);
  });
});

describe('판매량(sales_rows.quantity) 정수·음수 분류', () => {
  test('저장 규칙: 0 이상 정수만, 음수는 반품·취소로 분류된 행만', async () => {
    const base = {
      fileId: 1,
      year: 2026,
      month: 1,
      rawMenuName: '불고기',
      status: 'classified',
    };
    expect(validateStoreRecord('sales_rows', { ...base, quantity: 0 })).toBeNull();
    expect(validateStoreRecord('sales_rows', { ...base, quantity: 1.5 })).toContain('정수');
    expect(validateStoreRecord('sales_rows', { ...base, quantity: -2 })).toContain('반품·취소');
    expect(
      validateStoreRecord('sales_rows', { ...base, quantity: -2, returnRow: true })
    ).toBeNull();
    expect(
      findRecordValueIssues({
        sales_rows: [
          { ...base, quantity: -1 },
          { ...base, quantity: 3 },
        ],
      })
    ).toEqual([{ store: 'sales_rows', field: 'quantity', rows: 1 }]);
  });

  test('업로드: 음수 행은 반품·취소로 표시해 막고 총·반품·순 판매량을 따로 센다', async () => {
    const { parseAndValidateRows } = await import('../../lib/sales/parse-rows.js');
    const result = parseAndValidateRows(
      [
        ['불고기', '5'],
        ['불고기', '-2'],
        ['콤비', '1.5'],
        ['콤비', '3'],
      ],
      0,
      1
    );
    expect(result.validRows.map(r => r.quantity)).toEqual([5, 3]);
    expect(result.invalidRows.map(r => [r.originalIndex, r.returnRow === true])).toEqual([
      [3, true],
      [4, false],
    ]);
    expect(result.quantitySummary).toEqual({
      grossQuantity: 8,
      returnQuantity: 2,
      netQuantity: 6,
    });
  });
});
