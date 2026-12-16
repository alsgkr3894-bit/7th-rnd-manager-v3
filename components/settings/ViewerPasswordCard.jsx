'use client';
import { useEffect, useState } from 'react';
import { changeServerViewerPassword } from '@/lib/auth';
import { getServerSession } from '@/lib/auth/server-role';
import { passwordProblem } from '@/lib/auth/password-policy';
import { showToast } from '@/components/Toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

const labelStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: 'var(--text-2)',
  display: 'block',
  marginBottom: 4,
};

export function ViewerPasswordCard() {
  const [configured, setConfigured] = useState(null);
  const [admin, setAdmin] = useState('');
  const [next, setNext] = useState('');
  const [conf, setConf] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    let alive = true;
    getServerSession().then(
      session => {
        if (alive) setConfigured(session.viewerPasswordConfigured);
      },
      error => {
        if (alive) setErr(error?.message || '서버 로그인 상태를 확인하지 못했습니다.');
      }
    );
    return () => {
      alive = false;
    };
  }, []);

  async function submit(remove) {
    setErr('');
    if (!admin) {
      setErr('관리자 비밀번호를 입력하세요.');
      return;
    }
    if (!remove) {
      const problem = passwordProblem(next);
      if (problem) {
        setErr(`조회자 ${problem}`);
        return;
      }
      if (next !== conf) {
        setErr('조회자 비밀번호가 일치하지 않습니다.');
        return;
      }
    }
    setBusy(true);
    try {
      await changeServerViewerPassword({ adminPassword: admin, viewerPassword: next, remove });
      setAdmin('');
      setNext('');
      setConf('');
      setConfigured(!remove);
      showToast(
        remove
          ? '조회자 비밀번호를 해제했습니다. 다른 곳의 로그인은 해제됩니다.'
          : '조회자 비밀번호를 저장했습니다. 다른 곳의 로그인은 해제됩니다.',
        'ok'
      );
    } catch (error) {
      setErr(error?.message || '조회자 비밀번호를 바꾸지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const fields = [
    { id: 'viewer-admin-password', label: '관리자 비밀번호', val: admin, set: setAdmin },
    { id: 'viewer-new-password', label: '조회자 비밀번호', val: next, set: setNext },
    { id: 'viewer-confirm-password', label: '조회자 비밀번호 확인', val: conf, set: setConf },
  ];

  return (
    <div className="card" style={{ marginTop: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>조회자 비밀번호</h2>
      <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 16 }}>
        조회자 비밀번호로 로그인하면 조회만 할 수 있고 서버도 저장을 거부합니다. 관리자 비밀번호와
        달라야 합니다. 바꾸거나 해제하면 다른 브라우저와 PC의 로그인은 바로 해제됩니다.
        {configured !== null && (
          <>
            {' '}
            현재: <b>{configured ? '설정됨' : '설정 안 됨'}</b>
          </>
        )}
      </p>
      <form
        onSubmit={e => {
          e.preventDefault();
          void submit(false);
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 320 }}
      >
        {fields.map(({ id, label, val, set }) => (
          <div key={id}>
            <label htmlFor={id} style={labelStyle}>
              {label}
            </label>
            <input
              id={id}
              type="password"
              value={val}
              onChange={e => {
                set(e.target.value);
                setErr('');
              }}
              autoComplete={id === 'viewer-admin-password' ? 'current-password' : 'new-password'}
              className="form-input"
              style={{ width: '100%', boxSizing: 'border-box' }}
            />
          </div>
        ))}
        {err && (
          <div style={{ fontSize: 13, color: 'var(--negative)', fontWeight: 600 }}>{err}</div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button type="submit" className="btn primary sm" disabled={busy}>
            {busy ? '처리 중…' : configured ? '조회자 비밀번호 변경' : '조회자 비밀번호 설정'}
          </button>
          {configured && (
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={() => setConfirmRemove(true)}
            >
              해제
            </button>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={confirmRemove}
        message="조회자 비밀번호를 해제합니다. 조회자로 로그인한 곳은 모두 로그아웃됩니다."
        danger
        onConfirm={() => {
          setConfirmRemove(false);
          void submit(true);
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </div>
  );
}
