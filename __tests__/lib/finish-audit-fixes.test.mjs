import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

// 2026-12-15 개발 마무리 전 전체 점검에서 나온 것들.
const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('데이터 손상 방지', () => {
  test('원가마진표 엣지 파생 행은 숨김 버튼이 없고, 숨김 처리도 거부한다', () => {
    expect(read('components/cost/margin/MarginRow.jsx')).toContain(
      'r.menuCode && !r.isDerivedEdge && onToggleHide'
    );
    expect(read('app/cost/margin/useMarginActions.js')).toContain(
      'if (!canEdit || r.isDerivedEdge) return;'
    );
  });

  test('엣지 새로 추가 시 같은 유형·규격이 있으면 덮어쓰지 않고 막는다', () => {
    const view = read('components/cost/manage/CommonManageView.jsx');
    expect(view).toContain(
      '!data.id && edges.some(e => e.edgeType === data.edgeType && e.size === data.size)'
    );
  });

  test('메뉴 수정 창의 단가 보정 칸 Esc는 수정 창까지 닫지 않는다', () => {
    const cell = read('components/menu-master/recipe/UnitPriceCell.jsx');
    expect(cell).toMatch(/e\.key === 'Escape'\) \{\s*e\.stopPropagation\(\);/);
  });

  test('추가토핑 원가 화면의 식자재 지우기·행 삭제는 확인을 받는다', () => {
    const page = read('app/cost/topping/page.jsx');
    expect(page).toContain('useConfirmDialog');
    expect(page).toContain('토핑을 삭제할까요?');
    expect(page).toContain('{confirmElement}');
  });
});

describe('보고서·원가표 숫자', () => {
  test('판매량 비교는 같은 이름이라도 카테고리가 다르면 따로 센다(피자 vs 1인피자)', async () => {
    const { buildPeriodCompare } = await import('../../lib/sales/compare.js');
    const row = (name, category, month, quantity) => ({
      status: 'classified',
      mappedMenuName: name,
      category,
      year: 2026,
      month,
      quantity,
    });
    const result = buildPeriodCompare(
      [
        row('슈퍼콤비', '피자', 11, 300),
        row('슈퍼콤비', '1인피자', 11, 1),
        row('슈퍼콤비', '피자', 10, 200),
      ],
      { year: 2026, month: 11 },
      { year: 2026, month: 10 }
    );
    const pizza = result.rows.find(r => r.category === '피자');
    const personal = result.rows.find(r => r.category === '1인피자');
    expect([pizza.a, pizza.b, pizza.rankA]).toEqual([300, 200, 1]);
    expect([personal.a, personal.b, personal.rankA]).toEqual([1, 0, 2]);
  });

  test('판매량 비교는 categoryFilter 함수로 순위 모드와 같은 범위 기준을 쓸 수 있다', async () => {
    const { buildPeriodCompare } = await import('../../lib/sales/compare.js');
    const rows = [
      {
        status: 'classified',
        mappedMenuName: 'A',
        category: '세트메뉴',
        year: 2026,
        month: 11,
        quantity: 5,
      },
      {
        status: 'classified',
        mappedMenuName: 'B',
        category: '피자',
        year: 2026,
        month: 11,
        quantity: 7,
      },
    ];
    const result = buildPeriodCompare(
      rows,
      { year: 2026, month: 11 },
      { year: 2026, month: 10 },
      { categoryFilter: category => category === '세트메뉴' }
    );
    expect(result.rows.map(r => r.name)).toEqual(['A']);
  });

  test('판매량 보고서 엑셀은 비교 데이터가 있으면 "기간 비교" 시트를 붙인다', async () => {
    const { buildSalesReportWorkbookSheets } = await import('../../lib/report/sales-export.js');
    const sheets = buildSalesReportWorkbookSheets({
      periodLabel: '2026년 11월',
      cmpPeriodLabel: '2025년 11월',
      compareData: {
        rows: [{ name: 'A', category: '피자', a: 10, b: 8, pct: 25 }],
        totalA: 10,
        totalB: 8,
        totalPct: 25,
      },
    });
    const sheet = sheets.find(s => s.name === '기간 비교');
    expect(sheet.rows[0]).toEqual([
      '메뉴명',
      '카테고리',
      '2026년 11월',
      '2025년 11월',
      '증감',
      '증감(%)',
    ]);
    expect(sheet.rows[1]).toEqual(['A', '피자', 10, 8, 2, '+25.0%']);
  });

  test('단가 보고서 기간 지정: 기준 파일은 최신 파일보다 앞선 파일에서만 고른다', async () => {
    const { pickPriceReportFiles } = await import('../../lib/report/price-period.js');
    const files = [
      { id: 1, updateDate: '2026-12-01' },
      { id: 2, updateDate: '2026-12-08' },
      { id: 3, updateDate: '2026-12-15' },
    ];
    expect(() =>
      pickPriceReportFiles(files, { mode: 'custom', from: '2026-11-01', to: '2026-12-05' })
    ).toThrow();
    const picked = pickPriceReportFiles(files, {
      mode: 'custom',
      from: '2026-11-01',
      to: '2026-12-20',
    });
    expect([picked.latest.id, picked.base.id]).toEqual([3, 1]);
    expect(() =>
      pickPriceReportFiles(files, { mode: 'custom', from: '2026-12-20', to: '2026-12-01' })
    ).toThrow('시작일');
  });

  test('월마감 링크 ?year&month → 그 달 1일~말일', async () => {
    const { monthRangeFromQuery } = await import('../../lib/report/price-period.js');
    expect(monthRangeFromQuery('?year=2026&month=11')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(monthRangeFromQuery('?year=2026&month=12')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(monthRangeFromQuery('?year=2028&month=2')).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
    expect(monthRangeFromQuery('')).toBeNull();
  });

  test('"○○ + 콘코울슬로"는 저장된 행에서도 id 없는 콘코울슬로 가상 행을 만든다', async () => {
    const { buildComboVirtualRow } = await import('../../lib/sales/classify.js');
    const combo = buildComboVirtualRow({
      id: 9,
      status: 'classified',
      rawMenuName: '신메뉴텐더 + 콘코울슬로',
      quantity: 50,
      revenue: 1000,
    });
    expect(combo).toMatchObject({
      mappedMenuName: '콘코울슬로',
      quantity: 50,
      revenue: 0,
      isCombo: true,
    });
    expect('id' in combo).toBe(false);
    expect(
      buildComboVirtualRow({ status: 'unclassified', rawMenuName: 'X + 콘코울슬로' })
    ).toBeNull();
    expect(read('lib/sales/resolve-helpers.js')).toContain('rowStore.add(comboRow)');
  });

  test('종합전메뉴원가: 엣지 메뉴는 엣지·도우 원가로 채운다', async () => {
    const { applyEdgeSummaryCosts } = await import('../../lib/cost/shared/buildSummaryRows.js');
    const rows = [
      {
        menuName: '치즈크러스트',
        size: 'L',
        menuCode: 'E-1',
        rawCategory: '엣지',
        sellingPrice: 4000,
        cost: null,
        costRate: null,
        hasCost: false,
      },
    ];
    applyEdgeSummaryCosts(
      rows,
      [{ edgeType: '치즈크러스트', size: 'L', components: [{ productCode: 'C1', quantity: 100 }] }],
      new Map([['C1', { unitPrice: 10 }]])
    );
    expect(rows[0]).toMatchObject({ cost: 1000, hasCost: true });
    expect(rows[0].costRate).toBeCloseTo(25);
  });
});
