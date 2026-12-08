import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from '@jest/globals';
import { buildPizzaSizeSeed } from '../../lib/archive/pizza-size-seed.js';
import { ALL_STORES } from '../../lib/db/constants.js';
import { SHARED_STORE_NAMES } from '../../lib/db/module-stores.js';

const read = path => readFileSync(resolve(path), 'utf8');

describe('브랜드별 피자 사이즈 아카이브', () => {
  test('최초 자료는 브랜드 16곳, 파일 표기 그대로', () => {
    const rows = buildPizzaSizeSeed('2026-12-08T00:00:00.000Z');
    expect(rows).toHaveLength(16);
    expect(new Set(rows.map(row => row.id)).size).toBe(16);
    const ours = rows.find(row => row.brandName === '7번가피자');
    expect(ours).toMatchObject({
      sizeS: '',
      sizeR: '11inch (약 28cm)',
      sizeL: '13inch (약 33cm)',
      sizeF: '',
      sizeP: '',
    });
    expect(rows.find(row => row.brandName === '파파존스').sizeF).toBe('14inch (약 35cm)');
    expect(rows.find(row => row.brandName === '노모어피자').sizeS).toBe('8inch (약 21cm)');
  });

  test('저장소는 상수·공유 목록·IndexedDB 스키마·서버 카탈로그에 모두 있다', () => {
    expect(ALL_STORES).toContain('archive_pizza_sizes');
    expect(SHARED_STORE_NAMES.has('archive_pizza_sizes')).toBe(true);
    expect(read('lib/db/schema/archive.js')).toContain("createObjectStore('archive_pizza_sizes'");
    expect(read('prisma/store-catalog.mjs')).toContain('archive_pizza_sizes: {');
  });

  test('쓰기는 모두 관리자 검사를 거치고, 메뉴에서 열린다', () => {
    const source = read('lib/archive/pizza-size-store.js');
    const writers = source.match(/export async function (import|add|update|remove)\w+/g) ?? [];
    expect(writers.length).toBe(4);
    expect((source.match(/await assertActiveAdmin\(/g) ?? []).length).toBe(writers.length);
    expect(read('lib/menu.js')).toContain("href: '/archive/pizza-size'");
    expect(read('app/archive/pizza-size/page.jsx')).toContain('const canEdit = ready && isAdmin');
  });
});
