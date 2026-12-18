'use client';
import { useState, useEffect, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import Sidebar from './Sidebar';
import TopBar from './TopBar';
import { ToastContainer } from './Toast';

// 통합 검색은 처음 열 때 코드를 받는다
const CommandPalette = dynamic(() => import('./CommandPalette'), {
  ssr: false,
  loading: () => <LazyNotice text="검색을 여는 중…" />,
});
const ShortcutsHelp = dynamic(
  () => import('./ShortcutsHelp').then(m => ({ default: m.ShortcutsHelp })),
  { ssr: false }
);
import { ScrollToTop } from './ui/ScrollToTop';
import { LazyNotice } from './ui/LazyNotice';
import { applyAllSettings } from '@/lib/settings';
import { KEYS } from '@/lib/note/keys';
import { tryLS, setLS } from '@/lib/note/storage';
import { normalizeSidebarCollapsed } from '@/lib/ui/sidebar-state';
import { ensureSession } from '@/lib/session';
import { clearLegacyAuthStorage } from '@/lib/auth';
import { pruneOldWorkLogs } from '@/lib/work-log';
import { hydratePlatformsFromDB } from '@/lib/cost/margin/platforms';
import { initClickOrigin } from '@/lib/ui/click-origin';
import { MOBILE_TAB_DEFS } from '@/lib/menu';
import { Icon } from './icons';
import ProgressBar from './ProgressBar';
import OfflineIndicator from './OfflineIndicator';
import DbVersionNotice from './DbVersionNotice';
import SyncGuardNotice from './SyncGuardNotice';
import OpsAlertBanner from './OpsAlertBanner';
import { RestoreJournalNotice } from './settings/restore/RestoreJournalNotice';
import { UnsavedLinkGuard } from './UnsavedLinkGuard';
import { confirmUnsavedLeave } from '@/lib/ui/unsaved-changes';
import { ErrorBoundary } from './ErrorBoundary';
import { EmptyState } from './ui/EmptyState';
import { useVisualEffects } from '@/hooks/useVisualEffects';
import { usePageStats } from '@/hooks/usePageStats';
import { usePhotoSplitAlert } from '@/hooks/usePhotoSplitAlert';
import { useSettingValue } from '@/hooks/useSettingValue';
import { useAppBrands } from '@/hooks/useAppBrands';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { useSettingsSync } from '@/hooks/useSettingsSync';
import { useServerSyncResume } from '@/hooks/useServerSyncResume';

export default function AppShell({ children }) {
  const pathname = usePathname();
  // 로그인 전에는 업무 데이터(IndexedDB·동기화 가드·이슈 배지)를 건드리지 않는다 — 업무 shell은 로그인 뒤에만 마운트한다
  if (pathname === '/login' || pathname?.startsWith('/login/')) {
    return <AuthShell>{children}</AuthShell>;
  }
  return <WorkShell>{children}</WorkShell>;
}

/** 로그인 화면용 — 테마 등 브라우저 설정만 적용한다 */
function AuthShell({ children }) {
  useEffect(() => {
    applyAllSettings();
  }, []);
  return children;
}

function WorkShell({ children }) {
  const [mobileNav, setMobileNav] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteUsed, setPaletteUsed] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  // 단축키(g+키, n)로 이동할 때도 저장 안 한 변경이 있으면 확인한다
  const guardedRouter = useMemo(
    () => ({
      ...router,
      push: (...args) => {
        if (confirmUnsavedLeave()) router.push(...args);
      },
    }),
    [router]
  );

  const { brandOptions, activeCompany, handleCompanyChange } = useAppBrands();
  const { unmatchedCount, menuMasterIssueCount, ingredientIssueCount, ingredientIssueFailed } =
    usePageStats(pathname);
  const { isAdmin, ready: roleReady, access, moduleLevel } = useCurrentRole({ ignoreModule: true });
  const canEdit = roleReady && isAdmin;
  const moduleHidden = roleReady && moduleLevel === 'hidden';
  const photoSplitBytes = usePhotoSplitAlert(canEdit);
  const unmatchedAlertEnabled = useSettingValue('unmatchedAlert') !== 'off';
  const visibleUnmatchedCount = unmatchedAlertEnabled ? unmatchedCount : 0;

  useKeyboardShortcuts({
    router: guardedRouter,
    onOpenPalette: () => setPaletteOpen(true),
    onToggleShortcuts: () => setShortcutsOpen(v => !v),
    onClosePalette: () => setPaletteOpen(false),
    onCloseShortcuts: () => setShortcutsOpen(false),
    canEdit,
  });

  useEffect(() => {
    if (paletteOpen) setPaletteUsed(true);
  }, [paletteOpen]);

  // 단축키를 꺼 둬도 Ctrl+K가 브라우저 검색창으로 넘어가지 않게 한다(검색 창을 그리기 전에도)
  useEffect(() => {
    const block = e => {
      if ((e.metaKey || e.ctrlKey) && e.key?.toLowerCase() === 'k') e.preventDefault();
    };
    window.addEventListener('keydown', block);
    return () => window.removeEventListener('keydown', block);
  }, []);

  useEffect(() => {
    applyAllSettings();
  }, []);

  useEffect(() => {
    initClickOrigin();
  }, []);

  useEffect(() => {
    ensureSession();
    // 로그인을 유지 중이어도 이전 버전이 남긴 비밀번호 확인값을 지운다
    clearLegacyAuthStorage();
  }, []);

  useEffect(() => {
    if (!canEdit) return;
    const PRUNE_KEY = KEYS.LAST_WL_PRUNE;
    const hasPruned = (() => {
      try {
        return !!sessionStorage.getItem(PRUNE_KEY);
      } catch {
        return true;
      }
    })();
    if (!hasPruned) {
      pruneOldWorkLogs().catch(() => {});
      try {
        sessionStorage.setItem(PRUNE_KEY, '1');
      } catch {}
    }
  }, [canEdit]);

  // 플랫폼 수수료는 다른 PC에서 고쳐 서버로 온 값이 있으면 따라간다 — 처음 열 때와 창으로 돌아올 때 확인
  useEffect(() => {
    const sync = () => void hydratePlatformsFromDB();
    sync();
    window.addEventListener('focus', sync);
    return () => window.removeEventListener('focus', sync);
  }, []);

  useEffect(() => {
    setMobileNav(false);
  }, [pathname]);

  // 마운트 후 localStorage 복원 (SSR 불일치 방지 — components/Sidebar.jsx의 openIds 복원과 같은 패턴)
  useEffect(() => {
    setSidebarCollapsed(normalizeSidebarCollapsed(tryLS(KEYS.SIDEBAR_COLLAPSED, '0')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleSidebarCollapsed(next) {
    setSidebarCollapsed(next);
    setLS(KEYS.SIDEBAR_COLLAPSED, next ? '1' : '0');
  }

  useVisualEffects();
  useSettingsSync();
  useServerSyncResume();

  const isTabActive = href => {
    if (href === '/') return pathname === '/';
    return pathname.startsWith(href.split('/').slice(0, 2).join('/'));
  };

  return (
    <div
      className={
        'app ' + (mobileNav ? 'nav-open ' : '') + (sidebarCollapsed ? 'sidebar-collapsed' : '')
      }
      suppressHydrationWarning
    >
      <a href="#main-content" className="skip-link">
        콘텐츠로 건너뛰기
      </a>

      <Sidebar
        onClose={() => setMobileNav(false)}
        activeCompany={activeCompany}
        unmatchedCount={visibleUnmatchedCount}
        canEdit={canEdit}
        access={roleReady ? access : null}
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
      />
      <div className="nav-scrim" aria-hidden="true" onClick={() => setMobileNav(false)} />

      <div className="app-main-shell">
        <TopBar
          onOpenPalette={() => setPaletteOpen(true)}
          onToggleSidebar={() => setMobileNav(v => !v)}
          activeCompany={activeCompany}
          companies={brandOptions}
          onCompanyChange={handleCompanyChange}
          unmatchedCount={visibleUnmatchedCount}
          menuMasterIssueCount={menuMasterIssueCount}
          ingredientIssueCount={ingredientIssueCount}
          ingredientIssueFailed={ingredientIssueFailed}
          photoSplitBytes={photoSplitBytes}
          canEdit={canEdit}
        />
        {/* 복원 화면에는 자세한 안내가 따로 있다 */}
        {pathname !== '/settings/restore' && <RestoreJournalNotice />}
        <ErrorBoundary key={pathname}>
          <div id="main-content">
            {moduleHidden ? (
              <main className="main">
                <section className="card" style={{ marginTop: 24 }}>
                  <EmptyState
                    title="이 메뉴를 볼 권한이 없습니다"
                    desc="계정 관리에서 이 계정의 메뉴 권한을 확인해 주세요."
                  />
                </section>
              </main>
            ) : (
              children
            )}
          </div>
        </ErrorBoundary>
      </div>

      <ProgressBar />
      <OfflineIndicator />
      <DbVersionNotice />
      <SyncGuardNotice />
      <OpsAlertBanner />
      <UnsavedLinkGuard />
      {(paletteUsed || paletteOpen) && (
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          canEdit={canEdit}
        />
      )}
      {shortcutsOpen && <ShortcutsHelp onClose={() => setShortcutsOpen(false)} canEdit={canEdit} />}

      <div className="bottom-tab-bar">
        <div className="tabs-inner">
          {MOBILE_TAB_DEFS.map(tab => {
            const badge = tab.badgeKey === 'unmatched' ? visibleUnmatchedCount : 0;
            const TabIcon = Icon[tab.iconKey];
            return (
              <button
                key={tab.href}
                className={'bottom-tab ' + (isTabActive(tab.href) ? 'active' : '')}
                onClick={() => {
                  if (confirmUnsavedLeave()) router.push(tab.href);
                }}
              >
                {badge > 0 && <span className="tab-badge">{badge}</span>}
                <TabIcon className="tab-ico" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <ToastContainer />
      <ScrollToTop />
    </div>
  );
}
