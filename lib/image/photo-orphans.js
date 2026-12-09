/**
 * lib/image/photo-orphans.js — 어느 기록도 가리키지 않는 사진 원본을 찾아 지운다(설정 > 시스템 > 사진 정리).
 *
 * 사진을 빼거나 작성을 취소하면 원본만 사진 저장소에 남는다. 다른 탭에서 아직 저장하지 않은
 * 작성 화면의 사진을 지우지 않도록, 올린 지 ORPHAN_GRACE_MS가 안 지난 원본은 남긴다.
 * 식자재 원본은 브랜드 DB라 지금 선택한 브랜드만 대상이다.
 */
import { deleteById, getById, hasStore, runTransaction } from '@/lib/db';
import {
  sharedDeleteById,
  sharedGetById,
  sharedHasStore,
  sharedRunTransaction,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { INGREDIENT_PHOTO_STORE, NOTE_PHOTO_STORE } from './photo-store';
import { NOTE_PHOTO_OWNER_STORES, readOwners } from './photo-migration';

export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
export const PHOTO_STORES = [NOTE_PHOTO_STORE, INGREDIENT_PHOTO_STORE];

const ACCESS = {
  [NOTE_PHOTO_STORE]: {
    has: sharedHasStore,
    run: sharedRunTransaction,
    get: sharedGetById,
    remove: sharedDeleteById,
  },
  [INGREDIENT_PHOTO_STORE]: {
    has: hasStore,
    run: runTransaction,
    get: getById,
    remove: deleteById,
  },
};

async function keysOf(storeName) {
  const { has, run } = ACCESS[storeName];
  if (!has(storeName)) return [];
  const request = await run([storeName], 'readonly', tx => tx.objectStore(storeName).getAllKeys());
  return request.result;
}

/** 기록들이 가리키는 원본 id(저장소별). */
export function collectReferencedPhotoIds({ notes, ingredients }) {
  const note = new Set();
  for (const store of NOTE_PHOTO_OWNER_STORES) {
    for (const record of notes[store] || []) {
      for (const photo of Array.isArray(record?.photos) ? record.photos : []) {
        if (photo?.photoId) note.add(photo.photoId);
      }
    }
  }
  const ingredient = new Set();
  for (const row of ingredients || []) {
    const slots = row?.photos && typeof row.photos === 'object' ? Object.values(row.photos) : [];
    for (const photo of [...slots, row?.photo]) {
      if (photo?.photoId) ingredient.add(photo.photoId);
    }
  }
  return { [NOTE_PHOTO_STORE]: note, [INGREDIENT_PHOTO_STORE]: ingredient };
}

/** 지울 원본 id와 최근이라 남기는 수. { stores: {저장소: [id]}, total, recent } */
export async function readOrphanPhotoPlan(now = Date.now()) {
  const referenced = collectReferencedPhotoIds(await readOwners());
  const stores = {};
  let recent = 0;
  for (const storeName of PHOTO_STORES) {
    stores[storeName] = [];
    for (const id of await keysOf(storeName)) {
      if (referenced[storeName].has(id)) continue;
      const row = await ACCESS[storeName].get(storeName, id);
      if (now - Date.parse(row?.createdAt) < ORPHAN_GRACE_MS) recent++;
      else stores[storeName].push(id);
    }
  }
  const total = Object.values(stores).reduce((sum, ids) => sum + ids.length, 0);
  return { stores, total, recent };
}

/** 계획을 다시 계산해 지운다. 지운 수를 돌려준다. */
export async function runOrphanPhotoCleanup() {
  await assertActiveAdmin('남은 사진 원본 정리');
  const { stores } = await readOrphanPhotoPlan();
  let removed = 0;
  for (const [storeName, ids] of Object.entries(stores)) {
    for (const id of ids) {
      await ACCESS[storeName].remove(storeName, id);
      removed++;
    }
  }
  return removed;
}
