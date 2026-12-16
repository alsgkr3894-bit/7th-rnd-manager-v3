import { describe, expect, jest, test } from '@jest/globals';

const stores = {
  menu_recipes: [
    { id: 'r1', components: [{ productCode: '77', ingredientName: '수제소스', quantity: 10 }] },
    { id: 'r2', components: [{ productCode: 'CC1', ingredientName: '치즈', quantity: 5 }] },
  ],
  cost_recipe_groups: [],
  cost_edge_dough: [],
  nutrition_topping_master: [],
};

jest.unstable_mockModule('@/lib/db', () => ({
  getAll: async name => stores[name] || [],
  hasStore: () => true,
  runTransaction: jest.fn(),
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin: async () => {} }));
jest.unstable_mockModule('@/lib/price/price-events', () => ({ emitPriceChange: () => {} }));

const { planIngredientKeyRelink } = await import('../../lib/ingredient/product-replace.js');

describe('수동 식자재 이름 변경', () => {
  test('키가 같으면 기본으로는 아무것도 바꾸지 않는다', async () => {
    const plan = await planIngredientKeyRelink('77', '77', '수제 갈릭소스');
    expect(plan.menu_recipes).toEqual([]);
  });

  test('renameOnly면 같은 id를 쓰는 레시피 구성품 이름만 바꾼다', async () => {
    const plan = await planIngredientKeyRelink('77', '77', '수제 갈릭소스', { renameOnly: true });
    expect(plan.menu_recipes).toHaveLength(1);
    expect(plan.menu_recipes[0].components[0]).toMatchObject({
      productCode: '77',
      ingredientName: '수제 갈릭소스',
      quantity: 10,
    });
  });
});
