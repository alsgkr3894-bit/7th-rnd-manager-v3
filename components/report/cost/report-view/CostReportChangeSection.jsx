import { formatNumber } from '@/lib/format';
import { costReportMenuLabel } from '@/lib/report/cost-menu-display';
import {
  describeManualAssumed,
  describeMissingPrices,
  describeReplacedPrices,
  PAST_COST_SIMULATION_LABEL,
  PAST_COST_SIMULATION_PRINT_NOTE,
} from '@/lib/report/cost-comparison';

const RISE = 'var(--negative)';
const FALL = 'var(--positive)';
const signed = (value, digits = 0) =>
  `${value > 0 ? '+' : '−'}${formatNumber(Math.abs(Number(value.toFixed(digits))))}`;
const toneOf = delta => ({ fontWeight: 700, color: delta > 0 ? RISE : FALL });
const rateText = rate => (rate > 0 ? `${rate.toFixed(1)}%` : '—');

const S_SELECT = {
  padding: '6px 8px',
  borderRadius: 6,
  border: '1px solid var(--border)',
  background: 'var(--surface)',
  color: 'var(--text-1)',
  fontSize: 12,
};

/** 비교 기준일 — 화면에서만 보이고 인쇄에는 제목의 날짜가 남는다 */
function BaseDateSelect({ change, onChange }) {
  const autoDate = change.options.find(option => option.id === change.autoId)?.date;
  return (
    <label
      className="no-print"
      style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 8 }}
    >
      비교 기준일
      <select
        aria-label="원가 변동 비교 기준일"
        style={S_SELECT}
        value={change.baseFileId === change.autoId ? '' : String(change.baseFileId)}
        onChange={event => onChange(event.target.value)}
      >
        <option value="">자동 — 단가가 달랐던 가장 최근 날 ({autoDate})</option>
        {change.options.map(option => (
          <option key={option.id} value={String(option.id)}>
            {option.date}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * 원가 변동 비교 — 기준일의 제때 단가로 계산한 원가와 현재 원가의 차이.
 * @param {{ change: object|null, cats: Record<string, boolean>,
 *   onBaseChange: (fileId: string) => void }} props
 */
export function CostReportChangeSection({ change, cats, onBaseChange }) {
  if (!change) {
    return (
      // 비교할 것이 없다는 안내는 화면에서만 — 인쇄물에는 넣지 않는다
      <div className="paper-section no-print">
        <div className="paper-section-title">원가 변동 비교</div>
        <p className="muted" style={{ fontSize: 12 }}>
          비교할 이전 단가 파일이 없습니다. 제때 단가 파일이 두 개 이상 쌓이면 표시됩니다.
        </p>
      </div>
    );
  }

  if (change.error) {
    return (
      <div className="paper-section no-print">
        <div className="paper-section-title">원가 변동 비교</div>
        <p style={{ fontSize: 12, color: 'var(--negative)' }}>
          원가 변동 비교를 계산하지 못했습니다: {change.error}
        </p>
      </div>
    );
  }

  const menus = change.menus.filter(menu => cats[menu.catId]);
  const rises = menus.filter(menu => menu.delta > 0).length;
  const notComparable = change.notComparable.filter(menu => cats[menu.catId]);

  return (
    <div className="paper-section">
      <div className="paper-section-title">
        원가 변동 비교 — {PAST_COST_SIMULATION_LABEL} ({change.baseDate} → {change.latestDate} 단가)
      </div>
      <BaseDateSelect change={change} onChange={onBaseChange} />
      <p style={{ fontSize: 12, margin: '0 0 8px' }}>
        {menus.length === 0
          ? '선택한 카테고리에서 원가가 달라진 메뉴가 없습니다.'
          : `원가가 달라진 메뉴 ${menus.length}개 (오름 ${rises} · 내림 ${menus.length - rises})`}
        {change.unpriced > 0 && ` · 한쪽에 단가가 없어 비교하지 못한 메뉴 ${change.unpriced}개`}
      </p>

      {menus.length > 0 && (
        <table className="paper-table">
          <thead>
            <tr>
              <th style={{ width: 36 }}>#</th>
              <th>메뉴명</th>
              <th style={{ width: 80 }}>카테고리</th>
              <th style={{ width: 84, textAlign: 'right' }}>기준일 원가</th>
              <th style={{ width: 84, textAlign: 'right' }}>현재 원가</th>
              <th style={{ width: 110, textAlign: 'right' }}>변동</th>
              <th style={{ width: 120, textAlign: 'right' }}>원가율</th>
            </tr>
          </thead>
          <tbody>
            {menus.map((menu, index) => (
              <tr key={`${menu.catId}-${menu.code}-${menu.name}-${menu.size}`}>
                <td className="num">{index + 1}</td>
                <td style={{ fontWeight: 700 }}>
                  {costReportMenuLabel(menu)}
                  {menu.manualAssumed && (
                    <div className="muted no-print" style={{ fontSize: 11, fontWeight: 400 }}>
                      {describeManualAssumed(menu.manualAssumed)}
                    </div>
                  )}
                  {menu.replacedPrice && (
                    <div className="muted" style={{ fontSize: 11, fontWeight: 400 }}>
                      {describeReplacedPrices(menu.replacedPrice)}
                    </div>
                  )}
                </td>
                <td>{menu.catLabel}</td>
                <td className="num right muted">{formatNumber(menu.beforeCost)}원</td>
                <td className="num right">{formatNumber(menu.afterCost)}원</td>
                <td className="num right" style={toneOf(menu.delta)}>
                  {signed(menu.delta)}원 ({signed(menu.deltaPct, 1)}%)
                </td>
                <td className="num right">
                  {rateText(menu.beforeRate)} → {rateText(menu.afterRate)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {notComparable.length > 0 && (
        <>
          <div style={{ fontSize: 12, fontWeight: 700, margin: '12px 0 6px' }}>
            비교 불가 메뉴 {notComparable.length}개 — 그날 제때 단가가 없는 식자재를 써서
            원가·원가율을 내지 않았습니다(다른 단가로 대신하지 않음)
          </div>
          <table className="paper-table">
            <thead>
              <tr>
                <th>메뉴명</th>
                <th style={{ width: 80 }}>카테고리</th>
                <th style={{ width: 84, textAlign: 'right' }}>현재 원가</th>
                <th>사유</th>
              </tr>
            </thead>
            <tbody>
              {notComparable.map(menu => (
                <tr key={`${menu.catId}-${menu.code}-${menu.name}-${menu.size}`}>
                  <td style={{ fontWeight: 700 }}>{costReportMenuLabel(menu)}</td>
                  <td>{menu.catLabel}</td>
                  <td className="num right">
                    {menu.afterCost == null ? '계산 불가' : `${formatNumber(menu.afterCost)}원`}
                  </td>
                  <td className="muted">{describeMissingPrices(menu.missing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {change.ingredients.length > 0 && (
        <>
          <div style={{ fontSize: 12, fontWeight: 700, margin: '12px 0 6px' }}>
            단가가 달라진 식자재 {change.ingredients.length}개
          </div>
          <table className="paper-table">
            <thead>
              <tr>
                <th>식자재</th>
                <th style={{ width: 100, textAlign: 'right' }}>기준일 단가</th>
                <th style={{ width: 100, textAlign: 'right' }}>현재 단가</th>
                <th style={{ width: 130, textAlign: 'right' }}>변동</th>
              </tr>
            </thead>
            <tbody>
              {change.ingredients.map(item => (
                <tr key={item.key}>
                  <td style={{ fontWeight: 700 }}>{item.name}</td>
                  <td className="num right muted">
                    {formatNumber(item.beforePrice)}원{item.beforeManual && ' (수동)'}
                    {item.beforeReplacedFrom &&
                      ` (대체 전: ${item.beforeReplacedFrom.name}(${item.beforeReplacedFrom.productCode}))`}
                  </td>
                  <td className="num right">
                    {formatNumber(item.afterPrice)}원{item.afterManual && ' (수동)'}
                  </td>
                  <td className="num right" style={toneOf(item.delta)}>
                    {signed(item.delta)}원
                    {item.deltaPct != null && ` (${signed(item.deltaPct, 1)}%)`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <p className="muted" style={{ fontSize: 11, marginTop: 8 }}>
        {PAST_COST_SIMULATION_PRINT_NOTE} 레시피를 고친 내용은 이 비교에 나타나지 않습니다.
        {change.missingIngredients.length > 0 &&
          ` ${describeMissingPrices(change.missingIngredients)} — 이 식자재를 쓰는 메뉴는 비교 불가로 따로 표시했습니다.`}
        {change.replacedPriceIngredients.length > 0 &&
          ` ${describeReplacedPrices(change.replacedPriceIngredients)}.`}
        {change.manualAssumedIngredients.length > 0 && (
          <span className="no-print">
            {` ${describeManualAssumed(change.manualAssumedIngredients)}.`}
          </span>
        )}
      </p>
    </div>
  );
}
