import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

import {
  menuNamesBySalesCategory,
  salesCategoryOfMaster,
  salesDisplayNameOf,
} from '../../lib/sales/master-name-options.js';

describe('규칙 등록 자동완성 — 메뉴마스터 메뉴 후보', () => {
  test('메뉴마스터 대분류를 판매 분류 카테고리로 바꾼다', () => {
    expect(salesCategoryOfMaster('피자/프리미엄 스페셜')).toBe('피자');
    expect(salesCategoryOfMaster('피자/오리지널')).toBe('피자');
    expect(salesCategoryOfMaster('피자/하프앤하프')).toBe('하프앤하프');
    expect(salesCategoryOfMaster('1인피자')).toBe('1인피자');
    expect(salesCategoryOfMaster('소스')).toBe('사이드(소스)');
    expect(salesCategoryOfMaster('엣지')).toBe('엣지&도우');
    expect(salesCategoryOfMaster('세트박스')).toBe('세트메뉴');
    expect(salesCategoryOfMaster('기타')).toBeNull();
    expect(salesCategoryOfMaster('')).toBeNull();
  });

  test('판매 화면 이름은 사이즈(L/R) 접미사를 뗀 정규화 이름이다', () => {
    expect(salesDisplayNameOf({ menuName: '땅끝달콤고구마 피자 L', size: 'L' })).toBe(
      '땅끝달콤고구마 피자'
    );
    expect(salesDisplayNameOf({ menuName: '땅끝달콤고구마 피자 R', size: 'R' })).toBe(
      '땅끝달콤고구마 피자'
    );
    // 행의 size와 이름 끝이 다르면 떼지 않는다
    expect(salesDisplayNameOf({ menuName: '치즈볼 L', size: '' })).toBe('치즈볼 L');
    expect(salesDisplayNameOf({ menuName: ' 콜라  (500ml) ', size: '단일' })).toBe('콜라 500ml');
    expect(salesDisplayNameOf({})).toBe('');
  });

  test('카테고리별로 묶고 L/R 두 행은 한 이름으로 합친다', () => {
    const map = menuNamesBySalesCategory([
      { menuName: '땅끝달콤고구마 피자 L', size: 'L', category: '피자/프리미엄' },
      { menuName: '땅끝달콤고구마 피자 R', size: 'R', category: '피자/프리미엄' },
      { menuName: '콜라', size: '단일', category: '음료' },
      { menuName: '알 수 없음', category: '기타' },
      null,
    ]);
    expect([...map.get('피자')]).toEqual(['땅끝달콤고구마 피자']);
    expect([...map.get('음료')]).toEqual(['콜라']);
    expect(map.size).toBe(2);
    expect(menuNamesBySalesCategory(undefined).size).toBe(0);
  });

  test('자동완성 목록이 메뉴마스터 후보를 합치고, 읽기 실패해도 규칙 후보는 유지한다', () => {
    const src = readFileSync('lib/sales/suggest.js', 'utf8');
    expect(src).toMatch(
      /menuNamesBySalesCategory\(\s*asObjectArray\(await getAll\('menu_master'\)\)\s*\)/
    );
    expect(src).toMatch(/catch \{\s*\/\* 메뉴마스터를 못 읽어도/);
  });
});
