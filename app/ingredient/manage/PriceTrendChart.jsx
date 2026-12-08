'use client';
import { useState } from 'react';
import { formatNumber } from '@/lib/format';

const WIDTH = 640;
const HEIGHT = 160;
const LEFT = 64;
const RIGHT = 12;
const TOP = 22;
const BOTTOM = 22;

export function PriceTrendChart({ trend }) {
  const [hover, setHover] = useState(null);
  const { points, min, max } = trend;
  const times = points.map(point => Date.parse(point.date));
  const span = times[times.length - 1] - times[0];
  const plotWidth = WIDTH - LEFT - RIGHT;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const x = index =>
    span === 0 ? LEFT + plotWidth / 2 : LEFT + ((times[index] - times[0]) / span) * plotWidth;
  const y = price =>
    max === min ? TOP + plotHeight / 2 : TOP + ((max - price) / (max - min)) * plotHeight;
  const levels = max === min ? [max] : [max, min];
  const active = hover == null ? null : points[hover];

  function handleMove(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const target = ((event.clientX - box.left) / box.width) * WIDTH;
    let nearest = 0;
    for (let index = 1; index < points.length; index++) {
      if (Math.abs(x(index) - target) < Math.abs(x(nearest) - target)) nearest = index;
    }
    setHover(nearest);
  }

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`${points[0].date}부터 ${points[points.length - 1].date}까지 단가 변동 그래프`}
      style={{ width: '100%', height: 'auto' }}
      onMouseMove={handleMove}
      onMouseLeave={() => setHover(null)}
    >
      {levels.map(level => (
        <g key={level}>
          <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(level)} y2={y(level)} stroke="var(--border)" />
          <text x={LEFT - 8} y={y(level) + 4} textAnchor="end" fontSize="11" fill="var(--text-3)">
            {formatNumber(level)}
          </text>
        </g>
      ))}
      <polyline
        points={points.map((point, index) => `${x(index)},${y(point.priceWithTax)}`).join(' ')}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {points.map((point, index) => (
        <circle
          key={point.fileId}
          cx={x(index)}
          cy={y(point.priceWithTax)}
          r={index === hover ? 6 : 4}
          fill="var(--accent)"
          stroke="var(--surface)"
          strokeWidth="2"
        />
      ))}
      <text x={LEFT} y={HEIGHT - 4} fontSize="11" fill="var(--text-3)">
        {points[0].date}
      </text>
      {points.length > 1 && (
        <text x={WIDTH - RIGHT} y={HEIGHT - 4} textAnchor="end" fontSize="11" fill="var(--text-3)">
          {points[points.length - 1].date}
        </text>
      )}
      {active && (
        <>
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={TOP}
            y2={HEIGHT - BOTTOM}
            stroke="var(--text-3)"
            strokeDasharray="3 3"
          />
          <text x={WIDTH - RIGHT} y={12} textAnchor="end" fontSize="12" fill="var(--text-1)">
            {active.date} · {formatNumber(active.priceWithTax)}원
          </text>
        </>
      )}
    </svg>
  );
}
