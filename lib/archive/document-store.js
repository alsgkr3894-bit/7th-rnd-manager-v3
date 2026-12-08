/** 보관 서류(PDF·이미지) 저장 (공유 main DB). 쓰기는 관리자만 한다. */
import {
  initSharedDB,
  sharedBulkPut,
  sharedGetAll,
  sharedHasStore,
  sharedRunTransaction,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { UPLOAD_EXT, UPLOAD_MAX_MB, checkFileExt, checkFileSize } from '@/lib/upload-policy';

const STORE = 'archive_documents';

async function ready() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) {
    throw new Error('아카이브 저장소를 찾을 수 없습니다. 페이지를 새로고침해 주세요.');
  }
}

export function archiveDocumentError(file) {
  return checkFileExt(file, UPLOAD_EXT.document) || checkFileSize(file, UPLOAD_MAX_MB.document);
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const bytes = Uint8Array.from(atob(body), char => char.charCodeAt(0));
  return new Blob([bytes], { type: head.slice('data:'.length, head.indexOf(';')) });
}

export async function loadArchiveDocuments() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) return [];
  const rows = await sharedGetAll(STORE);
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addArchiveDocument(file) {
  await assertActiveAdmin('보관 서류 올리기');
  await ready();
  const problem = archiveDocumentError(file);
  if (problem) throw new Error(problem);
  if ((await loadArchiveDocuments()).some(row => row.fileName === file.name)) {
    throw new Error('같은 이름의 파일이 이미 있습니다.');
  }
  const now = new Date().toISOString();
  await sharedBulkPut(STORE, [
    {
      id: `doc-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      title: file.name.replace(/\.[^.]+$/, ''),
      fileName: file.name,
      sizeBytes: file.size,
      dataUrl: await readAsDataUrl(file),
      createdAt: now,
      updatedAt: now,
    },
  ]);
}

export async function removeArchiveDocument(id) {
  await assertActiveAdmin('보관 서류 삭제');
  await ready();
  await sharedRunTransaction([STORE], 'readwrite', tx => {
    tx.objectStore(STORE).delete(id);
  });
}
