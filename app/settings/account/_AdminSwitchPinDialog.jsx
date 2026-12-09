'use client';
import { useState } from 'react';
import { ModalFrame } from '@/components/ui/ModalFrame';

export function AdminSwitchPinDialog({ account, onVerify, onCancel }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);

  const handleSubmit = e => {
    e.preventDefault();
    if (onVerify(pin)) return;
    setError(true);
    setPin('');
  };

  return (
    <ModalFrame title="관리자 계정으로 전환" onClose={onCancel} width="min(360px, 92vw)">
      <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 16 }}>
        &quot;{account.name}&quot; 관리자 계정으로 바꾸려면 설정 PIN을 입력하세요.
      </p>
      <form onSubmit={handleSubmit}>
        <input
          className={`form-input ${error ? 'field-error-shake' : ''}`}
          type="password"
          aria-label="PIN 입력"
          inputMode="numeric"
          value={pin}
          onChange={e => {
            setError(false);
            setPin(e.target.value);
          }}
          placeholder="PIN 입력"
          maxLength={8}
          autoFocus
          style={{ textAlign: 'center', letterSpacing: 8, fontSize: 18, marginBottom: 12 }}
        />
        {error && (
          <div style={{ color: 'var(--negative)', fontSize: 13, marginBottom: 12 }}>
            PIN이 올바르지 않습니다
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onCancel}>
            취소
          </button>
          <button type="submit" className="btn primary" disabled={!pin}>
            전환
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
