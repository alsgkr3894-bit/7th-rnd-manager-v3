import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { syncBackupCopy } from './backup-copy.mjs';

const ROOT = process.cwd();
const BACKUP_DIR = resolve(ROOT, process.env.DB_BACKUP_DIR || '.db-backups');
const DEFAULT_KEEP = 14;
const DEFAULT_AUTO_INTERVAL_HOURS = 20;
// 로그인 직후 자동 시작(register-db-backup-autostart.ps1)으로 실행되면 로컬 Postgres가
// 아직 안 떠 있어 pg_dump가 곧바로 실패하는 경우가 실제로 여러 번 있었다(2026-09-14~18에
// 0바이트 백업 4개 발생) — 곧장 포기하지 않고 잠깐씩 기다렸다 재시도한다.
export const DEFAULT_AUTO_RETRY_ATTEMPTS = 20;
export const DEFAULT_AUTO_RETRY_DELAY_MS = 30_000;

const LOCK_FILE = '.backup.lock';
const PARTIAL_SUFFIX = '.dump.partial';
// 이보다 오래된 잠금은 중간에 꺼진 백업이 남긴 것으로 본다
export const LOCK_STALE_MS = 30 * 60 * 1000;
// 백업을 만들 때 한 번에 옮기는 사본 수 — 밀린 것은 다음 실행에서 이어서 옮긴다
const COPY_LIMIT_PER_RUN = 3;
// 서버 API가 이 표시로 "이미 진행 중"을 구분한다
export const BACKUP_BUSY_MARK = 'BACKUP_IN_PROGRESS';

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function isStaleLock(path) {
  try {
    const age = Date.now() - statSync(path).mtimeMs;
    if (age > LOCK_STALE_MS) return true;
    const { pid } = JSON.parse(readFileSync(path, 'utf8'));
    return !processAlive(pid);
  } catch {
    // 방금 만들어져 아직 내용이 없을 수 있다 — 오래되지 않았으면 진행 중으로 본다
    return false;
  }
}

/** 백업은 한 번에 하나만 — 자동 백업과 화면의 [지금 백업]이 겹치면 같은 파일을 두 번 쓴다. */
export function acquireBackupLock(dir) {
  const path = join(dir, LOCK_FILE);
  const write = () =>
    writeFileSync(path, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), {
      flag: 'wx',
    });
  try {
    write();
  } catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    if (!isStaleLock(path)) {
      throw new Error(`다른 백업이 진행 중입니다. (${BACKUP_BUSY_MARK})`);
    }
    rmSync(path, { force: true });
    write();
  }
  return () => rmSync(path, { force: true });
}

/** 중간에 꺼진 백업이 남긴 미완성 파일(우리가 붙인 .partial 이름만) */
function removePartialDumps(dir) {
  for (const name of readdirSync(dir)) {
    if (name.endsWith(PARTIAL_SUFFIX)) rmSync(join(dir, name), { force: true });
  }
}

function usage() {
  return [
    'Usage:',
    '  npm run db:backup',
    '  npm run db:backup:auto',
    '  npm run db:backup:list',
    '  npm run db:backup:prune',
    '  npm run db:backup:copy',
    '',
    'Options:',
    '  --dir <path>       Backup directory. Default: .db-backups',
    '  --keep <number>    Maximum number of latest backups to keep. Default: 14',
    '  --hours <number>   Auto backup interval. Default: 20',
    '',
    'Environment:',
    '  DB_BACKUP_COPY_DIR  Second folder (another drive) that receives copies. Must exist.',
    '  DB_BACKUP_COPY_FALLBACK_DIR  Used only when DB_BACKUP_COPY_DIR is not found. Must exist.',
  ].join('\n');
}

function argValue(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

function numberArg(name, fallback) {
  const value = Number(argValue(name, fallback));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function getBackupDir(overrideDir) {
  return resolve(ROOT, overrideDir || argValue('--dir', BACKUP_DIR));
}

function parseDatabaseUrl() {
  const raw = String(process.env.DATABASE_URL || '').trim();
  if (!raw) throw new Error('DATABASE_URL is required.');

  const url = new URL(raw);
  return {
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    host: url.hostname || '127.0.0.1',
    password: decodeURIComponent(url.password || ''),
    port: url.port || '5432',
    user: decodeURIComponent(url.username || ''),
  };
}

function postgresBin(name) {
  const executable = process.platform === 'win32' ? `${name}.exe` : name;
  const portable = join(ROOT, '.postgresql', 'pgsql', 'bin', executable);
  return existsSync(portable) ? portable : executable;
}

function timestamp() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
}

/**
 * .dump 파일 중 "쓸 수 있는" 백업만 돌려준다 — 0바이트이거나 .json 사이드카가 없는 파일은
 * 실패한 pg_dump가 남긴 잔해로 보고 list/auto/prune 어디서도 정상 백업으로 세지 않는다.
 * (실패 원인: 사이드카는 pg_dump 성공 *이후*에만 쓰인다 — createBackup 참고.)
 */
export function backupFiles(dir = getBackupDir()) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => name.endsWith('.dump'))
    .map(name => {
      const path = join(dir, name);
      const stat = statSync(path);
      return {
        name,
        path,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        mtime: stat.mtime.toISOString(),
        hasMeta: existsSync(`${path}.json`),
      };
    })
    .filter(file => file.size > 0 && file.hasMeta)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

export function createBackup(overrideDir) {
  const dir = getBackupDir(overrideDir);
  const db = parseDatabaseUrl();
  mkdirSync(dir, { recursive: true });
  const release = acquireBackupLock(dir);
  try {
    removePartialDumps(dir);
    return dumpDatabase(dir, db);
  } finally {
    release();
  }
}

function dumpDatabase(dir, db) {
  const safeDatabase = db.database.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'database';
  const file = join(dir, `${safeDatabase}-${timestamp()}.dump`);
  // 다 쓴 뒤에 이름을 바꿔, 미완성 파일이 백업으로 보이지 않게 한다
  const partial = `${file}.partial`;
  const pgDump = postgresBin('pg_dump');
  const args = [
    '-h',
    db.host,
    '-p',
    db.port,
    '-U',
    db.user,
    '-d',
    db.database,
    '-Fc',
    '--no-owner',
    '--no-privileges',
    '-f',
    partial,
  ];

  const result = spawnSync(pgDump, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      PGPASSWORD: db.password,
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  if (result.error || result.status !== 0) {
    // pg_dump가 실패해도 -f로 지정한 파일이 만들어졌을 수 있다(보통 0바이트) — 바로 지운다.
    try {
      rmSync(partial, { force: true });
    } catch {
      // 애초에 안 만들어졌으면 무시.
    }
    if (result.error) throw result.error;
    throw new Error(
      result.stderr || result.stdout || `pg_dump failed with status ${result.status}`
    );
  }

  renameSync(partial, file);
  const stat = statSync(file);
  const meta = {
    createdAt: new Date().toISOString(),
    database: db.database,
    file: basename(file),
    host: db.host,
    port: db.port,
    size: stat.size,
  };
  writeFileSync(`${file}.json`, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

  return { ok: true, backup: meta, path: file };
}

export function listBackups(overrideDir) {
  const dir = getBackupDir(overrideDir);
  const files = backupFiles(dir);
  return {
    ok: true,
    backupDir: dir,
    backups: files.map(file => ({
      name: file.name,
      size: file.size,
      modifiedAt: file.mtime,
    })),
  };
}

export function pruneBackups(overrideDir) {
  const dir = getBackupDir(overrideDir);
  const keep = numberArg('--keep', positiveInteger(process.env.DB_BACKUP_KEEP, DEFAULT_KEEP));
  const files = backupFiles(dir);
  const removed = [];

  files.forEach((file, index) => {
    if (index < keep) return;
    rmSync(file.path, { force: true });
    rmSync(`${file.path}.json`, { force: true });
    rmSync(`${file.path}.verify.json`, { force: true });
    removed.push(file.name);
  });

  return {
    ok: true,
    backupDir: dir,
    keep,
    removed,
    remaining: backupFiles(dir).length,
  };
}

/**
 * 설정된 다른 드라이브에 사본을 맞춘다. 기본 백업 폴더만 대상이라, 다른 폴더를 지정한 실행
 * (시험 등)은 사본을 건드리지 않는다.
 */
export function copyBackups(overrideDir, { limit } = {}) {
  const dir = getBackupDir(overrideDir);
  if (dir !== BACKUP_DIR) return { configured: false };
  const targetDir = String(process.env.DB_BACKUP_COPY_DIR || '').trim();
  if (!targetDir) return { configured: false };
  mkdirSync(dir, { recursive: true });
  const release = acquireBackupLock(dir);
  try {
    const keep = numberArg('--keep', positiveInteger(process.env.DB_BACKUP_KEEP, DEFAULT_KEEP));
    const fallbackDir = String(process.env.DB_BACKUP_COPY_FALLBACK_DIR || '').trim();
    const files = backupFiles(dir);
    return syncBackupCopy({ files, sourceDir: dir, targetDir, fallbackDir, keep, limit });
  } finally {
    release();
  }
}

// 사본 단계의 어떤 문제도 이미 만든 백업을 실패로 만들지 않는다
function copyAfterBackup(overrideDir) {
  try {
    return copyBackups(overrideDir, { limit: COPY_LIMIT_PER_RUN });
  } catch (error) {
    console.warn(`[backup] 사본 단계를 건너뜁니다: ${error?.message || error}`);
    return { configured: true, ok: false, reason: 'failed' };
  }
}

export function createBackupWithRetention(overrideDir) {
  const created = createBackup(overrideDir);
  const pruned = pruneBackups(overrideDir);
  return { ...created, pruned, copy: copyAfterBackup(overrideDir) };
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// DATABASE_URL 미설정 같은 구성 오류는 시간이 지난다고 나아지지 않는다 — 재시도 대상은
// "로컬 Postgres가 아직 안 뜬" 것 같은 일시적 연결 실패뿐이다.
function isTransientBackupError(err) {
  return !/DATABASE_URL is required/.test(err?.message || '');
}

export async function autoBackup(options = {}) {
  const {
    dir,
    retryAttempts = DEFAULT_AUTO_RETRY_ATTEMPTS,
    retryDelayMs = DEFAULT_AUTO_RETRY_DELAY_MS,
  } = options;
  const hours = numberArg('--hours', DEFAULT_AUTO_INTERVAL_HOURS);
  const newest = backupFiles(getBackupDir(dir))[0];
  if (newest && Date.now() - newest.mtimeMs < hours * 60 * 60 * 1000) {
    return {
      ok: true,
      skipped: true,
      reason: `Latest backup is newer than ${hours} hours.`,
      // 지난번에 USB가 없었더라도 이번에 맞춰 둔다
      copy: copyAfterBackup(dir),
      latest: {
        name: newest.name,
        modifiedAt: newest.mtime,
        size: newest.size,
      },
    };
  }

  let lastError = null;
  for (let attempt = 1; attempt <= retryAttempts; attempt++) {
    try {
      return { ...createBackupWithRetention(dir), attempts: attempt };
    } catch (err) {
      lastError = err;
      if (!isTransientBackupError(err)) break;
      if (attempt < retryAttempts) await delay(retryDelayMs);
    }
  }
  throw lastError;
}

function print(result) {
  console.log(JSON.stringify(result, null, 2));
}

async function main() {
  const command = process.argv[2] || 'help';
  if (command === 'help' || command === '--help' || command === '-h') {
    console.log(usage());
    return;
  }
  if (command === 'create') return print(createBackupWithRetention());
  if (command === 'list') return print(listBackups());
  if (command === 'prune') return print(pruneBackups());
  if (command === 'auto') return print(await autoBackup());
  if (command === 'copy') return print(copyBackups());

  throw new Error(`Unknown command: ${command}`);
}

// 이 파일을 테스트에서 import해도 CLI가 실행되지 않도록, 직접 실행됐을 때만 main()을 돈다.
const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirectRun) {
  main().catch(err => {
    console.error(err?.message || err);
    process.exitCode = 1;
  });
}
