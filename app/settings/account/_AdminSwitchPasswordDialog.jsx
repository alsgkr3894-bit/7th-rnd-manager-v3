'use client';
import { useState } from 'react';
import { ModalFrame } from '@/components/ui/ModalFrame';

export function AdminSwitchPasswordDialog({ account, onVerify, onCancel }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async e => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onVerify(password);
    } catch (err) {
      setError(err?.message || '관리자 비밀번호를 확인하지 못했습니다.');
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame title="관리자 계정으로 전환" onClose={onCancel} width="min(360px, 92vw)">
      <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 16 }}>
        &quot;{account.name}&quot; 관리자 계정으로 바꾸려면 관리자 비밀번호를 입력하세요. 서버가
        확인합니다.
      </p>
      <form onSubmit={handleSubmit}>
        <input
          className={`form-input ${error ? 'field-error-shake' : ''}`}
          type="password"
          aria-label="관리자 비밀번호"
          autoComplete="current-password"
          value={password}
          onChange={e => {
            setError('');
            setPassword(e.target.value);
          }}
          placeholder="관리자 비밀번호"
          autoFocus
          style={{ width: '100%', boxSizing: 'border-box', marginBottom: 12 }}
        />
        {error && (
          <div style={{ color: 'var(--negative)', fontSize: 13, marginBottom: 12 }}>{error}</div>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCancel}>
            취소
          </button>
          <button type="submit" className="btn primary" disabled={!password || busy}>
            {busy ? '확인 중…' : '전환'}
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
