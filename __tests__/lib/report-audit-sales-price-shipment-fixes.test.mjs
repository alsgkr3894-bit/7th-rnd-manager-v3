import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { salesScopeIncludes } from '@/lib/report/build-sales-report';
import { buildSalesReportWorkbookSheets } from '@/lib/report/sales-export';
import { countSourceRows, buildComboVirtualRow } from '@/lib/sales/classify';
import { pickPriceReportFiles } from '@/lib/report/price-period';
import { buildPriceReportWorkbookSheets } from '@/lib/report/price-export';
import { parseShipmentRows, filterTargetRows } from '@/lib/shipment/parse';
import { priceLabel } from '@/lib/ingredient/manage-print/formatters';

const SALES_BASE = {
  periodLabel: '2026년 2분기',
  periodMode: 'quarter',
  scope: 'all',
  kpi: { current: 30, previous: 20, deltaPct: 50 },
  catShares: [
    { name: '피자', value: 20 },
    { name: '사이드', value: 10 },
  ],
  groupRanking: [
    { rank: 1, name: 'A', category: '피자', quantity: 20, prevQty: 19, delta: 1, deltaPct: 5.26 },
  ],
};

describe('판매량 보고서 범위: 1인피자는 기타에 섞이지 않는다', () => {
  test('기타 범위는 엣지&도우만, 1인피자는 1인피자 범위에만', () => {
    expect(salesScopeIncludes('기타', '1인피자')).toBe(false);
    expect(salesScopeIncludes('1인피자', '1인피자')).toBe(true);
    expect(salesScopeIncludes('기타', '엣지&도우')).toBe(true);
    expect(salesScopeIncludes('피자', '1인피자')).toBe(false);
    expect(salesScopeIncludes('all', '1인피자')).toBe(true);
  });
});

describe('판매량 보고서 엑셀', () => {
  test('비율은 숫자로 저장하고 빈 값은 — 로 둔다', () => {
    const sheets = buildSalesReportWorkbookSheets({
      ...SALES_BASE,
      opts: { summary: true, catShare: true, rankTable: true, prevComp: true },
    });
    const summary = sheets.find(s => s.name === '요약');
    expect(summary.rows).toContainEqual(['전분기 대비(%)', 50]);
    const share = sheets.find(s => s.name === '카테고리별 비중');
    expect(share.rows[1]).toEqual(['피자', 20, 66.7]);
    const rank = sheets.find(s => s.name === '전체 메뉴 순위');
    expect(rank.rows[1][6]).toBe(5.3);
    expect(typeof rank.rows[1][6]).toBe('number');

    const empty = buildSalesReportWorkbookSheets({
      ...SALES_BASE,
      kpi: { current: 0, previous: 0, deltaPct: null },
      opts: { summary: true },
    });
    expect(empty[0].rows).toContainEqual(['전분기 대비(%)', '—']);
  });

  test('포함 섹션 옵션을 끈 항목은 시트로 만들지 않는다', () => {
    const onlyRank = buildSalesReportWorkbookSheets({ ...SALES_BASE, opts: { rankTable: true } });
    expect(onlyRank.map(s => s.name)).toEqual(['요약', '전체 메뉴 순위', '피자']);
    expect(onlyRank[0].rows.map(r => r[0])).toEqual(['항목', '기간', '대상']);

    const none = buildSalesReportWorkbookSheets({ ...SALES_BASE, opts: {} });
    expect(none.map(s => s.name)).toEqual(['요약']);

    const compare = buildSalesReportWorkbookSheets({
      ...SALES_BASE,
      viewMode: 'compare',
      compareData: {
        rows: [{ name: 'A', category: '피자', a: 10, b: 8, pct: 25 }],
        totalA: 10,
        totalB: 8,
        totalPct: 25,
      },
      cmpPeriodLabel: '2026년 1분기',
      opts: { rankTable: true },
    });
    expect(compare.map(s => s.name)).toEqual(['요약', '기간 비교']);
    expect(compare[1].rows[1]).toEqual(['A', '피자', 10, 8, 2, 25]);
  });

  test('일부 달이 빠진 기간 경고를 요약 시트에 싣는다', () => {
    const note = '판매량을 올리지 않은 달이 있어요: 2026년 5월';
    const sheets = buildSalesReportWorkbookSheets({ ...SALES_BASE, opts: {}, warningNote: note });
    expect(sheets[0].rows).toContainEqual(['주의', note]);
  });

  test('화면 미리보기에도 경고를 넘긴다', () => {
    const page = readFileSync('app/report/sales/page.jsx', 'utf8');
    expect(page).toContain('warningNote: missingMonthsNote');
    expect(page).toContain('warningNote={missingMonthsNote}');
  });
});

describe('판매량 업로드 총 건수', () => {
  test('콤보 분할 가상 행은 원본 건수에서 뺀다', () => {
    const real = {
      id: 1,
      status: 'classified',
      rawMenuName: '치킨텐더 + 콘코울슬로',
      mappedMenuName: '치킨텐더',
      quantity: 2,
    };
    const virtual = buildComboVirtualRow(real);
    expect(virtual).not.toBeNull();
    expect(countSourceRows([real, virtual, { status: 'excluded', rawMenuName: 'X' }])).toBe(2);
  });
});

describe('단가 보고서 사용자 지정 기간', () => {
  const f = (id, updateDate) => ({ id, updateDate });
  const files = [f(4, '2026-12-15'), f(3, '2026-11-20'), f(2, '2026-11-05'), f(1, '2026-10-01')];

  test('기간 안 최신 파일 vs 시작일 이전 최신 파일', () => {
    const { latest, base } = pickPriceReportFiles(files, {
      mode: 'custom',
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect([latest.id, base.id]).toEqual([3, 1]);
  });

  test('기간 안에 파일이 없으면 기간 밖 파일끼리 비교하지 않는다', () => {
    expect(() =>
      pickPriceReportFiles(files, { mode: 'custom', from: '2026-11-21', to: '2026-12-10' })
    ).toThrow('선택한 기간에 비교할 가격 파일이 없어요');
  });

  test('비교 대상이 같은 파일이면 오류', () => {
    expect(() =>
      pickPriceReportFiles([f(2, '2026-11-05'), f(1, '2026-11-01')], {
        mode: 'custom',
        from: '2026-11-01',
        to: '2026-11-01',
      })
    ).toThrow('선택한 기간에 비교할 가격 파일이 없어요');
  });
});

describe('단가 보고서 엑셀 변동률 반올림은 화면(toFixed)과 같다', () => {
  test('-1.25% 는 화면처럼 -1.3', () => {
    const sheets = buildPriceReportWorkbookSheets({
      dateRange: 'x',
      changes: [
        {
          changeStatus: '인하',
          productCode: 'A',
          basePrice: 8000,
          latestPrice: 7900,
          changeRate: -0.0125,
        },
      ],
      opts: {},
    });
    const row = sheets.flatMap(s => s.rows).find(r => r[1] === 'A');
    expect(row[row.length - 1]).toBe(-1.3);
  });
});

describe('출고 파일 숫자·코드 파싱', () => {
  const headers = ['제품코드', '제품명', '배송수량', '합계'];
  const row = (code, qty, amount) => ({
    제품코드: code,
    제품명: '치즈',
    배송수량: qty,
    합계: amount,
  });

  test('Infinity·지수 표기는 인식 실패로 거른다', () => {
    const res = parseShipmentRows(headers, [
      row('a1', 'Infinity', '100'),
      row('a2', '1e3', '100'),
      row('a3', '1,200', '-3,000원'),
      row('a4', '', ''),
    ]);
    expect(res.failed.map(r => [r.productCode, r.reason])).toEqual([
      ['A1', '배송수량 인식 실패'],
      ['A2', '배송수량 인식 실패'],
      ['A4', '배송수량 빈칸'],
    ]);
    expect(res.success.map(r => [r.productCode, r.quantity, r.amount])).toEqual([
      ['A3', 1200, -3000],
    ]);
  });

  test('제품코드는 대문자로 맞춰 관리품목과 비교한다', () => {
    const { success } = parseShipmentRows(headers, [row(' ab-1 ', '2', '100')]);
    expect(success[0].productCode).toBe('AB-1');
    expect(
      filterTargetRows(success, [{ productCode: 'ab-1', productName: '다른이름' }])
    ).toHaveLength(1);
  });
});

describe('식자재 관리 인쇄 단가', () => {
  test('고정 단가가 있으면 화면처럼 함께 표시한다', () => {
    expect(priceLabel({ priceWithTax: 12000, pinnedPrice: 11000 })).toBe(
      '12,000원 (고정 11,000원)'
    );
    expect(priceLabel({ priceWithTax: 12000 })).toBe('12,000원');
    expect(priceLabel({ pinnedPrice: 11000 })).toBe('- (고정 11,000원)');
  });
});

describe('기본 기간·라벨', () => {
  test('출고량 보고서는 고정 2026년 1월 대신 데이터가 있는 최신 월로 시작한다', () => {
    const page = readFileSync('app/report/shipment/page.jsx', 'utf8');
    expect(page).not.toContain('useState(2026)');
    const hook = readFileSync('hooks/useShipmentReportData.js', 'utf8');
    expect(hook).toContain('safeYear(shipYear, 0)');
    expect(hook).toContain('safeMonth(shipMonth, 0)');
  });

  test('메뉴 판매량 허브 카드는 실제 최신 업로드 월을 라벨에 쓴다', () => {
    const page = readFileSync('app/menu-sales/page.jsx', 'utf8');
    expect(page).not.toContain("'이번 달 판매량'");
    expect(page).toContain('월 판매량');
  });
});
