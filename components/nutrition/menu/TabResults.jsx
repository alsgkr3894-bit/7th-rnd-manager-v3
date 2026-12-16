'use client';
import { useState, useMemo } from 'react';
import { Icon } from '@/components/icons';
import { Pagination } from '@/components/ui/Pagination';
import { usePagination } from '@/hooks/usePagination';
import { NutritionResultRow } from './NutritionResultRow';
import { ResultsToolbar } from './ResultsToolbar';
import { NUTRITION_FIELDS, calcAllResults } from '@/lib/nutrition/values/store';
import {
  buildSetPreviewRows,
  formatMissingNutrition,
  MISSING_NUTRITION_LABEL,
} from '@/lib/nutrition/values/set-calc';
import { isMissingNutritionResult as isMissingResult } from '@/lib/nutrition/values/calc';
import { downloadCsv } from '@/lib/download';
import { isPersonalPizzaMenu, resolveNutritionGroup } from '@/lib/nutrition/menu-group';
import { asDisplayText, asObjectArray, asRecord } from '@/lib/ui/prop-guards';

const SET_GROUP_LABEL = '세트박스 (총열량·총중량 기준, 100g 아님)';

function formatRangeCell(min, max) {
  if (min == null && max == null) return null;
  if (min === max) return min;
  return `${min}~${max}`;
}

const PAGE_SIZE = 100;

const GROUP_HEADER_STYLE = {
  fontWeight: 800,
  fontSize: 11,
  color: 'var(--text-4)',
  background: 'var(--surface-2)',
  letterSpacing: '0.05em',
  textTransform: 'uppercase',
};

export function TabResults({ menus, rawMap, edgeMap, menuMasters, setComps, menuSearch = '' }) {
  const [filterMenu, setFilterMenu] = useState('전체');
  const [missingOnly, setMissingOnly] = useState(false);
  const safeMenus = useMemo(() => asObjectArray(menus), [menus]);
  const safeMenuMasters = useMemo(() => asObjectArray(menuMasters), [menuMasters]);
  const safeSetComps = useMemo(() => asObjectArray(setComps), [setComps]);
  const exemptCodes = useMemo(
    () =>
      new Set(
        safeMenuMasters
          .filter(m => m?.nutritionExempt === true)
          .flatMap(m => {
            const code = String(m.menuCode || '').trim();
            return [code, code.replace(/-(?:L|R)$/i, '')];
          })
          .filter(Boolean)
      ),
    [safeMenuMasters]
  );
  const safeRawMap = asRecord(rawMap);
  const safeEdgeMap = asRecord(edgeMap);
  const searchText = asDisplayText(menuSearch).trim().toLowerCase();

  const masterByCode = useMemo(
    () => Object.fromEntries(safeMenuMasters.map(m => [m.menuCode, m])),
    [safeMenuMasters]
  );

  const pizzaMenus = useMemo(
    () =>
      safeMenus.filter(
        m =>
          resolveNutritionGroup(m, masterByCode) === '피자' && !isPersonalPizzaMenu(m, masterByCode)
      ),
    [safeMenus, masterByCode]
  );

  const menuResults = useMemo(
    () =>
      calcAllResults({
        menus: safeMenus,
        rawMap: safeRawMap,
        edgeMap: safeEdgeMap,
        compositions: [],
        masterByCode,
      }),
    [safeMenus, safeRawMap, safeEdgeMap, masterByCode]
  );

  const setResults = useMemo(
    () =>
      buildSetPreviewRows(
        safeSetComps,
        safeMenus,
        safeRawMap,
        masterByCode,
        pizzaMenus,
        safeEdgeMap
      ).map((r, index) => ({
        menuCode: `__set__${r.setName}__${r.side}__${index}`,
        menuName: `${r.setName} (${r.side}세트)`,
        crustType: r.missing.length
          ? `세트 — ${MISSING_NUTRITION_LABEL} (누락: ${formatMissingNutrition(r.missing)})`
          : '세트',
        groupLabel: SET_GROUP_LABEL,
        isDerived: false,
        weight: formatRangeCell(r.minWeight, r.maxWeight),
        kcal: formatRangeCell(r.minKcal, r.maxKcal),
      })),
    [safeSetComps, safeMenus, safeRawMap, masterByCode, pizzaMenus, safeEdgeMap]
  );

  const results = useMemo(() => [...menuResults, ...setResults], [menuResults, setResults]);

  const menuNames = useMemo(
    () => ['전체', ...safeMenus.map(m => m.menuName), ...setResults.map(r => r.menuName)],
    [safeMenus, setResults]
  );

  const filtered = useMemo(() => {
    let r = results;
    if (searchText) {
      r = r.filter(row =>
        [row.menuName, row.menuCode, row.crustType]
          .map(value => asDisplayText(value).toLowerCase())
          .some(value => value.includes(searchText))
      );
    }
    if (filterMenu !== '전체') r = r.filter(x => x.menuName === filterMenu);
    // 표기대상 아님으로 지정한 메뉴(소스·피클 등)는 입력 누락으로 세지 않는다
    if (missingOnly) r = r.filter(x => isMissingResult(x) && !exemptCodes.has(x.menuCode));
    return r;
  }, [results, searchText, filterMenu, missingOnly, exemptCodes]);

  // 그룹 헤더 삽입용 — menuCode 단위로 그룹을 추적
  const menuGroupMap = useMemo(() => {
    const map = {};
    safeMenus.forEach(m => {
      map[m.menuCode] = resolveNutritionGroup(m, masterByCode);
    });
    return map;
  }, [safeMenus, masterByCode]);

  const { page, goTo, totalPages, paged, total } = usePagination(filtered, PAGE_SIZE);

  const hasData = filtered.some(r => r.kcal);
  const hasRows = filtered.length > 0;

  function exportCsv() {
    const headers = [
      '메뉴명',
      '크러스트 타입',
      ...NUTRITION_FIELDS.map(f => `${f.label}(${f.unit})`),
    ];
    const rows = filtered.map(r => [
      r.menuName || '',
      r.crustType || '',
      ...NUTRITION_FIELDS.map(f => (isMissingResult(r) ? '' : (r[f.key] ?? ''))),
    ]);
    downloadCsv(
      [headers, ...rows],
      missingOnly ? '영양성분_누락메뉴.csv' : '영양성분_계산결과.csv'
    );
  }

  // 현재 페이지 행들에 그룹 헤더 삽입 (그룹 헤더는 페이지 단위로 다시 시작)
  const tableRows = useMemo(() => {
    if (filterMenu !== '전체') return paged.map(r => ({ type: 'data', row: r }));
    const result = [];
    let lastGroup = null;
    paged.forEach(r => {
      const g = r.groupLabel || menuGroupMap[r.menuCode] || '기타';
      if (g !== lastGroup) {
        result.push({ type: 'group', label: g });
        lastGroup = g;
      }
      result.push({ type: 'data', row: r });
    });
    return result;
  }, [paged, filterMenu, menuGroupMap]);

  return (
    <div style={{ marginTop: 20 }}>
      <ResultsToolbar
        filterMenu={filterMenu}
        onFilterMenu={setFilterMenu}
        menuNames={menuNames}
        missingOnly={missingOnly}
        onToggleMissingOnly={() => setMissingOnly(v => !v)}
        onExportCsv={exportCsv}
        exportDisabled={filtered.length === 0}
      />

      {!hasRows || (!hasData && !missingOnly) ? (
        <div className="card" style={{ display: 'grid', placeItems: 'center', minHeight: 180 }}>
          <div style={{ textAlign: 'center', color: 'var(--text-4)' }}>
            <Icon.beaker style={{ width: 28, height: 28 }} />
            <div style={{ marginTop: 8, fontSize: 13 }}>
              {missingOnly
                ? '조건에 맞는 누락 메뉴가 없어요'
                : '베이스 영양성분과 엣지 설정을 완료하면 계산 결과가 표시돼요'}
            </div>
          </div>
        </div>
      ) : (
        <div className="card table-card">
          <div className="table-wrap">
            <table className="data-table" style={{ minWidth: 1000 }}>
              <thead>
                <tr>
                  <th style={{ minWidth: 140 }}>메뉴명</th>
                  <th style={{ width: 110 }}>크러스트 타입</th>
                  {NUTRITION_FIELDS.map(f => (
                    <th key={f.key} style={{ textAlign: 'right', width: 80 }}>
                      {f.label}
                      <br />
                      <span style={{ fontWeight: 400, color: 'var(--text-4)', fontSize: 10 }}>
                        ({f.unit})
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tableRows.map((item, i) => {
                  if (item.type === 'group') {
                    return (
                      <tr key={`g-${i}`}>
                        <td colSpan={2 + NUTRITION_FIELDS.length} style={GROUP_HEADER_STYLE}>
                          <span style={{ padding: '2px 14px', display: 'block' }}>
                            {item.label}
                          </span>
                        </td>
                      </tr>
                    );
                  }
                  const r = item.row;
                  return (
                    <NutritionResultRow
                      key={`${r.menuCode || r.menuName || 'row'}-${asDisplayText(r.crustType, '—')}-${i}`}
                      row={r}
                      isEmpty={isMissingResult(r)}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ borderTop: '1px solid var(--divider)' }}>
            <Pagination
              page={page}
              totalPages={totalPages}
              onPage={goTo}
              total={total}
              pageSize={PAGE_SIZE}
            />
          </div>
        </div>
      )}

      <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-4)' }}>
        총 {filtered.length}행 (전체 {results.length}행)
      </div>
    </div>
  );
}
