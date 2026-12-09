import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const rows = new Map();
const getById = jest.fn(async (store, id) => rows.get(`${store}:${id}`));
const bulkPut = jest.fn(async (store, list) => {
  for (const row of list) rows.set(`${store}:${row.id}`, row);
  return list.length;
});

jest.unstable_mockModule('@/lib/db', () => ({
  getById,
  bulkPut,
  getAll: jest.fn(),
  hasStore: () => true,
}));
jest.unstable_mockModule('@/lib/db/shared', () => ({
  sharedGetById: getById,
  sharedBulkPut: bulkPut,
  sharedGetAll: jest.fn(),
  sharedHasStore: () => true,
  initSharedDB: jest.fn(),
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin: jest.fn() }));
jest.unstable_mockModule('@/lib/image/resize', () => ({
  makeThumbnail: jest.fn(async data => `thumb:${data}`),
}));

const store = await import('../../lib/image/photo-store.js');
const migration = await import('../../lib/image/photo-migration.js');

beforeEach(() => {
  rows.clear();
});

describe('사진 원본 분리 저장', () => {
  test('새 사진은 원본을 사진 저장소에 두고 기록에는 미리보기와 photoId만 남긴다', async () => {
    const item = await store.storeNewPhoto(
      store.NOTE_PHOTO_STORE,
      { data: 'ORIGINAL', name: 'a.jpg', caption: '앞면' },
      { ownerStore: 'menu_dev_notes' }
    );
    expect(item.data).toBe('thumb:ORIGINAL');
    expect(item.caption).toBe('앞면');
    expect(rows.get(`note_photos:${item.photoId}`)).toMatchObject({
      data: 'ORIGINAL',
      ownerStore: 'menu_dev_notes',
    });
  });

  test('출력용 사본은 원본으로 바꾸고, 예전 방식 사진은 그대로 둔다', async () => {
    const item = await store.storeNewPhoto(store.NOTE_PHOTO_STORE, { data: 'ORIGINAL' }, {});
    const [record] = await store.withOriginalRecordPhotos([
      { id: 1, photos: [item, { data: 'LEGACY' }] },
    ]);
    expect(record.photos.map(photo => photo.data)).toEqual(['ORIGINAL', 'LEGACY']);
  });

  test('식자재 칸도 원본으로 바꾼다', async () => {
    const item = await store.storeNewPhoto(store.INGREDIENT_PHOTO_STORE, { data: 'PACK' }, {});
    const [row] = await store.withOriginalIngredientPhotos([
      { id: 1, photos: { packaging: item, detail: null, actual: null } },
    ]);
    expect(row.photos.packaging.data).toBe('PACK');
  });

  test('옮길 사진 수: photoId가 없는 사진만 센다(식자재는 대표 사진만 있는 옛 행 포함)', () => {
    expect(
      migration.countInlineNotePhotos({ photos: [{ data: 'A' }, { data: 't', photoId: 'x' }] })
    ).toBe(1);
    expect(migration.countInlineIngredientPhotos({ photo: { data: 'A' } })).toBe(1);
    expect(
      migration.countInlineIngredientPhotos({
        photos: { packaging: { data: 't', photoId: 'x' }, detail: { data: 'B' } },
      })
    ).toBe(1);
  });
});
