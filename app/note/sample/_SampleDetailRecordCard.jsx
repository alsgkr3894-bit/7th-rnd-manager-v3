import { TagInput } from '@/components/ui/TagInput';
import { Field } from '@/components/note/FormFields';
import { CollapsibleCard } from '@/app/note/_CollapsibleCard';
import { FORM_FRAME_TITLES, NoteFormCard } from '@/app/note/_NoteFormFrame';
import { StarPicker } from './_SampleBasicInfoCard';

export function SampleContentCard({ form, onUpdate, readOnly = false }) {
  return (
    <NoteFormCard
      title={FORM_FRAME_TITLES.content}
      subtitle="테스트 조건과 진행 내용을 기록합니다."
      badge={form.description ? `${form.description.length}자` : '작성 대기'}
    >
      <Field label="테스트 내용 / 조건">
        <textarea
          className="form-input"
          style={{ minHeight: 180, resize: 'vertical', lineHeight: 1.65 }}
          value={form.description}
          onChange={event => onUpdate('description', event.target.value)}
          placeholder="재료 비율, 조리 시간, 온도, 변경 사항 등"
          disabled={readOnly}
        />
      </Field>
    </NoteFormCard>
  );
}

export function SampleEvaluationCard({ form, allTags, onUpdate, readOnly = false }) {
  return (
    <CollapsibleCard
      title={FORM_FRAME_TITLES.evaluation}
      subtitle="평점·평가·태그"
      defaultOpen={false}
    >
      <Field label="평점">
        <StarPicker
          value={form.rating}
          onChange={value => onUpdate('rating', value)}
          disabled={readOnly}
        />
      </Field>

      <Field label="평가 / 결과">
        <textarea
          className="form-input"
          style={{ minHeight: 80, resize: 'vertical' }}
          value={form.result}
          onChange={event => onUpdate('result', event.target.value)}
          placeholder="맛, 식감, 외관, 고객 반응 등"
          disabled={readOnly}
        />
      </Field>

      <Field label="태그" hint="입력 후 Enter 또는 콤마">
        <TagInput
          value={form.tags}
          onChange={value => onUpdate('tags', value)}
          suggestions={allTags}
          disabled={readOnly}
        />
      </Field>
    </CollapsibleCard>
  );
}

export function SampleDetailRecordCard({ form, onUpdate, readOnly = false }) {
  return (
    <CollapsibleCard
      title={FORM_FRAME_TITLES.extra}
      subtitle="선택 입력 항목 · 기본 접힘"
      defaultOpen={false}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="개선사항">
          <textarea
            className="form-input"
            style={{ minHeight: 72, resize: 'vertical' }}
            value={form.improvements}
            onChange={event => onUpdate('improvements', event.target.value)}
            placeholder="보완할 부분"
            disabled={readOnly}
          />
        </Field>
        <Field label="다음 액션">
          <textarea
            className="form-input"
            style={{ minHeight: 72, resize: 'vertical' }}
            value={form.nextAction}
            onChange={event => onUpdate('nextAction', event.target.value)}
            placeholder="개선 방향, 일정 등"
            disabled={readOnly}
          />
        </Field>
      </div>
    </CollapsibleCard>
  );
}
