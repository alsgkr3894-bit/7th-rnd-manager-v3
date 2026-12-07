import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';

const original = {
  PerformanceObserver: globalThis.PerformanceObserver,
  location: globalThis.location,
};
let pending = [];
let slowRead;
let warn;

beforeAll(async () => {
  globalThis.PerformanceObserver = class {
    static supportedEntryTypes = ['longtask'];
    observe() {}
    takeRecords() {
      return pending.splice(0);
    }
  };
  globalThis.location = { pathname: '/ingredient/manage' };
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  slowRead = await import('../../lib/db/slow-read.js');
});

afterAll(() => {
  Object.assign(globalThis, original);
  warn.mockRestore();
});

const statOf = name => slowRead.getSlowReadStats().find(item => item.storeName === name);

describe('느린 읽기 기록', () => {
  test('1초 이하는 기록하지 않는다', () => {
    slowRead.noteReadDuration('fast_store', performance.now() - 900, 1);

    expect(statOf('fast_store')).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  test('화면 경로와, 읽는 동안 겹친 만큼의 바쁜 시간을 남긴다', () => {
    const startedAt = performance.now() - 1500;
    pending = [
      { startTime: startedAt - 400, duration: 500 },
      { startTime: startedAt + 200, duration: 700 },
    ];

    slowRead.noteReadDuration('slow_store', startedAt, 131);

    expect(statOf('slow_store')).toMatchObject({
      count: 1,
      screen: '/ingredient/manage',
      busyMs: 800,
    });
    expect(warn.mock.calls[0][0]).toContain('화면 /ingredient/manage · 화면 바쁨 800ms');
  });
});
