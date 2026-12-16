'use client';
import { IngredientManualCostFields } from './IngredientManualCostFields';
import { IngredientPackageQuantityField } from './IngredientPackageQuantityField';
import { IngredientScopeNoteFields } from './IngredientScopeNoteFields';

export function IngredientCostFields({ form, errors, isJetteLinked, onSet }) {
  return (
    <>
      <IngredientPackageQuantityField
        form={form}
        errors={errors}
        isJetteLinked={isJetteLinked}
        onSet={onSet}
      />
      {isJetteLinked ? (
        <div
          style={{
            fontSize: 12,
            color: 'var(--text-3)',
            padding: '8px 12px',
            background: 'var(--surface-2)',
            borderRadius: 8,
            border: '1px solid var(--border)',
          }}
        >
          단가는 제때 가격파일에서 자동 갱신됩니다. 수동 단가·보관온도·과세구분은 제때 값을
          사용합니다.
        </div>
      ) : (
        <IngredientManualCostFields form={form} errors={errors} onSet={onSet} />
      )}
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
        <input
          type="checkbox"
          checked={form.freeProvided === true}
          onChange={e => onSet('freeProvided', e.target.checked)}
        />
        기본제공(무상)
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
          — 단가 0원이 정상인 식자재. 체크하면 0원·빈 단가도 계산 불가가 아니라 원가 0원입니다.
        </span>
      </label>
      <IngredientScopeNoteFields form={form} isJetteLinked={isJetteLinked} onSet={onSet} />
    </>
  );
}
