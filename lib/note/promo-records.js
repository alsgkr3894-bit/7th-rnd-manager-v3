import {
  initSharedDB,
  sharedDeleteById,
  sharedGetAll,
  sharedHasStore,
  sharedPut,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { asObjectArray } from '@/lib/ui/prop-guards';
import { UPLOAD_EXT, UPLOAD_MAX_MB, checkFileExt, checkFileSize } from '@/lib/upload-policy';

const STORE = 'promo_records';

export const PROMO_KINDS = ['프로모션', '행사', '기타'];
export const PROMO_WRITE_KINDS = ['프로모션', '기타'];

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
    files: asObjectArray(data.files),
    createdAt: data.createdAt || '',
    updatedAt: data.updatedAt || '',
  };
}

/** 첨부 파일 1개를 추가할 수 있는지 검사한다. 문제가 있으면 사용자 메시지, 없으면 null. */
export function promoAttachmentError(file, currentFiles = []) {
  const basic =
    checkFileExt(file, UPLOAD_EXT.promoAttachment) ||
    checkFileSize(file, UPLOAD_MAX_MB.promoAttachment);
  if (basic) return basic;
  const used = asObjectArray(currentFiles).reduce(
    (sum, item) => sum + (Number(item.sizeBytes) || 0),
    0
  );
  if (used + file.size > UPLOAD_MAX_MB.promoAttachment * 1024 * 1024) {
    return `첨부 파일은 기록 1건에 합계 ${UPLOAD_MAX_MB.promoAttachment}MB까지 넣을 수 있습니다`;
  }
  const name = String(file.name || '').normalize('NFC');
  if (asObjectArray(currentFiles).some(item => item.fileName === name)) {
    return '같은 이름의 파일이 이미 첨부되어 있습니다';
  }
  return null;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** 첨부 파일을 기록에 넣을 형태({id, fileName, sizeBytes, dataUrl, addedAt})로 읽는다. */
export async function readPromoAttachment(file) {
  return {
    id: crypto.randomUUID(),
    fileName: String(file.name || '').normalize('NFC'),
    sizeBytes: file.size,
    dataUrl: await readAsDataUrl(file),
    addedAt: new Date().toISOString(),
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
