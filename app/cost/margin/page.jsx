'use client';
import dynamic from 'next/dynamic';
import { useState, useMemo } from 'react';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { usePagination } from '@/hooks/usePagination';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { PageHeader } from '@/components/ui/PageHeader';
import { Icon } from '@/components/icons';
import { MarginFilterBar } from '@/components/cost/margin/MarginFilterBar';
import { MarginSummaryCards } from '@/components/cost/margin/MarginSummaryCards';
import { MarginCostThresholdBar } from '@/components/cost/margin/MarginCostThresholdBar';
import { KEYS } from '@/lib/note/keys';
import { useMarginData } from './useMarginData';
import { normalizeWarnPercentSetting, normalizeCritPercentSetting } from './marginPageUtils';
import { useMarginFilters } from './useMarginFilters';
import { useMarginActions } from './useMarginActions';
import { buildMarginTableSections } from './marginTableSections';
import { MarginTableCard } from './_MarginTableCard';
import {
  describeManualAssumed,
  describeMissingPrices,
  describeReplacedPrices,
  PAST_COST_SIMULATION_LABEL,
} from '@/lib/report/cost-comparison';

const ROW_PAGE_SIZE = 60;

const PlatformSettingsModal = dynamic(
  () => import('@/components/cost/margin/PlatformSettingsModal').then(m => m.PlatformSettingsModal),
  { ssr: false, loading: () => null }
);
const MarginTrendModal = dynamic(
  () => import('@/components/cost/margin/MarginTrendModal').then(m => m.MarginTrendModal),
  { ssr: false, loading: () => null }
);

export default function Page() {
  const [asOfFileId, setAsOfFileId] = useState(null);
  const {
    rows,
    pastIncomplete,
    pastAssumed,
    pastReplaced,
    platforms,
    setPlatforms,
    loading,
    dbError,
    load,
    priceFiles,
  } = useMarginData({ asOfFileId });
  const { isAdmin, ready: roleReady } = useCurrentRole();
  const asOfFile =
    asOfFileId == null ? null : priceFiles.find(file => file.id === asOfFileId) || null;
  const canEdit = roleReady && isAdmin && asOfFileId == null;

  const [activePlatId, setActivePlatId] = useState('default');
  const [showSettings, setShowSettings] = useState(false);
  const [showTrend, setShowTrend] = useState(false);
  const [discOpen, setDiscOpen] = useState(false);
  const [discType, setDiscType] = useState('pct');
  const [discVal, setDiscVal] = useState('');
  const [viewMode, setViewMode] = useState('cost');
  const [warnPct, setWarnPct] = useLocalStorage(
    KEYS.MARGIN_COST_WARN,
    30,
    normalizeWarnPercentSetting
  );
  const [critPct, setCritPct] = useLocalStorage(
    KEYS.MARGIN_COST_CRIT,
    40,
    normalizeCritPercentSetting
  );

  const activePlatform = useMemo(
    () =>
      platforms.find(p => p.id === activePlatId) ??
      platforms[0] ?? { id: 'default', name: '기본', fees: [] },
    [platforms, activePlatId]
  );

  const discount = useMemo(() => {
    let v = parseFloat(discVal);
    if (!discOpen || !discVal || isNaN(v) || v <= 0) return null;
    if (discType === 'pct') v = Math.max(0, Math.min(100, v));
    return { type: discType, value: v };
  }, [discOpen, discType, discVal]);

  const hasAdjustment = !!(discount || activePlatform.fees?.length);

  const {
    catFilter,
    setCatFilter,
    sortKey,
    sortDir,
    search,
    setSearch,
    showHidden,
    setShowHidden,
    edgeFilter,
    setEdgeFilter,
    cats,
    edgeFiltered,
    sizeLabels,
    stats,
    snapshotStats,
    handleSort,
    sortedFiltered,
    hiddenCount,
  } = useMarginFilters({ rows, activePlatform, discount, warnPct, critPct, viewMode });

  const { handleSaveSnapshot, handleSavePlatforms, handleToggleHide } = useMarginActions({
    stats,
    snapshotStats,
    edgeFiltered,
    catFilter,
    load,
    setPlatforms,
    activePlatId,
    setActivePlatId,
    setShowSettings,
    canEdit,
  });

  const { page, goTo, totalPages, paged, total } = usePagination(sortedFiltered, ROW_PAGE_SIZE);
  const tableSections = useMemo(() => buildMarginTableSections(paged), [paged]);

  // 다시 불러오는 동안에는 표와 열어 둔 창을 그대로 둔다
  if (loading && rows.length === 0)
    return (
      <main className="main page-enter">
        <PageHeader
          breadcrumb={['원가계산', '원가마진표']}
          title="메뉴 원가마진표"
          sub="로딩 중…"
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 20 }}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              style={{
                height: 44,
                borderRadius: 8,
                background: 'var(--surface-2)',
                animation: 'pulse 1.5s ease-in-out infinite',
                animationDelay: `${i * 60}ms`,
              }}
            />
          ))}
        </div>
      </main>
    );

  if (dbError)
    return (
      <main className="main page-enter">
        <PageHeader
          breadcrumb={['원가계산', '원가마진표']}
          title="메뉴 원가마진표"
          sub="로드 실패"
        />
        <div
          className="card"
          style={{ padding: 32, textAlign: 'center', color: 'var(--negative)' }}
        >
          데이터베이스 오류: {dbError}
        </div>
      </main>
    );

  return (
    <main className="main page-enter">
      <PageHeader
        breadcrumb={['원가계산', '원가마진표']}
        title="메뉴 원가마진표"
        masterSource
        sub={
          loading
            ? '최신 값 반영 중…'
            : '레시피 원가 기준 메뉴별 원가율 · 플랫폼·할인 시뮬레이션 지원'
        }
        actions={
          <>
            <label
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}
              title="과거 단가 파일을 고르면 그 날짜 단가 기준 원가를 봅니다(보기 전용)"
            >
              과거 단가 보기
              <select
                className="form-input"
                aria-label="과거 단가 보기 — 기준 단가 파일"
                value={asOfFileId == null ? '' : String(asOfFileId)}
                onChange={e => {
                  const picked = priceFiles.find(file => String(file.id) === e.target.value);
                  setAsOfFileId(picked ? picked.id : null);
                }}
                style={{ width: 'auto' }}
              >
                <option value="">끄기 (최신 단가)</option>
                {priceFiles.slice(1).map(file => (
                  <option key={file.id} value={String(file.id)}>
                    {file.updateDate} 단가
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn"
              onClick={handleSaveSnapshot}
              disabled={!stats || !canEdit || loading}
            >
              <Icon.plus style={{ width: 13, height: 13 }} /> 추이 저장
            </button>
            <button className="btn" onClick={() => setShowTrend(true)}>
              <Icon.chart style={{ width: 13, height: 13 }} /> 추이 보기
            </button>
          </>
        }
      />

      {asOfFileId != null && (
        <div
          className="card"
          role="status"
          style={{
            padding: '10px 14px',
            marginBottom: 12,
            fontSize: 13,
            background: 'var(--warn-soft)',
            color: 'var(--warn)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <span>
            <b>{asOfFile?.updateDate || '과거'} 단가 파일 기준</b>으로 보는 중입니다 — 보기 전용이라
            추이 저장·숨김 변경은 막혀 있습니다. {PAST_COST_SIMULATION_LABEL}: 판매가·수수료·엣지
            구성도 지금 값이며, 고정 단가는 쓰지 않습니다.
            {pastReplaced.length > 0 && ` ${describeReplacedPrices(pastReplaced)}.`}
            {pastAssumed.length > 0 && ` ${describeManualAssumed(pastAssumed)}.`}
            {pastIncomplete.length > 0 &&
              ` 그날 단가가 없는 식자재를 써서 원가를 확정할 수 없는 메뉴 ${pastIncomplete.length}개는 표에 계산 불가로 표시했습니다 — ${describeMissingPrices(
                [
                  ...new Map(
                    pastIncomplete.flatMap(item => item.missing).map(m => [m.key || m.name, m])
                  ).values(),
                ]
              )}`}
          </span>
          <button type="button" className="btn" onClick={() => setAsOfFileId(null)}>
            최신 단가로 돌아가기
          </button>
        </div>
      )}

      <MarginSummaryCards
        stats={stats}
        viewMode={viewMode}
        hasAdjustment={hasAdjustment}
        warnPct={warnPct}
        critPct={critPct}
      />

      <MarginFilterBar
        platforms={platforms}
        activePlatId={activePlatId}
        onPlatId={setActivePlatId}
        onShowSettings={() => setShowSettings(true)}
        discOpen={discOpen}
        onDiscOpen={setDiscOpen}
        discType={discType}
        onDiscType={setDiscType}
        discVal={discVal}
        onDiscVal={setDiscVal}
        discount={discount}
        activePlatform={activePlatform}
        viewMode={viewMode}
        onViewMode={setViewMode}
        cats={cats}
        catFilter={catFilter}
        onCatFilter={setCatFilter}
        edgeFilter={edgeFilter}
        onEdgeFilter={setEdgeFilter}
        search={search}
        onSearch={setSearch}
      />

      <MarginCostThresholdBar
        warnPct={warnPct}
        setWarnPct={setWarnPct}
        critPct={critPct}
        setCritPct={setCritPct}
        showHidden={showHidden}
        hiddenCount={hiddenCount}
        setShowHidden={setShowHidden}
      />

      <MarginTableCard
        rows={rows}
        sortedFiltered={sortedFiltered}
        edgeFiltered={edgeFiltered}
        tableSections={tableSections}
        sortKey={sortKey}
        sortDir={sortDir}
        sizeLabels={sizeLabels}
        hasAdjustment={hasAdjustment}
        viewMode={viewMode}
        warnPct={warnPct}
        critPct={critPct}
        activePlatform={activePlatform}
        discount={discount}
        discType={discType}
        discVal={discVal}
        onSort={handleSort}
        onToggleHide={handleToggleHide}
        canEdit={canEdit}
        page={page}
        goTo={goTo}
        totalPages={totalPages}
        total={total}
        pageSize={ROW_PAGE_SIZE}
      />

      {showSettings && (
        <PlatformSettingsModal
          platforms={platforms}
          onSave={handleSavePlatforms}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showTrend && <MarginTrendModal onClose={() => setShowTrend(false)} canEdit={canEdit} />}
    </main>
  );
}
