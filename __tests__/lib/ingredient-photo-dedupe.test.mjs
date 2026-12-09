import { describe, expect, jest, test } from '@jest/globals';

jest.unstable_mockModule('@/lib/db', () => ({
  getAll: jest.fn(),
  bulkPut: jest.fn(),
  hasStore: jest.fn(() => true),
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin: jest.fn() }));

const { planIngredientPhotoDedupe } = await import('../../lib/ingredient/photo-dedupe.js');
const { buildRecord } = await import('../../lib/ingredient/normalize.js');

const A = { data: 'data:image/jpeg;base64,AAA', name: 'a.jpg' };
const B = { data: 'data:image/jpeg;base64,BBB', name: 'b.jpg' };

describe('식자재 중복 사진 정리', () => {
  test('슬롯과 같은 대표 사진만 지우고 슬롯은 그대로 둔다', () => {
    const { targets, skipped } = planIngredientPhotoDedupe([
      { id: 1, photos: { packaging: A, detail: B, actual: null }, photo: A },
      { id: 2, photos: { packaging: null, detail: B, actual: null }, photo: B },
    ]);
    expect(skipped).toBe(0);
    expect(targets.map(row => row.photo)).toEqual([null, null]);
    expect(targets[0].photos).toEqual({ packaging: A, detail: B, actual: null });
    expect(targets[1].photos.detail).toEqual(B);
  });

  test('슬롯이 빈 옛 행은 대표 사진을 포장 칸으로 옮긴 뒤 지운다', () => {
    const { targets } = planIngredientPhotoDedupe([{ id: 3, photo: A }]);
    expect(targets[0].photos.packaging).toEqual(A);
    expect(targets[0].photo).toBeNull();
  });

  test('어느 슬롯과도 다른 대표 사진은 건너뛰고, 대표 사진이 없는 행은 대상이 아니다', () => {
    const { targets, skipped } = planIngredientPhotoDedupe([
      { id: 4, photos: { packaging: B, detail: null, actual: null }, photo: A },
      { id: 5, photos: { packaging: B, detail: null, actual: null }, photo: null },
    ]);
    expect(targets).toEqual([]);
    expect(skipped).toBe(1);
  });

  test('새로 저장하는 행에는 대표 사진 사본을 담지 않는다', () => {
    const record = buildRecord({ ingredientName: '치즈', photos: { packaging: A } });
    expect(record.photo).toBeNull();
    expect(record.photos.packaging).toEqual(A);
  });
});
