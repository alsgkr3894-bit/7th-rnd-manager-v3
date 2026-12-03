/**
 * 원가 출력물(PDF) 레이아웃 회귀: 실제 PDF를 만들어 확인한 두 문제를 고정한다.
 * - 원가마진표 플랫폼 전체 비교: 열이 쪽 오른쪽에서 잘려 뒤쪽 플랫폼·R 사이즈가 PDF에 없었다
 * - 레시피 출력: 카테고리 제목만 덩그러니 있는 거의 빈 쪽이 생겼다
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { buildMarginExcelRows } from '@/lib/cost/margin/export-rows';
import { buildCategorySheetModel } from '@/lib/cost/margin/export-sheets';

const read = path => readFileSync(resolve(path), 'utf8');
const print = read('lib/report/print.js');
const preview = read('components/report/margin/MarginReportPreview.jsx');

describe('원가마진표 PDF 열 잘림', () => {
  test('인쇄 중에는 화면용 고정 열 너비를 풀고 쪽 너비에 맞춘다', () => {
    const start = print.indexOf('.margin-print-table {');
    expect(start).toBeGreaterThan(-1);
    const rule = print.slice(start, start + 700);
    expect(rule).toContain('table-layout: auto !important');
    expect(rule).toContain('width: 100% !important');
    expect(print).toContain('.margin-print-table col { width: auto !important; }');
    expect(print).toContain('white-space: normal !important');
  });

  test('표에 인쇄용 클래스가 붙어 있다', () => {
    expect(preview).toContain('className="paper-table margin-print-table"');
  });

  test('플랫폼 전체 비교는 사이즈마다 표를 나누고, 그 사이즈가 없는 메뉴는 뺀다', () => {
    expect(preview).toContain('function splitBySize(sizeLabels, isAllPlatforms)');
    expect(preview).toContain(
      'isAllPlatforms && sizeLabels.length > 1 ? sizeLabels.map(label => [label])'
    );
    expect(preview).toContain('skipEmptyRows={labels.length < section.sizeLabels.length}');
    expect(preview).toContain('.filter(row => !skipEmptyRows || row.slice(2).some(');
  });
});

describe('레시피 출력 PDF의 제목만 있는 쪽', () => {
  test('카테고리의 첫 메뉴 블록은 한 쪽에 안 들어가면 이어서 나눌 수 있다', () => {
    expect(print).toContain(
      '.recipe-print-cat-section > .paper-section-title + .recipe-print-menu-block {'
    );
    const at = print.indexOf(
      '.recipe-print-cat-section > .paper-section-title + .recipe-print-menu-block'
    );
    expect(print.slice(at, at + 200)).toContain('break-inside: auto !important');
  });

  test('나머지 블록은 여전히 쪽 사이에서 잘리지 않는다', () => {
    const at = print.indexOf('.recipe-print-menu-block {');
    expect(print.slice(at, at + 160)).toContain('break-inside: avoid !important');
  });
});

describe('원가마진표 PDF 숫자 칸', () => {
  test('숫자·카테고리 칸은 줄바꿈하지 않고 메뉴명만 줄바꿈한다', () => {
    expect(print).toContain('.margin-print-table td:not(:nth-child(2)) {');
    const at = print.indexOf('.margin-print-table td:not(:nth-child(2))');
    expect(print.slice(at, at + 160)).toContain('white-space: nowrap !important');
  });
});

describe('원가마진표 Excel: 엣지 시트의 플랫폼 사이즈별 차감', () => {
  // 방문/포장 할인: 사이즈별 고정 차감 L 7,000원 / R 4,000원
  const platform = {
    id: 'visit',
    name: '방문/포장 할인',
    fees: [{ type: 'fixed', value: 0, sizeOverrides: { L: 7000, R: 4000 } }],
  };
  const edge = {
    id: 'edge-1',
    menuCategory: '엣지',
    menuName: '골드스윗',
    sizes: [
      { label: 'L', sellingPrice: 5000 },
      { label: 'R', sellingPrice: 4000 },
    ],
    costMap: { L: 1604, R: 1114 },
  };

  test('원가마진표 시트는 L/R 차감액을 쓴다(차감액이 판매가보다 크면 원가율 없음)', () => {
    const [, row] = buildMarginExcelRows([edge], ['L', 'R'], 'cost', platform, null);
    expect(row.slice(2, 5)).toEqual([5000, 1604, '']);
    expect(row.slice(5, 8)).toEqual([4000, 1114, '']);
  });

  test('카테고리 시트의 엣지 줄도 같은 차감액을 쓴다', () => {
    const model = buildCategorySheetModel('엣지', [edge], ['L', 'R']);
    const [, ...rows] = buildMarginExcelRows(model.rows, model.sizeLabels, 'cost', platform, null);
    expect(rows.map(row => [row[1], row[3], row[4]])).toEqual([
      ['골드스윗 (L)', 1604, ''],
      ['골드스윗 (R)', 1114, ''],
    ]);
  });

  test('진짜 단일 메뉴는 그대로 단일 기준이다', () => {
    const side = {
      id: 's1',
      menuCategory: '사이드',
      menuName: '피클',
      sizes: [{ label: '단일', sellingPrice: 1000 }],
      costMap: { 단일: 500 },
    };
    const model = buildCategorySheetModel('사이드', [side], ['단일']);
    const [, row] = buildMarginExcelRows(model.rows, model.sizeLabels, 'cost', platform, null);
    expect(row.slice(2, 5)).toEqual([1000, 500, '50.0%']);
  });
});
