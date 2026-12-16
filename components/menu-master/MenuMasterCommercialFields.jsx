'use client';

import { FieldLabel } from '@/components/menu-master/MenuMasterFieldPrimitives';
import { DateInput } from '@/components/DateInput';
import { todayLocalDate } from '@/lib/date/local-date';

export function PriceField({ value, error, setField }) {
  return (
    <div>
      <FieldLabel>판매가 (부가세 포함)</FieldLabel>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          className="input"
          type="number"
          min="0"
          data-menu-master-field="price"
          value={value}
          aria-describedby={error ? 'menu-master-price-error' : undefined}
          onChange={e => setField('price', e.target.value)}
          placeholder="직접 입력"
          style={{ flex: 1 }}
        />
        <span style={{ fontSize: 13, color: 'var(--text-3)' }}>원</span>
      </div>
      {error && (
        <div
          id="menu-master-price-error"
          style={{ marginTop: 6, fontSize: 12, color: 'var(--danger)' }}
        >
          {error}
        </div>
      )}
    </div>
  );
}

export function StatusField({ value, discontinuedAt, setField }) {
  function handleStatusChange(next) {
    setField('status', next);
    if (next !== 'discontinued') setField('discontinuedAt', '');
    else if (value !== 'discontinued') setField('discontinuedAt', todayLocalDate());
  }
  return (
    <div>
      <FieldLabel>상태</FieldLabel>
      <select className="input" value={value} onChange={e => handleStatusChange(e.target.value)}>
        <option value="active">활성</option>
        <option value="discontinued">단종</option>
        <option value="test">테스트</option>
      </select>
      {value === 'discontinued' && (
        <div style={{ marginTop: 8 }}>
          <FieldLabel>단종일</FieldLabel>
          <DateInput
            className="input"
            value={discontinuedAt}
            onChange={e => setField('discontinuedAt', e.target.value)}
          />
          {!discontinuedAt && (
            <div style={{ marginTop: 4, fontSize: 11, color: 'var(--warn)' }}>
              단종일 미등록 — 비워 두면 판매량 보고서에서 단종일 이후 판매를 점검하지 못합니다
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function NoteField({ value, setField }) {
  return (
    <div>
      <FieldLabel>비고</FieldLabel>
      <input
        className="input"
        value={value}
        onChange={e => setField('note', e.target.value)}
        placeholder="선택 입력"
      />
    </div>
  );
}

export function OriginAllergenExcludeField({ value, setField }) {
  return (
    <div>
      <label
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          cursor: 'pointer',
          fontSize: 13,
        }}
      >
        <input
          type="checkbox"
          checked={value}
          onChange={e => setField('excludeFromOrigin', e.target.checked)}
          style={{ accentColor: 'var(--warn)', width: 15, height: 15 }}
        />
        <span style={{ fontWeight: 600 }}>원산지·알레르기 출력에서 제외</span>
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
          (패밀리박스·하프앤하프 등 공통 구성품이 겹치는 메뉴)
        </span>
      </label>
    </div>
  );
}

export function ComponentOnlyField({ value, setField }) {
  return (
    <div>
      <label
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          cursor: 'pointer',
          fontSize: 13,
        }}
      >
        <input
          type="checkbox"
          checked={!!value}
          onChange={e => setField('componentOnly', e.target.checked)}
          style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
        />
        <span style={{ fontWeight: 600 }}>구성품 전용</span>
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
          (단독 판매하지 않음 — 판매가·원가율 점검 제외, 레시피 원가는 유지)
        </span>
      </label>
    </div>
  );
}

export function NutritionExemptField({ value, setField }) {
  return (
    <div>
      <label
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          cursor: 'pointer',
          fontSize: 13,
        }}
      >
        <input
          type="checkbox"
          checked={!!value}
          onChange={e => setField('nutritionExempt', e.target.checked)}
          style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
        />
        <span style={{ fontWeight: 600 }}>영양성분 표기대상 아님</span>
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
          (소스·피클 등 — 영양 누락 점검에서 제외)
        </span>
      </label>
    </div>
  );
}

// 숨김은 단종과 다르다 — 단종은 판매종료(이력 유지, 판매량/보고서엔 배지로 계속 표시),
// 숨김은 목록에서 완전히 감추는 임시 처리다(테스트 항목, 오등록 등). 상태(status)는
// 그대로 두고 hidden 필드만 토글한다.
export function HiddenField({ value, setField }) {
  return (
    <div>
      <label
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          cursor: 'pointer',
          fontSize: 13,
        }}
      >
        <input
          type="checkbox"
          checked={!!value}
          onChange={e => setField('hidden', e.target.checked)}
          style={{ accentColor: 'var(--text-3)', width: 15, height: 15 }}
        />
        <span style={{ fontWeight: 600 }}>목록에서 숨김</span>
        <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
          (단종과 다름 — 임시로 완전히 감춥니다. 원가마진표에도 함께 적용)
        </span>
      </label>
    </div>
  );
}
