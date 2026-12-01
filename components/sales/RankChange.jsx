import { describeRankChange } from '@/lib/sales/ranking';

const VIEW = {
  up: { color: 'var(--positive)', label: steps => `▲ ${steps} 상승` },
  down: { color: 'var(--negative)', label: steps => `▼ ${steps} 하락` },
  same: { color: 'var(--text-3)', label: () => '– 유지' },
  new: { color: 'var(--accent-text)', label: () => '신규 진입' },
};

/**
 * RankChange — 순위표 한 행의 지난달 대비 순위 변동
 *
 * @param {number} rank 이번 달 순위
 * @param {number|null} prevRank 지난달 순위 (없으면 신규 진입)
 * @param {string} previousLabel 지난달 이름 ('10월')
 */
export function RankChange({ rank, prevRank, previousLabel }) {
  const { type, steps } = describeRankChange(rank, prevRank);
  const view = VIEW[type];

  return (
    <div
      className="sales-rank-change"
      style={{ display: 'flex', flexDirection: 'column', gap: 2, whiteSpace: 'nowrap' }}
    >
      <span className="num" style={{ fontSize: 13, fontWeight: 700, color: view.color }}>
        {view.label(steps)}
      </span>
      <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
        {type === 'new' ? `${previousLabel} 판매 없음` : `${previousLabel} ${prevRank}위`}
      </span>
    </div>
  );
}
