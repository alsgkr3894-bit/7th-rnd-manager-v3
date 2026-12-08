'use client';
import { useEffect, useState } from 'react';
import { formatNumber } from '@/lib/format';
import { todayLocalDate } from '@/lib/date/local-date';
import { getPriceHistoryByCode } from '@/lib/price';
import { buildPriceTrend, PRICE_TREND_PERIODS } from '@/lib/price/trend';
import { PriceTrendChart } from './PriceTrendChart';

const MUTED = { color: 'var(--text-3)' };

function signed(value, digits = 0) {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${formatNumber(Math.abs(rounded))}`;
}

export function PriceTrendPanel({ productCode }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [periodId, setPeriodId] = useState('quarter');

  useEffect(() => {
    let alive = true;
    getPriceHistoryByCode(productCode)
      .then(list => {
        if (alive) setHistory(list);
      })
      .catch(err => {
        console.error('[ingredient/price-trend] 단가 이력 로드 실패', err);
        if (alive) setError(err.message || '알 수 없는 오류');
      });
    return () => {
      alive = false;
    };
  }, [productCode]);

  const period = PRICE_TREND_PERIODS.find(item => item.id === periodId);
  const trend = history ? buildPriceTrend(history, todayLocalDate(), period.months) : null;

  return (
    <div
      style={{
        fontSize: 12,
        padding: '10px 12px',
        borderRadius: 8,
        border: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 700, marginRight: 'auto' }}>제때 단가 변동</span>
        {PRICE_TREND_PERIODS.map(item => (
          <button
            key={item.id}
            type="button"
            className={'chip' + (item.id === periodId ? ' active' : '')}
            aria-pressed={item.id === periodId}
            onClick={() => setPeriodId(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error ? (
        <div style={{ color: 'var(--negative)' }}>단가 이력을 불러오지 못했습니다: {error}</div>
      ) : history == null ? (
        <div style={MUTED}>불러오는 중…</div>
      ) : !trend ? (
        <div style={MUTED}>
          {period.months == null ? '' : `최근 ${period.label} 안의 `}제때 단가가 없습니다.
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <span>
              <span style={MUTED}>변동 </span>
              <b>
                {signed(trend.delta)}원 ({signed(trend.deltaPct, 1)}%)
              </b>
            </span>
            <span>
              <span style={MUTED}>최저 </span>
              <b>{formatNumber(trend.min)}원</b>
            </span>
            <span>
              <span style={MUTED}>최고 </span>
              <b>{formatNumber(trend.max)}원</b>
            </span>
            <span>
              <span style={MUTED}>변동폭 </span>
              <b>{formatNumber(trend.range)}원</b>
            </span>
          </div>
          <PriceTrendChart trend={trend} />
          <details>
            <summary style={{ cursor: 'pointer', ...MUTED }}>
              표로 보기 ({trend.points.length}건)
            </summary>
            <table style={{ width: '100%', marginTop: 6 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>단가 파일 날짜</th>
                  <th style={{ textAlign: 'right' }}>부가세포함 단가</th>
                </tr>
              </thead>
              <tbody>
                {[...trend.points].reverse().map(point => (
                  <tr key={point.fileId}>
                    <td>{point.date}</td>
                    <td style={{ textAlign: 'right' }}>{formatNumber(point.priceWithTax)}원</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </div>
  );
}
