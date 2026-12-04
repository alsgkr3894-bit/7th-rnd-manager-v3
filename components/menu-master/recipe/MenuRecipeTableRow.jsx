'use client';

import { useCallback } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon } from '@/components/icons';
import { formatUnitPrice } from '@/lib/format';
import {
  componentEffectiveUnitPrice,
  isComponentOnLastKnownPrice,
} from '@/lib/cost/shared/effective-cost';
import { COST_BASE_UNITS, normalizeCostBaseUnit } from '@/lib/cost/unit-policy';
import {
  hasRecipeComponentIdentity,
  isRecipeComponentMissingQuantity,
} from '@/components/menu-master/recipeComponentRows';
import { FloatingSuggestionList } from './FloatingSuggestionList';
import { SuggestionItem } from './SuggestionItem';
import { UnitPriceCell } from './UnitPriceCell';

export function MenuRecipeTableRow({
  component,
  idx,
  searchIdx,
  searchQ,
  suggestions,
  activeSuggestionIdx,
  unitPriceMap,
  flaggedIngredients,
  ingredientInputRefs,
  quantityInputRefs,
  onIngredientInputChange,
  onIngredientFocus,
  onIngredientBlur,
  onIngredientKeyDown,
  onIngredientCompositionEnd,
  onPickSuggestion,
  onQuantityChange,
  onQuantityKeyDown,
  onUnitChange,
  onRemoveRow,
  onCopyRow,
  onUnitPriceOverride,
  // 레시피출력 순서를 바꾸는 용도의 드래그 핸들. null이면 드래그 비활성(단가없음
  // 필터 등으로 화면 순서가 원본과 달라졌을 때) — MenuRecipeComponentsTable 참고.
  dragHandleId = null,
}) {
  // 자동완성 목록을 띄울 기준 입력칸 — 목록은 body로 포털돼 표·수정 창의 overflow에 잘리지 않는다
  const getIngredientAnchor = useCallback(
    () => ingredientInputRefs?.current?.[component._key] ?? null,
    [ingredientInputRefs, component._key]
  );
  const currentUnitPrice = componentEffectiveUnitPrice(component, unitPriceMap);
  const subtotal =
    currentUnitPrice != null && Number(component.quantity) > 0
      ? Math.round(currentUnitPrice * Number(component.quantity))
      : null;
  // 식자재 관리에서 단종·제외 처리된 식자재가 이 줄에 들어 있으면 표시한다
  const flaggedCode = String(component.productCode ?? '')
    .trim()
    .toUpperCase();
  const isFlaggedIngredient = !!flaggedCode && flaggedIngredients?.has?.(flaggedCode) === true;
  // 제때 단가표에서 사라져 마지막 저장 단가로 계산 중이면 표시만 한다(원가는 그대로 낸다)
  const onLastKnownPrice = isComponentOnLastKnownPrice(component, unitPriceMap);
  const quantityNeedsCheck =
    hasRecipeComponentIdentity(component) && isRecipeComponentMissingQuantity(component);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: dragHandleId || component._key,
    disabled: !dragHandleId,
  });
  const rowStyle = {
    borderBottom: '1px solid var(--divider)',
    ...(dragHandleId
      ? {
          transform: CSS.Transform.toString(transform),
          transition,
          background: isDragging ? 'var(--accent-soft)' : undefined,
          position: 'relative',
          zIndex: isDragging ? 1 : undefined,
        }
      : null),
  };

  return (
    <tr ref={dragHandleId ? setNodeRef : undefined} style={rowStyle}>
      {dragHandleId && (
        <td style={{ padding: '7px 2px', textAlign: 'center', width: 28 }}>
          <span
            {...attributes}
            {...listeners}
            style={{
              cursor: isDragging ? 'grabbing' : 'grab',
              color: 'var(--text-4)',
              display: 'inline-block',
              lineHeight: 1,
              padding: '4px 2px',
              touchAction: 'none',
            }}
            title="드래그로 순서 변경 (레시피출력 순서에 반영됩니다)"
          >
            ⠿
          </span>
        </td>
      )}
      <td style={{ padding: '7px 8px', position: 'relative' }}>
        <input
          ref={el => {
            if (ingredientInputRefs) {
              if (el) ingredientInputRefs.current[component._key] = el;
              else delete ingredientInputRefs.current[component._key];
            }
          }}
          className="form-input"
          style={{
            width: '100%',
            height: 34,
            fontSize: 13,
            padding: '6px 8px',
            ...(isFlaggedIngredient ? { borderColor: 'var(--negative)' } : null),
          }}
          value={searchIdx === idx ? searchQ : component.ingredientName || ''}
          onChange={e => onIngredientInputChange(idx, e.target.value)}
          onFocus={() => onIngredientFocus(idx, component.ingredientName || '')}
          onBlur={() => onIngredientBlur(idx)}
          onKeyDown={e => onIngredientKeyDown?.(idx, e)}
          onCompositionEnd={() => onIngredientCompositionEnd?.(idx)}
          placeholder="식자재명 검색 (↑↓ 이동, Enter 선택)"
          aria-autocomplete="list"
        />
        {isFlaggedIngredient && (
          <div style={{ marginTop: 3, fontSize: 11, fontWeight: 700, color: 'var(--negative)' }}>
            ⚠ 단종 처리된 식자재입니다 — 다른 식자재로 교체하거나 삭제하세요
          </div>
        )}
        {onLastKnownPrice && !isFlaggedIngredient && (
          <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-3)' }}>
            단종된 식자재 (마지막 단가로 계산)
          </div>
        )}
        {searchIdx === idx && suggestions.length > 0 && (
          <FloatingSuggestionList getAnchor={getIngredientAnchor} maxHeight={220}>
            {suggestions.map((ingredient, suggestionIndex) => (
              <SuggestionItem
                key={ingredient.id || ingredient.productCode}
                ingredient={ingredient}
                unitPriceMap={unitPriceMap}
                isActive={activeSuggestionIdx === suggestionIndex}
                onPick={() => onPickSuggestion(idx, ingredient)}
              />
            ))}
          </FloatingSuggestionList>
        )}
      </td>
      <td style={{ padding: '7px 6px' }}>
        <input
          ref={el => {
            if (quantityInputRefs) {
              if (el) quantityInputRefs.current[component._key] = el;
              else delete quantityInputRefs.current[component._key];
            }
          }}
          className="form-input"
          type="number"
          min="0.000001"
          step="any"
          style={{
            width: '100%',
            height: 34,
            fontSize: 13,
            padding: '6px 8px',
            textAlign: 'right',
            borderColor: quantityNeedsCheck ? 'var(--warn)' : undefined,
          }}
          value={component.quantity ?? ''}
          onChange={e => onQuantityChange(idx, e.target.value)}
          onKeyDown={e => onQuantityKeyDown?.(idx, e)}
          placeholder="0"
          title={
            quantityNeedsCheck
              ? '수량은 0보다 큰 숫자로 입력하세요'
              : '수량 입력 후 Enter로 다음 구성품'
          }
        />
      </td>
      <td style={{ padding: '7px 6px' }}>
        <select
          className="form-input"
          style={{ width: '100%', height: 34, fontSize: 13, padding: '6px 6px' }}
          value={normalizeCostBaseUnit(component.unit)}
          onChange={e => onUnitChange(idx, e.target.value)}
        >
          {COST_BASE_UNITS.map(unit => (
            <option key={unit} value={unit}>
              {unit}
            </option>
          ))}
        </select>
      </td>
      <td style={{ padding: '7px 6px', textAlign: 'right', fontSize: 12 }}>
        {currentUnitPrice != null ? (
          <span style={{ color: 'var(--text-2)' }}>
            {formatUnitPrice(currentUnitPrice, normalizeCostBaseUnit(component.unit))}
          </span>
        ) : (
          <UnitPriceCell
            idx={idx}
            component={component}
            onOverride={typeof onUnitPriceOverride === 'function' ? onUnitPriceOverride : null}
          />
        )}
      </td>
      <td style={{ padding: '7px 6px', textAlign: 'right', fontSize: 12 }}>
        {subtotal != null ? (
          <span style={{ color: 'var(--text-2)' }}>{subtotal.toLocaleString()}원</span>
        ) : (
          <span style={{ color: 'var(--text-4)' }}>—</span>
        )}
      </td>
      <td style={{ padding: '7px 6px', textAlign: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
          {typeof onCopyRow === 'function' && (
            <button
              type="button"
              onClick={() => onCopyRow(idx)}
              title="행 복사"
              style={{
                border: 0,
                background: 'var(--surface-2)',
                borderRadius: 6,
                cursor: 'pointer',
                color: 'var(--text-4)',
                padding: 5,
              }}
            >
              <Icon.copy style={{ width: 12, height: 12 }} />
            </button>
          )}
          <button
            type="button"
            onClick={() => onRemoveRow(idx)}
            title="구성품 삭제"
            style={{
              border: 0,
              background: 'var(--surface-2)',
              borderRadius: 6,
              cursor: 'pointer',
              color: 'var(--text-4)',
              padding: 5,
            }}
          >
            <Icon.close style={{ width: 12, height: 12 }} />
          </button>
        </div>
      </td>
    </tr>
  );
}
