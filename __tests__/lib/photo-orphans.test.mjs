import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const data = {};
const removed = [];
const now = Date.now();
const old = new Date(now - 10 * 24 * 60 * 60 * 1000).toISOString();
const recent = new Date(now - 60 * 60 * 1000).toISOString();

const keysTx = store => async (names, mode, work) =>
  work({
    objectStore: () => ({ getAllKeys: () => ({ result: (data[store] || []).map(r => r.id) }) }),
  });
const getById = async (store, id) => (data[store] || []).find(r => r.id === id);
const remove = async (store, id) => {
  removed.push(`${store}:${id}`);
  data[store] = data[store].filter(r => r.id !== id);
};

jest.unstable_mockModule('@/lib/db', () => ({
  getById,
  bulkPut: jest.fn(),
  getAll: async store => data[store] || [],
  hasStore: () => true,
  deleteById: remove,
  runTransaction: keysTx('ingredient_photos'),
}));
jest.unstable_mockModule('@/lib/db/shared', () => ({
  sharedGetById: getById,
  sharedBulkPut: jest.fn(),
  sharedGetAll: async store => data[store] || [],
  sharedHasStore: () => true,
  initSharedDB: jest.fn(),
  sharedDeleteById: remove,
  sharedRunTransaction: keysTx('note_photos'),
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin: jest.fn() }));
jest.unstable_mockModule('@/lib/image/resize', () => ({ makeThumbnail: jest.fn() }));

const orphans = await import('../../lib/image/photo-orphans.js');
const migration = await import('../../lib/image/photo-migration.js');

beforeEach(() => {
  removed.length = 0;
  for (const key of Object.keys(data)) delete data[key];
  data.menu_dev_notes = [{ id: 'n1', photos: [{ data: 't', photoId: 'p-used' }] }];
  data.sample_records = [{ id: 's1', photos: [{ data: 't', photoId: 'p-sample' }] }];
  data.market_research = [];
  data.cost_ingredients = [{ id: 'i1', photos: { package: { data: 't', photoId: 'i-used' } } }];
  data.note_photos = [
    { id: 'p-used', createdAt: old },
    { id: 'p-sample', createdAt: old },
    { id: 'p-orphan', createdAt: old },
    { id: 'p-new', createdAt: recent },
  ];
  data.ingredient_photos = [
    { id: 'i-used', createdAt: old },
    { id: 'i-orphan', createdAt: old },
  ];
});

describe('남은 사진 원본 정리', () => {
  test('기록이 가리키지 않고 하루가 지난 원본만 지울 대상이다', async () => {
    const plan = await orphans.readOrphanPhotoPlan(now);
    expect(plan.stores).toEqual({ note_photos: ['p-orphan'], ingredient_photos: ['i-orphan'] });
    expect(plan.total).toBe(2);
    expect(plan.recent).toBe(1);
  });

  test('정리하면 대상 원본만 지우고 쓰이는 원본은 남긴다', async () => {
    const count = await orphans.runOrphanPhotoCleanup();
    expect(count).toBe(2);
    expect(removed.sort()).toEqual(['ingredient_photos:i-orphan', 'note_photos:p-orphan']);
    expect(data.note_photos.map(r => r.id)).toEqual(['p-used', 'p-sample', 'p-new']);
  });
});

describe('분리 안 된 사진 용량', () => {
  test('photoId 없는 원본의 data 길이만 더한다', async () => {
    data.market_research = [{ id: 'm1', photos: [{ data: 'x'.repeat(100) }, { data: '' }] }];
    data.cost_ingredients.push({ id: 'i2', photos: { detail: { data: 'y'.repeat(30) } } });
    const plan = await migration.readPhotoMigrationPlan();
    expect(plan.total).toBe(2);
    expect(plan.bytes).toBe(130);
  });
});
