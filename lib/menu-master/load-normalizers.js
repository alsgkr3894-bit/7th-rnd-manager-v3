/**
 * lib/menu-master/load-normalizers.js — 메뉴마스터를 읽기 전에 하는 데이터 정리.
 *
 * 정리 대상 저장소가 마지막으로 성공한 뒤 바뀌지 않았으면 건너뛴다. 화면에 돌아올 때나 단가가
 * 바뀔 때마다 같은 정리를 다시 돌리지 않기 위해서다. 변경 번호는 메모리에만 있어, 새로 열기·
 * 복원 뒤 새로고침에는 다시 실행된다(서버에서 불러온 옛 데이터도 그때 정리된다).
 */
import { initDB } from '@/lib/db';
import { revisionOf } from '@/lib/db/revision';
import { normalizeMenuCodeCategories, normalizePersonalPizzaCodes } from './normalize';
import { splitEdgeMenuSizes } from './edge-size-split';

export const NORMALIZER_WATCHED_STORES = ['menu_master', 'cost_selling_prices', 'menu_recipes'];

export function createNormalizerGate({ openDb, revision, steps, onError }) {
  const doneKeys = new Map();
  return async function runNormalizers() {
    const { name } = await openDb();
    // 실행 전 번호를 기록한다 — 정리가 값을 고치면 다음 조회에서 한 번 더 확인한다
    const key = NORMALIZER_WATCHED_STORES.map(store => revision(name, store)).join(':');
    if (doneKeys.get(name) === key) return false;
    let succeeded = true;
    for (const [label, step] of steps) {
      try {
        await step();
      } catch (error) {
        succeeded = false;
        onError(label, error);
      }
    }
    if (succeeded) doneKeys.set(name, key);
    else doneKeys.delete(name);
    return true;
  };
}

export const runMenuMasterNormalizers = createNormalizerGate({
  openDb: initDB,
  revision: revisionOf,
  steps: [
    ['코드 정규화', normalizePersonalPizzaCodes],
    ['코드 분류 정규화', normalizeMenuCodeCategories],
    ['엣지 사이즈 분리', splitEdgeMenuSizes],
  ],
  onError: (label, error) => console.warn(`[menu-master] ${label} 실패`, error),
});
