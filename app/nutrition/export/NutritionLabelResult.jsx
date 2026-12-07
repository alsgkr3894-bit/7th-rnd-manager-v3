'use client';
/* eslint-disable react/no-unescaped-entities */
import { useEffect, useState, useMemo, useRef } from 'react';
import { initDB } from '@/lib/db';
import { getAllSetCompositions } from '@/lib/nutrition/values/store';
import { buildNutritionLabelContext } from '@/lib/nutrition/label/context';
import {
  loadLabelMenuNames,
  saveLabelMenuNames,
  loadMenuNames,
} from '@/lib/nutrition/menu-name-override';
import { loadIngredientNames } from '@/lib/nutrition/ingredient-name-override';
import { resolveNutritionGroup } from '@/lib/nutrition/menu-group';
import {
  LABEL_MENU_ORDER_KEY,
  LABEL_SIDE_ORDER_KEY,
  LABEL_TOPPING_ORDER_KEY,
  LABEL_SET_ORDER_KEY,
  LABEL_BEVERAGE_ORDER_KEY,
  loadOrder,
  saveOrder,
} from '@/lib/nutrition/order';
import { loadSliceCounts, saveSliceCounts } from '@/lib/nutrition/slice-config';
import { SliceConfigModal } from '@/components/nutrition/SliceConfigModal';
import { MenuNameEditModal } from '@/components/nutrition/MenuNameEditModal';
import { AllergenCoverageNotice } from '@/components/nutrition/AllergenCoverageNotice';
import { buildPizzaSliceSheet } from '@/lib/nutrition/label/build';
import { buildNutritionLabelResultData } from '@/lib/nutrition/label/result-data';
import { exportNutritionLabelToExcel } from '@/lib/nutrition/label/export';
import { printNutritionLabelAll } from '@/lib/nutrition/label/print';
import { showToast } from '@/components/Toast';
import { useRefreshOnReturn } from '@/hooks/useRefreshOnReturn';
import {
  NutritionLabelActions,
  NutritionLabelLoading,
  NutritionLabelTabs,
  NUTRITION_LABEL_ORDER_CATEGORY_NAMES,
  PizzaViewControls,
} from './NutritionLabelControls';
import { NutritionLabelTabContent } from './NutritionLabelTables';
import './origin-result.css';

export default function NutritionLabelResult() {
  const [tab, setTab] = useState('poster');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [pizzaSheet, setPizzaSheet] = useState([]);
  const [pizzaSliceSheet, setPizzaSliceSheet] = useState([]);
  const [toppingSheet, setToppingSheet] = useState([]);
  const [sideSheet, setSideSheet] = useState([]);
  const [setHalfSheet, setSetHalfSheet] = useState([]);
  const [beverageSheet, setBeverageSheet] = useState([]);
  const [originStatementSheet, setOriginStatementSheet] = useState([]);
  const [allergenWarnings, setAllergenWarnings] = useState(null);

  // 기본은 조각 기준(2026-09-22 주임님 결정) — 엑셀도 이 선택을 따른다
  const [pizzaView, setPizzaView] = useState('slice'); // '150g' | 'slice'
  const [sliceCounts, setSliceCounts] = useState({});
  const [sliceModalOpen, setSliceModalOpen] = useState(false);
  const [menuNameEditOpen, setMenuNameEditOpen] = useState(false);
  const [menuNameEditCategory, setMenuNameEditCategory] = useState(null);
  const [menuNameOverrides, setMenuNameOverrides] = useState(() => loadLabelMenuNames());
  // 카테고리별 출력 순서 — 피자/사이드·파스타/추가토핑/세트박스·하프앤하프/음료를 각각 독립적으로 저장한다.
  const [pizzaOrder, setPizzaOrder] = useState(() => loadOrder(LABEL_MENU_ORDER_KEY));
  const [sideOrder, setSideOrder] = useState(() => loadOrder(LABEL_SIDE_ORDER_KEY));
  const [toppingOrder, setToppingOrder] = useState(() => loadOrder(LABEL_TOPPING_ORDER_KEY));
  const [setBoxOrder, setSetBoxOrder] = useState(() => loadOrder(LABEL_SET_ORDER_KEY));
  const [beverageOrder, setBeverageOrder] = useState(() => loadOrder(LABEL_BEVERAGE_ORDER_KEY));
  const [categoryEditMenus, setCategoryEditMenus] = useState({
    pizza: [],
    side: [],
    topping: [],
    set: [],
    drink: [],
  });
  const [labelContext, setLabelContext] = useState(null);
  // 값은 이 화면이 열릴 때 한 번 읽는다 — 계산 화면(다른 탭·창)에서 입력한 뒤 이 탭으로 돌아오면
  // 다시 읽어 포스터·표에 바로 반영한다(reloadTick이 바뀌면 아래 불러오기 효과가 다시 돈다)
  const [reloadTick, setReloadTick] = useState(0);
  useRefreshOnReturn(() => setReloadTick(tick => tick + 1));
  const ctxRef = useRef(null); // { menus, rawMap, edgeMap, masterByCode, menuAllergenMap, edgeAllergenMap }

  const CATEGORY_ORDER_STATE = {
    pizza: { order: pizzaOrder, setOrder: setPizzaOrder, key: LABEL_MENU_ORDER_KEY },
    side: { order: sideOrder, setOrder: setSideOrder, key: LABEL_SIDE_ORDER_KEY },
    topping: { order: toppingOrder, setOrder: setToppingOrder, key: LABEL_TOPPING_ORDER_KEY },
    set: { order: setBoxOrder, setOrder: setSetBoxOrder, key: LABEL_SET_ORDER_KEY },
    drink: { order: beverageOrder, setOrder: setBeverageOrder, key: LABEL_BEVERAGE_ORDER_KEY },
  };

  // 조각 시트 재계산 (sliceCounts 변경 시 DB 재조회 없이)
  const rebuildSliceSheet = counts => {
    const c = ctxRef.current;
    if (!c) return;
    setPizzaSliceSheet(buildPizzaSliceSheet({ ...c, sliceCounts: counts }));
  };

  // 피자 그룹 메뉴 (조각수 설정 모달용)
  const pizzaMenusForModal = useMemo(() => {
    if (!labelContext) return [];
    return labelContext.menus.filter(
      m => resolveNutritionGroup(m, labelContext.masterByCode) === '피자'
    );
  }, [labelContext]);

  useEffect(() => {
    setSliceCounts(loadSliceCounts());
  }, []);

  useEffect(() => {
    let alive = true;

    (async () => {
      await initDB();
      const [setComps, labelCtx] = await Promise.all([
        getAllSetCompositions(),
        buildNutritionLabelContext(),
      ]);
      const result = buildNutritionLabelResultData({
        labelCtx,
        setComps,
        menuNameOverrides,
        originNameOverrides: loadMenuNames(),
        ingredientNameOverrides: loadIngredientNames(),
        sliceCounts: loadSliceCounts(),
        orders: {
          pizza: pizzaOrder,
          side: sideOrder,
          topping: toppingOrder,
          set: setBoxOrder,
          drink: beverageOrder,
        },
      });
      if (!alive) return;
      ctxRef.current = result.ctx;
      setLabelContext(result.ctx);
      setCategoryEditMenus(result.categoryEditMenus);

      setPizzaSheet(result.sheets.pizzaSheet);
      setToppingSheet(result.sheets.toppingSheet);
      setSideSheet(result.sheets.sideSheet);
      setSetHalfSheet(result.sheets.setHalfSheet);
      setBeverageSheet(result.sheets.beverageSheet);
      setPizzaSliceSheet(result.sheets.pizzaSliceSheet);
      setOriginStatementSheet(result.sheets.originStatementSheet);
      setAllergenWarnings(result.allergenWarnings);
    })()
      .catch(err => {
        if (alive) console.error('[NutritionLabelResult] load failed', err);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [
    menuNameOverrides,
    pizzaOrder,
    sideOrder,
    toppingOrder,
    setBoxOrder,
    beverageOrder,
    reloadTick,
  ]);

  async function handleExcel() {
    setExporting(true);
    try {
      await exportNutritionLabelToExcel({
        basis: pizzaView,
        pizzaSheet,
        pizzaSliceSheet,
        toppingSheet,
        sideSheet,
        setHalfSheet,
        beverageSheet,
        originStatementSheet,
      });
      showToast('엑셀 다운로드 완료', 'ok');
    } catch (e) {
      showToast('엑셀 출력 실패: ' + (e?.message || '알 수 없는 오류'), 'error');
    } finally {
      setExporting(false);
    }
  }

  function handlePdf() {
    printNutritionLabelAll({
      pizzaSheet,
      pizzaSliceSheet,
      toppingSheet,
      sideSheet,
      setHalfSheet,
      beverageSheet,
      originStatementSheet,
    });
  }

  function applySliceCounts(next) {
    setSliceCounts(next);
    saveSliceCounts(next);
    rebuildSliceSheet(next);
  }

  function applyMenuNameOverrides(next) {
    saveLabelMenuNames(next);
    setMenuNameOverrides(next);
  }

  function applyCategoryOrder(category, next) {
    const entry = CATEGORY_ORDER_STATE[category];
    if (!entry) return;
    saveOrder(entry.key, next);
    entry.setOrder(next);
  }

  if (loading) return <NutritionLabelLoading />;

  return (
    <div className="origin-result-wrap">
      <NutritionLabelTabs tab={tab} onTabChange={setTab} />
      <NutritionLabelActions
        exporting={exporting}
        onPdf={handlePdf}
        onExcel={handleExcel}
        tab={tab}
        onEditMenuNames={category => {
          setMenuNameEditCategory(category);
          setMenuNameEditOpen(true);
        }}
      />

      <AllergenCoverageNotice warnings={allergenWarnings} />

      {tab === 'pizza' && (
        <PizzaViewControls
          pizzaView={pizzaView}
          onPizzaViewChange={setPizzaView}
          onOpenSliceConfig={() => setSliceModalOpen(true)}
        />
      )}

      <div id="origin-print-area">
        <NutritionLabelTabContent
          tab={tab}
          pizzaView={pizzaView}
          pizzaSheet={pizzaSheet}
          pizzaSliceSheet={pizzaSliceSheet}
          toppingSheet={toppingSheet}
          sideSheet={sideSheet}
          setHalfSheet={setHalfSheet}
          beverageSheet={beverageSheet}
          originStatementSheet={originStatementSheet}
        />
      </div>

      {sliceModalOpen && (
        <SliceConfigModal
          pizzaMenus={pizzaMenusForModal}
          masterByCode={ctxRef.current?.masterByCode || {}}
          counts={sliceCounts}
          onApply={applySliceCounts}
          onClose={() => setSliceModalOpen(false)}
        />
      )}
      {menuNameEditOpen && menuNameEditCategory && (
        <MenuNameEditModal
          menus={categoryEditMenus[menuNameEditCategory] || []}
          overrides={menuNameOverrides}
          onApply={applyMenuNameOverrides}
          order={CATEGORY_ORDER_STATE[menuNameEditCategory]?.order || []}
          onApplyOrder={next => applyCategoryOrder(menuNameEditCategory, next)}
          allowOrder
          title={`${NUTRITION_LABEL_ORDER_CATEGORY_NAMES[menuNameEditCategory]} 출력명·순서 편집`}
          subtitle="영양성분표 출력에만 반영됩니다. 카테고리별로 별도 저장되며, 원산지·알레르기 출력명과도 별도입니다."
          importActionLabel="원산지 출력명 가져오기"
          onImportOverrides={() => loadMenuNames()}
          onClose={() => setMenuNameEditOpen(false)}
        />
      )}
    </div>
  );
}
