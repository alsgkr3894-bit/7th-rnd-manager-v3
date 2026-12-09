'use client';
import { PIZZA_SIZE_COLUMNS } from '@/lib/archive/pizza-size-seed';

function Cell({ row, field, label, onSave }) {
  return (
    <input
      key={row[field]}
      className="pt-input"
      style={{ width: 150 }}
      defaultValue={row[field] || ''}
      aria-label={`${row.brandName} ${label}`}
      onBlur={event => {
        const input = event.target;
        if (input.value.trim() !== (row[field] || '')) {
          Promise.resolve(onSave(row.id, field, input.value)).then(ok => {
            if (ok === false) input.value = row[field] || '';
          });
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

export function PizzaSizeTable({ rows, editing, onSave, onRemove }) {
  return (
    <div className="pt-scroll">
      <table className="pt-table">
        <thead>
          <tr>
            <th className="pt-head">브랜드</th>
            {PIZZA_SIZE_COLUMNS.map(column => (
              <th key={column.key} className="pt-head">
                {column.label}
              </th>
            ))}
            {editing && <th className="pt-head">삭제</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id}>
              <td className="pt-name">
                {editing ? (
                  <Cell row={row} field="brandName" label="브랜드명" onSave={onSave} />
                ) : (
                  row.brandName
                )}
              </td>
              {PIZZA_SIZE_COLUMNS.map(column => (
                <td
                  key={column.key}
                  className={!editing && !row[column.key] ? 'pt-empty' : undefined}
                >
                  {editing ? (
                    <Cell row={row} field={column.key} label={column.label} onSave={onSave} />
                  ) : (
                    row[column.key] || 'X'
                  )}
                </td>
              ))}
              {editing && (
                <td>
                  <button type="button" className="pt-mini" onClick={() => onRemove(row)}>
                    삭제
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
