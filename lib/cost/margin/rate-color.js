/**
 * lib/cost/margin/rate-color.js — 원가마진표 셀 색 (순수)
 *
 * 기준선은 "초과"(>)로 센다. 정확히 기준값이면 한 단계 아래 색이다(정책 D6,
 * lib/cost/risk-threshold.js와 같은 규칙). 임계값 기본은 경고 30 / 위험 40.
 */
const POSITIVE = 'var(--positive, #10b981)';
const NEGATIVE = 'var(--negative, #ef4444)';
const AMBER = '#f59e0b';

const MC_COST = (pct, warn = 30, crit = 40) => {
  if (pct == null) return 'var(--text-3)';
  if (pct < 0) return NEGATIVE;
  if (pct <= warn) return POSITIVE;
  if (pct <= crit) return AMBER;
  return NEGATIVE;
};

// 마진율 기준은 원가율 기준의 반대편이라, 원가율이 기준을 "초과"할 때만 색이 바뀐다
const MC_MARGIN = (pct, warn = 30, crit = 40) => {
  if (pct == null) return 'var(--text-3)';
  if (pct < 0) return NEGATIVE;
  if (pct >= 100 - warn) return POSITIVE;
  if (pct >= 100 - crit) return AMBER;
  return NEGATIVE;
};

export const MC = (pct, mode, warn, crit) =>
  mode === 'margin' ? MC_MARGIN(pct, warn, crit) : MC_COST(pct, warn, crit);
