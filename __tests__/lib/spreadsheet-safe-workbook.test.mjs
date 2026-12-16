import { describe, expect, test } from '@jest/globals';
import { readWorkbookSafely } from '../../lib/spreadsheet/safe-workbook.js';

describe('readWorkbookSafely 오류 문구', () => {
  test('라이브러리가 영문 오류를 던져도 한글 안내로 바꾼다', () => {
    const XLSX = {
      read: () => {
        throw new Error('Unsupported file');
      },
    };
    expect(() => readWorkbookSafely(XLSX, new ArrayBuffer(8), { type: 'array' })).toThrow(
      '엑셀 파일을 읽을 수 없습니다'
    );
  });
});
