/**
 * lib/backup/restore-health-data.js — 건강검사가 읽는 자료.
 * 통합 이슈함과 원가 점검이 쓰는 것과 같은 계산을 이 브라우저의 데이터에 돌린다.
 */
import { collectStoreStats, getAll, hasStore } from '@/lib/db';
import { ALL_STORES } from '@/lib/db/constants';
import { SHARED_STORE_NAMES } from '@/lib/db/module-stores';
import { getServerStoreSyncStatus } from '@/lib/db/server-sync';
import { isSyncGuardBlocked } from '@/lib/db/sync-guard';
import { getActiveBrandId } from '@/lib/active-brand';
import { auditRecipeCost, COST_AUDIT_STORES } from '@/lib/cost/consistency-audit';
import { collectIssues } from '@/lib/issues/collect';
import { summarizeMetrics } from './restore-health';

async function readCostAudit() {
  const entries = await Promise.all(
    COST_AUDIT_STORES.map(async name => [name, hasStore(name) ? await getAll(name) : []])
  );
  return auditRecipeCost(Object.fromEntries(entries));
}

const logged = label => error => {
  console.warn(`[restore-health] ${label} 실패`, error);
  return null;
};

export async function collectBusinessMetrics() {
  const issues = await collectIssues().catch(logged('이슈 수집'));
  const cost = await readCostAudit().catch(logged('원가 점검'));
  return summarizeMetrics({ issues, cost });
}

/** 복원 직후의 저장소 행 수 — 작업 기록처럼 뒤에 더해지는 행이 생기기 전에 부른다 */
export async function readRestoredCounts() {
  return {
    counts: await collectStoreStats(),
    knownStores: ALL_STORES,
    sharedStores: SHARED_STORE_NAMES,
    isMain: getActiveBrandId() === 'main',
  };
}

export function readSyncState() {
  return { sync: getServerStoreSyncStatus(), guardBlocked: isSyncGuardBlocked() };
}
