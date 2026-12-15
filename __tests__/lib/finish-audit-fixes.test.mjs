import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

// 2026-12-15 개발 마무리 전 전체 점검에서 나온 것들.
const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('데이터 손상 방지', () => {
  test('원가마진표 엣지 파생 행은 숨김 버튼이 없고, 숨김 처리도 거부한다', () => {
    expect(read('components/cost/margin/MarginRow.jsx')).toContain(
      'r.menuCode && !r.isDerivedEdge && onToggleHide'
    );
    expect(read('app/cost/margin/useMarginActions.js')).toContain(
      'if (!canEdit || r.isDerivedEdge) return;'
    );
  });

  test('엣지 새로 추가 시 같은 유형·규격이 있으면 덮어쓰지 않고 막는다', () => {
    const view = read('components/cost/manage/CommonManageView.jsx');
    expect(view).toContain(
      '!data.id && edges.some(e => e.edgeType === data.edgeType && e.size === data.size)'
    );
  });

  test('메뉴 수정 창의 단가 보정 칸 Esc는 수정 창까지 닫지 않는다', () => {
    const cell = read('components/menu-master/recipe/UnitPriceCell.jsx');
    expect(cell).toMatch(/e\.key === 'Escape'\) \{\s*e\.stopPropagation\(\);/);
  });

  test('추가토핑 원가 화면의 식자재 지우기·행 삭제는 확인을 받는다', () => {
    const page = read('app/cost/topping/page.jsx');
    expect(page).toContain('useConfirmDialog');
    expect(page).toContain('토핑을 삭제할까요?');
    expect(page).toContain('{confirmElement}');
  });
});
