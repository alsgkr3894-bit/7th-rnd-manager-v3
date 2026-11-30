/**
 * lib/server/ops/status.js — 시스템 상태 화면과 알림이 보는 한 번의 요약
 *
 * 폴더 경로·데이터 내용·계정 정보는 넣지 않는다.
 */
import { listLocalDbBackups } from '@/lib/server/local-db-backups';
import { readBackupDisks } from './disk';
import { readServerMetrics } from './metrics';
import { readOpsState } from './state';
import { isOpsSchedulerEnabled } from './runtime';

async function pingDb(prisma, timeoutMs = 3000) {
  const started = Date.now();
  let timer;
  try {
    await Promise.race([
      prisma.$queryRaw`select 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return { ok: true, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: null };
  } finally {
    clearTimeout(timer);
  }
}

function backupSummary(listing) {
  const latest = listing.latest;
  return {
    count: listing.count,
    latestName: latest?.name || null,
    latestAt: latest?.modifiedAt || null,
    latestAgeHours: listing.latestAgeHours ?? null,
    stale: listing.stale,
    staleAfterHours: listing.staleAfterHours ?? null,
    latestVerification: latest?.verification || null,
    lastVerified: listing.lastVerified,
    copy: listing.copy,
  };
}

export async function readSystemStatus({ prisma, options = {} }) {
  const state = readOpsState(options);
  let backup = null;
  try {
    backup = backupSummary(listLocalDbBackups(options));
  } catch {
    backup = null;
  }
  const publicTask = task => ({
    lastRunAt: task?.lastRunAt || null,
    lastOkAt: task?.lastOkAt || null,
    failures: task?.failures || 0,
    lastErrorCode: task?.lastErrorCode || null,
  });
  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    db: await pingDb(prisma),
    server: readServerMetrics(),
    backup,
    disk: readBackupDisks(options),
    scheduler: {
      enabled: isOpsSchedulerEnabled(),
      lastTickAt: state.scheduler?.lastTickAt || null,
      backup: publicTask(state.backup),
      verify: publicTask(state.verify),
    },
    boots: (state.boots || []).slice(0, 5),
    samples: (state.samples || []).slice(-36),
  };
}
