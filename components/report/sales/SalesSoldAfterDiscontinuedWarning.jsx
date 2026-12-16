'use client';
import { formatNumber } from '@/lib/format';
import { asObjectArray } from '@/lib/ui/prop-guards';

/**
 * 메뉴마스터 단종일 이후 달에 판매가 있는 메뉴 경고 — 단종일이 틀렸거나 판매명이 다른 메뉴에
 * 잘못 묶였을 수 있다. items는 findSalesAfterDiscontinued() 결과.
 */
export function SalesSoldAfterDiscontinuedWarning({ items }) {
  const list = asObjectArray(items);
  if (list.length === 0) return null;
  return (
    <div
      className="card no-print"
      role="alert"
      style={{
        padding: '10px 18px',
        marginBottom: 12,
        background: 'var(--surface-2)',
        borderLeft: '3px solid var(--warn)',
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-1)' }}>
        단종일 이후 판매 발생 {list.length}건
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
        메뉴마스터 단종일이 지난 달에 판매가 있습니다 — 단종일이나 판매명 연결을 확인해 주세요.
      </div>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--text-2)' }}>
        {list.map(item => (
          <li key={item.name}>
            {item.name}
            {item.menuCodes?.length ? ` (${item.menuCodes.join(', ')})` : ''} · 단종일{' '}
            {item.discontinuedAt} · {item.months?.join(', ')} 판매 {formatNumber(item.quantity)}개
          </li>
        ))}
      </ul>
    </div>
  );
}
