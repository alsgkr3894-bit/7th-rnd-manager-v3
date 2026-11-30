/**
 * lib/server/ops/state.js — 운영 작업 상태 파일(.runtime-ops.json)
 *
 * 서버가 다시 떠도 이어지는 값만 둔다: 시작 기록, 백업·복원 검증의 마지막 결과와 연속 실패,
 * 하루치 성능 표본. 비밀번호·데이터 내용은 넣지 않는다.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const OPS_STATE_VERSION = 1;
export const MAX_BOOT_RECORDS = 20;
export const MAX_METRIC_SAMPLES = 144; // 10분 간격 하루치

export function opsStatePath(options = {}) {
  return resolve(
    options.cwd || process.cwd(),
    options.path || process.env.RND_OPS_STATE_PATH || '.runtime-ops.json'
  );
}

function emptyState() {
  return {
    version: OPS_STATE_VERSION,
    scheduler: {},
    backup: {},
    verify: {},
    boots: [],
    samples: [],
  };
}

/** 파일이 없거나 깨졌으면 빈 상태 — 운영 기록 때문에 사이트가 멈추면 안 된다. */
export function readOpsState(options = {}) {
  const path = opsStatePath(options);
  if (!existsSync(/* turbopackIgnore: true */ path)) return emptyState();
  try {
    const parsed = JSON.parse(readFileSync(/* turbopackIgnore: true */ path, 'utf8'));
    return parsed && typeof parsed === 'object' ? { ...emptyState(), ...parsed } : emptyState();
  } catch {
    return emptyState();
  }
}

/** 읽고 바꿔 새 파일로 교체한다(쓰다 멈춰도 이전 파일이 남는다). */
export function updateOpsState(change, options = {}) {
  const path = opsStatePath(options);
  const next = change(readOpsState(options));
  const temp = `${path}.tmp`;
  writeFileSync(/* turbopackIgnore: true */ temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  renameSync(/* turbopackIgnore: true */ temp, path);
  return next;
}

/** 작업 결과 기록: 성공하면 연속 실패를 지우고, 실패하면 하나 늘린다. */
export function withTaskResult(state, task, { ok, at, code = null, file = null }) {
  const previous = state[task] || {};
  return {
    ...state,
    [task]: {
      ...previous,
      lastRunAt: at,
      lastFile: file ?? previous.lastFile ?? null,
      ...(ok
        ? { lastOkAt: at, failures: 0, lastFailureAt: null, lastErrorCode: null }
        : { failures: (previous.failures || 0) + 1, lastFailureAt: at, lastErrorCode: code }),
    },
  };
}
