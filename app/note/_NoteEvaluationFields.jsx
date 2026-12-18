'use client';
import { TagInput } from '@/components/ui/TagInput';
import { Field } from '@/components/note/FormFields';
import { NOTE_EVALUATION_FIELDS } from '@/lib/note/evaluation';
import { NoteRatingPicker } from '@/app/note/_NoteRatingPicker';
import { FORM_FRAME_TITLES } from '@/app/note/_NoteFormFrame';
import { CollapsibleCard } from './_CollapsibleCard';

export function NoteEvaluationFields({ form, allTags, updateField }) {
  return (
    <CollapsibleCard
      title={FORM_FRAME_TITLES.evaluation}
      subtitle="별점·평가·태그"
      defaultOpen={false}
    >
      <div style={{ display: 'grid', gap: 6, marginBottom: 14 }}>
        {NOTE_EVALUATION_FIELDS.map(item => (
          <NoteRatingPicker
            key={item.key}
            label={item.label}
            value={form[item.key]}
            onChange={value => updateField(item.key, value)}
          />
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="맛 평가">
          <textarea
            className="form-input"
            style={{ minHeight: 80, resize: 'vertical' }}
            value={form.tasteEval}
            onChange={event => updateField('tasteEval', event.target.value)}
            placeholder="맛, 식감, 외관 등"
          />
        </Field>
        <Field label="상무님 평가">
          <textarea
            className="form-input"
            style={{ minHeight: 80, resize: 'vertical' }}
            value={form.managerEval}
            onChange={event => updateField('managerEval', event.target.value)}
            placeholder="평가 내용"
          />
        </Field>
      </div>

      <Field label="태그" hint="Enter 또는 콤마로 추가">
        <TagInput
          value={form.tags}
          onChange={value => updateField('tags', value)}
          suggestions={allTags}
          placeholder="예: 소스개선, 시식완료"
        />
      </Field>
    </CollapsibleCard>
  );
}
