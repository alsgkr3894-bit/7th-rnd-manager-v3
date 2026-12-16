/**
 * lib/sales/parse-rows.js — 데이터 행 검증
 *
 * 출력 validRows 필드: { rawMenuName, quantity, revenue, originalIndex }
 *   - originalIndex: 시트의 실제 행 번호(1부터). 헤더 행 번호 + 1부터 시작
 */

import { safeRevenue } from './revenue.js';

function isValidMenuName(value) {
  if (value == null) return false;
  return String(value).trim().length > 0;
}

function isValidQuantity(value) {
  if (value == null || value === '') return false;
  const n = Number(value);
  if (isNaN(n)) return false;
  if (!Number.isInteger(n)) return false;
  if (n < 0) return false;
  // 지수표기('1e21' 등) 같은 과대값 차단 — Number는 통과하지만 parseInt와 값이 어긋난다.
  if (!Number.isSafeInteger(n)) return false;
  return true;
}

function normalizeRevenueText(value) {
  return String(value ?? '')
    .trim()
    .replace(/[,\s₩￦\\원]/g, '');
}

function isExplicitZeroRevenue(value) {
  return /^[-+]?0+(\.0+)?$/.test(normalizeRevenueText(value));
}

/**
 * 데이터 행 검증.
 * @returns {
 *   success: true,
 *   totalRows,
 *   validRows: [{ rawMenuName, quantity, revenue, originalIndex }, ...],
 *   revenueWarningRows: [{ originalIndex, rawMenuName, rawRevenue, reason }, ...],
 *   invalidRows: [{ originalIndex, rawMenuName, quantity, reason }, ...]
 * }
 */
export function parseAndValidateRows(
  rows,
  menuColIdx,
  qtyColIdx,
  revenueColIdx = -1,
  firstRowNumber = 2
) {
  if (!Array.isArray(rows)) {
    return { success: false, reason: '행 데이터가 유효하지 않습니다.' };
  }
  if (rows.length === 0) {
    return { success: false, reason: '데이터 행이 없습니다.' };
  }

  const validRows = [];
  const invalidRows = [];
  const revenueWarningRows = [];
  const hasRevenueColumn = Number.isInteger(revenueColIdx) && revenueColIdx >= 0;
  let returnQuantity = 0;

  rows.forEach((row, idx) => {
    // 시트의 실제 행 번호 — 헤더 위에 기간 줄이 있으면 헤더가 2행이므로 호출 측이 첫 데이터 행 번호를 준다
    const originalIndex = idx + firstRowNumber;

    if (!Array.isArray(row)) {
      invalidRows.push({
        originalIndex,
        rawMenuName: '',
        quantity: '',
        reason: '행 형식이 유효하지 않습니다.',
      });
      return;
    }

    const menuRaw = row[menuColIdx];
    const qtyRaw = row[qtyColIdx];
    const rawMenuName = menuRaw == null ? '' : String(menuRaw).trim();
    // 엑셀에서 '1,234'처럼 천 단위 쉼표가 들어와도 판매량으로 받는다(금액은 이미 그렇게 처리한다)
    const qtyStr = qtyRaw == null ? '' : String(qtyRaw).trim().replace(/,/g, '');

    if (!isValidMenuName(menuRaw)) {
      invalidRows.push({
        originalIndex,
        rawMenuName: rawMenuName || '(빈칸)',
        quantity: qtyStr || '(빈칸)',
        reason: '메뉴명이 비어있거나 공백만 있습니다.',
      });
      return;
    }

    if (!isValidQuantity(qtyStr)) {
      let reason = '판매량이 유효하지 않습니다.';
      if (qtyStr === '') reason = '판매량이 빈칸입니다.';
      else if (isNaN(Number(qtyStr))) reason = '판매량에 숫자가 아닌 값이 있습니다.';
      else if (!Number.isInteger(Number(qtyStr)))
        reason = '판매량은 정수만 허용됩니다. (소수 불가)';
      else if (!Number.isSafeInteger(Number(qtyStr))) reason = '판매량 값이 너무 큽니다.';
      else if (Number(qtyStr) < 0) {
        reason = '판매량은 0 이상이어야 합니다. (음수 불가)';
        returnQuantity += -Number(qtyStr);
      }

      invalidRows.push({
        originalIndex,
        rawMenuName,
        quantity: qtyStr || '(빈칸)',
        reason,
        ...(Number.isSafeInteger(Number(qtyStr)) && Number(qtyStr) < 0 ? { returnRow: true } : {}),
      });
      return;
    }

    const rawRevenue = hasRevenueColumn ? row[revenueColIdx] : null;
    const revenueText = rawRevenue == null ? '' : String(rawRevenue).trim();
    const revenue = hasRevenueColumn ? safeRevenue(rawRevenue) : 0;

    if (hasRevenueColumn) {
      if (!revenueText) {
        revenueWarningRows.push({
          originalIndex,
          rawMenuName,
          rawRevenue: '',
          reason: '금액 빈 칸',
        });
      } else if (revenue === 0 && !isExplicitZeroRevenue(rawRevenue)) {
        revenueWarningRows.push({
          originalIndex,
          rawMenuName,
          rawRevenue: revenueText,
          reason: '금액 인식 실패',
        });
      }
    }

    validRows.push({
      rawMenuName,
      // 검증을 통과한 안전 정수 → Number로 저장 (parseInt는 '1e21'→1 처럼 검증값과 어긋남)
      quantity: Number(qtyStr),
      revenue,
      originalIndex,
    });
  });

  const grossQuantity = validRows.reduce((sum, row) => sum + row.quantity, 0);
  return {
    success: true,
    totalRows: rows.length,
    validRows,
    revenueWarningRows,
    invalidRows,
    // 총판매량(양수 행)·반품·취소 수량(음수 행의 절댓값)·순판매량을 섞지 않고 따로 센다
    quantitySummary: {
      grossQuantity,
      returnQuantity,
      netQuantity: grossQuantity - returnQuantity,
    },
  };
}
