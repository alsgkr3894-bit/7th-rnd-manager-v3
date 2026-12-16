import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import XLSX from 'xlsx';
import XLSX_STYLED from 'xlsx-js-style';

const writes = [];
const outputDir = mkdtempSync(join(tmpdir(), 'output-artifacts-'));
const xlsxMock = {
  ...XLSX,
  utils: XLSX.utils,
  writeFile: jest.fn((workbook, fileName) => {
    const safeName = String(fileName || 'export.xlsx').replace(/[^\w가-힣 ._-]+/g, '_');
    const outputPath = join(outputDir, safeName);
    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    writeFileSync(outputPath, buffer);
    writes.push({ workbook, fileName, outputPath });
  }),
};

// 테두리 등 셀 스타일을 실제로 쓰는 writer(xlsx-js-style) — 원산지 출력이 쓴다.
const xlsxStyledMock = {
  ...XLSX_STYLED,
  utils: XLSX_STYLED.utils,
  writeFile: jest.fn((workbook, fileName) => {
    const safeName = String(fileName || 'export.xlsx').replace(/[^\w가-힣 ._-]+/g, '_');
    const outputPath = join(outputDir, safeName);
    writeFileSync(outputPath, XLSX_STYLED.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
    writes.push({ workbook, fileName, outputPath });
  }),
};

jest.unstable_mockModule('@/lib/excel', () => ({
  loadXlsx: jest.fn(async () => xlsxMock),
  loadXlsxStyled: jest.fn(async () => xlsxStyledMock),
}));

jest.unstable_mockModule('@/lib/active-brand', () => ({
  getActiveBrand: () => ({ id: 'test', name: '테스트브랜드' }),
  getActiveBrandId: () => 'test',
}));

const { exportOriginToExcel } = await import('@/lib/nutrition/origin/export.js');
const { exportNutritionLabelToExcel } = await import('@/lib/nutrition/label/export.js');
const { exportSingleMonthXlsx } = await import('@/lib/sales/export-xlsx.js');
const { exportCostXlsx } = await import('@/lib/report/export-cost-xlsx.js');
const { exportPriceReportXlsx } = await import('@/lib/report/price-export.js');
const { exportShipmentReportXlsx } = await import('@/lib/report/shipment-export.js');
const { exportReportListToExcel } = await import('@/lib/report/report-list-utils.js');
const { exportSalesReportWorkbook } = await import('@/lib/report/sales-export.js');

// xlsx = zip. 라이브러리 없이 로컬 파일 헤더를 따라가며 원하는 항목 하나만 inflate한다.
async function readZipEntry(path, entryName) {
  const { readFileSync } = await import('node:fs');
  const { inflateRawSync } = await import('node:zlib');
  const buf = readFileSync(path);
  let offset = 0;
  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const method = buf.readUInt16LE(offset + 8);
    const compressedSize = buf.readUInt32LE(offset + 18);
    const nameLength = buf.readUInt16LE(offset + 26);
    const extraLength = buf.readUInt16LE(offset + 28);
    const name = buf.toString('utf8', offset + 30, offset + 30 + nameLength);
    const dataStart = offset + 30 + nameLength + extraLength;
    const data = buf.subarray(dataStart, dataStart + compressedSize);
    if (name === entryName) {
      return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    offset = dataStart + compressedSize;
  }
  throw new Error(`${entryName} not found in ${path}`);
}

function lastWrite() {
  return writes[writes.length - 1];
}

function rowsOf(workbook, sheetName) {
  return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1 });
}

function savedWorkbook(write = lastWrite()) {
  return XLSX.readFile(write.outputPath);
}

afterAll(() => {
  rmSync(outputDir, { recursive: true, force: true });
});

describe('출력 artifact builder 실제 workbook 검증', () => {
  beforeEach(() => {
    writes.length = 0;
    xlsxMock.writeFile.mockClear();
  });

  test('원산지 XLSX는 4개 출력 시트와 브랜드/날짜 파일명을 만든다', async () => {
    await exportOriginToExcel(
      {
        sheet1: [{ displayName: '=돼지고기', originCountry: '+국내산', menus: ['페퍼로니피자'] }],
        sheet2: [{ ingredientName: '치즈', itemText: '치즈', originText: '미국산' }],
        sheet3: [{ group: '피자', menuName: '페퍼로니피자', parts: ['치즈(미국산)'] }],
        sheet4: [
          { names: '도우', breakdown: '밀 : 미국산, 캐나다산 섞음', pizzaCommon: true },
          { names: '치즈', breakdown: '치즈 : 미국산', pizzaCommon: false },
        ],
      },
      '원산지표시판'
    );

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_원산지표시판_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual([
      '원산지(매장)',
      '원산지(냉장고)',
      '배달플랫폼용',
      '원산지정보',
    ]);
    const store = workbook.Sheets['원산지(매장)'];
    expect(rowsOf(workbook, '원산지(매장)')[0]).toEqual(['원산지 표시판']);
    expect(rowsOf(workbook, '원산지(매장)')[1]).toEqual(['표시품목', '원산지', '메뉴명']);
    expect(store['!merges'][0]).toEqual({ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } });
    expect(rowsOf(workbook, '원산지(매장)')[2]).toEqual(['=돼지고기', '+국내산', '페퍼로니피자']);
    expect(store.A3).toMatchObject({ t: 's', v: '=돼지고기' });
    expect(store.A3.f).toBeUndefined();
    // 2026-09-22: 표 칸 테두리 — 헤더·데이터 셀 전부, 제목 행은 제외
    expect(store.A2.s.border.top).toEqual({ style: 'thin', color: { rgb: '000000' } });
    expect(store.C3.s.border.bottom.style).toBe('thin');
    expect(store.A2.s.font.bold).toBe(true);
    expect(store.A1.s.border).toBeUndefined();
    expect(rowsOf(workbook, '원산지(냉장고)')[1]).toEqual(['음식명', '표시품목', '원산지']);
    // 원산지정보: 제목 + 표기문 셀 하나("※ 피자공통" 줄 / 공통 재료 / 빈 줄 / 나머지 문단)
    expect(rowsOf(workbook, '원산지정보')[0]).toEqual(['원산지']);
    expect(rowsOf(workbook, '원산지정보')[1]).toEqual([
      '※ 피자공통\n도우(밀 : 미국산, 캐나다산 섞음)\n\n치즈(치즈 : 미국산)',
    ]);
    expect(workbook.Sheets['원산지정보'].A2.s.alignment.wrapText).toBe(true);
    expect(workbook.Sheets['원산지정보'].A2.s.border.left.style).toBe('thin');

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(workbook.SheetNames);
    expect(rowsOf(diskWorkbook, '원산지(매장)')[2]).toEqual([
      '=돼지고기',
      '+국내산',
      '페퍼로니피자',
    ]);
    expect(diskWorkbook.Sheets['원산지(매장)'].A3.f).toBeUndefined();
    // 파일에도 테두리가 실제로 기록됐는지(xlsx 커뮤니티판 writer는 s를 조용히 버린다) —
    // xlsx 계열 reader는 스타일을 복원하지 않으므로 xl/styles.xml을 직접 본다.
    const stylesXml = await readZipEntry(lastWrite().outputPath, 'xl/styles.xml');
    expect(stylesXml).toMatch(/<top style="thin">/);
    expect(stylesXml).toMatch(/<bottom style="thin">/);
  });

  // 2026-09-22 주임님 양식(통합 문서3.xlsx): 시트 1개에 제목 → Pizza(L/R 쌍, 메뉴명 세로 병합,
  // 1인용은 "씬바샤삭(1인용)") → 추가 토핑 → Side → Pasta → Beverage(같은 음료 용량 병합)
  // → Set Box → 하프앤하프 → 원산지 표기문 → 주석 4줄 → 기준월. A열은 비우고 B열부터, 표 칸 전부 테두리.
  const labelInput = {
    pizzaSheet: [
      {
        menuName: '포크 피자 L',
        menuCode: 'P-OR-001',
        rows: [
          {
            crustLabel: '석쇠',
            side: 'L',
            weight: 150,
            kcal: 250,
            sugar: 4,
            protein: 12,
            fat: 9,
            sodium: 500,
            allergen: '밀',
          },
          {
            crustLabel: '석쇠',
            side: 'R',
            weight: 150,
            kcal: 230,
            sugar: 3,
            protein: 11,
            fat: 8,
            sodium: 450,
            allergen: '우유',
          },
        ],
      },
    ],
    pizzaSliceSheet: [
      {
        menuName: '포크 피자',
        menuCode: 'P-OR-001',
        rows: [
          {
            crustLabel: '석쇠',
            side: 'L',
            slice: 8,
            servingLabel: '1조각',
            weight: 112,
            totalWeight: 896,
            kcal: 280,
            sugar: 5,
            protein: 13,
            fat: 10,
            sodium: 520,
            allergen: '밀',
          },
          {
            crustLabel: '석쇠',
            side: 'R',
            slice: 6,
            servingLabel: '1조각',
            weight: 92,
            totalWeight: 552,
            kcal: 230,
            sugar: 4,
            protein: 10,
            fat: 8,
            sodium: 460,
            allergen: '우유',
          },
          {
            crustLabel: '씬바샤삭',
            side: 'L',
            slice: 8,
            servingLabel: '1조각',
            weight: 100,
            totalWeight: 800,
            kcal: 210,
            sugar: 2,
            protein: 10,
            fat: 7,
            sodium: 400,
            allergen: '밀',
          },
        ],
      },
      {
        menuName: '하와이안 피자(1인)',
        menuCode: 'P-ONE-001',
        rows: [
          {
            crustLabel: '1인용피자',
            side: 'L',
            slice: 6,
            servingLabel: '6조각',
            weight: 255,
            totalWeight: 255,
            kcal: 640,
            sugar: 9,
            protein: 30,
            fat: 12,
            sodium: 1100,
            allergen: '밀, 우유',
          },
        ],
      },
    ],
    sideSheet: [
      {
        menuName: '핫윙 (4pcs)',
        weight: 138,
        kcal: 279,
        sugar: 3,
        protein: 29,
        fat: 5,
        sodium: 763,
        allergen: '밀, 닭고기',
      },
      {
        menuName: '오븐 스파게티',
        weight: 432,
        kcal: 627,
        sugar: 7,
        protein: 28,
        fat: 10,
        sodium: 1474,
        allergen: '밀',
      },
    ],
    toppingSheet: [
      {
        menuName: '치즈 80g',
        weight: 80,
        kcal: 246,
        sugar: 0,
        protein: 20,
        fat: 10,
        sodium: 372,
        allergen: '우유',
      },
    ],
    setHalfSheet: [
      {
        kind: 'set',
        side: 'L',
        menuName: '패밀리박스 L세트',
        weight: 299,
        minKcal: 3741,
        maxKcal: 5573,
        allergen: '',
      },
      {
        kind: 'half',
        side: 'R',
        menuName: '하프앤하프 R',
        weight: '90~110',
        minKcal: 1236,
        maxKcal: 2392,
        allergen: '',
      },
    ],
    beverageSheet: [
      {
        menuName: '코카콜라355ml',
        menuCode: 'D-CC-001-355',
        weight: 355,
        kcal: 152,
        sugar: 38,
        protein: 0,
        fat: 0,
        sodium: 11,
      },
      {
        menuName: '코카콜라1.25L',
        menuCode: 'D-CC-001-1250',
        weight: 1250,
        kcal: 550,
        sugar: 138,
        protein: 0,
        fat: 0,
        sodium: 38,
      },
      {
        menuName: '환타(오렌지)355ml',
        menuCode: 'D-FO-001-355',
        weight: 355,
        kcal: 164,
        sugar: 41,
        protein: 0,
        fat: 0,
        sodium: 11,
      },
    ],
    originStatementSheet: [
      { names: '도우', breakdown: '밀 : 미국산, 캐나다산 섞음', pizzaCommon: true },
      { names: '베이컨', breakdown: '돼지고기 : 미국산', pizzaCommon: false },
    ],
  };

  test('영양성분 XLSX는 양식대로 시트 하나에 세로로 쌓고(조각 기준 기본) 칸마다 테두리를 친다', async () => {
    await exportNutritionLabelToExcel(labelInput);

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_제품 영양성분표_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual(['영양성분_알레르기']);
    const ws = workbook.Sheets['영양성분_알레르기'];
    const rows = rowsOf(workbook, '영양성분_알레르기');
    const findRow = text => rows.findIndex(row => row[1] === text);

    // 제목: B2, 표 전체 폭으로 병합
    expect(rows[1][1]).toBe('제품영양성분 / 알레르기 유발 성분');
    expect(ws['!merges']).toContainEqual({ s: { r: 1, c: 1 }, e: { r: 1, c: 19 } });

    // Pizza 헤더 2행 + L/R
    const pizzaHead = findRow('Pizza');
    expect(rows[pizzaHead].slice(1)).toEqual([
      'Pizza',
      '',
      '1회 중량(g)',
      '',
      '1회 조각수',
      '',
      '총 조각 중량 (g)',
      '',
      '열량 (kcal/1회분)',
      '',
      '당류 (g/1회분)',
      '',
      '단백질 (g/1회분)',
      '',
      '포화지방 (g/1회분)',
      '',
      '나트륨 (mg/1회분)',
      '',
      '함유된 알레르기 유발물질',
    ]);
    expect(rows[pizzaHead + 1].slice(3, 7)).toEqual(['L', 'R', 'L', 'R']);
    expect(ws['!merges']).toContainEqual({ s: { r: pizzaHead, c: 3 }, e: { r: pizzaHead, c: 4 } });
    expect(ws['!merges']).toContainEqual({
      s: { r: pizzaHead, c: 19 },
      e: { r: pizzaHead + 1, c: 19 },
    });

    // 메뉴 행: 이름은 첫 크러스트 행에만, 세로 병합, "피자" 단어 제거, 씬바샤삭 R은 빈칸
    expect(rows[pizzaHead + 2].slice(1, 9)).toEqual([
      '포크',
      '석쇠',
      112,
      92,
      '1조각',
      '1조각',
      896,
      552,
    ]);
    expect(rows[pizzaHead + 3].slice(1, 5)).toEqual(['', '씬바샤삭', 100, '']);
    expect(rows[pizzaHead + 2][19]).toBe('밀, 우유');
    expect(ws['!merges']).toContainEqual({
      s: { r: pizzaHead + 2, c: 1 },
      e: { r: pizzaHead + 3, c: 1 },
    });
    // 1인용: 이름에서 "(1인)"을 떼고 크러스트에 "씬바샤삭(1인용)"
    expect(rows[pizzaHead + 4].slice(1, 6)).toEqual([
      '하와이안',
      '씬바샤삭(1인용)',
      255,
      '',
      '6조각',
    ]);

    // 추가 토핑 / Side / Pasta 분리
    expect(rows[findRow('추가 토핑')].slice(1, 3)).toEqual(['추가 토핑', '1회 중량 (g)']);
    expect(rows[findRow('추가 토핑') + 1].slice(1, 4)).toEqual(['치즈 80g', 80, 246]);
    expect(rows[findRow('Side') + 1][1]).toBe('핫윙 (4pcs)');
    expect(rows[findRow('Pasta')].slice(1, 3)).toEqual(['Pasta', '총 중량 (g)']);
    expect(rows[findRow('Pasta') + 1][1]).toBe('오븐 스파게티');

    // Beverage: 알레르기 열 없음, 같은 음료는 용량 내림차순 + 이름 세로 병합
    const bev = findRow('Beverage');
    expect(rows[bev].slice(1)).toEqual([
      'Beverage',
      '총 용량 (ml)',
      '열량 (kcal/1회분)',
      '당류 (g/1회분)',
      '단백질 (g/1회분)',
      '포화지방 (g/1회분)',
      '나트륨 (mg/1회분)',
    ]);
    expect(rows[bev + 1].slice(1, 3)).toEqual(['코카콜라', 1250]);
    expect(rows[bev + 2].slice(1, 3)).toEqual(['', 355]);
    expect(rows[bev + 3].slice(1, 3)).toEqual(['환타(오렌지)', 355]);
    expect(ws['!merges']).toContainEqual({ s: { r: bev + 1, c: 1 }, e: { r: bev + 2, c: 1 } });

    // Set Box / 하프앤하프
    expect(rows[findRow('Set Box')].slice(1)).toEqual([
      'Set Box',
      '최소 열량 (kcal)',
      '최대 열량 (kcal)',
      '1회 중량 (g)',
    ]);
    expect(rows[findRow('Set Box') + 1].slice(1)).toEqual(['패밀리박스 (L)', 3741, 5573, 299]);
    expect(rows[findRow('하프앤하프') + 1].slice(1)).toEqual([
      '하프앤하프 (R)',
      1236,
      2392,
      '90~110',
    ]);

    // 원산지 표기문 셀 + 주석 + 기준월
    const origin = findRow('원산지');
    expect(rows[origin + 1][1]).toBe(
      '※ 피자공통\n도우(밀 : 미국산, 캐나다산 섞음)\n\n베이컨(돼지고기 : 미국산)'
    );
    expect(
      rows[
        findRow('1.위 제품은 재료의 수급 상황에 따라 구성 성분이 다소 차이가 날 수 있습니다.') + 3
      ][1]
    ).toMatch(/^4\.위 원산지/);
    expect(rows[rows.length - 1][1]).toMatch(/^\d{4}년 \d{1,2}월 기준$/);

    // 테두리: 헤더·데이터 칸(병합 범위의 빈 칸 포함), 제목 행은 제외
    const at = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
    expect(at(pizzaHead, 1).s.border.top.style).toBe('thin');
    expect(at(pizzaHead, 2).s.border.left.style).toBe('thin');
    expect(at(pizzaHead + 3, 1).s.border.bottom.style).toBe('thin');
    expect(at(pizzaHead, 1).s.font.bold).toBe(true);
    expect(at(1, 1).s.border).toBeUndefined();
    expect(at(1, 1).s.font.sz).toBe(14);
    expect(at(pizzaHead + 2, 1).f).toBeUndefined();

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(['영양성분_알레르기']);
    expect(rowsOf(diskWorkbook, '영양성분_알레르기')[pizzaHead + 2][1]).toBe('포크');
    const stylesXml = await readZipEntry(lastWrite().outputPath, 'xl/styles.xml');
    expect(stylesXml).toMatch(/<left style="thin">/);
  });

  test('영양성분 XLSX Beverage 고정표: 같은 음료는 이름 병합, 용량 내림차순', async () => {
    const { FIXED_BEVERAGE_SHEET } = await import('@/lib/nutrition/label/fixed-beverages.js');
    await exportNutritionLabelToExcel({ ...labelInput, beverageSheet: FIXED_BEVERAGE_SHEET });
    const { workbook } = lastWrite();
    const rows = rowsOf(workbook, '영양성분_알레르기');
    const bev = rows.findIndex(row => row[1] === 'Beverage');
    const body = rows.slice(bev + 1, bev + 14).map(row => row.slice(1, 8));
    expect(body).toEqual([
      ['코카-콜라', 1250, 550, 138, 0, 0, 38],
      ['', 510, 220, 55, 0, 0, 15],
      ['', 355, 152, 38, 0, 0, 11],
      ['코카-콜라 제로', 1250, 0, 0, 0, 0, 75],
      ['', 510, 0, 0, 0, 0, 31],
      ['', 355, 0, 0, 0, 0, 22],
      ['스프라이트', 1500, 660, 165, 0, 0, 135],
      ['', 500, 228, 57, 0, 0, 47],
      ['', 355, 160, 40, 0, 0, 33],
      ['환타(오렌지)', 355, 164, 41, 0, 0, 11],
      ['환타(포도)', 355, 192, 48, 0, 0, 23],
      ['환타(파인)', 355, 192, 48, 0, 0, 24],
      // 포화지방 0 — 단백질 8이 포화지방 칸에도 들어갔던 입력 오류 회귀 방지(성적서 기준 0g)
      ['오렌지쥬스', 1500, 720, 158, 8, 0, 323],
    ]);
    const merges = workbook.Sheets['영양성분_알레르기']['!merges'];
    expect(merges).toContainEqual({ s: { r: bev + 1, c: 1 }, e: { r: bev + 3, c: 1 } });
    expect(merges).toContainEqual({ s: { r: bev + 7, c: 1 }, e: { r: bev + 9, c: 1 } });
    expect(merges.some(m => m.s.r === bev + 10 && m.s.c === 1)).toBe(false);
  });

  test('영양성분 XLSX는 150g 기준을 고르면 Pizza 블록만 150g 열로 바뀐다', async () => {
    await exportNutritionLabelToExcel({ ...labelInput, basis: '150g' });
    const rows = rowsOf(lastWrite().workbook, '영양성분_알레르기');
    const pizzaHead = rows.findIndex(row => row[1] === 'Pizza');
    expect(rows[pizzaHead].slice(1, 6)).toEqual([
      'Pizza',
      '',
      '기준중량(g)',
      '',
      '열량 (kcal/150g)',
    ]);
    expect(rows[pizzaHead + 2].slice(1, 6)).toEqual(['포크', '석쇠', 150, 150, 250]);
    expect(rows.findIndex(row => row[1] === 'Beverage')).toBeGreaterThan(pizzaHead);
  });

  test('판매량 XLSX는 카테고리 비중을 백분율로 쓰고 안전한 시트명을 만든다', async () => {
    await exportSingleMonthXlsx(
      { year: 2026, month: 6 },
      {
        total: 100,
        categories: [
          { name: '피자/오리지널?', value: 25, share: 0.25 },
          { name: '빈분류', value: 0, share: 0 },
        ],
      },
      [{ name: '페퍼로니', category: '피자/오리지널?', quantity: 25 }]
    );

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_2026년06월 메뉴 판매량_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual(['카테고리 요약', '피자_오리지널_', '빈분류']);
    expect(rowsOf(workbook, '카테고리 요약')[1]).toEqual(['피자/오리지널?', 25, 25]);
    expect(rowsOf(workbook, '빈분류')[1]).toEqual(['', '데이터 없음', '', '']);

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(workbook.SheetNames);
    expect(rowsOf(diskWorkbook, '카테고리 요약')[1]).toEqual(['피자/오리지널?', 25, 25]);
  });

  test('원가 보고서 XLSX는 요약·상세·레시피 시트를 만들고 위험 메뉴 임계값을 반영한다', async () => {
    await exportCostXlsx(
      '2026년 6월',
      [
        [
          'pizza',
          {
            label: '피자',
            menus: [
              { code: 'P-002', name: '낮은원가', sale: 10000, cost: 2000, rate: 20 },
              { code: 'P-001', name: '위험원가', sale: 10000, cost: 4200, rate: 42 },
            ],
          },
        ],
      ],
      [
        {
          categoryLabel: '피자',
          menuCode: 'P-001',
          menuName: '위험원가',
          size: 'L',
          totalCost: 1200,
          components: [
            {
              sourceType: 'direct',
              sourceLabel: '직접 입력',
              ingredientName: '치즈',
              productCode: 'ING-CHEESE',
              quantity: 10,
              unit: 'g',
              unitPrice: 100,
              subtotal: 1000,
            },
          ],
        },
      ],
      35
    );

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_2026년06월 원가계산 보고서_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual(['카테고리 요약', '메뉴 상세', '레시피 출력']);
    expect(rowsOf(workbook, '카테고리 요약')[1]).toEqual(['피자', 2, 31, 20, 42, 1]);
    expect(rowsOf(workbook, '메뉴 상세')[1][1]).toBe('위험원가');
    expect(rowsOf(workbook, '레시피 출력')[1]).toEqual([
      '피자',
      'P-001',
      '위험원가',
      'L',
      '직접 입력',
      '치즈',
      'ING-CHEESE',
      10,
      'g',
      100,
      'g당 100원',
      1000,
      1200,
      '',
    ]);

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(workbook.SheetNames);
    expect(rowsOf(diskWorkbook, '레시피 출력')[1][5]).toBe('치즈');
  });

  test('원가 보고서 XLSX 메뉴 상세는 피자 L/R을 메뉴 한 줄로 출력한다', async () => {
    await exportCostXlsx(
      '2026년 6월',
      [
        [
          'pizza',
          {
            label: '피자',
            menus: [
              {
                code: 'P-OR-010-L',
                name: '샘스테이크 피자 L',
                category: '피자/오리지널',
                size: 'L',
                sale: 32500,
                cost: 10196,
                rate: 31.4,
              },
              {
                code: 'P-OR-010-R',
                name: '샘스테이크 피자 R',
                category: '피자/오리지널',
                size: 'R',
                sale: 25900,
                cost: 7286,
                rate: 28.1,
              },
            ],
          },
        ],
      ],
      [],
      35
    );

    const { workbook } = lastWrite();
    expect(rowsOf(workbook, '메뉴 상세')[0]).toEqual([
      '카테고리',
      '메뉴명',
      'L판매가(원)',
      'L원가(원)',
      'L원가율(%)',
      'R판매가(원)',
      'R원가(원)',
      'R원가율(%)',
      '단일판매가(원)',
      '단일원가(원)',
      '단일원가율(%)',
    ]);
    expect(rowsOf(workbook, '메뉴 상세')[1]).toEqual([
      '피자',
      '샘스테이크 피자',
      32500,
      10196,
      31.4,
      25900,
      7286,
      28.1,
      '',
      '',
      '',
    ]);
  });

  // 2026-09-29 주임님: 원가보고서 엑셀에 테두리·통일된 글자 크기·깔끔한 구분.
  // 커뮤니티판 xlsx는 셀 스타일을 버리므로 loadXlsxStyled로 써야 하고, 값·구성은 그대로여야 한다.
  describe('원가 보고서 XLSX 서식', () => {
    const cats = [
      [
        'pizza',
        {
          label: '피자',
          menus: [
            { code: 'P-002', name: '낮은원가', sale: 10000, cost: 2000, rate: 20 },
            { code: 'P-001', name: '위험원가', sale: 10000, cost: 4200, rate: 42 },
          ],
        },
      ],
      [
        'side',
        {
          label: '사이드',
          menus: [{ code: 'S-001', name: '사이드메뉴', sale: 5000, cost: 1000, rate: 20 }],
        },
      ],
    ];
    const recipeRows = [
      {
        categoryLabel: '피자',
        menuCode: 'P-001',
        menuName: '위험원가',
        size: 'L',
        totalCost: 518,
        components: [
          {
            ingredientName: '치즈',
            productCode: 'C1',
            quantity: 10,
            unit: 'g',
            unitPrice: 45.8333,
            subtotal: 458,
          },
          {
            ingredientName: '소스',
            productCode: 'S1',
            quantity: 5,
            unit: 'g',
            unitPrice: 12,
            subtotal: 60,
          },
        ],
      },
      {
        categoryLabel: '피자',
        menuCode: 'P-002',
        menuName: '낮은원가',
        size: 'L',
        totalCost: 137,
        components: [
          {
            ingredientName: '치즈',
            productCode: 'C1',
            quantity: 3,
            unit: 'g',
            unitPrice: 45.8333,
            subtotal: 137,
          },
        ],
      },
    ];
    const cellOf = (sheet, r, c) => sheet[XLSX.utils.encode_cell({ r, c })];

    test('모든 표 칸에 얇은 테두리·통일된 글꼴, 헤더는 회색 배경 굵게', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const wb = lastWrite().workbook;
      for (const name of ['카테고리 요약', '메뉴 상세', '레시피 출력']) {
        const ws = wb.Sheets[name];
        const range = XLSX.utils.decode_range(ws['!ref']);
        for (let r = range.s.r; r <= range.e.r; r++) {
          for (let c = range.s.c; c <= range.e.c; c++) {
            const s = cellOf(ws, r, c)?.s;
            // 값이 비어 있는 칸에도 테두리가 있어야 표가 끊기지 않는다
            expect(s?.border?.top?.style).toMatch(/thin|medium/);
            expect(s?.border?.left?.style).toMatch(/thin|medium/);
            expect(s?.font?.name).toBe('맑은 고딕');
          }
        }
        const header = cellOf(ws, 0, 0).s;
        expect(header.font).toMatchObject({ bold: true, sz: 11 });
        expect(header.fill.fgColor.rgb).toMatch(/F2F2F2$/); // 저장 시 알파(FF)가 앞에 붙는다
        // 본문은 10pt로 통일
        expect(cellOf(ws, 1, 0).s.font.sz).toBe(10);
      }
    });

    test('파일에 테두리·회색 채움·숫자 서식이 실제로 기록된다', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const xml = await readZipEntry(lastWrite().outputPath, 'xl/styles.xml');
      expect(xml).toMatch(/<top style="thin">/);
      expect(xml).toMatch(/<top style="medium">/);
      expect(xml).toContain('rgb="FFF2F2F2"');
      expect(xml).toContain('formatCode="0.0"');
      // #,##0(3번)·#,##0.00(4번)은 엑셀 내장 서식이라 numFmtId로만 나타난다
      expect(xml).toMatch(/numFmtId="3"/);
      expect(xml).toMatch(/numFmtId="4"/);
    });

    test('금액은 천 단위, 단가는 소수 2자리, 원가율은 소수 1자리 서식 (값은 그대로)', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const wb = lastWrite().workbook;
      const detail = wb.Sheets['메뉴 상세'];
      expect(cellOf(detail, 1, 2).s.numFmt).toBeUndefined(); // L 칸은 피자에 L이 없어 빈 칸 — 서식 대상 아님
      expect(cellOf(detail, 1, 8).s.numFmt).toBe('#,##0'); // 단일 판매가
      expect(cellOf(detail, 1, 10).s.numFmt).toBe('0.0'); // 단일 원가율
      const recipe = wb.Sheets['레시피 출력'];
      expect(cellOf(recipe, 1, 9).s.numFmt).toBe('#,##0.00');
      expect(cellOf(recipe, 1, 9).v).toBe(45.8333); // 반올림해서 저장하지 않는다
      expect(cellOf(recipe, 1, 10).v).toBe('g당 45.8333원');
      expect(cellOf(recipe, 1, 11).s.numFmt).toBe('#,##0');
    });

    test('위험 원가율만 강조하고, 기준 미만은 강조하지 않는다', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const wb = lastWrite().workbook;
      const detail = wb.Sheets['메뉴 상세'];
      // 코드순 정렬: P-001(42%) 먼저, P-002(20%) 다음 — 단일 원가율은 10열
      const danger = cellOf(detail, 1, 10);
      const safe = cellOf(detail, 2, 10);
      expect(danger.v).toBe(42);
      expect(danger.s.fill.fgColor.rgb).toMatch(/FDECEA$/);
      expect(danger.s.font.color.rgb).toMatch(/C62828$/);
      expect(safe.v).toBe(20);
      expect(safe.s.fill).toBeUndefined();
      // 요약 시트: 위험 메뉴 수가 0인 카테고리는 강조하지 않는다
      const summary = wb.Sheets['카테고리 요약'];
      expect(cellOf(summary, 1, 5).s.font.color?.rgb).toMatch(/C62828$/); // 피자 1건
      expect(cellOf(summary, 2, 5).s.font.color).toBeUndefined(); // 사이드 0건
    });

    test('구분은 병합이 아니라 굵은 선 — 카테고리·메뉴 경계, L/R/단일 그룹 경계', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const wb = lastWrite().workbook;
      // 병합이 없어야 엑셀 필터·정렬이 그대로 된다
      for (const name of ['카테고리 요약', '메뉴 상세', '레시피 출력']) {
        expect(wb.Sheets[name]['!merges']).toBeUndefined();
      }
      const detail = wb.Sheets['메뉴 상세'];
      // 피자→사이드로 바뀌는 3행(0-based)의 위쪽선이 굵고, 같은 카테고리 안(2행)은 얇다
      expect(cellOf(detail, 3, 1).s.border.top.style).toBe('medium');
      expect(cellOf(detail, 2, 1).s.border.top.style).toBe('thin');
      // 맞닿는 위 행의 아래선도 같은 굵기여야 끊기지 않는다
      expect(cellOf(detail, 2, 1).s.border.bottom.style).toBe('medium');
      // L(2~4) / R(5~7) / 단일(8~10) 그룹 경계
      expect(cellOf(detail, 1, 2).s.border.left.style).toBe('medium');
      expect(cellOf(detail, 1, 5).s.border.left.style).toBe('medium');
      expect(cellOf(detail, 1, 8).s.border.left.style).toBe('medium');
      expect(cellOf(detail, 1, 3).s.border.left.style).toBe('thin');
      // 레시피: 메뉴가 바뀌는 3행(P-002 시작)의 위쪽선만 굵다
      const recipe = wb.Sheets['레시피 출력'];
      expect(cellOf(recipe, 3, 0).s.border.top.style).toBe('medium');
      expect(cellOf(recipe, 2, 0).s.border.top.style).toBe('thin');
    });

    test('자동 필터가 헤더~마지막 행 전체를 덮는다', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const wb = lastWrite().workbook;
      expect(wb.Sheets['카테고리 요약']['!autofilter'].ref).toBe('A1:F3');
      expect(wb.Sheets['메뉴 상세']['!autofilter'].ref).toBe('A1:K4');
      expect(wb.Sheets['레시피 출력']['!autofilter'].ref).toBe('A1:N4');
    });

    test('시트 구성·헤더는 서식을 입혀도 그대로다', async () => {
      await exportCostXlsx('2026년 9월', cats, recipeRows, 35);
      const wb = lastWrite().workbook;
      expect(wb.SheetNames).toEqual(['카테고리 요약', '메뉴 상세', '레시피 출력']);
      expect(rowsOf(wb, '카테고리 요약')[0]).toEqual([
        '카테고리',
        '메뉴 수',
        '평균 원가율(%)',
        '최저(%)',
        '최고(%)',
        '위험 메뉴',
      ]);
      expect(rowsOf(wb, '레시피 출력')[0]).toHaveLength(14);
    });
  });

  test('제때 가격 보고서 XLSX는 옵션별 시트와 한글 변동 품목을 보존한다', async () => {
    await exportPriceReportXlsx({
      dateRange: '2026-06-01 ~ 2026-06-30',
      opts: { catSummary: true, costImpact: false },
      catSummary: [
        { cat: '전체', total: 1, up: 1, down: 0, newItem: 0, del: 0, sum: 12.5, count: 1 },
      ],
      changes: [
        {
          temperature: '냉장',
          productCode: 'P-001',
          productName: '=치즈 블렌드',
          changeStatus: '인상',
          basePrice: 1000,
          latestPrice: 1125,
          changeRate: 0.125,
        },
      ],
    });

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(
      /^테스트브랜드_2026-06-01 ~ 2026-06-30 제때 가격 변동 보고서_\d{8}\.xlsx$/
    );
    expect(workbook.SheetNames).toEqual(['요약', '전체 식자재 변동 요약', '변동 품목']);
    expect(rowsOf(workbook, '요약')[1]).toEqual(['기간', '2026-06-01 ~ 2026-06-30']);
    expect(rowsOf(workbook, '전체 식자재 변동 요약')[1]).toEqual(['전체', 1, 1, 0, 0, 0, 12.5]);
    expect(rowsOf(workbook, '변동 품목')[1]).toEqual([
      '냉장',
      'P-001',
      '=치즈 블렌드',
      '인상',
      1000,
      1125,
      125,
      12.5,
    ]);
    expect(workbook.Sheets['변동 품목'].C2).toMatchObject({ t: 's', v: '=치즈 블렌드' });
    expect(workbook.Sheets['변동 품목'].C2.f).toBeUndefined();

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(workbook.SheetNames);
    expect(rowsOf(diskWorkbook, '변동 품목')[1][2]).toBe('=치즈 블렌드');
    expect(diskWorkbook.Sheets['변동 품목'].C2.f).toBeUndefined();
  });

  test('제때 출고량 보고서 XLSX는 미리보기 옵션 시트와 한글 품목명을 보존한다', async () => {
    await exportShipmentReportXlsx({
      fileLabel: '2026년 6월',
      scope: 'all',
      opts: {
        chart: true,
        catSummary: true,
        amountSummary: true,
        fullList: true,
        notShippedList: true,
      },
      qtyStats: [
        ['총 출고량', 30],
        ['전용상품', 10],
        ['범용상품', 20],
      ],
      amtStats: [
        ['총 출고금액', 30000],
        ['전용상품 출고금액', 10000],
        ['범용상품 출고금액', 20000],
      ],
      catSummaryRows: [
        ['전용상품', 1, 10, 10000],
        ['범용상품 전체', 1, 20, 20000],
      ],
      chartSeries: [
        { name: '전용상품', data: [7, 10] },
        { name: '범용상품', data: [15, 20] },
      ],
      safeSeriesLabels: ['2026.05', '2026.06'],
      showExclusive: true,
      showGeneric: true,
      exclusive: [
        {
          productType: 'exclusive',
          productCode: 'EX-001',
          normalizedProductName: '=전용 치즈',
          totalQuantity: 10,
          totalAmount: 10000,
        },
      ],
      genericAll: [
        {
          productType: 'generic',
          productCode: 'GN-001',
          normalizedProductName: '범용 소스',
          totalQuantity: 20,
          totalAmount: 20000,
          isManaged: true,
        },
      ],
      managed: [],
      notShipped: [
        {
          productType: 'generic',
          productCode: 'NS-001',
          normalizedProductName: '미출고 토핑',
        },
      ],
    });

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_2026년 6월 제때 출고량 보고서_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual([
      '요약',
      '분류별 합계',
      '월별 출고량 추이',
      '전용상품 목록',
      '범용상품 목록',
      '미출고 품목',
    ]);
    expect(rowsOf(workbook, '분류별 합계')[1]).toEqual(['전용상품', 1, 10, 10000]);
    expect(rowsOf(workbook, '월별 출고량 추이')[2]).toEqual(['2026.06', 10, 20]);
    expect(rowsOf(workbook, '전용상품 목록')[1]).toEqual([
      1,
      '=전용 치즈',
      '전용',
      'EX-001',
      10,
      10000,
    ]);
    expect(rowsOf(workbook, '범용상품 목록')[1][2]).toBe('관리품목');
    expect(workbook.Sheets['전용상품 목록'].B2).toMatchObject({ t: 's', v: '=전용 치즈' });
    expect(workbook.Sheets['전용상품 목록'].B2.f).toBeUndefined();

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(workbook.SheetNames);
    expect(rowsOf(diskWorkbook, '미출고 품목')[1][1]).toBe('미출고 토핑');
    expect(diskWorkbook.Sheets['전용상품 목록'].B2.f).toBeUndefined();
  });

  test('보고서 목록 XLSX는 실제 workbook으로 저장되고 문자열 수식 셀을 만들지 않는다', async () => {
    await exportReportListToExcel([
      {
        id: 7,
        kind: 'sales',
        name: '=HYPERLINK("http://bad")',
        period: '+2026년 6월',
        author: '@관리자',
        createdAt: '2026-06-22T01:02:03.000Z',
        views: 3,
        fav: true,
      },
    ]);

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_보고서 목록_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual(['보고서 목록']);
    expect(rowsOf(workbook, '보고서 목록')[0]).toEqual([
      'ID',
      '유형',
      '제목',
      '대상 기간',
      '작성자',
      '생성일',
      '조회수',
      '즐겨찾기',
    ]);
    expect(workbook.Sheets['보고서 목록'].C2).toMatchObject({
      t: 's',
      v: '=HYPERLINK("http://bad")',
    });
    expect(workbook.Sheets['보고서 목록'].C2.f).toBeUndefined();

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(['보고서 목록']);
    expect(diskWorkbook.Sheets['보고서 목록'].C2.f).toBeUndefined();
    expect(rowsOf(diskWorkbook, '보고서 목록')[1][2]).toBe('=HYPERLINK("http://bad")');
  });

  test('판매량 보고서 XLSX는 실제 workbook으로 저장되고 카테고리별 시트를 보존한다', () => {
    exportSalesReportWorkbook(xlsxMock, {
      brandName: '테스트브랜드',
      periodLabel: '2026년 6월',
      scope: '피자',
      kpi: { current: 10, previous: 8, deltaPct: 25 },
      catShares: [{ name: '=피자', value: 10 }],
      groupRanking: [
        {
          rank: 1,
          name: '=슈퍼콤비',
          category: '=피자',
          quantity: 10,
          prevQty: 8,
          delta: 2,
          deltaPct: 25,
        },
      ],
      opts: { summary: true, catShare: true, rankTable: true, prevComp: true },
    });

    const { workbook, fileName } = lastWrite();
    expect(fileName).toMatch(/^테스트브랜드_2026년06월 판매량 보고서_\d{8}\.xlsx$/);
    expect(workbook.SheetNames).toEqual(['요약', '카테고리별 비중', '전체 메뉴 순위', '=피자']);
    expect(rowsOf(workbook, '카테고리별 비중')[1]).toEqual(['=피자', 10, 100]);
    expect(workbook.Sheets['전체 메뉴 순위'].B2).toMatchObject({ t: 's', v: '=슈퍼콤비' });
    expect(workbook.Sheets['전체 메뉴 순위'].B2.f).toBeUndefined();

    const diskWorkbook = savedWorkbook();
    expect(diskWorkbook.SheetNames).toEqual(workbook.SheetNames);
    expect(rowsOf(diskWorkbook, '전체 메뉴 순위')[1][1]).toBe('=슈퍼콤비');
    expect(diskWorkbook.Sheets['전체 메뉴 순위'].B2.f).toBeUndefined();
  });
});
