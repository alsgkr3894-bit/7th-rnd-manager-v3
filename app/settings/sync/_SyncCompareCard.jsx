import { formatNumber } from '@/lib/format';
import { StatRow } from './_StatRow';

export function SyncCompareCard({
  brandId,
  manifest,
  rows,
  loading,
  loadError,
  running,
  progress,
  onHydrate,
}) {
  const plannedRows = progress?.plannedRows || manifest?.totalRows || 0;
  const doneRows = progress?.totalRows || 0;
  const pct = plannedRows > 0 ? Math.min(100, Math.round((doneRows / plannedRows) * 100)) : 0;

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: 12,
        }}
      >
        <div>
          <div className="card-title" style={{ margin: 0 }}>
            서버 · 로컬 비교
          </div>
          <div className="card-sub">브랜드 {brandId}</div>
        </div>
        <button
          className="btn primary"
          type="button"
          onClick={onHydrate}
          disabled={running || loading || !manifest || (manifest.totalRows || 0) === 0}
        >
          {running ? '불러오는 중…' : '서버에서 불러오기'}
        </button>
      </div>

      {loadError && (
        <div
          style={{
            border: '1px solid var(--negative)',
            borderRadius: 8,
            padding: '12px 14px',
            fontSize: 13,
            color: 'var(--negative)',
            marginBottom: 12,
          }}
        >
          서버에 연결하지 못했습니다 — {loadError}
          <div style={{ color: 'var(--text-3)', marginTop: 6, fontSize: 12 }}>
            운영 PC의 서버가 켜져 있는지, LAN 접속이 허용됐는지(RND_ALLOW_LAN) 확인해주세요.
          </div>
        </div>
      )}

      {running && (
        <div style={{ marginBottom: 12 }}>
          <div
            style={{
              height: 8,
              borderRadius: 999,
              background: 'var(--surface-2)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: '100%',
                background: 'var(--accent)',
                transition: 'width .2s',
              }}
            />
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
            {progress?.storeName ? `${progress.storeName} · ` : ''}
            {formatNumber(doneRows)} / {formatNumber(plannedRows)}건
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ color: 'var(--text-3)', fontSize: 13 }}>불러오는 중…</div>
      ) : rows.length === 0 ? (
        <div style={{ color: 'var(--text-3)', fontSize: 13 }}>서버에 저장된 데이터가 없습니다.</div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: 10,
              marginBottom: 12,
            }}
          >
            <StatRow label="서버 총 행" value={formatNumber(manifest.totalRows)} />
            <StatRow label="스토어" value={formatNumber(rows.length)} />
            <StatRow label="무시된 중복" value={formatNumber(manifest.totalForkedRows || 0)} />
          </div>
          <div className="paper-table-scroll" style={{ overflowX: 'auto' }}>
            <table className="paper-table">
              <thead>
                <tr>
                  <th>스토어</th>
                  <th style={{ width: 90, textAlign: 'right' }}>서버</th>
                  <th style={{ width: 90, textAlign: 'right' }}>이 PC</th>
                  <th style={{ width: 90, textAlign: 'right' }}>차이</th>
                  <th style={{ width: 90, textAlign: 'right' }}>무시된 중복</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const diff = row.rows - row.localRows;
                  return (
                    <tr key={row.storeName}>
                      <td>
                        {row.storeName}
                        {row.shared && (
                          <span className="chip" style={{ marginLeft: 6, fontSize: 10 }}>
                            공용
                          </span>
                        )}
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        {formatNumber(row.rows)}
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        {formatNumber(row.localRows)}
                      </td>
                      <td
                        className="num"
                        style={{
                          textAlign: 'right',
                          color: diff === 0 ? 'var(--text-3)' : 'var(--accent-text)',
                        }}
                      >
                        {diff === 0 ? '—' : `${diff > 0 ? '+' : ''}${formatNumber(diff)}`}
                      </td>
                      <td
                        className="num"
                        style={{
                          textAlign: 'right',
                          color: row.forkedRows > 0 ? 'var(--negative)' : 'var(--text-3)',
                        }}
                      >
                        {row.forkedRows > 0 ? formatNumber(row.forkedRows) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
