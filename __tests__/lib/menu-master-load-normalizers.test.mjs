import { readFileSync } from 'fs';
import { resolve } from 'path';
import { jest } from '@jest/globals';
import {
  createNormalizerGate,
  NORMALIZER_WATCHED_STORES,
} from '@/lib/menu-master/load-normalizers';

function setup({ fail = false } = {}) {
  const revisions = new Map();
  const first = jest.fn(async () => {});
  const second = jest.fn(async () => {
    if (fail) throw new Error('boom');
  });
  const onError = jest.fn();
  let dbName = 'db-main';
  const run = createNormalizerGate({
    openDb: async () => ({ name: dbName }),
    revision: (name, store) => revisions.get(`${name}/${store}`) || 0,
    steps: [
      ['첫째', first],
      ['둘째', second],
    ],
    onError,
  });
  return {
    run,
    first,
    second,
    onError,
    bump: store => revisions.set(`${dbName}/${store}`, Math.random()),
    useDb: name => (dbName = name),
  };
}

describe('menu master load normalizers', () => {
  test('정리 대상이 그대로면 다시 실행하지 않는다', async () => {
    const t = setup();
    expect(await t.run()).toBe(true);
    expect(await t.run()).toBe(false);
    expect(t.first).toHaveBeenCalledTimes(1);
    expect(t.second).toHaveBeenCalledTimes(1);
  });

  test.each(NORMALIZER_WATCHED_STORES)('%s 가 바뀌면 다시 실행한다', async store => {
    const t = setup();
    await t.run();
    t.bump(store);
    expect(await t.run()).toBe(true);
    expect(t.first).toHaveBeenCalledTimes(2);
  });

  test('관계없는 저장소 변경은 무시한다', async () => {
    const t = setup();
    await t.run();
    t.bump('cost_ingredients');
    expect(await t.run()).toBe(false);
  });

  test('한 단계라도 실패하면 나머지를 실행하고 다음에 다시 시도한다', async () => {
    const t = setup({ fail: true });
    await t.run();
    await t.run();
    expect(t.first).toHaveBeenCalledTimes(2);
    expect(t.onError).toHaveBeenCalledTimes(2);
    expect(t.onError.mock.calls[0][0]).toBe('둘째');
  });

  test('다른 브랜드 DB는 따로 센다', async () => {
    const t = setup();
    await t.run();
    t.useDb('db-other');
    expect(await t.run()).toBe(true);
  });

  test('메뉴마스터는 게이트로만 정리하고, 다시 불러올 때 화면을 비우지 않는다', () => {
    const page = readFileSync(resolve('app/menu-master/page.jsx'), 'utf8');
    expect(page).toContain('await runMenuMasterNormalizers()');
    expect(page).not.toContain('await splitEdgeMenuSizes');
    expect(page).toContain('const initialLoading = loading && !data');
    expect(page).toContain('{initialLoading && <MenuMasterLoadingTable />}');
    expect(page).toContain('loading={readinessLoading && readinessMap.size === 0}');
  });
});
