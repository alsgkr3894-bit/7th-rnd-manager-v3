'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getPendingServerStoreSyncCount } from '@/lib/db/server-sync';
import { formatNumber } from '@/lib/format';
import { fetchAppJson } from '@/lib/session';
import { listOpsProblems, nextDismissed, problemSignature } from '@/lib/ops/status-view';

export const OPS_CHECK_INTERVAL_MS = 60_000;
const OPS_CHECK_TIMEOUT_MS = 15_000;

function connectionOf(error) {
  const status = Number(error?.status);
  if (status === 401) return 'expired';
  if (!Number.isFinite(status) || status >= 500) return 'down';
  return 'ok';
}
const DISMISS_KEY = 'v3:ops:dismissed-problems';

function readDismissed() {
  try {
    return sessionStorage.getItem(DISMISS_KEY) || '';
  } catch {
    return '';
  }
}

function saveDismissed(signature) {
  try {
    sessionStorage.setItem(DISMISS_KEY, signature);
  } catch {
    // 저장할 수 없으면 이번 화면에서만 닫는다
  }
}

/**
 * 백업·복원 검증·디스크·DB에 문제가 있으면 화면 아래에 계속 보여준다(토스트처럼 사라지지 않음).
 * 닫은 문제는 그대로인 동안 다시 띄우지 않고, 바뀌거나 해결됐다가 다시 생기면 또 나온다.
 */
export default function OpsAlertBanner() {
  const [problems, setProblems] = useState([]);
  const [dismissed, setDismissed] = useState('');
  const [connection, setConnection] = useState('ok');
  const [unsent, setUnsent] = useState(0);

  useEffect(() => {
    let alive = true;
    setDismissed(readDismissed());
    const check = async () => {
      try {
        const status = await fetchAppJson('/api/db/status', {
          signal: AbortSignal.timeout(OPS_CHECK_TIMEOUT_MS),
        });
        if (!alive) return;
        setConnection('ok');
        const next = listOpsProblems(status);
        setProblems(next);
        const kept = nextDismissed(readDismissed(), next);
        setDismissed(kept);
        saveDismissed(kept);
      } catch (error) {
        console.warn('[ops] 상태 확인 실패:', error?.status || error?.name || 'unknown');
        if (!alive) return;
        // 서버가 꺼졌거나 로그인이 만료되면 저장이 이 PC에만 남는다 — 화면 위에 계속 알린다
        setConnection(connectionOf(error));
        setUnsent(getPendingServerStoreSyncCount());
      }
    };
    void check();
    const timer = setInterval(check, OPS_CHECK_INTERVAL_MS);
    // 창으로 돌아올 때도 바로 확인한다 — 다음 확인 주기를 기다리지 않아도 알림이 뜬다
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const signature = problemSignature(problems);
  const connectionBar =
    connection === 'ok' ? null : (
      <div
        role="alert"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 1000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: '10px 16px',
          fontSize: 13,
          fontWeight: 700,
          background: 'var(--negative)',
          color: '#fff',
          boxShadow: '0 2px 12px rgba(0,0,0,0.18)',
        }}
      >
        <span style={{ fontSize: 15 }}>⚠</span>
        <span style={{ textAlign: 'center' }}>
          {connection === 'expired'
            ? '로그인이 만료됐습니다. 다시 로그인하기 전까지 저장한 내용은 이 PC에만 남고 서버에는 올라가지 않습니다'
            : '사이트 서버에 연결할 수 없습니다. 저장한 내용은 이 PC에만 남고 서버에는 올라가지 않습니다'}
          {unsent > 0 ? ` (서버에 못 보낸 작업 ${formatNumber(unsent)}건)` : ''}.
        </span>
        {connection === 'expired' ? (
          <a
            className="btn sm"
            href="/login"
            style={{
              background: '#fff',
              color: 'var(--negative)',
              borderColor: '#fff',
              flexShrink: 0,
            }}
          >
            다시 로그인
          </a>
        ) : (
          <Link
            className="btn sm"
            href="/settings/status"
            style={{
              background: '#fff',
              color: 'var(--negative)',
              borderColor: '#fff',
              flexShrink: 0,
            }}
          >
            시스템 상태 보기
          </Link>
        )}
      </div>
    );
  if (!problems.length || signature === dismissed) return connectionBar;

  const close = () => {
    setDismissed(signature);
    saveDismissed(signature);
  };

  return (
    <>
      {connectionBar}
      <div
        role="alert"
        style={{
          position: 'fixed',
          left: 16,
          bottom: 16,
          zIndex: 900,
          maxWidth: 420,
          padding: '12px 14px',
          borderRadius: 10,
          background: 'var(--surface)',
          border: '1px solid var(--negative)',
          boxShadow: 'var(--shadow-md)',
          fontSize: 13,
        }}
      >
        <div style={{ fontWeight: 800, color: 'var(--negative)', marginBottom: 4 }}>
          ⚠ 확인이 필요합니다
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
          {problems.map(item => (
            <li key={item.id}>
              {item.label}: {item.summary}
            </li>
          ))}
        </ul>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <Link className="btn primary" href="/settings/status">
            시스템 상태 보기
          </Link>
          <button type="button" className="btn" onClick={close}>
            닫기
          </button>
        </div>
      </div>
    </>
  );
}
