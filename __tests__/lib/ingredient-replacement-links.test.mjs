/**
 * 식자재 관리 › 대체 연결 탭 — 연결 목록·이상 표시·수정 계획과 저장, 과거 원가 비교 반영.
 * 기대값은 손으로 계산했다.
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

let stores = {};
const rows = name => (stores[name] ??= []);
const runTransaction = jest.fn((storeNames, mode, work) => {
  const tx = {
    objectStore(name) {
      if (!storeNames.includes(name)) throw new Error(`unexpected store: ${name}`);
      return {
        put(record) {
          const idx = rows(name).findIndex(r => r.id === record.id);
          if (idx >= 0) rows(name)[idx] = record;
          else rows(name).push(record);
        },
      };
    },
  };
  work(tx);
  return Promise.resolve();
});
const assertActiveAdmin = jest.fn();

jest.unstable_mockModule('@/lib/db', () => ({
  hasStore: jest.fn(name => name in stores),
  getAll: jest.fn(name => Promise.resolve([...rows(name)])),
  runTransaction,
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin }));

const { buildReplacementLinks, planReplacementLinkChange, followReplacedBy, pickReplacementRows } =
  await import('@/lib/ingredient/replacement-links');
const { applyReplacementLinkChange, restoreReplacementLinkRows, getIngredientUsageCounts } =
  await import('@/lib/ingredient/replacement-link-edit');
const { buildCostComparisonPrices } = await import('@/lib/report/cost-comparison');

const NOW = '2026-12-17T00:00:00.000Z';
const ing = (id, productCode, extra = {}) => ({
  id,
  productCode,
  ingredientName: `이름${productCode}`,
  baseQuantity: 1000,
  baseUnitType: 'g',
  ...extra,
});
// OLD2 → OLD1 → NEW (대체할 때 OLD2의 replacedBy도 NEW로 바뀐 상태)
const chain = () => [
  ing(1, 'OLD2', { discontinued: true, replacedByProductCode: 'NEW' }),
  ing(2, 'OLD1', {
    discontinued: true,
    replacedByProductCode: 'NEW',
    replacedFromProductCode: 'OLD2',
  }),
  ing(3, 'NEW', { replacedFromProductCode: 'OLD1' }),
  ing(4, 'ETC'),
  ing(5, 'GONE', { discontinued: true }),
];
const fieldsOf = list =>
  Object.fromEntries(
    list.map(r => [r.productCode, [r.replacedFromProductCode || '', r.replacedByProductCode || '']])
  );
const applyPlan = (list, plan) => list.map(r => plan.rows.find(next => next.id === r.id) || r);

describe('buildReplacementLinks — 연결 목록', () => {
  test('이어진 연결은 한 쌍씩, 위쪽 재지정(OLD2.replacedBy=NEW)은 따로 세지 않는다', () => {
    const links = buildReplacementLinks(chain());
    expect(links.map(l => `${l.from.productCode}>${l.to.productCode}`).sort()).toEqual([
      'OLD1>NEW',
      'OLD2>OLD1',
    ]);
    const last = links.find(l => l.to.productCode === 'NEW');
    expect(last.chain.map(c => c.productCode)).toEqual(['OLD2', 'OLD1', 'NEW']);
    expect(last.from).toMatchObject({ name: '이름OLD1', active: false, exists: true });
    expect(last.to).toMatchObject({ active: true });
    expect(links.every(l => l.anomalies.length === 0)).toBe(true);
  });

  test('서로 가리키는 연결(블랙올리브 유형)은 두 쌍 모두 순환으로 표시한다', () => {
    const links = buildReplacementLinks([
      ing(45, 'A', { replacedFromProductCode: 'B', replacedByProductCode: 'B' }),
      ing(121, 'B', {
        discontinued: true,
        excluded: true,
        replacedFromProductCode: 'A',
        replacedByProductCode: 'A',
      }),
    ]);
    expect(links).toHaveLength(2);
    for (const link of links) expect(link.anomalies).toContain('서로를 가리킴(순환 연결)');
    const toOld = links.find(l => l.to.productCode === 'B');
    expect(toOld.anomalies).toContain(
      '이전 식자재는 사용 중인데 현재 식자재가 단종·숨김(방향 확인)'
    );
    const toActive = links.find(l => l.to.productCode === 'A');
    expect(toActive.anomalies).toContain('현재 식자재가 사용 중인데 B(으)로 대체됐다고 표시됨');
  });

  test('자기 자신·없는 코드·둘 다 사용 중·짝 안 맞음', () => {
    const links = buildReplacementLinks([
      ing(1, 'SELF', { replacedFromProductCode: 'SELF' }),
      ing(2, 'X', { replacedFromProductCode: 'MISSING' }),
      ing(3, 'P'),
      ing(4, 'Q', { replacedFromProductCode: 'P' }),
      ing(5, 'R', { discontinued: true, replacedByProductCode: 'S' }),
      ing(6, 'S'),
    ]);
    const by = key => links.find(l => `${l.from.productCode}>${l.to.productCode}` === key);
    expect(by('SELF>SELF').anomalies).toContain('자기 자신과 연결됨');
    expect(by('MISSING>X').anomalies).toEqual(['이전 식자재 코드 MISSING가 식자재 목록에 없음']);
    expect(by('P>Q').anomalies).toEqual([
      '이전·현재 식자재가 모두 사용 중(단종 안 됨)',
      '이전 식자재에 대체 대상 표시가 없음',
    ]);
    expect(by('R>S').anomalies).toEqual(['현재 식자재의 이전 식자재 기록은 없음(짝이 안 맞음)']);
  });
});

describe('planReplacementLinkChange — 검증', () => {
  test('자기 자신·없는 식자재·순환·이미 다른 곳에 연결된 식자재는 거절한다', () => {
    const list = chain();
    expect(() =>
      planReplacementLinkChange(list, { productCode: 'NEW', predecessorCode: 'NEW' }, NOW)
    ).toThrow('자기 자신을 이전 식자재로 지정할 수 없습니다.');
    expect(() =>
      planReplacementLinkChange(list, { productCode: 'NEW', predecessorCode: 'NOPE' }, NOW)
    ).toThrow('이전 식자재를 찾을 수 없습니다: NOPE');
    // OLD2 앞에 NEW를 두면 NEW → OLD2 → OLD1 → NEW 순환
    expect(() =>
      planReplacementLinkChange(list, { productCode: 'OLD2', predecessorCode: 'NEW' }, NOW)
    ).toThrow('순환 연결이 됩니다');
    // OLD1은 이미 NEW의 이전 식자재 — ETC 앞에 둘 수 없다
    expect(() =>
      planReplacementLinkChange(list, { productCode: 'ETC', predecessorCode: 'OLD1' }, NOW)
    ).toThrow('이미 NEW(으)로 대체 연결돼 있습니다');
    expect(() =>
      planReplacementLinkChange(list, { productCode: 'NEW', predecessorCode: 'OLD1' }, NOW)
    ).toThrow('이미 같은 이전 식자재로 연결돼 있습니다.');
    expect(() =>
      planReplacementLinkChange(
        [...list, ing(9, 'KG', { baseUnitType: 'ea' })],
        { productCode: 'ETC', predecessorCode: 'KG' },
        NOW
      )
    ).toThrow('단가 단위가 다른 식자재');
  });

  test('연결 해제: 현재 쪽 이전 기록과 이전 쪽 대체 표시를 함께 지우고, 더 위쪽은 끊긴 지점을 가리킨다', () => {
    const list = chain();
    const plan = planReplacementLinkChange(
      list,
      { productCode: 'NEW', predecessorCode: '', unlinkFrom: 'OLD1' },
      NOW
    );
    expect(fieldsOf(applyPlan(list, plan))).toMatchObject({
      OLD2: ['', 'OLD1'],
      OLD1: ['OLD2', ''],
      NEW: ['', ''],
    });
    expect(plan.rows.map(r => r.id).sort()).toEqual([1, 2, 3]);
    expect(plan.previousRows.map(r => r.id).sort()).toEqual([1, 2, 3]);
  });

  test('서로 가리키는 연결 정리: B의 이전 식자재(A)를 해제하면 A → B 한 방향만 남는다', () => {
    const list = [
      ing(45, 'A', { replacedFromProductCode: 'B', replacedByProductCode: 'B' }),
      ing(121, 'B', {
        discontinued: true,
        replacedFromProductCode: 'A',
        replacedByProductCode: 'A',
      }),
    ];
    const plan = planReplacementLinkChange(
      list,
      { productCode: 'B', predecessorCode: '', unlinkFrom: 'A' },
      NOW
    );
    const next = applyPlan(list, plan);
    expect(fieldsOf(next)).toEqual({ A: ['B', ''], B: ['', 'A'] });
    expect(buildReplacementLinks(next)).toEqual([
      expect.objectContaining({
        from: expect.objectContaining({ productCode: 'B' }),
        anomalies: [],
      }),
    ]);
  });

  test('이전 식자재 변경: 옛 연결을 풀고 새 이전 식자재 양쪽을 한 번에 고친다', () => {
    const list = chain();
    const plan = planReplacementLinkChange(
      list,
      { productCode: 'NEW', predecessorCode: 'GONE' },
      NOW
    );
    const next = applyPlan(list, plan);
    expect(fieldsOf(next)).toMatchObject({
      OLD2: ['', 'OLD1'],
      OLD1: ['OLD2', ''],
      GONE: ['', 'NEW'],
      NEW: ['GONE', ''],
      ETC: ['', ''],
    });
    expect(next.find(r => r.productCode === 'NEW').replacementAppliedAt).toBe(NOW);
    expect(next.find(r => r.productCode === 'GONE').replacementAppliedAt).toBe(NOW);
    expect(plan.warnings).toEqual([]);
    // 레시피 복구가 GONE을 NEW로 바꾼다
    expect(followReplacedBy('GONE', pickReplacementRows(next)).code).toBe('NEW');
  });

  test('새 연결 추가: 이전 식자재의 위쪽(by=이전 식자재)도 새 끝으로 옮긴다, 사용 중이면 경고', () => {
    const list = [
      ing(1, 'A', { discontinued: true, replacedByProductCode: 'B' }),
      ing(2, 'B', { replacedFromProductCode: 'A' }),
      ing(3, 'C'),
    ];
    const plan = planReplacementLinkChange(list, { productCode: 'C', predecessorCode: 'B' }, NOW);
    expect(fieldsOf(applyPlan(list, plan))).toEqual({
      A: ['', 'C'],
      B: ['A', 'C'],
      C: ['B', ''],
    });
    expect(plan.warnings).toEqual(['이전 식자재가 아직 사용 중입니다(단종 안 됨).']);
  });
});

describe('applyReplacementLinkChange — 저장', () => {
  beforeEach(() => {
    runTransaction.mockClear();
    assertActiveAdmin.mockReset();
    assertActiveAdmin.mockResolvedValue();
    stores = { cost_ingredients: chain(), menu_recipes: [], cost_recipe_groups: [] };
  });

  test('양쪽 식자재를 한 트랜잭션으로 고치고, 실행취소하면 원래대로 돌아간다', async () => {
    const before = structuredClone(stores.cost_ingredients);
    const result = await applyReplacementLinkChange({
      productCode: 'NEW',
      predecessorCode: 'GONE',
    });
    expect(assertActiveAdmin).toHaveBeenCalledWith('식자재 대체 연결 수정');
    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(runTransaction.mock.calls[0][0]).toEqual(['cost_ingredients']);
    expect(result.changes.map(c => c.productCode).sort()).toEqual(['GONE', 'NEW', 'OLD1', 'OLD2']);
    expect(fieldsOf(stores.cost_ingredients)).toMatchObject({
      GONE: ['', 'NEW'],
      NEW: ['GONE', ''],
    });

    await restoreReplacementLinkRows(result.previousRows);
    expect(stores.cost_ingredients).toEqual(before);
  });

  test('관리자가 아니면 저장하지 않는다', async () => {
    assertActiveAdmin.mockRejectedValue(new Error('권한 없음'));
    await expect(
      applyReplacementLinkChange({ productCode: 'NEW', predecessorCode: 'GONE' })
    ).rejects.toThrow('권한 없음');
    expect(runTransaction).not.toHaveBeenCalled();
  });

  test('사용처 수: 같은 레시피에 두 번 나와도 1개로 센다', async () => {
    stores.menu_recipes = [
      { id: 1, components: [{ productCode: 'new' }, { productCode: 'NEW' }] },
      { id: 2, components: [{ productCode: 'NEW' }] },
    ];
    stores.cost_recipe_groups = [{ id: 1, ingredients: [{ productCode: 'NEW' }] }];
    const counts = await getIngredientUsageCounts();
    expect(counts.get('NEW')).toEqual({ menuRecipe: 2, recipeGroup: 1, edge: 0 });
  });
});

describe('과거 원가 비교가 수정한 이전 식자재를 쓴다', () => {
  test('NEW의 이전 식자재를 OLD1 → GONE으로 바꾸면 그날 단가도 GONE 것을 쓴다', () => {
    const list = chain();
    // 기준일 파일: OLD1 6,000원/1000g, GONE 8,000원/1000g, NEW 없음
    const baseRowMap = new Map([
      ['OLD1', { priceWithTax: 6000 }],
      ['GONE', { priceWithTax: 8000 }],
    ]);
    const compare = ingredients =>
      buildCostComparisonPrices({
        ingredients,
        baseRowMap,
        latestRowMap: new Map([['NEW', { priceWithTax: 13000 }]]),
        latestIsCurrent: true,
        dates: { base: '2026-11-23', latest: '2026-12-16' },
      });
    // 수정 전: OLD1 6,000 ÷ 1000g = g당 6원
    expect(compare(list).before.get('NEW')).toMatchObject({
      unitPrice: 6,
      replacedFrom: { productCode: 'OLD1', name: '이름OLD1' },
    });
    const plan = planReplacementLinkChange(
      list,
      { productCode: 'NEW', predecessorCode: 'GONE' },
      NOW
    );
    // 수정 후: GONE 8,000 ÷ 1000g = g당 8원
    expect(compare(applyPlan(list, plan)).before.get('NEW')).toMatchObject({
      unitPrice: 8,
      replacedFrom: { productCode: 'GONE', name: '이름GONE' },
    });
  });
});
