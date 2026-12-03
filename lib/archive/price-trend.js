/**
 * lib/archive/price-trend.js — 가격 추이 표 계산 (순수 함수, DB 접근 없음)
 *
 * 저장소 행(메뉴 + 가격 칸)을 화면에 그릴 표로 바꾼다. 열은 최근 시점부터 과거 순이다.
 * 색 규칙(2026-12-03 표 기준):
 *  - 열(시점) 종류: 같은 가격 수준이 둘 이상 이어지면 freeze(동결, 붉은 머리글), 혼자 있는 시점은
 *    change(가격이 바뀐 시점, 노란 머리글), 가장 오래된 시점은 origin(최초, 노란 머리글)
 *  - change 시점에서 직전 가격과 달라진 칸 → 노란색(changed)
 *  - 동결 시점의 "강조 메뉴" 칸 → 붉은색(화면에서 menu.isBase && kind === 'freeze'로 판정)
 *  - 판매하지 않은 칸 → 회색(price 없음)
 */

export const PRICE_SIZES = ['L', 'R'];
const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MAX_PRICE = 10_000_000;

export function isValidMonth(value) {
  return typeof value === 'string' && MONTH_PATTERN.test(value);
}

/** 'YYYY-MM' → '2026.12' (월은 0을 붙이지 않는다: 2022.1) */
export function formatMonth(month) {
  const match = MONTH_PATTERN.exec(String(month ?? ''));
  return match ? `${match[1]}.${Number(match[2])}` : String(month ?? '');
}

/** 'YYYY-MM'의 바로 전 달 */
export function previousMonth(month) {
  const match = MONTH_PATTERN.exec(String(month ?? ''));
  if (!match) return '';
  const year = Number(match[1]);
  const mon = Number(match[2]);
  return mon === 1 ? `${year - 1}-12` : `${year}-${String(mon - 1).padStart(2, '0')}`;
}

/** 입력 글자를 원 단위 정수로. 빈 값이면 null(판매 안 함), 잘못된 값이면 undefined */
export function parsePriceInput(value) {
  const text = String(value ?? '')
    .replace(/[,\s원]/g, '')
    .trim();
  if (text === '') return null;
  if (!/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return number <= MAX_PRICE ? number : undefined;
}

export function formatPrice(value) {
  return Number.isFinite(value) ? Number(value).toLocaleString('ko-KR') : '';
}

function pointKey(menuId, month, size) {
  return `${menuId}|${month}|${size}`;
}

function byDisplayOrder(a, b) {
  return (
    (Number(a.displayOrder) || 0) - (Number(b.displayOrder) || 0) ||
    String(a.menuName).localeCompare(String(b.menuName), 'ko')
  );
}

/**
 * @param {{ menus: object[], points: object[] }} input
 * @returns {{
 *   months: string[], kinds: ('change'|'freeze'|'origin')[], latest: string, oldest: string,
 *   rangeLabel: string,
 *   notes: { kind: string, span: number, label: string }[],
 *   groups: { name: string, rows: { menu: object, cells: { price: number|null, changed: boolean }[][] }[] }[],
 *   pointCount: number, updatedAt: string
 * }}
 */
export function buildPriceTrend({ menus = [], points = [] } = {}) {
  const menuIds = new Set(menus.map(menu => menu.id));
  const valid = points.filter(
    point =>
      menuIds.has(point.menuId) &&
      isValidMonth(point.effectiveMonth) &&
      PRICE_SIZES.includes(point.size) &&
      Number.isFinite(point.price)
  );
  const months = [...new Set(valid.map(point => point.effectiveMonth))].sort().reverse();
  const priceOf = new Map(
    valid.map(point => [pointKey(point.menuId, point.effectiveMonth, point.size), point.price])
  );
  const latest = months[0] ?? '';
  const oldest = months[months.length - 1] ?? '';

  /** 같은 메뉴·사이즈의 바로 이전(더 오래된) 가격 */
  function priorPrice(menuId, size, monthIndex) {
    for (let i = monthIndex + 1; i < months.length; i += 1) {
      const price = priceOf.get(pointKey(menuId, months[i], size));
      if (price != null) return price;
    }
    return null;
  }

  /** 직전 가격 대비 변화: 올랐으면 1, 내렸으면 -1, 그대로이거나 처음 나온 메뉴면 0 */
  function changeOf(menuId, size, monthIndex) {
    const price = priceOf.get(pointKey(menuId, months[monthIndex], size));
    if (price == null) return 0;
    const before = priorPrice(menuId, size, monthIndex);
    return before == null || before === price ? 0 : price > before ? 1 : -1;
  }

  // 같은 "가격 수준"인가: 두 시점에 모두 가격이 있는 칸이 하나도 달라지지 않았으면 같은 수준이다
  function sameLevel(newerIndex) {
    return menus.every(menu =>
      PRICE_SIZES.every(size => {
        const newer = priceOf.get(pointKey(menu.id, months[newerIndex], size));
        const older = priceOf.get(pointKey(menu.id, months[newerIndex + 1], size));
        return newer == null || older == null || newer === older;
      })
    );
  }

  // 같은 수준이 이어지는 시점 묶음. 둘 이상 이어지면 동결(freeze), 하나뿐이면 가격이 바뀐 시점(change),
  // 가장 오래된 시점은 최초(origin). 2026-12 표에서 2026.6~2022.6이 하나의 "가격 동결" 묶음이다.
  const runs = [];
  months.forEach((_, index) => {
    const previous = runs[runs.length - 1];
    if (previous && sameLevel(index - 1)) previous.end = index;
    else runs.push({ start: index, end: index });
  });
  const kinds = new Array(months.length);
  for (const run of runs) {
    const kind =
      run.end === months.length - 1 && run.start === run.end
        ? 'origin'
        : run.start === run.end
          ? 'change'
          : 'freeze';
    for (let i = run.start; i <= run.end; i += 1) kinds[i] = kind;
  }

  const noteList = runs.map(run => {
    const kind = kinds[run.start];
    const span = run.end - run.start + 1;
    let label = '';
    if (kind === 'freeze') {
      const newer = months[run.start - 1];
      label = `가격 동결 (${formatMonth(months[run.end])} ~ ${newer ? formatMonth(previousMonth(newer)) : '현재'})`;
    } else if (kind === 'change') {
      const values = menus.flatMap(menu =>
        PRICE_SIZES.map(size => changeOf(menu.id, size, run.start))
      );
      label = values.some(value => value < 0) ? '가격 변동' : '가격 인상';
    }
    return { kind, span, label };
  });

  const sortedMenus = [...menus].sort(byDisplayOrder);
  const groupOrder = [];
  const groupMap = new Map();
  for (const menu of sortedMenus) {
    const name = String(menu.groupName || '기타');
    if (!groupMap.has(name)) {
      groupMap.set(name, []);
      groupOrder.push(name);
    }
    const cells = months.map((month, monthIndex) =>
      PRICE_SIZES.map(size => ({
        price: priceOf.get(pointKey(menu.id, month, size)) ?? null,
        changed: kinds[monthIndex] === 'change' && changeOf(menu.id, size, monthIndex) !== 0,
      }))
    );
    groupMap.get(name).push({ menu, cells });
  }

  const updatedAt = valid.reduce(
    (max, point) => (String(point.updatedAt || '') > max ? String(point.updatedAt) : max),
    ''
  );
  return {
    months,
    kinds,
    latest,
    oldest,
    rangeLabel: months.length ? `${formatMonth(oldest)} ~ ${formatMonth(latest)}` : '',
    notes: noteList,
    groups: groupOrder.map(name => ({ name, rows: groupMap.get(name) })),
    pointCount: valid.length,
    updatedAt,
  };
}
