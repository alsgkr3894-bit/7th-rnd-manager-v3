'use client';

import { DateInput } from '@/components/DateInput';
import { ModalFrame } from '@/components/ui/ModalFrame';
import { confirmDiscardDraft } from '@/lib/ui/unsaved-changes';
import { StickySaveBar } from '@/components/ui/StickySaveBar';
import { NotePhotoSection } from '@/app/note/_NotePhotoSection';
import { PROMO_WRITE_KINDS } from '@/lib/note/promo-records';
import { PromoFileSection } from './_PromoFileSection';

function Field({ label, children }) {
  return (
    <label style={{ display: 'grid', gap: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--text-3)' }}>{label}</span>
      {children}
    </label>
  );
}

/** 프로모션·행사 작성/수정 모달 */
export function PromoWriteModal({
  form,
  brandOptions,
  saving,
  dirty = false,
  onUpdate,
  onClose,
  onSave,
}) {
  const canClose = () => confirmDiscardDraft(dirty);
  const kinds = PROMO_WRITE_KINDS.includes(form.kind)
    ? PROMO_WRITE_KINDS
    : [...PROMO_WRITE_KINDS, form.kind];
  return (
    <ModalFrame
      title={form.id ? '프로모션·행사 수정' : '프로모션·행사 작성'}
      onClose={onClose}
      canClose={canClose}
      width="min(760px, 96vw)"
      zIndex={300}
    >
      <div className="market-write-panel">
        <section className="market-write-card">
          <div className="market-type-row">
            {kinds.map(kind => (
              <button
                key={kind}
                type="button"
                className={'btn sm' + (form.kind === kind ? ' primary' : '')}
                onClick={() => onUpdate('kind', kind)}
              >
                {kind}
              </button>
            ))}
          </div>
          <Field label="제목 *">
            <input
              className="form-input"
              value={form.title}
              onChange={event => onUpdate('title', event.target.value)}
              placeholder="예: 12월 연말 1+1 프로모션"
              autoFocus
            />
          </Field>
          <div className="market-form-row market-form-row-two">
            <Field label="시작일">
              <DateInput
                className="form-input"
                value={form.startDate}
                onChange={event => onUpdate('startDate', event.target.value)}
              />
            </Field>
            <Field label="종료일">
              <DateInput
                className="form-input"
                value={form.endDate}
                min={form.startDate || undefined}
                onChange={event => onUpdate('endDate', event.target.value)}
              />
            </Field>
          </div>
          <Field label="대상 브랜드">
            <input
              className="form-input"
              list="promo-brand-options"
              value={form.brand}
              onChange={event => onUpdate('brand', event.target.value)}
              placeholder="예: 7번가피자"
            />
            <datalist id="promo-brand-options">
              {brandOptions.map(brand => (
                <option key={brand} value={brand} />
              ))}
            </datalist>
          </Field>
          <Field label="내용">
            <textarea
              className="form-input"
              value={form.content}
              onChange={event => onUpdate('content', event.target.value)}
              rows={6}
              placeholder="진행 내용, 대상 메뉴, 혜택, 조건 등을 적어주세요."
            />
          </Field>
          <Field label="결과 · 메모">
            <textarea
              className="form-input"
              value={form.result}
              onChange={event => onUpdate('result', event.target.value)}
              rows={4}
              placeholder="반응, 매출 변화, 아쉬웠던 점, 다음에 참고할 점"
            />
          </Field>
          <Field label="태그">
            <input
              className="form-input"
              value={form.tags}
              onChange={event => onUpdate('tags', event.target.value)}
              placeholder="연말,1+1,배달앱"
            />
          </Field>
        </section>
        <NotePhotoSection
          photos={form.photos || []}
          onChange={value => onUpdate('photos', value)}
          ownerStore="promo_records"
        />
        <PromoFileSection files={form.files || []} onChange={value => onUpdate('files', value)} />
        <StickySaveBar
          onCancel={() => canClose() && onClose()}
          onSave={onSave}
          saving={saving}
          savingLabel="저장 중"
          saveLabel={form.id ? '수정 저장' : '저장'}
        />
      </div>
    </ModalFrame>
  );
}
