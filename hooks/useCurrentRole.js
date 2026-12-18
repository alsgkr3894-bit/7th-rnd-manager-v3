'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { initDB } from '@/lib/db';
import {
  ACTIVE_ACCOUNT_KEY,
  getActiveAccess,
  isActiveAccountStorageKey,
  moduleLevelForPath,
} from '@/lib/auth/accounts';
import { forgetServerSession } from '@/lib/auth/server-role';

/**
 * 현재 활성 계정의 역할을 반환한다.
 * 서버 로그인이 관리자이고 고른 계정이 관리자일 때만 'admin', 그 밖과 확인 실패는 'viewer'로 닫는다.
 * 지금 보고 있는 메뉴를 계정 권한에서 '보기'로 두었으면 관리자 계정도 'viewer'다.
 * options.ignoreModule이면 메뉴 권한을 보지 않는다(앱 전체 틀용).
 * localStorage ACTIVE_ACCOUNT_KEY 계열 변경·계정 권한 저장 시 자동 갱신.
 * @returns {{ role: 'admin'|'viewer', isAdmin: boolean, isViewer: boolean, ready: boolean,
 *   access: { role: 'admin'|'viewer', account: object|null }|null, moduleLevel: string }}
 */
export function useCurrentRole(options = {}) {
  const pathname = usePathname();
  const ignoreModule = options.ignoreModule === true;
  const [access, setAccess] = useState(null);
  const [ready, setReady] = useState(false);
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);

  const refresh = useCallback(() => {
    const seq = ++refreshSeqRef.current;
    setReady(false);
    initDB()
      .then(() => getActiveAccess())
      .then(next => {
        if (!mountedRef.current || seq !== refreshSeqRef.current) return;
        setAccess(next);
        setReady(true);
      })
      .catch(() => {
        if (!mountedRef.current || seq !== refreshSeqRef.current) return;
        setAccess({ role: 'viewer', account: null });
        setReady(true);
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    // storage: 다른 탭에서 전환 시 / rnd:account-changed: 같은 탭에서 전환·권한 저장 시
    function onStorage(e) {
      if (e.key === ACTIVE_ACCOUNT_KEY || isActiveAccountStorageKey(e.key)) onAccountChanged();
    }
    function onAccountChanged() {
      forgetServerSession();
      refresh();
    }
    window.addEventListener('storage', onStorage);
    window.addEventListener('rnd:account-changed', onAccountChanged);
    return () => {
      mountedRef.current = false;
      refreshSeqRef.current += 1;
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('rnd:account-changed', onAccountChanged);
    };
  }, [refresh]);

  const baseRole = access?.role || 'viewer';
  const moduleLevel = access ? moduleLevelForPath(access, pathname) : 'view';
  const role =
    baseRole === 'admin' && (ignoreModule || moduleLevel === 'edit') ? 'admin' : 'viewer';
  return {
    role,
    isAdmin: role === 'admin',
    isViewer: role === 'viewer',
    ready,
    access,
    moduleLevel,
  };
}
