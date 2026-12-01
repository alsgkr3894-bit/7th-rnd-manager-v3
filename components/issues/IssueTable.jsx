'use client';
import Link from 'next/link';
import { ISSUE_SOURCES, SEVERITY_LABELS } from '@/lib/issues/build';

const SEVERITY_TONE = {
  critical: { background: 'var(--negative-soft)', color: 'var(--negative)' },
  warn: { background: 'var(--warn-soft)', color: 'var(--warn)' },
  info: { background: 'var(--surface-2)', color: 'var(--text-2)' },
};
const SOURCE_LABELS = Object.fromEntries(ISSUE_SOURCES.map(source => [source.id, source.label]));

export function IssueTable({ items }) {
  return (
    <div className="card table-card">
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: 70 }}>중요도</th>
              <th style={{ width: 120 }}>구분</th>
              <th style={{ width: 240 }}>대상</th>
              <th>내용</th>
              <th style={{ width: 90 }} aria-label="바로가기" />
            </tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.id}>
                <td>
                  <span
                    style={{
                      padding: '2px 8px',
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      ...SEVERITY_TONE[item.severity],
                    }}
                  >
                    {SEVERITY_LABELS[item.severity] || item.severity}
                  </span>
                </td>
                <td style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {SOURCE_LABELS[item.source] || item.source}
                </td>
                <td style={{ fontWeight: 600 }}>{item.title}</td>
                <td style={{ fontSize: 12, color: 'var(--text-2)' }}>{item.detail}</td>
                <td style={{ textAlign: 'right' }}>
                  {item.href && (
                    <Link
                      className="btn sm ghost"
                      href={item.href}
                      aria-label={`${item.title} 바로 가기`}
                    >
                      바로 가기
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
