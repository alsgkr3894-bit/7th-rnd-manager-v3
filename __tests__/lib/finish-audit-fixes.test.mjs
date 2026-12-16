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
      viewMode: 'compare',
      opts: { rankTable: true },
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
    expect(sheet.rows[1]).toEqual(['A', '피자', 10, 8, 2, 25]);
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

describe('기타·설정', () => {
  test('법인카드 "날짜 없음" 월 버튼은 요약과 같은 월 키로 거른다', async () => {
    const { corporateCardMonthKey } = await import('../../lib/rnd/corporate-card.js');
    expect(corporateCardMonthKey({ yearMonth: '', usedAt: '' })).toBe('날짜 없음');
    expect(corporateCardMonthKey({ yearMonth: '', usedAt: '2026-05-02' })).toBe('2026-05');
    expect(read('app/rnd/corporate-card/page.jsx')).toContain(
      'corporateCardMonthKey(row) === selectedMonth'
    );
  });

  test('공문 파일명: 없는 날짜는 비우고, 괄호 앞 공백·4자리 연도도 읽는다', async () => {
    const { parseArchiveDocumentName } = await import('../../lib/archive/document-store.js');
    expect(parseArchiveDocumentName('공문(26-02-30) 제목.pdf')).toEqual({
      kind: '공문',
      docDate: '',
    });
    expect(parseArchiveDocumentName('공문 (26-04-10) 제목.pdf')).toEqual({
      kind: '공문',
      docDate: '2026-04-10',
    });
    expect(parseArchiveDocumentName('공문(2026-04-10) 제목.pdf')).toEqual({
      kind: '공문',
      docDate: '2026-04-10',
    });
  });

  test('백업 권장 알림 id는 경과일이 바뀌어도 같아 보류가 유지된다', async () => {
    const { buildBackupActions } = await import('../../lib/action-center/build.js');
    const day8 = buildBackupActions({ backupReminder: { stale: true, daysSince: 8 } });
    const day9 = buildBackupActions({ backupReminder: { stale: true, daysSince: 9 } });
    expect(day8[0].id).toBe(day9[0].id);
  });

  test('복원 시 서버 전송 문제는 브라우저 설정 복원을 막지 않고 "DB 재생성" 안내도 띄우지 않는다', () => {
    expect(read('lib/db/backup.js')).toContain("e.store !== 'server_store_sync'");
    expect(read('app/settings/restore/page.jsx')).toContain(
      "[SHARED_SKIP_STORE, '__legacy_skipped__', 'server_store_sync'].includes(e?.store)"
    );
  });

  test('DB 재생성은 먼저 못 보낸 변경을 보내 보고, 남으면 건수를 묻는다. 전체 초기화 실패 저장소를 알린다', () => {
    const system = read('app/settings/system/page.jsx');
    expect(system).toContain('const unsent = await getPendingServerStoreSyncCount();');
    expect(system).toContain('failedStores.push(name);');
  });

  test('서버에서 불러오기·홈 빠른 메모는 중복 실행을 막는다', () => {
    expect(read('app/settings/sync/page.jsx')).toContain('hydrateLockRef.current = true;');
    expect(read('app/page.jsx')).toContain(
      'if (!text || quickSaved || quickSavingRef.current) return;'
    );
  });

  test('DateInput은 부모 값(value)을 기준으로 되돌린다', () => {
    const source = read('components/DateInput.jsx');
    expect(source).not.toContain('committed.current');
    expect(source).toContain('if (draft !== current) setDraft(current);');
  });

  test('단축키 도움말 창 안에서도 Esc로 닫힌다', () => {
    const source = read('hooks/useKeyboardShortcuts.js');
    expect(source.indexOf("if (e.key === 'Escape')")).toBeLessThan(
      source.indexOf('active?.closest?.(\'[role="dialog"]')
    );
  });
});

describe('편의 기능', () => {
  test('통합 검색에 사이드바 메뉴가 모두 들어간다(중복 없이)', async () => {
    const { PALETTE_STATIC_ITEMS, PALETTE_NAV_ITEMS } =
      await import('../../hooks/usePaletteItems.js');
    const { NAV_SECTIONS } = await import('../../lib/menu.js');
    const paletteHrefs = new Set(
      [...PALETTE_STATIC_ITEMS, ...PALETTE_NAV_ITEMS]
        .filter(i => i.kind === 'menu')
        .map(i => i.href)
    );
    const navHrefs = NAV_SECTIONS.flatMap(s => s.groups.flatMap(g => g.children.map(c => c.href)));
    expect(navHrefs.filter(href => !paletteHrefs.has(href))).toEqual([]);
    const menuHrefs = [...PALETTE_STATIC_ITEMS, ...PALETTE_NAV_ITEMS]
      .filter(i => i.kind === 'menu')
      .map(i => i.href);
    expect(new Set(menuHrefs).size).toBe(menuHrefs.length);
  });

  test('로그인 후 돌아갈 주소는 같은 사이트 경로만 허용한다', async () => {
    const { safeNextPath } = await import('../../lib/auth/login-next.js');
    expect(safeNextPath('/cost/margin?x=1')).toBe('/cost/margin?x=1');
    expect(safeNextPath('//evil.example')).toBe('/');
    expect(safeNextPath('/\\evil.example')).toBe('/');
    expect(safeNextPath('https://evil.example')).toBe('/');
    expect(safeNextPath('/login?next=/x')).toBe('/');
    expect(safeNextPath(null)).toBe('/');
    expect(safeNextPath('/\t/evil.example')).toBe('/');
    expect(safeNextPath('/\n\\evil.example')).toBe('/');
    expect(safeNextPath('/a\\b')).toBe('/');
  });

  test('작성 창은 내용이 바뀌었으면 닫기 전에 확인한다', () => {
    expect(read('hooks/useModalShell.js')).toContain('!canCloseRef.current()');
    for (const file of [
      'app/note/promo/_PromoWriteModal.jsx',
      'app/note/market/_MarketWriteModal.jsx',
      'app/ingredient/manage/useIngredientFormController.js',
      'components/menu-master/MenuMasterEditModal.jsx',
    ]) {
      expect(read(file)).toContain('confirmDiscardDraft(');
    }
  });

  test('종합전메뉴원가 검색은 메뉴명·메뉴코드를 찾는다', async () => {
    const { filterAllSummaryRows } = await import('../../app/cost/all-summary/allSummaryUtils.js');
    const rows = [
      { menuName: '불고기', menuCode: 'P-1', category: '피자' },
      { menuName: '콜라', menuCode: 'D-1', category: '사이드' },
    ];
    expect(filterAllSummaryRows(rows, '전체', 'd-1').map(r => r.menuName)).toEqual(['콜라']);
    expect(filterAllSummaryRows(rows, '피자', '불').map(r => r.menuName)).toEqual(['불고기']);
  });

  test('단축키 G B는 백업, G S는 설정으로 간다', () => {
    const source = read('hooks/useKeyboardShortcuts.js');
    expect(source).toContain("b: '/settings/backup'");
    expect(source).toContain("s: '/settings/system'");
  });
});

describe('판매량 보고서 빠진 달 경고', () => {
  test('분기·연 기간에서 판매량을 올리지 않은 달을 찾는다', async () => {
    const { missingMonthsInPeriod } = await import('../../lib/report/period.js');
    const avail = { 2026: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 2025: [10, 11, 12] };
    expect(missingMonthsInPeriod('year', 2026, null, avail)).toEqual([{ year: 2026, month: 12 }]);
    expect(missingMonthsInPeriod('quarter', 2025, 4, avail)).toEqual([]);
    expect(missingMonthsInPeriod('quarter', 2025, 3, avail)).toHaveLength(3);
  });
});

describe('보고서 옵션 기억', () => {
  test('저장된 옵션은 지금 화면에 있는 체크박스 항목만 되살린다', async () => {
    const { pickSavedReportOpts, booleanReportOpts } =
      await import('../../lib/report/saved-options.js');
    const initial = { summary: false, perCategory: true, recipeSelection: {} };
    expect(
      pickSavedReportOpts(initial, { summary: true, removedOpt: true, recipeSelection: { a: 1 } })
    ).toEqual({ summary: true });
    expect(pickSavedReportOpts(initial, null)).toEqual({});
    expect(pickSavedReportOpts(initial, { perCategory: 'yes' })).toEqual({});
    expect(booleanReportOpts({ summary: true, recipeSelection: { a: true } })).toEqual({
      summary: true,
    });
  });

  test('보고서 화면은 옵션을 바꾸면 저장한다', () => {
    expect(read('hooks/useReportPageState.js')).toContain('setJSONLS(draftKey');
    expect(read('app/report/price/page.jsx')).toContain('setJSONLS(DRAFT_KEY');
  });
});

describe('재점검 수정', () => {
  test('백업 권장 알림 숨김은 새 백업 뒤 다시 오래되면 풀린다', async () => {
    const { buildBackupActions } = await import('../../lib/action-center/build.js');
    const first = buildBackupActions({
      backupReminder: { stale: true, daysSince: 10, lastBackupAt: 1 },
    });
    const later = buildBackupActions({
      backupReminder: { stale: true, daysSince: 11, lastBackupAt: 1 },
    });
    const afterNewBackup = buildBackupActions({
      backupReminder: { stale: true, daysSince: 10, lastBackupAt: 2 },
    });
    expect(first[0].id).toBe(later[0].id);
    expect(afterNewBackup[0].id).not.toBe(first[0].id);
  });

  test('기본 코드 등록은 이미 있는 메뉴 코드를 건드리지 않는다', () => {
    const source = read('lib/menu-master/seed.js');
    expect(source).toContain('existingCodes.has(entry.menuCode)');
  });

  test('추가토핑 원가 저장은 구성품 비고와 레시피 그룹을 지우지 않는다', async () => {
    const { buildToppingRecipePatch } = await import('../../lib/cost/topping/rows.js');
    const patch = buildToppingRecipePatch(
      {
        menuCode: 'T-1',
        menuName: '치즈',
        component: {
          productCode: 'A',
          ingredientName: '치즈',
          quantity: 10,
          unit: 'g',
          note: '비고',
        },
        extraComponents: [],
      },
      { quantity: 20 }
    );
    expect(patch.components[0].note).toBe('비고');
    expect('selectedRecipeGroupIds' in patch).toBe(false);
  });
});

describe('12-15 깊은 점검 수정', () => {
  test('추가토핑-메뉴 이름 비교는 띄어쓰기만 무시하고 글자 s는 지우지 않는다', async () => {
    const { findToppingMenus } = await import('../../lib/nutrition/menu-exclusion.js');
    const menus = [
      { menuName: '불고기추가', menuCode: 'T-1', category: '추가토핑' },
      { menuName: 'auce', menuCode: 'T-2', category: '추가토핑' },
    ];
    expect(findToppingMenus({ toppingName: '불고기 추가' }, menus).map(m => m.menuCode)).toEqual([
      'T-1',
    ]);
    expect(findToppingMenus({ toppingName: 'Sauce' }, menus)).toEqual([]);
  });

  test('연차 사용일에서 공휴일(추석)은 빠진다', async () => {
    const { calculateLeaveBalance } = await import('../../lib/note/annual-leave.js');
    const result = calculateLeaveBalance({
      hireDate: '2020-01-01',
      annualLeaveDays: 15,
      today: '2026-10-01',
      schedules: [{ id: 1, type: '연차', date: '2026-09-21', endDate: '2026-09-25' }],
    });
    const entry = result.entries.find(item => item.id === 1);
    expect(entry.countedDates).toEqual(['2026-09-21', '2026-09-22', '2026-09-23']);
  });

  test('판매가 업로드의 빈 메뉴코드는 파일 뒤쪽·기존 메뉴 코드와 겹치지 않는다', async () => {
    const { generateMenuCodesForBatch } = await import('../../lib/cost/menu-price/code.js');
    const rows = generateMenuCodesForBatch(
      [
        { menuName: '새 사이드', category: '사이드' },
        { menuName: '기존 사이드', category: '사이드', menuCode: 'S-ETC-001' },
      ],
      [{ menuName: '마스터 사이드', category: '사이드', menuCode: 'S-ETC-002' }]
    );
    const codes = rows.map(row => row.menuCode);
    expect(new Set(codes).size).toBe(2);
    expect(codes[0]).not.toBe('S-ETC-001');
    expect(codes[0]).not.toBe('S-ETC-002');
  });

  test('엣지에 없는 영양값은 0으로 치지 않고 비워 둔다', async () => {
    const { combineBaseWithEdge } = await import('../../lib/nutrition/values/calc.js');
    const result = combineBaseWithEdge(
      { weight: 900, kcal: 250, sodium: 600 },
      { weight: 150, kcal: 400, sodium: '' }
    );
    expect(result.kcal).toBeDefined();
    expect(result.sodium).toBeUndefined();
  });

  test('저장 경로 가드가 들어 있다', () => {
    expect(read('components/menu-master/MenuMasterEditModal.jsx')).toContain(
      'findMenuCodeConflict(\n        await getAllMenuMaster()'
    );
    expect(read('lib/ingredient/product-replace.js')).toContain('단가 단위가 다른 제품');
    expect(read('lib/stats/schedule-stats.js')).toContain('expandOccurrences(');
    expect(read('lib/stats/todo-stats.js')).toContain('expandOccurrences(');
    expect(
      read('app/settings/brands/useBrandActions.jsx').indexOf('await flushSyncBestEffort()')
    ).toBeLessThan(
      read('app/settings/brands/useBrandActions.jsx').indexOf('if (setActiveBrandId(brand.id))')
    );
    expect(read('app/note/write/useNoteWriteDraftAutosave.js')).toContain('if (paused) return;');
    expect(read('lib/rnd/corporate-card.js')).toContain('(오전|오후|AM|PM)');
  });
});

describe('12-15 4차 점검 수정', () => {
  test('이전 가격이 0원이면 변동률을 0%로 만들지 않고 비워 두고, 알림 대상으로 본다', async () => {
    const { comparePriceLists } = await import('../../lib/price/compare.js');
    const { isPriceChangeAlert } = await import('../../lib/jette/settings.js');
    const [row] = comparePriceLists(
      [{ productCode: 'A1', productName: '가', price: 0 }],
      [{ productCode: 'A1', productName: '가', price: 5000 }]
    );
    expect(row.changeStatus).toBe('인상');
    expect(row.changeRate).toBeNull();
    expect(isPriceChangeAlert(row, 10)).toBe(true);
  });

  test('선거일은 공휴일로 본다', async () => {
    const { isKrHoliday } = await import('../../lib/note/kr-holidays.js');
    expect(isKrHoliday('2026-06-03')).toBe(true);
    expect(isKrHoliday('2028-04-12')).toBe(true);
  });

  test('최근 평균은 판매량이 없는 달을 빼고 낸다', () => {
    expect(read('lib/stats/briefing-stats.js')).toContain('Number.isFinite(value) && value > 0');
  });
});

describe('12-15 4차 점검 — 업로드·연결', () => {
  test('법인카드: 이용일자 열을 날짜로 읽고, 합계 행은 빼고, ₩ 대신 \\ 금액도 읽는다', async () => {
    const { parseCorporateCardRows } = await import('../../lib/rnd/corporate-card.js');
    const parsed = parseCorporateCardRows(
      ['No', '이용일자', '가맹점명', '이용금액'],
      [
        { No: '1', 이용일자: '2026-12-01', 가맹점명: '마트', 이용금액: '\\12,000' },
        { No: '합계', 이용일자: '', 가맹점명: '', 이용금액: '12,000' },
      ]
    );
    expect(parsed.columns.usedAt).toBe('이용일자');
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0]).toMatchObject({ usedAt: '2026-12-01', amount: 12000 });
  });

  test('법인카드: 적요·계정을 채운 뒤 다시 올려도 같은 행으로 본다', async () => {
    const { planCorporateCardImport } = await import('../../lib/rnd/corporate-card.js');
    const existing = [{ usedAt: '2026-12-01', vendor: '마트', amount: 12000, vat: 0, memo: '' }];
    const incoming = [
      {
        usedAt: '2026-12-01',
        vendor: '마트',
        amount: 12000,
        vat: 0,
        memo: '시식',
        category: '개발비',
      },
    ];
    expect(planCorporateCardImport(existing, incoming)).toMatchObject({ skipped: 1 });
  });

  test('판매가 업로드: 같은 메뉴코드 두 줄·음수 판매가는 오류로 막는다', async () => {
    const { parseMenuPriceRows } = await import('../../lib/cost/menu-price/parse.js');
    const result = parseMenuPriceRows(
      ['메뉴코드', '분류', '메뉴명', '판매가'],
      [
        { 메뉴코드: 'A-1', 분류: '사이드', 메뉴명: '가', 판매가: '1000' },
        { 메뉴코드: 'A-1', 분류: '사이드', 메뉴명: '나', 판매가: '2000' },
        { 메뉴코드: 'A-2', 분류: '사이드', 메뉴명: '다', 판매가: '-500' },
      ]
    );
    expect(result.success).toHaveLength(1);
    expect(result.failed.map(f => f.reason)).toEqual([
      '메뉴코드 중복 (1행과 같음)',
      '판매가가 0보다 작음',
    ]);
  });

  test('인쇄 창 자동 인쇄 스크립트는 실제 </script>로 닫힌다', async () => {
    const { buildAutoPrintScript } = await import('../../lib/print/window-print.js');
    expect(buildAutoPrintScript()).toMatch(/<\/script>$/);
    expect(buildAutoPrintScript({ waitForImages: true })).toMatch(/<\/script>$/);
  });

  test('출고표: 현재 단가가 없는 제품은 0원이 아니라 빈칸', async () => {
    const { getShipmentRowValues } =
      await import('../../components/jette/shipment-table/shipmentTableUtils.js');
    expect(getShipmentRowValues({ productCode: 'P1', priceWithTax: null }).priceWithTax).toBeNull();
  });

  test('구조: 판매가 업로드는 단종 메뉴 가격을 지우지 않고, 식자재 키 변경은 참조를 옮긴다', () => {
    expect(read('lib/menu-master/index.js')).toContain(
      "if (prev.status === 'discontinued') continue;"
    );
    expect(read('lib/menu-master/index.js')).toContain(
      'syncMenuPriceToTrend(previousPrice, record)'
    );
    expect(read('lib/ingredient/crud.js')).toContain('planIngredientKeyRelink(');
    expect(read('lib/ingredient/destructive.js')).toContain('codeKey(ingredientPriceKey(target))');
    expect(read('components/cost/ingredient-price/IngredientPriceView.jsx')).toContain(
      'isDeletableIngredientRow(r.meta)'
    );
    expect(read('hooks/useKanbanBoard.js')).toContain('card?._kanbanGroupIds');
    expect(read('hooks/useNutritionBaseEditor.js')).toContain('existingSig');
    expect(read('lib/image/resize.js')).toContain("context.fillStyle = '#fff';");
  });
});
