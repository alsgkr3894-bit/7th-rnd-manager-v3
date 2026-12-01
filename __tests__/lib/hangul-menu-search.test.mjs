import { readFileSync } from 'fs';
import { resolve } from 'path';
import { chosungQuery, toChosung } from '@/lib/search/hangul';
import { menuMasterHref, planMenuLink, readMenuLinkQuery } from '@/lib/menu-master/links';
import { filterPaletteItems } from '@/components/command-palette/paletteUtils';
import { mapPaletteMenus } from '@/hooks/usePaletteItems';

describe('초성 검색', () => {
  test('완성형 한글만 초성으로 바꾼다', () => {
    expect(toChosung('고르곤졸라 L 2개')).toBe('ㄱㄹㄱㅈㄹ L 2ㄱ');
    expect(toChosung('꿀빵')).toBe('ㄲㅃ');
    expect(toChosung(null)).toBe('');
  });

  test('자음만 두 글자 이상일 때 초성 검색어로 본다', () => {
    expect(chosungQuery('ㄱㄹ')).toBe('ㄱㄹ');
    expect(chosungQuery('ㄱ ㄹ')).toBe('ㄱㄹ');
    expect(chosungQuery('ㄱ')).toBeNull();
    expect(chosungQuery('고ㄹ')).toBeNull();
    expect(chosungQuery('ab')).toBeNull();
  });

  test('입력기가 합친 겹받침 글자는 두 자음으로 나눈다', () => {
    expect(chosungQuery('ㄱㄺㅈㄹ')).toBe('ㄱㄹㄱㅈㄹ');
    expect(chosungQuery('ㄳ')).toBe('ㄱㅅ');
    expect(chosungQuery('ㅄ')).toBe('ㅂㅅ');
  });

  const items = [
    { kind: 'menuRecord', label: '고르곤졸라 피자 L', sub: '피자 · P-001-L', href: '/a' },
    { kind: 'ingredient', label: '모짜렐라 치즈', sub: '치즈 · CC1', href: '/b' },
  ];
  const search = query => filterPaletteItems(items, items, query).map(item => item.href);

  test('통합 검색은 초성·겹받침·부분 글자·코드로 찾는다', () => {
    expect(search('ㄱㄹㄱㅈㄹ')).toEqual(['/a']);
    expect(search('ㄱㄺㅈㄹ')).toEqual(['/a']);
    expect(search('ㅈㄹㅍㅈ')).toEqual(['/a']);
    expect(search('ㅁㅉㄹ')).toEqual(['/b']);
    expect(search('고르곤')).toEqual(['/a']);
    expect(search('p-001')).toEqual(['/a']);
  });

  test('초성은 이름만 비교한다', () => {
    expect(search('ㅍㅈㅍ')).toEqual([]);
  });
});

describe('통합 검색의 메뉴', () => {
  test('판매 중인 메뉴만, 코드마다 하나씩', () => {
    const mapped = mapPaletteMenus([
      { menuCode: 'P-1', menuName: '가', category: '피자', status: 'active' },
      { menuCode: 'P-1', menuName: '가 중복', category: '피자', status: 'active' },
      { menuCode: 'P-2', menuName: '단종', status: 'discontinued' },
      { menuCode: 'P-3', menuName: '숨김', status: 'active', hidden: true },
      { menuName: '코드 없음' },
    ]);
    expect(mapped.map(item => item.href)).toEqual(['/menu-master?menu=P-1']);
    expect(mapped[0].kind).toBe('menuRecord');
  });
});

describe('메뉴마스터 바로가기', () => {
  const rows = [
    { id: 1, menuCode: 'P-1' },
    { id: 2, menuCode: 'P-2' },
  ];
  const query = (code, focus) =>
    readMenuLinkQuery(new URL(menuMasterHref(code, focus), 'http://x').searchParams);

  test('주소를 만들고 다시 읽는다', () => {
    expect(menuMasterHref('P-1')).toBe('/menu-master?menu=P-1');
    expect(menuMasterHref('P-1', 'price')).toBe('/menu-master?menu=P-1&focus=price');
    expect(menuMasterHref('P-1', 'unknown')).toBe('/menu-master?menu=P-1');
    expect(readMenuLinkQuery(new URLSearchParams('focus=price'))).toBe('');
  });

  test('위치가 있으면 편집 권한이 있을 때만 수정 창을 연다', () => {
    const base = { rows, query: query('P-1', 'price') };
    expect(planMenuLink({ ...base, canEdit: true }).openFocus).toBe('price');
    expect(planMenuLink({ ...base, canEdit: false }).openFocus).toBeNull();
    expect(planMenuLink({ rows, query: query('P-1'), canEdit: true }).openFocus).toBeNull();
  });

  test('다른 입력 창이 열려 있으면 바꾸지 않는다', () => {
    const base = { rows, query: query('P-1', 'recipe'), canEdit: true };
    expect(planMenuLink({ ...base, editRow: rows[1] })).toMatchObject({
      blocked: true,
      openFocus: null,
    });
    expect(planMenuLink({ ...base, addOpen: true }).blocked).toBe(true);
    expect(planMenuLink({ ...base, editRow: rows[0] }).blocked).toBe(false);
  });

  test('없는 코드는 알려 주기만 한다', () => {
    expect(planMenuLink({ rows, query: query('X'), canEdit: true })).toEqual({
      found: false,
      menuCode: 'X',
    });
  });

  test('수정 창은 메뉴가 바뀌면 새로 연다', () => {
    expect(readFileSync(resolve('components/menu-master/MenuMasterDialogs.jsx'), 'utf8')).toContain(
      'key={editRow.id ?? editRow.menuCode}'
    );
  });
});
