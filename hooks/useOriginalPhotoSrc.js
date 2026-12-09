'use client';
import { useEffect, useState } from 'react';
import { loadOriginalData } from '@/lib/image/photo-store';

/** 확대 보기용: 원본을 불러오는 동안은 미리보기를 보여 주고, 다 불러오면 원본으로 바꾼다. */
export function useOriginalPhotoSrc(storeName, photo) {
  const photoId = photo?.photoId || null;
  const thumb = photo?.data || '';
  const [loaded, setLoaded] = useState({ photoId: null, src: '' });

  useEffect(() => {
    if (!photoId) return undefined;
    let alive = true;
    loadOriginalData(storeName, { photoId, data: thumb }).then(
      src => {
        if (alive) setLoaded({ photoId, src });
      },
      error => console.warn('[photo] 원본 사진을 읽지 못했습니다:', error?.name || 'unknown')
    );
    return () => {
      alive = false;
    };
  }, [storeName, photoId, thumb]);

  return photoId && loaded.photoId === photoId ? loaded.src : thumb;
}
