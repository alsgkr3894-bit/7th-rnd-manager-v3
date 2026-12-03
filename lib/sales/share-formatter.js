import { formatPeriodKor } from '@/lib/format';
import { buildRankMap, findRank, formatRankChange } from './ranking.js';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';

function formatCount(value) {
  return (asFiniteNumber(value, 0) ?? 0).toLocaleString();
}

// 공유 글에서는 '–' 대신 말로 적는다
function rankChangeWord(rank, prevRank) {
  const text = formatRankChange(rank, prevRank);
  return text === '–' ? '유지' : text;
}

/**
 * 판매 순위 공유용 텍스트를 생성하는 순수 함수.
 * 클립보드 복사·토스트 등의 부수효과는 호출부에서 처리한다.
 */
export function formatShareText(input = {}) {
  const value = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const mode = asDisplayText(value.mode, 'single');
  const periodA = value.periodA;
  const periodB = value.periodB;
  const singleMenus = asObjectArray(value.singleMenus);
  const singleCategory = asDisplayText(value.singleCategory);
  const compareRows = asObjectArray(value.compare?.rows);
  const lines = [`📊 판매 순위 ${formatPeriodKor(periodA)}`];

  if (mode === 'single') {
    // buildGroupRanking 결과: { name, category, quantity, sizes }
    const filtered = singleCategory
      ? singleMenus.filter(m => asDisplayText(m.category) === singleCategory)
      : singleMenus;
    // 지난달 순위표가 있으면(없거나 비어 있으면 생략) 순위 변동을 덧붙인다
    const previousMenus = asObjectArray(value.previousMenus);
    const prevRanks = previousMenus.length > 0 ? buildRankMap(previousMenus, singleCategory) : null;
    const hasPrevRanks = !!prevRanks && prevRanks.size > 0;
    filtered.slice(0, 10).forEach((m, i) => {
      const change = hasPrevRanks ? rankChangeWord(i + 1, findRank(prevRanks, m)) : '';
      lines.push(
        `${i + 1}위 ${asDisplayText(m.name, '-')} — ${formatCount(m.quantity)}개${
          change ? ` (${change})` : ''
        }`
      );
    });
  } else {
    // buildPeriodCompare 결과: { rows: [{ name, category, a, b, diff, ... }], ... }
    if (compareRows.length) {
      const periodBStr = formatPeriodKor(periodB);
      if (periodBStr !== '-') lines.push(`비교 기간: ${periodBStr}`);
      const sorted = [...compareRows]
        .sort((a, b) => (asFiniteNumber(b.a, 0) ?? 0) - (asFiniteNumber(a.a, 0) ?? 0))
        .slice(0, 10);
      sorted.forEach((m, i) => {
        const a = asFiniteNumber(m.a, 0) ?? 0;
        const b = asFiniteNumber(m.b, 0) ?? 0;
        const diff = a - b;
        const diffStr =
          diff > 0
            ? `▲${diff.toLocaleString()}`
            : diff < 0
              ? `▼${Math.abs(diff).toLocaleString()}`
              : '±0';
        // 판매 순위는 비교(B) 기간 → 기준(A) 기간의 변동. 순위 자료가 없는 행은 생략한다
        const rankA = asFiniteNumber(m.rankA, null);
        const rankChange =
          rankA != null && m.rankB !== undefined
            ? rankChangeWord(rankA, asFiniteNumber(m.rankB, null))
            : '';
        lines.push(
          `${i + 1}위 ${asDisplayText(m.name, '-')} — ${a.toLocaleString()}개 (${diffStr}${
            rankChange ? `, 순위 ${rankChange}` : ''
          })`
        );
      });
    }
  }

  return lines.join('\n');
}
