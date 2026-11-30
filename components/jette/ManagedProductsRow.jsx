'use client';
import { Toggle } from '@/components/ui/Toggle';
import { InlineConfirmButtons } from '@/components/ui/InlineConfirmButtons';
import {
  canManageProductType,
  inputStyle,
  normalizeManagedProductRecord,
  TYPE_OPTIONS,
} from './managed-products-constants';
import { asDisplayText, noop } from '@/lib/ui/prop-guards';

/**
 * ManagedProductsRow — 대상 제품 테이블 행
 *
 * @param {object}   p
 * @param {Function} onToggleEnable    - (p) => void
 * @param {Function} onChangeType      - (p, type) => void
 * @param {Function} onToggleManaged   - (p) => void
 * @param {boolean}  pendingDelete
 * @param {Function} onAskDelete
 * @param {Function} onCancelDelete
 * @param {Function} onConfirmDelete
 */
export function ManagedProductsRow({
  product = {},
  canEdit = false,
  onToggleEnable = noop,
  onChangeType = noop,
  onToggleManaged = noop,
  pendingDelete,
  onAskDelete = noop,
  onCancelDelete = noop,
  onConfirmDelete = noop,
}) {
  const safeProduct = normalizeManagedProductRecord(product);
  const productCode = asDisplayText(safeProduct.productCode, '-');
  const productName = asDisplayText(safeProduct.productName, '-');
  const productType = safeProduct.productType;
  const canToggleManaged = canManageProductType(productType);
  const handleToggleEnable = typeof onToggleEnable === 'function' ? onToggleEnable : noop;
  const handleChangeType = typeof onChangeType === 'function' ? onChangeType : noop;
  const handleToggleManaged = typeof onToggleManaged === 'function' ? onToggleManaged : noop;
  const handleAskDelete = typeof onAskDelete === 'function' ? onAskDelete : noop;
  const handleCancelDelete = typeof onCancelDelete === 'function' ? onCancelDelete : noop;
  const handleConfirmDelete = typeof onConfirmDelete === 'function' ? onConfirmDelete : noop;

  return (
    <tr style={{ opacity: safeProduct.enable === false ? 0.5 : 1 }}>
      <td className="num" style={{ color: 'var(--text-3)', fontSize: 12 }}>
        {productCode}
      </td>
      <td className="cell-name">
        <div className="menu-name">{productName}</div>
      </td>
      <td style={{ textAlign: 'center' }}>
        <Toggle
          value={safeProduct.enable !== false}
          label={`${productName} 활성 상태`}
          onChange={() => handleToggleEnable(safeProduct)}
          disabled={!canEdit}
        />
      </td>
      <td>
        <select
          aria-label={`${productName} 전용·범용 구분`}
          value={productType}
          onChange={e => handleChangeType(safeProduct, e.target.value)}
          disabled={!canEdit}
          style={{ ...inputStyle, width: '100%' }}
        >
          {TYPE_OPTIONS.map(o => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </td>
      <td style={{ textAlign: 'center' }}>
        <input
          type="checkbox"
          aria-label={`${productName} 관리품목 여부`}
          checked={canToggleManaged && Boolean(safeProduct.isManaged)}
          onChange={() => handleToggleManaged(safeProduct)}
          disabled={!canEdit || !canToggleManaged}
          style={{
            cursor: canEdit && canToggleManaged ? 'pointer' : 'not-allowed',
            width: 24,
            height: 24,
          }}
        />
      </td>
      <td style={{ textAlign: 'right' }}>
        {canEdit && pendingDelete ? (
          <InlineConfirmButtons
            message="제품을 삭제할까요?"
            onCancel={handleCancelDelete}
            onConfirm={handleConfirmDelete}
          />
        ) : (
          <button
            className="btn sm"
            style={{ color: 'var(--negative)' }}
            onClick={handleAskDelete}
            disabled={!canEdit}
          >
            삭제
          </button>
        )}
      </td>
    </tr>
  );
}
