/**
 * lib/image/photo-migration.js — 기록 안에 든 사진 원본을 사진 저장소로 옮긴다(설정 > 시스템 > 사진 정리).
 *
 * 기록 하나씩: 원본을 사진 저장소에 먼저 저장하고, 그다음 기록의 사진 항목을 미리보기+photoId로 바꿔
 * 저장한다. 중간에 끊겨도 옮긴 기록은 photoId가 있어 다음 실행 때 건너뛴다.
 */
import { bulkPut, getAll, hasStore } from '@/lib/db';
import { sharedBulkPut, sharedGetAll, sharedHasStore, initSharedDB } from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import {
  INGREDIENT_PHOTO_STORE,
  NOTE_PHOTO_STORE,
  isExternalPhoto,
  saveOriginals,
  splitPhoto,
} from './photo-store';
import { planIngredientPhotoDedupe } from '@/lib/ingredient/photo-dedupe';
import { normalizeIngredientPhotos } from '@/lib/ingredient/photos';

export const NOTE_PHOTO_OWNER_STORES = [
  'menu_dev_notes',
  'sample_records',
  'market_research',
  'promo_records',
];
export const INGREDIENT_OWNER_STORE = 'cost_ingredients';
export const PHOTO_MIGRATION_STORES = [...NOTE_PHOTO_OWNER_STORES, INGREDIENT_OWNER_STORE];

const needsMove = photo => Boolean(photo?.data) && !isExternalPhoto(photo);

/** 기록 안 원본이 이만큼 쌓이면 상단 알림으로 사진 분리를 권한다(data URL 글자 수 기준). */
export const PHOTO_SPLIT_ALERT_BYTES = 20 * 1024 * 1024;

const inlineBytes = photos =>
  photos.filter(needsMove).reduce((sum, photo) => sum + photo.data.length, 0);

export function countInlineNotePhotos(record) {
  return (Array.isArray(record?.photos) ? record.photos : []).filter(needsMove).length;
}

export function countInlineIngredientPhotos(row) {
  return Object.values(normalizeIngredientPhotos(row?.photos, row?.photo)).filter(needsMove).length;
}

/** 대표 사진 사본(1단계 대상)도 함께 정리한 행. 칸과 다른 대표 사진은 그대로 둔다. */
function withoutDuplicatePrimary(row) {
  const { targets } = planIngredientPhotoDedupe([row]);
  return targets[0] || { ...row, photos: normalizeIngredientPhotos(row.photos, row.photo) };
}

export async function readOwners() {
  await initSharedDB();
  const notes = {};
  for (const store of NOTE_PHOTO_OWNER_STORES) {
    notes[store] = sharedHasStore(store) ? await sharedGetAll(store) : [];
  }
  const ingredients = hasStore(INGREDIENT_OWNER_STORE) ? await getAll(INGREDIENT_OWNER_STORE) : [];
  return { notes, ingredients };
}

/** 옮길 사진 수(저장소별). */
export async function readPhotoMigrationPlan() {
  const { notes, ingredients } = await readOwners();
  const counts = {};
  for (const store of NOTE_PHOTO_OWNER_STORES) {
    counts[store] = notes[store].reduce((sum, row) => sum + countInlineNotePhotos(row), 0);
  }
  counts[INGREDIENT_OWNER_STORE] = ingredients.reduce(
    (sum, row) => sum + countInlineIngredientPhotos(row),
    0
  );
  let bytes = 0;
  for (const store of NOTE_PHOTO_OWNER_STORES) {
    for (const row of notes[store])
      bytes += inlineBytes(Array.isArray(row?.photos) ? row.photos : []);
  }
  for (const row of ingredients) {
    bytes += inlineBytes(Object.values(normalizeIngredientPhotos(row?.photos, row?.photo)));
  }
  return { counts, total: Object.values(counts).reduce((a, b) => a + b, 0), bytes };
}

async function moveNoteRecord(store, record) {
  const originals = [];
  const photos = [];
  for (const photo of record.photos) {
    if (!needsMove(photo)) {
      photos.push(photo);
      continue;
    }
    const { item, original } = await splitPhoto(photo, { ownerStore: store, ownerId: record.id });
    originals.push(original);
    photos.push(item);
  }
  await saveOriginals(NOTE_PHOTO_STORE, originals);
  await sharedBulkPut(store, [{ ...record, photos }]);
  return originals.length;
}

async function moveIngredientRow(source) {
  const row = withoutDuplicatePrimary(source);
  const originals = [];
  const photos = { ...row.photos };
  for (const [key, photo] of Object.entries(row.photos)) {
    if (!needsMove(photo)) continue;
    const { item, original } = await splitPhoto(photo, {
      ownerStore: INGREDIENT_OWNER_STORE,
      ownerId: row.id,
    });
    originals.push(original);
    photos[key] = item;
  }
  await saveOriginals(INGREDIENT_PHOTO_STORE, originals);
  await bulkPut(INGREDIENT_OWNER_STORE, [{ ...row, photos }]);
  return originals.length;
}

/** 전부 옮긴다. onProgress(옮긴 사진 수)를 기록마다 부른다. 옮긴 사진 수를 돌려준다. */
export async function runPhotoMigration(onProgress) {
  await assertActiveAdmin('사진 분리');
  const { notes, ingredients } = await readOwners();
  let moved = 0;
  for (const store of NOTE_PHOTO_OWNER_STORES) {
    for (const record of notes[store]) {
      if (countInlineNotePhotos(record) === 0) continue;
      moved += await moveNoteRecord(store, record);
      onProgress?.(moved);
    }
  }
  for (const row of ingredients) {
    if (countInlineIngredientPhotos(row) === 0) continue;
    moved += await moveIngredientRow(row);
    onProgress?.(moved);
  }
  return moved;
}
