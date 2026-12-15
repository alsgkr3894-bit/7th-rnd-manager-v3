/**
 * lib/stats/note-stats.js — 메뉴개발노트 통계
 */

import { safeAll, currentYearMonth, shiftMonth, buildSparkline } from './_helpers';
import { buildHomeCostRateItems } from './home-cost-rate';
import { getPriceFiles, getCurrentPriceRows } from '@/lib/price';
import { buildUnitPriceMap } from '@/lib/recipe';
import { hasStore } from '@/lib/db';
import { getAllNotesCached } from '@/lib/note/store';
import { buildNoteStatusGroups, filterNoteListNotes } from '@/lib/note/filter';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';
import { normalizeNoteStatus } from '@/lib/note/constants';

function toValidTime(value) {
  if (!value) return null;
  const dateValue =
    value instanceof Date || typeof value === 'number' ? value : asDisplayText(value);
  if (!dateValue) return null;
  if (typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
    const [year, month, day] = dateValue.split('-').map(Number);
    const time = new Date(year, month - 1, day).getTime();
    return Number.isFinite(time) ? time : null;
  }
  const time = new Date(dateValue).getTime();
  return Number.isFinite(time) ? time : null;
}

function toNoteInputTime(note) {
  return toValidTime(note?.testDate) ?? toValidTime(note?.createdAt);
}

function isTimeInMonth(time, year, month) {
  if (time == null) return false;
  const start = new Date(year, month - 1, 1).getTime();
  const end = new Date(year, month, 1).getTime();
  return time >= start && time < end;
}

export async function getNoteKpi() {
  // menu_dev_notes는 브랜드 공유(main DB) store — safeAll(활성 브랜드 DB)이 아니라
  // getAllNotesCached(항상 main DB + 활성 브랜드 필터 + TTL 캐시)로 읽어야 한다.
  // 연구일지·체크리스트는 노트 목록처럼 메뉴개발 집계에서 뺀다(파이프라인 '테스트' 칸이 일지로 차던 문제)
  const notes = filterNoteListNotes(await getAllNotesCached());
  const total = buildNoteStatusGroups(notes).filter(
    group => group.status === '기획' || group.status === '테스트'
  ).length;

  const { year, month } = currentYearMonth();
  const sparkline = buildSparkline(
    year,
    month,
    (y, m) => notes.filter(n => isTimeInMonth(toNoteInputTime(n), y, m)).length
  );

  return { total, sparkline };
}

/**
 * 신메뉴 파이프라인 — 기획/테스트/완료(출시) 상태를 집계.
 * (보류·폐기는 제외)
 *
 * @returns {Promise<{
 *   columns: Array<{ key, label, dotColor, items:string[], count:number, more:number }>,
 *   quarterGoal: { done:number, target:number },
 * }>}
 */
export async function getPipelineStats() {
  // menu_dev_notes는 브랜드 공유(main DB) store — safeAll(활성 브랜드 DB)이 아니라
  // getAllNotesCached(항상 main DB + 활성 브랜드 필터 + TTL 캐시)로 읽어야 한다.
  // 연구일지·체크리스트는 노트 목록처럼 메뉴개발 집계에서 뺀다(파이프라인 '테스트' 칸이 일지로 차던 문제)
  const notes = filterNoteListNotes(await getAllNotesCached());

  const buckets = {
    planning: {
      key: 'planning',
      label: '기획',
      dotColor: '#D97706',
      status: ['기획'],
    },
    testing: {
      key: 'testing',
      label: '테스트',
      dotColor: 'var(--accent)',
      status: ['테스트'],
    },
    released: { key: 'released', label: '완료', dotColor: 'var(--positive)', status: ['출시'] },
  };

  const byStatus = new Map();
  for (const group of buildNoteStatusGroups(notes)) {
    const status = group.status;
    if (!status) continue;
    if (!byStatus.has(status)) byStatus.set(status, []);
    byStatus.get(status).push(group.latest);
  }

  const columns = Object.values(buckets).map(col => {
    const matched = col.status.flatMap(s => byStatus.get(s) || []);
    matched.sort((a, b) => (toValidTime(b.createdAt) ?? 0) - (toValidTime(a.createdAt) ?? 0));
    return {
      key: col.key,
      label: col.label,
      dotColor: col.dotColor,
      items: matched.slice(0, 3).map(n => asDisplayText(n.menuName || n.title, '무제')),
      count: matched.length,
      more: Math.max(0, matched.length - 3),
    };
  });

  // 이번 분기 출시 목표
  const now = new Date();
  const qStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1).getTime();
  const released = byStatus.get('출시') || [];
  const done = released.filter(n => {
    const createdAt = toValidTime(n.createdAt);
    return createdAt != null && createdAt >= qStart;
  }).length;

  return { columns, quarterGoal: { done, target: 6 } };
}

/** 상세 통계 — 노트 목록 통계 섹션용 */
export async function getNoteDetailStats() {
  // menu_dev_notes는 브랜드 공유(main DB) store — safeAll(활성 브랜드 DB)이 아니라
  // getAllNotesCached(항상 main DB + 활성 브랜드 필터 + TTL 캐시)로 읽어야 한다.
  // 연구일지·체크리스트는 노트 목록처럼 메뉴개발 집계에서 뺀다(파이프라인 '테스트' 칸이 일지로 차던 문제)
  const notes = filterNoteListNotes(await getAllNotesCached());
  if (!notes.length) return null;

  const { year, month } = currentYearMonth();
  const thisMonthStart = new Date(year, month - 1, 1).getTime();
  const thisMonthEnd = new Date(year, month, 1).getTime();

  const thisMonth = notes.filter(n => {
    const t = toNoteInputTime(n);
    return t != null && t >= thisMonthStart && t < thisMonthEnd;
  }).length;

  const released = notes.filter(n => n.status === '출시').length;
  const releaseRate = notes.length > 0 ? Math.round((released / notes.length) * 100) : 0;

  // 상태별·카테고리별 분포 — 단일 순회
  const byStatus = {},
    byCategory = {};
  for (const n of notes) {
    const status = normalizeNoteStatus(n.status) || '미지정';
    const category = asDisplayText(n.category, '미분류') || '미분류';
    byStatus[status] = (byStatus[status] || 0) + 1;
    byCategory[category] = (byCategory[category] || 0) + 1;
  }

  // 최근 6개월 월별 작성 수 — 단일 순회로 Map 누적
  const buckets = new Map();
  const monthKeys = [];
  for (let i = 5; i >= 0; i--) {
    const p = shiftMonth(year, month, -i);
    const key = `${p.year}-${String(p.month).padStart(2, '0')}`;
    buckets.set(key, { label: `${p.month}월`, count: 0 });
    monthKeys.push(key);
  }
  for (const n of notes) {
    const noteTime = toNoteInputTime(n);
    if (noteTime == null) continue;
    const d = new Date(noteTime);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (buckets.has(key)) buckets.get(key).count += 1;
  }
  const monthly = monthKeys.map(k => buckets.get(k));

  return {
    total: notes.length,
    thisMonth,
    released,
    releaseRate,
    byStatus,
    byCategory,
    monthly,
  };
}

/**
 * 원가율 KPI — cost_selling_prices 기반 단순 평균 원가율.
 *
 * 계산 흐름:
 * 1. menu_recipes + cost_ingredients + 가격 파일로 unitPriceMap 빌드
 * 2. cost_selling_prices 에서 menuCode 또는 (menuName, size) 판매가를 찾음
 * 3. canonical 레시피 구성품 원가를 최신 유효 단가 기준으로 계산
 * 4. 판매가가 있는 레시피만 원가율 산출 후 평균
 * 5. { rate, deltaPct: null, sparkline: [] } 반환
 */
export async function getCostRateKpi() {
  if (!hasStore('menu_recipes')) {
    return { rate: null, deltaPct: null, sparkline: [] };
  }

  const [recipes, allMeta, sellingPrices, menus, recipeGroups, edges, files] = await Promise.all([
    safeAll('menu_recipes'),
    safeAll('cost_ingredients'),
    safeAll('cost_selling_prices'),
    safeAll('menu_master'),
    safeAll('cost_recipe_groups'),
    safeAll('cost_edge_dough'),
    getPriceFiles()
      .then(asObjectArray)
      .catch(() => []),
  ]);

  if (!recipes.length) {
    return { rate: null, deltaPct: null, sparkline: [] };
  }

  // 단가 맵 빌드 (가격 파일이 없어도 priceOverride 기반으로 부분 빌드됨)
  const priceRowMap = new Map();
  if (files[0]?.id != null) {
    try {
      const rows = await getCurrentPriceRows(files[0].id);
      asObjectArray(rows).forEach(r => {
        const productCode = asDisplayText(r.productCode);
        if (productCode) {
          priceRowMap.set(productCode, {
            ...r,
            productCode,
            priceWithTax: asFiniteNumber(r.priceWithTax),
          });
        }
      });
    } catch {
      /* ignore */
    }
  }
  const upm = buildUnitPriceMap(allMeta, priceRowMap);

  const items = await buildHomeCostRateItems({
    recipes,
    sellingPrices,
    unitPriceMap: upm,
    menus,
    recipeGroups,
    edges,
    ingredients: allMeta,
  });

  if (items.length === 0) {
    return { rate: null, deltaPct: null, sparkline: [] };
  }

  const rate =
    Math.round((items.reduce((sum, item) => sum + item.costRate, 0) / items.length) * 10) / 10;
  const sparkline = Array(7).fill(rate);
  return { rate, deltaPct: null, sparkline };
}
