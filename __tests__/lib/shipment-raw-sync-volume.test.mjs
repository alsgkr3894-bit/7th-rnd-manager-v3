/**
 * 출고 원본 전체 교체(기존 29,703행 삭제 + 새 30,004행 저장)는 한 트랜잭션에서 약 6만 개의
 * 서버 작업을 만든다. 작업마다 큐 전체를 훑던 때는 1.6만 개에 25초가 걸렸다(6만 개면 수 분 멈춤).
 */
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

const fetchAppJson = jest.fn();

jest.unstable_mockModule('@/lib/session', () => ({ fetchAppJson }));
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
let sync;

const sentOperations = () =>
  fetchAppJson.mock.calls.flatMap(call => JSON.parse(call[1].body).operations);

beforeEach(async () => {
  jest.resetModules();
  fetchAppJson.mockReset();
  fetchAppJson.mockResolvedValue({ ok: true });
  globalThis.window = { addEventListener: () => {} };
  sync = await import('../../lib/db/server-sync.js');
});

afterEach(() => {
  globalThis.window = originalWindow;
});

function replaceCaptures(oldRows, newRows) {
  const captures = [
    { type: 'delete', storeName: 'shipment_files', key: 1 },
    { type: 'delete', storeName: 'upload_log', key: 1 },
  ];
  for (let id = 1; id <= oldRows; id += 1) {
    captures.push({ type: 'delete', storeName: 'shipment_rows', key: id });
  }
  captures.push({
    type: 'upsert',
    storeName: 'shipment_files',
    key: 2,
    data: { fileName: 'CS06050_제품별.xlsx', year: 2026, month: 11, rawComplete: true },
  });
  for (let i = 1; i <= newRows; i += 1) {
    const id = oldRows + i;
    captures.push({
      type: 'upsert',
      storeName: 'shipment_rows',
      key: id,
      data: { id, fileId: 2, year: 2026, month: 11, productName: '제품', quantity: 1, amount: 1 },
    });
  }
  captures.push({ type: 'upsert', storeName: 'upload_log', key: 2, data: { module: 'shipment' } });
  return captures;
}

describe('출고 원본 교체 — 서버 전송 규모', () => {
  test('11월 교체(삭제 29,703 + 저장 30,004)는 빠르게 큐에 들어가고 100건씩 598번에 나눠 모두 보낸다', async () => {
    const captures = replaceCaptures(29_703, 30_004);
    const started = performance.now();
    sync.queueCapturedStoreSync(captures);
    const queuedMs = performance.now() - started;
    expect(sync.getPendingServerStoreSyncCount()).toBe(captures.length);
    // 예전 방식(작업마다 큐 전체 비교)은 이 규모에서 수 분이 걸렸다
    expect(queuedMs).toBeLessThan(3000);

    await sync.drainServerStoreSyncQueue();
    const sent = sentOperations();
    expect(fetchAppJson).toHaveBeenCalledTimes(Math.ceil(captures.length / 100));
    expect(fetchAppJson.mock.calls.length).toBe(598);
    expect(sent).toHaveLength(captures.length);
    const versions = sent.map(operation => operation.version);
    expect(versions.every((version, i) => i === 0 || version > versions[i - 1])).toBe(true);
    expect(new Set(sent.map(operation => operation.opId)).size).toBe(sent.length);
    expect(
      sent.filter(op => op.storeName === 'shipment_rows' && op.type === 'delete')
    ).toHaveLength(29_703);
    expect(
      sent.filter(op => op.storeName === 'shipment_rows' && op.type === 'upsert')
    ).toHaveLength(30_004);
  }, 60_000);

  test('한 묶음 안에서 같은 행의 작업은 마지막 것만, 큐에 남은 같은 행 작업은 새 것으로 바뀐다', async () => {
    sync.queueStoreRowUpsert('shipment_rows', 5, { id: 5, v: 'old' });
    sync.queueCapturedStoreSync([
      { type: 'upsert', storeName: 'shipment_rows', key: 7, data: { id: 7, v: 'a' } },
      { type: 'clear', storeName: 'price_rows' },
      { type: 'delete', storeName: 'shipment_rows', key: 7 },
      { type: 'upsert', storeName: 'shipment_rows', key: 5, data: { id: 5, v: 'new' } },
    ]);
    await sync.drainServerStoreSyncQueue();
    expect(sentOperations().map(op => [op.type, op.recordKey ?? op.storeName, op.data?.v])).toEqual(
      [
        ['clear', 'price_rows', undefined],
        ['delete', '7', undefined],
        ['upsert', '5', 'new'],
      ]
    );
  });
});
