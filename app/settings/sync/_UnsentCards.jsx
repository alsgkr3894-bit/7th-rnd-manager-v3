import { formatNumber } from '@/lib/format';

export function PendingChangesCard({ pendingCount }) {
  return (
    <section className="card" style={{ marginTop: 16, borderColor: 'var(--warn)' }} role="status">
      <div className="card-title" style={{ color: 'var(--warn)' }}>
        서버에 아직 보내지 못한 변경 {formatNumber(pendingCount)}건
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>
        이 브라우저에 보관돼 있어 창을 닫거나 PC를 다시 켜도 남습니다. 서버가 응답하면 자동으로
        보냅니다.
      </div>
    </section>
  );
}

export function DeadLettersCard({ deadLetters, onClear }) {
  return (
    <section
      className="card"
      style={{ marginTop: 16, borderColor: 'var(--negative)' }}
      data-testid="sync-dead-letters"
    >
      <div className="card-title" style={{ color: 'var(--negative)' }}>
        서버가 거절해 건너뛴 저장 {deadLetters.length}건
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>
        아래 항목은 로컬에는 저장됐지만 서버가 받지 않았습니다. 이 브라우저의 다른 저장은 계속
        서버로 전송됩니다. 반복되면 개발자에게 알려주세요.
      </div>
      <ul style={{ margin: '8px 0 0 16px', fontSize: 12, color: 'var(--text-3)' }}>
        {deadLetters.slice(-10).map((item, index) => (
          <li key={`${item.at}-${index}`}>
            {item.at.slice(0, 10)} {item.at.slice(11, 19)} (UTC) · {item.storeName}
            {item.recordKey != null ? `#${item.recordKey}` : ''} · {item.type} — {item.error}
          </li>
        ))}
      </ul>
      <button className="btn sm" type="button" style={{ marginTop: 10 }} onClick={onClear}>
        목록 지우기
      </button>
    </section>
  );
}
