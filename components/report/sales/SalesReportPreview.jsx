'use client';
import SalesKpiCards from '@/components/report/SalesKpiCards';
import { periodCompareLabel, safeQuantity } from '@/lib/report/period';
import { asDisplayText, asObjectArray } from '@/lib/ui/prop-guards';
import { SalesCategoryShareSection } from './SalesCategoryShareSection';
import { SalesCompareTableSection } from './SalesCompareTableSection';
import { SalesExcludedListSection } from './SalesExcludedListSection';
import { SalesPizzaMoverSection } from './SalesPizzaMoverSection';
import { SalesRankTableSection } from './SalesRankTableSection';
import { SalesDiscontinuedBulkFix } from './SalesDiscontinuedBulkFix';
import { SalesSoldAfterDiscontinuedWarning } from './SalesSoldAfterDiscontinuedWarning';
import { PARENT_COMPANY } from '@/lib/companies';
import { useActiveBrandName } from '@/hooks/useActiveBrandName';
import { reportTitleWithBrand } from '@/lib/report/report-title';
import { revenueMissingNote } from '@/lib/report/sales-export';

function scopeLabel(scope) {
  return scope === 'all' ? '전체 메뉴' : asDisplayText(scope, '전체 메뉴');
}

export default function SalesReportPreview({
  periodLabel,
  scope,
  viewMode,
  periodMode,
  cmpPeriodLabel,
  todayLabel,
  profileName,
  opts,
  kpi,
  catShares,
  groupRanking,
  componentUsage,
  totalShare,
  compareData,
  excludedList,
  warningNote,
  soldAfterDiscontinued,
  canEdit = false,
  onMarkIrregular,
  onUnmarkIrregular,
  onUndiscontinue,
  onUndiscontinueAll,
  onToggleUnregistered,
}) {
  const brandName = useActiveBrandName();
  const safeOpts = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
  const safeCatShares = asObjectArray(catShares);
  const safeGroupRanking = asObjectArray(groupRanking);
  // 비정규메뉴(irregular)는 별도의 배지·해제 흐름이 있으므로 여기 집계에서는 제외 —
  // "메뉴마스터 status=discontinued"로 표시된 항목만 일괄 해제 대상이다.
  const discontinuedRegisteredCount = safeGroupRanking.filter(
    item => item.discontinued && !item.irregular
  ).length;
  const safeExcludedList = Array.isArray(excludedList) ? excludedList : [];
  const safeWarningNote = asDisplayText(warningNote);
  const compareLabel = periodCompareLabel(periodMode);
  const unitLabel = periodMode === 'quarter' ? '분기' : periodMode === 'year' ? '년도' : '월';
  const currentRevenueNote = revenueMissingNote(kpi?.revenueMissingMonths);
  const prevRevenueNote = revenueMissingNote(kpi?.prevRevenueMissingMonths);
  const showRevenueColumns = !!safeOpts.revenue && !currentRevenueNote;

  return (
    <>
      <div className="paper-head">
        <div className="paper-eyebrow">{PARENT_COMPANY.name} 본사 · R&amp;D팀</div>
        <h2 className="paper-title">
          {reportTitleWithBrand(brandName, periodLabel, '판매량 보고서')}
        </h2>
        <div className="paper-meta">
          <span>대상: {scopeLabel(scope)}</span>
          <span>·</span>
          <span>
            {viewMode === 'compare' ? `비교: ${cmpPeriodLabel}` : `해당 ${unitLabel} 순위`}
          </span>
          <span>·</span>
          <span className="mono">
            생성일 {todayLabel} · {asDisplayText(profileName, '')}
          </span>
        </div>
        {safeWarningNote && <div className="paper-meta">주의: {safeWarningNote}</div>}
        {safeOpts.revenue && (currentRevenueNote || prevRevenueNote) && (
          <div className="paper-meta">
            주의:{' '}
            {currentRevenueNote
              ? `이 기간 ${currentRevenueNote}`
              : `${compareLabel} ${prevRevenueNote}`}{' '}
            — 매출액{currentRevenueNote ? '' : ' 증감'}을 숫자로 표시하지 않습니다.
          </div>
        )}
      </div>

      <SalesSoldAfterDiscontinuedWarning items={soldAfterDiscontinued} />

      {safeOpts.summary && (
        <SalesKpiCards
          kpi={kpi}
          catShares={safeCatShares}
          groupRanking={safeGroupRanking}
          showRevenue={!!safeOpts.revenue}
          compareLabel={compareLabel}
        />
      )}

      {safeOpts.catShare && (
        <SalesCategoryShareSection
          catShares={safeCatShares}
          totalShare={totalShare}
          showRevenue={showRevenueColumns}
        />
      )}

      {safeOpts.pizzaMover && viewMode === 'rank' && (
        <SalesPizzaMoverSection
          catShares={safeCatShares}
          groupRanking={safeGroupRanking}
          periodMode={periodMode}
        />
      )}

      {safeOpts.rankTable && viewMode === 'rank' && (
        <SalesDiscontinuedBulkFix
          count={discontinuedRegisteredCount}
          canEdit={canEdit}
          onUndiscontinueAll={onUndiscontinueAll}
        />
      )}

      {safeOpts.rankTable && viewMode === 'rank' && (
        <SalesRankTableSection
          opts={showRevenueColumns ? safeOpts : { ...safeOpts, revenue: false }}
          periodLabel={periodLabel}
          catShares={safeCatShares}
          groupRanking={safeGroupRanking}
          showRevenue={showRevenueColumns}
          compareLabel={compareLabel}
          canEdit={canEdit}
          onMarkIrregular={onMarkIrregular}
          onUnmarkIrregular={onUnmarkIrregular}
          onUndiscontinue={onUndiscontinue}
          onToggleUnregistered={onToggleUnregistered}
        />
      )}

      {safeOpts.rankTable && viewMode === 'rank' && asObjectArray(componentUsage).length > 0 && (
        <div className="paper-meta">
          구성품 사용량(판매량 미포함):{' '}
          {asObjectArray(componentUsage)
            .map(
              item =>
                `${asDisplayText(item.name)} ${safeQuantity(item.quantity).toLocaleString()}개`
            )
            .join(', ')}{' '}
          — 콤보 메뉴(○○+콘코울슬로)에 들어간 수량
        </div>
      )}

      {safeOpts.rankTable && viewMode === 'compare' && (
        <SalesCompareTableSection
          compareData={compareData}
          catShares={safeCatShares}
          groupRanking={safeGroupRanking}
          periodLabel={periodLabel}
          cmpPeriodLabel={cmpPeriodLabel}
        />
      )}

      {safeOpts.excluded && <SalesExcludedListSection excludedList={safeExcludedList} />}

      <div className="paper-foot">
        <span className="muted" style={{ fontSize: 11 }}>
          7번가 R&amp;D 플랫폼
        </span>
      </div>
    </>
  );
}
