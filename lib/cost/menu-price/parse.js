/**
 * lib/cost/menu-price/parse.js — 메뉴 판매가 엑셀/CSV 파싱
 *
 * 입력: { headers, rows } (lib/excel.js의 readExcelFile/readCsvFile 결과)
 * 출력: { ok, success[], failed[], error? }
 *
 * 전체 교체 업로드라 한 행이라도 틀리면 반영하지 않는다(화면과 replaceAllMenuPrices가 같이 막는다).
 */

import { matchColumn } from '@/lib/excel';
import { tryParsePrice } from '@/lib/parse';
import { isPizzaCategory } from '@/lib/menu-master/category-policy';
import { getMenuPriceCategories } from './template';
import { parseCategoryFromCode } from './code';

const COL_DEFS = {
  menuCode: ['메뉴코드', '코드'],
  category: ['분류', '카테고리'],
  menuName: ['메뉴명', '상품명', '메뉴이름'],
  size: ['규격', '사이즈', '크기'],
  price: ['판매가', '가격', '판매가격'],
  note: ['비고', '메모', '특이사항'],
};

const PRESET_SIZES = ['L', 'R', '단일'];
const MAIN_CODE_RE = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

/** 메뉴코드 정규화 — 앞뒤 공백 제거 + 대문자 */
export function normalizeMenuPriceCode(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

function normalizeSize(value) {
  const text = String(value ?? '').trim();
  return /^[lr]$/i.test(text) ? text.toUpperCase() : text;
}

function codeSizeSuffix(code) {
  const last = code.split('-').pop();
  return last === 'L' || last === 'R' ? last : null;
}

function isSizedPizzaCode(code) {
  const parts = code.split('-');
  return parts[0] === 'P' && parts[1] !== 'ONE';
}

const nameSizeKey = item => `${String(item.menuName || '').trim()}\u0000${item.size || ''}`;

/**
 * 판매가 행 목록 검사(파일 안의 규칙). 행마다 첫 오류 하나.
 * @param {Array<{rowIndex?:number, menuCode?:string, category?:string, menuName?:string, size?:string, price?:unknown, raw?:object}>} items
 * @param {{ presetCats?: string[] }} [options]
 * @returns {Array<{ rowIndex:number, menuName:string, reason:string, raw:string }>}
 */
export function checkMenuPriceItems(items, { presetCats = getMenuPriceCategories() } = {}) {
  const failed = [];
  const seenCodes = new Map();
  const seenNameSize = new Map();
  const usePreset = presetCats.length > 0;

  (Array.isArray(items) ? items : []).forEach((item, index) => {
    const rowIndex = item.rowIndex ?? index + 1;
    const menuName = String(item.menuName ?? '').trim();
    const fail = (reason, raw = '') =>
      failed.push({ rowIndex, menuName, reason, raw: String(raw) });

    if (!menuName) return fail('메뉴명 누락');
    const category = String(item.category ?? '').trim();
    if (!category) return fail('분류 누락');
    if (usePreset && !presetCats.includes(category)) return fail('등록되지 않은 분류', category);

    const price = item.price;
    if (typeof price !== 'number' || !Number.isFinite(price)) {
      return fail('판매가 인식 실패', item.priceRaw ?? price);
    }
    if (price < 0) return fail('판매가가 0보다 작음', item.priceRaw ?? price);
    if (!Number.isInteger(price))
      return fail('판매가는 원 단위 정수여야 함', item.priceRaw ?? price);

    const size = item.size;
    if (usePreset && !PRESET_SIZES.includes(size)) return fail('규격은 L·R·단일 중 하나', size);

    const code = item.menuCode || '';
    if (code) {
      if (usePreset && !MAIN_CODE_RE.test(code)) return fail('메뉴코드 형식 오류', code);
      if (seenCodes.has(code)) return fail(`메뉴코드 중복 (${seenCodes.get(code)}행과 같음)`, code);
      seenCodes.set(code, rowIndex);
      const codeCategory = parseCategoryFromCode(code).category;
      if (usePreset && codeCategory && codeCategory !== category) {
        return fail(`메뉴코드와 분류 불일치 (코드 기준 분류: ${codeCategory})`, code);
      }
      const suffix = codeSizeSuffix(code);
      if (suffix && suffix !== size) {
        return fail(`메뉴코드와 규격 불일치 (코드 규격: ${suffix})`, `${code} / ${size}`);
      }
      if (usePreset && codeCategory && isSizedPizzaCode(code) && !suffix) {
        return fail('피자 메뉴코드는 -L 또는 -R로 끝나야 함', code);
      }
    }

    const key = nameSizeKey({ menuName, size });
    if (seenNameSize.has(key)) {
      return fail(
        `같은 메뉴명·규격 중복 (${seenNameSize.get(key)}행과 같음)`,
        `${menuName} / ${size}`
      );
    }
    seenNameSize.set(key, rowIndex);
  });

  return failed;
}

/**
 * 기존 데이터(메뉴마스터·판매가)와 부딪히는 행. 코드가 같은데 메뉴명·분류·규격이 다르거나,
 * 코드를 비웠는데 같은 메뉴명·규격의 기존 메뉴가 있으면(새 코드가 발급돼 메뉴가 둘이 됨) 오류.
 */
export function findMenuPriceExistingConflicts(items, existingMaster = [], existingPrices = []) {
  const byCode = new Map();
  const byNameSize = new Map();
  for (const row of [...existingPrices, ...existingMaster]) {
    const code = normalizeMenuPriceCode(row?.menuCode);
    if (!code) continue;
    const entry = {
      menuCode: code,
      menuName: String(row.menuName ?? '').trim(),
      category: String(row.category ?? '').trim(),
      size: row.size ? String(row.size).trim() : '단일',
    };
    byCode.set(code, entry);
    byNameSize.set(nameSizeKey(entry), entry);
  }

  const failed = [];
  (Array.isArray(items) ? items : []).forEach((item, index) => {
    const rowIndex = item.rowIndex ?? index + 1;
    const menuName = String(item.menuName ?? '').trim();
    const fail = (reason, raw) => failed.push({ rowIndex, menuName, reason, raw: String(raw) });
    const code = normalizeMenuPriceCode(item.menuCode);
    if (!code) {
      const same = byNameSize.get(nameSizeKey({ menuName, size: item.size }));
      if (same)
        fail(`기존 메뉴코드 ${same.menuCode}와 같은 메뉴 — 메뉴코드를 입력하세요`, menuName);
      return;
    }
    const prev = byCode.get(code);
    if (!prev) return;
    if (prev.menuName && prev.menuName !== menuName) {
      fail(
        `기존 메뉴코드의 메뉴명과 다름 (기존: ${prev.menuName}) — 이름은 메뉴마스터에서 바꾸세요`,
        code
      );
    } else if (prev.category && prev.category !== String(item.category ?? '').trim()) {
      fail(`기존 메뉴코드의 분류와 다름 (기존: ${prev.category})`, code);
    } else if (prev.size !== item.size) {
      fail(`기존 메뉴코드의 규격과 다름 (기존: ${prev.size})`, code);
    }
  });
  return failed;
}

/**
 * @param {string[]} headers
 * @param {object[]} rows — readExcelFile().rows (key=헤더)
 * @returns {{ok:boolean, error?:string, success:object[], failed:object[]}}
 */
export function parseMenuPriceRows(headers, rows) {
  const safeHeaders = Array.isArray(headers) ? headers : [];
  const safeRows = Array.isArray(rows) ? rows : [];
  const col = {};
  for (const [key, candidates] of Object.entries(COL_DEFS)) {
    col[key] = matchColumn(safeHeaders, candidates);
  }

  const required = ['menuName', 'price'];
  const missing = required.filter(k => !col[k]);
  if (missing.length > 0) {
    return {
      ok: false,
      success: [],
      failed: [],
      error: `필수 컬럼 누락: ${missing.map(k => COL_DEFS[k][0]).join(', ')}`,
    };
  }

  const items = safeRows.map((row, i) => {
    const source = row || {};
    const get = k => (col[k] ? String(source[col[k]] ?? '').trim() : '');
    const category = get('category');
    const sizeRaw = normalizeSize(get('size'));
    const menuCode = normalizeMenuPriceCode(get('menuCode'));
    const codeSuffix = menuCode ? codeSizeSuffix(menuCode) : null;
    const size =
      sizeRaw ||
      codeSuffix ||
      (isPizzaCategory(category, { includePersonal: false }) ? 'L' : '단일');
    const priceRaw = get('price');
    const priceNum = tryParsePrice(priceRaw);
    return {
      rowIndex: i + 1,
      menuCode,
      category,
      menuName: get('menuName'),
      size,
      price: priceNum ?? NaN,
      priceRaw,
      note: get('note'),
    };
  });

  const failed = checkMenuPriceItems(items);
  const failedRows = new Set(failed.map(f => f.rowIndex));
  const success = items.filter(item => !failedRows.has(item.rowIndex));

  return { ok: true, success, failed };
}
