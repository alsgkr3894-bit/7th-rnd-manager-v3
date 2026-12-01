import {
  buildGroupRanking,
  buildRankMap,
  describeRankChange,
  findRank,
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
