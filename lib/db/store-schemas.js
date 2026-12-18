/**
 * lib/db/store-schemas.js — store별 레코드 형식 규칙 (서버·클라이언트 공용, 순수 함수)
 *
 * 서버가 받는 저장 요청(`/api/db/store-rows`)이 "객체이기만 하면" 통과해, 잘못된 클라이언트나
 * 깨진 백업이 필수 필드가 없는 행을 넣으면 서버 사본과 다른 PC에서 불러오는 데이터가 망가진다.
 * 그래서 코드가 그 필드를 전제로 쓰는 store부터 필수 필드와 타입을 검사한다.
 *
 * 원칙
 * - 규칙은 "실제 운영 데이터 전부가 이미 지키고 있고, 어기면 화면이 깨지는 것"만 넣는다.
 *   (새 규칙을 넣을 때는 서버 사본 전체를 한 번 검사해 위반 0건인지 확인한다 — 위반 행은 동기화가
 *   영구 거절되어 서버에 올라가지 않는다.)
 * - 규칙에 없는 필드는 그대로 둔다(보존). 규칙이 없는 store는 검사하지 않는다.
 * - 한 행에서 첫 위반만 알려 준다. 값이 아닌 필드 이름과 타입만 메시지에 담아 데이터가 로그에 새지 않게 한다.
 *
 * 타입: 'string' | 'text'(공백만 있으면 안 되는 문자열) | 'number'(유한수) | 'boolean' | 'array'
 *       | 'finite'(유한수, 음수 허용) | 'nonneg'(0 이상 유한수) | 'positive'(0보다 큰 유한수)
 *       뒤에 '?'를 붙이면 null도 허용한다.
 */

/** 스키마 규칙 버전 — 규칙을 바꿀 때 올린다(오류 메시지·점검 출력에 쓴다). */
export const STORE_SCHEMA_VERSION = 2;

/** @type {Record<string, { required?: Record<string, string>, optional?: Record<string, string> }>} */
export const STORE_SCHEMAS = {
  // ── 메뉴 / 원가 ──
  menu_master: {
    required: { menuCode: 'text', menuName: 'text' },
    optional: {
      price: 'nonneg?',
      size: 'string?',
      status: 'string',
      category: 'string',
      subCategory: 'string',
      displayOrder: 'number',
      hidden: 'boolean',
      nutritionExempt: 'boolean',
    },
  },
  menu_recipes: {
    required: { menuCode: 'text', components: 'array' },
    optional: { size: 'string', selectedRecipeGroupIds: 'array' },
  },
  menu_recipe_versions: {
    required: { menuCode: 'text', components: 'array' },
    optional: { totalCost: 'number?', costRate: 'number?', sellingPrice: 'number?' },
  },
  cost_selling_prices: {
    required: { menuCode: 'text' },
    optional: { menuName: 'string', size: 'string', price: 'nonneg?' },
  },
  cost_ingredients: {
    optional: {
      ingredientName: 'string',
      productCode: 'string?',
      category: 'string',
      tags: 'array',
      allergens: 'array',
      priceOverride: 'nonneg?',
      baseQuantity: 'positive?',
      discontinued: 'boolean',
      excluded: 'boolean',
      freeProvided: 'boolean',
    },
  },
  cost_edge_dough: { required: { edgeCode: 'string', components: 'array' } },
  cost_recipe_groups: { required: { name: 'string', ingredients: 'array' } },
  cost_suppliers: { required: { name: 'string' } },
  cost_platform_fees: { optional: { platforms: 'array' }, validate: validatePlatformFeeRecord },

  // ── 판매량 / 출고량 / 가격 ──
  sales_files: { required: { fileName: 'string', year: 'number', month: 'number' } },
  sales_rows: {
    required: {
      fileId: 'number',
      year: 'number',
      month: 'number',
      quantity: 'number',
      rawMenuName: 'string',
      status: 'string',
    },
    validate: validateSalesQuantity,
  },
  shipment_files: { required: { fileName: 'string', year: 'number', month: 'number' } },
  shipment_rows: {
    required: { fileId: 'number', year: 'number', month: 'number', productName: 'string' },
    optional: { quantity: 'number', amount: 'number' },
  },
  price_files: { required: { fileName: 'string' } },
  price_rows: {
    required: { productCode: 'string', fileId: 'number' },
    optional: { price: 'nonneg', priceWithTax: 'nonneg' },
  },
  ref_discontinued: { required: { menuName: 'text' } },
  ref_excluded: { required: { menuName: 'text' } },
  ref_registered_overrides: { required: { menuName: 'text' } },
  ref_sales_aliases: { required: { rawName: 'string', mappedName: 'string' } },
  ref_shipment_products: { required: { productCode: 'string' } },

  // ── 노트 / 일정 / 작업일지 ──
  menu_dev_notes: { optional: { title: 'string', status: 'string', photos: 'array' } },
  sample_records: {
    optional: { photos: 'array', linkedProducts: 'array', sampleNames: 'array', rating: 'number' },
  },
  market_research: { optional: { title: 'string', photos: 'array' } },
  promo_records: {
    required: { title: 'text' },
    optional: {
      photos: 'array',
      files: 'array',
      kind: 'string',
      startDate: 'string',
      endDate: 'string',
    },
    validate: validatePromoRecord,
  },
  note_photos: {
    required: { ownerStore: 'string', data: 'string' },
    optional: { name: 'string', createdAt: 'string' },
  },
  ingredient_photos: {
    required: { data: 'string' },
    optional: { name: 'string', createdAt: 'string' },
  },
  note_schedules: { required: { date: 'string', title: 'string' } },
  work_log: { required: { type: 'string', summary: 'string', date: 'string' } },
  upload_log: { required: { module: 'string' } },

  // ── 연구개발 (서버로 보내지 않는 민감 store — 브라우저 저장·복원만 검사) ──
  rnd_corporate_card_entries: { optional: { amount: 'finite?', vat: 'finite?' } },

  // ── 아카이브 ──
  archive_documents: {
    required: { title: 'string', fileName: 'string', dataUrl: 'string' },
    optional: { sizeBytes: 'number', kind: 'string', docDate: 'string' },
  },
  archive_channel_info: {
    required: { group: 'string', name: 'string' },
    optional: { phone: 'string', fees: 'string', displayOrder: 'number' },
  },
  archive_pizza_sizes: {
    required: { brandName: 'string' },
    optional: { displayOrder: 'number' },
  },
  archive_price_menus: {
    required: { seriesKey: 'string', groupName: 'string', menuName: 'string' },
    optional: { displayOrder: 'number', isBase: 'boolean' },
  },
  archive_price_points: {
    required: {
      seriesKey: 'string',
      menuId: 'string',
      effectiveMonth: 'string',
      size: 'string',
      price: 'number',
    },
  },

  // ── 영양성분 ──
  nutrition_menu_ref: { required: { menuCode: 'text' } },
  nutrition_raw_values: { required: { menuCode: 'text' } },
  nutrition_topping_master: { required: { toppingName: 'string' } },
  nutrition_edge_master: { required: { edgeCode: 'string' } },
  nutrition_set_composition: { required: { setCode: 'string', slots: 'array' } },
};

const VALUE_TYPE_LABELS = { finite: '유한수', nonneg: '0 이상', positive: '0보다 커야 함' };

function baseType(type) {
  return type.endsWith('?') ? type.slice(0, -1) : type;
}

function typeLabel(type) {
  const base = baseType(type);
  return base === 'text' || base === 'string'
    ? 'string'
    : VALUE_TYPE_LABELS[base]
      ? 'number'
      : base;
}

function rangeNote(type) {
  const label = VALUE_TYPE_LABELS[baseType(type)];
  return label ? `(${label})` : '';
}

function optionalViolation(storeName, field, type) {
  return `${storeName}.${field}: ${typeLabel(type)}${
    type.endsWith('?') ? ' 또는 null' : ''
  } 형식이어야 합니다${rangeNote(type)}`;
}

function isValueType(type) {
  return Boolean(VALUE_TYPE_LABELS[baseType(type)]);
}

const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);

function feeAmountViolation(value, where) {
  if (!isFiniteNumber(value)) return `${where}: 숫자여야 합니다`;
  if (value < 0) return `${where}: 음수는 저장할 수 없습니다`;
  return null;
}

/**
 * 플랫폼 수수료 설정(배열) 검사 — 화면 저장·IndexedDB·서버·백업 복원·설정 동기화가 같이 쓴다.
 * 수수료는 판매가에서 빼는 비용이라 음수(= 수령액 증가)는 받지 않는다. % 항목은 0~100.
 * @param {unknown} platforms
 * @returns {string|null} 첫 위반 설명 또는 null
 */
export function validatePlatformFeeConfig(platforms) {
  if (!Array.isArray(platforms)) return '플랫폼 목록은 배열이어야 합니다';
  for (let p = 0; p < platforms.length; p++) {
    const platform = platforms[p];
    if (!platform || typeof platform !== 'object' || Array.isArray(platform)) {
      return `플랫폼 ${p + 1}: 객체여야 합니다`;
    }
    if (platform.fees === undefined) continue;
    if (!Array.isArray(platform.fees)) return `플랫폼 ${p + 1}.fees: 배열이어야 합니다`;
    for (let f = 0; f < platform.fees.length; f++) {
      const fee = platform.fees[f];
      const where = `플랫폼 ${p + 1} 수수료 ${f + 1}`;
      if (!fee || typeof fee !== 'object' || Array.isArray(fee)) return `${where}: 객체여야 합니다`;
      if (fee.type !== 'pct' && fee.type !== 'fixed') return `${where}: 종류는 pct 또는 fixed`;
      const valueViolation = feeAmountViolation(fee.value, `${where} 값`);
      if (valueViolation) return valueViolation;
      if (fee.type === 'pct' && fee.value > 100) return `${where} 값: 100%를 넘을 수 없습니다`;
      if (fee.sizeOverrides === undefined) continue;
      if (fee.type !== 'fixed')
        return `${where}: 사이즈별 금액은 원(fixed) 항목에만 둘 수 있습니다`;
      if (
        !fee.sizeOverrides ||
        typeof fee.sizeOverrides !== 'object' ||
        Array.isArray(fee.sizeOverrides)
      ) {
        return `${where} 사이즈별 금액: 객체여야 합니다`;
      }
      for (const [size, amount] of Object.entries(fee.sizeOverrides)) {
        const violation = feeAmountViolation(amount, `${where} ${size} 금액`);
        if (violation) return violation;
      }
    }
  }
  return null;
}

/** 판매량은 0 이상 정수. 음수는 원본 매출 파일의 반품·취소 행(returnRow: true)으로 분류된 경우만 */
function validateSalesQuantity(data) {
  const qty = data.quantity;
  if (!Number.isSafeInteger(qty)) return 'sales_rows.quantity: 정수여야 합니다';
  if (qty < 0 && data.returnRow !== true) {
    return 'sales_rows.quantity: 음수는 반품·취소로 분류된 행만 허용합니다';
  }
  return null;
}

const PROMO_KIND_VALUES = ['프로모션', '행사', '기타'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validatePromoRecord(data) {
  if (data.kind !== undefined && !PROMO_KIND_VALUES.includes(data.kind)) {
    return 'promo_records.kind: 프로모션·행사·기타 중 하나여야 합니다';
  }
  const start = typeof data.startDate === 'string' ? data.startDate.trim() : '';
  const end = typeof data.endDate === 'string' ? data.endDate.trim() : '';
  if ((start && !DATE_RE.test(start)) || (end && !DATE_RE.test(end))) {
    return 'promo_records.period: 날짜는 YYYY-MM-DD 형식이어야 합니다';
  }
  if (end && !start) return 'promo_records.period: 종료일만 있고 시작일이 없습니다';
  if (start && end && end < start) return 'promo_records.period: 종료일이 시작일보다 빠릅니다';
  return null;
}

function validatePlatformFeeRecord(data) {
  if (data.platforms === undefined) return null;
  const violation = validatePlatformFeeConfig(data.platforms);
  return violation ? `cost_platform_fees.platforms: ${violation}` : null;
}

function matchesType(value, type) {
  const nullable = type.endsWith('?');
  const base = nullable ? type.slice(0, -1) : type;
  if (value === null) return nullable;
  switch (base) {
    case 'string':
      return typeof value === 'string';
    case 'text':
      return typeof value === 'string' && value.trim() !== '';
    case 'number':
      return isFiniteNumber(value);
    case 'finite':
      return isFiniteNumber(value);
    case 'nonneg':
      return isFiniteNumber(value) && value >= 0;
    case 'positive':
      return isFiniteNumber(value) && value > 0;
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    default:
      return true;
  }
}

/**
 * 레코드 한 건이 그 store의 규칙에 맞는지 검사한다.
 * @param {string} storeName
 * @param {unknown} data
 * @returns {string|null} 위반 설명(첫 건) 또는 null(통과·규칙 없음)
 */
export function validateStoreRecord(storeName, data) {
  const schema = STORE_SCHEMAS[storeName];
  if (!schema) return null;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return `${storeName}: 레코드는 객체여야 합니다`;
  }

  for (const [field, type] of Object.entries(schema.required || {})) {
    if (data[field] === undefined) return `${storeName}.${field}: 필수 필드가 없습니다`;
    if (!matchesType(data[field], type)) {
      return `${storeName}.${field}: ${typeLabel(type)} 형식이어야 합니다${
        type === 'text' ? '(비어 있으면 안 됩니다)' : ''
      }`;
    }
  }
  for (const [field, type] of Object.entries(schema.optional || {})) {
    if (data[field] === undefined) continue;
    if (!matchesType(data[field], type)) return optionalViolation(storeName, field, type);
  }
  return schema.validate ? schema.validate(data) : null;
}

/**
 * 값 규칙(음수·NaN·Infinity·0 기준수량, 플랫폼 수수료)만 검사한다. 백업 복원은 옛 형식 차이는
 * 허용하지만 이 값들은 원가·마진 계산을 바로 틀어지게 하므로 막는다.
 * @returns {string|null}
 */
export function validateStoreRecordValues(storeName, data) {
  const schema = STORE_SCHEMAS[storeName];
  if (!schema || data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const fields = { ...(schema.required || {}), ...(schema.optional || {}) };
  for (const [field, type] of Object.entries(fields)) {
    if (!isValueType(type) || data[field] === undefined) continue;
    if (!matchesType(data[field], type)) return optionalViolation(storeName, field, type);
  }
  return schema.validate ? schema.validate(data) : null;
}

/**
 * 백업 stores 전체의 값 규칙 위반을 store·필드별 행 수로 묶는다(복원 차단·미리보기용).
 * @returns {Array<{ store: string, field: string, rows: number }>}
 */
export function findRecordValueIssues(stores) {
  const counts = new Map();
  for (const [store, rows] of Object.entries(stores || {})) {
    if (!STORE_SCHEMAS[store] || !Array.isArray(rows)) continue;
    for (const row of rows) {
      const violation = validateStoreRecordValues(store, row);
      if (!violation) continue;
      const head = violation.split(':')[0];
      const field = head.startsWith(`${store}.`) ? head.slice(store.length + 1) : '(행 전체)';
      const key = `${store}\u0000${field}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [...counts].map(([key, rows]) => {
    const [store, field] = key.split('\u0000');
    return { store, field, rows };
  });
}

/** 규칙이 있는 store 이름 목록 (점검 도구·문서용) */
export function schemaStoreNames() {
  return Object.keys(STORE_SCHEMAS);
}

/** 브라우저 저장 단계에서 형식 위반을 알리는 오류 — 서버가 어차피 400으로 거절할 행이 저장소에 들어가지 않게 한다 */
export class StoreRecordFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StoreRecordFormatError';
  }
}

/** 한 건 검사 — 어긋나면 던진다(복원·되돌리기 경로는 부르지 않는다) */
export function assertStoreRecordFormat(storeName, data) {
  const violation = validateStoreRecord(storeName, data);
  if (violation) throw new StoreRecordFormatError(`저장 형식 오류: ${violation}`);
}

/** 여러 건 검사 — 하나라도 어긋나면 아무것도 쓰기 전에 던진다(원자성 유지) */
export function assertStoreRecordsFormat(storeName, list) {
  if (!STORE_SCHEMAS[storeName] || !Array.isArray(list)) return;
  for (const data of list) assertStoreRecordFormat(storeName, data);
}

/**
 * 백업 파일 전체를 서버 저장 규칙으로 검사한다(복원 미리보기용).
 * 복원은 막지 않는다 — 어긋난 행은 복원돼도 서버로는 올라가지 않으므로 미리 알린다.
 * @param {Record<string, unknown>} stores
 * @returns {Array<{ store: string, field: string, rows: number }>}
 */
export function findRecordFormatIssues(stores) {
  const counts = new Map();
  for (const [store, rows] of Object.entries(stores || {})) {
    if (!STORE_SCHEMAS[store] || !Array.isArray(rows)) continue;
    for (const row of rows) {
      const violation = validateStoreRecord(store, row);
      if (!violation) continue;
      // "store.field: 설명" 또는 "store: 설명" — 값은 담기지 않으므로 그대로 묶는다
      const head = violation.split(':')[0];
      const field = head.startsWith(`${store}.`) ? head.slice(store.length + 1) : '(행 전체)';
      const key = `${store}\u0000${field}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return [...counts].map(([key, rows]) => {
    const [store, field] = key.split('\u0000');
    return { store, field, rows };
  });
}
