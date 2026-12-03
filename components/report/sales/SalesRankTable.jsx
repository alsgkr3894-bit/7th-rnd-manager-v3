'use client';
import { SalesRankItemRows } from './SalesRankTableRows';

export function SalesRankTable({
  items,
  opts,
  compareLabel = '전월',
  canEdit = false,
  onMarkIrregular,
  onUnmarkIrregular,
  onUndiscontinue,
  onToggleUnregistered,
}) {
  return (
    <table className="paper-table">
      <thead>
        <tr>
          <th style={{ width: 36 }}>#</th>
          <th>메뉴명 (중분류)</th>
          <th style={{ width: 90, textAlign: 'right' }}>판매량</th>
          {opts.revenue && <th style={{ width: 100, textAlign: 'right' }}>매출액</th>}
          {opts.prevComp && <th style={{ width: 80, textAlign: 'right' }}>{compareLabel}</th>}
          {opts.prevComp && <th style={{ width: 80, textAlign: 'right' }}>증감</th>}
          {opts.prevComp && <th style={{ width: 64, textAlign: 'right' }}>순위 변동</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((item, index) => (
          <SalesRankItemRows
            key={item.name}
            item={item}
            index={index}
            opts={opts}
            canEdit={canEdit}
            onMarkIrregular={onMarkIrregular}
            onUnmarkIrregular={onUnmarkIrregular}
            onUndiscontinue={onUndiscontinue}
            onToggleUnregistered={onToggleUnregistered}
          />
        ))}
      </tbody>
    </table>
  );
}
