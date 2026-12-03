'use client';

import { formatNumber } from '@/lib/format';
import { buildMarginExcelRows, buildMarginExcelRowsAllPlatforms } from '@/lib/cost/margin/export';
import {
  buildMarginPizzaCostRateSummary,
  buildMarginReportSummary,
} from '@/lib/cost/margin/report-options';
import { useReportGeneratedMeta } from '@/hooks/useReportGeneratedMeta';
import { PARENT_COMPANY } from '@/lib/companies';

function displayCell(value) {
  if (value === '' || value == null) return '—';
  if (typeof value === 'number' && Number.isFinite(value)) return formatNumber(Math.round(value));
  return String(value);
}

const CATEGORY_COL_WIDTH = 130;
const MENU_NAME_COL_WIDTH = 220;

function dataColWidth(headerCount) {
  return headerCount > 10 ? 72 : 84;
}

function columnWidths(headers) {
  const dataWidth = dataColWidth(headers.length);
  return headers.map((_, index) => {
    if (index === 0) return CATEGORY_COL_WIDTH;
    if (index === 1) return MENU_NAME_COL_WIDTH;
    return dataWidth;
  });
}

function PreviewTable({
  rows,
  sizeLabels,
  viewMode,
  activePlatform,
  platforms,
  isAllPlatforms,
  discount,
  skipEmptyRows = false,
}) {
  const sheetRows = isAllPlatforms
    ? buildMarginExcelRowsAllPlatforms(rows, sizeLabels, viewMode, platforms, discount)
    : buildMarginExcelRows(rows, sizeLabels, viewMode, activePlatform, discount);
  const headers = sheetRows[0] || [];
  // 사이즈별로 나눈 표에서는 그 사이즈가 없는 메뉴(칸이 모두 빈 행)를 뺀다
  const bodyRows = sheetRows
    .slice(1)
    .filter(row => !skipEmptyRows || row.slice(2).some(value => value !== '' && value != null));
  const widths = columnWidths(headers);
  const totalWidth = widths.reduce((sum, w) => sum + w, 0);

  const clipStyle = {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };

  return (
    <div className="paper-table-scroll" style={{ overflowX: 'auto' }}>
      <table
        className="paper-table margin-print-table"
        style={{ tableLayout: 'fixed', width: totalWidth }}
      >
        <colgroup>
          {widths.map((width, index) => (
            <col key={index} style={{ width }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {headers.map((header, index) => (
              <th
                key={`${header}-${index}`}
                title={header}
                style={{ ...clipStyle, ...(index >= 2 ? { textAlign: 'right' } : null) }}
              >
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bodyRows.length ? (
            bodyRows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {headers.map((_, index) => (
                  <td
                    key={index}
                    title={displayCell(row[index])}
                    style={{ ...clipStyle, ...(index >= 2 ? { textAlign: 'right' } : null) }}
                  >
                    {displayCell(row[index])}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={Math.max(headers.length, 1)} style={{ textAlign: 'center' }}>
                출력할 메뉴가 없습니다
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** 전체 비교 모드에서만 사이즈마다 표를 따로 만든다 */
function splitBySize(sizeLabels, isAllPlatforms) {
  return isAllPlatforms && sizeLabels.length > 1 ? sizeLabels.map(label => [label]) : [sizeLabels];
}

function SummaryCard({ label, value, sub }) {
  return (
    <div className="paper-stat">
      <div className="paper-stat-label">{label}</div>
      <div className="paper-stat-value">{value}</div>
      {sub && <div className="paper-stat-sub">{sub}</div>}
    </div>
  );
}

function formatRateMetric(metric) {
  return metric?.count ? `${metric.avg.toFixed(1)}%` : '—';
}

function metricSub(metric) {
  return metric?.count ? `${formatNumber(metric.count)}개 가격 기준` : '';
}

function PizzaCostRateSummary({ summary }) {
  if (!summary?.total?.count) return null;
  const categoryRows = Array.isArray(summary.categories) ? summary.categories : [];

  return (
    <section className="paper-cat-section">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          marginBottom: 8,
        }}
      >
        <h3>피자 원가율 요약</h3>
        <span className="muted" style={{ fontSize: 11 }}>
          전체 · L 사이즈 · R 사이즈 평균
        </span>
      </div>

      <div className="paper-stat-row" style={{ marginBottom: 10 }}>
        <SummaryCard
          label="전체 피자 평균원가율"
          value={formatRateMetric(summary.total)}
          sub={metricSub(summary.total)}
        />
        <SummaryCard
          label="L 사이즈 평균원가율"
          value={formatRateMetric(summary.sizes?.L)}
          sub={metricSub(summary.sizes?.L)}
        />
        <SummaryCard
          label="R 사이즈 평균원가율"
          value={formatRateMetric(summary.sizes?.R)}
          sub={metricSub(summary.sizes?.R)}
        />
      </div>

      <table className="paper-table" style={{ tableLayout: 'fixed' }}>
        <thead>
          <tr>
            <th>피자 카테고리</th>
            <th style={{ textAlign: 'right' }}>전체 평균원가율</th>
            <th style={{ textAlign: 'right' }}>L 평균원가율</th>
            <th style={{ textAlign: 'right' }}>R 평균원가율</th>
            <th style={{ textAlign: 'right' }}>기준 가격 수</th>
          </tr>
        </thead>
        <tbody>
          {categoryRows.map(row => (
            <tr key={row.category}>
              <td>{row.category}</td>
              <td style={{ textAlign: 'right' }}>{formatRateMetric(row.total)}</td>
              <td style={{ textAlign: 'right' }}>{formatRateMetric(row.sizes?.L)}</td>
              <td style={{ textAlign: 'right' }}>{formatRateMetric(row.sizes?.R)}</td>
              <td style={{ textAlign: 'right' }}>{formatNumber(row.total?.count || 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function MarginReportPreview({
  rows,
  sections,
  activePlatform,
  platforms,
  isAllPlatforms,
  discount,
  viewMode,
  selectedCategoryCount,
  selectedEdgeCount,
  selectedSizeCount,
}) {
  const summary = buildMarginReportSummary(rows, activePlatform, discount, viewMode);
  const pizzaCostRateSummary = isAllPlatforms
    ? null
    : buildMarginPizzaCostRateSummary(rows, activePlatform, discount);
  const modeLabel = viewMode === 'margin' ? '마진율' : '원가율';
  const platformCount = platforms?.length || 0;
  const platformLabel = !isAllPlatforms
    ? activePlatform?.name || '기본'
    : platformCount
      ? `선택 비교 (${platformCount}개)`
      : '선택 없음';
  const { isoDateLabel, profileName } = useReportGeneratedMeta();

  return (
    <>
      <div className="paper-head">
        <div className="paper-eyebrow">{PARENT_COMPANY.name} 본사 · 원가마진표</div>
        <h2 className="paper-title">메뉴 원가마진표</h2>
        <div className="paper-meta">
          <span>대상: {summary.rowCount}개 메뉴</span>
          <span>·</span>
          <span>{selectedCategoryCount}개 카테고리</span>
          <span>·</span>
          <span>{selectedEdgeCount}개 엣지</span>
          <span>·</span>
          <span>{selectedSizeCount}개 사이즈</span>
          <span>·</span>
          <span className="mono">
            출력일 {isoDateLabel} · {profileName}
          </span>
        </div>
      </div>

      <div className="paper-stat-row">
        <SummaryCard label="출력 메뉴" value={`${formatNumber(summary.rowCount)}개`} />
        <SummaryCard label="카테고리" value={`${formatNumber(summary.categoryCount)}개`} />
        <SummaryCard label="플랫폼" value={platformLabel} />
        {isAllPlatforms ? (
          <SummaryCard
            label={`플랫폼별 ${modeLabel}`}
            value={platformCount ? '아래 표 참고' : '—'}
            sub={
              platformCount
                ? '메뉴별 표에서 플랫폼 컬럼을 비교하세요'
                : '플랫폼을 1개 이상 선택하세요'
            }
          />
        ) : (
          <SummaryCard
            label={`평균 ${modeLabel}`}
            value={summary.metricCount ? `${summary.avgMetric.toFixed(1)}%` : '—'}
            sub={`${formatNumber(summary.metricCount)}개 가격 기준`}
          />
        )}
      </div>

      <PizzaCostRateSummary summary={pizzaCostRateSummary} />

      {sections.length ? (
        sections.map(section => (
          <section key={section.id} className="paper-cat-section">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                marginBottom: 8,
              }}
            >
              <h3>{section.title}</h3>
              <span className="muted" style={{ fontSize: 11 }}>
                {section.rows.length}개 메뉴 · {section.sizeLabels.join(', ')}
              </span>
            </div>
            {/* 플랫폼 전체 비교는 열이 사이즈 수 × 플랫폼 수라 한 표에 담으면 인쇄 폭을 넘는다 — 사이즈마다 표를 나눈다 */}
            {splitBySize(section.sizeLabels, isAllPlatforms).map(labels => (
              <div key={labels.join('|')} className="margin-size-group">
                {isAllPlatforms && section.sizeLabels.length > 1 && (
                  <div
                    className="muted"
                    style={{ fontSize: 11, fontWeight: 700, margin: '10px 0 4px' }}
                  >
                    {labels[0]} 사이즈
                  </div>
                )}
                <PreviewTable
                  rows={section.rows}
                  sizeLabels={labels}
                  viewMode={viewMode}
                  activePlatform={activePlatform}
                  platforms={platforms}
                  isAllPlatforms={isAllPlatforms}
                  discount={discount}
                  skipEmptyRows={labels.length < section.sizeLabels.length}
                />
              </div>
            ))}
          </section>
        ))
      ) : (
        <div className="report-empty-banner">선택한 조건에 맞는 원가마진표 행이 없습니다.</div>
      )}

      <div className="paper-foot">
        <span>원가마진표 보고서</span>
        <span className="mono">7번가 R&amp;D 플랫폼</span>
      </div>
    </>
  );
}
