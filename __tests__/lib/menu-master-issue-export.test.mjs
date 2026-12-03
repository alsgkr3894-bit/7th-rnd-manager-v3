import { readFileSync } from 'node:fs';
import {
  ALLERGEN_HEADER,
  buildMenuMasterCsvRows,
  buildMenuMasterIssueCsvRows,
} from '../../app/menu-master/menuMasterExport.js';
import { ISSUE_KINDS } from '../../lib/menu-master/recipe-issues.js';

const menu = (menuCode, menuName, extra = {}) => ({
  menuCode,
  menuName,
  category: '피자',
  size: 'L',
  ...extra,
});

describe('메뉴마스터 내보내기', () => {
  test('이슈 목록 CSV는 이슈 종류와 한 메뉴의 이슈 수를 함께 담는다', () => {
    const rows = buildMenuMasterIssueCsvRows([
      { menu: menu('P-1', '불고기'), kind: ISSUE_KINDS.NEEDS_QUANTITY },
      { menu: menu('P-1', '불고기'), kind: ISSUE_KINDS.NEEDS_PRICE },
      { menu: menu('P-2', '콤비', { size: '' }), kind: ISSUE_KINDS.NO_PRICE },
    ]);
    expect(rows[0]).toEqual(['메뉴코드', '메뉴명', '규격', '카테고리', '이슈', '메뉴 이슈 수']);
    expect(rows[1]).toEqual(['P-1', '불고기', 'L', '피자', '수량 누락', 2]);
    expect(rows[2]).toEqual(['P-1', '불고기', 'L', '피자', '단가 누락', 2]);
    expect(rows[3]).toEqual(['P-2', '콤비', '', '피자', '판매가 누락', 1]);
  });

  test('깨진 입력에도 헤더만 있는 CSV를 만든다', () => {
    expect(buildMenuMasterIssueCsvRows(null)).toHaveLength(1);
    expect(buildMenuMasterIssueCsvRows([null, {}])).toHaveLength(1);
  });

  test('알레르기 열 이름이 집계 범위(기본 레시피 기준)를 밝힌다', () => {
    const rows = buildMenuMasterCsvRows([menu('P-1', '불고기')], { menuAllergenMap: new Map() });
    expect(ALLERGEN_HEADER).toBe('기본 레시피 기준 알레르기');
    expect(rows[0]).toContain(ALLERGEN_HEADER);
    expect(rows[0]).not.toContain('알레르기');
  });

  test('내보내기 버튼은 CSV임과 대상 건수를 보여준다', () => {
    const src = readFileSync('components/menu-master/MenuMasterHeaderActions.jsx', 'utf8');
    expect(src).not.toContain('엑셀로 내보내기');
    expect(src).toContain('필터 결과 CSV · {exportCount}개');
  });
});
