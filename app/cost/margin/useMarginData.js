'use client';
import { useState, useEffect } from 'react';
import { buildPriceRowMap, getPriceFiles, getCurrentPriceRows } from '@/lib/price';
import { getAllIngredients } from '@/lib/ingredient';
import { buildUnitPriceMap } from '@/lib/recipe';
import { getAllMenuPrices } from '@/lib/cost/menu-price';
import { PIZZA_CATEGORY_VARIANTS, getMenuCodeRank } from '@/lib/menu-categories';
import { getMenuMasterMap } from '@/lib/menu-master';
import { loadPlatforms, PLATFORMS_UPDATED_EVENT } from '@/lib/cost/margin/platforms';
import { getAllEdges } from '@/lib/cost/edge-dough/store';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { loadMenuRecipeMaps } from '@/lib/menu-recipes';
import { useVisibilityRefresh } from '@/hooks/useVisibilityRefresh';
import { onPriceUpload } from '@/lib/price/price-events';
import {
  applyEdgeMenuCosts,
  applyHalfHalfCosts,
  buildDetailRows,
  buildEdgeMetadata,
  buildDerivedRows,
} from '@/lib/cost/margin/build-rows';
import { useDBLoad } from '@/hooks/useDBLoad';

/**
 * 원가마진표 데이터 로드 훅.
 * rows, platforms 상태와 reload를 반환.
 */
export function useMarginData({ asOfFileId = null } = {}) {
  // platforms은 localStorage 동기 로드 — DB 의존 없음, 페이지에서 setPlatforms 직접 호출 가능
  const [platforms, setPlatforms] = useState(loadPlatforms);
  // 다른 PC에서 고친 수수료가 서버를 거쳐 들어오면 화면의 값도 바꾼다
  useEffect(() => {
    const refresh = () => setPlatforms(loadPlatforms());
    window.addEventListener(PLATFORMS_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(PLATFORMS_UPDATED_EVENT, refresh);
  }, []);

  const {
    data: rows = [],
    loading,
    error,
    reload,
  } = useDBLoad(
    async () => {
      const [files, meta, allMenuPrices, recipeMaps, edges, masterByCode, recipeGroups] =
        await Promise.all([
          getPriceFiles(),
          getAllIngredients(),
          getAllMenuPrices(),
          loadMenuRecipeMaps(),
          getAllEdges(),
          getMenuMasterMap(),
          getAllRecipeGroups(),
        ]);

      const baseFile =
        asOfFileId == null ? files[0] || null : files.find(file => file.id === asOfFileId);
      if (asOfFileId != null && !baseFile) throw new Error('선택한 단가 파일을 찾을 수 없습니다');
      let priceRowMap = new Map();
      if (baseFile) {
        const priceRows = await getCurrentPriceRows(baseFile.id);
        priceRowMap = buildPriceRowMap(priceRows).map;
      }
      const upm = buildUnitPriceMap(meta, priceRowMap, { ignorePinned: asOfFileId != null });

      const detailRows = buildDetailRows(
        allMenuPrices.map(m =>
          m.edgeKey ? m : { ...m, edgeKey: masterByCode.get(m.menuCode)?.edgeKey || '' }
        ),
        {
          pizzaMap: recipeMaps.pizza,
          personalMap: recipeMaps.personal,
          sideMap: recipeMaps.side,
          setMap: recipeMaps.set,
          toppingMap: recipeMaps.topping,
        },
        upm,
        recipeGroups
      );
      // 엣지 메뉴(치즈크러스트 등)는 레시피가 없고 cost_edge_dough가 원가다.
      applyEdgeMenuCosts(detailRows, edges, upm);
      // 하프앤하프는 레시피 대신 오리지널 피자 (최대 + 최소) ÷ 2 — 단종 메뉴는 후보에서 뺀다.
      const discontinuedCodes = new Set(
        [...masterByCode.values()]
          .filter(m => (m?.status === 'discontinued' || m?.hidden === true) && m?.menuCode)
          .map(m => m.menuCode)
      );
      applyHalfHalfCosts(detailRows, { discontinuedCodes });

      const detailKeySet = new Set(detailRows.map(r => `${r.menuName}||${r.menuCategory}`));
      const PIZZA_EDGE_CATS = new Set(PIZZA_CATEGORY_VARIANTS);
      const pizzaSources = detailRows.filter(r => PIZZA_EDGE_CATS.has(r.menuCategory || ''));

      const edgeMeta = buildEdgeMetadata(edges, allMenuPrices, upm);
      const derivedRows = buildDerivedRows(pizzaSources, edgeMeta, detailKeySet);

      const allRows = [...detailRows, ...derivedRows];
      for (const r of allRows) {
        const codes =
          Array.isArray(r.menuCodes) && r.menuCodes.length
            ? r.menuCodes
            : r.menuCode
              ? [r.menuCode]
              : [];
        const masterRows = codes.map(code => masterByCode.get(code)).filter(Boolean);
        r.hidden = masterRows.length > 0 && masterRows.every(m => m.hidden === true);
      }
      allRows.sort((a, b) => {
        const ra = getMenuCodeRank(a.menuCode);
        const rb = getMenuCodeRank(b.menuCode);
        if (ra !== rb) return ra - rb;
        return (a.menuName || '').localeCompare(b.menuName || '', 'ko');
      });
      return allRows;
    },
    {
      initialData: [],
      deps: [asOfFileId],
      onError: err => console.error('[CostMargin] load failed', err),
    }
  );
  const { data: priceFiles, reload: reloadPriceFiles } = useDBLoad(getPriceFiles, {
    initialData: [],
  });

  const dbError = error ? error.message || '데이터 로드 실패' : null;

  useVisibilityRefresh(reload);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => onPriceUpload(reload), [reload]);
  useEffect(() => onPriceUpload(reloadPriceFiles), [reloadPriceFiles]);

  return { rows, platforms, setPlatforms, loading, dbError, load: reload, priceFiles };
}
