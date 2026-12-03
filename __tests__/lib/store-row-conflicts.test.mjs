import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

import {
  baseKeyOfForked,
  diffRecords,
  listStoreRowConflicts,
  resolveStoreRowConflict,
  summarizeValue,
} from '../../lib/server/store-row-conflicts.js';
import { StoreRowValidationError } from '../../lib/server/store-row-sync.js';

// 행을 메모리에 두는 가짜 prisma — 필요한 호출(count/findMany/findUnique/update/delete)만 구현한다
function fakePrisma(initial) {
  const rows = initial.map((row, index) => ({
    id: `r${index}`,
    brandId: 'main',
    dataHash: null,
    legacyNumericId: null,
    sourceBackupId: null,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...row,
  }));
  const matches = (row, where) => {
    if (!where) return true;
    if (where.OR && !where.OR.some(part => matches(row, part))) return false;
    if (where.brandId && row.brandId !== where.brandId) return false;
    if (where.storeName) {
      if (typeof where.storeName === 'string' && row.storeName !== where.storeName) return false;
      if (where.storeName.in && !where.storeName.in.includes(row.storeName)) return false;
    }
    if (typeof where.recordKey === 'string' && row.recordKey !== where.recordKey) return false;
    if (where.recordKey?.contains && !row.recordKey.includes(where.recordKey.contains)) {
      return false;
    }
    return true;
  };
  const byUnique = ({ brandId_storeName_recordKey: key }) =>
    rows.find(
      row =>
        row.brandId === key.brandId &&
        row.storeName === key.storeName &&
        row.recordKey === key.recordKey
    ) ?? null;
  const storeRow = {
    count: async ({ where }) => rows.filter(row => matches(row, where)).length,
    findMany: async ({ where, take }) =>
      rows.filter(row => matches(row, where)).slice(0, take ?? rows.length),
    findUnique: async ({ where }) => byUnique(where),
    update: async ({ where, data }) => {
      const row = rows.find(r => r.id === where.id);
      Object.assign(row, data);
      return row;
    },
    delete: async ({ where }) => {
      rows.splice(
        rows.findIndex(r => r.id === where.id),
        1
      );
    },
  };
  return { rows, storeRow, $transaction: async work => work({ storeRow }) };
}

const FORK = 'A-1__client:abcd1234abcd1234';
const menu = (menuCode, menuName, price) => ({ menuCode, menuName, price });

describe('충돌 분기 행 비교·해결', () => {
  test('원래 키를 분기 키에서 되찾는다', () => {
    expect(baseKeyOfForked(FORK)).toBe('A-1');
    expect(baseKeyOfForked('A-1')).toBeNull();
  });

  test('값 요약은 사진·긴 문자열·목록을 줄인다', () => {
    expect(summarizeValue('data:image/png;base64,AAAA')).toContain('이미지');
    expect(summarizeValue('가'.repeat(500)).length).toBeLessThan(200);
    expect(summarizeValue([1, 2, 3])).toBe('[목록 3개]');
    expect(summarizeValue(null)).toBeNull();
  });

  test('필드 단위로 다른 것만 비교하고 한쪽에만 있는 필드도 보인다', () => {
    expect(
      diffRecords({ a: 1, b: 'x', same: true }, { a: 2, b: 'x', same: true, only: 5 })
    ).toEqual([
      { field: 'a', base: 1, fork: 2 },
      { field: 'only', base: null, fork: 5 },
    ]);
  });

  test('목록은 분기 행과 기본 행의 차이를 함께 돌려준다', async () => {
    const prisma = fakePrisma([
      { storeName: 'menu_master', recordKey: 'A-1', data: menu('A-1', '불고기', 1000) },
      {
        storeName: 'menu_master',
        recordKey: FORK,
        data: menu('A-1', '불고기', 1200),
        sourceBackupId: 'client:abc',
      },
      { storeName: 'menu_master', recordKey: 'B-1', data: menu('B-1', '콤비', 900) },
    ]);
    const result = await listStoreRowConflicts(prisma, { brandId: 'main' });
    expect(result.total).toBe(1);
    expect(result.conflicts[0]).toMatchObject({
      storeName: 'menu_master',
      baseKey: 'A-1',
      forkedKey: FORK,
      baseExists: true,
      source: 'client:abc',
      diffs: [{ field: 'price', base: 1000, fork: 1200 }],
    });
  });

  test('keep-base는 분기 행만 지운다', async () => {
    const prisma = fakePrisma([
      { storeName: 'menu_master', recordKey: 'A-1', data: menu('A-1', '불고기', 1000) },
      { storeName: 'menu_master', recordKey: FORK, data: menu('A-1', '불고기', 1200) },
    ]);
    await resolveStoreRowConflict(prisma, {
      brandId: 'main',
      storeName: 'menu_master',
      forkedKey: FORK,
      resolution: 'keep-base',
    });
    expect(prisma.rows.map(row => row.recordKey)).toEqual(['A-1']);
    expect(prisma.rows[0].data.price).toBe(1000);
  });

  test('adopt-fork는 기본 행을 분기 값으로 바꾸고 분기 행을 지운다', async () => {
    const prisma = fakePrisma([
      { storeName: 'menu_master', recordKey: 'A-1', data: menu('A-1', '불고기', 1000) },
      {
        storeName: 'menu_master',
        recordKey: FORK,
        data: menu('A-1', '불고기', 1200),
        dataHash: 'h2',
        sourceBackupId: 'client:abc',
      },
    ]);
    await resolveStoreRowConflict(prisma, {
      brandId: 'main',
      storeName: 'menu_master',
      forkedKey: FORK,
      resolution: 'adopt-fork',
    });
    expect(prisma.rows).toHaveLength(1);
    expect(prisma.rows[0]).toMatchObject({
      recordKey: 'A-1',
      dataHash: 'h2',
      sourceBackupId: 'client:abc',
      data: { price: 1200 },
    });
  });

  test('기본 행이 없으면 분기 행의 키를 원래 키로 되돌린다', async () => {
    const prisma = fakePrisma([
      { storeName: 'menu_master', recordKey: FORK, data: menu('A-1', '불고기', 1200) },
    ]);
    await resolveStoreRowConflict(prisma, {
      brandId: 'main',
      storeName: 'menu_master',
      forkedKey: FORK,
      resolution: 'adopt-fork',
    });
    expect(prisma.rows.map(row => row.recordKey)).toEqual(['A-1']);
  });

  test('형식이 어긋난 분기 값은 채택하지 않는다', async () => {
    const prisma = fakePrisma([
      { storeName: 'menu_master', recordKey: 'A-1', data: menu('A-1', '불고기', 1000) },
      { storeName: 'menu_master', recordKey: FORK, data: { menuName: '코드 없음' } },
    ]);
    await expect(
      resolveStoreRowConflict(prisma, {
        brandId: 'main',
        storeName: 'menu_master',
        forkedKey: FORK,
        resolution: 'adopt-fork',
      })
    ).rejects.toThrow(StoreRowValidationError);
    expect(prisma.rows).toHaveLength(2);
  });

  test('잘못된 요청은 영구 거절 오류로 막는다', async () => {
    const prisma = fakePrisma([]);
    const call = input => resolveStoreRowConflict(prisma, { brandId: 'main', ...input });
    await expect(
      call({ storeName: 'menu_master', forkedKey: FORK, resolution: 'x' })
    ).rejects.toThrow(StoreRowValidationError);
    await expect(
      call({ storeName: 'nope', forkedKey: FORK, resolution: 'keep-base' })
    ).rejects.toThrow(StoreRowValidationError);
    await expect(
      call({ storeName: 'menu_master', forkedKey: 'A-1', resolution: 'keep-base' })
    ).rejects.toThrow(StoreRowValidationError);
    // 이미 해결돼 없는 분기 행
    await expect(
      call({ storeName: 'menu_master', forkedKey: FORK, resolution: 'keep-base' })
    ).rejects.toThrow(/already resolved/);
  });

  test('API 경로와 화면이 연결돼 있고 샌드박스 쓰기를 막는다', () => {
    const route = readFileSync('app/api/db/conflicts/route.js', 'utf8');
    expect(route).toContain("process.env.RND_SANDBOX_REJECT_WRITES === '1'");
    expect(route).toContain('assertAuthenticatedRequest(request)');
    const page = readFileSync('app/settings/sync/page.jsx', 'utf8');
    expect(page).toContain('<ConflictCard');
    expect(page).toContain('isAdmin && !forcedReadonly');
  });
});
