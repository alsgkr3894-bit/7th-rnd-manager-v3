'use client';
import { CollapsibleCard } from '@/app/note/_CollapsibleCard';

/**
 * 메뉴개발노트 4개 분류(메뉴개발·메뉴개선·샘플테스트·제품이슈)가 함께 쓰는 작성 양식 틀.
 * 카드 순서: 기본 정보 → 내용 → 평가·결과 → 추가 기록, 오른쪽: 작성 진행 → (연결 제품) → 사진.
 * 저장 항목 이름은 분류별 기존 그대로 두고 화면 배치만 맞춘다.
 */

const SECTION_STYLE = {
  borderTop: '1px solid var(--divider)',
  paddingTop: 16,
  marginTop: 16,
};

const SECTION_HEADER_STYLE = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: 12,
  marginBottom: 12,
};

const SECTION_CAPTION_STYLE = {
  fontSize: 12,
  color: 'var(--text-4)',
  whiteSpace: 'nowrap',
};

const BADGE_STYLE = {
  flex: '0 0 auto',
  border: '1px solid var(--border)',
  borderRadius: 999,
  padding: '5px 10px',
  background: 'var(--surface-2)',
  color: 'var(--text-2)',
  fontSize: 12,
  fontWeight: 800,
};

export const FORM_FRAME_TITLES = {
  basic: '기본 정보',
  content: '내용',
  evaluation: '평가·결과',
  extra: '추가 기록',
  progress: '작성 진행',
};

export function NoteFormCard({ title, subtitle, badge, children }) {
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
            {title}
          </div>
          {subtitle && <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{subtitle}</div>}
        </div>
        {badge && <span style={BADGE_STYLE}>{badge}</span>}
      </div>
      {children}
    </div>
  );
}

export function NoteFormSection({ title, caption, children, first = false }) {
  return (
    <section style={first ? undefined : SECTION_STYLE}>
      <div style={SECTION_HEADER_STYLE}>
        <strong style={{ fontSize: 14, color: 'var(--text-1)' }}>{title}</strong>
        {caption && <span style={SECTION_CAPTION_STYLE}>{caption}</span>}
      </div>
      {children}
    </section>
  );
}

export function NoteFormLayout({ main, side }) {
  return (
    <div
      className="form-layout"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) clamp(320px, 27vw, 390px)',
        gap: 20,
        marginTop: 24,
        alignItems: 'start',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>{main}</div>
      <div
        className="form-sticky-right"
        style={{ position: 'sticky', top: 72, display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        {side}
      </div>
    </div>
  );
}

/** 작성 진행 카드 — items: [{label, done}] */
export function NoteWriteProgressCard({ items, contentText = '', open, onOpenChange }) {
  const text = String(contentText || '').trim();
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const doneCount = items.filter(item => item.done).length;

  return (
    <CollapsibleCard
      title={FORM_FRAME_TITLES.progress}
      subtitle={`${doneCount}/${items.length} 완료 · ${text.length}자 · ${words}단어`}
      defaultOpen
      open={open}
      onOpenChange={onOpenChange}
      actions={
        <strong
          style={{
            color: doneCount === items.length ? 'var(--positive)' : 'var(--accent)',
            fontSize: 18,
          }}
        >
          {Math.round((doneCount / items.length) * 100)}%
        </strong>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {items.map(item => (
          <span
            key={item.label}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '7px 9px',
              borderRadius: 8,
              background: item.done ? 'var(--positive-soft)' : 'var(--surface-2)',
              color: item.done ? 'var(--positive)' : 'var(--text-3)',
              fontSize: 12,
              fontWeight: 800,
            }}
          >
            {item.label}
            <span>{item.done ? '완료' : '필요'}</span>
          </span>
        ))}
      </div>
    </CollapsibleCard>
  );
}

export function hasFormText(value) {
  return String(value || '').trim().length > 0;
}
