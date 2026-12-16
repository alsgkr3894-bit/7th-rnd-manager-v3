/**
 * lib/shipment/parse.js — 제때 출고량 엑셀/CSV 파싱
 *
 * 입력: { headers, rows }
 * 출력: { ok, error?, colMap, success[], failed[] }
 */

import { normalizeProductName } from '../normalize';
import { tryParsePrice } from '../parse';
import { asObjectArray } from '../ui/prop-guards.js';
import { createShipmentTargetMatcher } from './target-match.js';

const COL_CANDIDATES = {
  productCode: ['제품코드', '상품코드', '코드'],
  productName: ['제품명', '상품명', '품목명'],
  unit: ['판매단위', '단위'],
  temperature: ['온도'],
  taxType: ['과세구분'],
  quantity: ['배송수량', '출고수량', '주문수량', '수량'],
  unitPrice: ['단가'],
  vatAmount: ['부가세', 'VAT'],
  amount: ['합계', '합계금액', '금액', '총금액'],
};

const REQUIRED_COLS = ['productCode', 'productName', 'quantity', 'amount'];
const REQUIRED_LABELS = {
  productCode: '제품코드',
  productName: '제품명',
  quantity: '배송수량',
  amount: '합계',
};

function normH(str) {
  return String(str ?? '')
    .replace(/[\n\r\s]/g, '')
    .toLowerCase();
}

function tryNum(raw) {
  if (raw == null || String(raw).trim() === '') return { val: null, ok: false, blank: true };
  const n = tryParsePrice(raw);
  return n == null ? { val: null, ok: false, blank: false } : { val: n, ok: true, blank: false };
}

/**
 * @returns {{ ok, error?, colMap, success[], failed[] }}
 */
export function parseShipmentRows(headers, rows) {
  const headerMap = {};
  headers.forEach(h => {
    headerMap[normH(h)] = h;
  });
  const normHeaders = Object.keys(headerMap);

  const colMap = {};
  for (const [key, candidates] of Object.entries(COL_CANDIDATES)) {
    const normCands = candidates.map(normH);
    // 후보 순서가 우선순위다(배송수량 > 주문수량, 합계 > 금액). 헤더 순서로 찾으면 앞에 있는
    // 주문수량·부가세 전 금액이 잡혀 출고 수량·금액이 틀렸다.
    const matched = normCands.find(c => normHeaders.includes(c)) ?? null;
    colMap[key] = matched != null ? headerMap[matched] : null;
  }

  for (const req of REQUIRED_COLS) {
    if (!colMap[req]) {
      return {
        ok: false,
        error: `필수 컬럼을 찾을 수 없습니다: ${REQUIRED_LABELS[req]}`,
        colMap,
        success: [],
        failed: [],
      };
    }
  }

  const success = [];
  const failed = [];

  rows.forEach((row, idx) => {
    const productName = String(row[colMap.productName] ?? '').trim();
    const productCode = String(row[colMap.productCode] ?? '')
      .trim()
      .toUpperCase();
    if (!productName && !productCode) return;

    const qtyRes = tryNum(row[colMap.quantity]);
    const amtRes = tryNum(row[colMap.amount]);

    if (!qtyRes.ok) {
      failed.push({
        rowIndex: idx + 2,
        productCode,
        productName,
        normalizedProductName: normalizeProductName(productName),
        reason: qtyRes.blank ? '배송수량 빈칸' : '배송수량 인식 실패',
        raw: String(row[colMap.quantity] ?? ''),
      });
      return;
    }
    if (!amtRes.ok) {
      failed.push({
        rowIndex: idx + 2,
        productCode,
        productName,
        normalizedProductName: normalizeProductName(productName),
        reason: amtRes.blank ? '합계 빈칸' : '합계 인식 실패',
        raw: String(row[colMap.amount] ?? ''),
      });
      return;
    }

    // 정책: 부가세포함가는 출고량에서 계산하지 않음 — 제때 가격 비교의 productCode lookup이 단일 진실 소스
    const unitPrice = colMap.unitPrice ? tryNum(row[colMap.unitPrice]).val : 0;
    const vatAmount = colMap.vatAmount ? tryNum(row[colMap.vatAmount]).val : 0;
    const taxType = colMap.taxType ? String(row[colMap.taxType] ?? '').trim() : '';

    success.push({
      productCode,
      productName,
      normalizedProductName: normalizeProductName(productName),
      unit: colMap.unit ? String(row[colMap.unit] ?? '').trim() : '',
      temperature: colMap.temperature ? String(row[colMap.temperature] ?? '').trim() : '',
      taxType,
      quantity: qtyRes.val,
      unitPrice,
      vatAmount,
      amount: amtRes.val,
      matchStatus: 'matched_basic',
      errorReason: '',
    });
  });

  return { ok: true, colMap, success, failed };
}

/**
 * 업로드 차단 안내 문구. 읽지 못한 행(빈칸 포함)을 엑셀 행 번호·코드·제품명·원본값·사유로 보여준다.
 * 오류가 없으면 ''.
 */
export function buildShipmentUploadErrorMessage(failed) {
  const rows = Array.isArray(failed) ? failed : [];
  if (rows.length === 0) return '';
  const LIMIT = 20;
  const lines = [
    `읽지 못한 행이 ${rows.length}건 있어 아무것도 저장하지 않았습니다(기존 자료는 그대로). 엑셀을 고친 뒤 다시 올려주세요.`,
    '',
    ...rows
      .slice(0, LIMIT)
      .map(
        row =>
          `· ${row.rowIndex}행 ${row.productCode || '(코드 없음)'} ${row.productName} — ${row.reason} ("${row.raw}")`
      ),
  ];
  if (rows.length > LIMIT) lines.push(`· 외 ${rows.length - LIMIT}건`);
  return lines.join('\n');
}

/**
 * 70개 대상 목록과 매칭되는 행만 필터.
 * 우선순위: productCode 정확일치 > normalizedProductName 정확일치
 */
export function filterTargetRows(rows, managedProducts) {
  const matcher = createShipmentTargetMatcher(managedProducts);
  return asObjectArray(rows).filter(matcher.matches);
}
