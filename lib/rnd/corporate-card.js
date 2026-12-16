import {
  initSharedDB,
  sharedGetAll as getAll,
  sharedHasStore as hasStore,
  sharedDeleteById as deleteById,
  sharedBulkPut as bulkPut,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { makeFileName } from '@/lib/download';
import { loadXlsx, matchColumn } from '@/lib/excel';
import { excelDateObjectToYmd } from '@/lib/parse';

const STORE = 'rnd_corporate_card_entries';
const STATEMENT_COL_WIDTHS = [6.6, 9.6, 14.4, 3.2, 8.7, 8.7, 8.7, 8.7, 8.7, 8.7];
const MIN_DETAIL_ROWS = 35;
const MONEY_FORMAT = '_-* #,##0_-;\\-* #,##0_-;_-* "-"_-;_-@_-';
const IMPORT_COLUMNS = {
  usedAt: [
    '사용일',
    '승인일',
    '이용일',
    '거래일',
    '일자',
    '날짜',
    '사용일자',
    '승인일자',
    '이용일자',
    '거래일자',
    '매출일자',
    '사용일시',
    '승인일시',
    '이용일시',
    '거래일시',
  ],
  cardName: ['카드번호', '카드명', '카드', '카드이름', '법인카드'],
  vendor: ['사용처', '가맹점명', '가맹점', '거래처', '구매처', '상호', '업체명'],
  amount: ['금액', '사용금액', '승인금액', '이용금액', '결제금액', '청구금액', '합계'],
  vat: ['부가세', 'VAT', '세액', '부가가치세'],
  category: ['계정과목', '분류', '항목', '비용구분', '계정'],
  ispMemo: ['ISP', '법인카드 결제 ISP', 'ISP/비고', '결제구분'],
  memo: ['적요', '비고', '내용', '메모', '품목', '사용내역'],
};

function text(value) {
  return String(value ?? '').trim();
}

function normalizeHeader(value) {
  return text(value)
    .replace(/\s+/g, '')
    .replace(/[./_\-·()]/g, '')
    .toLowerCase();
}

function cleanAmountString(value) {
  return String(value ?? '')
    .replace(/[₩￦$\\]/g, '')
    .replace(/원|KRW/gi, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '')
    .trim();
}

/**
 * 금액 문자열을 파싱한다. 통화기호(₩·원)·회계식 음수 (3,000)·△ 표기를 처리한다.
 * @returns {{ value: number, present: boolean, valid: boolean }}
 *   present: 원본에 내용이 있었는지, valid: 숫자로 해석됐는지
 */
function parseAmount(value) {
  let cleaned = cleanAmountString(value);
  if (cleaned === '') return { value: 0, present: false, valid: false };
  let sign = 1;
  const paren = cleaned.match(/^\((.*)\)$/);
  if (paren) {
    sign = -1;
    cleaned = paren[1];
  }
  if (cleaned.startsWith('△') || cleaned.startsWith('▲')) {
    sign = -1;
    cleaned = cleaned.slice(1);
  }
  const amount = Number(cleaned);
  if (!Number.isFinite(amount)) return { value: 0, present: true, valid: false };
  return { value: sign * amount, present: true, valid: true };
}

function amountOf(value) {
  return parseAmount(value).value;
}

function cell(row, columnName) {
  if (!columnName) return '';
  return row?.[columnName];
}

function matchCorporateColumn(headers, candidates) {
  const exact = matchColumn(headers, candidates);
  if (exact) return exact;
  const normalizedCandidates = new Set(candidates.map(normalizeHeader).filter(Boolean));
  return (Array.isArray(headers) ? headers : []).find(header =>
    normalizedCandidates.has(normalizeHeader(header))
  );
}

function detectCorporateColumns(headers) {
  const columns = Object.fromEntries(
    Object.entries(IMPORT_COLUMNS).map(([key, candidates]) => [
      key,
      matchCorporateColumn(headers, candidates) || null,
    ])
  );
  const remarkColumn = matchCorporateColumn(headers, ['비고', '비 고']);
  if (
    !columns.ispMemo &&
    remarkColumn &&
    normalizeHeader(columns.memo) !== normalizeHeader(remarkColumn)
  ) {
    columns.ispMemo = remarkColumn;
  }
  return columns;
}

function scoreCorporateHeader(columns) {
  let score = 0;
  if (columns.usedAt) score += 2;
  if (columns.vendor) score += 2;
  if (columns.amount) score += 2;
  if (columns.memo) score += 1;
  if (columns.category) score += 1;
  if (columns.cardName) score += 1;
  return score;
}

function findCorporateHeaderRow(rawRows) {
  if (!Array.isArray(rawRows)) return -1;
  const limit = Math.min(rawRows.length, 50);
  let best = { index: -1, score: 0, columns: null };

  for (let index = 0; index < limit; index += 1) {
    const row = Array.isArray(rawRows[index]) ? rawRows[index] : [];
    const headers = row.map(text);
    const columns = detectCorporateColumns(headers);
    const score = scoreCorporateHeader(columns);
    if (score > best.score) best = { index, score, columns };
  }

  if (best.score < 5) return -1;
  if (!best.columns?.usedAt || !best.columns?.amount) return -1;
  if (!best.columns?.vendor && !best.columns?.memo) return -1;
  return best.index;
}

function rowsFromRawRows(rawRows) {
  const headerRowIndex = findCorporateHeaderRow(rawRows);
  if (headerRowIndex < 0) return null;
  const headers = (rawRows[headerRowIndex] || []).map(text);
  const rows = rawRows.slice(headerRowIndex + 1).map(rawRow => {
    const obj = {};
    headers.forEach((header, index) => {
      const key = header || `__blank_${index}`;
      obj[key] = rawRow?.[index] !== undefined ? rawRow[index] : '';
    });
    return obj;
  });
  return { headers, rows, headerRowIndex };
}

function isValidYmd(value) {
  const match = text(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function normalizeUploadDate(value) {
  const ymd = parseUploadDate(value);
  return isValidYmd(ymd) ? ymd : text(value);
}

function parseUploadDate(value) {
  // 엑셀 날짜 셀은 SheetJS 시간대 오차로 전날 23:59로 오므로 공용 변환(lib/parse.js)을 쓴다
  if (value instanceof Date) return excelDateObjectToYmd(value);
  const raw = text(value);
  if (!raw) return '';
  const compact = raw
    .replace(/(\s+|T)(오전|오후|AM|PM)?\s*\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?(\s*(AM|PM))?$/i, '')
    .replace(/\s+/g, '');
  const eightDigits = compact.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (eightDigits) return `${eightDigits[1]}-${eightDigits[2]}-${eightDigits[3]}`;
  // 후행 구분자('2025.05.02.' → '일' 대체 후 '-')까지 정리해 매칭 실패로 원문이 새는 것을 막는다.
  const normalized = compact
    .replace(/[./]/g, '-')
    .replace(/년|월/g, '-')
    .replace(/일/g, '')
    .replace(/^-+|-+$/g, '');
  const match = normalized.match(/^(\d{2,4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return raw;
  const year = match[1].length === 2 ? `20${match[1]}` : match[1];
  return `${year}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

function normalizeYearMonth(value, fallbackDate = '') {
  const raw = text(value);
  const direct = raw.match(/^(\d{4})-(\d{2})$/);
  if (direct) return `${direct[1]}-${direct[2]}`;
  const date = text(fallbackDate || raw);
  const dateMatch = date.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (dateMatch && isValidYmd(date)) return `${dateMatch[1]}-${dateMatch[2]}`;
  return '';
}

const TOTAL_KEYWORDS = ['합계', '총계', '소계', 'total'];

function hasTotalKeyword(value) {
  const normalized = normalizeHeader(value);
  return TOTAL_KEYWORDS.some(keyword => normalized.includes(keyword));
}

function isNonDetailRow(row, columns) {
  const dateValue = cell(row, columns.usedAt);
  if (hasTotalKeyword(dateValue) || normalizeHeader(dateValue) === '비고') return true;
  if (isValidYmd(normalizeUploadDate(dateValue))) return false;
  return Object.values(row || {}).some(hasTotalKeyword);
}

function blankRow() {
  return Array.from({ length: 10 }, () => '');
}

function dateCell(value) {
  const raw = text(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match || !isValidYmd(raw)) return raw;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function periodDate(value) {
  const raw = text(value);
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return raw;
  return `${match[1]}.${match[2]}.${match[3]}`;
}

function buildBillingPeriod(entries, options = {}) {
  const explicit = text(options.period || options.billingPeriod);
  if (explicit) return explicit;
  const dates = entries
    .map(row => text(row.usedAt))
    .filter(isValidYmd)
    .sort();
  if (!dates.length) return '';
  return `${periodDate(dates[0])} ~ ${periodDate(dates[dates.length - 1])}`;
}

function buildStatementMerges(detailRowCount) {
  const totalRow = 8 + detailRowCount;
  const noteRow = totalRow + 1;
  const noteEndRow = noteRow + 3;
  const merges = [
    'A1:C2',
    'D1:D2',
    'B3:C3',
    'B4:C4',
    'B5:C5',
    'D3:D5',
    'E3:E5',
    'F3:F5',
    'G3:G5',
    'H3:H5',
    'I3:I5',
    'J3:J5',
  ];
  for (let row = 7; row < totalRow; row += 1) {
    merges.push(`C${row}:D${row}`, `E${row}:G${row}`, `I${row}:J${row}`);
  }
  merges.push(`A${totalRow}:G${totalRow}`, `I${totalRow}:J${totalRow}`);
  merges.push(`A${noteRow}:A${noteEndRow}`, `B${noteRow}:J${noteEndRow}`);
  return merges;
}

function sortStatementEntries(entries) {
  return [...entries].sort((a, b) =>
    String(a.usedAt || a.createdAt || '').localeCompare(String(b.usedAt || b.createdAt || ''))
  );
}

function buildCardEntry(data = {}, existing = {}) {
  const now = new Date().toISOString();
  const usedAt = text(data.usedAt ?? existing.usedAt);
  return {
    ...existing,
    usedAt,
    yearMonth: normalizeYearMonth(data.yearMonth ?? existing.yearMonth, usedAt),
    cardName: text(data.cardName ?? existing.cardName),
    vendor: text(data.vendor ?? existing.vendor),
    amount: amountOf(data.amount ?? existing.amount),
    vat: amountOf(data.vat ?? existing.vat),
    category: text(data.category ?? existing.category),
    ispMemo: text(data.ispMemo ?? existing.ispMemo),
    memo: text(data.memo ?? existing.memo),
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
}

function normalizeStoredEntry(row = {}) {
  const amount = parseAmount(row.amount);
  const vat = parseAmount(row.vat);
  return {
    ...row,
    usedAt: text(row.usedAt),
    yearMonth: normalizeYearMonth(row.yearMonth, row.usedAt),
    amount: amount.valid ? amount.value : null,
    vat: vat.present && !vat.valid ? null : vat.value,
    ...(amount.valid ? {} : { amountUnverified: true }),
  };
}

export function isCorporateCardAmountUnverified(row) {
  return !parseAmount(row?.amount).valid;
}

/**
 * 저장 전 검사(순수). 사용일이 실제 날짜가 아니거나 금액이 비었거나 숫자가 아니면 오류로 돌려준다.
 * @returns {{ rowNumber: number|null, field: string, raw: string, reason: string }[]}
 */
export function validateCorporateCardEntries(entries = []) {
  const errors = [];
  (Array.isArray(entries) ? entries : []).forEach((entry, index) => {
    const rowNumber = entry?.sourceRowNumber ?? index + 1;
    const usedAt = text(entry?.usedAt);
    if (!usedAt) {
      errors.push({ rowNumber, field: '사용일', raw: '', reason: '사용일이 비어 있습니다' });
    } else if (!isValidYmd(usedAt)) {
      errors.push({
        rowNumber,
        field: '사용일',
        raw: usedAt,
        reason: '날짜로 인식하지 못했습니다',
      });
    }
    const amountRaw = entry?.amountRaw ?? entry?.amount;
    const amount = parseAmount(amountRaw);
    if (!amount.present) {
      errors.push({ rowNumber, field: '금액', raw: '', reason: '금액이 비어 있습니다' });
    } else if (!amount.valid) {
      errors.push({
        rowNumber,
        field: '금액',
        raw: text(amountRaw),
        reason: '금액을 숫자로 인식하지 못했습니다',
      });
    }
    const vatRaw = entry?.vatRaw ?? entry?.vat;
    const vat = parseAmount(vatRaw);
    if (vat.present && !vat.valid) {
      errors.push({
        rowNumber,
        field: '부가세',
        raw: text(vatRaw),
        reason: '부가세를 숫자로 인식하지 못했습니다',
      });
    }
  });
  return errors;
}

export async function getCorporateCardEntries() {
  await initSharedDB();
  if (!hasStore(STORE)) return [];
  return (await getAll(STORE))
    .map(normalizeStoredEntry)
    .sort((a, b) =>
      String(b.usedAt || b.createdAt || '').localeCompare(String(a.usedAt || a.createdAt || ''))
    );
}

/** 동일 행 판별 키(재업로드 중복 방지용). */
function cardDedupeKey(row = {}) {
  return [text(row.usedAt), text(row.vendor), amountOf(row.amount), amountOf(row.vat)].join('|');
}

export function parseCorporateCardRows(headers = [], rows = [], rawRows = null) {
  let sourceHeaders = Array.isArray(headers) ? headers : [];
  let sourceRows = Array.isArray(rows) ? rows : [];
  let sourceRowOffset = 2;

  if (headers && !Array.isArray(headers) && typeof headers === 'object') {
    sourceHeaders = Array.isArray(headers.headers) ? headers.headers : [];
    sourceRows = Array.isArray(headers.rows) ? headers.rows : [];
    rawRows = headers.rawRows;
  }

  const rawParsed = rowsFromRawRows(rawRows);
  if (rawParsed) {
    sourceHeaders = rawParsed.headers;
    sourceRows = rawParsed.rows;
    sourceRowOffset = rawParsed.headerRowIndex + 2;
  }

  const columns = detectCorporateColumns(sourceHeaders);
  const entries = [];
  const warnings = [];
  const safeRows = Array.isArray(sourceRows) ? sourceRows : [];

  safeRows.forEach((row, index) => {
    const rowNumber = index + sourceRowOffset;
    if (isNonDetailRow(row, columns)) return;
    const usedAt = normalizeUploadDate(cell(row, columns.usedAt));
    const vendor = text(cell(row, columns.vendor));
    const amountRaw = cell(row, columns.amount);
    const parsedAmount = parseAmount(amountRaw);
    const amount = parsedAmount.value;
    const hasAmount = parsedAmount.present;
    const hasAnyValue = Object.values(row || {}).some(value => text(value));

    if (!hasAnyValue) return;
    if (!usedAt && !vendor && !hasAmount) return;
    if (usedAt && !isValidYmd(usedAt)) {
      warnings.push(`${rowNumber}행: 날짜를 인식하지 못해 '날짜 없음'으로 넣습니다 ("${usedAt}").`);
    }
    if (!vendor) warnings.push(`${rowNumber}행: 사용처가 비어 있습니다.`);
    if (!parsedAmount.present) {
      warnings.push(`${rowNumber}행: 금액이 비어 있습니다.`);
    } else if (!parsedAmount.valid) {
      // 파싱 실패(0으로 처리)를 조용히 넘기지 않고 사용자에게 알린다.
      warnings.push(`${rowNumber}행: 금액을 숫자로 인식하지 못했습니다 ("${text(amountRaw)}").`);
    }

    const vatRaw = cell(row, columns.vat);
    const parsedVat = parseAmount(vatRaw);
    entries.push({
      usedAt,
      yearMonth: normalizeYearMonth('', usedAt),
      cardName: text(cell(row, columns.cardName)),
      vendor,
      amount: parsedAmount.valid ? amount : null,
      ...(parsedAmount.valid ? {} : { amountRaw: text(amountRaw) }),
      vat: parsedVat.present && !parsedVat.valid ? null : parsedVat.value,
      ...(parsedVat.present && !parsedVat.valid ? { vatRaw: text(vatRaw) } : {}),
      category: text(cell(row, columns.category)),
      ispMemo: text(cell(row, columns.ispMemo)),
      memo: text(cell(row, columns.memo)),
      sourceRowNumber: rowNumber,
    });
  });

  return { entries, warnings, columns, errors: validateCorporateCardEntries(entries) };
}

export function corporateCardMonthKey(row) {
  return normalizeYearMonth(row?.yearMonth, row?.usedAt) || '날짜 없음';
}

export function buildCorporateCardMonthlySummary(entries = []) {
  const groups = new Map();
  for (const row of Array.isArray(entries) ? entries : []) {
    const yearMonth = corporateCardMonthKey(row);
    const current = groups.get(yearMonth) || { yearMonth, count: 0, total: 0 };
    current.count += 1;
    if (isCorporateCardAmountUnverified(row)) {
      current.unverifiedCount = (current.unverifiedCount || 0) + 1;
    } else {
      current.total += amountOf(row?.amount);
    }
    groups.set(yearMonth, current);
  }
  return [...groups.values()].sort((a, b) =>
    String(b.yearMonth).localeCompare(String(a.yearMonth))
  );
}

export async function importCorporateCardEntries(entries = []) {
  const errors = validateCorporateCardEntries(entries);
  if (errors.length) {
    const first = errors[0];
    throw new Error(
      `잘못된 행이 ${errors.length}건 있어 저장하지 않았습니다 (${first.rowNumber}행 ${first.field}: ${first.reason})`
    );
  }
  await assertActiveAdmin('법인카드 내역 업로드');
  await initSharedDB();
  if (!hasStore(STORE)) throw new Error(`${STORE} store를 찾을 수 없습니다`);
  const incoming = (Array.isArray(entries) ? entries : []).map(entry => buildCardEntry(entry));
  if (!incoming.length) return { inserted: 0, skipped: 0 };

  const { records, skipped } = planCorporateCardImport(await getAll(STORE), incoming);
  if (records.length) await bulkPut(STORE, records);
  return { inserted: records.length, skipped };
}

/**
 * 재업로드 중복 판정(순수). 같은 명세서를 다시 올려도 행이 두 배로 쌓이지 않도록 기존 내역과
 * 같은 행(사용일·사용처·금액·부가세)은 건너뛴다(적요·계정은 올린 뒤 채우는 칸이라 비교하지 않는다). 다만 같은 날 같은 가게에서 같은
 * 금액을 두 번 결제한 진짜 중복 결제는 살려야 하므로, 키별로 "몇 번째"인지 세어 기존에 그만큼
 * 없을 때만 넣는다(전엔 두 번째 결제가 무조건 '건너뜀'이라 월 합계가 모자랐다).
 */
export function planCorporateCardImport(existingRows, incoming) {
  const existingCount = new Map();
  for (const row of Array.isArray(existingRows) ? existingRows : []) {
    const key = cardDedupeKey(row);
    existingCount.set(key, (existingCount.get(key) || 0) + 1);
  }
  const batchCount = new Map();
  const records = [];
  let skipped = 0;
  for (const record of Array.isArray(incoming) ? incoming : []) {
    const key = cardDedupeKey(record);
    const ordinal = batchCount.get(key) || 0;
    batchCount.set(key, ordinal + 1);
    if (ordinal < (existingCount.get(key) || 0)) {
      skipped += 1;
      continue;
    }
    records.push(record);
  }
  return { records, skipped };
}

export async function removeCorporateCardEntry(id) {
  await assertActiveAdmin('법인카드 내역 삭제');
  await initSharedDB();
  if (!hasStore(STORE)) return;
  return deleteById(STORE, id);
}

export function buildCorporateCardStatementWorkbookData(entries = [], options = {}) {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const unverified = safeEntries.filter(isCorporateCardAmountUnverified);
  if (unverified.length) {
    throw new Error(`금액 미확인 ${unverified.length}건이 있어 내역서 합계를 만들 수 없습니다`);
  }
  const sortedEntries = sortStatementEntries(safeEntries);
  const detailRowCount = Math.max(MIN_DETAIL_ROWS, sortedEntries.length);
  const totalAmount = sortedEntries.reduce((sum, row) => sum + amountOf(row.amount), 0);
  const cardNumber =
    text(options.cardNumber) || text(sortedEntries.find(row => row.cardName)?.cardName);
  const claimant = text(options.claimant);
  const note = text(options.note);
  const detailRows = Array.from({ length: detailRowCount }, (_, index) => {
    const row = sortedEntries[index];
    if (!row) return blankRow();
    return [
      dateCell(row.usedAt),
      row.category || '',
      row.vendor || '',
      '',
      row.memo || '',
      '',
      '',
      amountOf(row.amount),
      row.ispMemo || row.paymentIsp || '',
      '',
    ];
  });
  const rows = [
    [
      '법인체크카드 지출경비내역서',
      '',
      '',
      '발 의',
      '담 당',
      '대리(과장)',
      '팀장(실장)',
      '본부장',
      '이사',
      '대표이사',
    ],
    blankRow(),
    ['카드번호', cardNumber, '', '관 리', '', '', '', '', '', ''],
    ['청 구 자', claimant, '', '', '', '', '', '', '', ''],
    ['청구기간', buildBillingPeriod(sortedEntries, options), '', '', '', '', '', '', '', ''],
    blankRow(),
    ['날  짜', '계정과목', '거 래 처', '', '적     요', '', '', '사용금액', '비 고', ''],
    ...detailRows,
    ['합   계', '', '', '', '', '', '', totalAmount, '', ''],
    ['비   고', note, '', '', '', '', '', '', '', ''],
    blankRow(),
    blankRow(),
    blankRow(),
  ];
  return {
    rows,
    cols: STATEMENT_COL_WIDTHS,
    merges: buildStatementMerges(detailRowCount),
    detailRowCount,
  };
}

function applyStatementFormats(XLSX, ws, detailRowCount) {
  const totalRow = 8 + detailRowCount;
  const noteEndRow = totalRow + 4;
  ws['!cols'] = STATEMENT_COL_WIDTHS.map(wch => ({ wch }));
  ws['!merges'] = buildStatementMerges(detailRowCount).map(range => XLSX.utils.decode_range(range));
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: noteEndRow - 1, c: 9 },
  });
  for (let row = 8; row < totalRow; row += 1) {
    const dateAddress = `A${row}`;
    const amountAddress = `H${row}`;
    if (ws[dateAddress]) ws[dateAddress].z = 'm/d/yy';
    if (ws[amountAddress]) ws[amountAddress].z = MONEY_FORMAT;
  }
  const totalAddress = `H${totalRow}`;
  if (ws[totalAddress]) ws[totalAddress].z = MONEY_FORMAT;
}

export async function downloadCorporateCardStatement(entries = [], options = {}) {
  const XLSX = await loadXlsx();
  const { rows, detailRowCount } = buildCorporateCardStatementWorkbookData(entries, options);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  applyStatementFormats(XLSX, ws, detailRowCount);
  XLSX.utils.book_append_sheet(wb, ws, '법인카드내역');
  const monthPart = text(options.fileMonth);
  XLSX.writeFile(
    wb,
    makeFileName(
      monthPart ? `법인체크카드_지출경비내역서_${monthPart}` : '법인체크카드_지출경비내역서',
      'xlsx'
    )
  );
}
