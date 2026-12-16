'use client';
import { useCallback, useEffect, useState } from 'react';
import { showToast } from '@/components/Toast';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import { formatNumber } from '@/lib/format';
import { fetchAppJson } from '@/lib/session';

const RESOLUTION_LABEL = {
  'keep-base': '기본 값 유지',
  'adopt-fork': '분기 값으로 교체',
};

function formatTime(iso) {
  return iso ? iso.slice(0, 16).replace('T', ' ') : '—';
}

function ValueCell({ value }) {
  if (value === null || value === undefined) {
    return <span style={{ color: 'var(--text-4)' }}>(없음)</span>;
  }
  return <span style={{ wordBreak: 'break-all' }}>{String(value)}</span>;
}

function ConflictItem({ item, busy, onResolve }) {
  return (
    <div
      className="card-section"
      style={{ borderTop: '1px solid var(--divider)', padding: '12px 0' }}
      data-testid="conflict-item"
    >
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <b>{item.storeName}</b>
        <span className="num" style={{ fontSize: 12, color: 'var(--text-3)' }}>
          {item.baseKey}
        </span>
        <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
          기본 {formatTime(item.baseUpdatedAt)} · 분기 {formatTime(item.forkUpdatedAt)}
          {item.source ? ` · 출처 ${item.source}` : ''}
        </span>
      </div>

      {!item.baseExists ? (
        <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 6 }}>
          기본 행이 서버에 없습니다. 분기 값만 남아 있어요: <ValueCell value={item.forkSummary} />
        </div>
      ) : item.diffs.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
          값은 같고 저장 출처만 달라 갈라진 행입니다. 어느 쪽을 골라도 내용은 같아요.
        </div>
      ) : (
        <div style={{ overflowX: 'auto', marginTop: 6 }}>
          <table className="paper-table" style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 160 }}>필드</th>
                <th>기본 (지금 쓰는 값)</th>
                <th>분기 (숨겨진 값)</th>
              </tr>
            </thead>
            <tbody>
              {item.diffs.map(diff => (
                <tr key={diff.field}>
                  <td>{diff.field}</td>
                  <td>
                    <ValueCell value={diff.base} />
                  </td>
                  <td>
                    <ValueCell value={diff.fork} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn sm"
          disabled={busy || !item.baseExists}
          onClick={() => onResolve(item, 'keep-base')}
          title="지금 쓰는 값을 그대로 두고 분기 행을 지웁니다"
        >
          {RESOLUTION_LABEL['keep-base']}
        </button>
        <button
          type="button"
          className="btn sm"
          disabled={busy}
          onClick={() => onResolve(item, 'adopt-fork')}
          title="분기 값을 지금 쓰는 값으로 올리고 분기 행을 지웁니다"
        >
          {item.baseExists ? RESOLUTION_LABEL['adopt-fork'] : '이 값을 기본으로 복구'}
        </button>
      </div>
    </div>
  );
}

/** 충돌로 갈라진(숨겨진) 서버 행을 원본과 비교하고 하나씩 해결한다. */
export function ConflictCard({ brandId, forkedTotal, disabled, onResolved }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showConfirm, confirmElement } = useConfirmDialog();
  const [error, setError] = useState('');
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = new URLSearchParams({ brandId: brandId || 'main' });
      setData(await fetchAppJson(`/api/db/conflicts?${query}`));
    } catch (err) {
      setError(err?.message || '충돌 목록을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [brandId]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  async function handleResolve(item, resolution) {
    const message =
      resolution === 'adopt-fork'
        ? `"${item.storeName} / ${item.baseKey}"의 서버 값을 분기 값으로 바꿉니다.\n이 PC의 데이터는 바뀌지 않습니다. 진행할까요?`
        : `"${item.storeName} / ${item.baseKey}"의 분기 행을 지웁니다.\n지금 쓰는 값은 그대로입니다. 진행할까요?`;
    if (!(await showConfirm({ title: '충돌 정리', message, confirmLabel: '진행' }))) return;
    setBusy(true);
    try {
      await fetchAppJson('/api/db/conflicts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brandId: item.brandId,
          storeName: item.storeName,
          forkedKey: item.forkedKey,
          resolution,
        }),
      });
      showToast(`${RESOLUTION_LABEL[resolution]} 처리했습니다`, 'ok');
      await load();
      if (typeof onResolved === 'function') await onResolved();
    } catch (err) {
      showToast(err?.message || '처리하지 못했습니다', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="card" style={{ marginTop: 16 }} data-testid="conflict-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="card-title" style={{ margin: 0 }}>
              충돌로 숨겨진 데이터 {formatNumber(forkedTotal)}건
            </div>
            <div className="card-sub">
              다른 브라우저가 같은 항목을 다르게 저장해 서버가 따로 보관한 값입니다. 비교한 뒤
              고르세요.
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={disabled}
            onClick={() => setOpen(value => !value)}
          >
            {open ? '닫기' : '비교하기'}
          </button>
        </div>

        {open && (
          <div style={{ marginTop: 10 }}>
            {loading && !data ? (
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>불러오는 중…</div>
            ) : error ? (
              <div style={{ fontSize: 13, color: 'var(--negative)' }}>{error}</div>
            ) : !data || data.conflicts.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>해결할 충돌이 없습니다.</div>
            ) : (
              <>
                {data.total > data.conflicts.length && (
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 6 }}>
                    {formatNumber(data.total)}건 중 {formatNumber(data.conflicts.length)}건을
                    보여줍니다. 해결하면 다음 건이 나타납니다.
                  </div>
                )}
                {data.conflicts.map(item => (
                  <ConflictItem
                    key={`${item.brandId}|${item.storeName}|${item.forkedKey}`}
                    item={item}
                    busy={busy}
                    onResolve={handleResolve}
                  />
                ))}
              </>
            )}
          </div>
        )}
      </section>
      {confirmElement}
    </>
  );
}
