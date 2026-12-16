import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

let stores = {};
const added = [];
const upserted = [];

jest.unstable_mockModule('@/lib/db', () => ({
  getAll: jest.fn(async name => stores[name] || []),
  getByIndex: jest.fn(async (name, _index, code) =>
    (stores[name] || []).filter(r => r.menuCode === code)
  ),
  hasStore: () => true,
  runTransaction: jest.fn(async (_stores, _mode, fn) =>
    fn({ objectStore: () => ({ add: row => added.push(row), delete: () => {} }) })
  ),
}));
jest.unstable_mockModule('@/lib/active-brand', () => ({ getActiveBrandId: () => 'main' }));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin: async () => {} }));
jest.unstable_mockModule('@/lib/menu-master/store', () => ({
  getAllMenuMaster: async () => stores.menu_master || [],
}));
jest.unstable_mockModule('@/lib/menu-recipes', () => ({
  getAllMenuRecipes: async () => [],
  upsertMenuRecipe: async row => upserted.push(row),
}));

const {
  buildRecipeRestorePlan,
  describeRecipeRestorePlan,
  diffRecipeVersions,
  restoreRecipeFromVersion,
  saveRecipeVersionSnapshot,
} = await import('../../lib/menu-master/recipe-versions.js');

const MENU = { menuCode: 'P-PR-002-R', menuName: '프리미엄피자', category: '피자', size: 'R' };

beforeEach(() => {
  added.length = 0;
  upserted.length = 0;
  stores = { menu_master: [MENU], cost_recipe_groups: [], cost_ingredients: [] };
});

describe('버그2 — 같은 식자재 여러 줄의 변경이 이력 비교에서 사라지던 문제', () => {
  const ranch = (quantity, code = 'RANCH-01') => ({
    productCode: code,
    ingredientName: '랜치소스',
    quantity,
    unitPrice: 8.6,
  });

  test('P-PR-002-R 랜치소스 60g+20g 중 첫 줄 60→70g: 변경 목록에 그 줄이 나온다(+86원)', () => {
    const before = { totalCost: 688, components: [ranch(60), ranch(20)] };
    const after = { totalCost: 774, components: [ranch(70), ranch(20)] };
    const diff = diffRecipeVersions(before, after);

    expect(diff.costDelta).toBe(86);
    expect(diff.added).toHaveLength(0);
    expect(diff.removed).toHaveLength(0);
    expect(diff.changed).toHaveLength(1);
    expect(diff.changed[0]).toMatchObject({
      line: 1,
      label: '랜치소스 (1번째 줄)',
      before: { quantity: 60 },
      after: { quantity: 70 },
    });
    expect(Math.round(diff.changed[0].subtotalDelta)).toBe(86);
  });

  test('P-PR-002-L 랜치소스 90g+30g 두 줄이 모두 바뀌면 두 줄 모두 나온다', () => {
    const diff = diffRecipeVersions(
      { components: [ranch(90), ranch(30)] },
      { components: [ranch(100), ranch(40)] }
    );
    expect(diff.changed.map(c => [c.line, c.before.quantity, c.after.quantity])).toEqual([
      [1, 90, 100],
      [2, 30, 40],
    ]);
    expect(new Set(diff.changed.map(c => c.key)).size).toBe(2);
  });

  test('같은 식자재 줄이 하나 늘거나 줄면 그 줄이 추가/삭제로 잡힌다', () => {
    const more = diffRecipeVersions(
      { components: [ranch(90)] },
      { components: [ranch(90), ranch(30)] }
    );
    expect(more.added.map(c => c.quantity)).toEqual([30]);
    expect(more.changed).toHaveLength(0);

    const less = diffRecipeVersions(
      { components: [ranch(90), ranch(30)] },
      { components: [ranch(90)] }
    );
    expect(less.removed.map(c => c.quantity)).toEqual([30]);
  });
});

describe('버그3 — 공통묶음 구성을 스냅샷에 남기고, 복구 시 달라졌으면 알린다', () => {
  const groupNow = {
    id: 7,
    name: '피자R 공통',
    ingredients: [
      { productCode: 'DOUGH', ingredientName: '도우', quantities: { R: 1 }, unitType: 'ea' },
      { productCode: 'CHEESE', ingredientName: '치즈', quantities: { R: 120 }, unitType: 'g' },
    ],
  };

  test('저장 시 선택한 공통묶음의 이름·구성·수량을 함께 기록한다', async () => {
    stores.cost_recipe_groups = [groupNow];
    const record = await saveRecipeVersionSnapshot({
      menuCode: MENU.menuCode,
      components: [],
      selectedRecipeGroupIds: ['7'],
    });
    expect(record.recipeGroupSnapshots).toEqual([
      {
        id: '7',
        name: '피자R 공통',
        ingredients: [
          { productCode: 'DOUGH', ingredientName: '도우', quantities: { R: 1 }, unitType: 'ea' },
          { productCode: 'CHEESE', ingredientName: '치즈', quantities: { R: 120 }, unitType: 'g' },
        ],
      },
    ]);
    expect(added[0].recipeGroupSnapshots).toBe(record.recipeGroupSnapshots);
  });

  test('저장 이후 공통묶음 수량이 바뀌었으면 차이를 보여주고 주의 표시한다', () => {
    const version = {
      menuCode: MENU.menuCode,
      components: [],
      selectedRecipeGroupIds: ['7'],
      recipeGroupSnapshots: [
        {
          id: '7',
          name: '피자R 공통',
          ingredients: [
            { productCode: 'DOUGH', ingredientName: '도우', quantities: { R: 1 }, unitType: 'ea' },
            {
              productCode: 'CHEESE',
              ingredientName: '치즈',
              quantities: { R: 100 },
              unitType: 'g',
            },
          ],
        },
      ],
    };
    const plan = buildRecipeRestorePlan({ version, menus: [MENU], groups: [groupNow] });
    expect(plan.needsAttention).toBe(true);
    expect(plan.groupChecks[0]).toMatchObject({ status: 'changed' });
    expect(plan.groupChecks[0].differences).toEqual([
      { kind: 'changed', ingredientName: '치즈', before: 'R 100 g', after: 'R 120 g' },
    ]);
    const message = describeRecipeRestorePlan(plan).join('\n');
    expect(message).toContain('저장 당시와 구성이 다름');
    expect(message).toContain('변경: 치즈 R 100 g → R 120 g');
  });

  test('같은 구성이면 주의 표시 없이 복구한다', () => {
    const version = {
      menuCode: MENU.menuCode,
      components: [],
      selectedRecipeGroupIds: ['7'],
      recipeGroupSnapshots: [{ id: '7', name: '피자R 공통', ingredients: groupNow.ingredients }],
    };
    const plan = buildRecipeRestorePlan({ version, menus: [MENU], groups: [groupNow] });
    expect(plan.groupChecks[0].status).toBe('same');
    expect(plan.needsAttention).toBe(false);
  });

  test('예전 스냅샷(구성 기록 없음)은 "당시 공통묶음 구성 기록 없음 — 현재 구성 적용"으로 경고한다', () => {
    const version = { menuCode: MENU.menuCode, components: [], selectedRecipeGroupIds: ['7'] };
    const plan = buildRecipeRestorePlan({ version, menus: [MENU], groups: [groupNow] });
    expect(plan.groupChecks[0].status).toBe('no-record');
    expect(plan.needsAttention).toBe(true);
    expect(describeRecipeRestorePlan(plan).join('\n')).toContain(
      '피자R 공통: 당시 공통묶음 구성 기록 없음 — 현재 구성 적용'
    );
  });

  test('공통묶음이 지금은 삭제됐으면 적용되지 않는다고 알린다', () => {
    const version = { menuCode: MENU.menuCode, components: [], selectedRecipeGroupIds: ['7'] };
    const plan = buildRecipeRestorePlan({ version, menus: [MENU], groups: [] });
    expect(plan.groupChecks[0].status).toBe('deleted');
    expect(describeRecipeRestorePlan(plan).join('\n')).toContain('삭제되어 적용되지 않음');
  });
});

describe('버그4 — 식자재 대체 후 과거 이력 복구 시 옛 코드가 되살아나던 문제', () => {
  const ingredients = [
    {
      productCode: 'OLD-1',
      ingredientName: '구 랜치소스',
      discontinued: true,
      excluded: true,
      replacedByProductCode: 'new-1',
    },
    { productCode: 'NEW-1', ingredientName: '신 랜치소스' },
    { productCode: 'GONE-1', ingredientName: '단종 올리브', discontinued: true },
  ];
  const version = {
    menuCode: MENU.menuCode,
    components: [
      { productCode: 'OLD-1', ingredientName: '구 랜치소스', quantity: 60, unitPrice: 8.6 },
      { productCode: 'GONE-1', ingredientName: '단종 올리브', quantity: 10, unitPrice: 20 },
      { productCode: 'KEEP-1', ingredientName: '치즈', quantity: 100, unitPrice: 15 },
    ],
    selectedRecipeGroupIds: [],
  };

  test('대체 연결을 따라 현재 코드로 바꾸고, 대체 없는 단종은 경고한다', () => {
    const plan = buildRecipeRestorePlan({ version, menus: [MENU], ingredients });
    expect(plan.components.map(c => c.productCode)).toEqual(['NEW-1', 'GONE-1', 'KEEP-1']);
    expect(plan.components[0]).toMatchObject({ ingredientName: '신 랜치소스', quantity: 60 });
    expect(plan.substitutions).toEqual([
      {
        line: 1,
        fromCode: 'OLD-1',
        fromName: '구 랜치소스',
        toCode: 'NEW-1',
        toName: '신 랜치소스',
        targetMissing: false,
      },
    ]);
    expect(plan.discontinued).toEqual([
      { line: 2, productCode: 'GONE-1', ingredientName: '단종 올리브' },
    ]);
    const message = describeRecipeRestorePlan(plan).join('\n');
    expect(message).toContain('1번째 줄 구 랜치소스 (OLD-1) → 신 랜치소스 (NEW-1)');
    expect(message).toContain('2번째 줄 단종 올리브 (GONE-1)');
  });

  test('여러 단계 대체(A→B→C)도 끝까지 따라가고, 순환이면 복구를 막는다', () => {
    const chain = [
      { productCode: 'A', replacedByProductCode: 'B', discontinued: true },
      { productCode: 'B', replacedByProductCode: 'C', discontinued: true },
      { productCode: 'C', ingredientName: '최신' },
    ];
    const v = { menuCode: MENU.menuCode, components: [{ productCode: 'A', quantity: 1 }] };
    expect(
      buildRecipeRestorePlan({ version: v, menus: [MENU], ingredients: chain }).components[0]
        .productCode
    ).toBe('C');

    const loop = [
      { productCode: 'A', replacedByProductCode: 'B' },
      { productCode: 'B', replacedByProductCode: 'A' },
    ];
    expect(() => buildRecipeRestorePlan({ version: v, menus: [MENU], ingredients: loop })).toThrow(
      '순환'
    );
  });

  test('복구는 현재 코드로 저장하고, 이력 원본은 바꾸지 않는다', async () => {
    stores.cost_ingredients = ingredients;
    const original = JSON.stringify(version);
    const result = await restoreRecipeFromVersion(version);
    expect(result).toEqual({ menuCode: MENU.menuCode, restoredCount: 3, substitutedCount: 1 });
    expect(upserted[0].components.map(c => c.productCode)).toEqual(['NEW-1', 'GONE-1', 'KEEP-1']);
    expect(JSON.stringify(version)).toBe(original);
  });

  test('메뉴마스터에 없는 메뉴는 여전히 복구를 거부한다', async () => {
    stores.menu_master = [];
    await expect(restoreRecipeFromVersion(version)).rejects.toThrow(
      '메뉴마스터에서 이 메뉴를 찾을 수 없습니다'
    );
    expect(upserted).toHaveLength(0);
  });
});

describe('복구 화면 연결', () => {
  test('복구 전에 미리보기 내용을 확인창으로 보여주고, 취소하면 복구하지 않는다', () => {
    const src = read('components/menu-master/MenuRecipeOrphanBanner.jsx');
    expect(src).toContain('useConfirmDialog');
    expect(src).toContain('previewRecipeRestore(orphan.lastGoodVersion)');
    expect(src).toContain('describeRecipeRestorePlan(plan)');
    expect(src).toMatch(/if \(!confirmed\) return;[\s\S]*restoreRecipeFromVersion/);
    expect(src).toContain('{confirmElement}');
  });
});
