'use client';
import { PRICE_SIZES, formatMonth, formatPrice, parsePriceInput } from '@/lib/archive/price-trend';

function PriceCell({ cell, menu, kind, editing, month, size, onSave }) {
  const tone =
    cell.price == null
      ? 'pt-empty'
      : cell.changed
        ? 'pt-changed'
        : menu.isBase && kind === 'freeze'
          ? 'pt-baserow'
          : '';
  if (!editing) {
    return <td className={tone}>{cell.price == null ? '' : formatPrice(cell.price)}</td>;
  }
  return (
    <td className={tone}>
      <input
        className="pt-input"
        inputMode="numeric"
        aria-label={`${menu.menuName} ${formatMonth(month)} ${size} 가격`}
        // 저장 뒤 다시 읽어 온 값으로 칸을 새로 그리도록 값이 바뀌면 key도 바뀐다
        key={`${cell.price ?? ''}`}
        defaultValue={cell.price == null ? '' : formatPrice(cell.price)}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            event.currentTarget.value = cell.price == null ? '' : formatPrice(cell.price);
            event.currentTarget.blur();
          }
        }}
        onBlur={event => {
          const next = parsePriceInput(event.currentTarget.value);
          if (next === undefined) {
            event.currentTarget.value = cell.price == null ? '' : formatPrice(cell.price);
            onSave({ menu, month, size, price: undefined });
            return;
          }
          if (next !== cell.price) onSave({ menu, month, size, price: next });
        }}
      />
    </td>
  );
}

/**
 * 가격 추이 표. 보기 전용이거나(editing=false) 칸마다 입력창이 있는 편집 상태.
 * @param {{ trend: ReturnType<import('@/lib/archive/price-trend').buildPriceTrend>, editing: boolean,
 *   onSave: Function, onRemovePeriod: Function, onRemoveMenu: Function, onToggleBase: Function, onRename: Function }} props
 */
export function PriceTrendTable({
  trend,
  editing,
  onSave,
  onRemovePeriod,
  onRemoveMenu,
  onToggleBase,
  onRename,
}) {
  const { months, kinds, groups, notes } = trend;
  const hasNotes = months.length > 1;

  return (
    <div className="pt-scroll">
      <table className="pt-table">
        <thead>
          {hasNotes && (
            <tr>
              <th className="pt-note" colSpan={2} />
              {notes.map((note, index) => (
                <th
                  key={`${note.kind}-${index}`}
                  className={`pt-note${note.kind === 'freeze' ? ' arrow' : ''}`}
                  colSpan={note.span * 2}
                >
                  {note.kind === 'freeze' ? `← ${note.label} →` : note.label}
                </th>
              ))}
            </tr>
          )}
          <tr>
            <th className="pt-head" rowSpan={2}>
              구분
            </th>
            <th className="pt-head" rowSpan={2}>
              메뉴명
            </th>
            {months.map((month, index) => (
              <th key={month} className={`pt-month ${kinds[index]}`} colSpan={2}>
                {formatMonth(month)}
                {editing && (
                  <button
                    type="button"
                    className="pt-mini"
                    style={{ color: 'inherit', marginLeft: 6 }}
                    aria-label={`${formatMonth(month)} 시점 삭제`}
                    onClick={() => onRemovePeriod(month)}
                  >
                    ×
                  </button>
                )}
              </th>
            ))}
          </tr>
          <tr>
            {months.flatMap(month =>
              PRICE_SIZES.map(size => (
                <th key={`${month}-${size}`} className="pt-size">
                  {size}
                </th>
              ))
            )}
          </tr>
        </thead>
        <tbody>
          {groups.flatMap(group =>
            group.rows.map((row, rowIndex) => (
              <tr key={row.menu.id}>
                {rowIndex === 0 && (
                  <td className="pt-group" rowSpan={group.rows.length}>
                    {group.name}
                  </td>
                )}
                <td className="pt-name">
                  {editing ? (
                    <>
                      <input
                        className="pt-input"
                        style={{ width: 112, textAlign: 'left' }}
                        aria-label={`${row.menu.menuName} 이름`}
                        key={row.menu.menuName}
                        defaultValue={row.menu.menuName}
                        onBlur={event => {
                          if (event.currentTarget.value.trim() !== row.menu.menuName)
                            onRename(row.menu, event.currentTarget.value);
                        }}
                        onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
                      />
                      <button
                        type="button"
                        className={`pt-mini${row.menu.isBase ? ' on' : ''}`}
                        title="붉은색으로 강조"
                        aria-pressed={Boolean(row.menu.isBase)}
                        onClick={() => onToggleBase(row.menu)}
                      >
                        강조
                      </button>
                      <button
                        type="button"
                        className="pt-mini"
                        aria-label={`${row.menu.menuName} 삭제`}
                        onClick={() => onRemoveMenu(row.menu)}
                      >
                        삭제
                      </button>
                    </>
                  ) : (
                    row.menu.menuName
                  )}
                </td>
                {row.cells.flatMap((pair, monthIndex) =>
                  pair.map((cell, sizeIndex) => (
                    <PriceCell
                      key={`${months[monthIndex]}-${PRICE_SIZES[sizeIndex]}`}
                      cell={cell}
                      menu={row.menu}
                      kind={kinds[monthIndex]}
                      editing={editing}
                      month={months[monthIndex]}
                      size={PRICE_SIZES[sizeIndex]}
                      onSave={onSave}
                    />
                  ))
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
