/** 브랜드별 피자 사이즈 자료 저장·수정 (공유 main DB). 쓰기는 관리자만 한다. */
import {
  initSharedDB,
  sharedBulkPut,
  sharedGetAll,
  sharedHasStore,
  sharedRunTransaction,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { PIZZA_SIZE_COLUMNS, buildPizzaSizeSeed } from '@/lib/archive/pizza-size-seed';

const STORE = 'archive_pizza_sizes';

async function ready() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) {
    throw new Error('아카이브 저장소를 찾을 수 없습니다. 페이지를 새로고침해 주세요.');
  }
}

export async function loadPizzaSizes() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) return [];
  const rows = await sharedGetAll(STORE);
  return rows.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
}

export async function importPizzaSizeSeed() {
  await assertActiveAdmin('브랜드 사이즈 자료 불러오기');
  await ready();
  if ((await loadPizzaSizes()).length > 0) {
    throw new Error('이미 브랜드 사이즈 자료가 있어 불러오지 않았습니다.');
  }
  const rows = buildPizzaSizeSeed();
  await sharedBulkPut(STORE, rows);
  return rows.length;
}

export async function addPizzaSizeBrand(brandName) {
  await assertActiveAdmin('브랜드 사이즈 추가');
  await ready();
  const name = String(brandName ?? '').trim();
  if (!name) throw new Error('브랜드명을 입력해 주세요.');
  const rows = await loadPizzaSizes();
  if (rows.some(row => row.brandName === name)) throw new Error('이미 있는 브랜드입니다.');
  const now = new Date().toISOString();
  await sharedBulkPut(STORE, [
    {
      id: `pzs-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      brandName: name,
      ...Object.fromEntries(PIZZA_SIZE_COLUMNS.map(({ key }) => [key, ''])),
      displayOrder: Math.max(0, ...rows.map(row => row.displayOrder || 0)) + 1,
      createdAt: now,
      updatedAt: now,
    },
  ]);
}

/** field는 'brandName' 또는 사이즈 키. 사이즈를 비우면 판매 안 함 */
export async function updatePizzaSize(id, field, value) {
  await assertActiveAdmin('브랜드 사이즈 수정');
  await ready();
  if (field !== 'brandName' && !PIZZA_SIZE_COLUMNS.some(column => column.key === field)) {
    throw new Error('수정할 칸 정보가 올바르지 않습니다.');
  }
  const text = String(value ?? '').trim();
  if (field === 'brandName' && !text) throw new Error('브랜드명을 입력해 주세요.');
  const rows = await loadPizzaSizes();
  const row = rows.find(item => item.id === id);
  if (!row) throw new Error('수정할 브랜드를 찾지 못했습니다.');
  if (field === 'brandName' && rows.some(item => item.id !== id && item.brandName === text)) {
    throw new Error('이미 있는 브랜드입니다.');
  }
  await sharedBulkPut(STORE, [{ ...row, [field]: text, updatedAt: new Date().toISOString() }]);
}

export async function removePizzaSizeBrand(id) {
  await assertActiveAdmin('브랜드 사이즈 삭제');
  await ready();
  await sharedRunTransaction([STORE], 'readwrite', tx => {
    tx.objectStore(STORE).delete(id);
  });
}
