import { afterEach, describe, expect, jest, test } from '@jest/globals';

jest.unstable_mockModule('@/lib/auth/server-role', () => ({
  getServerSessionRole: async () => 'admin',
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({
  assertActiveAdmin: async () => {},
}));

const { importAll } = await import('../../lib/db/operations.js');
const { WRITE_CHUNK_SIZE, replaceStoresInDbTransaction, writeStoresInDbTransaction } =
  await import('../../lib/db/backup.js');

const originalLocalStorage = globalThis.localStorage;

afterEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: originalLocalStorage,
  });
});

describe('importAll 구조 방어', () => {
  test('store 값이 배열이 아니면 복원을 건너뛰고 오류로 보고한다', async () => {
    const result = await importAll({ stores: { settings: {} } });

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.errors).toEqual([
      { store: 'settings', error: 'store 데이터가 배열이 아닙니다.' },
    ]);
  });

  test('store 배열에 객체가 아닌 레코드가 있으면 해당 store 복원을 건너뛴다', async () => {
    const result = await importAll({ stores: { settings: [{ id: 'ok' }, null, 'bad'] } });

    expect(result.imported).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.errors).toEqual([
      { store: 'settings', error: 'store 레코드가 객체가 아닙니다. index: 1, 2' },
    ]);
  });

  test('사전 검증 오류가 있으면 정상 store도 교체하지 않는다', async () => {
    const result = await importAll({
      stores: {
        sales_files: [{ id: 1 }],
        settings: {},
      },
    });

    expect(result).toEqual({
      imported: 0,
      skipped: 0,
      errors: [{ store: 'settings', error: 'store 데이터가 배열이 아닙니다.' }],
    });
  });

  test('현재 schema에서 제거된 legacy store는 복원 시 건너뛰고 데이터가 있으면 정보성으로 알린다', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await importAll({
        stores: {
          cost_recipes: [{ id: 1 }],
          cost_pizza_detail: [{ id: 2 }],
        },
      });

      expect(result.imported).toBe(0);
      expect(result.skipped).toBe(2);
      // 데이터가 있는 legacy store는 조용히 넘기지 않고 __legacy_skipped__로 사용자에게 알린다.
      expect(result.errors).toEqual([
        { store: '__legacy_skipped__', error: expect.stringContaining('cost_recipes') },
        { store: '__legacy_skipped__', error: expect.stringContaining('cost_pizza_detail') },
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('데이터가 없는 legacy store는 조용히 건너뛴다(정보성 알림 없음)', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await importAll({
        stores: {
          cost_recipes: [],
        },
      });

      expect(result).toEqual({ imported: 0, skipped: 1, errors: [] });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('localStorage 복원 실패는 결과 errors에 보고한다', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        setItem() {
          throw new Error('quota');
        },
      },
    });

    try {
      const result = await importAll({
        stores: {},
        localStorage: {
          'v3:profile': 'profile',
        },
      });

      expect(result).toEqual({
        imported: 0,
        skipped: 0,
        errors: [
          {
            store: 'localStorage',
            error: 'localStorage 복원 실패 1건: v3:profile',
          },
        ],
      });
    } finally {
      warnSpy.mockRestore();
    }
  });

  test('같은 DB의 여러 store는 하나의 교체 트랜잭션으로 묶는다', async () => {
    const state = {
      sales_files: [{ id: 1, year: 2026, month: 5 }],
      sales_rows: [{ id: 10, fileId: 1 }],
    };
    const db = makeFakeDb(state);

    const result = await replaceStoresInDbTransaction(db, [
      ['sales_files', [{ id: 2, year: 2026, month: 6 }]],
      ['sales_rows', [{ id: 20, fileId: 2 }]],
    ]);

    expect(result).toEqual({ sales_files: 1, sales_rows: 1 });
    expect(db.transactions).toEqual([[['sales_files', 'sales_rows'], 'readwrite']]);
    expect(state).toEqual({
      sales_files: [{ id: 2, year: 2026, month: 6 }],
      sales_rows: [{ id: 20, fileId: 2 }],
    });
  });

  test('store 그룹 교체 중 실패하면 같은 DB의 기존 데이터는 유지된다', async () => {
    const state = {
      sales_files: [{ id: 1, year: 2026, month: 5 }],
      sales_rows: [{ id: 10, fileId: 1 }],
    };
    const db = makeFakeDb(state, { failOnStore: 'sales_rows' });

    await expect(
      replaceStoresInDbTransaction(db, [
        ['sales_files', [{ id: 2, year: 2026, month: 6 }]],
        ['sales_rows', [{ id: 20, fileId: 2 }]],
      ])
    ).rejects.toThrow('put failed: sales_rows');

    expect(state).toEqual({
      sales_files: [{ id: 1, year: 2026, month: 5 }],
      sales_rows: [{ id: 10, fileId: 1 }],
    });
  });

  // 하이드레이션은 서버에서 여러 페이지를 이어 받으므로, 첫 페이지만 clear하고
  // 이후 페이지는 기존 행에 덧붙여야 한다.
  test('clear:false면 기존 행을 지우지 않고 이어 붙인다', async () => {
    const state = { sales_rows: [{ id: 10, fileId: 1 }] };
    const db = makeFakeDb(state);

    await writeStoresInDbTransaction(db, [['sales_rows', [{ id: 20, fileId: 2 }]]], {
      clear: false,
    });

    expect(state.sales_rows).toEqual([
      { id: 10, fileId: 1 },
      { id: 20, fileId: 2 },
    ]);
  });

  // 2026-11-26: 요청을 한꺼번에 넣으면 복원 중 새로고침 뒤 수 분 동안 DB 읽기가 막혔다.
  test('많은 행은 앞 묶음이 끝난 뒤에 나눠 넣고, 같은 트랜잭션에서 모두 적용한다', async () => {
    const rows = Array.from({ length: WRITE_CHUNK_SIZE * 2 + 10 }, (_, i) => ({ id: i }));
    const queuedPerTurn = [];
    const queuedStores = [];
    let written = 0;
    let transactions = 0;
    const db = {
      transaction() {
        transactions += 1;
        const tx = { abort() {} };
        const request = () => {
          const req = {};
          // 실제 IDB처럼 요청 완료는 다음 차례에 알린다
          setImmediate(() => req.onsuccess?.());
          return req;
        };
        tx.objectStore = () => ({
          clear: request,
          put: () => {
            written += 1;
            return request();
          },
        });
        const watch = () => {
          queuedPerTurn.push(written);
          if (written < rows.length) setImmediate(watch);
          else setImmediate(() => setImmediate(() => tx.oncomplete()));
        };
        queueMicrotask(watch);
        return tx;
      },
    };

    const result = await writeStoresInDbTransaction(db, [['sales_rows', rows]], {
      syncToServer: false,
      onStoreQueued: name => queuedStores.push(name),
    });

    expect(result).toEqual({ sales_rows: rows.length });
    expect(transactions).toBe(1);
    expect(queuedStores).toEqual(['sales_rows']);
    // 첫 차례에는 한 묶음(clear 포함)만 들어가 있다
    expect(queuedPerTurn[0]).toBe(WRITE_CHUNK_SIZE - 1);
  });

  test('clear 기본값은 true라 기존 동작과 같다', async () => {
    const state = { sales_rows: [{ id: 10, fileId: 1 }] };
    const db = makeFakeDb(state);

    await writeStoresInDbTransaction(db, [['sales_rows', [{ id: 20, fileId: 2 }]]]);

    expect(state.sales_rows).toEqual([{ id: 20, fileId: 2 }]);
  });
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function makeFakeDb(state, options = {}) {
  const transactions = [];
  return {
    transactions,
    transaction(storeNames, mode) {
      const stores = Array.isArray(storeNames) ? storeNames : [storeNames];
      transactions.push([stores, mode]);
      const draft = clone(state);
      const tx = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        abort() {
          tx.error = tx.error || new Error('transaction aborted');
        },
        objectStore(storeName) {
          // 실제 IDB의 clear()/put()은 IDBRequest를 반환한다(onerror 설정 가능).
          return {
            clear() {
              draft[storeName] = [];
              return { onerror: null };
            },
            put(record) {
              if (options.failOnStore === storeName) {
                throw new Error(`put failed: ${storeName}`);
              }
              draft[storeName].push(clone(record));
              return { onerror: null };
            },
          };
        },
      };
      setTimeout(() => {
        if (tx.error) {
          tx.onabort?.();
          return;
        }
        for (const storeName of stores) {
          state[storeName] = draft[storeName];
        }
        tx.oncomplete?.();
      }, 0);
      return tx;
    },
  };
}
