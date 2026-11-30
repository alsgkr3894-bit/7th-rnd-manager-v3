/**
 * lib/server/ops/disk.js — 백업이 쓰는 드라이브의 남은 공간
 *
 * 화면에는 폴더 경로를 보내지 않고 "원본 백업 드라이브"처럼 역할 이름과 드라이브 문자만 보낸다.
 */
import { existsSync, statfsSync } from 'node:fs';
import { parse, resolve } from 'node:path';

export const DEFAULT_MIN_FREE_GB = 20;
const GB = 1024 ** 3;

export function minFreeGb() {
  const value = Number(process.env.RND_DISK_MIN_GB);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_MIN_FREE_GB;
}

function readOne(role, label, dir, { statfs = statfsSync, exists = existsSync, min }) {
  const full = resolve(dir);
  const drive = parse(full).root.replace(/[\\/]+$/, '') || '/';
  // 폴더가 아직 없으면 드라이브 루트로 잰다. 드라이브 자체가 없으면(USB 분리) 연결 안 됨
  const target = exists(full) ? full : parse(full).root;
  try {
    const stats = statfs(target);
    const freeGb = Math.round(((stats.bavail * stats.bsize) / GB) * 10) / 10;
    return { role, label, drive, connected: true, freeGb, low: freeGb < min };
  } catch {
    return { role, label, drive, connected: false, freeGb: null, low: false };
  }
}

export function readBackupDisks(options = {}) {
  const cwd = options.cwd || process.cwd();
  const min = options.minFreeGb ?? minFreeGb();
  const backupDir = resolve(cwd, options.backupDir || process.env.DB_BACKUP_DIR || '.db-backups');
  const copyDir = String(options.copyDir ?? process.env.DB_BACKUP_COPY_DIR ?? '').trim();
  const disks = [readOne('backup', '원본 백업 드라이브', backupDir, { ...options, min })];
  if (copyDir) disks.push(readOne('copy', '사본 백업 드라이브', copyDir, { ...options, min }));
  return { minFreeGb: min, disks };
}
