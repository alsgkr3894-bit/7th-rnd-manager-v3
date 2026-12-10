import { describe, expect, test } from '@jest/globals';
import { caretAfterDigits, formatDateDigits, isValidIsoDate } from '../../lib/ui/date-input.js';

describe('날짜 입력 변환', () => {
  test('숫자만 이어서 쳐도 연-월-일로 채운다', () => {
    expect(formatDateDigits('20261210')).toBe('2026-12-10');
    expect(formatDateDigits('2026')).toBe('2026');
    expect(formatDateDigits('202612')).toBe('2026-12');
    expect(formatDateDigits('2026-1')).toBe('2026-1');
  });

  test('붙여 넣은 글자의 구분 기호와 넘치는 숫자는 버린다', () => {
    expect(formatDateDigits('2026.12.10')).toBe('2026-12-10');
    expect(formatDateDigits('2026/12/10 오후')).toBe('2026-12-10');
    expect(formatDateDigits('202612109999')).toBe('2026-12-10');
    expect(formatDateDigits('')).toBe('');
    expect(formatDateDigits(null)).toBe('');
  });

  test('실제로 있는 날짜만 통과한다', () => {
    expect(isValidIsoDate('2026-12-10')).toBe(true);
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-12-1')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });

  test('숫자 개수로 커서 위치를 구한다', () => {
    expect(caretAfterDigits('2026-12-10', 0)).toBe(0);
    expect(caretAfterDigits('2026-12-10', 4)).toBe(4);
    expect(caretAfterDigits('2026-12-10', 5)).toBe(6);
    expect(caretAfterDigits('2026-12-10', 8)).toBe(10);
    expect(caretAfterDigits('2026', 9)).toBe(4);
  });
});
