'use client';
import { SalesMoverRow, SalesRankRow } from '@/components/report/sales/SalesChartRows';
import { isPizzaCategory } from '@/lib/menu-master/category-policy';
import { periodCompareLabel, safeQuantity } from '@/lib/report/period';
import { asDisplayText } from '@/lib/ui/prop-guards';
import { SectionDot, S_MOVER_LABEL, S_SECTION_TITLE_FLEX } from './SalesReportSectionParts';

const S_MOVER_EMPTY = { fontSize: 11, color: 'var(--text-4)', padding: '8px 0' };

export function SalesPizzaMoverSection({ catShares, groupRanking, periodMode }) {
  const compareLabel = periodCompareLabel(periodMode);
  const all = groupRanking.filter(item =>
    isPizzaCategory(item.category, { includePersonal: false })
  );
  if (all.length === 0) return null;

  // 비정규 메뉴는 상승·하락·베스트·워스트에서 빼고, 메뉴마스터 단종 메뉴는 이 기간에 실제로
  // 팔렸으면 베스트·워스트에 단종 배지와 함께 넣는다(상승·하락에서는 뺀다).
  const ranked = all.filter(item => !item.irregular);
  const eligible = ranked.filter(item => !item.discontinued);
  const excludedCount = all.length - eligible.length;

  const pizzaColor =
    catShares.find(category => asDisplayText(category.name).includes('피자'))?.color || '#E1101F';

  const pizzaItems = eligible.filter(item => item.prevQty > 0);
  // 실제로 오른(delta > 0)·내린(delta < 0) 메뉴만 올린다 — 이번 달에 전부 내렸다면 '상승 TOP 5'에
  // 덜 내린 메뉴가 +-475처럼 표시되던 문제.
  const risers = pizzaItems
    .filter(item => item.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 5);
  const fallers = pizzaItems
    .filter(item => item.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 5);
  const maxAbs = Math.max(...pizzaItems.map(item => Math.abs(item.delta)), 1);

  const count = Math.min(5, Math.floor(ranked.length / 2));
  const best = ranked.slice(0, count);
  const worst = ranked.slice(-count).reverse();
  const bestMax = safeQuantity(best[0]?.quantity) || 1;

  return (
    <div className="paper-section print-keep-together">
      <div className="paper-section-title" style={S_SECTION_TITLE_FLEX}>
        <SectionDot color={pizzaColor} />
        피자 {compareLabel} 대비 상승 / 하락 TOP 5
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-4)', marginTop: 2 }}>
        단종·비정규 메뉴는 상승·하락 집계에서 제외되고, 베스트·워스트에는 단종 메뉴도 판매 실적대로
        나옵니다(단종 배지)
        {excludedCount > 0 ? ` (상승·하락 단종 ${excludedCount}개 제외)` : ''}
      </div>

      {pizzaItems.length > 0 ? (
        <div style={{ display: 'flex', gap: 16, marginTop: 10 }}>
          <div style={{ flex: 1 }}>
            <div style={{ ...S_MOVER_LABEL, color: 'var(--positive)' }}>▲ 상승 TOP 5</div>
            {risers.length === 0 && <div style={S_MOVER_EMPTY}>상승한 메뉴가 없습니다</div>}
            {risers.map(item => (
              <SalesMoverRow key={item.name} m={item} up maxAbs={maxAbs} />
            ))}
          </div>
          <div style={{ width: 1, background: 'var(--border)', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ ...S_MOVER_LABEL, color: 'var(--negative)' }}>▼ 하락 TOP 5</div>
            {fallers.length === 0 && <div style={S_MOVER_EMPTY}>하락한 메뉴가 없습니다</div>}
            {fallers.map(item => (
              <SalesMoverRow key={item.name} m={item} up={false} maxAbs={maxAbs} />
            ))}
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--text-3)', padding: '10px 0' }}>
          {compareLabel} 데이터가 없어 {compareLabel} 대비를 표시할 수 없습니다.
        </div>
      )}

      <div style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', gap: 16 }}>
          <div style={{ flex: 1 }}>
            <div style={{ ...S_MOVER_LABEL, color: pizzaColor }}>▲ 베스트 5</div>
            {best.map(item => (
              <SalesRankRow
                key={item.name}
                m={item}
                accent={pizzaColor}
                valueColor={pizzaColor}
                bestMax={bestMax}
              />
            ))}
          </div>
          <div style={{ width: 1, background: 'var(--border)', flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ ...S_MOVER_LABEL, color: 'var(--text-3)' }}>▼ 워스트 5</div>
            {worst.map(item => (
              <SalesRankRow
                key={item.name}
                m={item}
                accent="#94A3B8"
                valueColor="var(--text-3)"
                bestMax={bestMax}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
