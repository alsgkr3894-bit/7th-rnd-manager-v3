import { describe, expect, test } from '@jest/globals';
import {
  DATA_FIX_STORES,
  buildDataFixPlan,
  describeCostImpact,
} from '@/app/settings/system/_system-settings/dataFix20261216Plan';

const NOW = '2026-12-16T09:00:00.000Z';

function manual(id, ingredientName, priceOverride, baseQuantity, baseUnitType = '개') {
  return {
    id,
    note: '',
    tags: [],
    scope: '범용',
    category: '음료',
    isManual: true,
    allergens: [],
    updatedAt: '2026-12-15T01:06:40.289Z',
    productCode: null,
    baseQuantity,
    baseUnitType,
    discontinued: false,
    priceOverride,
    ingredientName,
  };
}

function coded(id, productCode, ingredientName) {
  return { ...manual(id, ingredientName, null, 1000, 'g'), isManual: false, productCode };
}

function line(productCode, ingredientName, extra = {}) {
  return { note: '', unit: '개', quantity: 1, unitPrice: 1, productCode, ingredientName, ...extra };
}

function recipe(id, menuCode, menuName, components, extra = {}) {
  return {
    id,
    kind: 'side',
    note: '',
    size: '단일',
    source: 'menu-recipes',
    brandId: 'main',
    category: '음료',
    menuCode,
    menuName,
    updatedAt: '2026-12-15T01:07:43.818Z',
    components,
    displayGroupKey: menuCode,
    selectedRecipeGroupIds: [],
    ...extra,
  };
}

function fixture() {
  return {
    cost_ingredients: [
      manual(107, '양파', 12180, 12750, 'g'),
      manual(111, '코카콜라 500ml', 17974, 24),
      manual(160, '코카콜라 제로 1.25L', 15664, 12, 'g'),
      manual(162, '스프라이트 355ml', 14520, 24),
      manual(165, '스프라이트 500ml', 15664, 24),
      manual(170, '파슬리', 1000, 100, 'g'),
      manual(171, '중복이름', 1000, 10),
      manual(172, '중복이름', 2000, 10),
      coded(96, 'CC111930', '삼발이(500ea/ )_PK'),
      coded(40, 'CC310572', '베이컨'),
      coded(41, 'CC320897', '스위트콘'),
      coded(42, 'CC999001', '탈각새우'),
      coded(43, '31002132', '도우 L'),
    ],
    menu_recipes: [
      recipe(81, 'D-SPR-001-355', '스프라이트355ml', [
        line('165', '스프라이트 500ml', { unitPrice: 652.6666666666666 }),
      ]),
      recipe(82, 'D-SPR-001-500', '스프라이트500ml', [line('165', '스프라이트 500ml')]),
      recipe(8, 'D-CZ-001-1250', '코카콜라제로1.25L', [
        line('160', '코카콜라 제로 1.25L', { unit: 'g' }),
      ]),
      recipe(
        61,
        'SET-FAM-001-R',
        '패밀리박스 R',
        [
          line('CC310572', '씨제이 베이컨', { unit: 'g', quantity: 20 }),
          line(null, '양파', { unit: 'g', quantity: 30 }),
          line(null, '코카콜라 500ml', { unit: 'g', unitPrice: 748.9 }),
        ],
        { size: 'R', selectedRecipeGroupIds: ['2'] }
      ),
      recipe(12, 'P-POT-R', '포테이토 피자 R', [
        line('CC320897', '냉동 스위트콘', { unit: 'g', quantity: 15 }),
        line('', '양파', { unit: 'g', quantity: 25 }),
        line(null, '파슬리', { unit: 'g', quantity: 1 }),
        line('CC999001', '탈각 새우', { unit: 'g', quantity: 10 }),
        line(null, '중복이름'),
      ]),
    ],
    cost_recipe_groups: [
      {
        id: 2,
        name: '기본제공품목',
        sizes: ['L', 'R'],
        description: '',
        updatedAt: '2026-06-19T05:33:20.482Z',
        defaultCategories: ['피자'],
        ingredients: [
          {
            unitType: 'g',
            quantities: { L: '3', R: '2' },
            productCode: 'CC111930',
            ingredientName: '삼발이(500ea/ )_PK',
          },
        ],
      },
      {
        id: 4,
        name: '피자L도우+박스',
        sizes: ['L'],
        description: '',
        updatedAt: '2026-06-19T05:33:20.482Z',
        defaultCategories: ['피자'],
        ingredients: [
          {
            unitType: '개',
            quantities: { L: '1' },
            productCode: '31002132',
            ingredientName: '도우(L)',
          },
        ],
      },
    ],
    cost_edge_dough: [
      {
        id: 3,
        note: '',
        size: 'L',
        edgeCode: 'ED-TH-L',
        edgeType: '씬',
        updatedAt: '2026-12-01T00:00:00.000Z',
        components: [line('31002132', '도우(L)', { quantity: -1 })],
        marginSuffix: '',
        expandInMargin: false,
      },
    ],
  };
}

function applyRows(rows, plan) {
  return Object.fromEntries(
    Object.entries(rows).map(([store, list]) => [
      store,
      list.map(row => plan.rows.find(e => e.store === store && e.id === row.id)?.after ?? row),
    ])
  );
}

const byFix = list => list.reduce((acc, c) => ({ ...acc, [c.fix]: (acc[c.fix] || 0) + 1 }), {});

describe('데이터 보정 2026-12-16 계획', () => {
  test('승인된 4종 변경만 만든다', () => {
    const rows = fixture();
    const plan = buildDataFixPlan(rows, { now: NOW });
    expect(byFix(plan.changes)).toEqual({ 1: 3, 2: 4, 3: 3, 4: 4 });
    expect(plan.conflicts).toHaveLength(1);
    expect(plan.conflicts[0]).toMatchObject({ fix: 3, ingredientName: '중복이름' });
    expect(plan.skipped.map(s => s.ingredientName).sort()).toEqual(['탈각 새우', '파슬리']);
    expect(plan.rows.every(entry => DATA_FIX_STORES.includes(entry.store))).toBe(true);
  });

  test('스프라이트355ml만 162로 연결되고 원가가 652.67 → 605원', () => {
    const plan = buildDataFixPlan(fixture(), { now: NOW });
    const sprite = plan.rows.find(e => e.store === 'menu_recipes' && e.id === 81).after;
    expect(sprite.components[0]).toMatchObject({
      productCode: '162',
      ingredientName: '스프라이트 355ml',
      unitPrice: 605,
      quantity: 1,
    });
    expect(sprite.updatedAt).toBe(NOW);
    const codeChange = plan.changes.find(c => c.fix === 1 && c.field === 'productCode');
    expect(describeCostImpact(codeChange)).toBe('652.67원 → 605원');
    expect(plan.rows.some(e => e.store === 'menu_recipes' && e.id === 82)).toBe(false);
  });

  test('단위 g→개 · 연결 키 · 이름 통일', () => {
    const plan = buildDataFixPlan(fixture(), { now: NOW });
    const after = store => id => plan.rows.find(e => e.store === store && e.id === id).after;
    expect(after('cost_ingredients')(160).baseUnitType).toBe('개');
    expect(after('menu_recipes')(8).components[0].unit).toBe('개');
    const family = after('menu_recipes')(61).components;
    expect(family[2]).toMatchObject({ unit: '개', productCode: '111', unitPrice: 748.9 });
    expect(family[1]).toMatchObject({ productCode: '107', unit: 'g', quantity: 30 });
    expect(family[0].ingredientName).toBe('베이컨');
    expect(after('cost_recipe_groups')(2).ingredients[0]).toMatchObject({
      unitType: '개',
      quantities: { L: '3', R: '2' },
    });
    expect(after('cost_recipe_groups')(4).ingredients[0].ingredientName).toBe('도우 L');
    expect(after('cost_edge_dough')(3).components[0]).toMatchObject({
      ingredientName: '도우 L',
      quantity: -1,
    });
    const potato = after('menu_recipes')(12).components;
    expect(potato.map(c => [c.productCode, c.ingredientName])).toEqual([
      ['CC320897', '스위트콘'],
      ['107', '양파'],
      [null, '파슬리'],
      ['CC999001', '탈각 새우'],
      [null, '중복이름'],
    ]);
  });

  test('다시 실행하면 바꿀 것이 없다(멱등)', () => {
    const rows = fixture();
    const first = buildDataFixPlan(rows, { now: NOW });
    const again = buildDataFixPlan(applyRows(rows, first), { now: NOW });
    expect(again.changes).toEqual([]);
    expect(again.rows).toEqual([]);
    expect(byFix(again.done)).toEqual({ 1: 1, 2: 4 });
  });

  test('누가 이미 다른 값으로 고친 항목은 건너뛰고 보고한다', () => {
    const rows = fixture();
    rows.menu_recipes[0].components[0].ingredientName = '스프라이트 캔';
    rows.menu_recipes[2].components[0].unit = 'ml';
    const plan = buildDataFixPlan(rows, { now: NOW });
    expect(plan.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fix: 1, recordId: 81 }),
        expect.objectContaining({ fix: 2, field: 'unit', actual: 'ml' }),
      ])
    );
    expect(plan.rows.some(e => e.store === 'menu_recipes' && [8, 81].includes(e.id))).toBe(false);
  });

  test('입력 행을 바꾸지 않는다', () => {
    const rows = fixture();
    const snapshot = JSON.stringify(rows);
    const plan = buildDataFixPlan(rows, { now: NOW });
    expect(JSON.stringify(rows)).toBe(snapshot);
    for (const entry of plan.rows) {
      const original = rows[entry.store].find(row => row.id === entry.id);
      expect(entry.before).toBe(original);
    }
  });

  test('저장소 행이 없으면 멈춘다', () => {
    const rows = fixture();
    delete rows.cost_edge_dough;
    expect(() => buildDataFixPlan(rows, { now: NOW })).toThrow('cost_edge_dough');
  });
});
