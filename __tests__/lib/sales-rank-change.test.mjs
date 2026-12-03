import { buildPeriodCompare } from '../../lib/sales/compare.js';
import { buildSalesStats } from '../../lib/report/build-sales-report.js';
import { formatShareText } from '../../lib/sales/share-formatter.js';
import {
  buildGroupRanking,
  buildRankMap,
  describeRankChange,
  findRank,
  formatRankChange,
} from '../../lib/sales/ranking.js';

const row = (month, groupName, quantity, category = '피자') => ({
  status: 'classified',
  year: 2026,
  month,
  category,
  groupName,
  quantity,
});

const rows = [
  row(10, '페퍼로니', 300),
  row(10, '콤비네이션', 200),
  row(10, '불고기', 100),
  row(10, '콜라', 900, '음료'),
  row(11, '페퍼로니', 400),
  row(11, '불고기', 300),
  row(11, '콤비네이션', 200),
  row(11, '고구마', 100),
  row(11, '콜라', 50, '음료'),
];

const current = buildGroupRanking(rows, { year: 2026, month: 11 });
const previous = buildGroupRanking(rows, { year: 2026, month: 10 });

const changeOf = (name, category) => {
  const list = category ? current.filter(menu => menu.category === category) : current;
  const index = list.findIndex(menu => menu.name === name);
  const prevRank = findRank(buildRankMap(previous, category), list[index]);
  return { rank: index + 1, prevRank, ...describeRankChange(index + 1, prevRank) };
};

describe('지난달 대비 판매 순위 변동', () => {
  test('지난달 3위가 이번 달 2위면 1 상승', () => {
    expect(changeOf('불고기', '피자')).toEqual({ rank: 2, prevRank: 3, type: 'up', steps: 1 });
  });

  test('순위가 밀리면 하락, 그대로면 유지', () => {
    expect(changeOf('콤비네이션', '피자')).toMatchObject({ type: 'down', steps: 1 });
    expect(changeOf('페퍼로니', '피자')).toMatchObject({ type: 'same', steps: 0 });
  });

  test('지난달에 팔리지 않은 메뉴는 신규 진입', () => {
    expect(changeOf('고구마', '피자')).toMatchObject({ prevRank: null, type: 'new' });
  });

  test('전체 보기와 카테고리 보기는 각자의 순위로 비교한다', () => {
    // 전체에서는 콜라가 지난달 1위였으므로 피자 순위가 한 칸씩 밀려 있다
    expect(changeOf('페퍼로니')).toMatchObject({ rank: 1, prevRank: 2, type: 'up' });
    expect(changeOf('페퍼로니', '피자')).toMatchObject({ rank: 1, prevRank: 1, type: 'same' });
    expect(changeOf('콜라')).toMatchObject({ rank: 5, prevRank: 1, type: 'down', steps: 4 });
  });

  test('지난달 판매량이 0이면 순위에 든 것으로 보지 않는다', () => {
    const zero = buildGroupRanking([row(10, '불고기', 0)], { year: 2026, month: 10 });
    expect(buildRankMap(zero).size).toBe(0);
  });

  test('이름이 같아도 카테고리가 다르면 다른 메뉴다', () => {
    const map = buildRankMap([{ name: '콤비', category: '1인피자', quantity: 5 }]);
    expect(findRank(map, { name: '콤비', category: '피자' })).toBeNull();
  });
});

describe('순위 변동 — 전월 대비 탭·보고서·공유 글', () => {
  const classified = (month, name, quantity, category = '피자') => ({
    status: 'classified',
    year: 2026,
    month,
    category,
    mappedMenuName: name,
    groupName: name,
    quantity,
  });

  test('formatRankChange는 짧은 표기를 만들고, 비교 자료가 없으면 빈 문자열', () => {
    expect(formatRankChange(2, 3)).toBe('▲1');
    expect(formatRankChange(3, 2)).toBe('▼1');
    expect(formatRankChange(2, 2)).toBe('–');
    expect(formatRankChange(2, null)).toBe('신규');
    expect(formatRankChange(2, undefined)).toBe('');
  });

  test('전월 대비 비교 행에 기준·비교 기간의 순위가 담긴다', () => {
    const compare = buildPeriodCompare(
      rows,
      { year: 2026, month: 11 },
      { year: 2026, month: 10 },
      {
        groupBy: 'group',
      }
    );
    const byName = Object.fromEntries(compare.rows.map(r => [r.name, r]));
    expect(byName['불고기']).toMatchObject({ rankA: 2, rankB: 4 });
    expect(byName['고구마']).toMatchObject({ rankA: 4, rankB: null });
    expect(byName['콜라']).toMatchObject({ rankA: 5, rankB: 1 });
  });

  test('판매 보고서 순위에 직전 기간 순위(전체·카테고리)가 붙는다', () => {
    const stats = buildSalesStats(rows, { year: 2026, month: 11, scope: 'all' });
    const bulgogi = stats.groupRanking.find(m => m.name === '불고기');
    expect(bulgogi).toMatchObject({ categoryRank: 2, prevRank: 4, prevCategoryRank: 3 });
    const sweet = stats.groupRanking.find(m => m.name === '고구마');
    expect(sweet.prevRank).toBeNull();
    expect(sweet.prevCategoryRank).toBeNull();
  });

  test('직전 기간 자료가 전혀 없으면 순위 변동을 비교하지 않는다(신규 처리 금지)', () => {
    const stats = buildSalesStats(rows, { year: 2026, month: 10, scope: 'all' });
    // 9월 자료 없음
    expect(stats.groupRanking.every(m => m.prevRank === undefined)).toBe(true);
  });

  test('공유 글에 지난달 대비 순위 변동을 덧붙인다', () => {
    const text = formatShareText({
      mode: 'single',
      periodA: { year: 2026, month: 11 },
      singleMenus: current,
      singleCategory: '피자',
      previousMenus: previous,
    });
    expect(text).toContain('1위 페퍼로니 — 400개 (유지)');
    expect(text).toContain('2위 불고기 — 300개 (▲1)');
    expect(text).toContain('4위 고구마 — 100개 (신규)');

    const withoutPrevious = formatShareText({
      mode: 'single',
      periodA: { year: 2026, month: 11 },
      singleMenus: current,
      singleCategory: '피자',
    });
    expect(withoutPrevious).toContain('2위 불고기 — 300개');
    expect(withoutPrevious).not.toContain('▲');
  });

  test('비교 모드 공유 글에도 순위 변동이 붙는다', () => {
    const compare = buildPeriodCompare(
      rows,
      { year: 2026, month: 11 },
      { year: 2026, month: 10 },
      { groupBy: 'group' }
    );
    const text = formatShareText({
      mode: 'mom',
      periodA: { year: 2026, month: 11 },
      periodB: { year: 2026, month: 10 },
      compare,
    });
    expect(text).toContain('불고기 — 300개 (▲200, 순위 ▲2)');
  });
});
