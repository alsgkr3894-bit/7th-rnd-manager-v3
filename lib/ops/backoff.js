/**
 * lib/ops/backoff.js — 반복 실패 때의 재시도 간격과 회로 차단 판단 (순수)
 */

/** 연속 실패 횟수에 따른 대기 시간: base, 2×base, 4×base … max까지. */
export function retryDelayFor(failures, { base = 30_000, max = 5 * 60_000 } = {}) {
  const count = Math.max(1, Math.floor(Number(failures) || 1));
  return Math.min(max, base * 2 ** Math.min(count - 1, 20));
}

/**
 * 회로 차단: 연속 실패가 threshold 이상이면 마지막 실패에서 cooldownMs가 지날 때까지 다시 시도하지 않는다.
 * @returns {{ open: boolean, retryAt: number|null }} open이면 지금은 시도하지 않는다
 */
export function circuitState(
  { failures = 0, lastFailureAt = null } = {},
  now,
  { threshold = 3, cooldownMs = 6 * 60 * 60_000, retryMs = 60 * 60_000 } = {}
) {
  const last = lastFailureAt ? Date.parse(lastFailureAt) : NaN;
  if (!failures || !Number.isFinite(last)) return { open: false, retryAt: null };
  const wait = failures >= threshold ? cooldownMs : retryMs;
  const retryAt = last + wait;
  return { open: now < retryAt, retryAt };
}
