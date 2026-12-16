import {
  initSharedDB,
  sharedDeleteById,
  sharedGetAll,
  sharedHasStore,
  sharedPut,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { asObjectArray } from '@/lib/ui/prop-guards';

const STORE = 'promo_records';

export const PROMO_KINDS = ['프로모션', '행사', '기타'];

function clean(value) {
  return String(value ?? '').trim();
}

function normalizeKind(value) {
  const text = clean(value);
  return PROMO_KINDS.includes(text) ? text : PROMO_KINDS[0];
}

export function normalizePromoRecord(data = {}) {
  return {
    ...data,
    kind: normalizeKind(data.kind),
    title: clean(data.title),
    startDate: clean(data.startDate),
    endDate: clean(data.endDate),
    brand: clean(data.brand),
    content: clean(data.content),
    result: clean(data.result),
    tags: clean(data.tags),
    photos: asObjectArray(data.photos),
    createdAt: data.createdAt || '',
    updatedAt: data.updatedAt || '',
  };
}

/** 오늘 기준 진행 상태. 시작일이 없으면 기간 미정, 종료일이 없으면 시작일 하루로 본다. */
export function promoStatus(record, today) {
  const start = clean(record?.startDate);
  if (!start) return '기간 미정';
  const end = clean(record?.endDate) || start;
  if (today < start) return '예정';
  if (today > end) return '종료';
  return '진행 중';
}

export function promoPeriodLabel(record) {
  const start = clean(record?.startDate);
  const end = clean(record?.endDate);
  if (!start && !end) return '기간 미정';
  if (!end || end === start) return start;
  return `${start} ~ ${end}`;
}

export function promoPeriodError(record) {
  const start = clean(record?.startDate);
  const end = clean(record?.endDate);
  if (end && !start) return '종료일을 넣으려면 시작일도 입력해주세요';
  if (start && end && end < start) return '종료일이 시작일보다 빠릅니다';
  return '';
}

export function promoRecordError(data) {
  if (!PROMO_KINDS.includes(clean(data?.kind))) {
    return `구분은 ${PROMO_KINDS.join('·')} 중 하나여야 합니다 ("${clean(data?.kind)}")`;
  }
  if (!clean(data?.title)) return '제목을 입력해주세요';
  return promoPeriodError(data);
}

function sortRows(rows) {
  return asObjectArray(rows)
    .map(normalizePromoRecord)
    .sort((a, b) =>
      clean(b.startDate || b.createdAt).localeCompare(clean(a.startDate || a.createdAt), 'ko')
    );
}

export async function getAllPromoRecords() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) return [];
  return sortRows(await sharedGetAll(STORE));
}

export async function savePromoRecord(data) {
  const error = promoRecordError(data);
  if (error) throw new Error(error);
  await assertActiveAdmin('프로모션·행사 저장');
  await initSharedDB();
  if (!sharedHasStore(STORE)) throw new Error(`${STORE} store를 찾을 수 없습니다`);
  const now = new Date().toISOString();
  const record = normalizePromoRecord({
    ...data,
    id: data?.id || crypto.randomUUID(),
    createdAt: data?.createdAt || now,
    updatedAt: now,
  });
  await sharedPut(STORE, record);
  return record;
}

export async function deletePromoRecord(id) {
  await assertActiveAdmin('프로모션·행사 삭제');
  await initSharedDB();
  if (!sharedHasStore(STORE)) throw new Error(`${STORE} store를 찾을 수 없습니다`);
  return sharedDeleteById(STORE, id);
}
