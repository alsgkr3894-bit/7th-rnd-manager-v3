/**
 * lib/ops/diagnostics.js — 내려받는 진단 파일의 내용 (순수)
 *
 * 상태 요약·전송 상태·화면 오류 기록만 담고, 마지막에 가림 처리를 한 번 더 한다.
 * 업무 데이터, 미전송 작업의 내용·레코드 키, 계정 정보는 넣지 않는다.
 */
import { redact } from './redact';

export function summarizeDeadLetters(letters) {
  const counts = new Map();
  for (const letter of Array.isArray(letters) ? letters : []) {
    const key = `${letter?.storeName || '?'}|${letter?.type || '?'}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts].map(([key, count]) => {
    const [storeName, type] = key.split('|');
    return { storeName, type, count };
  });
}

export function buildDiagnostics({
  now = new Date(),
  appVersion = '',
  browser = '',
  tiles = [],
  status = null,
  sync = null,
  guard = null,
  idb = null,
  clientErrors = [],
  deadLetters = [],
} = {}) {
  return redact({
    generatedAt: now.toISOString(),
    appVersion,
    browser,
    tiles: tiles.map(({ id, tone, summary }) => ({ id, tone, summary })),
    server: status
      ? {
          checkedAt: status.checkedAt,
          db: status.db,
          metrics: status.server,
          backup: status.backup,
          disk: status.disk,
          scheduler: status.scheduler,
          boots: status.boots,
          samples: status.samples,
        }
      : null,
    sync,
    guard: guard ? { blocked: guard.blocked, heldCount: guard.heldCount } : null,
    browserStore: idb,
    clientErrors,
    rejectedOperations: summarizeDeadLetters(deadLetters),
  });
}
