import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const fetchAppJson = jest.fn();
jest.unstable_mockModule('@/lib/session', () => ({ fetchAppJson }));

const { loadBackupReminder } = await import('../../lib/backup-reminder.js');

const status = backup => ({ ok: true, backup });
const hoursAgo = hours => new Date(Date.now() - hours * 3600_000).toISOString();

describe('자동 백업을 센 백업 리마인더', () => {
  beforeEach(() => {
    globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    fetchAppJson.mockReset();
  });

  test('자동 백업이 있으면 파일을 내려받은 적이 없어도 알리지 않는다', async () => {
    fetchAppJson.mockResolvedValue(
      status({ latestAt: hoursAgo(1), latestVerification: { ok: true } })
    );
    await expect(loadBackupReminder()).resolves.toEqual({
      stale: false,
      daysSince: 0,
      never: false,
      lastBackupAt: expect.any(Number),
    });
  });

  test('자동 백업이 14일 넘게 멈췄으면 알린다', async () => {
    fetchAppJson.mockResolvedValue(status({ latestAt: hoursAgo(24 * 20) }));
    await expect(loadBackupReminder()).resolves.toMatchObject({ stale: true, daysSince: 20 });
  });

  test('검증에 실패한 자동 백업이나 상태 확인 실패는 백업으로 세지 않는다', async () => {
    fetchAppJson.mockResolvedValue(
      status({ latestAt: hoursAgo(1), latestVerification: { ok: false } })
    );
    await expect(loadBackupReminder()).resolves.toMatchObject({ stale: true, never: true });

    jest.spyOn(console, 'warn').mockImplementation(() => {});
    fetchAppJson.mockRejectedValue(new Error('offline'));
    await expect(loadBackupReminder()).resolves.toMatchObject({ stale: true, never: true });
  });
});
