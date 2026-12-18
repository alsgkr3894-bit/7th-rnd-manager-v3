'use client';
import { memo, Fragment } from 'react';
import { formatNumber } from '@/lib/format';
import {
  applyDiscount,
  calcNetRevenue,
  calcPlatformMargin,
  isNetRevenueDeficit,
} from '@/lib/cost/margin/platforms';
import { copyText } from '@/lib/ui/clipboard';
import { MC } from '@/lib/cost/margin/rate-color';
import { HALF_HALF_COST_NOTE, formatHalfHalfBasis } from '@/lib/cost/half-half';
import { describeCostIssues } from '@/lib/cost/shared/effective-cost';
import {
  describeManualAssumed,
  describeReplacedPrices,
  MANUAL_SAME_LABEL,
  REPLACED_PRICE_LABEL,
} from '@/lib/report/cost-comparison';

export { MC };

const GRP_BORDER = { borderLeft: '2px solid var(--divider)' };

function getCostEntry(costMap, label) {
  if (!Object.prototype.hasOwnProperty.call(costMap || {}, label)) {
    return { hasCost: false, cost: 0 };
  }
  const cost = Number(costMap[label]);
  return Number.isFinite(cost) ? { hasCost: true, cost } : { hasCost: false, cost: 0 };
}

export const MarginRow = memo(function MarginRow({
  r,
  sizeLabels,
  activePlatform,
  discount,
  hasAdjustment,
  viewMode,
  warnPct = 30,
  critPct = 40,
  onToggleHide,
  canEdit = false,
}) {
  const subLabel = r.menuSubCategoryCode
    ? `${r.menuSubCategoryCode} ${r.menuSubCategory || ''}`.trim()
    : r.menuSubCategory || '-';

  return (
    <tr style={r.hidden ? { opacity: 0.5 } : undefined}>
      <td className="sticky-col" style={{ whiteSpace: 'nowrap' }}>
        <span className="chip">{r.menuCategory || '기타'}</span>
      </td>
      <td style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
        {r.menuName}
        {r.menuCode && (
          <div
            style={{
              fontSize: 10,
              color: 'var(--text-4)',
              fontFamily: 'monospace',
              fontWeight: 400,
            }}
          >
            {r.menuCode}
          </div>
        )}
        {r.manualAssumed && (
          <div
            title={describeManualAssumed(r.manualAssumed)}
            style={{ fontSize: 10, color: 'var(--text-4)', fontWeight: 400 }}
          >
            {MANUAL_SAME_LABEL}
          </div>
        )}
        {r.replacedPrice && (
          <div
            title={describeReplacedPrices(r.replacedPrice)}
            style={{ fontSize: 10, color: 'var(--text-4)', fontWeight: 400 }}
          >
            {REPLACED_PRICE_LABEL}
          </div>
        )}
      </td>
      <td style={{ whiteSpace: 'nowrap', color: 'var(--text-2)', fontSize: 12 }}>{subLabel}</td>

      {sizeLabels.map(l => {
        const { hasCost, cost } = getCostEntry(r.costMap, l);
        const s = r.sizes?.find(s => s.label === l);

        // 할인적용금액
        let netCell = null;
        if (hasAdjustment) {
          if (!s?.sellingPrice) {
            netCell = (
              <td key={l + '_n'} style={{ textAlign: 'right', color: 'var(--text-3)' }}>
                —
              </td>
            );
          } else {
            const eff = applyDiscount(s.sellingPrice, discount);
            const net = calcNetRevenue(eff, activePlatform.fees, l);
            netCell = (
              <td
                key={l + '_n'}
                className="mt-num"
                style={{
                  textAlign: 'right',
                  fontSize: 12,
                  color: net < 0 ? 'var(--negative)' : 'var(--text-2)',
                }}
              >
                {formatNumber(Math.round(net))}
                <span className="mt-won">원</span>
                {eff !== s.sellingPrice && (
                  <div style={{ fontSize: 10, color: 'var(--text-4)' }}>
                    {formatNumber(eff)}원 기준
                  </div>
                )}
              </td>
            );
          }
        }

        // 원가율/마진율
        const eff = applyDiscount(s?.sellingPrice, discount);
        const net = calcNetRevenue(eff, activePlatform.fees, l);
        const costRate = hasCost ? calcPlatformMargin(cost, net) : null;
        const display =
          costRate != null ? (viewMode === 'margin' ? 100 - costRate : costRate) : null;
        const baseCostRate =
          hasAdjustment && hasCost ? calcPlatformMargin(cost, s?.sellingPrice || 0) : null;
        const baseDisplay =
          baseCostRate != null ? (viewMode === 'margin' ? 100 - baseCostRate : baseCostRate) : null;

        const deficit = hasCost && costRate == null && isNetRevenueDeficit(eff, net, cost);
        const rateColor = display != null ? MC(display, viewMode, warnPct, critPct) : null;
        return (
          <Fragment key={l}>
            <td
              className="mt-num"
              style={{ ...GRP_BORDER, textAlign: 'right', color: 'var(--text-2)' }}
            >
              {s?.sellingPrice != null ? (
                <>
                  {formatNumber(s.sellingPrice)}
                  <span className="mt-won">원</span>
                </>
              ) : r.priceIssues?.[l] ? (
                <span
                  title={r.priceIssues[l]}
                  style={{ fontSize: 11, color: 'var(--warn)', fontWeight: 700 }}
                >
                  판매가 미설정
                </span>
              ) : (
                '—'
              )}
            </td>
            {netCell}
            <td
              className="mt-num"
              style={{ textAlign: 'right', color: 'var(--text-2)' }}
              title={
                r.halfHalf?.[l]
                  ? `${HALF_HALF_COST_NOTE} ${formatHalfHalfBasis(r.halfHalf[l])}`
                  : undefined
              }
            >
              {hasCost ? (
                <>
                  {formatNumber(Math.round(cost))}
                  <span className="mt-won">원</span>
                </>
              ) : r.costIssues?.[l] ? (
                <span
                  title={`원가 계산 불가: ${describeCostIssues(r.costIssues[l])}`}
                  style={{ fontSize: 11, color: 'var(--warn)', fontWeight: 700 }}
                >
                  계산 불가
                </span>
              ) : (
                '—'
              )}
              {r.halfHalf?.[l] && (
                <div
                  className="mt-half-basis"
                  style={{
                    fontSize: 10,
                    color: 'var(--text-4)',
                    whiteSpace: 'normal',
                    maxWidth: 180,
                    marginLeft: 'auto',
                  }}
                >
                  {formatHalfHalfBasis(r.halfHalf[l])}
                </div>
              )}
            </td>
            <td style={{ textAlign: 'right' }}>
              {display != null ? (
                <span
                  className="mt-rate"
                  style={{
                    color: rateColor,
                    background: `color-mix(in srgb, ${rateColor} 14%, transparent)`,
                  }}
                >
                  {display.toFixed(1)}%
                </span>
              ) : deficit ? (
                <span
                  title="수수료 차감 후 수령액이 0원 이하입니다"
                  style={{ fontSize: 11, color: 'var(--negative)', fontWeight: 700 }}
                >
                  적자
                </span>
              ) : (
                '—'
              )}
              {baseDisplay != null && baseDisplay !== display && (
                <span style={{ fontSize: 10, color: 'var(--text-4)', marginLeft: 5 }}>
                  ({baseDisplay.toFixed(1)}%)
                </span>
              )}
            </td>
          </Fragment>
        );
      })}

      <td>
        <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
          <button
            className="btn sm"
            style={{ padding: '2px 6px', fontSize: 10 }}
            onClick={async () => {
              const parts = [
                r.menuName,
                ...sizeLabels.map(l => {
                  const { hasCost, cost } = getCostEntry(r.costMap, l);
                  const s = r.sizes?.find(s => s.label === l);
                  const p = s?.sellingPrice || 0;
                  const rate = hasCost && p ? ((cost / p) * 100).toFixed(1) + '%' : '-';
                  const costText = hasCost
                    ? formatNumber(Math.round(cost)) + '원'
                    : r.costIssues?.[l]
                      ? '계산 불가'
                      : '-';
                  return `${l}: 판매가 ${p ? formatNumber(p) + '원' : '-'} / 원가 ${costText} / ${rate}`;
                }),
              ];
              try {
                await copyText(parts.join(' | '));
              } catch {}
            }}
          >
            복사
          </button>
          {r.menuCode && !r.isDerivedEdge && onToggleHide && (
            <button
              className="btn sm"
              style={{
                padding: '2px 6px',
                fontSize: 10,
                color: r.hidden ? 'var(--accent)' : 'var(--text-3)',
              }}
              title={r.hidden ? '표시' : '숨김(표·통계 제외)'}
              onClick={() => onToggleHide(r)}
              disabled={!canEdit}
            >
              {r.hidden ? '표시' : '숨김'}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
});
