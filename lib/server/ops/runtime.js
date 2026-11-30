/**
 * lib/server/ops/runtime.js — 사이트 서버 안에서 도는 운영 작업
 *
 * start-next-dev-server.mjs(평소 시작 스크립트)로 켠 서버에서만 동작한다(RND_OPS_SCHEDULER=1).
 * 검증용·시험용 서버는 실제 백업을 만들지 않는다.
 *  - 한 시간마다: 마지막 백업이 20시간 넘었으면 만들고, 검증 결과가 없는 최신 백업은 복원 검증
 *  - 10분마다: 성능 표본 저장
 * 백업·검증은 기존 스크립트를 별도 프로세스로 돌려 화면 응답을 막지 않는다.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { planOpsTasks, BACKUP_INTERVAL_HOURS } from './plan';
import { MAX_BOOT_RECORDS, MAX_METRIC_SAMPLES, updateOpsState, withTaskResult } from './state';
import { appendOpsLog } from './log';
import { readServerMetrics, startEventLoopMonitor } from './metrics';

const execFileAsync = promisify(execFile);
const KEY = Symbol.for('rnd.ops.runtime');
export const FIRST_TICK_DELAY_MS = 3 * 60_000;
export const TICK_INTERVAL_MS = 60 * 60_000;
export const SAMPLE_INTERVAL_MS = 10 * 60_000;
// 백업은 DB가 늦게 뜨는 경우의 재시도(최대 10분)까지, 검증은 복원·비교까지 기다린다
const BACKUP_TIMEOUT_MS = 30 * 60_000;
const VERIFY_TIMEOUT_MS = 45 * 60_000;

export function isOpsSchedulerEnabled(env = process.env) {
  return env.RND_OPS_SCHEDULER === '1' && env.RND_SANDBOX_REJECT_WRITES !== '1';
}

function backupDirOf(cwd) {
  return resolve(cwd, process.env.DB_BACKUP_DIR || '.db-backups');
}

/** 가장 최근의 쓸 수 있는 백업(0바이트·정보 파일 없는 것은 제외) */
export function newestBackup(dir) {
  if (!existsSync(/* turbopackIgnore: true */ dir)) return null;
  const files = readdirSync(/* turbopackIgnore: true */ dir)
    .filter(name => name.endsWith('.dump'))
    .map(name => {
      const path = join(/* turbopackIgnore: true */ dir, name);
      const stat = statSync(/* turbopackIgnore: true */ path);
      return { name, path, size: stat.size, mtimeMs: stat.mtimeMs };
    })
    .filter(file => file.size > 0 && existsSync(`${file.path}.json`))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return files[0] || null;
}

export function verifyResultOf(backup) {
  if (!backup) return 'missing';
  try {
    const parsed = JSON.parse(
      readFileSync(/* turbopackIgnore: true */ `${backup.path}.verify.json`, 'utf8')
    );
    return parsed?.ok === true ? 'ok' : 'failed';
  } catch {
    return 'missing';
  }
}

function defaultRun(cwd, script, args, timeout) {
  return execFileAsync(process.execPath, [resolve(cwd, script), ...args], {
    cwd,
    env: process.env,
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
}

function errorCodeOf(error) {
  const text = String(error?.stderr || error?.message || '');
  if (text.includes('BACKUP_IN_PROGRESS')) return 'busy';
  if (error?.killed) return 'timeout';
  if (/ENOSPC|No space left/i.test(text)) return 'disk-full';
  if (/ECONNREFUSED|could not connect|connection .* failed/i.test(text)) return 'db-unreachable';
  if (/55432|이미 사용 중/.test(text)) return 'port-busy';
  return 'failed';
}

/** 한 번의 점검: 필요한 백업과 검증을 차례로 실행한다. */
export async function runOpsTick(options = {}) {
  const cwd = options.cwd || process.cwd();
  const now = options.now || (() => Date.now());
  const run = options.run || ((script, args, timeout) => defaultRun(cwd, script, args, timeout));
  const stateOptions = { cwd, ...(options.statePath ? { path: options.statePath } : {}) };
  const logOptions = { cwd, ...(options.logPath ? { path: options.logPath } : {}) };
  const dir = options.backupDir || backupDirOf(cwd);
  const iso = () => new Date(now()).toISOString();

  const state = updateOpsState(
    current => ({ ...current, scheduler: { ...current.scheduler, lastTickAt: iso() } }),
    stateOptions
  );
  const save = (task, result) =>
    updateOpsState(current => withTaskResult(current, task, result), stateOptions);
  const done = [];

  let latest = newestBackup(dir);
  const first = planOpsTasks({
    now: now(),
    latest,
    latestVerify: verifyResultOf(latest),
    state,
  });

  if (first.backup) {
    try {
      await run(
        'prisma/local-db-backup.mjs',
        ['auto', '--hours', String(BACKUP_INTERVAL_HOURS)],
        BACKUP_TIMEOUT_MS
      );
      latest = newestBackup(dir);
      save('backup', { ok: true, at: iso(), file: latest?.name || null });
      appendOpsLog('backup', 'ok', { file: latest?.name || '' }, logOptions);
      done.push('backup');
    } catch (error) {
      const code = errorCodeOf(error);
      // 다른 백업이 도는 중이면 실패로 세지 않는다
      if (code !== 'busy') save('backup', { ok: false, at: iso(), code });
      appendOpsLog('backup', code, {}, logOptions);
    }
  }

  // 방금 만든 백업까지 포함해 다시 정한다
  const second = planOpsTasks({
    now: now(),
    latest,
    latestVerify: verifyResultOf(latest),
    state: updateOpsState(current => current, stateOptions),
  });
  if (second.verify && latest) {
    try {
      await run('prisma/verify-db-restore.mjs', ['--dump', latest.path], VERIFY_TIMEOUT_MS);
      save('verify', { ok: true, at: iso(), file: latest.name });
      appendOpsLog('verify', 'ok', { file: latest.name }, logOptions);
      done.push('verify');
    } catch (error) {
      // 검증이 끝나고 실패 결과를 남겼으면 'check-failed', 실행 자체가 안 됐으면 원인 코드
      const code = verifyResultOf(latest) === 'failed' ? 'check-failed' : errorCodeOf(error);
      save('verify', { ok: false, at: iso(), code, file: latest.name });
      appendOpsLog('verify', code, { file: latest.name }, logOptions);
    }
  }
  return done;
}

export function recordBoot(options = {}) {
  const cwd = options.cwd || process.cwd();
  const now = Date.now();
  const entry = {
    startedAt: new Date(now).toISOString(),
    osBootAt: new Date(now - os.uptime() * 1000).toISOString(),
  };
  updateOpsState(
    state => ({ ...state, boots: [entry, ...(state.boots || [])].slice(0, MAX_BOOT_RECORDS) }),
    { cwd, ...(options.statePath ? { path: options.statePath } : {}) }
  );
  appendOpsLog('server', 'started', entry, {
    cwd,
    ...(options.logPath ? { path: options.logPath } : {}),
  });
  return entry;
}

function saveSample() {
  const metrics = readServerMetrics();
  const sample = {
    at: new Date().toISOString(),
    rssMb: metrics.memory.rssMb,
    eventLoopP95Ms: metrics.eventLoopP95Ms,
    routes: metrics.routes.map(({ route, count, serverErrors, p95Ms }) => ({
      route,
      count,
      serverErrors,
      p95Ms,
    })),
  };
  updateOpsState(state => ({
    ...state,
    samples: [...(state.samples || []), sample].slice(-MAX_METRIC_SAMPLES),
  }));
}

/** 방금 백업을 만든 뒤처럼, 다음 점검을 기다리지 않고 곧 실행한다. 작업이 꺼진 서버에서는 아무것도 안 한다. */
export function nudgeOpsTick(delayMs = 5000) {
  const tick = globalThis[KEY]?.tick;
  if (tick) setTimeout(tick, delayMs).unref();
  return Boolean(tick);
}

/** instrumentation.js에서 서버가 시작할 때 한 번 부른다. */
export function startOpsRuntime() {
  startEventLoopMonitor();
  if (globalThis[KEY] || !isOpsSchedulerEnabled()) return false;
  const handle = {};
  globalThis[KEY] = handle;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runOpsTick();
    } catch (error) {
      appendOpsLog('scheduler', 'tick-failed', { name: error?.name || 'Error' });
    } finally {
      running = false;
    }
  };
  const safely = work => () => {
    try {
      work();
    } catch (error) {
      console.warn('[ops] 기록 실패:', error?.code || error?.name || 'unknown');
    }
  };
  handle.tick = tick;
  safely(() => recordBoot())();
  setTimeout(tick, FIRST_TICK_DELAY_MS).unref();
  setInterval(tick, TICK_INTERVAL_MS).unref();
  setInterval(safely(saveSample), SAMPLE_INTERVAL_MS).unref();
  return true;
}
