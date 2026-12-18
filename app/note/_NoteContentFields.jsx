'use client';
import { Field } from '@/components/note/FormFields';
import { FORM_FRAME_TITLES, NoteFormCard } from '@/app/note/_NoteFormFrame';

export function NoteContentFields({ form, updateField, markTouched }) {
  return (
    <NoteFormCard
      title={FORM_FRAME_TITLES.content}
      subtitle="테스트 조건과 진행 내용을 기록합니다."
      badge={form.testContent ? `${form.testContent.length}자` : '작성 대기'}
    >
      <Field label="시식 테스트 내용">
        <textarea
          className="form-input"
          style={{ minHeight: 180, resize: 'vertical', lineHeight: 1.65 }}
          value={form.testContent}
          onChange={event => updateField('testContent', event.target.value)}
          onBlur={() => markTouched('testContent')}
          placeholder="테스트 조건, 온도·시간·재료 비율, 시식 변경사항 등을 기록하세요."
        />
        {form.testContent && (
          <div className={`char-count${form.testContent.length > 500 ? ' warn' : ''}`}>
            {form.testContent.length}자 ·{' '}
            {form.testContent.trim().split(/\s+/).filter(Boolean).length}단어
          </div>
        )}
      </Field>
    </NoteFormCard>
  );
}
