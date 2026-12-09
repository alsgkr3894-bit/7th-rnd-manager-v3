'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons';
import { useOriginalPhotoSrc } from '@/hooks/useOriginalPhotoSrc';
import { NOTE_PHOTO_STORE } from '@/lib/image/photo-store';
import { useModalShell } from '@/hooks/useModalShell';
import { OVERLAY_COLOR } from '@/lib/ui/styles';

export function MarketPhotoLightbox({ photo, photos, onClose }) {
  const { containerRef, isClosing, close } = useModalShell(onClose);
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
    if (!photo) return undefined;
    function handleKeyDown(event) {
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  if (!shown) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: OVERLAY_COLOR,
        display: 'grid',
        placeItems: 'center',
        zIndex: 400,
        padding: 24,
      }}
      onClick={close}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label="사진 크게 보기"
        className={'modal-anim' + (isClosing ? ' modal-exit' : '')}
        style={{ maxWidth: '92vw', maxHeight: '92vh', display: 'grid', gap: 10 }}
        onClick={event => event.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
          {count > 1 && (
            <span style={{ color: '#fff', fontSize: 12, fontWeight: 700 }}>
              {nav.index + 1}/{count}
            </span>
          )}
          <button
            type="button"
            className="btn"
            style={{ padding: '4px 8px' }}
            onClick={close}
            aria-label="닫기"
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
            alt={shown.caption || shown.name || '시장조사 사진'}
            style={{
              maxWidth: '92vw',
              maxHeight: '80vh',
              objectFit: 'contain',
              borderRadius: 8,
              display: 'block',
              margin: '0 auto',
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
        {shown.caption && (
          <div style={{ color: '#fff', textAlign: 'center', fontSize: 13 }}>{shown.caption}</div>
        )}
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
