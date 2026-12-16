import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  buildCorporateCardMonthlySummary,
  buildCorporateCardStatementWorkbookData,
  importCorporateCardEntries,
  isCorporateCardAmountUnverified,
  parseCorporateCardRows,
  validateCorporateCardEntries,
} from '../../lib/rnd/corporate-card.js';
import { buildSalesStats } from '../../lib/report/build-sales-report.js';
import { buildSalesReportWorkbookSheets } from '../../lib/report/sales-export.js';
import { noRevenueMonthKeysOf } from '../../app/report/sales/useSalesReportData.js';
import {
  combineBaseWithEdge,
  combineBaseWithEdgeUnrounded,
} from '../../lib/nutrition/values/calc.js';
import { getPizzaCalorieVariants } from '../../lib/nutrition/values/set-calc.js';
import {
  findConflictingRule,
  ruleMatchKey,
  sameAlias,
  sameExcluded,
} from '../../lib/sales/store-user-rules.js';
import { normalizeMenuName } from '../../lib/sales/normalize.js';
import { aggregateShipmentRows } from '../../lib/shipment/aggregate.js';
import { buildShipmentUploadErrorMessage, parseShipmentRows } from '../../lib/shipment/parse.js';
import { promoRecordError, savePromoRecord } from '../../lib/note/promo-records.js';

describe('1. 법인카드 업로드 — 금액·날짜 오류는 0원/날짜 없음으로 저장하지 않는다', () => {
  const parsed = parseCorporateCardRows(
    ['사용일', '사용처', '금액', '부가세'],
    [
      { 사용일: '2026-06-01', 사용처: 'A', 금액: '12,000', 부가세: '' },
      { 사용일: '2026-06-02', 사용처: 'B', 금액: '', 부가세: '' },
      { 사용일: '2026-06-03', 사용처: 'C', 금액: '만이천원', 부가세: '' },
      { 사용일: '2026-02-30', 사용처: 'D', 금액: 5000, 부가세: '' },
      { 사용일: '2026-06-05', 사용처: 'E', 금액: 3000, 부가세: '삼백' },
    ]
  );

  test('오류 목록에 행 번호·원본값·사유가 담기고 금액은 0이 아니라 null', () => {
    expect(parsed.errors).toEqual([
      { rowNumber: 3, field: '금액', raw: '', reason: '금액이 비어 있습니다' },
      {
        rowNumber: 4,
        field: '금액',
        raw: '만이천원',
        reason: '금액을 숫자로 인식하지 못했습니다',
      },
      { rowNumber: 5, field: '사용일', raw: '2026-02-30', reason: '날짜로 인식하지 못했습니다' },
      {
        rowNumber: 6,
        field: '부가세',
        raw: '삼백',
        reason: '부가세를 숫자로 인식하지 못했습니다',
      },
    ]);
    expect(parsed.entries.map(row => row.amount)).toEqual([12000, null, null, 5000, 3000]);
    expect(parsed.entries[0].vat).toBe(0);
  });

  test('정상 파일은 오류가 없다(경계: 0원·음수 취소 금액은 숫자로 인정)', () => {
    const ok = parseCorporateCardRows(
      ['사용일', '사용처', '금액'],
      [
        { 사용일: '2026-06-01', 사용처: 'A', 금액: 0 },
        { 사용일: '2026-06-02', 사용처: 'B', 금액: '(3,000)' },
      ]
    );
    expect(ok.errors).toEqual([]);
    expect(ok.entries.map(row => row.amount)).toEqual([0, -3000]);
  });

  test('저장 함수도 오류 행이 하나라도 있으면 아무것도 저장하지 않고 거절한다', async () => {
    await expect(importCorporateCardEntries(parsed.entries)).rejects.toThrow(
      '잘못된 행이 4건 있어 저장하지 않았습니다 (3행 금액: 금액이 비어 있습니다)'
    );
    expect(validateCorporateCardEntries([{ usedAt: '', amount: 1000 }])).toEqual([
      { rowNumber: 1, field: '사용일', raw: '', reason: '사용일이 비어 있습니다' },
    ]);
  });

  test('저장된 금액이 숫자가 아니면 월 합계에서 빼고 미확인 건수로 표시, 내역서는 만들지 않는다', () => {
    const stored = [
      { usedAt: '2026-06-01', amount: 1000 },
      { usedAt: '2026-06-02', amount: 'abc' },
      { usedAt: '2026-06-03', amount: null },
    ];
    expect(stored.map(isCorporateCardAmountUnverified)).toEqual([false, true, true]);
    expect(buildCorporateCardMonthlySummary(stored)).toEqual([
      { yearMonth: '2026-06', count: 3, total: 1000, unverifiedCount: 2 },
    ]);
    expect(() => buildCorporateCardStatementWorkbookData(stored)).toThrow(
      '금액 미확인 2건이 있어 내역서 합계를 만들 수 없습니다'
    );
  });
});

describe('2. 판매량 보고서 — 매출 칸 없는 달을 0원으로 합산하지 않는다', () => {
  const row = (year, month, quantity, revenue) => ({
    status: 'classified',
    year,
    month,
    category: '피자',
    groupName: 'A',
    mappedMenuName: 'A',
    quantity,
    revenue,
  });
  const rows = [row(2026, 5, 10, 100000), row(2026, 4, 8, 0)];

  test('sales_files.hasRevenueColumn !== true 인 달만 미집계 키가 된다', () => {
    const keys = noRevenueMonthKeysOf([
      { year: 2026, month: 4, hasRevenueColumn: false },
      { year: 2026, month: 5, hasRevenueColumn: true },
      { year: 2026, month: 3 },
    ]);
    expect([...keys].sort()).toEqual(['2026-3', '2026-4']);
  });

  test('수정 전 동작 재현: 미집계 정보를 안 주면 전월 0원 → 증감 전액', () => {
    const { groupRanking } = buildSalesStats(rows, { year: 2026, month: 5, scope: 'all' });
    expect(groupRanking[0].revenueDelta).toBe(100000);
  });

  test('비교 기간이 미집계면 전월 매출·증감은 null, 당월 매출은 그대로', () => {
    const { kpi, groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      noRevenueMonthKeys: new Set(['2026-4']),
    });
    expect(kpi.revenue).toBe(100000);
    expect(kpi.previousRevenue).toBeNull();
    expect(kpi.revenueDeltaPct).toBeNull();
    expect(kpi.prevRevenueMissingMonths).toEqual([{ year: 2026, month: 4 }]);
    expect(groupRanking[0]).toMatchObject({ revenueDelta: null, revenueDeltaPct: null });
    expect(groupRanking[0].prevRevenue).toBeNull();
  });

  test('분기 안에 미집계 달이 하나라도 있으면 매출 KPI·카테고리·순위 매출 모두 null', () => {
    const quarterRows = [row(2026, 4, 5, 50000), row(2026, 5, 5, 0), row(2026, 6, 5, 70000)];
    const { kpi, catShares, groupRanking } = buildSalesStats(quarterRows, {
      year: 2026,
      month: 2,
      periodMode: 'quarter',
      scope: 'all',
      noRevenueMonthKeys: new Set(['2026-5']),
    });
    expect(kpi.current).toBe(15);
    expect(kpi.revenue).toBeNull();
    expect(kpi.revenueMissingMonths).toEqual([{ year: 2026, month: 5 }]);
    expect(catShares[0].revenue).toBeNull();
    expect(groupRanking[0].revenue).toBeNull();
  });

  test('엑셀: 미집계면 매출 칸에 숫자 대신 안내 문구, 매출 열은 빼고 판매량은 유지', () => {
    const stats = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      noRevenueMonthKeys: new Set(['2026-5']),
    });
    const sheets = buildSalesReportWorkbookSheets({
      periodLabel: '2026년 5월',
      periodMode: 'month',
      scope: 'all',
      kpi: stats.kpi,
      catShares: stats.catShares,
      groupRanking: stats.groupRanking,
      opts: { summary: true, revenue: true, rankTable: true, catShare: true },
      viewMode: 'rank',
    });
    const summary = Object.fromEntries(sheets[0].rows);
    expect(summary['총 매출액']).toBe('매출 미집계 월 포함 (2026년 5월)');
    expect(summary['전월 매출액']).toBe(0);
    expect(summary['매출 전월 대비(%)']).toBe('매출 미집계 월 포함 (2026년 5월)');
    expect(summary['총 판매량']).toBe(10);
    const rank = sheets.find(sheet => sheet.name === '전체 메뉴 순위');
    expect(rank.rows[0]).not.toContain('매출액');
    const cat = sheets.find(sheet => sheet.name === '카테고리별 비중');
    expect(cat.rows[0]).toEqual(['카테고리', '판매량', '비중(%)']);
  });
});

describe('3. 영양 엣지 합산 — 엣지 중량이 없으면 숫자를 만들지 않는다', () => {
  const base = { weight: 1000, kcal: 250, protein: 10 };
  test.each([[undefined], [''], [0], [-50], ['abc']])('엣지 중량 %p → {} (미입력)', weight => {
    const edge = { weight, kcal: 400, protein: 20 };
    expect(combineBaseWithEdge(base, edge)).toEqual({});
    expect(combineBaseWithEdgeUnrounded(base, edge)).toEqual({});
  });

  test('정상 엣지: (250×10 + 400) / 1100g × 100 = 263.6', () => {
    expect(combineBaseWithEdge(base, { weight: 100, kcal: 400 })).toEqual({
      weight: 1100,
      kcal: 263.6,
    });
  });

  test('세트 열량 후보에서도 중량 없는 엣지 변형은 빠진다', () => {
    const variants = getPizzaCalorieVariants(
      { menuCode: 'P1', menuName: '피자' },
      { P1__석쇠L: { weight: 1000, kcal: 250 } },
      { 치즈크러스트L: { kcal: 400 } }
    );
    expect(variants.map(variant => variant.crustType)).toEqual(['석쇠L']);
  });
});

describe('4. 판매량 사용자 규칙 — 분류기와 같은 정규화로 비교·충돌 차단', () => {
  test('분류기 비교 키는 normalizeMenuName + 대소문자 무시', () => {
    expect(normalizeMenuName('샘스테이크(L)')).toBe('샘스테이크 L');
    expect(ruleMatchKey('샘스테이크(L)')).toBe(ruleMatchKey('샘스테이크 l'));
    expect(ruleMatchKey('포테이토 피자 L + 콘코울슬로')).toBe('포테이토 피자 l+콘코울슬로');
  });

  test('같은 판매명에 다른 분류 규칙이 있으면 그 규칙을 돌려준다', () => {
    const rows = [
      { id: 1, rawMenuName: '샘스테이크(L)', category: '피자', groupName: '샘스테이크' },
    ];
    const conflict = findConflictingRule(rows, {
      rawMenuName: '샘스테이크 L',
      category: '사이드',
      groupName: '샘스테이크',
    });
    expect(conflict?.id).toBe(1);
    expect(
      findConflictingRule(rows, {
        rawMenuName: '샘스테이크 L',
        category: '피자',
        groupName: '샘스테이크',
        detailName: '',
      })
    ).toBeNull();
    expect(
      findConflictingRule(rows, { rawMenuName: '샘스테이크 L', category: '사이드' }, 1)
    ).toBeNull();
    expect(
      findConflictingRule(rows, { rawMenuName: '샘스테이크 R', category: '사이드' })
    ).toBeNull();
  });

  test('별칭·제외 중복 판정도 괄호 차이를 같은 이름으로 본다', () => {
    expect(sameAlias({ id: 1, rawName: '샘스테이크(L)' }, '샘스테이크 L', 9)).toBe(true);
    expect(sameExcluded({ id: 1, menuName: '콜라(1.25L)' }, '콜라 1.25L', 9)).toBe(true);
  });
});

describe('5. 관리품목 코드 — 대소문자 차이로 집계 연결이 끊기지 않는다', () => {
  test('저장된 코드가 소문자여도 출고 행 대문자 코드와 연결된다', () => {
    const [agg] = aggregateShipmentRows(
      [{ productCode: 'CC9', productName: '치즈', quantity: 2, amount: 1000 }],
      [{ productCode: ' cc9 ', productName: '다른이름', productType: 'exclusive' }]
    );
    expect(agg.productType).toBe('exclusive');
  });
});

describe('6. 프로모션 저장 — 잘못된 구분·빈 제목·뒤집힌 기간은 저장 함수에서 거절', () => {
  const ok = { kind: '행사', title: '여름 행사', startDate: '2026-07-01', endDate: '2026-07-31' };
  test('정상·경계값', () => {
    expect(promoRecordError(ok)).toBe('');
    expect(promoRecordError({ ...ok, endDate: '2026-07-01' })).toBe('');
    expect(promoRecordError({ ...ok, startDate: '', endDate: '' })).toBe('');
  });
  test.each([
    [{ ...ok, kind: '할인' }, '구분은 프로모션·행사·기타 중 하나여야 합니다 ("할인")'],
    [{ ...ok, kind: undefined }, '구분은 프로모션·행사·기타 중 하나여야 합니다 ("")'],
    [{ ...ok, title: '   ' }, '제목을 입력해주세요'],
    [{ ...ok, endDate: '2026-06-30' }, '종료일이 시작일보다 빠릅니다'],
    [{ ...ok, startDate: '' }, '종료일을 넣으려면 시작일도 입력해주세요'],
  ])('%p → 거절', async (data, message) => {
    expect(promoRecordError(data)).toBe(message);
    await expect(savePromoRecord(data)).rejects.toThrow(message);
  });
});

describe('7. 출고 업로드 — 빈칸·인식 실패 행이 있으면 업로드 전체 차단', () => {
  const headers = ['제품코드', '제품명', '배송수량', '합계', '단가'];
  const parsed = parseShipmentRows(headers, [
    { 제품코드: 'CC1', 제품명: '치즈', 배송수량: 3, 합계: 3000, 단가: '' },
    { 제품코드: 'CC0', 제품명: '반품', 배송수량: 0, 합계: 0, 단가: 1000 },
    { 제품코드: 'CC2', 제품명: '소스', 배송수량: '세개', 합계: 1000 },
    { 제품코드: 'CC3', 제품명: '도우', 배송수량: '', 합계: 500 },
    { 제품코드: 'CC4', 제품명: '박스', 배송수량: 2, 합계: '  ' },
  ]);

  test('실제 0은 정상, 빈칸은 0으로 바꾸지 않고 오류', () => {
    expect(parsed.success.map(row => [row.productCode, row.quantity, row.amount])).toEqual([
      ['CC1', 3, 3000],
      ['CC0', 0, 0],
    ]);
    expect(parsed.success[0].unitPrice).toBeNull();
    expect(parsed.failed.map(row => [row.rowIndex, row.reason])).toEqual([
      [4, '배송수량 인식 실패'],
      [5, '배송수량 빈칸'],
      [6, '합계 빈칸'],
    ]);
  });

  test('차단 문구에 엑셀 행 번호·코드·제품명·원본값·사유가 들어간다', () => {
    expect(buildShipmentUploadErrorMessage(parsed.failed)).toBe(
      [
        '읽지 못한 행이 3건 있어 아무것도 저장하지 않았습니다(기존 자료는 그대로). 엑셀을 고친 뒤 다시 올려주세요.',
        '',
        '· 4행 CC2 소스 — 배송수량 인식 실패 ("세개")',
        '· 5행 CC3 도우 — 배송수량 빈칸 ("")',
        '· 6행 CC4 박스 — 합계 빈칸 ("  ")',
      ].join('\n')
    );
    expect(buildShipmentUploadErrorMessage([])).toBe('');
  });

  test('업로드 훅은 오류가 있으면 저장·교체 전에 멈춘다', () => {
    const src = readFileSync(path.join(process.cwd(), 'lib/shipment/use-shipment.js'), 'utf8');
    const block = src.indexOf('if (failed.length > 0)');
    expect(block).toBeGreaterThan(0);
    expect(block).toBeLessThan(src.indexOf('saveShipmentUpload({'));
    expect(block).toBeLessThan(src.indexOf('replaceFileIds:'));
  });
});
