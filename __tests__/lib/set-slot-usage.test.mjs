import { describe, expect, jest, test } from '@jest/globals';

const rows = [
  { setCode: 'SET-1', slots: [{ menuCodes: ['P-001', 'P-002'] }] },
  { setCode: 'SET-2', slots: [{ menuCodes: ['P-003'] }, { menuCodes: ['P-001'] }] },
  { setCode: 'SET-3', slots: [] },
];
jest.unstable_mockModule('@/lib/db', () => ({
  hasStore: () => true,
  getAll: async () => rows,
}));

const { findSetCodesUsingMenu } = await import('../../lib/menu-master/set-slot-usage.js');

describe('세트 구성에서 쓰는 메뉴 찾기', () => {
  test('메뉴코드가 들어 있는 세트만 돌려준다', async () => {
    await expect(findSetCodesUsingMenu('P-001')).resolves.toEqual(['SET-1', 'SET-2']);
    await expect(findSetCodesUsingMenu('P-999')).resolves.toEqual([]);
    await expect(findSetCodesUsingMenu('')).resolves.toEqual([]);
  });
});
