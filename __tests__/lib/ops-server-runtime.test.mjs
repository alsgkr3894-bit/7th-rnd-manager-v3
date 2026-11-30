import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  isOpsSchedulerEnabled,
  newestBackup,
  runOpsTick,
  verifyResultOf,
} from '../../lib/server/ops/runtime.js';
import { readOpsState, updateOpsState, withTaskResult } from '../../lib/server/ops/state.js';
import { appendOpsLog } from '../../lib/server/ops/log.js';
import { readBackupDisks } from '../../lib/server/ops/disk.js';
import {
  measureApi,
  percentile,
  readServerMetrics,
  resetServerMetrics,
} from '../../lib/server/ops/metrics.js';
import { GET as ping } from '../../app/api/ping/route.js';

// 점검 6단계: 사이트 서버 안의 자동 백업·복원 검증
let dir;
let statePath;
let logPath;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ops-test-'));
  statePath = join(dir, 'state.json');
  logPath = join(dir, 'ops.jsonl');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makeDump(name, hoursAgo = 0, { meta = true } = {}) {
  const path = join(dir, name);
  writeFileSync(path, 'dump');
  if (meta) writeFileSync(`${path}.json`, '{}');
  const time = new Date(Date.now() - hoursAgo * 3_600_000);
  utimesSync(path, time, time);
  return path;
}

const tick = run => runOpsTick({ cwd: dir, backupDir: dir, statePath, logPath, run });

describe('운영 작업 실행', () => {
  test('오래된 백업이면 만들고, 새 백업을 복원 검증한다', async () => {
    makeDump('old.dump', 30);
    writeFileSync(join(dir, 'old.dump.verify.json'), '{"ok":true}');
    const calls = [];
    const done = await tick(async (script, args) => {
      calls.push([script, args]);
      if (script.includes('local-db-backup')) makeDump('new.dump');
      else writeFileSync(join(dir, 'new.dump.verify.json'), '{"ok":true}');
    });
    expect(done).toEqual(['backup', 'verify']);
    expect(calls[0]).toEqual(['prisma/local-db-backup.mjs', ['auto', '--hours', '20']]);
    expect(calls[1][0]).toBe('prisma/verify-db-restore.mjs');
    expect(calls[1][1]).toEqual(['--dump', join(dir, 'new.dump')]);
    const state = readOpsState({ path: statePath });
    expect(state.backup).toMatchObject({ failures: 0, lastFile: 'new.dump' });
    expect(state.verify.lastOkAt).toBeTruthy();
    expect(state.scheduler.lastTickAt).toBeTruthy();
  });

  test('최근 백업이 검증돼 있으면 아무것도 실행하지 않는다', async () => {
    makeDump('fresh.dump', 1);
    writeFileSync(join(dir, 'fresh.dump.verify.json'), '{"ok":true}');
    const run = jest.fn();
    expect(await tick(run)).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  test('백업 실패는 원인 코드와 연속 횟수로 남기고, 다음 점검은 기다린다', async () => {
    const run = jest.fn(async () => {
      throw Object.assign(new Error('fail'), { stderr: 'pg_dump: could not connect to server' });
    });
    await tick(run);
    const state = readOpsState({ path: statePath });
    expect(state.backup).toMatchObject({ failures: 1, lastErrorCode: 'db-unreachable' });
    await tick(run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(readFileSync(logPath, 'utf8')).toContain('"code":"db-unreachable"');
  });

  test('다른 백업이 도는 중이면 실패로 세지 않는다', async () => {
    await tick(async () => {
      throw Object.assign(new Error('x'), { stderr: 'BACKUP_IN_PROGRESS' });
    });
    expect(readOpsState({ path: statePath }).backup.failures).toBeUndefined();
  });

  test('검증이 실패 결과를 남기면 check-failed, 같은 파일은 다시 돌리지 않는다', async () => {
    makeDump('a.dump', 1);
    const run = jest.fn(async () => {
      writeFileSync(join(dir, 'a.dump.verify.json'), '{"ok":false}');
      throw new Error('exit 1');
    });
    await tick(run);
    await tick(run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(readOpsState({ path: statePath }).verify.lastErrorCode).toBe('check-failed');
  });

  test('정보 파일이 없거나 빈 백업은 백업으로 세지 않는다', () => {
    makeDump('broken.dump', 0, { meta: false });
    expect(newestBackup(dir)).toBeNull();
    expect(verifyResultOf(null)).toBe('missing');
  });

  test('평소 시작 스크립트로 켠 서버에서만 켠다', () => {
    expect(isOpsSchedulerEnabled({ RND_OPS_SCHEDULER: '1' })).toBe(true);
    expect(isOpsSchedulerEnabled({})).toBe(false);
    expect(isOpsSchedulerEnabled({ RND_OPS_SCHEDULER: '1', RND_SANDBOX_REJECT_WRITES: '1' })).toBe(
      false
    );
  });
});

describe('상태 파일·로그·디스크', () => {
  test('깨진 상태 파일은 빈 상태로 읽고 다시 쓴다', () => {
    writeFileSync(statePath, '{깨짐');
    expect(readOpsState({ path: statePath }).boots).toEqual([]);
    updateOpsState(s => withTaskResult(s, 'backup', { ok: false, at: 'now', code: 'x' }), {
      path: statePath,
    });
    expect(readOpsState({ path: statePath }).backup.failures).toBe(1);
  });

  test('로그는 가림 처리하고 크기를 넘으면 한 번 돌린다', () => {
    appendOpsLog('api', 'x', { detail: 'password=abc', data: { secret: 1 } }, { path: logPath });
    const text = readFileSync(logPath, 'utf8');
    expect(text).not.toContain('abc');
    expect(text).not.toContain('secret');
    appendOpsLog('api', 'y', {}, { path: logPath, maxBytes: 10 });
    expect(statSync(`${logPath}.1`).size).toBeGreaterThan(0);
    expect(readFileSync(logPath, 'utf8')).toContain('"code":"y"');
  });

  test('남은 공간이 기준 아래면 low, 읽지 못하면 연결 안 됨', () => {
    const result = readBackupDisks({
      cwd: dir,
      copyDir: join(dir, 'copy'),
      minFreeGb: 20,
      statfs: path => {
        if (path.includes('copy') || path.length <= 3) throw new Error('없음');
        return { bavail: 1000, bsize: 1024 * 1024 };
      },
      exists: path => !path.includes('copy'),
      backupDir: dir,
    });
    expect(result.disks[0]).toMatchObject({ role: 'backup', connected: true, low: true });
    expect(result.disks[1]).toMatchObject({ role: 'copy', connected: false, low: false });
    expect(JSON.stringify(result)).not.toContain(dir);
  });
});

describe('성능 측정과 생존 확인', () => {
  test('경로별 횟수·p95·오류를 센다(던진 오류는 서버 오류)', async () => {
    resetServerMetrics();
    await measureApi('r', async () => Response.json({}, { status: 200 }));
    await measureApi('r', async () => Response.json({}, { status: 404 }));
    await expect(
      measureApi('r', async () => {
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    const route = readServerMetrics().routes.find(item => item.route === 'r');
    expect(route).toMatchObject({ count: 3, clientErrors: 1, serverErrors: 1 });
    expect(percentile([1, 2, 3, 4, 100], 0.95)).toBe(100);
    expect(percentile([], 0.5)).toBeNull();
  });

  test('ping은 로컬 요청에만 정보 없이 응답한다', async () => {
    const ok = await ping(
      new Request('http://localhost:3000/api/ping', { headers: { host: 'localhost:3000' } })
    );
    expect(await ok.json()).toEqual({ ok: true });
    const outside = await ping(
      new Request('http://example.com/api/ping', { headers: { host: 'example.com' } })
    );
    expect(outside.status).toBe(403);
  });
});
