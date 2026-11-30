'use client';
import { formatAge } from '@/lib/ops/status-view';

const TONE = {
  ok: { color: 'var(--positive)', text: '정상' },
  warn: { color: 'var(--warn)', text: '주의' },
  error: { color: 'var(--negative)', text: '문제' },
  unknown: { color: 'var(--text-4)', text: '확인 중' },
};

export function StatusTileGrid({ tiles }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
        gap: 12,
      }}
    >
      {tiles.map(item => {
        const tone = TONE[item.tone] || TONE.unknown;
        return (
          <div key={item.id} className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)' }}>
                {item.label}
              </span>
              <span style={{ fontSize: 11, fontWeight: 800, color: tone.color }}>
                ● {tone.text}
              </span>
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 8 }}>{item.summary}</div>
            {item.action && (
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6, lineHeight: 1.6 }}>
                {item.action}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Table({ title, head, rows, empty }) {
  return (
    <div className="card" style={{ padding: 16, marginTop: 12 }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{title}</div>
      {rows.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-4)' }}>{empty}</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {head.map(label => (
                  <th key={label} style={{ textAlign: 'left', padding: '4px 8px' }}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells, index) => (
                <tr key={index} style={{ borderTop: '1px solid var(--divider)' }}>
                  {cells.map((cell, cellIndex) => (
                    <td key={cellIndex} style={{ padding: '5px 8px' }}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const when = iso => (iso ? new Date(iso).toLocaleString('ko-KR') : '—');
const ms = value => (value == null ? '—' : `${value}ms`);

export function StatusDetails({ status }) {
  if (!status) return null;
  const { server, scheduler, boots = [] } = status;
  const task = (label, item) => [
    label,
    when(item?.lastRunAt),
    when(item?.lastOkAt),
    item?.failures ? `${item.failures}회 (${item.lastErrorCode})` : '없음',
  ];
  return (
    <>
      <Table
        title={`서버 성능 — 켜진 지 ${formatAge(server.uptimeSec / 3600).replace(' 전', '')}, 메모리 ${server.memory.rssMb}MB, 처리 지연 p95 ${ms(server.eventLoopP95Ms)}`}
        head={['요청', '횟수', '중간값', 'p95', '서버 오류']}
        rows={server.routes.map(route => [
          route.route,
          route.count,
          ms(route.p50Ms),
          ms(route.p95Ms),
          route.serverErrors,
        ])}
        empty="아직 처리한 요청이 없습니다."
      />
      <Table
        title={`자동 작업 — 마지막 점검 ${when(scheduler.lastTickAt)}`}
        head={['작업', '마지막 실행', '마지막 성공', '연속 실패']}
        rows={[task('백업', scheduler.backup), task('복원 검증', scheduler.verify)]}
      />
      <Table
        title="서버 시작 기록 (최근 5회)"
        head={['사이트 시작', 'PC 부팅']}
        rows={boots.map(boot => [when(boot.startedAt), when(boot.osBootAt)])}
        empty="평소 시작 파일로 켠 서버의 기록만 남습니다."
      />
    </>
  );
}
