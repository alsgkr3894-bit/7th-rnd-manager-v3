import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  buildCorporateCardMonthlySummary,
  buildCorporateCardStatementWorkbookData,
  parseCorporateCardRows,
} from '@/lib/rnd/corporate-card';
import { getKrHolidayName } from '@/lib/note/kr-holidays';
import { promoPeriodError } from '@/lib/note/promo-records';

const root = process.cwd();

describe('법인카드 업로드 합계 행 제외', () => {
  test('날짜 칸에 총 합계/Total 이 있거나 공백 섞인 합계 행은 상세로 세지 않는다', () => {
    const amounts = [1000, 2000, 1500, 3000, 2500, 4000, 1200];
    const detail = amounts.map((amount, index) => ({
      사용일: `2024-03-0${index + 1}`,
      사용처: `가게${index + 1}`,
      금액: amount,
    }));
    const parsed = parseCorporateCardRows(
      ['사용일', '사용처', '금액'],
      [
        ...detail,
        { 사용일: '총 합계', 사용처: '', 금액: 15200 },
        { 사용일: 'Total', 사용처: '', 금액: 15200 },
        { 사용일: '', 사용처: '월 소계', 금액: 11800 },
      ]
    );
    const expected = amounts.reduce((sum, value) => sum + value, 0);
    expect(expected).toBe(15200);
    expect(parsed.entries).toHaveLength(7);
    expect(parsed.entries.reduce((sum, row) => sum + row.amount, 0)).toBe(15200);
    const workbook = buildCorporateCardStatementWorkbookData(parsed.entries);
    const totalRow = workbook.rows.find(row => row[0] === '합   계');
    expect(totalRow[7]).toBe(15200);
  });
});

describe('법인카드 업로드 날짜 검사', () => {
  test('없는 날짜는 날짜 없음으로 묶고 경고를 남기며 엑셀에서 다른 달로 넘어가지 않는다', () => {
    const parsed = parseCorporateCardRows(
      ['사용일', '사용처', '금액'],
      [
        { 사용일: '2024-02-30', 사용처: 'A', 금액: 1000 },
        { 사용일: '2025.13.01', 사용처: 'B', 금액: 2000 },
        { 사용일: '2024-02-29', 사용처: 'C', 금액: 3000 },
      ]
    );
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.warnings).toEqual([
      `2행: 날짜를 인식하지 못해 '날짜 없음'으로 넣습니다 ("2024-02-30").`,
      `3행: 날짜를 인식하지 못해 '날짜 없음'으로 넣습니다 ("2025.13.01").`,
    ]);
    expect(parsed.entries.map(row => row.yearMonth)).toEqual(['', '', '2024-02']);
    expect(buildCorporateCardMonthlySummary(parsed.entries)).toEqual([
      { yearMonth: '날짜 없음', count: 2, total: 3000 },
      { yearMonth: '2024-02', count: 1, total: 3000 },
    ]);
    const workbook = buildCorporateCardStatementWorkbookData(parsed.entries);
    const dateCells = workbook.rows.slice(7, 10).map(row => row[0]);
    expect(dateCells.filter(value => value instanceof Date)).toHaveLength(1);
    expect(dateCells).toContain('2024-02-30');
    expect(dateCells).toContain('2025.13.01');
    expect(workbook.rows[4][1]).toBe('2024.02.29 ~ 2024.02.29');
  });

  test('ISO 날짜시간(T 구분)도 사용일로 읽는다', () => {
    const parsed = parseCorporateCardRows(
      ['사용일시', '사용처', '금액'],
      [{ 사용일시: '2024-03-31T10:00:00', 사용처: 'A', 금액: 1000 }]
    );
    expect(parsed.entries[0]).toMatchObject({ usedAt: '2024-03-31', yearMonth: '2024-03' });
    expect(parsed.warnings).toEqual([]);
  });
});

describe('홈 노트 히트맵 집계 범위', () => {
  test('집계 일수는 화면에 그리는 칸 수(15주 + 이번 주 오늘까지)와 같다', () => {
    const source = readFileSync(path.join(root, 'components/home/NoteHeatmapWidget.jsx'), 'utf8');
    expect(source).toMatch(/return \(WEEKS - 1\) \* 7 \+ todayDow \+ 1;/);
    expect(source).toMatch(/const DAYS = heatmapVisibleDays\(todayDow\);/);
    expect(source).not.toMatch(/WEEKS \* 7/);
    for (let todayDow = 0; todayDow < 7; todayDow += 1) {
      let maxDaysAgo = -1;
      for (let weekIdx = 0; weekIdx < 16; weekIdx += 1) {
        for (let dowIdx = 0; dowIdx < 7; dowIdx += 1) {
          const daysAgo = (16 - 1 - weekIdx) * 7 + (todayDow - dowIdx);
          if (daysAgo >= 0) maxDaysAgo = Math.max(maxDaysAgo, daysAgo);
        }
      }
      expect(maxDaysAgo + 1).toBe((16 - 1) * 7 + todayDow + 1);
    }
  });
});

describe('공휴일 누락 보완', () => {
  test('2024 총선·국군의 날 임시공휴일, 2025 대선', () => {
    expect(getKrHolidayName('2024-04-10')).toBe('국회의원선거');
    expect(getKrHolidayName('2024-10-01')).toBe('임시공휴일(국군의 날)');
    expect(getKrHolidayName('2025-06-03')).toBe('대통령선거');
  });
});

describe('프로모션 기간 검사', () => {
  test('시작일 없이 종료일만 있으면 저장을 막는다', () => {
    expect(promoPeriodError({ startDate: '', endDate: '2026-12-31' })).toBe(
      '종료일을 넣으려면 시작일도 입력해주세요'
    );
    expect(promoPeriodError({ startDate: '2026-12-31', endDate: '2026-12-01' })).toBe(
      '종료일이 시작일보다 빠릅니다'
    );
    expect(promoPeriodError({ startDate: '2026-12-01', endDate: '' })).toBe('');
    expect(promoPeriodError({ startDate: '', endDate: '' })).toBe('');
    expect(promoPeriodError({ startDate: '2026-12-01', endDate: '2026-12-31' })).toBe('');
  });

  test('저장 화면이 기간 검사 결과로 저장을 막는다', () => {
    const source = readFileSync(path.join(root, 'app/note/promo/page.jsx'), 'utf8');
    expect(source).toMatch(/const periodError = promoPeriodError\(form\);/);
  });
});
