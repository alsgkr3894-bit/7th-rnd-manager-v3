import { describe, expect, test } from '@jest/globals';

import {
  applyStoreRowOperations,
  normalizeStoreRowOperations,
} from '../../lib/server/store-row-sync.js';
import { LAN_EXCLUDED_STORE_NAMES } from '../../lib/server/sensitive-stores.js';

// 한 INSERT에 묶인 행을 다시 꺼낸다(행마다 값 9개, 시각은 SQL에 직접 들어간다)
const insertedRows = sql => {
  const rows = [];
  for (let i = 0; i < sql.values.length; i += 9) {
    const [, brandId, storeName, scope, recordKey, legacyNumericId, json, dataHash, source] =
      sql.values.slice(i, i + 9);
    const data = JSON.parse(json);
    rows.push({ brandId, storeName, scope, recordKey, legacyNumericId, data, dataHash });
    rows.at(-1).sourceBackupId = source;
  }
  return rows;
};

// 저장 순번 비교(server_settings) — 기록이 없으면 모든 작업이 이긴다
const winsAll = async sql => sql.values.filter((_, i) => i % 3 === 0).map(key => ({ key }));
const noVersions = { findMany: async () => [] };

describe('server store row sync', () => {
  test('normalizes shared stores into the main brand', () => {
    const [operation] = normalizeStoreRowOperations({
      operations: [
        {
          type: 'upsert',
          brandId: 'china4',
          storeName: 'sample_records',
          recordKey: '10',
          data: { id: 10, title: 'sample' },
        },
      ],
    });

    expect(operation).toMatchObject({
      brandId: 'main',
      scope: 'SHARED',
      legacyNumericId: 10,
    });
    expect(operation.dataHash).toHaveLength(64);
  });

  test('applies clear, upsert, and delete operations in one transaction', async () => {
    const calls = [];
    const tx = {
      brand: {
        upsert: async args => calls.push(['brand.upsert', args]),
      },
      storeRow: {
        findUnique: async args => {
          calls.push(['storeRow.findUnique', args]);
          return null;
        },
        deleteMany: async args => calls.push(['storeRow.deleteMany', args]),
      },
      serverSetting: noVersions,
      $queryRaw: winsAll,
      $executeRaw: async sql => calls.push(['insert', sql]),
    };
    const prisma = {
      $transaction: async work => work(tx),
    };

    const result = await applyStoreRowOperations(prisma, {
      brandId: 'china4',
      operations: [
        { type: 'clear', storeName: 'cost_ingredients' },
        {
          type: 'upsert',
          storeName: 'cost_ingredients',
          recordKey: '7',
          data: { id: 7, ingredientName: 'Cheese' },
        },
        { type: 'delete', storeName: 'cost_ingredients', recordKey: '6' },
      ],
    });

    expect(result).toMatchObject({ ok: true, applied: 3, upserted: 1, deleted: 1, cleared: 1 });
    expect(calls.map(([name]) => name)).toEqual([
      'brand.upsert',
      'storeRow.deleteMany',
      'insert',
      'storeRow.deleteMany',
    ]);
    expect(insertedRows(calls[2][1])).toEqual([
      expect.objectContaining({
        brandId: 'china4',
        storeName: 'cost_ingredients',
        scope: 'BRAND',
        recordKey: '7',
        legacyNumericId: 7,
        data: { id: 7, ingredientName: 'Cheese' },
        sourceBackupId: null,
      }),
    ]);
    expect(calls[2][1].text).toContain('ON CONFLICT ("brand_id", "store_name", "record_key")');
    expect(calls[3][1].where).toEqual({
      brandId: 'china4',
      storeName: 'cost_ingredients',
      recordKey: { in: ['6'] },
    });
  });

  test('does not overwrite an unknown-origin row when a browser id collides', async () => {
    const state = new Map();
    const keyOf = ({ brandId, storeName, recordKey }) => `${brandId}:${storeName}:${recordKey}`;
    state.set('main:sample_records:1', {
      brandId: 'main',
      storeName: 'sample_records',
      recordKey: '1',
      sourceBackupId: null,
      dataHash: 'old-hash',
      data: { id: 1, title: 'Original note' },
    });

    const tx = {
      brand: {
        upsert: async () => {},
      },
      storeRow: {
        findUnique: async args => {
          const unique = args.where.brandId_storeName_recordKey;
          const row = state.get(keyOf(unique));
          if (!row) return null;
          return {
            dataHash: row.dataHash,
            sourceBackupId: row.sourceBackupId,
          };
        },
        deleteMany: async () => {},
      },
      serverSetting: noVersions,
      $queryRaw: winsAll,
      $executeRaw: async sql => {
        for (const row of insertedRows(sql)) state.set(keyOf(row), row);
      },
    };
    const prisma = {
      $transaction: async work => work(tx),
    };

    await applyStoreRowOperations(prisma, {
      operations: [
        {
          type: 'upsert',
          clientId: 'browser:fresh-profile',
          brandId: 'china4',
          storeName: 'sample_records',
          recordKey: '1',
          data: { id: 1, title: 'Fresh browser note' },
        },
      ],
    });

    expect(state.get('main:sample_records:1').data.title).toBe('Original note');
    const collisionRows = Array.from(state.values()).filter(
      row => row.data?.title === 'Fresh browser note'
    );
    expect(collisionRows).toHaveLength(1);
    expect(collisionRows[0].recordKey).toContain('__client:');
    expect(collisionRows[0].sourceBackupId).toBe('client:browser:fresh-profile');
  });
});

// 이 API에는 인증이 없다. 평문 비밀번호가 든 store가 쓰기(upsert/delete/clear)로도
// 생성·수정·삭제되면 안 된다 — 읽기 차단(server-store-row-read.test.mjs)과 짝을 이룬다.
describe('민감 store 쓰기 차단', () => {
  test('로그인정보·법인카드는 upsert를 거부한다', () => {
    for (const storeName of LAN_EXCLUDED_STORE_NAMES) {
      expect(() =>
        normalizeStoreRowOperations({
          operations: [
            {
              type: 'upsert',
              storeName,
              recordKey: '1',
              data: { id: 1 },
            },
          ],
        })
      ).toThrow(/Unknown storeName/);
    }
  });

  test('로그인정보·법인카드는 clear를 거부한다', () => {
    for (const storeName of LAN_EXCLUDED_STORE_NAMES) {
      expect(() =>
        normalizeStoreRowOperations({
          operations: [{ type: 'clear', storeName }],
        })
      ).toThrow(/Unknown storeName/);
    }
  });

  test('일반 store는 계속 정상 처리된다(과도한 차단 방지)', () => {
    const [operation] = normalizeStoreRowOperations({
      operations: [
        {
          type: 'upsert',
          storeName: 'cost_ingredients',
          recordKey: '1',
          data: { id: 1, name: 'test' },
        },
      ],
    });
    expect(operation.storeName).toBe('cost_ingredients');
  });
});

describe('같은 작업을 다시 받아도 한 번만 적용한다', () => {
  function fakePrisma() {
    const ledger = new Set();
    const applied = [];
    let prunes = 0;
    const tx = {
      brand: { upsert: async () => {} },
      storeRow: {
        findUnique: async () => null,
        deleteMany: async args => applied.push(['delete', args.where.recordKey ?? '*']),
      },
      $executeRaw: async sql => {
        for (const row of insertedRows(sql)) applied.push(['upsert', row.recordKey]);
      },
      $queryRaw: winsAll,
      serverSetting: {
        ...noVersions,
        createManyAndReturn: async ({ data, skipDuplicates }) => {
          expect(skipDuplicates).toBe(true);
          return data.filter(row => !ledger.has(row.key) && ledger.add(row.key));
        },
        deleteMany: async ({ where }) => {
          expect(['sync-op', 'sync-ver']).toContain(where.category);
          if (where.category === 'sync-op') prunes += 1;
        },
      },
    };
    return {
      prisma: { $transaction: async work => work(tx) },
      applied,
      prunes: () => prunes,
    };
  }

  const upsert = (opId, recordKey) => ({
    type: 'upsert',
    opId,
    storeName: 'cost_ingredients',
    recordKey,
    data: { id: Number(recordKey) },
  });

  test('응답을 못 받아 다시 보낸 묶음은 적용하지 않는다', async () => {
    const server = fakePrisma();
    const payload = {
      operations: [{ type: 'clear', opId: 'a', storeName: 'cost_ingredients' }, upsert('b', '1')],
    };

    const first = await applyStoreRowOperations(server.prisma, payload);
    const again = await applyStoreRowOperations(server.prisma, payload);

    expect(first).toMatchObject({ applied: 2, duplicates: 0, cleared: 1, upserted: 1 });
    expect(again).toMatchObject({ applied: 0, duplicates: 2, cleared: 0, upserted: 0 });
    expect(server.applied).toEqual([
      ['delete', '*'],
      ['upsert', '1'],
    ]);
    expect(server.prunes()).toBeLessThanOrEqual(1);
  });

  test('일부만 새 작업이면 새 작업만, ID가 없는 작업은 항상 적용한다', async () => {
    const server = fakePrisma();
    await applyStoreRowOperations(server.prisma, { operations: [upsert('a', '1')] });

    const result = await applyStoreRowOperations(server.prisma, {
      operations: [upsert('a', '1'), upsert('b', '2'), upsert('b', '2'), upsert(undefined, '3')],
    });

    expect(result).toMatchObject({ applied: 2, duplicates: 2 });
    expect(server.applied.map(entry => entry[1])).toEqual(['1', '2', '3']);
  });

  test('너무 긴 작업 ID는 거절한다', () => {
    expect(() =>
      normalizeStoreRowOperations({ operations: [upsert('x'.repeat(81), '1')] })
    ).toThrow('Invalid opId.');
  });
});

describe('묶어서 적용 — 순서와 결과는 하나씩 적용할 때와 같다', () => {
  function recorder() {
    const log = [];
    let options;
    const tx = {
      brand: { upsert: async () => {} },
      storeRow: {
        findUnique: async () => null,
        deleteMany: async ({ where }) =>
          log.push(['delete', where.storeName, where.recordKey?.in ?? '*']),
      },
      serverSetting: noVersions,
      $queryRaw: winsAll,
      $executeRaw: async sql => log.push(['insert', insertedRows(sql)]),
    };
    const prisma = {
      $transaction: async (work, given) => {
        options = given;
        return work(tx);
      },
    };
    return { prisma, log, options: () => options };
  }
  const put = (recordKey, name = 'x', storeName = 'cost_ingredients') => ({
    type: 'upsert',
    storeName,
    recordKey: String(recordKey),
    // 형식 규칙이 있는 store(menu_master·price_rows)는 필수 필드를 채운다. 그 밖은 크기를 그대로 둔다
    data:
      storeName === 'menu_master'
        ? { id: recordKey, name, menuCode: `C${recordKey}`, menuName: name }
        : storeName === 'price_rows'
          ? { id: recordKey, name, productCode: 'P', fileId: 1 }
          : { id: recordKey, name },
  });
  const del = (recordKey, storeName = 'cost_ingredients') => ({
    type: 'delete',
    storeName,
    recordKey: String(recordKey),
  });

  test('이어지는 저장은 100행씩 한 번에, 중간의 삭제·비우기는 제자리에서 실행한다', async () => {
    const server = recorder();
    const operations = [
      ...Array.from({ length: 150 }, (_, i) => put(i + 1)),
      del(1),
      del(2),
      del(3, 'menu_master'),
      { type: 'clear', storeName: 'price_rows' },
      put(9, 'y', 'price_rows'),
      put(4, 'z', 'menu_master'),
    ];

    const result = await applyStoreRowOperations(server.prisma, { operations });

    expect(
      server.log.map(([kind, a, b]) => (kind === 'insert' ? [kind, a.length] : [kind, a, b]))
    ).toEqual([
      ['insert', 100],
      ['insert', 50],
      ['delete', 'cost_ingredients', ['1', '2']],
      ['delete', 'menu_master', ['3']],
      ['delete', 'price_rows', '*'],
      ['insert', 2],
    ]);
    expect(result).toMatchObject({ applied: 156, upserted: 152, deleted: 3, cleared: 1 });
    expect(server.options()).toEqual({ maxWait: 10_000, timeout: 30_000 });
  });

  test('같은 행을 여러 번 저장하면 마지막 값만 넣는다', async () => {
    const server = recorder();
    await applyStoreRowOperations(server.prisma, {
      operations: [put(1, '처음'), put(2, '둘'), put(1, '마지막')],
    });

    expect(server.log).toHaveLength(1);
    expect(server.log[0][1].map(row => row.data.name)).toEqual(['마지막', '둘']);
  });

  test('삭제 뒤의 같은 행 저장은 삭제보다 나중에 실행한다', async () => {
    const server = recorder();
    await applyStoreRowOperations(server.prisma, {
      operations: [put(1, '옛'), del(1), put(1, '새')],
    });

    expect(server.log.map(entry => entry[0])).toEqual(['insert', 'delete', 'insert']);
    expect(server.log[2][1][0].data.name).toBe('새');
  });

  test('큰 행은 글자 수 상한에서 나눈다', async () => {
    const server = recorder();
    const photo = 'a'.repeat(400 * 1024);
    await applyStoreRowOperations(server.prisma, {
      operations: [1, 2, 3, 4, 5].map(id => put(id, photo)),
    });

    expect(server.log.map(entry => entry[1].length)).toEqual([2, 2, 1]);
  });
});

describe('저장 순번 — 늦게 도착한 오래된 저장은 최신 값을 덮지 않는다', () => {
  function versionedServer() {
    const rows = new Map();
    const versions = new Map();
    const tx = {
      brand: { upsert: async () => {} },
      storeRow: {
        findUnique: async () => null,
        deleteMany: async ({ where }) => {
          let count = 0;
          for (const [key, row] of rows) {
            if (row.storeName !== where.storeName) continue;
            if (where.recordKey?.in && !where.recordKey.in.includes(row.recordKey)) continue;
            if (where.recordKey?.notIn?.includes(row.recordKey)) continue;
            rows.delete(key);
            count += 1;
          }
          return { count };
        },
      },
      serverSetting: {
        findMany: async ({ where }) =>
          [...versions]
            .filter(([key]) =>
              where.key.in ? where.key.in.includes(key) : key.startsWith(where.key.startsWith)
            )
            .map(([key, value]) => ({ key, value })),
      },
      $queryRaw: async sql => {
        const won = [];
        for (let i = 0; i < sql.values.length; i += 3) {
          const key = sql.values[i];
          const next = JSON.parse(sql.values[i + 1]);
          if ((versions.get(key)?.v ?? 0) <= next.v) {
            versions.set(key, next);
            won.push({ key });
          }
        }
        return won;
      },
      $executeRaw: async sql => {
        for (const row of insertedRows(sql)) rows.set(row.recordKey, row);
      },
    };
    return {
      prisma: { $transaction: async work => work(tx) },
      rows,
      versions,
      send: operations =>
        applyStoreRowOperations(
          { $transaction: async work => work(tx) },
          {
            operations,
          }
        ),
    };
  }
  const put = (recordKey, name, version) => ({
    type: 'upsert',
    storeName: 'cost_ingredients',
    recordKey,
    data: { id: Number(recordKey), name },
    ...(version === undefined ? {} : { version }),
  });
  const T = 1_700_000_000_000;

  test('같은 행에 더 오래된 저장이 나중에 오면 충돌 목록으로 보내고 최신 값을 지킨다', async () => {
    const server = versionedServer();
    await server.send([put('1', '새 값', T + 2)]);
    const result = await server.send([put('1', '옛 값', T + 1)]);

    expect(result).toMatchObject({ stale: 1, upserted: 0 });
    expect(server.rows.get('1').data.name).toBe('새 값');
    const fork = [...server.rows.values()].find(row => row.recordKey.includes('__client:'));
    expect(fork.data.name).toBe('옛 값');
    expect(fork.recordKey.startsWith('1__client:')).toBe(true);
  });

  test('더 새로운 저장은 그대로 덮어쓴다', async () => {
    const server = versionedServer();
    await server.send([put('1', '처음', T + 1)]);
    const result = await server.send([put('1', '나중', T + 2)]);

    expect(result).toMatchObject({ stale: 0, upserted: 1 });
    expect(server.rows.get('1').data.name).toBe('나중');
    expect(server.rows.size).toBe(1);
  });

  test('순번이 없는 예전 작업은 기록이 없을 때만 적용하고, 순번이 있는 저장 뒤에 오면 막는다', async () => {
    const server = versionedServer();
    expect(await server.send([put('1', '예전 브라우저')])).toMatchObject({ stale: 0 });
    expect(server.rows.get('1').data.name).toBe('예전 브라우저');

    await server.send([put('1', '새 값', T + 1)]);
    expect(await server.send([put('1', '밀린 예전 작업')])).toMatchObject({ stale: 1 });
    expect(server.rows.get('1').data.name).toBe('새 값');
  });

  test('오래된 삭제는 새 저장을 지우지 않는다', async () => {
    const server = versionedServer();
    await server.send([put('1', '새 값', T + 5)]);
    const result = await server.send([
      { type: 'delete', storeName: 'cost_ingredients', recordKey: '1', version: T + 3 },
    ]);

    expect(result).toMatchObject({ stale: 1, deleted: 0 });
    expect(server.rows.get('1').data.name).toBe('새 값');
  });

  test('삭제보다 오래된 저장은 지운 행을 되살리지 않는다', async () => {
    const server = versionedServer();
    await server.send([put('1', '처음', T + 1)]);
    await server.send([
      { type: 'delete', storeName: 'cost_ingredients', recordKey: '1', version: T + 5 },
    ]);
    const result = await server.send([put('1', '밀린 저장', T + 3)]);

    expect(result).toMatchObject({ stale: 1 });
    expect(server.rows.has('1')).toBe(false);
  });

  test('비우기는 그보다 나중에 저장된 행을 남기고, 비우기보다 오래된 저장은 막는다', async () => {
    const server = versionedServer();
    await server.send([put('1', '옛', T + 1), put('2', '새', T + 9)]);
    await server.send([{ type: 'clear', storeName: 'cost_ingredients', version: T + 5 }]);

    expect([...server.rows.keys()]).toEqual(['2']);
    expect(await server.send([put('3', '밀린 저장', T + 4)])).toMatchObject({ stale: 1 });
    expect(server.rows.has('3')).toBe(false);
    expect(
      await server.send([{ type: 'clear', storeName: 'cost_ingredients', version: T + 2 }])
    ).toMatchObject({ stale: 1, cleared: 0 });
    expect(server.rows.has('2')).toBe(true);
  });

  test('한 요청 안의 같은 행은 마지막 작업이 결과가 된다', async () => {
    const server = versionedServer();
    const result = await server.send([put('1', '처음', T + 1), put('1', '마지막', T + 2)]);

    expect(result).toMatchObject({ stale: 0 });
    expect(server.rows.get('1').data.name).toBe('마지막');
  });

  test('순번은 양의 정수여야 하고 하루 넘게 앞선 값은 거절한다', () => {
    for (const version of [-1, 1.5, '10', Date.now() + 2 * 24 * 60 * 60 * 1000]) {
      expect(() => normalizeStoreRowOperations({ operations: [put('1', 'x', version)] })).toThrow(
        'invalid version'
      );
    }
    expect(normalizeStoreRowOperations({ operations: [put('1', 'x', T)] })[0].version).toBe(T);
  });
});
