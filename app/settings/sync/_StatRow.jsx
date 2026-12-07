export function StatRow({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
      <span style={{ color: 'var(--text-3)' }}>{label}</span>
      <span className="num" style={{ fontWeight: 700 }}>
        {value}
      </span>
    </div>
  );
}
