import { withDownloadDateSuffix } from '@/lib/download';
import { periodCompareLabel, safeQuantity } from '@/lib/report/period';
import { safeRevenue } from '@/lib/sales/revenue';
import { formatRankChange } from '@/lib/sales/ranking';
import { safeSheetName } from '@/lib/sales/export-xlsx';
import { asDisplayText, asFiniteNumber, asObjectArray } from '@/lib/ui/prop-guards';

const DEFAULT_BRAND_NAME = '7번가';

function percentCell(value) {
  const n = asFiniteNumber(value, null);
  if (n == null) return '—';
  return Number(n.toFixed(1));
}

function getScopeLabel(scope) {
  if (scope === 'all') return '전체';
  if (scope === 'pizza') return '피자';
  return asDisplayText(scope, '전체');
}

function getSizeQuantity(item, size) {
  const found = asObjectArray(item?.sizes).find(row => asDisplayText(row.size) === size);
  return safeQuantity(found?.quantity);
}

function getSizeRevenue(item, size) {
  const found = asObjectArray(item?.sizes).find(row => asDisplayText(row.size) === size);
  return safeRevenue(found?.revenue);
}

function summaryRevenue(value) {
  return value == null ? '미집계' : safeRevenue(value);
}

export function revenueMissingNote(months) {
  const list = asObjectArray(months);
  if (list.length === 0) return '';
  return `매출 미집계 월 포함 (${list.map(m => `${m.year}년 ${m.month}월`).join(', ')})`;
}

export function formatSalesReportPeriodPart(periodLabel) {
  const label = asDisplayText(periodLabel, '');
  return label.replace(/(\d+)년\s+(\d+)월/, (_, y, m) => `${y}년${m.padStart(2, '0')}월`);
}

export function buildSalesReportFileName({ brandName, periodLabel } = {}) {
  return `${asDisplayText(brandName, DEFAULT_BRAND_NAME)}_${formatSalesReportPeriodPart(
    periodLabel
  )} 판매량 보고서.xlsx`;
}

export function buildSalesReportWorkbookSheets({
  periodLabel,
  periodMode,
  scope,
  kpi,
  catShares,
  groupRanking,
  componentUsage,
  opts,
  viewMode,
  compareData,
  cmpPeriodLabel,
  warningNote,
} = {}) {
  const safePeriodLabel = asDisplayText(periodLabel);
  const safeOpts = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
  const safeCatShares = asObjectArray(catShares);
  const safeGroupRanking = asObjectArray(groupRanking);
  const totalShare = safeCatShares.reduce((sum, item) => sum + safeQuantity(item.value), 0);
  const currentRevenueNote = revenueMissingNote(kpi?.revenueMissingMonths);
  const prevRevenueNote = revenueMissingNote(kpi?.prevRevenueMissingMonths);
  const wantRevenue = !!safeOpts.revenue;
  const showRevenue = wantRevenue && !currentRevenueNote;
  const compareLabel = periodCompareLabel(periodMode);
  const safeWarningNote = asDisplayText(warningNote);

  const sheets = [
    {
      name: '요약',
      rows: [
        ['항목', '값'],
        ['기간', safePeriodLabel],
        ['대상', getScopeLabel(scope)],
        ...(safeWarningNote ? [['주의', safeWarningNote]] : []),
        ...(safeOpts.summary
          ? [
              ['총 판매량', safeQuantity(kpi?.current)],
              ...(wantRevenue
                ? [['총 매출액', currentRevenueNote || summaryRevenue(kpi?.revenue)]]
                : []),
              [`${compareLabel} 판매량`, safeQuantity(kpi?.previous)],
              ...(wantRevenue
                ? [
                    [
                      `${compareLabel} 매출액`,
                      prevRevenueNote || summaryRevenue(kpi?.previousRevenue),
                    ],
                  ]
                : []),
              [`${compareLabel} 대비(%)`, percentCell(kpi?.deltaPct)],
              ...(wantRevenue
                ? [
                    [
                      `매출 ${compareLabel} 대비(%)`,
                      currentRevenueNote || prevRevenueNote || percentCell(kpi?.revenueDeltaPct),
                    ],
                  ]
                : []),
              ['카테고리 수', safeCatShares.length],
            ]
          : []),
      ],
    },
  ];

  if (safeOpts.catShare) {
    sheets.push({
      name: '카테고리별 비중',
      rows: [
        ['카테고리', '판매량', ...(showRevenue ? ['매출액'] : []), '비중(%)'],
        ...safeCatShares.map(item => [
          asDisplayText(item.name, '미분류'),
          safeQuantity(item.value),
          ...(showRevenue ? [safeRevenue(item.revenue)] : []),
          totalShare > 0 ? Number(((safeQuantity(item.value) / totalShare) * 100).toFixed(1)) : 0,
        ]),
      ],
    });
  }

  const showRankSheets = !!safeOpts.rankTable && viewMode !== 'compare';
  if (showRankSheets) {
    for (const item of asObjectArray(componentUsage)) {
      sheets[0].rows.push([
        `구성품 사용량(판매량 미포함) · ${asDisplayText(item.name, '—')}`,
        safeQuantity(item.quantity),
      ]);
    }
  }

  const rankHeaders = ['순위', '메뉴명', '카테고리', '판매량'];
  if (showRevenue) rankHeaders.push('매출액');
  if (safeOpts.prevComp) rankHeaders.push(compareLabel, '증감', '증감(%)', '순위 변동');
  if (safeOpts.variant) {
    if (showRevenue) rankHeaders.push('L판매', 'L매출', 'R판매', 'R매출', '기타', '기타매출');
    else rankHeaders.push('L판매', 'R판매', '기타');
  }

  if (showRankSheets) {
    sheets.push({
      name: '전체 메뉴 순위',
      rows: [
        rankHeaders,
        ...safeGroupRanking.map(item => {
          const row = [
            asFiniteNumber(item.rank, 0) ?? 0,
            asDisplayText(item.name, '—'),
            asDisplayText(item.category),
            safeQuantity(item.quantity),
          ];
          if (showRevenue) row.push(safeRevenue(item.revenue));
          if (safeOpts.prevComp) {
            row.push(
              safeQuantity(item.prevQty),
              safeQuantity(item.delta),
              percentCell(item.deltaPct),
              // 전체 순위 기준 — 카테고리별 시트는 카테고리 안 순위 기준
              formatRankChange(asFiniteNumber(item.rank, 0) ?? 0, item.prevRank)
            );
          }
          if (safeOpts.variant) {
            const l = getSizeQuantity(item, 'L');
            const r = getSizeQuantity(item, 'R');
            const lRevenue = getSizeRevenue(item, 'L');
            const rRevenue = getSizeRevenue(item, 'R');
            const etc = safeQuantity(item.quantity) - l - r;
            const etcRevenue = safeRevenue(item.revenue) - lRevenue - rRevenue;
            if (showRevenue) row.push(l, lRevenue, r, rRevenue, etc > 0 ? etc : 0, etcRevenue);
            else row.push(l, r, etc > 0 ? etc : 0);
          }
          return row;
        }),
      ],
    });
  }

  const usedSheetNames = new Map();
  const categories = showRankSheets
    ? [...new Set(safeGroupRanking.map(item => asDisplayText(item.category)).filter(Boolean))]
    : [];
  for (const category of categories) {
    const items = safeGroupRanking.filter(item => asDisplayText(item.category) === category);
    const rows = [
      [
        '순위',
        '메뉴명',
        '판매량',
        ...(showRevenue ? ['매출액'] : []),
        ...(safeOpts.prevComp ? [compareLabel, '증감', '순위 변동'] : []),
      ],
      ...items.map((item, index) => [
        index + 1,
        asDisplayText(item.name, '—'),
        safeQuantity(item.quantity),
        ...(showRevenue ? [safeRevenue(item.revenue)] : []),
        ...(safeOpts.prevComp
          ? [
              safeQuantity(item.prevQty),
              safeQuantity(item.delta),
              formatRankChange(index + 1, item.prevCategoryRank),
            ]
          : []),
      ]),
    ];
    const baseName = safeSheetName(category);
    const count = usedSheetNames.get(baseName) ?? 0;
    usedSheetNames.set(baseName, count + 1);
    sheets.push({
      name: count > 0 ? safeSheetName(category, { suffix: `(${count})` }) : baseName,
      rows,
    });
  }

  const compareRows = asObjectArray(compareData?.rows);
  if (safeOpts.rankTable && compareRows.length > 0) {
    const safeCmpLabel = asDisplayText(cmpPeriodLabel, '비교 기간');
    sheets.push({
      name: '기간 비교',
      rows: [
        ['메뉴명', '카테고리', safePeriodLabel, safeCmpLabel, '증감', '증감(%)'],
        ...[...compareRows]
          .sort(
            (x, y) => safeQuantity(y.a) - safeQuantity(x.a) || safeQuantity(y.b) - safeQuantity(x.b)
          )
          .map(row => [
            asDisplayText(row.name, '—'),
            asDisplayText(row.category, '미분류'),
            safeQuantity(row.a),
            safeQuantity(row.b),
            safeQuantity(row.a) - safeQuantity(row.b),
            percentCell(row.pct),
          ]),
        [
          '합계',
          '',
          safeQuantity(compareData.totalA),
          safeQuantity(compareData.totalB),
          safeQuantity(compareData.totalA) - safeQuantity(compareData.totalB),
          percentCell(compareData.totalPct),
        ],
      ],
    });
  }

  return sheets;
}

export function appendSalesReportWorkbookSheets(XLSX, wb, sheets) {
  for (const sheet of asObjectArray(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name);
  }
}

export function exportSalesReportWorkbook(XLSX, params = {}) {
  const wb = XLSX.utils.book_new();
  appendSalesReportWorkbookSheets(XLSX, wb, buildSalesReportWorkbookSheets(params));
  const fileName = buildSalesReportFileName(params);
  XLSX.writeFile(wb, withDownloadDateSuffix(fileName));
}
