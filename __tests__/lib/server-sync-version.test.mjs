import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

const fetchAppJson = jest.fn();
const showToast = jest.fn();

jest.unstable_mockModule('@/lib/session', () => ({ fetchAppJson }));
jest.unstable_mockModule('@/components/Toast', () => ({ showToast }));
jest.unstable_mockModule('@/lib/active-brand', () => ({ getActiveBrandId: () => 'main' }));
jest.unstable_mockModule('@/lib/db/sync-mode', () => ({ isAuthoritativeClient: () => true }));
jest.unstable_mockModule('../../lib/db/sync-guard.js', () => ({
  isSyncGuardBlocked: () => false,
  isSyncGuardPending: () => false,
  getSyncGuardBrandId: () => 'main',
  ensureSyncGuardEvaluated: async () => ({ blocked: false }),
  noteSyncGuardHeld: () => {},
}));

const originalWindow = globalThis.window;
const originalLocalStorage = globalThis.localStorage;
let sync;
let storage;

const sent = () => fetchAppJson.mock.calls.flatMap(call => JSON.parse(call[1].body).operations);

beforeEach(async () => {
  jest.resetModules();
  fetchAppJson.mockReset();
  fetchAppJson.mockResolvedValue({ ok: true });
  showToast.mockReset();
  storage = {};
  globalThis.window = { addEventListener: () => {} };
  globalThis.localStorage = {
    getItem: key => storage[key] ?? null,
    setItem: (key, value) => {
      storage[key] = String(value);
    },
    removeItem: key => {
      delete storage[key];
    },
  };
  sync = await import('../../lib/db/server-sync.js');
});

afterEach(() => {
  globalThis.window = originalWindow;
  globalThis.localStorage = originalLocalStorage;
});

describe('저장 순번', () => {
  test('모든 작업에 늘어나기만 하는 순번을 붙이고, 다른 탭과 같은 저장소를 쓴다', async () => {
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1 });
    sync.queueStoreRowDelete('cost_ingredients', 2);
    sync.queueStoreClear('price_rows');
    await sync.drainServerStoreSyncQueue();

    const versions = sent().map(operation => operation.version);
    expect(versions.every(Number.isSafeInteger)).toBe(true);
    expect(versions).toEqual([...versions].sort((a, b) => a - b));
    expect(new Set(versions).size).toBe(3);
    expect(Number(storage['v3:server-store-sync-version'])).toBe(versions.at(-1));
  });

  test('시계가 뒤로 가거나 다른 탭이 더 큰 순번을 썼어도 줄지 않는다', () => {
    storage['v3:server-store-sync-version'] = String(Date.now() + 60_000);
    const first = sync.nextWriteVersion();
    expect(first).toBe(Number(storage['v3:server-store-sync-version']));
    expect(first).toBeGreaterThan(Date.now());
    expect(sync.nextWriteVersion()).toBe(first + 1);
  });
});

describe('보내기 전의 같은 행 작업은 마지막 값만 보낸다', () => {
  test('같은 행을 여러 번 저장하면 마지막 값만 남고, 다른 행·순서는 그대로다', async () => {
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1, name: '처음' });
    sync.queueStoreRowUpsert('cost_ingredients', 2, { id: 2, name: '둘' });
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1, name: '마지막' });
    await sync.drainServerStoreSyncQueue();

    expect(sent().map(operation => [operation.recordKey, operation.data.name])).toEqual([
      ['2', '둘'],
      ['1', '마지막'],
    ]);
  });

  test('저장 뒤의 삭제는 삭제만, 다른 브랜드·저장소의 같은 키는 따로 보낸다', async () => {
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1 });
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1 }, { brandId: 'icheon' });
    sync.queueStoreRowUpsert('menu_dev_notes', 1, { id: 1 });
    sync.queueStoreRowDelete('cost_ingredients', 1);
    await sync.drainServerStoreSyncQueue();

    expect(sent().map(op => [op.type, op.brandId, op.storeName])).toEqual([
      ['upsert', 'icheon', 'cost_ingredients'],
      ['upsert', 'main', 'menu_dev_notes'],
      ['delete', 'main', 'cost_ingredients'],
    ]);
  });

  test('비우기는 앞의 저장을 지우지 않는다(순서대로 적용돼야 결과가 같다)', async () => {
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1 });
    sync.queueStoreClear('cost_ingredients');
    await sync.drainServerStoreSyncQueue();

    expect(sent().map(op => op.type)).toEqual(['upsert', 'clear']);
  });
});

describe('서버가 오래된 저장을 거부하면', () => {
  test('한국어로 알리고, 큐에서는 뺀다(재시도하지 않는다)', async () => {
    fetchAppJson.mockResolvedValueOnce({ ok: true, stale: 2 });
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1 });
    sync.queueStoreRowUpsert('cost_ingredients', 2, { id: 2 });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await sync.drainServerStoreSyncQueue();
    await new Promise(resolve => setTimeout(resolve, 0));
    warn.mockRestore();

    expect(sync.getPendingServerStoreSyncCount()).toBe(0);
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('충돌 목록'), 'warn', 15000);
    expect(showToast.mock.calls[0][0]).toContain('2건');
  });

  test('오래된 저장이 없으면 알리지 않는다', async () => {
    fetchAppJson.mockResolvedValueOnce({ ok: true, stale: 0 });
    sync.queueStoreRowUpsert('cost_ingredients', 1, { id: 1 });
    await sync.drainServerStoreSyncQueue();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(showToast).not.toHaveBeenCalled();
  });
});
