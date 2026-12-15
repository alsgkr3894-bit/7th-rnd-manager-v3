import { comparePriceLists } from '@/lib/price/compare';
import { asObjectArray, asFiniteNumber, asDisplayText } from '@/lib/ui/prop-guards';

function safeChangeRate(value) {
  return asFiniteNumber(value, 0) ?? 0;
}

function safeCategory(value) {
  return asDisplayText(value, '기타') || '기타';
}

/**
 * 두 가격 파일을 비교해 보고서용 변동 목록과 카테고리 요약을 반환합니다.
 * @param {object[]} baseRows - 기준 파일 행
 * @param {object[]} latestRows - 최신 파일 행
 * @param {number} threshold - 최소 변동률(%) 필터 (0이면 전체)
 * @returns {{ changes: object[], catSummary: object[] }}
 */
export function buildPriceReportData(baseRows, latestRows, threshold) {
  const diff = asObjectArray(comparePriceLists(baseRows, latestRows)).filter(
    c => c.changeStatus !== '변동없음'
  );
  const safeThreshold = asFiniteNumber(threshold, 0) ?? 0;
  const changes = diff.filter(c => {
    if (c.changeStatus === '신규' || c.changeStatus === '삭제') return true;
    if (c.changeRate == null) return true;
    return Math.abs(safeChangeRate(c.changeRate) * 100) >= safeThreshold;
  });

  const overall = { cat: '전체', total: 0, up: 0, down: 0, newItem: 0, del: 0, sum: 0, count: 0 };
  for (const c of changes) {
    overall.total++;
    const pct = Math.abs(safeChangeRate(c.changeRate) * 100);
    const hasRate = c.changeRate != null;
    if (c.changeStatus === '인상') {
      overall.up++;
      if (hasRate) {
        overall.sum += pct;
        overall.count++;
      }
    }
    if (c.changeStatus === '인하') {
      overall.down++;
      if (hasRate) {
        overall.sum += pct;
        overall.count++;
      }
    }
    if (c.changeStatus === '신규') overall.newItem++;
    if (c.changeStatus === '삭제') overall.del++;
  }
  return { changes, catSummary: overall.total > 0 ? [overall] : [] };
}
