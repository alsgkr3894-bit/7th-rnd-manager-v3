import { describe, expect, test } from '@jest/globals';
import {
  buildBeverageSheet,
  buildPizzaSheet,
  buildPizzaSliceSheet,
  buildSetHalfSheet,
  buildSideSheet,
  buildToppingSheet,
  parseVolumeMl,
  scaleVal,
} from '../../lib/nutrition/label/build.js';
import { buildPosterPizzaRows, setHalfMissingNotes } from '../../lib/nutrition/label/poster.js';
import { buildNutritionLabelWorkbook } from '../../lib/nutrition/label/export.js';
import { buildNutritionLabelPrintHtml } from '../../lib/nutrition/label/print.js';

const menuAllergenMap = new Map();

describe('nutrition label build helpers', () => {
  test('scaleVal은 100g 기준값을 목표 중량으로 환산한다', () => {
    expect(scaleVal(200, 150)).toBe(300);
    expect(scaleVal('33.33', 150)).toBe(50);
    expect(scaleVal('', 150)).toBe('');
    expect(scaleVal('not-number', 150)).toBe('');
  });

  test('parseVolumeMl은 메뉴명과 코드에서 ml/L 용량을 파싱한다', () => {
    expect(parseVolumeMl('콜라 1.5L', 'D-COLA')).toBe(1500);
    expect(parseVolumeMl('제로콜라 355ml', 'D-ZERO')).toBe(355);
    expect(parseVolumeMl('사이다', 'SPRITE-1.25l')).toBe(1250);
    expect(parseVolumeMl('아이스티', 'D-TEA')).toBeNull();
  });
});

describe('buildPosterPizzaRows', () => {
  test('출력명이 같아도 메뉴코드가 다르면 포스터 행을 병합하지 않는다', () => {
    const rows = buildPosterPizzaRows(
      [
        {
          menuCode: 'P-12PCS',
          menuName: '치킨바샤삭',
          rows: [{ crustLabel: '석쇠', side: 'L', weight: 100, servingLabel: '1조각' }],
        },
        {
          menuCode: 'P-6PCS',
          menuName: '치킨바샤삭',
          rows: [{ crustLabel: '석쇠', side: 'L', weight: 80, servingLabel: '1조각' }],
        },
      ],
      []
    );

    expect(rows).toHaveLength(2);
    expect(rows.map(row => row.menuCode)).toEqual(['P-12PCS', 'P-6PCS']);
    expect(rows.map(row => row.sides.L.weight)).toEqual([100, 80]);
  });

  test('총조각중량은 시트가 계산한 실제 한판중량을 그대로 쓴다(화면=엑셀 일치)', () => {
    // 한판 1170g, 8조각 → 1회중량 146(146.25 반올림). 역산하면 1168로 어긋나므로
    // 시트의 totalWeight(1170)를 우선 사용해야 화면 표와 엑셀이 같은 값이 된다.
    const sheet = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-1170', menuName: '검증피자', category: '피자' }],
      rawMap: {
        'P-1170__석쇠L': { weight: 1170, kcal: 200, sugar: 8, protein: 16, satFat: 4, sodium: 300 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap: new Map(),
      sliceCounts: { 'P-1170': { L: 8 } },
    });
    const screenTotal = sheet[0].rows.find(
      r => r.crustLabel === '석쇠' && r.side === 'L'
    ).totalWeight;
    const excelRows = buildPosterPizzaRows(sheet);
    const excelTotal = excelRows.find(r => r.crustLabel === '석쇠').sides.L.totalWeight;

    expect(screenTotal).toBe(1170);
    expect(excelTotal).toBe(1170);
    expect(excelTotal).toBe(screenTotal);
  });

  test('totalWeight가 없는 행은 기존처럼 1회중량×조각수로 역산한다(하위호환)', () => {
    const rows = buildPosterPizzaRows([
      {
        menuCode: 'P-NOTOTAL',
        menuName: '중량없는피자',
        rows: [{ crustLabel: '석쇠', side: 'L', weight: 112, slice: 8, servingLabel: '1조각' }],
      },
    ]);
    expect(rows[0].sides.L.totalWeight).toBe(896);
  });
});

describe('buildPizzaSliceSheet', () => {
  test('1조각 중량이 100g을 넘으면 1회제공량을 1조각으로 만든다', () => {
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-001', menuName: '테스트 피자', category: '피자' }],
      rawMap: {
        'P-001__석쇠L': { weight: 1000, kcal: 200, sugar: 8, protein: 16, satFat: 4, sodium: 320 },
        'P-001__석쇠R': { weight: 640, kcal: 180, sugar: 8, protein: 18, satFat: 3, sodium: 280 },
        'P-001__씬바사삭L': {
          weight: 720,
          kcal: 160,
          sugar: 6,
          protein: 16,
          satFat: 2,
          sodium: 240,
        },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-001': { L: 8, R: 8 } },
    });

    expect(rows).toHaveLength(1);
    expect(rows[0].rows.some(row => row.crustLabel === '씬바샤삭' && row.side === 'R')).toBe(false);
    expect(rows[0].rows[0]).toMatchObject({
      crustLabel: '석쇠',
      side: 'L',
      slice: 8,
      servingLabel: '1조각',
      totalWeight: 1000,
      weight: 125,
      kcal: 250,
      sugar: 10,
      protein: 20,
      fat: 5,
      sodium: 400,
      servingTrace: expect.objectContaining({
        status: 'ok',
        totalWeight: 1000,
        sliceCount: 8,
        perSliceWeight: 125,
        servingSlices: 1,
      }),
    });
  });

  test('1조각 중량이 정확히 100g이면 1조각으로 만든다', () => {
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-100', menuName: '경계값 피자', category: '피자' }],
      rawMap: {
        'P-100__석쇠L': { weight: 800, kcal: 100, sugar: 1, protein: 2, satFat: 1, sodium: 50 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-100': { L: 8 } },
    });

    expect(rows[0].rows[0]).toMatchObject({
      servingLabel: '1조각',
      weight: 100,
      kcal: 100,
      servingTrace: expect.objectContaining({ perSliceWeight: 100, servingSlices: 1 }),
    });
  });

  test('1조각 중량이 100g 이하이고 2조각 중량도 100g 밑이면 3조각으로 만든다', () => {
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-LOW', menuName: '저중량 피자', category: '피자' }],
      rawMap: {
        'P-LOW__석쇠L': { weight: 320, kcal: 200, sugar: 10, protein: 20, satFat: 5, sodium: 200 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-LOW': { L: 8 } },
    });

    expect(rows[0].rows[0]).toMatchObject({
      servingLabel: '3조각',
      totalWeight: 320,
      weight: 120,
      kcal: 240,
      sugar: 12,
      protein: 24,
      fat: 6,
      sodium: 240,
      servingTrace: expect.objectContaining({ perSliceWeight: 40, servingSlices: 3 }),
    });
  });

  test('1조각 중량은 100g 이하이고 2조각 중량은 100g 이상이면 2조각으로 만든다', () => {
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-MID', menuName: '중간중량 피자', category: '피자' }],
      rawMap: {
        'P-MID__석쇠L': { weight: 600, kcal: 200, sugar: 8, protein: 16, satFat: 4, sodium: 200 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-MID': { L: 8 } },
    });

    expect(rows[0].rows[0]).toMatchObject({
      servingLabel: '2조각',
      totalWeight: 600,
      weight: 150,
      kcal: 300,
      sugar: 12,
      protein: 24,
      fat: 6,
      sodium: 300,
      servingTrace: expect.objectContaining({ perSliceWeight: 75, servingSlices: 2 }),
    });
  });

  test('2조각 중량이 정확히 100g이면 3조각이 아니라 2조각으로 만든다 (경계값)', () => {
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-EDGE-100', menuName: '2조각 경계값 피자', category: '피자' }],
      rawMap: {
        'P-EDGE-100__석쇠L': {
          weight: 400,
          kcal: 200,
          sugar: 8,
          protein: 16,
          satFat: 4,
          sodium: 200,
        },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-EDGE-100': { L: 8 } },
    });

    expect(rows[0].rows[0]).toMatchObject({
      servingLabel: '2조각',
      totalWeight: 400,
      weight: 100,
      kcal: 200,
      sugar: 8,
      protein: 16,
      fat: 4,
      sodium: 200,
      servingTrace: expect.objectContaining({ perSliceWeight: 50, servingSlices: 2 }),
    });
  });

  test('중량이 없으면 조각 기준 영양값을 대시로 표시한다', () => {
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-MISSING', menuName: '미입력 피자', category: '피자' }],
      rawMap: { 'P-MISSING__석쇠L': { kcal: 200 } },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: {},
    });

    expect(rows[0].rows[0]).toMatchObject({
      servingLabel: '—',
      totalWeight: '—',
      weight: '—',
      kcal: '—',
      sugar: '—',
      protein: '—',
      fat: '—',
      sodium: '—',
      servingTrace: expect.objectContaining({
        status: 'missing',
        reason: 'missing-weight-or-kcal',
      }),
    });
  });

  test('엣지 조각 기준은 베이스 한판 총량 + 엣지 절대 총량을 합산해 조각수로 나눈다', () => {
    // 실제 신고 시나리오: 한판 1000g(100g당 200kcal → 총 2000kcal) + 치즈링 170g/총 459kcal.
    // 정답은 (2000+459) ÷ 8조각 = 307kcal. 과거 밀도 합산 방식이면 687kcal로 부풀려졌다.
    const rows = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-EDGE-W', menuName: '엣지 중량 피자', category: '피자' }],
      rawMap: {
        'P-EDGE-W__석쇠L': {
          weight: 1000,
          kcal: 200,
          sugar: 8,
          protein: 16,
          satFat: 4,
          sodium: 320,
        },
      },
      edgeMap: {
        치즈크러스트L: {
          weight: 170,
          kcal: 459,
          sugar: 2,
          protein: 29,
          satFat: 22,
          sodium: 1559,
        },
      },
      masterByCode: {},
      menuAllergenMap,
      edgeAllergenMap: new Map(),
      sliceCounts: { 'P-EDGE-W': { L: 8 } },
    });

    const edgeRow = rows[0].rows.find(row => row.crustLabel === '치즈크러스트' && row.side === 'L');
    expect(edgeRow).toMatchObject({
      servingLabel: '1조각',
      totalWeight: 1170,
      weight: 146,
      kcal: 307,
      sugar: 10,
      protein: 24,
      fat: 8,
      sodium: 595,
      servingTrace: expect.objectContaining({
        totalWeight: 1170,
        sliceCount: 8,
        perSliceWeight: 146,
        servingSlices: 1,
      }),
    });
  });
});

describe('buildPizzaSheet', () => {
  test('엣지 영양성분은 베이스 한판 총량에 엣지 절대 총량을 합산해 150g 기준으로 환산하고 씬바샤삭은 별도 입력값을 쓴다', () => {
    const rows = buildPizzaSheet({
      menus: [{ menuCode: 'P-NUTRI-EDGE', menuName: '엣지 영양 피자', category: '피자' }],
      rawMap: {
        'P-NUTRI-EDGE__석쇠L': {
          weight: 800,
          kcal: 200,
          sugar: 10,
          protein: 20,
          satFat: 5,
          sodium: 300,
        },
        'P-NUTRI-EDGE__석쇠R': {
          weight: 600,
          kcal: 180,
          sugar: 8,
          protein: 18,
          satFat: 4,
          sodium: 250,
        },
        'P-NUTRI-EDGE__씬바사삭L': {
          weight: 700,
          kcal: 160,
          sugar: 6,
          protein: 16,
          satFat: 3,
          sodium: 220,
        },
      },
      edgeMap: {
        치즈크러스트L: { weight: 100, kcal: 20, sugar: 2, protein: 3, satFat: 1, sodium: 40 },
        골드스윗R: { weight: 50, kcal: 30, sugar: 5, protein: 1, satFat: 2, sodium: 30 },
        골드스윗L: { kcal: 30, sugar: 5, protein: 1, satFat: 2, sodium: 30 },
      },
      masterByCode: {},
      menuAllergenMap,
      edgeAllergenMap: new Map(),
    });

    const sheetRows = rows[0].rows;
    expect(sheetRows.find(row => row.crustLabel === '석쇠' && row.side === 'L')).toMatchObject({
      weight: 150,
      kcal: 300,
      sugar: 15,
      protein: 30,
      fat: 8,
      sodium: 450,
    });
    // 치즈크러스트L: 엣지 절대 총량(kcal 20 등)이 한판 총량(1600kcal 등)에 더해진 뒤 합산 중량 900g 기준 150g 환산.
    // kcal (1600+20)/900×150 = 270, 당 82/900×150 = 13.7, 단백질 163 → 27.2, 포화지방 41 → 6.8, 나트륨 2440 → 406.7
    expect(
      sheetRows.find(row => row.crustLabel === '치즈크러스트' && row.side === 'L')
    ).toMatchObject({
      weight: 150,
      kcal: 270,
      sugar: 14,
      protein: 27,
      fat: 7,
      sodium: 407,
    });
    // 골드스윗R: 합산 중량 650g — kcal 1110 → 256.2, 당 53 → 12.2, 단백질 109 → 25.2, 포화지방 26 → 6, 나트륨 1530 → 353.1
    expect(sheetRows.find(row => row.crustLabel === '골드스윗' && row.side === 'R')).toMatchObject({
      weight: 150,
      kcal: 256,
      sugar: 12,
      protein: 25,
      fat: 6,
      sodium: 353,
    });
    // 엣지 중량이 없으면 0g으로 계산하지 않고, 빈칸으로 사라지지 않게 "계산 불가 — 엣지 중량 미입력"으로 드러낸다
    expect(sheetRows.find(row => row.crustLabel === '골드스윗' && row.side === 'L')).toMatchObject({
      kcal: '계산 불가',
      sugar: '계산 불가',
      protein: '계산 불가',
      fat: '계산 불가',
      sodium: '계산 불가',
      missingNote: '엣지 중량 미입력',
    });
    expect(sheetRows.find(row => row.crustLabel === '씬바샤삭' && row.side === 'L')).toMatchObject({
      weight: 150,
      kcal: 240,
      sugar: 9,
      protein: 24,
      fat: 5,
      sodium: 330,
    });
  });

  test('엣지 행은 메뉴 기본 알레르기에 해당 엣지 알레르기를 합산한다', () => {
    const rows = buildPizzaSheet({
      menus: [{ menuCode: 'P-EDGE', menuName: '엣지 피자', category: '피자' }],
      rawMap: {
        'P-EDGE__석쇠L': { weight: 800, kcal: 200 },
      },
      edgeMap: {
        치즈크러스트L: { kcal: 10 },
      },
      masterByCode: {},
      menuAllergenMap: new Map([['P-EDGE', new Set(['AL02'])]]),
      edgeAllergenMap: new Map([['치즈크러스트L', new Set(['AL01'])]]),
    });

    const edgeRow = rows[0].rows.find(row => row.crustLabel === '치즈크러스트' && row.side === 'L');
    expect(edgeRow.allergen).toBe('우유, 계란');
  });

  test('메뉴별 엣지 알레르기 예외: 고르곤졸라는 씬도우로 바뀌면 대두가 빠지고, 다른 메뉴/석쇠는 그대로 유지된다', () => {
    // 대두(AL05)가 기본 레시피(menuAllergenMap)에서 온 알레르기라 도우 종류와 무관하게
    // 모든 크러스트에 그대로 합산되는 게 기본 동작 — 고르곤졸라만 예외로 씬도우에서 뺀다.
    const menuAllergenMapWithSoy = new Map([
      ['P-GORGONZOLA', new Set(['AL05', 'AL06'])],
      ['P-OTHER', new Set(['AL05', 'AL06'])],
    ]);

    const rows = buildPizzaSheet({
      menus: [
        { menuCode: 'P-GORGONZOLA', menuName: '고르곤졸라 피자', category: '피자' },
        { menuCode: 'P-OTHER', menuName: '테스트 피자', category: '피자' },
      ],
      rawMap: {
        'P-GORGONZOLA__석쇠L': { weight: 150, kcal: 200 },
        'P-GORGONZOLA__씬바사삭L': { weight: 150, kcal: 180 },
        'P-OTHER__석쇠L': { weight: 150, kcal: 200 },
        'P-OTHER__씬바사삭L': { weight: 150, kcal: 180 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap: menuAllergenMapWithSoy,
      edgeAllergenMap: new Map(),
    });

    const gorgonzolaRows = rows.find(r => r.menuCode === 'P-GORGONZOLA').rows;
    const otherRows = rows.find(r => r.menuCode === 'P-OTHER').rows;

    expect(gorgonzolaRows.find(r => r.crustLabel === '석쇠' && r.side === 'L').allergen).toBe(
      '밀, 대두'
    );
    expect(gorgonzolaRows.find(r => r.crustLabel === '씬바샤삭').allergen).toBe('밀');
    // 다른 메뉴는 씬바샤삭이어도 대두가 그대로 유지된다 (메뉴 스코프 확인 — 전역 규칙 아님)
    expect(otherRows.find(r => r.crustLabel === '씬바샤삭').allergen).toBe('밀, 대두');
  });

  test('출력 포화지방 컬럼은 satFat만 쓰고, 없으면 조지방(fat)으로 대체하지 않고 빈값으로 둔다', () => {
    const rows = buildPizzaSheet({
      menus: [{ menuCode: 'P-SAT', menuName: '포화지방 피자', category: '피자' }],
      rawMap: {
        'P-SAT__석쇠L': {
          weight: 100,
          kcal: 100,
          sugar: 1,
          protein: 2,
          fat: 99,
          satFat: 3,
          sodium: 10,
        },
        'P-SAT__석쇠R': {
          weight: 100,
          kcal: 90,
          sugar: 1,
          protein: 2,
          fat: 4,
          sodium: 10,
        },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      edgeAllergenMap: new Map(),
    });

    const sheetRows = rows[0].rows;
    expect(sheetRows.find(row => row.crustLabel === '석쇠' && row.side === 'L').fat).toBe(5);
    // R은 satFat 미입력 — 조지방 4g(150g 환산 6)을 포화지방으로 찍으면 안 된다
    expect(sheetRows.find(row => row.crustLabel === '석쇠' && row.side === 'R').fat).toBe('');
  });

  test('1인피자는 피자 시트 맨 아래에 배치한다', () => {
    const rows = buildPizzaSheet({
      menus: [
        { menuCode: 'P-ONE-001', menuName: '더블치즈 (1인용)', category: '피자' },
        { menuCode: 'P-001', menuName: '테스트 피자', category: '피자' },
      ],
      rawMap: {},
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
    });

    expect(rows.map(row => row.menuCode)).toEqual(['P-001', 'P-ONE-001']);
    expect(rows[1].rows).toHaveLength(1);
    // 1인용피자는 전용 크러스트 라벨로 출력된다(일반 씬바샤삭과 분리).
    expect(rows[1].rows[0]).toMatchObject({ crustLabel: '1인용피자', side: 'L' });
  });
});

describe('buildSetHalfSheet', () => {
  // 엣지 열량 0 — 엣지 후보 총열량이 베이스와 같아 기대값 계산을 단순하게 한다
  const zeroEdges = {
    치즈크러스트L: { weight: 1, kcal: 0 },
    치즈크러스트R: { weight: 1, kcal: 0 },
    골드스윗L: { weight: 1, kcal: 0 },
    골드스윗R: { weight: 1, kcal: 0 },
  };
  // 2026-09-22: 1회 중량은 계산 범위 대신 매장 표기 기준 299g 고정(세트박스·하프앤하프 공통)
  test('세트박스·하프앤하프 행의 1회 중량은 299g으로 고정하고 열량은 구성 전체 기준이다', () => {
    const rows = buildSetHalfSheet({
      menus: [
        { menuCode: 'P-A', menuName: '가 피자', category: '피자' },
        { menuCode: 'P-B', menuName: '나 피자', category: '피자' },
        { menuCode: 'S-1', menuName: '사이드', category: '사이드' },
      ],
      rawMap: {
        'P-A__석쇠L': { weight: 100, kcal: 100 },
        'P-B__석쇠L': { weight: 120, kcal: 200 },
        'P-A__씬바사삭L': { weight: 100, kcal: 100 },
        'P-B__씬바사삭L': { weight: 120, kcal: 200 },
        'S-1__단품': { weight: 80, kcal: 10 },
      },
      edgeMap: {
        치즈크러스트L: { weight: 20, kcal: 50 },
        골드스윗L: { weight: 10, kcal: 20 },
      },
      // L 사이즈만 판매하는 피자 — R 값은 필요 없다
      masterByCode: { 'P-A-L': {}, 'P-B-L': {} },
      menuAllergenMap,
      setComps: [
        {
          kind: 'set',
          setName: '테스트',
          setSide: 'L',
          slots: [{ label: '사이드', menuCodes: ['S-1'] }],
        },
      ],
    });

    // max = 나 피자 총 240kcal + 치즈크러스트 절대 총량 50kcal + 사이드 8kcal = 298
    expect(rows.find(row => row.kind === 'set')).toMatchObject({
      menuName: '테스트 L세트',
      weight: 299,
      minKcal: 108,
      maxKcal: 298,
    });
    expect(rows.find(row => row.kind === 'half' && row.side === 'L')).toMatchObject({
      weight: 299,
    });
    // 구성에 따라 달라지는 알레르기는 빈칸 대신 안내 문구를 넣는다.
    expect(rows.map(row => row.allergen)).toEqual(rows.map(() => '개별 메뉴 표시 참조'));
  });

  test('하프앤하프 행은 피자가 1종뿐이면 조합이 없어 열량을 — 로 둔다', () => {
    const rows = buildSetHalfSheet({
      menus: [{ menuCode: 'P-A', menuName: '가 피자', category: '피자' }],
      rawMap: {
        'P-A__석쇠L': { weight: 100, kcal: 100 },
        'P-A__석쇠R': { weight: 100, kcal: 90 },
        'P-A__씬바사삭L': { weight: 100, kcal: 80 },
      },
      edgeMap: zeroEdges,
      masterByCode: {},
      menuAllergenMap,
      setComps: [],
    });
    expect(rows.filter(row => row.kind === 'half')).toEqual([
      expect.objectContaining({ side: 'L', minKcal: '—', maxKcal: '—' }),
      expect.objectContaining({ side: 'R', minKcal: '—', maxKcal: '—' }),
    ]);
  });

  test('영양값이 빠진 피자가 있으면 하프앤하프·세트박스 행은 계산 불가와 누락 목록을 갖는다', () => {
    const rows = buildSetHalfSheet({
      menus: [
        { menuCode: 'P-A', menuName: '가 피자', category: '피자' },
        { menuCode: 'P-B', menuName: '나 피자', category: '피자' },
      ],
      rawMap: {
        'P-A__석쇠L': { weight: 100, kcal: 100 },
        'P-A__석쇠R': { weight: 100, kcal: 90 },
        'P-A__씬바사삭L': { weight: 100, kcal: 80 },
        'P-B__석쇠L': { weight: 100, kcal: 200 },
        'P-B__씬바사삭L': { weight: 100, kcal: 160 },
      },
      edgeMap: zeroEdges,
      masterByCode: {},
      menuAllergenMap,
      setComps: [
        { kind: 'set', setName: '테스트', setSide: 'L', slots: [] },
        { kind: 'set', setName: '테스트', setSide: 'R', slots: [] },
      ],
    });
    const byName = Object.fromEntries(rows.map(row => [row.menuName, row]));
    // L은 누락 없음: 반반 (가 100 + 나 200)/2 = 150 (엣지 0kcal이라 모든 크러스트 같음, 씬 (80+160)/2 = 120)
    expect(byName['하프앤하프 L']).toMatchObject({ minKcal: 120, maxKcal: 150 });
    expect(byName['하프앤하프 L'].missingNote).toBeUndefined();
    expect(byName['하프앤하프 R']).toMatchObject({
      minKcal: '계산 불가',
      maxKcal: '계산 불가',
      missingNote: '나 피자(석쇠R·치즈크러스트R·골드스윗R)',
    });
    expect(byName['테스트 L세트']).toMatchObject({ minKcal: 80, maxKcal: 200 });
    expect(byName['테스트 R세트']).toMatchObject({ minKcal: '계산 불가', maxKcal: '계산 불가' });
    expect(setHalfMissingNotes(rows)).toEqual([
      '※ 하프앤하프 R 계산 불가 — 누락: 나 피자(석쇠R·치즈크러스트R·골드스윗R)',
      '※ 테스트 R세트 계산 불가 — 누락: 나 피자(석쇠R·치즈크러스트R·골드스윗R)',
    ]);

    // 엑셀·인쇄(PDF)에도 같은 누락 안내가 들어간다
    const workbook = buildNutritionLabelWorkbook({ setHalfSheet: rows });
    const cells = workbook.rows.flat().map(String);
    expect(cells).toContain('계산 불가');
    expect(cells).toContain(
      '※ 하프앤하프 R 계산 불가 — 누락: 나 피자(석쇠R·치즈크러스트R·골드스윗R)'
    );
    // 고객용 포스터 인쇄에는 누락 목록·"계산 불가" 문구를 싣지 않는다(셀은 "—")
    const html = buildNutritionLabelPrintHtml({ setHalfSheet: rows });
    expect(html).not.toContain('누락:');
    expect(html).not.toContain('계산 불가');
    expect(html).not.toContain('poster-missing-note');
  });

  test('setOrder(카테고리 전용 순서)로 여러 세트박스의 출력 순서를 바꿀 수 있다', () => {
    const commonArgs = {
      menus: [],
      rawMap: {},
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      setComps: [
        { kind: 'set', setName: '가나다세트', setSide: 'L', slots: [] },
        { kind: 'set', setName: '가나다세트', setSide: 'R', slots: [] },
        { kind: 'set', setName: '기본세트', setSide: 'L', slots: [] },
        { kind: 'set', setName: '기본세트', setSide: 'R', slots: [] },
      ],
    };

    const defaultRows = buildSetHalfSheet(commonArgs);
    // 저장된 순서가 없으면 setComps 배열 순서(가나다세트 먼저) 그대로.
    expect(defaultRows.filter(r => r.kind === 'set').map(r => r.menuName)).toEqual([
      '가나다세트 L세트',
      '가나다세트 R세트',
      '기본세트 L세트',
      '기본세트 R세트',
    ]);

    const orderedRows = buildSetHalfSheet({ ...commonArgs, setOrder: ['기본세트', '가나다세트'] });
    expect(orderedRows.filter(r => r.kind === 'set').map(r => r.menuName)).toEqual([
      '기본세트 L세트',
      '기본세트 R세트',
      '가나다세트 L세트',
      '가나다세트 R세트',
    ]);
  });

  test('하프앤하프 후보에서 1인용 피자는 제외한다(한 사람 몫 완제품이라 반반 결합 대상 아님)', () => {
    const rows = buildSetHalfSheet({
      menus: [
        { menuCode: 'P-REG', menuName: '일반 피자', category: '피자' },
        { menuCode: 'P-REG2', menuName: '일반 피자2', category: '피자' },
        { menuCode: 'P-ONE-001', menuName: '1인용 테스트피자', category: '1인피자' },
      ],
      rawMap: {
        // 일반 피자: 총 600kcal (200kcal/100g × 300g) — L/R 동일하게 입력
        'P-REG__석쇠L': { weight: 300, kcal: 200 },
        'P-REG__석쇠R': { weight: 300, kcal: 200 },
        // 일반 피자2: 총 900kcal (300kcal/100g × 300g)
        'P-REG2__석쇠L': { weight: 300, kcal: 300 },
        'P-REG2__석쇠R': { weight: 300, kcal: 300 },
        'P-REG__씬바사삭L': { weight: 300, kcal: 200 },
        'P-REG2__씬바사삭L': { weight: 300, kcal: 300 },
        // 1인용 피자: 총 125kcal (50kcal/100g × 250g) — 훨씬 낮아서 포함되면 반반 최저값을 지배함
        'P-ONE-001__석쇠L': { weight: 250, kcal: 50 },
      },
      edgeMap: zeroEdges,
      masterByCode: {},
      menuAllergenMap,
      setComps: [],
    });

    const halfRows = rows.filter(row => row.kind === 'half');
    // 1인용이 제외됐다면 서로 다른 일반 피자 2종 반반 (600 + 900)/2 = 750
    // (포함됐다면 1인용의 나머지 크러스트 값이 없어 계산 불가가 된다)
    expect(halfRows).toEqual([
      expect.objectContaining({ side: 'L', minKcal: 750, maxKcal: 750 }),
      expect.objectContaining({ side: 'R', minKcal: 750, maxKcal: 750 }),
    ]);
  });

  test('세트박스 자동 피자 후보에서도 1인용 피자는 제외한다', () => {
    const rows = buildSetHalfSheet({
      menus: [
        { menuCode: 'P-REG', menuName: '일반 피자', category: '피자' },
        { menuCode: 'P-ONE-001', menuName: '1인용 테스트피자', category: '1인피자' },
      ],
      rawMap: {
        // 일반 피자: 총 600kcal (200kcal/100g × 300g) — L/R 동일
        'P-REG__석쇠L': { weight: 300, kcal: 200 },
        'P-REG__석쇠R': { weight: 300, kcal: 200 },
        'P-REG__씬바사삭L': { weight: 300, kcal: 200 },
        // 1인용 피자: 총 125kcal — 훨씬 낮아서 후보에 남으면 세트박스 최저값을 지배함
        'P-ONE-001__씬바사삭L': { weight: 250, kcal: 50 },
      },
      edgeMap: zeroEdges,
      masterByCode: {},
      menuAllergenMap,
      setComps: [{ kind: 'set', setName: '테스트세트', setSide: 'L', slots: [] }],
    });

    const setRow = rows.find(row => row.kind === 'set');
    // 1인용이 제외됐다면 자동 피자 후보는 일반 피자 1개뿐 → 최저=최고=600.
    expect(setRow).toMatchObject({ menuName: '테스트세트 L세트', minKcal: 600, maxKcal: 600 });
  });

  test('nameOverrides로 세트박스 이름을 바꿀 수 있다', () => {
    const rows = buildSetHalfSheet({
      menus: [],
      rawMap: {},
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      setComps: [{ kind: 'set', setName: '기본세트', setSide: 'L', slots: [] }],
      nameOverrides: { 기본세트: '패밀리박스' },
    });

    expect(rows.find(row => row.kind === 'set')).toMatchObject({ menuName: '패밀리박스 L세트' });
  });
});

describe('buildBeverageSheet', () => {
  test('음료는 저장값(1병/캔 전체)을 그대로 쓰고, 중량이 비면 이름의 용량(ml)만 표시용으로 쓴다', () => {
    // 예전엔 basis 없는 행을 100ml 기준으로 보고 용량으로 다시 곱했다(40kcal → 500kcal).
    const rows = buildBeverageSheet({
      menus: [{ menuCode: 'D-COLA', menuName: '콜라 1.25L', category: '음료' }],
      rawMap: {
        'D-COLA__석쇠L': { kcal: 40, sugar: 9, protein: 0, satFat: 0, sodium: 5 },
      },
      masterByCode: {},
      menuAllergenMap,
    });

    expect(rows).toEqual([
      expect.objectContaining({
        menuCode: 'D-COLA',
        weight: 1250,
        kcal: 40,
        sugar: 9,
        protein: 0,
        fat: 0,
        sodium: 5,
      }),
    ]);
  });

  test('실데이터 회귀: basis 플래그 없이 1회분 총량으로 저장된 1.25L 콜라(550kcal)가 6875kcal로 부풀려지지 않는다', () => {
    const rows = buildBeverageSheet({
      menus: [{ menuCode: 'D-CC-001-1250', menuName: '코카콜라1.25L', category: '음료' }],
      rawMap: {
        'D-CC-001-1250__단품': {
          kcal: '550',
          sugar: '137.5',
          satFat: '0',
          sodium: '37.5',
          weight: '1250',
          protein: '0',
          crustType: '단품',
        },
      },
      masterByCode: {},
      menuAllergenMap,
    });
    expect(rows[0]).toMatchObject({
      weight: 1250,
      kcal: 550,
      sugar: 138,
      protein: 0,
      fat: 0,
      sodium: 38,
    });
  });

  test('음료 포화지방 열은 satFat만 쓰고 조지방(fat)으로 대체하지 않는다', () => {
    const rows = buildBeverageSheet({
      menus: [
        { menuCode: 'D-ZERO', menuName: '제로콜라 500ml', category: '음료' },
        { menuCode: 'D-NOSAT', menuName: '우유 200ml', category: '음료' },
      ],
      rawMap: {
        'D-ZERO__석쇠L': { kcal: 0, sugar: 0, protein: 0, fat: 9, satFat: 0.2, sodium: 1 },
        'D-NOSAT__석쇠L': { kcal: 120, sugar: 9, protein: 6, fat: 7, sodium: 90 },
      },
      masterByCode: {},
      menuAllergenMap,
    });

    expect(rows.find(r => r.menuCode === 'D-ZERO')).toMatchObject({ weight: 500, fat: 0 });
    expect(rows.find(r => r.menuCode === 'D-NOSAT')).toMatchObject({ weight: 200, fat: '—' });
  });

  test('basis=serving 음료(가져오기 입력=1회분 총량)는 용량으로 다시 스케일하지 않고 저장값 그대로 쓴다', () => {
    // 콜라 500ml를 "1회분 총량"으로 입력. 과거엔 volMl(500)로 다시 곱해 5배 부풀려짐(1050).
    const rows = buildBeverageSheet({
      menus: [{ menuCode: 'D-COLA', menuName: '콜라 500ml', category: '음료' }],
      rawMap: {
        'D-COLA__단품': {
          basis: 'serving',
          weight: 500,
          kcal: 210,
          sugar: 53,
          protein: 0,
          satFat: 0,
          sodium: 20,
        },
      },
      masterByCode: { 'D-COLA': { category: '음료' } },
      menuAllergenMap,
    });

    expect(rows[0]).toMatchObject({
      weight: 500,
      kcal: 210,
      sugar: 53,
      sodium: 20,
    });
  });
});

describe('1인용 피자 조각수', () => {
  test('1인용 피자는 6조각 기준이며 한판(6조각) 전체를 1회 제공량으로 표기한다', () => {
    // 1인용은 1인분 제품이라 조각 묶음 규칙을 적용하지 않고 통판 전체가 1회분.
    // 6조각 기준, 300g/100g당 200kcal → 6조각 = 300g / 600kcal.
    const sheet = buildPizzaSliceSheet({
      menus: [
        { menuCode: 'P-ONE-1', menuName: '더블치즈 1인용', category: '피자', personal: true },
      ],
      rawMap: {
        'P-ONE-1__씬바사삭L': {
          weight: 300,
          kcal: 200,
          sugar: 9,
          protein: 12,
          satFat: 6,
          sodium: 300,
        },
      },
      edgeMap: {},
      masterByCode: { 'P-ONE-1': { category: '피자' } },
      menuAllergenMap,
      sliceCounts: {},
    });
    const row = sheet[0].rows[0];
    expect(row).toMatchObject({
      slice: 6,
      servingLabel: '6조각',
      totalWeight: 300,
      weight: 300, // 통판 전체 (factor 6/6=1)
      kcal: 600, // 200 × 300/100
      sodium: 900, // 300 × 300/100
    });
  });

  test('1인용 피자는 전용 슬롯(1인용피자)을 우선 읽는다 — 이관 후 데이터가 조각 표에서 "—"로 비던 회귀', () => {
    const sheet = buildPizzaSliceSheet({
      menus: [
        { menuCode: 'P-ONE-2', menuName: '고르곤졸라 (1인용)', category: '피자', personal: true },
      ],
      rawMap: {
        'P-ONE-2__1인용피자': {
          weight: 186,
          kcal: 366.23,
          sugar: 2.47,
          protein: 16.83,
          satFat: 8.98,
          sodium: 430.05,
        },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: {},
    });
    const row = sheet[0].rows[0];
    expect(row.crustLabel).toBe('1인용피자');
    expect(row).toMatchObject({ slice: 6, servingLabel: '6조각', totalWeight: 186, weight: 186 });
    expect(row.kcal).toBe(Math.round((366.23 * 186) / 100));
    expect(row.fat).toBe(Math.round((8.98 * 186) / 100));
    expect(row.sodium).toBe(Math.round((430.05 * 186) / 100));
  });

  test('일반 피자는 100g 기준 조각 묶음 규칙을 그대로 적용한다(1인용 예외 아님)', () => {
    // 일반 피자 8조각, 320g → 1조각 40g<100 → 2조각도 80g<100 → 3조각.
    const sheet = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-REG', menuName: '일반피자', category: '피자' }],
      rawMap: {
        'P-REG__석쇠L': { weight: 320, kcal: 200, sugar: 8, protein: 16, satFat: 4, sodium: 320 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-REG': { L: 8 } },
    });
    const row = sheet[0].rows.find(r => r.crustLabel === '석쇠' && r.side === 'L');
    expect(row).toMatchObject({ slice: 8, servingLabel: '3조각', totalWeight: 320, weight: 120 });
  });
});

describe('조각 1회분 값 이중 반올림 방지', () => {
  test('100g값×총중량×factor를 마지막에 한 번만 반올림한다', () => {
    // 베이스 120g, 100g당 103kcal, 8조각 → 1조각 15g<100 → 3조각(factor 3/8).
    // 이중반올림: round(round(103×1.2)×0.375)=round(124×0.375)=47
    // 한번반올림(정답): round(103×120/100×0.375)=round(46.35)=46
    const sheet = buildPizzaSliceSheet({
      menus: [{ menuCode: 'P-RND', menuName: '반올림피자', category: '피자' }],
      rawMap: {
        'P-RND__석쇠L': { weight: 120, kcal: 103, sugar: 7, protein: 11, satFat: 5, sodium: 251 },
      },
      edgeMap: {},
      masterByCode: {},
      menuAllergenMap,
      sliceCounts: { 'P-RND': { L: 8 } },
    });
    const row = sheet[0].rows.find(r => r.crustLabel === '석쇠' && r.side === 'L');
    expect(row.servingLabel).toBe('3조각');
    expect(row.kcal).toBe(46); // 47(이중반올림) 아님
  });
});

describe('buildSideSheet', () => {
  test('사이드 메뉴는 단품 슬롯의 영양값을 우선 사용한다', () => {
    const rows = buildSideSheet({
      menus: [{ menuCode: 'S-WING', menuName: '핫윙', category: '사이드' }],
      rawMap: {
        'S-WING__단품': {
          basis: 'serving',
          weight: 120,
          kcal: 250,
          sugar: 1,
          protein: 12,
          satFat: 8,
          sodium: 500,
        },
        'S-WING__석쇠L': {
          basis: 'serving',
          weight: 1,
          kcal: 1,
        },
      },
      masterByCode: {},
      menuAllergenMap,
    });

    expect(rows[0]).toMatchObject({
      menuCode: 'S-WING',
      weight: 120,
      kcal: 250,
      protein: 12,
      fat: 8,
      sodium: 500,
    });
  });

  test('사이드 단품 출력은 satFat이 있으면 포화지방 컬럼에 사용한다', () => {
    const rows = buildSideSheet({
      menus: [{ menuCode: 'S-SAT', menuName: '포화지방 사이드', category: '사이드' }],
      rawMap: {
        'S-SAT__단품': {
          basis: 'serving',
          weight: 120,
          kcal: 250,
          sugar: 1,
          protein: 12,
          fat: 99,
          satFat: 2.4,
          sodium: 500,
        },
      },
      masterByCode: {},
      menuAllergenMap,
    });

    expect(rows[0].fat).toBe(2);
  });
});

describe('buildToppingSheet', () => {
  test('추가토핑 마스터 입력값과 식자재 알레르기를 표출력 행으로 만든다', () => {
    const rows = buildToppingSheet({
      menus: [],
      rawMap: {},
      masterByCode: {},
      menuAllergenMap,
      toppings: [
        {
          toppingCode: 'TOP-PEP',
          toppingName: '페퍼로니 추가',
          productCode: 'P001',
          ingredientName: '페퍼로니',
          weight: 30,
          kcal: 55.4,
          sugar: 1.2,
          protein: 3.6,
          satFat: 0.4,
          sodium: 120.2,
        },
      ],
      toppingAllergenMap: new Map([['TOP-PEP', new Set(['AL06'])]]),
    });

    expect(rows).toEqual([
      expect.objectContaining({
        menuCode: 'TOP-PEP',
        menuName: '페퍼로니 추가',
        productCode: 'P001',
        ingredientName: '페퍼로니',
        weight: 30,
        kcal: 55,
        sugar: 1,
        protein: 4,
        fat: 0,
        sodium: 120,
        allergen: '밀',
      }),
    ]);
  });

  test('추가토핑 마스터와 기존 메뉴마스터 추가토핑을 함께 유지한다', () => {
    const rows = buildToppingSheet({
      menus: [{ menuCode: 'LEGACY-TOP', menuName: '기존 토핑', category: '추가토핑' }],
      rawMap: {
        'LEGACY-TOP__석쇠L': {
          basis: 'serving',
          weight: 20,
          kcal: 40,
          sugar: 1,
          protein: 2,
          satFat: 0,
          sodium: 30,
        },
      },
      masterByCode: {},
      menuAllergenMap: new Map([['LEGACY-TOP', new Set(['AL02'])]]),
      toppings: [{ toppingCode: 'TOP-NEW', toppingName: '신규 토핑', kcal: 10 }],
      toppingAllergenMap: new Map(),
    });

    expect(rows.map(row => row.menuName)).toEqual(['신규 토핑', '기존 토핑']);
    expect(rows[1].allergen).toBe('우유');
  });

  test('표 출력은 추가토핑에 연결된 메뉴마스터 레시피 알레르기를 합친다', () => {
    const rows = buildToppingSheet({
      menus: [],
      rawMap: {},
      masterByCode: {},
      menuAllergenMap: new Map([['T-MENU-001', new Set(['AL10', 'AL05'])]]),
      toppings: [
        {
          toppingCode: 'TOP-PEP',
          menuCode: 'T-MENU-001',
          toppingName: '페퍼로니 추가',
        },
      ],
      toppingAllergenMap: new Map([['TOP-PEP', new Set(['AL06'])]]),
    });

    expect(rows[0].allergen).toBe('밀, 대두, 돼지고기');
  });

  test('메뉴코드 연결이 없어도 추가토핑 이름으로 레시피 알레르기를 찾는다', () => {
    const rows = buildToppingSheet({
      menus: [{ menuCode: 'T-MENU-002', menuName: '베이컨 추가', category: '추가토핑' }],
      rawMap: {
        'T-MENU-002__석쇠L': { basis: 'serving', weight: 20 },
      },
      masterByCode: {
        'T-MENU-002': {
          menuCode: 'T-MENU-002',
          menuName: '베이컨 추가',
          category: '추가토핑',
        },
      },
      menuAllergenMap: new Map([['T-MENU-002', new Set(['AL10'])]]),
      toppings: [{ toppingCode: 'TOP-BACON', toppingName: '베이컨 추가' }],
      toppingAllergenMap: new Map(),
    });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      menuCode: 'TOP-BACON',
      linkedMenuCode: 'T-MENU-002',
      allergen: '돼지고기',
    });
  });

  test('추가토핑 출력도 satFat을 포화지방 컬럼에 우선 사용한다', () => {
    const rows = buildToppingSheet({
      menus: [],
      rawMap: {},
      masterByCode: {},
      menuAllergenMap,
      toppings: [
        {
          toppingCode: 'TOP-SAT',
          toppingName: '포화지방 토핑',
          weight: 30,
          kcal: 20,
          sugar: 0,
          protein: 1,
          fat: 9,
          satFat: 1.6,
          sodium: 5,
        },
      ],
      toppingAllergenMap: new Map(),
    });

    expect(rows[0].fat).toBe(2);
  });

  test('toppingOrder(카테고리 전용 순서)가 있으면 displayOrder보다 우선한다', () => {
    const rows = buildToppingSheet({
      menus: [],
      rawMap: {},
      masterByCode: {},
      menuAllergenMap,
      toppings: [
        { toppingCode: 'TOP-A', toppingName: 'A토핑', displayOrder: 1 },
        { toppingCode: 'TOP-B', toppingName: 'B토핑', displayOrder: 2 },
      ],
      toppingAllergenMap: new Map(),
      toppingOrder: ['TOP-B', 'TOP-A'], // displayOrder와 반대 순서로 저장된 사용자 지정 순서
    });

    expect(rows.map(row => row.menuCode)).toEqual(['TOP-B', 'TOP-A']);
  });

  test('nameOverrides로 추가토핑 출력명을 바꿀 수 있다(원래 이름은 originalMenuName에 보존)', () => {
    const rows = buildToppingSheet({
      menus: [],
      rawMap: {},
      masterByCode: {},
      menuAllergenMap,
      toppings: [{ toppingCode: 'TOP-A', toppingName: '원래이름' }],
      toppingAllergenMap: new Map(),
      nameOverrides: { 'TOP-A': '바뀐이름' },
    });

    expect(rows[0]).toMatchObject({ menuName: '바뀐이름', originalMenuName: '원래이름' });
  });
});
