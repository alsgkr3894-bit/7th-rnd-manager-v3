'use client';

import { CostReportView } from './CostReportView';
import { CostReportChangeSection } from './report-view/CostReportChangeSection';
import { RecipePrintView } from './RecipePrintView';
import { useReportGeneratedMeta } from '@/hooks/useReportGeneratedMeta';
import { PARENT_COMPANY } from '@/lib/companies';
import { useActiveBrandName } from '@/hooks/useActiveBrandName';
import { reportTitleWithBrand } from '@/lib/report/report-title';

export function CostReportPreview({
  viewTab,
  onViewTab,
  activeCats,
  totalCount,
  recipeSections,
  recipeMenuCount,
  riskThreshold,
  opts,
  catStats,
  allAvg,
  allRisk,
  allMaxRate,
  riskMenus,
  diagnostics,
  viewLabel,
  costChange,
  cats,
  onCostChangeBase,
}) {
  const { spacedDateLabel, profileName } = useReportGeneratedMeta();
  const brandName = useActiveBrandName();

  return (
    <>
      <div className="paper-head">
        <div className="paper-eyebrow">{PARENT_COMPANY.name} 본사 · 원가관리</div>
        <h2 className="paper-title">
          {viewTab === 'recipe'
            ? reportTitleWithBrand(brandName, '레시피 출력')
            : viewTab === 'change'
              ? reportTitleWithBrand(brandName, '원가 변동 비교')
              : reportTitleWithBrand(brandName, '제품원가표 (단가 기준)')}
        </h2>
        <div className="paper-meta">
          <span>
            대상: {activeCats.length}개 카테고리 · {totalCount}개 메뉴
          </span>
          {viewTab === 'recipe' && (
            <>
              <span>·</span>
              <span>레시피 {recipeMenuCount}메뉴</span>
            </>
          )}
          <span>·</span>
          <span className="mono">
            적용단가기준일 {spacedDateLabel} · {profileName}
          </span>
        </div>
      </div>

      <div className="no-print" style={{ display: 'flex', gap: 4, margin: '4px 0 12px' }}>
        <button
          className={`btn sm ${viewTab === 'report' ? 'primary' : 'ghost'}`}
          onClick={() => onViewTab('report')}
        >
          원가계산 보고서
        </button>
        <button
          className={`btn sm ${viewTab === 'change' ? 'primary' : 'ghost'}`}
          onClick={() => onViewTab('change')}
        >
          원가 변동
        </button>
        <button
          className={`btn sm ${viewTab === 'recipe' ? 'primary' : 'ghost'}`}
          onClick={() => onViewTab('recipe')}
        >
          레시피 출력
        </button>
      </div>

      {viewTab === 'report' && (
        <>
          <CostReportView
            opts={opts}
            catStats={catStats}
            totalCount={totalCount}
            allAvg={allAvg}
            allRisk={allRisk}
            allMaxRate={allMaxRate}
            riskThreshold={riskThreshold}
            activeCats={activeCats}
            riskMenus={riskMenus}
            diagnostics={diagnostics}
          />
          {opts.recipeAppendix && recipeSections.length > 0 && (
            <div className="recipe-print-appendix">
              <div className="recipe-print-appendix-head no-print">부록 · 레시피 출력</div>
              <RecipePrintView sections={recipeSections} hideOverview />
            </div>
          )}
        </>
      )}

      {viewTab === 'change' && (
        <CostReportChangeSection change={costChange} cats={cats} onBaseChange={onCostChangeBase} />
      )}

      {viewTab === 'recipe' && <RecipePrintView sections={recipeSections} />}

      <div className="paper-foot">
        <span>{viewLabel}</span>
        <span className="mono">7번가 R&amp;D 플랫폼</span>
      </div>
    </>
  );
}
