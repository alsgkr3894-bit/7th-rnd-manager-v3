'use client';
import { useEffect, useMemo } from 'react';
import { classifyError } from '@/lib/ops/classify-error';
import { recordClientError } from '@/lib/ops/client-errors';

export default function RouteError({ error, reset }) {
  const info = useMemo(() => classifyError(error), [error]);
  useEffect(() => {
    recordClientError(error, 'route');
  }, [error]);
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '40vh',
        gap: 16,
        padding: '32px 16px',
        textAlign: 'center',
      }}
    >
      <p style={{ color: 'var(--text-1)', fontSize: 14, fontWeight: 700, margin: 0 }}>
        이 화면에서 {info.title}가 발생했습니다.
      </p>
      <p style={{ color: 'var(--text-2)', fontSize: 13, margin: 0, maxWidth: 420 }}>
        {info.action}
      </p>
      <p style={{ color: 'var(--text-4)', fontSize: 11, margin: 0 }}>{info.code}</p>
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          onClick={reset}
          style={{
            padding: '8px 18px',
            borderRadius: 8,
            border: '1px solid var(--border-strong)',
            background: 'var(--surface)',
            color: 'var(--text-1)',
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          다시 시도
        </button>
        <a
          href="/"
          style={{
            padding: '8px 18px',
            borderRadius: 8,
            border: '1px solid transparent',
            background: 'var(--accent)',
            color: '#fff',
            fontSize: 13,
            textDecoration: 'none',
            display: 'inline-flex',
            alignItems: 'center',
          }}
        >
          홈으로
        </a>
      </div>
    </div>
  );
}
