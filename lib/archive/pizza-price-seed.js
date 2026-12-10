/**
 * lib/archive/pizza-price-seed.js — 피자 가격 추이 최초 자료 (2026-12-03 기준 표를 그대로 옮김)
 *
 * 화면의 "자료 불러오기"가 한 번 쓰는 초기 데이터다. 이후 수정은 화면에서 하고, 이 파일은 바꾸지 않는다.
 * 표기: SEGMENTS의 [시작열, 끝열, L가격, R가격] — 열 번호는 SEED_MONTHS 순서(0 = 가장 최근)이며
 * R가격이 null이면 L 사이즈만 판매한 메뉴다. 적히지 않은 열은 판매하지 않은 시점(빈 칸)이다.
 */

export const PIZZA_SERIES = 'pizza';
export const SIDE_SERIES = 'side';

/** 가격이 바뀐 시점(최근 → 과거). 'YYYY-MM' */
export const SEED_MONTHS = [
  '2026-12',
  '2026-06',
  '2025-06',
  '2024-12',
  '2024-04',
  '2023-11',
  '2023-06',
  '2022-11',
  '2022-06',
  '2022-01',
];

const SPECIAL = '프리미엄 스페셜';
const PREMIUM = '프리미엄';
const CLASSIC = '클래식 오리지널';

// [구분, 메뉴명, 강조(붉은 행), [[시작열, 끝열, L, R], ...]]
const MENUS = [
  [
    SPECIAL,
    '샘스테이크',
    true,
    [
      [0, 0, 33900, 26400],
      [1, 8, 32500, 25900],
      [9, 9, 30500, 23900],
    ],
  ],
  [
    SPECIAL,
    '체다골드포테이토',
    false,
    [
      [0, 0, 33500, 26400],
      [1, 8, 32500, 25900],
      [9, 9, 30500, 23900],
    ],
  ],
  [
    SPECIAL,
    '7번가스페셜',
    false,
    [
      [0, 0, 33500, 26400],
      [1, 8, 32500, 25900],
      [9, 9, 30500, 23900],
    ],
  ],
  [
    SPECIAL,
    '새우파티',
    false,
    [
      [0, 0, 33900, 26400],
      [1, 8, 32500, 25900],
      [9, 9, 30500, 23900],
    ],
  ],
  [SPECIAL, '페스티벌', false, [[2, 7, 32500, 25900]]],
  [
    SPECIAL,
    '홍대',
    false,
    [
      [4, 8, 32500, 25900],
      [9, 9, 30500, 23900],
    ],
  ],
  [
    SPECIAL,
    '깐쇼불갈비',
    false,
    [
      [6, 8, 32500, 25900],
      [9, 9, 30500, 23900],
    ],
  ],
  [SPECIAL, '칠리새우', false, [[9, 9, 30500, 23900]]],
  [SPECIAL, '놀부단호박', false, [[9, 9, 30500, 23900]]],
  [SPECIAL, '랍스터 스테이크', false, [[9, 9, 44800, null]]],

  [
    PREMIUM,
    '고구마',
    true,
    [
      [1, 8, 29900, 22900],
      [9, 9, 28500, 21400],
    ],
  ],
  [
    PREMIUM,
    '화이트쉬림프',
    false,
    [
      [0, 0, 31200, 23400],
      [1, 3, 29900, 22900],
    ],
  ],
  [PREMIUM, '흥부박포테이토', false, [[1, 8, 29900, 22900]]],
  [PREMIUM, '칠리크림불갈비', false, [[2, 3, 29900, 22900]]],
  [PREMIUM, '레드핫그릴치킨', false, [[2, 3, 29900, 22900]]],
  [PREMIUM, '멕시칸타코', false, [[3, 5, 29900, 22900]]],
  [PREMIUM, '크림치즈볼', false, [[4, 6, 29900, 22900]]],
  [
    PREMIUM,
    '칠리불갈비',
    false,
    [
      [4, 8, 29900, 22900],
      [9, 9, 28500, 21400],
    ],
  ],
  [
    PREMIUM,
    '리치고구마치킨',
    false,
    [
      [4, 8, 29900, 22900],
      [9, 9, 28500, 21400],
    ],
  ],
  [
    PREMIUM,
    '와이키키',
    false,
    [
      [6, 8, 29900, 22900],
      [9, 9, 28500, 21400],
    ],
  ],
  [PREMIUM, '해쉬베이컨', false, [[9, 9, 28500, 21400]]],
  [PREMIUM, '땅끌달콤고구마', false, [[0, 0, 29900, 22900]]],

  [CLASSIC, '까망베르더블치즈', false, [[0, 1, 26900, 20900]]],
  [
    CLASSIC,
    '포테이토',
    false,
    [
      [0, 0, 27900, 21400],
      [1, 6, 26900, 20900],
    ],
  ],
  [
    CLASSIC,
    '컨츄리치킨',
    false,
    [
      [0, 0, 27900, 21400],
      [1, 2, 26900, 20900],
    ],
  ],
  [CLASSIC, '고추장불고기', false, [[1, 1, 26900, 20900]]],
  [
    CLASSIC,
    '슈퍼콤비네이션',
    true,
    [
      [0, 0, 27900, 21400],
      [1, 8, 26900, 20900],
      [9, 9, 25900, 19900],
    ],
  ],
  [
    CLASSIC,
    '페페로니',
    false,
    [
      [0, 8, 26900, 20900],
      [9, 9, 25900, 19900],
    ],
  ],
  [
    CLASSIC,
    '불고기',
    false,
    [
      [0, 0, 27900, 21400],
      [1, 8, 26900, 20900],
      [9, 9, 25900, 19900],
    ],
  ],
  [
    CLASSIC,
    '체다파인애플',
    false,
    [
      [0, 0, 27900, 21400],
      [1, 7, 26900, 20900],
    ],
  ],
  [
    CLASSIC,
    '고르곤졸라',
    false,
    [
      [0, 0, 27900, 21400],
      [1, 8, 26900, 20900],
      [9, 9, 25900, 19900],
    ],
  ],
  [CLASSIC, '고추장버터불고기', false, [[2, 2, 26900, 20900]]],
  [
    CLASSIC,
    '더블치즈',
    false,
    [
      [2, 5, 26900, 20900],
      [9, 9, 25900, 19900],
    ],
  ],
  [
    CLASSIC,
    '치킨할라피뇨',
    false,
    [
      [3, 8, 26900, 20900],
      [9, 9, 25900, 19900],
    ],
  ],
  [CLASSIC, '흥부포테이토', false, [[9, 9, 25900, 19900]]],
];

export function seedMenuId(index) {
  return `pzm-${String(index + 1).padStart(3, '0')}`;
}

export function pointId(menuId, month, size) {
  return `${menuId}|${month}|${size}`;
}

/**
 * 최초 자료를 저장소 행(메뉴·가격)으로 바꾼다. 순수 함수 — 같은 입력이면 항상 같은 결과.
 * @param {string} [now] ISO 시각(테스트용)
 */
export function buildPizzaPriceSeed(now = new Date().toISOString()) {
  const menus = [];
  const points = [];
  MENUS.forEach(([groupName, menuName, isBase, segments], index) => {
    const id = seedMenuId(index);
    menus.push({
      id,
      seriesKey: PIZZA_SERIES,
      groupName,
      menuName,
      displayOrder: index + 1,
      isBase,
      createdAt: now,
      updatedAt: now,
    });
    for (const [from, to, priceL, priceR] of segments) {
      for (let column = from; column <= to; column += 1) {
        const month = SEED_MONTHS[column];
        for (const [size, price] of [
          ['L', priceL],
          ['R', priceR],
        ]) {
          if (price == null) continue;
          points.push({
            id: pointId(id, month, size),
            seriesKey: PIZZA_SERIES,
            menuId: id,
            effectiveMonth: month,
            size,
            price,
            updatedAt: now,
          });
        }
      }
    }
  });
  return { menus, points };
}
