/**
 * lib/image/photo-store.js — 사진 원본을 기록과 따로 저장하고 꺼낸다.
 *
 * 기록의 사진 항목은 { data: 작은 미리보기, photoId, name, … } 이고 원본은 사진 저장소에 있다.
 * photoId가 없는 항목은 예전 방식(data = 원본)이라 그대로 쓴다.
 * - note_photos       : 노트·샘플·시장조사(공유 DB)
 * - ingredient_photos : 식자재(브랜드 DB)
 */
import { bulkPut, getById } from '@/lib/db';
import { sharedBulkPut, sharedGetById } from '@/lib/db/shared';
import { makeThumbnail } from './resize';

export const NOTE_PHOTO_STORE = 'note_photos';
export const INGREDIENT_PHOTO_STORE = 'ingredient_photos';

const ACCESS = {
  [NOTE_PHOTO_STORE]: { get: sharedGetById, bulkPut: sharedBulkPut },
  [INGREDIENT_PHOTO_STORE]: { get: getById, bulkPut },
};

function access(storeName) {
  const found = ACCESS[storeName];
  if (!found) throw new Error(`알 수 없는 사진 저장소: ${storeName}`);
  return found;
}

export function isExternalPhoto(photo) {
  return Boolean(photo?.photoId);
}

/**
 * 원본이 든 사진 항목 → { item: 미리보기·photoId로 바꾼 항목, original: 사진 저장소 행 }.
 * 저장은 하지 않는다 — 호출부가 원본 행을 먼저 저장한 뒤 기록을 저장한다.
 */
export async function splitPhoto(photo, owner) {
  const id = crypto.randomUUID();
  const thumb = await makeThumbnail(photo.data);
  return {
    item: { ...photo, data: thumb, photoId: id },
    original: {
      id,
      ...owner,
      data: photo.data,
      name: String(photo.name || ''),
      createdAt: new Date().toISOString(),
    },
  };
}

export function saveOriginals(storeName, originals) {
  return access(storeName).bulkPut(storeName, originals);
}

/** 새로 올린 사진 한 장: 원본을 바로 저장하고 기록에 넣을 항목을 돌려준다. */
export async function storeNewPhoto(storeName, photo, owner) {
  const { item, original } = await splitPhoto(photo, owner);
  await saveOriginals(storeName, [original]);
  return item;
}

/** 사진 항목의 원본 data URL. 원본 행이 없으면 미리보기를 쓰고 경고를 남긴다. */
export async function loadOriginalData(storeName, photo) {
  if (!isExternalPhoto(photo)) return photo?.data || '';
  const row = await access(storeName).get(storeName, photo.photoId);
  if (row?.data) return row.data;
  console.warn('[photo] 원본 사진을 찾지 못해 미리보기를 씁니다');
  return photo.data || '';
}

/** 기록마다 photos 배열을 원본으로 바꾼 사본(노트·샘플·시장조사 출력용). */
export function withOriginalRecordPhotos(records) {
  return Promise.all(
    (Array.isArray(records) ? records : []).map(async record =>
      Array.isArray(record?.photos) && record.photos.some(isExternalPhoto)
        ? { ...record, photos: await withOriginalPhotos(NOTE_PHOTO_STORE, record.photos) }
        : record
    )
  );
}

/** 식자재 행마다 포장·상세·실물 칸을 원본으로 바꾼 사본(사진 카드 출력용). */
export function withOriginalIngredientPhotos(rows) {
  return Promise.all(
    (Array.isArray(rows) ? rows : []).map(async row => {
      const slots = row?.photos && typeof row.photos === 'object' ? row.photos : null;
      if (!slots || !Object.values(slots).some(isExternalPhoto)) return row;
      const photos = {};
      for (const [key, photo] of Object.entries(slots)) {
        photos[key] = isExternalPhoto(photo)
          ? { ...photo, data: await loadOriginalData(INGREDIENT_PHOTO_STORE, photo) }
          : photo;
      }
      return { ...row, photos };
    })
  );
}

/** 사진 배열을 원본으로 바꾼 사본(출력·확대 보기용). */
export function withOriginalPhotos(storeName, photos) {
  return Promise.all(
    (Array.isArray(photos) ? photos : []).map(async photo =>
      isExternalPhoto(photo) ? { ...photo, data: await loadOriginalData(storeName, photo) } : photo
    )
  );
}
