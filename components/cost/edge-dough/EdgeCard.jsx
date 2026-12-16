'use client';
import { Icon } from '@/components/icons';
import { formatNumber } from '@/lib/format';
import { edgeCostResult, edgeIssues } from '@/lib/cost/edge-dough';
import { describeCostIssues } from '@/lib/cost/shared/effective-cost';

export function EdgeCard({ edge, unitPriceMap, canEdit = true, onEdit, onDelete }) {
  // 단가·수량이 빠진 구성품이 있으면 총 원가는 0원·부분합이 아니라 계산 불가다.
  const costResult = edgeCostResult(edge, unitPriceMap ?? new Map());
  const total = costResult.cost;
  const compCount = edge.components?.length || 0;
  const storedIssues = edgeIssues(edge);
  const issues =
    compCount > 0 && storedIssues.length === 0 && total == null ? costResult.issues : storedIssues;
  const sizeLabel = edge.size ? ` ${edge.size}` : '';
  const hasDisplayableTotal = compCount > 0 && total != null;
  const totalColor = !hasDisplayableTotal
    ? 'var(--text-4)'
    : total < 0
      ? 'var(--negative)'
      : 'var(--text-1)';

  return (
    <div
      className="card"
      style={{
        padding: '14px 18px',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        flexWrap: 'wrap',
        minWidth: 0,
        width: '100%',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontWeight: 700, fontSize: 15 }}>
            {edge.edgeType}
            {sizeLabel}
          </span>
          <span
            style={{
              fontSize: 11,
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              color: 'var(--text-3)',
            }}
          >
            {edge.edgeCode}
          </span>
          {compCount === 0 && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 6,
                background: 'var(--warn-soft)',
                color: 'var(--warn)',
              }}
            >
              비어있음
            </span>
          )}
          {edge.__seedPlaceholder && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 6,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              미등록 시드
            </span>
          )}
          {compCount > 0 && issues.length > 0 && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 6,
                background: 'var(--warn-soft)',
                color: 'var(--warn)',
              }}
            >
              구성 미완료
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
          구성품 {compCount}개
          {issues.length > 0 && compCount > 0 && (
            <span style={{ marginLeft: 8, color: 'var(--warn)' }}>
              · {issues.length}건 확인 필요
            </span>
          )}
        </div>
      </div>

      <div style={{ textAlign: 'right', minWidth: 96 }}>
        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>총 원가</div>
        <div
          style={{
            fontSize: 18,
            fontWeight: 800,
            color: totalColor,
            lineHeight: 1.2,
          }}
        >
          {hasDisplayableTotal ? (
            <>
              {formatNumber(total)}
              <span style={{ fontSize: 12, fontWeight: 600, marginLeft: 2 }}>원</span>
            </>
          ) : compCount > 0 ? (
            <span
              title={`원가 계산 불가: ${describeCostIssues(costResult.issues)}`}
              style={{ fontSize: 13, color: 'var(--warn)' }}
            >
              계산 불가
            </span>
          ) : (
            '—'
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <button className="btn sm" onClick={onEdit} disabled={!canEdit}>
          <Icon.edit style={{ width: 13, height: 13 }} /> 편집
        </button>
        {onDelete && (
          <button
            className="btn sm"
            aria-label={`${edge.edgeType || edge.edgeCode || 'edge'} 삭제`}
            onClick={onDelete}
            disabled={!canEdit}
            style={{ color: 'var(--text-3)' }}
          >
            <Icon.trash style={{ width: 13, height: 13 }} />
          </button>
        )}
      </div>
    </div>
  );
}
