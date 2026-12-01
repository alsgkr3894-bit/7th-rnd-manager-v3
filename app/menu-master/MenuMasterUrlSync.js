'use client';
import { useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { readMenuLinkQuery, removeMenuLinkParams } from '@/lib/menu-master/links';

/**
 * 주소의 menu·focus를 목록이 준비된 뒤 한 번 화면에 전달하고 주소에서 지운다
 * (같은 링크로 다시 올 수 있게). useSearchParams 때문에 Suspense 경계 안에서 렌더한다.
 */
export function MenuMasterUrlSync({ ready, onLink }) {
  const searchParams = useSearchParams();
  const query = readMenuLinkQuery(searchParams);
  // 화면 상태가 바뀔 때마다 다시 실행되지 않게 최신 처리 함수를 따로 들고 있는다
  const onLinkRef = useRef(onLink);
  onLinkRef.current = onLink;

  useEffect(() => {
    if (!query || !ready) return undefined;
    // 첫 마운트에서 Next의 history 연동이 끝난 뒤에 주소를 고쳐야 라우터에도 반영된다
    const timer = setTimeout(() => {
      onLinkRef.current(query);
      window.history.replaceState(null, '', removeMenuLinkParams(new URL(window.location.href)));
    }, 0);
    return () => clearTimeout(timer);
  }, [query, ready]);

  return null;
}
