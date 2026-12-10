import { useEffect, useState } from 'react';
import { onStoresChanged } from '@/lib/db/revision';
import { isRefreshDue } from '@/hooks/useVisibilityRefresh';

const PHOTO_OWNER_STORES = new Set([
  'menu_dev_notes',
  'sample_records',
  'market_research',
  'promo_records',
  'cost_ingredients',
]);
const CHANGE_DEBOUNCE_MS = 1500;

/**
 * 기록 안에 분리 안 된 사진 원본이 PHOTO_SPLIT_ALERT_BYTES 이상이면 그 용량, 아니면 0.
 * 사진 분리는 관리자만 할 수 있어 enabled(관리자)일 때만 센다.
 */
export function usePhotoSplitAlert(enabled) {
  const [bytes, setBytes] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let lastAt = null;
    const unsubscribe = onStoresChanged(({ stores }) => {
      if (!stores.some(store => PHOTO_OWNER_STORES.has(store))) return;
      clearTimeout(timer);
      timer = setTimeout(() => setTick(t => t + 1), CHANGE_DEBOUNCE_MS);
    });
    const onVisible = () => {
      const now = Date.now();
      if (document.hidden || !isRefreshDue(lastAt, now)) return;
      lastAt = now;
      setTick(t => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setBytes(0);
      return undefined;
    }
    let alive = true;
    (async () => {
      try {
        const { initDB } = await import('@/lib/db');
        await initDB();
        const { readPhotoMigrationPlan, PHOTO_SPLIT_ALERT_BYTES } =
          await import('@/lib/image/photo-migration');
        const plan = await readPhotoMigrationPlan();
        if (alive) setBytes(plan.bytes >= PHOTO_SPLIT_ALERT_BYTES ? plan.bytes : 0);
      } catch (error) {
        console.warn('[usePhotoSplitAlert] 사진 용량 확인 실패', error);
      }
    })();
    return () => {
      alive = false;
    };
  }, [enabled, tick]);

  return bytes;
}
