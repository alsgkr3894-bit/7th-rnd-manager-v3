/** 눌러서 여는 기능의 코드를 받는 동안 바로 보이는 안내 */
export function LazyNotice({ text = '여는 중…' }) {
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        top: '20%',
        transform: 'translateX(-50%)',
        zIndex: 1000,
        padding: '10px 18px',
        borderRadius: 999,
        background: 'var(--surface)',
        color: 'var(--text-1)',
        border: '1px solid var(--border)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
        fontSize: 14,
      }}
    >
      {text}
    </div>
  );
}
