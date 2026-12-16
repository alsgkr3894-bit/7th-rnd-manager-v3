import { readFileSync } from 'fs';
import { resolve } from 'path';
import { jest } from '@jest/globals';
import {
  actionItems,
  brokenRefItems,
  discontinuedRefItems,
  INGREDIENT_ISSUE_LABELS,
  ingredientIssueItems,
  ISSUE_SOURCES,
  qualityItems,
  recipeIssueItems,
  sortIssues,
  systemItems,
} from '@/lib/issues/build';
import { findBrokenRecipeRefs } from '@/lib/issues/broken-refs';
import { runIssueSources } from '@/lib/issues/collect';
import { QUALITY_KINDS } from '@/lib/menu-master/data-quality';
import { ISSUE_KINDS } from '@/lib/menu-master/recipe-issues';
import { COST_COMMON_EDGES_ROUTE } from '@/lib/cost/routes';

const read = path => readFileSync(resolve(path), 'utf8');
const menu = { id: 3, menuCode: 'P-1-L', menuName: '피자', size: 'L' };

describe('통합 이슈함 항목', () => {
  test('레시피 이슈는 종류에 맞는 칸으로 바로 간다', () => {
    const items = recipeIssueItems(Object.values(ISSUE_KINDS).map(kind => ({ menu, kind })));
    expect(items.map(item => item.href.split('focus=')[1])).toEqual([
      'recipe',
      'missing-quantity',
      'missing-price',
      'price',
    ]);
    expect(items[0].title).toBe('피자 · L');
    expect(new Set(items.map(item => item.id)).size).toBe(items.length);
  });

  test('식자재에 없는 제품코드는 판매 중인 메뉴·공통묶음·엣지에서 찾는다', () => {
    const refs = findBrokenRecipeRefs({
      // 제품코드 없는 수동 식자재는 id로 연결된다
      ingredients: [{ id: 1, productCode: 'a1' }, { id: 105 }],
      menuMasters: [
        { menuCode: 'M1', menuName: '판매중' },
        { menuCode: 'M2', status: 'discontinued' },
        { menuCode: 'M3', hidden: true },
      ],
      menuRecipes: [
        { id: 1, menuCode: 'M1', components: [{ productCode: 'A1' }, { productCode: 'Z9' }] },
        { id: 2, menuCode: 'M2', components: [{ productCode: 'Z9' }] },
        { id: 3, menuCode: 'M3', components: [{ productCode: 'Z9' }] },
        { id: 4, menuCode: 'GONE', components: [{ productCode: 'Z9' }] },
        { id: 5, menuCode: 'M1', components: [{ ingredientName: '코드 없음' }] },
        { id: 6, menuCode: 'M1', components: [{ productCode: '105' }] },
      ],
      recipeGroups: [{ id: 7, name: '묶음', ingredients: [{ productCode: 'Z9' }] }],
      edges: [{ id: 8, edgeType: '치즈', size: 'L', components: [{ productCode: 'Z9' }] }],
    });
    expect(refs.map(ref => ref.key)).toEqual(['menu:1', 'menu:4', 'group:7', 'edge:8']);
    expect(brokenRefItems(refs).map(item => item.href)).toEqual([
      '/menu-master?menu=M1&focus=recipe',
      '/menu-master',
      '/cost/recipe',
      '/cost/recipe?tab=edges',
    ]);
  });

  test('단종·제외 식자재는 해당 필터에서 강조한다', () => {
    const base = { productCode: 'C1', ingredientName: '치즈', sampleMenuNames: ['가'] };
    const [discontinued, excluded] = discontinuedRefItems([
      { ...base, discontinued: true, menuRecipeCount: 2 },
      { ...base, productCode: 'C2', discontinued: false, edgeCount: 1 },
    ]);
    expect(discontinued.href).toContain('catFilter=__discontinued__');
    expect(discontinued.href).toContain('productCode=C1');
    expect(discontinued.detail).toContain('메뉴 레시피 2');
    expect(excluded.href).toContain('catFilter=__excluded__');
  });

  test('품질 점검은 다른 구분과 겹치지 않는 것만 낸다', () => {
    const issues = Object.values(QUALITY_KINDS).map(kind => ({
      kind,
      label: kind,
      menu,
      menuCode: menu.menuCode,
    }));
    const items = qualityItems({ issues });
    // 엣지 원가 누락은 레시피 이슈(엣지 제외)와 겹치지 않아 이슈함에 낸다(2026-12-16), 엣지 관리로 연결한다.
    expect(items.map(item => item.id.split(':')[1])).toEqual([
      'duplicate-code',
      'missing-edge-cost',
      'missing-nutrition',
      'missing-origin',
      'missing-allergen',
    ]);
    expect(items[1].href).toBe(COST_COMMON_EDGES_ROUTE);
    expect(items[2].href).toBe('/nutrition/menu?menuCode=P-1-L');
    expect(items[2].detail).toContain('+ 버튼으로 추가');
  });

  test('식자재는 행마다 한 항목이고 단가 변동만 있으면 참고로 둔다', () => {
    const items = ingredientIssueItems([
      { id: 1, productCode: 'C1', ingredientName: '치즈', issues: ['price-up'] },
      { id: 2, ingredientName: '소금', issues: ['price-down', 'no-unit'] },
    ]);
    expect(items.map(item => item.severity)).toEqual(['info', 'warn']);
    expect(items[1].detail).toBe('단가 인하, 포장수량 없음');
    expect(items[0].href).toContain('highlight=1');
  });

  test('식자재 이슈 이름은 식자재 관리의 이슈 탭과 같다', () => {
    const view = read('components/ingredient/IssuesView.jsx');
    for (const label of Object.values(INGREDIENT_ISSUE_LABELS)) {
      expect(view).toContain(`'${label}'`);
    }
    const keys = [...read('lib/ingredient/index.js').matchAll(/issues\.push\(([^)]*)\)/g)]
      .flatMap(match => [...match[1].matchAll(/'([a-z-]+)'/g)])
      .map(match => match[1]);
    expect(keys.length).toBeGreaterThan(5);
    for (const key of keys) expect(INGREDIENT_ISSUE_LABELS[key]).toBeDefined();
  });

  test('보내는 중인 변경은 알리지 않고, 실패·거절·보류만 알린다', () => {
    expect(systemItems({ sync: { pending: 3, consecutiveFailures: 0, deadLetters: 0 } })).toEqual(
      []
    );
    const items = systemItems({
      restore: { fileName: 'a.json', startedAt: '2026-01-02T00:00:00Z' },
      sync: { pending: 3, consecutiveFailures: 2, deadLetters: 1 },
      guardBlocked: true,
    });
    expect(items.map(item => item.id)).toEqual([
      'system:restore',
      'system:guard',
      'system:rejected',
      'system:pending',
    ]);
  });

  test('긴급한 것부터, 같으면 구분 순서', () => {
    const sorted = sortIssues([
      { severity: 'info', source: 'system', title: 'a' },
      { severity: 'warn', source: 'upload', title: 'b' },
      { severity: 'warn', source: 'recipe', title: 'c' },
      ...actionItems([{ id: 'x', severity: 'critical', title: 'd', href: '/' }]),
    ]);
    expect(sorted.map(item => item.title)).toEqual(['d', 'c', 'b', 'a']);
    expect(ISSUE_SOURCES.map(source => source.id)).toContain('upload');
  });
});

describe('통합 이슈함 수집', () => {
  test('못 읽은 구분은 0건이 아니라 확인 실패로 남고 나머지는 보인다', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await runIssueSources([
      { id: 'recipe', load: async () => [{ severity: 'warn', source: 'recipe', title: 'a' }] },
      {
        id: 'ingredient',
        load: async () => {
          throw new Error('읽기 실패');
        },
      },
    ]);
    warn.mockRestore();
    expect(result.items).toHaveLength(1);
    expect(result.failed).toEqual([{ id: 'ingredient', label: '식자재' }]);
    expect(result.checkedAt).toBeTruthy();
  });

  test('화면은 확인 실패를 따로 표시하고 돌아오면 다시 검사한다', () => {
    const page = read('app/issues/page.jsx');
    expect(page).toContain('확인하지 못한 구분');
    expect(page).toContain('useVisibilityRefresh(reload)');
    expect(page).toContain('getRoleSafeHref(item.href, canEdit)');
  });

  test('바로가기 대상 화면이 주소를 읽는다', () => {
    expect(read('app/nutrition/menu/page.jsx')).toContain("get('menuCode')");
    expect(read('app/ingredient/manage/useIngredientManagePageState.js')).toContain(
      "setTagFilter('all');"
    );
    expect(read('lib/menu.js')).toContain("href: '/issues'");
  });
});
