'use client';
import { useCallback, useEffect, useState } from 'react';
import { formatNumber } from '@/lib/format';
import { fetchAppJson } from '@/lib/session';

const ACTION_LABEL = {
  'store.clear': '저장소 전체 비우기',
  'store.bulk-delete': '여러 행 삭제',
  'conflict.resolve': '충돌 해결',
};
const RESOLUTION_LABEL = { 'keep-base': '기본 값 유지', 'adopt-fork': '분기 값으로 교체' };

function formatTime(iso) {
  return typeof iso === 'string' ? iso.slice(0, 19).replace('T', ' ') : '—';
}

function describe(entry) {
  if (entry.action === 'store.clear') {
    return `${entry.storeName} ${formatNumber(entry.count || 0)}행 삭제`;
  }
  if (entry.action === 'store.bulk-delete') {
    return `${entry.storeName} ${formatNumber(entry.count || 0)}행 삭제`;
  }
  if (entry.action === 'conflict.resolve') {
    return `${entry.storeName} ${entry.baseKey || ''} · ${
      RESOLUTION_LABEL[entry.resolution] || entry.resolution || ''
    }`;
  }
  return entry.storeName || '';
}

function context(entry) {
  const parts = [];
  if (entry.brandId) parts.push(`브랜드 ${entry.brandId}`);
  // 비우기와 같은 요청에 저장이 함께 오면 전체 복원·재전송일 가능성이 높다
  if (entry.action === 'store.clear' && entry.requestUpserts > 0) {
    parts.push(`같은 요청에서 ${formatNumber(entry.requestUpserts)}행 다시 저장`);
  }
  return parts.join(' · ');
}

/** 서버 데이터의 삭제·복원·충돌 해결 이력(읽기 전용) */
export function AuditLogCard() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [entries, setEntries] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAppJson('/api/db/audit?limit=100');
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      setError(err?.message || '이력을 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  return (
    <section className="card" style={{ marginTop: 16 }} data-testid="audit-log-card">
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
            서버 삭제·복원 이력
          </div>
          <div className="card-sub">
            저장소를 비우거나 여러 행을 지운 작업, 충돌 해결을 시각순으로 기록합니다. 데이터 내용은
            남기지 않습니다.
          </div>
        </div>
        <button type="button" className="btn" onClick={() => setOpen(value => !value)}>
          {open ? '닫기' : '이력 보기'}
        </button>
      </div>

      {open && (
        <div style={{ marginTop: 10 }}>
          {loading && !entries ? (
            <div style={{ fontSize: 13, color: 'var(--text-3)' }}>불러오는 중…</div>
          ) : error ? (
            <div style={{ fontSize: 13, color: 'var(--negative)' }}>{error}</div>
          ) : !entries || entries.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-3)' }}>기록된 작업이 없습니다.</div>
          ) : (
            <div className="paper-table-scroll" style={{ overflowX: 'auto' }}>
              <table className="paper-table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ width: 150 }}>시각</th>
                    <th style={{ width: 150 }}>작업</th>
                    <th>내용</th>
                    <th>참고</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry, index) => (
                    <tr key={`${entry.at}-${index}`}>
                      <td className="num">{formatTime(entry.at)}</td>
                      <td>{ACTION_LABEL[entry.action] || entry.action}</td>
                      <td>{describe(entry)}</td>
                      <td style={{ color: 'var(--text-3)' }}>{context(entry)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
