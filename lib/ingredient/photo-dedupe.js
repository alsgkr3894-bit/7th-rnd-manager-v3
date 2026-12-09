/**
 * lib/ingredient/photo-dedupe.js — 식자재 행에 중복 저장된 대표 사진(photo)을 지운다.
 *
 * 대표 사진은 photos 슬롯(포장·상세·실물) 중 하나를 그대로 복사한 값이라, 지워도 화면·출력은
 * photos에서 같은 사진을 꺼내 쓴다. photo가 어느 슬롯과도 다른 사진이면 지우지 않고 건너뛴다.
 * 사진 분리(lib/image/photo-migration.js)가 식자재 행을 옮기기 전에 쓴다.
 */
import { INGREDIENT_PHOTO_KEYS, normalizeIngredientPhotos } from './photos';

export function planIngredientPhotoDedupe(rows) {
  const targets = [];
  let skipped = 0;
  for (const row of rows) {
    const legacy = row?.photo?.data;
    if (!legacy) continue;
    const photos = normalizeIngredientPhotos(row.photos, row.photo);
    if (!INGREDIENT_PHOTO_KEYS.some(key => photos[key]?.data === legacy)) {
      skipped += 1;
      continue;
    }
    targets.push({ ...row, photos, photo: null });
  }
  return { targets, skipped };
}
