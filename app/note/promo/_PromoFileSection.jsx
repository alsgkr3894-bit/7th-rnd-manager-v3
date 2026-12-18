'use client';

import { useRef, useState } from 'react';
import { showToast } from '@/components/Toast';
import { dataUrlToBlob } from '@/lib/archive/document-store';
import { downloadBlob } from '@/lib/download';
import { promoAttachmentError, readPromoAttachment } from '@/lib/note/promo-records';
import { UPLOAD_EXT, UPLOAD_MAX_MB } from '@/lib/upload-policy';

function formatSize(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(value / 1024))}KB`;
}

export function downloadPromoAttachment(file) {
  downloadBlob(dataUrlToBlob(file.dataUrl), file.fileName, { keepName: true });
}

/** 프로모션 첨부 파일 목록. onChange가 없으면 받기만 할 수 있다. */
export function PromoFileSection({ files = [], onChange }) {
  const fileRef = useRef(null);
  const [reading, setReading] = useState(false);
  const list = files.filter(file => file?.dataUrl);
  const editable = typeof onChange === 'function';

  async function addFiles(selected) {
    let next = [...list];
    setReading(true);
    try {
      for (const file of selected) {
        const problem = promoAttachmentError(file, next);
        if (problem) {
          showToast(`${file.name}: ${problem}`, 'warn');
          continue;
        }
        next = [...next, await readPromoAttachment(file)];
      }
    } finally {
      setReading(false);
    }
    if (next.length !== list.length) onChange(next);
  }

  if (!editable && list.length === 0) return null;

  return (
    <section className={editable ? 'market-write-card' : undefined}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--text-3)' }}>
          첨부 파일 ({list.length})
        </span>
        {editable && (
          <button
            type="button"
            className="btn sm"
            disabled={reading}
            onClick={() => fileRef.current?.click()}
          >
            {reading ? '읽는 중…' : '파일 첨부'}
          </button>
        )}
      </div>
      {editable && (
        <input
          ref={fileRef}
          type="file"
          multiple
          aria-label="첨부할 파일"
          accept={UPLOAD_EXT.promoAttachment.join(',')}
          style={{ display: 'none' }}
          onChange={event => {
            const selected = Array.from(event.target.files || []);
            event.target.value = '';
            if (selected.length) addFiles(selected);
          }}
        />
      )}
      {list.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
          PDF·이미지·엑셀·PPT·워드·한글 파일 (기록 1건 합계 최대 {UPLOAD_MAX_MB.promoAttachment}MB)
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 6 }}>
          {list.map(file => (
            <div
              key={file.id || file.fileName}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 10px',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 13,
              }}
            >
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {file.fileName}
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                {formatSize(file.sizeBytes)}
              </span>
              <button
                type="button"
                className="btn sm"
                onClick={() => downloadPromoAttachment(file)}
              >
                받기
              </button>
              {editable && (
                <button
                  type="button"
                  className="btn sm"
                  aria-label={`${file.fileName} 첨부 삭제`}
                  onClick={() => onChange(list.filter(item => item !== file))}
                >
                  삭제
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
