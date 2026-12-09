/**
 * 아카이브 > 피자 가격 추이 — 최초 자료가 원본 표와 같은지, 색 규칙·입력 처리가 맞는지,
 * 새 store가 필요한 모든 곳(상수·스키마·서버 카탈로그·공유 store·메뉴)에 연결됐는지 확인한다.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  PIZZA_SERIES,
  SEED_MONTHS,
  buildPizzaPriceSeed,
  pointId,
} from '../../lib/archive/pizza-price-seed.js';
import {
  buildPriceTrend,
  formatMonth,
  formatPrice,
  isValidMonth,
  parsePriceInput,
  previousMonth,
} from '../../lib/archive/price-trend.js';
import { ALL_STORES, DB_VERSION } from '../../lib/db/constants.js';
import { MODULE_GROUPS, SHARED_STORE_NAMES } from '../../lib/db/module-stores.js';
import { STORE_SCHEMAS } from '../../lib/db/store-schemas.js';
import { NAV_SECTIONS } from '../../lib/menu.js';

const read = path => readFileSync(resolve(process.cwd(), path), 'utf8');
const seed = buildPizzaPriceSeed('2026-12-03T00:00:00.000Z');
const trend = buildPriceTrend(seed);
const rowOf = name =>
  trend.groups.flatMap(group => group.rows).find(row => row.menu.menuName === name);
const priceAt = (name, month, size) => {
  const cell = rowOf(name).cells[trend.months.indexOf(month)][size === 'L' ? 0 : 1];
  return cell.price;
};

describe('최초 자료 (2026-12-03 표)', () => {
  test('구분별 메뉴 수와 전체 수', () => {
    expect(seed.menus).toHaveLength(35);
    expect(trend.groups.map(group => [group.name, group.rows.length])).toEqual([
      ['프리미엄 스페셜', 10],
      ['프리미엄', 12],
      ['클래식 오리지널', 13],
    ]);
    expect(trend.months).toEqual(SEED_MONTHS);
    expect(trend.rangeLabel).toBe('2022.1 ~ 2026.12');
    expect(trend.notes).toEqual([
      { kind: 'change', span: 1, label: '가격 인상' },
      { kind: 'freeze', span: 8, label: '가격 동결 (2022.6 ~ 2026.11)' },
      { kind: 'origin', span: 1, label: '' },
    ]);
  });

  test('가격 칸 수(L·R 합계)와 id가 겹치지 않는다', () => {
    expect(seed.points).toHaveLength(365);
    expect(new Set(seed.points.map(point => point.id)).size).toBe(seed.points.length);
    expect(new Set(seed.menus.map(menu => menu.id)).size).toBe(seed.menus.length);
  });

  test('원본 표의 대표 칸', () => {
    expect(priceAt('샘스테이크', '2026-12', 'L')).toBe(33900);
    expect(priceAt('샘스테이크', '2026-12', 'R')).toBe(26400);
    expect(priceAt('샘스테이크', '2022-01', 'L')).toBe(30500);
    expect(priceAt('체다골드포테이토', '2026-12', 'L')).toBe(33500);
    expect(priceAt('랍스터 스테이크', '2022-01', 'L')).toBe(44800);
    expect(priceAt('랍스터 스테이크', '2022-01', 'R')).toBeNull();
    expect(priceAt('화이트쉬림프', '2026-12', 'L')).toBe(31200);
    expect(priceAt('화이트쉬림프', '2024-04', 'L')).toBeNull();
    expect(priceAt('땅끌달콤고구마', '2026-12', 'R')).toBe(22900);
    expect(priceAt('고구마', '2022-01', 'R')).toBe(21400);
    expect(priceAt('페페로니', '2022-01', 'L')).toBe(25900);
    expect(priceAt('고르곤졸라', '2026-12', 'R')).toBe(21400);
    expect(priceAt('체다파인애플', '2022-11', 'L')).toBe(26900);
    expect(priceAt('체다파인애플', '2022-06', 'L')).toBeNull();
    expect(priceAt('고추장버터불고기', '2025-06', 'L')).toBe(26900);
    expect(priceAt('더블치즈', '2023-11', 'R')).toBe(20900);
    expect(priceAt('치킨할라피뇨', '2024-12', 'L')).toBe(26900);
    expect(priceAt('흥부포테이토', '2022-01', 'R')).toBe(19900);
  });

  test('판매가 중간에 끊긴 메뉴는 원본 표에서도 더블치즈 하나뿐이다', () => {
    const gapped = [];
    for (const row of trend.groups.flatMap(group => group.rows)) {
      for (const size of [0, 1]) {
        const flags = row.cells.map(pair => pair[size].price != null);
        const first = flags.indexOf(true);
        const last = flags.lastIndexOf(true);
        if (first >= 0 && !flags.slice(first, last + 1).every(Boolean))
          gapped.push(row.menu.menuName);
      }
    }
    // 2025.6~2023.11 판매 → 2023.6~2022.6 빈 칸 → 2022.1 판매
    expect([...new Set(gapped)]).toEqual(['더블치즈']);
  });

  test('가격은 큰 시점일수록 같거나 높다(가격 인하 없음)', () => {
    for (const row of trend.groups.flatMap(group => group.rows)) {
      for (const size of [0, 1]) {
        const prices = row.cells.map(pair => pair[size].price).filter(price => price != null);
        for (let i = 1; i < prices.length; i += 1)
          expect(prices[i - 1]).toBeGreaterThanOrEqual(prices[i]);
      }
    }
  });
});

describe('색 규칙', () => {
  test('최근 시점에서 가격이 바뀐 메뉴는 표에서 노란색이던 11개뿐이다', () => {
    const changed = trend.groups
      .flatMap(group => group.rows)
      .filter(row => row.cells[0].some(cell => cell.changed))
      .map(row => row.menu.menuName);
    expect(changed.sort()).toEqual(
      [
        '샘스테이크',
        '체다골드포테이토',
        '7번가스페셜',
        '새우파티',
        '화이트쉬림프',
        '포테이토',
        '컨츄리치킨',
        '슈퍼콤비네이션',
        '불고기',
        '체다파인애플',
        '고르곤졸라',
      ].sort()
    );
  });

  test('새로 생긴 메뉴·가격이 그대로인 메뉴·옛 시점 칸은 강조하지 않는다', () => {
    expect(rowOf('땅끌달콤고구마').cells[0].every(cell => !cell.changed)).toBe(true);
    expect(rowOf('페페로니').cells[0].every(cell => !cell.changed)).toBe(true);
    expect(rowOf('까망베르더블치즈').cells[0].every(cell => !cell.changed)).toBe(true);
    expect(
      rowOf('샘스테이크')
        .cells.slice(1)
        .flat()
        .every(cell => !cell.changed)
    ).toBe(true);
  });

  test('붉은 행은 세 메뉴이고 열 종류는 인상·동결·최초 순서다', () => {
    expect(seed.menus.filter(menu => menu.isBase).map(menu => menu.menuName)).toEqual([
      '샘스테이크',
      '고구마',
      '슈퍼콤비네이션',
    ]);
    expect(trend.kinds[0]).toBe('change');
    expect(trend.kinds.at(-1)).toBe('origin');
    expect(trend.kinds.slice(1, -1).every(kind => kind === 'freeze')).toBe(true);
  });
});

describe('시점을 더 추가했을 때', () => {
  const withNew = month => {
    const copied = seed.points
      .filter(point => point.effectiveMonth === '2026-12')
      .map(point => ({
        ...point,
        id: pointId(point.menuId, month, point.size),
        effectiveMonth: month,
      }));
    return { menus: seed.menus, points: [...seed.points, ...copied] };
  };

  test('직전 가격을 그대로 복사한 새 시점은 2026.12와 함께 하나의 동결 구간이 된다', () => {
    const next = buildPriceTrend(withNew('2027-03'));
    expect(next.kinds.slice(0, 3)).toEqual(['freeze', 'freeze', 'freeze']);
    expect(next.notes[0]).toEqual({ kind: 'freeze', span: 2, label: '가격 동결 (2026.12 ~ 현재)' });
    expect(next.notes[1]).toEqual({
      kind: 'freeze',
      span: 8,
      label: '가격 동결 (2022.6 ~ 2026.11)',
    });
    expect(next.notes.at(-1).kind).toBe('origin');
    expect(next.rangeLabel).toBe('2022.1 ~ 2027.3');
  });

  test('새 시점에서 가격을 내리면 칸이 강조되고 안내가 가격 변동이 된다', () => {
    const data = withNew('2027-03');
    const target = data.points.find(point => point.id === pointId('pzm-001', '2027-03', 'L'));
    target.price = 30000;
    const next = buildPriceTrend(data);
    expect(next.kinds.slice(0, 3)).toEqual(['change', 'change', 'freeze']);
    expect(next.notes[0].label).toBe('가격 변동');
    expect(next.notes[1].label).toBe('가격 인상');
    expect(next.groups[0].rows[0].cells[0][0]).toMatchObject({ price: 30000, changed: true });
    expect(next.groups[0].rows[0].cells[0][1].changed).toBe(false);
  });
});

describe('입력·표기 함수', () => {
  test('parsePriceInput', () => {
    expect(parsePriceInput('33,900')).toBe(33900);
    expect(parsePriceInput(' 26400원 ')).toBe(26400);
    expect(parsePriceInput('')).toBeNull();
    expect(parsePriceInput('   ')).toBeNull();
    expect(parsePriceInput('abc')).toBeUndefined();
    expect(parsePriceInput('-100')).toBeUndefined();
    expect(parsePriceInput('3.5')).toBeUndefined();
    expect(parsePriceInput('99999999999')).toBeUndefined();
  });

  test('월 표기와 검사', () => {
    expect(formatMonth('2022-01')).toBe('2022.1');
    expect(formatMonth('2026-12')).toBe('2026.12');
    expect(previousMonth('2026-12')).toBe('2026-11');
    expect(previousMonth('2027-01')).toBe('2026-12');
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-6')).toBe(false);
    expect(isValidMonth('2026-06')).toBe(true);
    expect(formatPrice(33900)).toBe('33,900');
    expect(pointId('pzm-001', '2026-12', 'L')).toBe('pzm-001|2026-12|L');
  });

  test('자료가 없거나 깨져도 던지지 않는다', () => {
    expect(buildPriceTrend()).toMatchObject({ months: [], groups: [], rangeLabel: '' });
    const odd = buildPriceTrend({
      menus: [{ id: 'a', groupName: 'X', menuName: 'A', displayOrder: 1 }],
      points: [
        { menuId: 'a', effectiveMonth: 'bad', size: 'L', price: 1 },
        { menuId: 'zzz', effectiveMonth: '2026-01', size: 'L', price: 1 },
        { menuId: 'a', effectiveMonth: '2026-01', size: 'XL', price: 1 },
        { menuId: 'a', effectiveMonth: '2026-01', size: 'L', price: 5000 },
      ],
    });
    expect(odd.months).toEqual(['2026-01']);
    expect(odd.groups[0].rows[0].cells[0][0].price).toBe(5000);
  });
});

describe('store 연결', () => {
  const STORES = ['archive_price_menus', 'archive_price_points'];

  test('상수·모듈 그룹·공유 store·검증 규칙', () => {
    expect(DB_VERSION).toBeGreaterThanOrEqual(30);
    for (const name of STORES) {
      expect(ALL_STORES).toContain(name);
      expect(MODULE_GROUPS.archive.stores).toContain(name);
      expect(SHARED_STORE_NAMES.has(name)).toBe(true);
      expect(STORE_SCHEMAS[name]).toBeDefined();
    }
  });

  test('IndexedDB 스키마와 서버 카탈로그에 둘 다 있다', () => {
    const schema = read('lib/db/schema/archive.js');
    const index = read('lib/db/schema/index.js');
    const catalog = read('prisma/store-catalog.mjs');
    for (const name of STORES) {
      expect(schema).toContain(`'${name}'`);
      expect(catalog).toContain(`${name}: {`);
    }
    expect(index).toContain('createArchiveStores(idb)');
  });

  test('공통 검증 규칙이 이 모양의 행을 받아들인다', () => {
    const { menus, points } = seed;
    expect(STORE_SCHEMAS.archive_price_menus.required.menuName).toBe('string');
    expect(menus[0]).toMatchObject({
      seriesKey: PIZZA_SERIES,
      groupName: expect.any(String),
      menuName: expect.any(String),
    });
    expect(points[0]).toMatchObject({
      seriesKey: PIZZA_SERIES,
      menuId: expect.any(String),
      size: expect.any(String),
      price: expect.any(Number),
    });
  });

  test('쓰기는 모두 관리자 검사를 거친다', () => {
    const source = read('lib/archive/price-trend-store.js');
    const writers = source.match(/export async function (import|save|add|update|remove)\w+/g) ?? [];
    expect(writers.length).toBeGreaterThanOrEqual(7);
    expect((source.match(/await assertActiveAdmin\(/g) ?? []).length).toBe(writers.length);
  });

  test('사이드바·허브·팔레트에서 열린다', () => {
    const items = NAV_SECTIONS.flatMap(section =>
      section.groups.flatMap(group => group.children ?? [])
    );
    expect(items.some(item => item.href === '/archive/pizza-price')).toBe(true);
    expect(read('app/archive/page.jsx')).toContain('/archive/pizza-price');
    expect(read('hooks/usePaletteItems.js')).toContain('/archive/pizza-price');
    expect(read('lib/navigation/route-classification.js')).toContain(
      "route: '/archive/pizza-price'"
    );
  });

  test('화면은 편집을 관리자에게만 열고, 자료 불러오기는 자료가 없을 때만 보인다', () => {
    const page = read('app/archive/pizza-price/page.jsx');
    expect(page).toContain('const canEdit = ready && isAdmin');
    expect(page).toContain('editing && canEdit');
    expect(page).toContain('importPizzaPriceSeed');
    expect(page).toContain('const isEmpty = !loading && !errorMessage && data.menus.length === 0');
  });
});
