'use client';
import { useState, useEffect, useMemo, useRef } from 'react';
import { loadXlsx } from '@/lib/excel';
import ReportBuilderShell from '@/components/report/ReportBuilderShell';
import SalesReportControls from '@/components/report/SalesReportControls';
import { useReportPageState } from '@/hooks/useReportPageState';
import { getActiveBrand } from '@/lib/active-brand';
import { asDisplayText, asObjectArray } from '@/lib/ui/prop-guards';
import { safeRevenue } from '@/lib/sales/revenue';
import { useReportGeneratedMeta } from '@/hooks/useReportGeneratedMeta';
import {
  formatPeriodLabel,
  missingMonthsInPeriod,
  monthsInPeriod,
  monthsOfQuarter,
  normalizePeriodMode,
  normalizeScope,
  previousPeriod,
  quarterOfMonth,
  safeMonth,
  safeQuantity,
  safeQuarter,
  safeYear,
} from '@/lib/report/period';
import SalesReportPreview from '@/components/report/sales/SalesReportPreview';
import { exportSalesReportWorkbook } from '@/lib/report/sales-export';
import { useSalesReportData } from './useSalesReportData';
import { useSalesReportComputed } from './useSalesReportComputed';
import { useMenuMasterNameSets } from '@/hooks/useMenuMasterNameSets';
import { useIrregularMenuNames } from '@/hooks/useIrregularMenuNames';
import { useRegisteredOverrideNames } from '@/hooks/useRegisteredOverrideNames';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { showToast } from '@/components/Toast';
import {
  addRefDiscontinued,
  deleteRefDiscontinuedByName,
  addRefRegisteredOverride,
  deleteRefRegisteredOverrideByName,
} from '@/lib/sales';
import { getAllMenuMaster, reactivateMenus } from '@/lib/menu-master';
import {
  findDiscontinuedMenuMasterIds,
  findSalesAfterDiscontinued,
} from '@/lib/menu-master/discontinued-lookup';
import { normalizeViewMode } from './salesReportPageUtils';

const DRAFT_KEY = 'report_draft_sales';

function readSalesReportQuery() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view');
  return {
    year: safeYear(params.get('year'), 0),
    month: safeMonth(params.get('month'), 0),
    viewMode: viewParam ? normalizeViewMode(viewParam) : null,
    cmpYear: safeYear(params.get('cmpYear'), 0),
    cmpMonth: safeMonth(params.get('cmpMonth'), 0),
  };
}

export default function Page() {
  const [periodMode, setPeriodMode] = useState('month');
  const [year, setYear] = useState(2026);
  const [month, setMonth] = useState(1);
  const [quarter, setQuarter] = useState(1);
  const [scope, setScope] = useState('all');
  const [viewMode, setViewMode] = useState('rank');
  const [cmpYear, setCmpYear] = useState(null);
  const [cmpMonth, setCmpMonth] = useState(null);
  const [cmpQuarter, setCmpQuarter] = useState(null);
  const {
    opts,
    updOpts: upd,
    docFormat,
    updFmt,
  } = useReportPageState(
    DRAFT_KEY,
    // 2026-10-13: 기본은 "메뉴 순위표 (전체)"만 체크 — 요약·비교·비중 등은 필요할 때 직접 켠다
    {
      summary: false,
      catShare: false,
      pizzaMover: false,
      rankTable: true,
      catBar: false,
      prevComp: false,
      variant: false,
      revenue: false,
      excluded: false,
    },
    draft => {
      if (draft.periodMode) setPeriodMode(normalizePeriodMode(draft.periodMode));
      if (draft.year) setYear(safeYear(draft.year));
      if (draft.month) setMonth(safeMonth(draft.month));
      if (draft.scope) setScope(normalizeScope(draft.scope));
    }
  );

  const {
    salesRows,
    excludedList,
    availYears,
    availMonthsByYear,
    noRevenueMonthKeys,
    defaultPeriod,
    dataError,
    isLoading,
    reload,
  } = useSalesReportData();
  const { compactDateLabel, profileName } = useReportGeneratedMeta();
  const defaultApplied = useRef(false);
  const queryAppliedRef = useRef(false);
  const queryCompareRef = useRef(null);

  const safePeriodMode = normalizePeriodMode(periodMode);
  const safeYearValue = safeYear(year);
  const safeMonthValue = safeMonth(month);
  const safeQuarterValue = safeQuarter(quarter);
  const safeScope = normalizeScope(scope);
  const safeViewMode = normalizeViewMode(viewMode);
  const safeCmpYear = safeYear(cmpYear, 0);
  const safeCmpMonth = safeMonth(cmpMonth, 0);
  const safeCmpQuarter = safeQuarter(cmpQuarter, 0);
  const safeExcludedList = Array.isArray(excludedList)
    ? excludedList.map(item => asDisplayText(item)).filter(Boolean)
    : [];
  const monthOrQuarter = safePeriodMode === 'quarter' ? safeQuarterValue : safeMonthValue;
  const cmpMonthOrQuarter = safePeriodMode === 'quarter' ? safeCmpQuarter : safeCmpMonth;

  // periodMode 전환 시 월<->분기 값을 서로 맞춰 변환한다 (예: 5월 → 2분기, 2분기 → 4월)
  function handlePeriodMode(nextMode) {
    const safeNext = normalizePeriodMode(nextMode);
    if (safeNext === periodMode) return;
    if (safeNext === 'quarter') setQuarter(quarterOfMonth(month));
    else if (safeNext === 'month' && periodMode === 'quarter')
      setMonth(monthsOfQuarter(quarter)[0]);
    setPeriodMode(safeNext);
  }

  // 기준 기간(연/월/분기)이 바뀌면 비교 기간을 자동으로 직전 기간(전월/전분기/전년)으로 맞춘다.
  useEffect(() => {
    const fromQuery = queryCompareRef.current;
    queryCompareRef.current = null;
    if (
      fromQuery &&
      safePeriodMode === 'month' &&
      fromQuery.year === safeYearValue &&
      fromQuery.month === monthOrQuarter
    ) {
      setCmpYear(fromQuery.cmpYear);
      setCmpMonth(fromQuery.cmpMonth);
      return;
    }
    const prev = previousPeriod(safePeriodMode, safeYearValue, monthOrQuarter);
    setCmpYear(prev.year);
    if (safePeriodMode === 'quarter') setCmpQuarter(prev.monthOrQuarter);
    else if (safePeriodMode === 'month') setCmpMonth(prev.monthOrQuarter);
  }, [safePeriodMode, safeYearValue, monthOrQuarter]);

  useEffect(() => {
    if (queryAppliedRef.current) return;
    const query = readSalesReportQuery();
    if (!query.year && !query.month && !query.viewMode && !query.cmpYear && !query.cmpMonth) return;
    queryAppliedRef.current = true;
    if (query.year && query.month) {
      defaultApplied.current = true;
      setPeriodMode('month');
      setYear(query.year);
      setMonth(query.month);
    }
    if (query.viewMode) setViewMode(query.viewMode);
    if (query.viewMode === 'compare' && query.cmpYear && query.cmpMonth) {
      if (query.year && query.month) {
        queryCompareRef.current = {
          year: query.year,
          month: query.month,
          cmpYear: query.cmpYear,
          cmpMonth: query.cmpMonth,
        };
      }
      setCmpYear(query.cmpYear);
      setCmpMonth(query.cmpMonth);
    }
  }, []);

  // Apply defaultPeriod once when data first arrives
  useEffect(() => {
    if (!defaultPeriod || defaultApplied.current) return;
    defaultApplied.current = true;
    setYear(defaultPeriod.year);
    setMonth(defaultPeriod.month);
  }, [defaultPeriod]);

  // Normalise raw rows once — shared by stats and compare
  const normRows = useMemo(
    () =>
      asObjectArray(salesRows).map(r => ({
        ...r,
        year: safeYear(r.year, 0),
        month: safeMonth(r.month, 0),
        quantity: safeQuantity(r.quantity),
        revenue: safeRevenue(r.revenue ?? r.amount ?? r.salesAmount ?? r.totalAmount),
      })),
    [salesRows]
  );

  const {
    menuMasterRows,
    discontinuedNameSet,
    menuMasterNameSet,
    reload: reloadMenuMasterSets,
  } = useMenuMasterNameSets();
  const soldAfterDiscontinued = useMemo(
    () =>
      findSalesAfterDiscontinued(
        menuMasterRows,
        normRows,
        monthsInPeriod(safePeriodMode, safeYearValue, monthOrQuarter)
      ),
    [menuMasterRows, normRows, safePeriodMode, safeYearValue, monthOrQuarter]
  );
  const { irregularNameSet, reload: reloadIrregular } = useIrregularMenuNames();
  const { registeredOverrideNameSet, reload: reloadOverrides } = useRegisteredOverrideNames();
  const { isAdmin, ready: roleReady } = useCurrentRole();
  const canEdit = roleReady && isAdmin;

  const { catShares, groupRanking, kpi, componentUsage, compareData } = useSalesReportComputed({
    normRows,
    safeViewMode,
    safePeriodMode,
    safeYearValue,
    safeMonthValue: monthOrQuarter,
    safeCmpYear,
    safeCmpMonth: cmpMonthOrQuarter,
    safeScope,
    discontinuedNameSet,
    menuMasterNameSet,
    irregularNameSet,
    registeredOverrideNameSet,
    noRevenueMonthKeys,
  });

  // 순위표에서 menu_master에 없는 판매명을 골라 단종(비정규메뉴) 처리한다.
  // 다음에 같은 이름이 다시 매칭되도 상관없이 ref_discontinued에 남아 계속 제외된다.
  async function handleMarkIrregular(menuName) {
    try {
      await addRefDiscontinued({ menuName });
      showToast(`"${menuName}" 단종(비정규메뉴) 처리했습니다`, 'ok');
      reloadIrregular();
    } catch (err) {
      showToast('처리 실패: ' + err.message, 'error');
    }
  }

  // 잘못 단종 처리한 비정규메뉴를 되돌린다 — 다시 "단종" 버튼이 뜨는 상태로 돌아간다.
  async function handleUnmarkIrregular(menuName) {
    try {
      await deleteRefDiscontinuedByName(menuName);
      showToast(`"${menuName}" 단종 처리를 해제했습니다`, 'ok');
      reloadIrregular();
    } catch (err) {
      showToast('해제 실패: ' + err.message, 'error');
    }
  }

  // 순위표 체크박스로 "미등록" 자동 판정을 개별 해제/복원한다 — 이름 매칭 실패로 실제로는
  // 등록된 메뉴가 미등록으로 잘못 판정된 경우를 사용자가 직접 바로잡는다.
  async function handleToggleUnregistered(menuName, nextUnregistered) {
    try {
      if (nextUnregistered) {
        await deleteRefRegisteredOverrideByName(menuName);
        showToast(`"${menuName}" 다시 비정규로 표시합니다`, 'ok');
      } else {
        await addRefRegisteredOverride({ menuName });
        showToast(`"${menuName}" 비정규 판정을 해제했습니다`, 'ok');
      }
      reloadOverrides();
    } catch (err) {
      showToast('처리 실패: ' + err.message, 'error');
    }
  }

  // 메뉴마스터에서 잘못 단종 처리(status:'discontinued')된 항목을 순위표에서 바로
  // active로 되돌린다. 판매량 화면 표시명이 판매 분류 그룹명(예: "고구마")일 수 있어
  // 최신 menu_master를 다시 읽어 findDiscontinuedMenuMasterIds로 실제 행을 찾는다.
  async function handleUndiscontinue(menuName) {
    try {
      const latestMenuMaster = await getAllMenuMaster();
      const ids = findDiscontinuedMenuMasterIds(latestMenuMaster, menuName);
      if (!ids.length) {
        showToast(`"${menuName}"에 해당하는 메뉴마스터 항목을 찾지 못했습니다`, 'warn');
        return;
      }
      await reactivateMenus(ids);
      showToast(`"${menuName}" 단종 상태를 해제했습니다`, 'ok');
      reloadMenuMasterSets();
    } catch (err) {
      showToast('해제 실패: ' + err.message, 'error');
    }
  }

  const safeOpts = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
  const safeCatShares = asObjectArray(catShares);
  const safeGroupRanking = asObjectArray(groupRanking);

  // 순위표에 잘못 붙은 메뉴마스터 "단종" 배지를 한 번에 되돌린다 — 항목이 많을 때
  // 하나씩 해제 버튼을 누르지 않아도 되게 한다. 비정규메뉴(irregular)는 대상이 아니다.
  async function handleUndiscontinueAll() {
    try {
      const names = [
        ...new Set(
          safeGroupRanking.filter(item => item.discontinued && !item.irregular).map(i => i.name)
        ),
      ];
      if (!names.length) return;
      const latestMenuMaster = await getAllMenuMaster();
      const idSet = new Set();
      for (const name of names) {
        for (const id of findDiscontinuedMenuMasterIds(latestMenuMaster, name)) idSet.add(id);
      }
      if (!idSet.size) {
        showToast('해당하는 메뉴마스터 항목을 찾지 못했습니다', 'warn');
        return;
      }
      const { updated } = await reactivateMenus([...idSet]);
      showToast(`${updated}개 항목의 단종 상태를 해제했습니다`, 'ok');
      reloadMenuMasterSets();
    } catch (err) {
      showToast('처리 실패: ' + err.message, 'error');
    }
  }

  const safeCompareData =
    compareData && typeof compareData === 'object' && !Array.isArray(compareData)
      ? compareData
      : null;
  const periodLabel = formatPeriodLabel(safePeriodMode, safeYearValue, monthOrQuarter);
  const cmpPeriodLabel = formatPeriodLabel(
    safePeriodMode,
    safeCmpYear || safeYearValue,
    cmpMonthOrQuarter
  );
  const totalShare = safeCatShares.reduce((s, c) => s + safeQuantity(c.value), 0);
  const reportMeta = {
    kind: 'sales',
    period: periodLabel,
    name: `${periodLabel} 판매량 보고서`,
    pages: 1,
    options: {
      periodMode: safePeriodMode,
      year: safeYearValue,
      month: safeMonthValue,
      quarter: safeQuarterValue,
      scope: safeScope,
      opts: safeOpts,
    },
  };

  // Excel export — multi-sheet
  const handleExcelExport = async () => {
    const XLSX = await loadXlsx();
    exportSalesReportWorkbook(XLSX, {
      periodLabel,
      periodMode: safePeriodMode,
      scope: safeScope,
      kpi,
      catShares: safeCatShares,
      groupRanking: safeGroupRanking,
      componentUsage,
      opts: safeOpts,
      viewMode: safeViewMode,
      compareData: safeViewMode === 'compare' ? safeCompareData : null,
      cmpPeriodLabel,
      warningNote: missingMonthsNote,
      brandName: getActiveBrand()?.name,
    });
  };

  const comparePeriod =
    safeViewMode === 'compare'
      ? { year: safeCmpYear || safeYearValue, monthOrQuarter: cmpMonthOrQuarter }
      : previousPeriod(safePeriodMode, safeYearValue, monthOrQuarter);
  const missingMonths =
    safePeriodMode === 'month'
      ? []
      : [
          ...missingMonthsInPeriod(
            safePeriodMode,
            safeYearValue,
            monthOrQuarter,
            availMonthsByYear
          ),
          ...missingMonthsInPeriod(
            safePeriodMode,
            comparePeriod.year,
            comparePeriod.monthOrQuarter,
            availMonthsByYear
          ),
        ];
  const missingMonthsNote =
    missingMonths.length > 0
      ? `판매량을 올리지 않은 달이 있어요: ${missingMonths
          .map(m => `${m.year}년 ${m.month}월`)
          .join(', ')} — 기간끼리 비교한 수치가 실제와 다를 수 있습니다.`
      : '';

  return (
    <ReportBuilderShell
      exportNote={missingMonthsNote}
      breadcrumb={['보고서센터', '판매량 보고서']}
      title="판매량 보고서 생성"
      sub="기간·범위·표시 항목을 선택하면 미리보기가 즉시 갱신돼요."
      kind="sales"
      reportMeta={reportMeta}
      dataError={dataError}
      isLoading={isLoading}
      onRetry={reload}
      docFormat={docFormat}
      onExcelExport={handleExcelExport}
      options={
        <SalesReportControls
          year={safeYearValue}
          month={safeMonthValue}
          quarter={safeQuarterValue}
          scope={safeScope}
          viewMode={safeViewMode}
          periodMode={safePeriodMode}
          availYears={availYears}
          availMonthsByYear={availMonthsByYear}
          onYear={value => setYear(safeYear(value, safeYearValue))}
          onMonth={value => setMonth(safeMonth(value, safeMonthValue))}
          onQuarter={value => setQuarter(safeQuarter(value, safeQuarterValue))}
          onScope={value => setScope(normalizeScope(value))}
          onViewMode={value => setViewMode(normalizeViewMode(value))}
          onPeriodMode={handlePeriodMode}
          cmpYear={safeCmpYear || safeYearValue}
          cmpMonth={safeCmpMonth || safeMonthValue}
          cmpQuarter={safeCmpQuarter || safeQuarterValue}
          onCmpYear={value => setCmpYear(safeYear(value, safeCmpYear || safeYearValue))}
          onCmpMonth={value => setCmpMonth(safeMonth(value, safeCmpMonth || safeMonthValue))}
          onCmpQuarter={value =>
            setCmpQuarter(safeQuarter(value, safeCmpQuarter || safeQuarterValue))
          }
          opts={safeOpts}
          upd={upd}
          docFormat={docFormat}
          updFmt={updFmt}
        />
      }
      preview={
        <SalesReportPreview
          periodLabel={periodLabel}
          scope={safeScope}
          viewMode={safeViewMode}
          periodMode={safePeriodMode}
          cmpPeriodLabel={cmpPeriodLabel}
          todayLabel={compactDateLabel}
          profileName={profileName}
          opts={safeOpts}
          kpi={kpi}
          catShares={safeCatShares}
          groupRanking={safeGroupRanking}
          componentUsage={componentUsage}
          totalShare={totalShare}
          compareData={safeCompareData}
          excludedList={safeExcludedList}
          soldAfterDiscontinued={soldAfterDiscontinued}
          warningNote={missingMonthsNote}
          canEdit={canEdit}
          onMarkIrregular={handleMarkIrregular}
          onUnmarkIrregular={handleUnmarkIrregular}
          onUndiscontinue={handleUndiscontinue}
          onUndiscontinueAll={handleUndiscontinueAll}
          onToggleUnregistered={handleToggleUnregistered}
        />
      }
    />
  );
}
