'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { caretAfterDigits, formatDateDigits, isValidIsoDate } from '@/lib/ui/date-input';

const LAYOUT_KEYS = [
  'width',
  'minWidth',
  'maxWidth',
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'gridColumn',
  'alignSelf',
];

function splitStyle(style) {
  const layout = {};
  const rest = {};
  for (const [key, value] of Object.entries(style || {})) {
    (LAYOUT_KEYS.includes(key) ? layout : rest)[key] = value;
  }
  return { layout, rest };
}

/**
 * 날짜 입력칸. 20261210 처럼 숫자만 이어서 치면 2026-12-10 으로 채워진다(연도 뒤에서 따로 옮길 필요 없음).
 * 값은 <input type="date"> 와 같은 YYYY-MM-DD 문자열이고, 완성된 날짜이거나 비웠을 때만 onChange 가 불린다.
 * onChange 로는 e.target.value 만 쓰는 이벤트 모양의 객체를 넘긴다. 오른쪽 달력 버튼은 기본 달력을 연다.
 */
export function DateInput({
  value,
  onChange,
  onBlur,
  min,
  max,
  name,
  className,
  style,
  disabled,
  placeholder = 'YYYY-MM-DD',
  ...rest
}) {
  const current = value || '';
  const [draft, setDraft] = useState(current);
  const committed = useRef(current);
  const inputRef = useRef(null);
  const pickerRef = useRef(null);
  const caretDigits = useRef(null);
  const { layout, rest: inputStyle } = splitStyle(style);

  useEffect(() => {
    if (current !== committed.current) {
      committed.current = current;
      setDraft(current);
    }
  }, [current]);

  useLayoutEffect(() => {
    if (caretDigits.current == null || document.activeElement !== inputRef.current) return;
    const pos = caretAfterDigits(draft, caretDigits.current);
    inputRef.current.setSelectionRange(pos, pos);
    caretDigits.current = null;
  }, [draft]);

  function commit(next) {
    committed.current = next;
    onChange?.({ target: { value: next, name }, currentTarget: { value: next, name } });
  }

  function handleChange(event) {
    const raw = event.target.value;
    const before = raw.slice(0, event.target.selectionStart ?? raw.length);
    caretDigits.current = before.replace(/\D/g, '').length;
    const next = formatDateDigits(raw);
    setDraft(next);
    if (next === '') {
      if (committed.current !== '') commit('');
    } else if (isValidIsoDate(next) && next !== committed.current) {
      commit(next);
    }
  }

  function handleBlur(event) {
    // 덜 친 날짜는 마지막으로 확정된 값으로 되돌린다
    if (draft !== committed.current) setDraft(committed.current);
    onBlur?.(event);
  }

  return (
    <div style={{ position: 'relative', width: '100%', ...layout }}>
      <input
        {...rest}
        ref={inputRef}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        name={name}
        className={className}
        disabled={disabled}
        placeholder={placeholder}
        value={draft}
        onChange={handleChange}
        onBlur={handleBlur}
        style={{ ...inputStyle, width: '100%', paddingRight: 34, boxSizing: 'border-box' }}
      />
      {!disabled && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="달력 열기"
            onClick={() => pickerRef.current?.showPicker?.()}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              right: 0,
              width: 32,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              color: 'var(--text-3)',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <svg
              viewBox="0 0 16 16"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="2" y="3" width="12" height="11" rx="2" />
              <path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4" />
            </svg>
          </button>
          <input
            ref={pickerRef}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            value={current}
            min={min}
            max={max}
            onChange={event => {
              if (event.target.value) {
                setDraft(event.target.value);
                commit(event.target.value);
              }
            }}
            style={{
              position: 'absolute',
              right: 0,
              bottom: 0,
              width: 1,
              height: 1,
              opacity: 0,
              pointerEvents: 'none',
            }}
          />
        </>
      )}
    </div>
  );
}
