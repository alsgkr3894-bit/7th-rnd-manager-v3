import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import {
  archiveDocumentError,
  dataUrlToBlob,
  parseArchiveDocumentName,
} from '../../lib/archive/document-store.js';
import { ALL_STORES } from '../../lib/db/constants.js';
import { SHARED_STORE_NAMES } from '../../lib/db/module-stores.js';

const read = path => readFileSync(resolve(path), 'utf8');

describe('아카이브 서류 보관함', () => {
  test('파일명에서 공문 구분과 날짜를 읽는다', () => {
    expect(parseArchiveDocumentName('공문(26-05-21) 26.05 신메뉴.pdf')).toEqual({
      kind: '공문',
      docDate: '2026-05-21',
    });
    expect(parseArchiveDocumentName('견적서.pdf')).toEqual({ kind: '기타', docDate: '' });
    expect(parseArchiveDocumentName('계약서(26-01-02).pdf')).toEqual({
      kind: '기타',
      docDate: '2026-01-02',
    });
  });

  test('PDF·이미지만, 10MB까지 받는다', () => {
    expect(archiveDocumentError({ name: 'a.PDF', size: 100 })).toBeNull();
    expect(archiveDocumentError({ name: 'a.hwp', size: 100 })).toMatch('지원하지 않는');
    expect(archiveDocumentError({ name: 'a.pdf', size: 11 * 1024 * 1024 })).toMatch('최대 10MB');
    expect(archiveDocumentError({ name: 'a.pdf', size: 0 })).toMatch('비어');
  });

  test('저장한 data URL을 같은 내용의 파일로 되돌린다', async () => {
    const blob = dataUrlToBlob(`data:application/pdf;base64,${btoa('%PDF-1.4')}`);
    expect(blob.type).toBe('application/pdf');
    expect(await blob.text()).toBe('%PDF-1.4');
  });

  test('저장소가 모두 등록되어 있고 쓰기는 관리자 검사를 거친다', () => {
    expect(ALL_STORES).toContain('archive_documents');
    expect(SHARED_STORE_NAMES.has('archive_documents')).toBe(true);
    expect(read('lib/db/schema/archive.js')).toContain("createObjectStore('archive_documents'");
    expect(read('prisma/store-catalog.mjs')).toContain('archive_documents: {');
    const source = read('lib/archive/document-store.js');
    expect((source.match(/await assertActiveAdmin\(/g) ?? []).length).toBe(3);
  });
});
