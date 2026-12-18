import { describe, expect, test } from '@jest/globals';
import {
  PROMO_KINDS,
  PROMO_WRITE_KINDS,
  normalizePromoRecord,
  promoAttachmentError,
  promoRecordError,
} from '../../lib/note/promo-records.js';
import { validateStoreRecord } from '../../lib/db/store-schemas.js';

const MB = 1024 * 1024;

describe('프로모션 작성 구분·첨부 파일', () => {
  test('작성 구분에서 행사는 빠지지만 기존 행사 기록은 그대로 유효하다', () => {
    expect(PROMO_WRITE_KINDS).toEqual(['프로모션', '기타']);
    expect(PROMO_KINDS).toContain('행사');
    const legacy = { kind: '행사', title: '여름 행사', startDate: '2026-07-01' };
    expect(promoRecordError(legacy)).toBe('');
    expect(normalizePromoRecord(legacy).kind).toBe('행사');
  });

  test('첨부 파일은 정규화 후에도 보존되고, 없던 기록은 빈 목록이 된다', () => {
    const file = { id: 'f1', fileName: '안내.pdf', sizeBytes: 10, dataUrl: 'data:x;base64,AA==' };
    expect(normalizePromoRecord({ title: 'a', files: [file] }).files).toEqual([file]);
    expect(normalizePromoRecord({ title: 'a' }).files).toEqual([]);
    expect(validateStoreRecord('promo_records', { title: 'a', files: [file] })).toBeNull();
    expect(validateStoreRecord('promo_records', { title: 'a', files: 'x' })).toMatch('files');
  });

  test('허용 형식·합계 10MB·같은 이름을 검사한다', () => {
    expect(promoAttachmentError({ name: '기획.pptx', size: MB })).toBeNull();
    expect(promoAttachmentError({ name: '실행.exe', size: MB })).toMatch('지원하지 않는');
    expect(
      promoAttachmentError({ name: 'b.pdf', size: 3 * MB }, [
        { fileName: 'a.pdf', sizeBytes: 8 * MB },
      ])
    ).toMatch('합계 10MB');
    expect(
      promoAttachmentError({ name: 'a.pdf', size: MB }, [{ fileName: 'a.pdf', sizeBytes: MB }])
    ).toMatch('같은 이름');
  });
});
