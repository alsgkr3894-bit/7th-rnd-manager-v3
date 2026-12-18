'use client';

import { ModalFrame } from '@/components/ui/ModalFrame';
import { promoPeriodLabel } from '@/lib/note/promo-records';
import { PromoFileSection } from './_PromoFileSection';

function Section({ label, value }) {
  if (!value) return null;
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 900, color: 'var(--text-3)', marginBottom: 4 }}>
        {label}
      </div>
      <div style={{ fontSize: 14, lineHeight: 1.65, whiteSpace: 'pre-wrap' }}>{value}</div>
    </div>
  );
}

/** 프로모션·행사 상세 보기 — 내용, 결과, 사진. 사진을 누르면 크게 보고 옆으로 넘길 수 있다. */
export function PromoDetailModal({
  row,
  status,
  canEdit,
  onClose,
  onEdit,
  onDelete,
  onPhotoClick,
}) {
  const photos = (row.photos || []).filter(photo => photo?.data);
  return (
    <ModalFrame
      title={row.title}
      subtitle={`${row.kind} · ${status} · ${promoPeriodLabel(row)}${row.brand ? ` · ${row.brand}` : ''}`}
      onClose={onClose}
      width="min(760px, 96vw)"
      zIndex={300}
    >
      <div style={{ display: 'grid', gap: 16 }}>
        <Section label="내용" value={row.content} />
        <Section label="결과 · 메모" value={row.result} />
        <Section label="태그" value={row.tags} />
        {photos.length > 0 && (
          <div>
            <div style={{ fontSize: 11, fontWeight: 900, color: 'var(--text-3)', marginBottom: 4 }}>
              사진 ({photos.length})
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              {photos.map((photo, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => onPhotoClick(photo, photos)}
                  aria-label={`${photo.caption || photo.name || '사진'} 크게 보기`}
                  style={{ all: 'unset', cursor: 'zoom-in', display: 'block', width: '100%' }}
                >
                  <img
                    src={photo.data}
                    alt={photo.caption || photo.name || '프로모션·행사 사진'}
                    style={{
                      width: '100%',
                      height: 160,
                      objectFit: 'cover',
                      borderRadius: 8,
                      display: 'block',
                    }}
                  />
                </button>
              ))}
            </div>
          </div>
        )}
        <PromoFileSection files={row.files || []} />
        {canEdit && (
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onDelete}>
              삭제
            </button>
            <button type="button" className="btn primary" onClick={onEdit}>
              수정
            </button>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}
