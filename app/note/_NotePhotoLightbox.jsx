'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons';
import { useOriginalPhotoSrc } from '@/hooks/useOriginalPhotoSrc';
import { NOTE_PHOTO_STORE } from '@/lib/image/photo-store';

export function NotePhotoLightbox({ photo, photos, title = '사진 보기', onClose }) {
  const [mounted, setMounted] = useState(false);
  const list = (Array.isArray(photos) ? photos : []).filter(item => item?.data);
  const [nav, setNav] = useState({ photo, index: list.indexOf(photo) });
  if (nav.photo !== photo) setNav({ photo, index: list.indexOf(photo) });
  const count = nav.index >= 0 ? list.length : 0;
  const shown = count > 0 ? list[nav.index] || photo : photo;
  const src = useOriginalPhotoSrc(NOTE_PHOTO_STORE, shown);
  const touchStartX = useRef(null);

  function move(delta) {
    if (count <= 1) return;
    setNav(value => ({ ...value, index: (value.index + delta + count) % count }));
  }

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!photo) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose?.();
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!mounted || !shown?.data) return null;

  const displayTitle = String(title || shown.caption || '사진 보기').trim() || '사진 보기';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="사진 크게 보기"
      onClick={event => {
        event.stopPropagation();
        onClose?.();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 260,
        background: 'rgba(15, 23, 42, 0.82)',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        cursor: 'zoom-out',
      }}
    >
      <div
        className="card"
        onClick={event => event.stopPropagation()}
        style={{
          width: 'min(1040px, 96vw)',
          maxHeight: '94vh',
          padding: 14,
          display: 'grid',
          gap: 10,
          background: 'var(--surface)',
          cursor: 'default',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: 14,
                fontWeight: 800,
                color: 'var(--text-1)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {displayTitle}
            </div>
          </div>
          {count > 1 && (
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)' }}>
              {nav.index + 1}/{count}
            </span>
          )}
          <button
            type="button"
            className="btn"
            onClick={event => {
              event.stopPropagation();
              onClose?.();
            }}
            aria-label="사진 닫기"
          >
            <Icon.close style={{ width: 16, height: 16 }} />
          </button>
        </div>
        <div
          style={{ position: 'relative' }}
          onTouchStart={event => {
            touchStartX.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={event => {
            if (touchStartX.current == null) return;
            const dx =
              (event.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(dx) > 50) move(dx < 0 ? 1 : -1);
          }}
        >
          <img
            src={src}
            alt={displayTitle}
            style={{
              display: 'block',
              width: '100%',
              maxHeight: '82vh',
              objectFit: 'contain',
              borderRadius: 8,
              background: 'var(--surface-2)',
              border: '1px solid var(--border)',
            }}
          />
          {count > 1 && (
            <>
              <button
                type="button"
                aria-label="이전 사진"
                onClick={() => move(-1)}
                style={navButtonStyle('left')}
              >
                <Icon.chevLeft style={{ width: 20, height: 20 }} />
              </button>
              <button
                type="button"
                aria-label="다음 사진"
                onClick={() => move(1)}
                style={navButtonStyle('right')}
              >
                <Icon.chevRight style={{ width: 20, height: 20 }} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

function navButtonStyle(side) {
  return {
    position: 'absolute',
    top: '50%',
    [side]: 10,
    transform: 'translateY(-50%)',
    width: 40,
    height: 40,
    borderRadius: '50%',
    border: '1px solid rgba(255,255,255,0.55)',
    background: 'rgba(0,0,0,0.52)',
    color: '#fff',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    cursor: 'pointer',
  };
}
