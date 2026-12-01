'use client';
import Link from 'next/link';
import { formatNumber } from '@/lib/format';

const VERDICTS = {
  ok: { label: '정상', color: 'var(--positive)' },
  problem: { label: '확인 필요', color: 'var(--negative)' },
  unknown: { label: '검사 못 함', color: 'var(--warn)' },
};
const numberText = value => (value == null ? '—' : formatNumber(value));

function Verdict({ title, status, children }) {
  const verdict = VERDICTS[status] || VERDICTS.unknown;
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 800 }}>
        {title}: <span style={{ color: verdict.color }}>{verdict.label}</span>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4 }}>{children}</div>
    </div>
  );
}

function FileDetail({ file }) {
  if (file.status === 'unknown') return '복원 직후의 행 수를 읽지 못했습니다.';
  if (file.status === 'ok') return `저장소 ${file.checked}개의 행 수가 백업 파일과 같습니다.`;
  return (
    <>
      {file.errors > 0 && <div>복원 중 실패한 항목 {file.errors}건 (위 목록 참고)</div>}
      {file.mismatches.map(item => (
        <div key={item.store}>
          <code>{item.store}</code> 파일 {numberText(item.expected)}행 → 복원 후{' '}
          {numberText(item.actual)}행
        </div>
      ))}
    </>
  );
}

/**
 * 복원 후 건강검사 결과.
 * @param {{ health: object|null, onRecheck: () => void }} props
 */
export function RestoreHealthPanel({ health, onRecheck }) {
  if (!health) return null;
  const result = health.result;

  return (
    <div
      className="card"
      role="status"
      style={{ marginTop: 12, padding: '12px 14px', background: 'var(--surface)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 800 }}>복원 후 건강검사</div>
        {health.phase !== 'running' && (
          <button type="button" className="btn sm" onClick={onRecheck}>
            다시 검사
          </button>
        )}
      </div>

      {health.phase === 'running' && (
        <div style={{ fontSize: 12, marginTop: 6 }}>데이터를 검사하는 중…</div>
      )}
      {health.phase === 'error' && (
        <div style={{ fontSize: 12, marginTop: 6, color: 'var(--warn)' }}>
          검사 못 함 — 복원 결과와는 별개입니다. 다시 검사해 주세요.
        </div>
      )}

      {result && (
        <>
          <Verdict title="파일 적용" status={result.file.status}>
            <FileDetail file={result.file} />
          </Verdict>
          <Verdict title="업무 데이터 정합성" status={result.business.status}>
            {result.business.status === 'ok' &&
              '화면 사이의 원가와 식자재 연결이 맞고, 서버에도 저장됐습니다.'}
            {result.business.problems.map(problem => (
              <div key={problem.label}>
                {problem.label} · <Link href={problem.href}>확인하기</Link>
              </div>
            ))}
          </Verdict>
          {result.info.length > 0 && (
            <table className="data-table" style={{ marginTop: 10, fontSize: 12 }}>
              <thead>
                <tr>
                  <th>참고 (백업 내용에 따라 달라집니다)</th>
                  <th style={{ width: 90 }}>복원 전</th>
                  <th style={{ width: 90 }}>복원 후</th>
                </tr>
              </thead>
              <tbody>
                {result.info.map(row => (
                  <tr key={row.label}>
                    <td>
                      <Link href={row.href}>{row.label}</Link>
                    </td>
                    <td>{numberText(row.before)}</td>
                    <td>{numberText(row.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 8 }}>
            새로고침하면 이 검사 결과는 사라집니다. 항목은 통합 이슈함에서 다시 볼 수 있습니다.
          </div>
        </>
      )}
    </div>
  );
}
