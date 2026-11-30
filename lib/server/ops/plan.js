/**
 * lib/server/ops/plan.js — 지금 할 운영 작업(백업·복원 검증)을 정한다 (순수)
 *
 * 2026-11-30: 자동 백업이 로그인할 때만 돌아, PC를 켜 둔 채 절전만 하면 며칠씩 비었다.
 * 사이트가 켜져 있는 동안 주기적으로 확인해, 백업이 오래됐으면 만들고 새 백업은 복원 검증한다.
 */
import { circuitState } from '@/lib/ops/backoff';

export const BACKUP_INTERVAL_HOURS = 20;

/**
 * @param {{
 *   now: number,
 *   latest: { name: string, mtimeMs: number }|null,  가장 최근의 쓸 수 있는 백업
 *   latestVerify: 'ok'|'failed'|'missing',            그 백업의 복원 검증 결과 파일
 *   state: object,                                    ops 상태(연속 실패 기록)
 * }} input
 * @returns {{ backup: boolean, verify: boolean, reasons: string[] }}
 */
export function planOpsTasks({ now, latest, latestVerify, state = {} }) {
  const reasons = [];
  const ageHours = latest ? (now - latest.mtimeMs) / 3_600_000 : Infinity;
  let backup = ageHours >= BACKUP_INTERVAL_HOURS;
  if (backup && circuitState(state.backup, now).open) {
    backup = false;
    reasons.push('backup-waiting-after-failure');
  }

  // 검증은 결과 파일이 아직 없는 백업만 — 실패 결과가 있으면 같은 파일을 계속 다시 돌리지 않는다
  let verify = Boolean(latest) && latestVerify === 'missing';
  if (verify && circuitState(state.verify, now).open) {
    verify = false;
    reasons.push('verify-waiting-after-failure');
  }
  return { backup, verify, reasons };
}
