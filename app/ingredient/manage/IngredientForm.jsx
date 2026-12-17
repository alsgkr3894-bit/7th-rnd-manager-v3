'use client';
import { useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons';
import { AllergenSection, OriginSection, PhotoSection } from './IngredientFormSections';
import {
  BasicIngredientFields,
  IngredientCostFields,
  IngredientNameField,
} from './IngredientFormFields';
import { IngredientUsageSection } from './IngredientUsageSection';
import { useIngredientUsageSummary } from './useIngredientUsageSummary';
import { IngredientOriginAllergenSummaryPanel } from './IngredientOriginAllergenSummaryPanel';
import { JetteLinkedSourcePanel } from './JetteLinkedSourcePanel';
import { JettePriceImportField } from './JettePriceImportField';
import { PinnedPricePanel } from './PinnedPricePanel';
import { PriceTrendPanel } from './PriceTrendPanel';
import { useIngredientFormController } from './useIngredientFormController';
import { useIngredientReplacePreview } from './useIngredientReplacePreview';
import { ImpactPreviewPanel } from '@/components/impact/ImpactPreviewPanel';
import { resolveIngredientPackagePrice, UnitPriceMap } from '@/lib/recipe';
import { ingredientPriceKey } from '@/lib/cost/shared/ingredient-price-key';

export function IngredientForm({
  initial,
  copyFrom = null,
  onSave,
  onClose,
  extraCategories = [],
  originSuggestions = { names: [], countries: [] },
  existingProductCodes = [],
  jettePriceRows = [],
  supplierNames = [],
  replacementCandidates = [],
  onPinnedPriceChange,
}) {
  const ctrl = useIngredientFormController({
    initial,
    copyFrom,
    existingProductCodes,
    onSave,
    onClose,
    extraCategories,
  });

  const usageSummary = useIngredientUsageSummary(initial);
  const {
    preview: replacePreview,
    loading: replacePreviewLoading,
    error: replacePreviewError,
  } = useIngredientReplacePreview(initial?.productCode, ctrl.form.discontinued === true);

  const packagingPhotoInputRef = useRef(null);
  const detailPhotoInputRef = useRef(null);
  const actualPhotoInputRef = useRef(null);
  const photoInputRefs = {
    packaging: packagingPhotoInputRef,
    detail: detailPhotoInputRef,
    actual: actualPhotoInputRef,
  };

  const {
    form,
    tagInput,
    setTagInput,
    customCat,
    setCustomCat,
    saving,
    errors,
    isJetteLinked,
    catOptions,
    isNew,
    title,
    formPhotos,
    datalistId,
    set,
    setDiscontinued,
    addTag,
    removeTag,
    applyJettePriceDraft,
    handleSubmit,
    handlePhotoFile,
    removePhoto,
  } = ctrl;
  // 영향 미리보기의 포장 단가는 원가 계산과 같은 우선순위(고정 단가 → 제때·묶음 단가 → 수동 단가)로 낸다
  const priceRowMap = useMemo(() => {
    const map = new UnitPriceMap();
    for (const row of jettePriceRows) if (row?.productCode) map.set(row.productCode, row);
    const code = initial?.productCode;
    if (code && !map.has(code) && initial.lastJettePrice > 0) {
      map.set(code, { productCode: code, priceWithTax: initial.lastJettePrice });
    }
    return map;
  }, [jettePriceRows, initial]);
  const impactPrice = meta =>
    initial ? resolveIngredientPackagePrice(meta, priceRowMap).priceWithTax : null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,.4)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 200,
        padding: '24px 16px',
        boxSizing: 'border-box',
      }}
      onClick={e => {
        if (e.target === e.currentTarget) ctrl.requestClose();
      }}
    >
      <div
        className="card"
        style={{
          width: 'min(820px, 96vw)',
          height: '90vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        {/* sticky 헤더 */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '14px 24px',
            borderBottom: '1px solid var(--divider)',
            background: 'var(--surface)',
            flexShrink: 0,
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div>
            {copyFrom && (
              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                원본: {copyFrom.ingredientName || copyFrom.displayName || copyFrom.productName}
              </div>
            )}
          </div>
          <button
            aria-label="닫기"
            type="button"
            className="btn ghost"
            style={{ padding: '4px 8px', flexShrink: 0 }}
            onClick={ctrl.requestClose}
          >
            <Icon.close style={{ width: 16, height: 16 }} />
          </button>
        </div>

        {/* 스크롤 본문 */}
        <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, padding: '20px 24px' }}>
          {isJetteLinked && <JetteLinkedSourcePanel ingredient={initial} />}
          {initial && <IngredientOriginAllergenSummaryPanel form={form} />}

          {isJetteLinked && (
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: 'var(--text-3)',
                marginBottom: 16,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              직접 수정 가능한 항목
            </div>
          )}

          <form
            className="ingredient-form"
            onSubmit={handleSubmit}
            aria-busy={saving}
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            {!isJetteLinked && (
              <JettePriceImportField
                priceRows={jettePriceRows}
                form={form}
                existingProductCodes={existingProductCodes}
                onApply={applyJettePriceDraft}
              />
            )}

            <IngredientNameField
              form={form}
              errors={errors}
              isJetteLinked={isJetteLinked}
              initial={initial}
              onSet={set}
            />

            <BasicIngredientFields
              form={form}
              errors={errors}
              isJetteLinked={isJetteLinked}
              catOptions={catOptions}
              customCat={customCat}
              tagInput={tagInput}
              datalistId={datalistId}
              supplierNames={supplierNames}
              sourceProductCode={initial?.productCode || ''}
              replacementCandidates={replacementCandidates}
              replacePreview={replacePreview}
              replacePreviewLoading={replacePreviewLoading}
              replacePreviewError={replacePreviewError}
              onSet={set}
              onDiscontinuedChange={setDiscontinued}
              onToggleCustomCat={() => {
                setCustomCat(v => !v);
                set('category', '');
              }}
              onTagInputChange={setTagInput}
              onAddTag={addTag}
              onRemoveTag={removeTag}
            />

            <IngredientCostFields
              form={form}
              errors={errors}
              isJetteLinked={isJetteLinked}
              onSet={set}
            />

            {initial?.productCode && <PriceTrendPanel productCode={initial.productCode} />}

            {initial?.id != null && initial.productCode && (
              <PinnedPricePanel ingredient={initial} onChanged={onPinnedPriceChange} />
            )}

            {initial && ingredientPriceKey(initial) && (
              <ImpactPreviewPanel
                productCode={ingredientPriceKey(initial)}
                oldPrice={impactPrice(initial)}
                newPrice={impactPrice({
                  ...initial,
                  freeProvided: form.freeProvided === true,
                  priceOverride: isJetteLinked
                    ? initial.priceOverride
                    : form.priceOverride !== ''
                      ? Number(form.priceOverride)
                      : null,
                })}
                oldBaseQuantity={initial.baseQuantity ?? null}
                newBaseQuantity={
                  form.baseQuantity !== ''
                    ? Number(form.baseQuantity)
                    : (initial.baseQuantity ?? null)
                }
              />
            )}

            {initial && !usageSummary.loading && usageSummary.rows.length > 0 && (
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--text-3)',
                  background: 'var(--surface-2)',
                  borderRadius: 6,
                  padding: '6px 10px',
                  marginBottom: -4,
                }}
              >
                <Icon.alert
                  style={{ width: 11, height: 11, verticalAlign: 'middle', marginRight: 4 }}
                />
                원산지·알레르기 변경 시 <b>{usageSummary.rows.length}개 메뉴</b> 출력물에 즉시
                반영됩니다.
              </div>
            )}

            <OriginSection
              origin={form.origin || []}
              originHidden={form.originHidden}
              originNone={form.originNone}
              originSuggestions={originSuggestions}
              onSet={set}
            />

            <AllergenSection
              allergens={form.allergens || []}
              allergenNone={form.allergenNone}
              onSet={set}
            />

            <PhotoSection
              formPhotos={formPhotos}
              photoInputRefs={photoInputRefs}
              onPhotoFile={handlePhotoFile}
              onRemovePhoto={removePhoto}
            />

            {initial && (
              <IngredientUsageSection
                loading={usageSummary.loading}
                rows={usageSummary.rows}
                error={usageSummary.error}
              />
            )}
          </form>
        </div>

        {/* sticky 푸터 */}
        <div
          style={{
            display: 'flex',
            gap: 8,
            justifyContent: 'flex-end',
            padding: '12px 24px',
            borderTop: '1px solid var(--divider)',
            background: 'var(--surface)',
            flexShrink: 0,
          }}
        >
          <button type="button" className="btn" onClick={ctrl.requestClose}>
            취소
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={saving}
            onClick={() => handleSubmit({ preventDefault() {} })}
          >
            {saving ? '저장 중…' : isNew ? '추가' : '저장'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
