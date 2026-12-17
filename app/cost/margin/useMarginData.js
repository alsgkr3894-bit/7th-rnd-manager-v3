'use client';
import { useState, useEffect } from 'react';
import { buildPriceRowMap, getPriceFiles, getCurrentPriceRows } from '@/lib/price';
import { getAllIngredients } from '@/lib/ingredient';
import { buildUnitPriceMap } from '@/lib/recipe';
import { buildMarginPastRows } from '@/lib/cost/margin/past-cost-rows';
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
    data: { rows, pastIncomplete, pastAssumed, pastReplaced },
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
      const buildRows = upm => {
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
        return [...detailRows, ...derivedRows];
      };

      // 과거 단가 파일 기준: 그날 제때 단가만 쓰고(고정·저장 단가 제외, 수동 단가만 있는 식자재는
      // 지금 수동 단가를 같게 가정), 그날 단가가 없는 식자재가 든 사이즈는 계산 불가로 표에 남기고
      // 사유를 붙인다(lib/report/cost-comparison.js)
      let allRows;
      let pastIncomplete = [];
      let pastAssumed = [];
      let pastReplaced = [];
      if (asOfFileId == null) {
        allRows = buildRows(buildUnitPriceMap(meta, priceRowMap));
      } else {
        ({
          rows: allRows,
          pastIncomplete,
          pastAssumed,
          pastReplaced,
        } = buildMarginPastRows({
          ingredients: meta,
          rowMap: priceRowMap,
          latestRowMap: buildPriceRowMap(await getCurrentPriceRows(files[0].id)).map,
          date: baseFile.updateDate,
          buildRows,
        }));
      }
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
      return { rows: allRows, pastIncomplete, pastAssumed, pastReplaced };
    },
    {
      initialData: { rows: [], pastIncomplete: [], pastAssumed: [], pastReplaced: [] },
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

  return {
    rows,
    pastIncomplete,
    pastAssumed,
    pastReplaced,
    platforms,
    setPlatforms,
    loading,
    dbError,
    load: reload,
    priceFiles,
  };
}
