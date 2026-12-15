'use client';

import { useState } from 'react';

function PctInput({ value, onCommit, style }) {
  const [draft, setDraft] = useState(null);
  function commit() {
    if (draft == null) return;
    const num = parseFloat(draft);
    if (Number.isFinite(num)) onCommit(Math.max(0, Math.min(100, num)));
    setDraft(null);
  }
  return (
    <input
      type="number"
      min={0}
      max={100}
      value={draft ?? value}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
      style={style}
    />
  );
}

export function MarginCostThresholdBar({
  warnPct,
  setWarnPct,
  critPct,
  setCritPct,
  showHidden,
  hiddenCount,
  setShowHidden,
}) {
  return (
    <div
      style={{
        display: 'flex',
        gap: 14,
        alignItems: 'center',
        flexWrap: 'wrap',
        margin: '2px 0 10px',
        fontSize: 12,
        color: 'var(--text-3)',
      }}
    >
      <span style={{ fontWeight: 700 }}>원가율 경고선</span>
      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        경고 ≥
        <PctInput
          value={warnPct}
          onCommit={setWarnPct}
          style={{
            width: 56,
            minHeight: 32,
            padding: '3px 6px',
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'var(--surface)',
            color: 'var(--text-1)',
          }}
        />
        %
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        비상 ≥
        <PctInput
          value={critPct}
          onCommit={setCritPct}
          style={{
            width: 56,
            minHeight: 32,
            padding: '3px 6px',
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'var(--surface)',
            color: 'var(--text-1)',
          }}
        />
        %
      </label>
      {hiddenCount > 0 && (
        <button
          className="btn sm"
          style={{ marginLeft: 'auto' }}
          onClick={() => setShowHidden(v => !v)}
        >
          {showHidden ? '숨김 행 감추기' : `숨김 ${hiddenCount}개 보기`}
        </button>
      )}
    </div>
  );
}
