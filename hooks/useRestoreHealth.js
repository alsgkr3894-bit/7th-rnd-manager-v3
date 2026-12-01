'use client';
import { useCallback, useRef, useState } from 'react';

/** 복원 전후에 비교할 숫자를 읽는다. 업무 자료 전체를 읽으므로 필요할 때만 불러온다 */
async function readMetrics() {
  const { collectBusinessMetrics } = await import('@/lib/backup/restore-health-data');
  return collectBusinessMetrics();
}

/**
 * 복원 후 건강검사. 검사가 실패해도 복원 결과는 바꾸지 않는다.
 * state: null(검사 안 함) | { phase: 'running' } | { phase: 'done', result } | { phase: 'error' }
 */
export function useRestoreHealth() {
  const [state, setState] = useState(null);
  const beforeRef = useRef(null);
  const appliedRef = useRef(null);
  const runRef = useRef(0);

  const captureBefore = useCallback(async () => {
    beforeRef.current = await readMetrics().catch(error => {
      console.warn('[restore-health] 복원 전 상태를 읽지 못함', error);
      return null;
    });
  }, []);

  const check = useCallback(async () => {
    if (!appliedRef.current) return;
    const run = (runRef.current += 1);
    setState({ phase: 'running' });
    try {
      const [{ readSyncState }, { compareRestoredCounts, evaluateRestoreHealth }, after] =
        await Promise.all([
          import('@/lib/backup/restore-health-data'),
          // 판정 코드도 검사할 때 받는다 — 복원 화면의 첫 로딩을 늘리지 않는다
          import('@/lib/backup/restore-health'),
          readMetrics(),
        ]);
      const syncState = await readSyncState();
      if (run !== runRef.current) return;
      const { backupStores, counts, errors } = appliedRef.current;
      const result = evaluateRestoreHealth({
        counts: counts && compareRestoredCounts({ backupStores, ...counts }),
        errors,
        before: beforeRef.current,
        after,
        ...syncState,
      });
      setState({ phase: 'done', result });
    } catch (error) {
      console.warn('[restore-health] 검사 실패', error);
      if (run === runRef.current) setState({ phase: 'error' });
    }
  }, []);

  /**
   * 복원 직후에 호출한다.
   * @param {{ backupStores: object, counts: object|null, errors: object[] }} applied
   *   counts는 다른 기록이 더해지기 전에 센 값
   */
  const start = useCallback(
    applied => {
      appliedRef.current = applied;
      return check();
    },
    [check]
  );

  const reset = useCallback(() => {
    runRef.current += 1;
    appliedRef.current = null;
    beforeRef.current = null;
    setState(null);
  }, []);

  return { state, captureBefore, start, recheck: check, reset };
}
