import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { pinnedPriceOf } from '@/lib/price/pinned-price';
import { buildUnitPriceMap } from '@/lib/recipe';
import { buildIngredientPriceRows } from '@/lib/cost/ingredient-price/buildRows';
import { buildMetaOnlyRow, mergeIngredientRows } from '@/lib/ingredient';

const priceRowMap = new Map([
  ['CC1', { productCode: 'CC1', priceWithTax: 12000 }],
  ['CC2', { productCode: 'CC2', priceWithTax: 8000, carriedOver: true }],
]);

describe('고정 단가 — 과거 단가 파일 값으로 고정', () => {
  test('pinnedPriceOf는 0보다 큰 수만 고정 단가로 본다', () => {
    expect(pinnedPriceOf({ pinnedPrice: 10000 })).toBe(10000);
    expect(pinnedPriceOf({ pinnedPrice: '9500' })).toBe(9500);
    expect(pinnedPriceOf({ pinnedPrice: 0 })).toBeNull();
    expect(pinnedPriceOf({ pinnedPrice: null })).toBeNull();
    expect(pinnedPriceOf({ pinnedPrice: '' })).toBeNull();
    expect(pinnedPriceOf({})).toBeNull();
    expect(pinnedPriceOf(null)).toBeNull();
  });

  test('원가 단가 맵은 고정 단가를 제때 단가보다 먼저 쓰고, 이어 쓴 단가 표시는 끈다', () => {
    const map = buildUnitPriceMap(
      [
        { productCode: 'CC1', baseQuantity: 1000, baseUnitType: 'g', pinnedPrice: 10000 },
        { productCode: 'CC2', baseQuantity: 1000, baseUnitType: 'g', pinnedPrice: 7000 },
      ],
      priceRowMap
    );
    expect(map.get('CC1').priceWithTax).toBe(10000);
    expect(map.get('CC1').unitPrice).toBe(10);
    expect(map.get('CC1').onPinnedPrice).toBe(true);
    expect(map.get('CC2').priceWithTax).toBe(7000);
    expect(map.get('CC2').onLastKnownPrice).toBe(false);
  });

  test('고정 단가가 없으면 결과가 이전과 같다', () => {
    const map = buildUnitPriceMap(
      [{ productCode: 'CC2', baseQuantity: 1000, baseUnitType: 'g', priceOverride: 5000 }],
      priceRowMap
    );
    expect(map.get('CC2').priceWithTax).toBe(8000);
    expect(map.get('CC2').onLastKnownPrice).toBe(true);
    expect(map.get('CC2').onPinnedPrice).toBe(false);
  });

  test('ignorePinned면 파일 단가를 그대로 쓴다(파일끼리 비교·과거 기준 보기)', () => {
    const map = buildUnitPriceMap(
      [{ productCode: 'CC1', baseQuantity: 1000, baseUnitType: 'g', pinnedPrice: 10000 }],
      priceRowMap,
      { ignorePinned: true }
    );
    expect(map.get('CC1').priceWithTax).toBe(12000);
    expect(map.get('CC1').onPinnedPrice).toBe(false);
  });

  test('식자재 화면 행도 1g당 단가에 고정 단가를 쓰되, 제때 포장 단가 칸은 그대로 둔다', () => {
    const meta = {
      id: 1,
      productCode: 'CC1',
      baseQuantity: 1000,
      baseUnitType: 'g',
      pinnedPrice: 10000,
      pinnedPriceDate: '2026-06-01',
    };
    const [merged] = mergeIngredientRows(
      [{ productCode: 'CC1', productName: '치즈', priceWithTax: 12000 }],
      new Map([['CC1', meta]])
    );
    expect(merged.priceWithTax).toBe(12000);
    expect(merged.unitPrice).toBe(10);
    expect(merged.pinnedPrice).toBe(10000);
    expect(merged.pinnedPriceDate).toBe('2026-06-01');

    const metaOnly = buildMetaOnlyRow(meta, { jetteMissing: true, lastJettePrice: 12000 });
    expect(metaOnly.priceWithTax).toBe(12000);
    expect(metaOnly.unitPrice).toBe(10);

    const [priceRow] = buildIngredientPriceRows(
      [meta],
      priceRowMap,
      new Map(),
      null,
      new Set(['CC1']),
      new Map()
    );
    expect(priceRow.unitPrice).toBe(10);
  });

  test('단가 상승 알림의 직전 파일 시점은 과거 단가 규칙(고정 단가는 비교 불가)을 쓴다', () => {
    const service = readFileSync(resolve('lib/cost/price-rise-service.js'), 'utf8');
    expect(service).toContain('buildCostComparisonPrices({');
    expect(service).not.toContain('ignorePinned');
  });

  test('가격 보고서 원가 영향·원가 보고서 원가 변동은 고정 단가 처리를 공통 규칙(cost-comparison)에 맡긴다', () => {
    for (const file of [
      'lib/report/cost-comparison.js',
      'lib/report/price-cost-impact.js',
      'lib/report/cost-change.js',
    ]) {
      expect(readFileSync(resolve(file), 'utf8')).not.toContain('ignorePinned');
    }
  });

  test('홈 원가 변동 위젯은 고정 단가를 반영해 현재 원가와 맞춘다', () => {
    const history = readFileSync(resolve('lib/cost/history/price-file-cost.js'), 'utf8');
    const stats = readFileSync(resolve('lib/stats/menu-cost-change-stats.js'), 'utf8');
    expect(history).toContain('ignorePinned = false');
    expect(stats).not.toContain('ignorePinned');
  });

  test('고정·해제 저장은 관리자 확인을 거치고, 0 이하 단가는 막는다', () => {
    const crud = readFileSync(resolve('lib/ingredient/crud.js'), 'utf8');
    const body = crud.slice(crud.indexOf('export async function setIngredientPinnedPrice'));
    expect(body).toContain("await assertActiveAdmin('과거 단가 고정')");
    expect(body).toContain("throw new Error('고정할 단가는 0보다 커야 합니다')");
  });
});

describe('원가마진표 과거 기준 보기', () => {
  const data = readFileSync(resolve('app/cost/margin/useMarginData.js'), 'utf8');
  const page = readFileSync(resolve('app/cost/margin/page.jsx'), 'utf8');

  // 2026-12-16 결정: 단가 없는 메뉴는 빼지 않고 계산 불가로 남긴다(lib/cost/margin/past-cost-rows.js, 행 단위 검증은
  // owner-decisions-2026-12-16.test.mjs)
  test('고른 파일의 제때 단가만으로 계산하고(고정 단가 제외), 파일이 없으면 오류로 알린다', () => {
    expect(data).toContain('export function useMarginData({ asOfFileId = null } = {})');
    expect(data).toContain('allRows = buildRows(buildUnitPriceMap(meta, priceRowMap));');
    expect(data).toContain('} = buildMarginPastRows({');
    expect(data).not.toContain('!past.missingByRow.has(index)');
    expect(page).toContain('{PAST_COST_SIMULATION_LABEL}');
    expect(data).toContain("throw new Error('선택한 단가 파일을 찾을 수 없습니다')");
    expect(data).toContain('deps: [asOfFileId]');
  });

  test('과거 기준일 때는 보기 전용 — 추이 저장·숨김 변경을 막는다', () => {
    expect(page).toContain('const canEdit = roleReady && isAdmin && asOfFileId == null;');
    expect(page).toContain('최신 단가로 돌아가기');
  });
});
