import { DateInput } from '@/components/DateInput';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { ComboBox } from '@/components/ui/ComboBox';
import { Field, SegGroup } from '@/components/note/FormFields';
import { RATING_COLOR, RATING_LABELS, SAMPLE_RECORD_TYPE_OPTIONS } from '@/lib/sample';
import { parseNoteQuickDate } from '@/lib/note/date-input';
import { clampInteger, noop } from '@/lib/ui/prop-guards';
import { isImeComposing } from '@/lib/ui/ime';

export function SampleBasicInfoCard({
  form,
  catOptions,
  companyOptions,
  onUpdate,
  onSampleName,
  onAddSampleName,
  onRemoveSampleName,
  ingredientGroupOptions = [],
  onIngredientGroup,
  readOnly = false,
  // 작성 화면(/note/write)은 상단 "작성 유형선택"에서 이미 샘플테스트/제품이슈를
  // 고르므로 여기서 또 고르게 하지 않는다(중복 선택기). 기존 기록 수정
  // (/note/sample/[id])에는 그런 상위 단계가 없어 계속 노출한다.
  showRecordTypeField = true,
}) {
  const [quickDateDraft, setQuickDateDraft] = useState('');
  const [quickDateError, setQuickDateError] = useState(false);

  function updateTestDate(value) {
    onUpdate('testDate', value);
    setQuickDateError(false);
  }

  function applyQuickDate(value = quickDateDraft) {
    if (readOnly) return;
    const raw = String(value || '').trim();
    if (!raw) {
      setQuickDateError(false);
      return;
    }
    const parsed = parseNoteQuickDate(raw, { referenceDate: form.testDate });
    if (!parsed) {
      setQuickDateError(true);
      return;
    }
    updateTestDate(parsed);
    setQuickDateDraft('');
  }

  const recordTypeValue = form.recordType || SAMPLE_RECORD_TYPE_OPTIONS[0];

  return (
    <div className="card" style={{ padding: 20 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div className="card-title" style={{ marginBottom: 4 }}>
            기본 정보
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
            제목과 샘플명, 연결 식자재를 기록합니다.
          </div>
        </div>
        <span
          style={{
            flex: '0 0 auto',
            border: '1px solid var(--border)',
            borderRadius: 999,
            padding: '5px 10px',
            background: 'var(--surface-2)',
            color: 'var(--text-2)',
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          {recordTypeValue}
        </span>
      </div>

      <Field label="제목" required>
        <input
          className="form-input"
          value={form.title}
          onChange={event => onUpdate('title', event.target.value)}
          placeholder="예) ○○ 0차 샘플"
          disabled={readOnly}
        />
      </Field>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: showRecordTypeField ? '0.85fr 1.15fr' : '1fr',
          gap: 12,
        }}
      >
        {showRecordTypeField && (
          <Field label="기록 구분" required>
            <SegGroup
              options={SAMPLE_RECORD_TYPE_OPTIONS}
              value={recordTypeValue}
              onChange={value => onUpdate('recordType', value)}
              disabled={readOnly}
            />
          </Field>
        )}
        <Field label="식자재 묶음" hint="목록에 없으면 직접 입력">
          <ComboBox
            value={form.ingredientGroupName || ''}
            onChange={value =>
              typeof onIngredientGroup === 'function'
                ? onIngredientGroup(value)
                : onUpdate('ingredientGroupName', value)
            }
            options={ingredientGroupOptions}
            placeholder="예) 페퍼로니, 한우 불고기, 치즈"
            inputClassName="form-input"
            disabled={readOnly}
          />
        </Field>
      </div>

      <Field label="샘플명" hint="샘플테스트일 때 여러 개 추가 가능">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(form.sampleNames || ['']).map((name, index) => (
            <div key={index} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                className="form-input"
                value={name}
                onChange={event => onSampleName(index, event.target.value)}
                placeholder="식자재명"
                disabled={readOnly}
              />
              {(form.sampleNames || ['']).length > 1 && (
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 8px', flexShrink: 0 }}
                  onClick={() => onRemoveSampleName(index)}
                  aria-label={`샘플명 ${index + 1} 삭제`}
                  disabled={readOnly}
                >
                  <Icon.close style={{ width: 12, height: 12 }} />
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className="btn sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={onAddSampleName}
            disabled={readOnly}
          >
            <Icon.plus style={{ width: 12, height: 12 }} /> 샘플명 추가
          </button>
        </div>
      </Field>

      <div className="sample-date-round-grid">
        <Field label="샘플 작성 날짜">
          <DateInput
            aria-label="샘플 작성 날짜"
            className="form-input"
            value={form.testDate}
            onChange={event => updateTestDate(event.target.value)}
            disabled={readOnly}
            style={{
              minHeight: 40,
              fontSize: 15,
              fontWeight: 800,
              padding: '7px 10px',
            }}
          />
          <div className="sample-quick-date-row">
            <input
              className="form-input"
              value={quickDateDraft}
              onChange={event => {
                setQuickDateDraft(event.target.value);
                setQuickDateError(false);
              }}
              onKeyDown={event => {
                if (isImeComposing(event)) return;
                if (event.key === 'Enter') {
                  event.preventDefault();
                  applyQuickDate();
                }
              }}
              onBlur={() => applyQuickDate()}
              inputMode="numeric"
              placeholder="240502"
              disabled={readOnly}
              style={{
                minHeight: 34,
                fontSize: 13,
                borderColor: quickDateError ? 'var(--negative)' : undefined,
              }}
            />
            <button
              type="button"
              className="btn sm"
              onClick={() => applyQuickDate()}
              disabled={readOnly}
              style={{ whiteSpace: 'nowrap' }}
            >
              적용
            </button>
          </div>
          {quickDateError && (
            <div style={{ marginTop: 4, fontSize: 11, color: 'var(--negative)' }}>날짜 확인</div>
          )}
        </Field>
        <Field label="테스트 차수">
          <input
            className="form-input"
            value={form.testRound || ''}
            onChange={event => onUpdate('testRound', event.target.value)}
            placeholder="예) 1"
            disabled={readOnly}
          />
        </Field>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="카테고리" hint="입력·선택 모두 가능">
          <ComboBox
            value={form.category}
            onChange={value => onUpdate('category', value)}
            options={catOptions}
            placeholder="예) 피자"
            inputClassName="form-input"
            disabled={readOnly}
          />
        </Field>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="업체명">
          <ComboBox
            value={form.company}
            onChange={value => onUpdate('company', value)}
            options={companyOptions}
            placeholder="예) 대림수산"
            inputClassName="form-input"
            disabled={readOnly}
          />
        </Field>
        <Field label="담당자">
          <input
            className="form-input"
            value={form.tester}
            onChange={event => onUpdate('tester', event.target.value)}
            placeholder="예) 김민지"
            disabled={readOnly}
          />
        </Field>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="평점">
          <StarPicker
            value={form.rating}
            onChange={value => onUpdate('rating', value)}
            disabled={readOnly}
          />
        </Field>
        <Field label="단가">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input
                className="form-input"
                type="number"
                min="0"
                value={form.price}
                onChange={event => onUpdate('price', event.target.value)}
                placeholder="예) 12000"
                disabled={readOnly}
              />
              <span style={{ fontSize: 13, color: 'var(--text-3)', flexShrink: 0 }}>원</span>
            </div>
            <SegGroup
              options={['부가세포함', '별도']}
              value={form.priceTaxType === 'excl' ? '별도' : '부가세포함'}
              onChange={value => onUpdate('priceTaxType', value === '별도' ? 'excl' : 'incl')}
              disabled={readOnly}
            />
          </div>
        </Field>
      </div>
    </div>
  );
}

function StarPicker({ value, onChange, disabled = false }) {
  const [hovered, setHovered] = useState(0);
  const rating = clampInteger(value, { min: 0, max: 5, fallback: 0 });
  const change = typeof onChange === 'function' ? onChange : noop;

  function handleClick(event, nextRating) {
    if (disabled) return;
    const btn = event.currentTarget;
    btn.classList.remove('star-pop');
    void btn.offsetWidth;
    btn.classList.add('star-pop');
    change(rating === nextRating ? 0 : nextRating);
  }

  const lit = hovered > 0 ? hovered : rating;
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      {[1, 2, 3, 4, 5].map(nextRating => (
        <button
          key={nextRating}
          className={'star-rate-btn' + (nextRating <= lit ? ' lit' : '')}
          type="button"
          disabled={disabled}
          style={{ fontSize: 22, cursor: disabled ? 'not-allowed' : 'pointer' }}
          onClick={event => handleClick(event, nextRating)}
          onMouseEnter={() => {
            if (!disabled) setHovered(nextRating);
          }}
          onMouseLeave={() => setHovered(0)}
        >
          ★
        </button>
      ))}
      {rating > 0 && (
        <span
          style={{
            marginLeft: 6,
            fontSize: 12,
            color: RATING_COLOR[rating] || 'var(--text-2)',
            fontWeight: 600,
          }}
        >
          {RATING_LABELS[rating]}
        </span>
      )}
    </div>
  );
}
