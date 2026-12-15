'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './icons';
import { getProfile } from '@/lib/profile';
import { getSetting, setSetting } from '@/lib/settings';
import { useOutsideClick } from '@/hooks/useOutsideClick';
import { CompanyPicker } from './topbar/CompanyPicker';
import { ThemeToggle } from './topbar/ThemeToggle';
import { NotificationPopover } from './topbar/NotificationPopover';
import { ProfileMenu } from './topbar/ProfileMenu';
import { confirmUnsavedLeave } from '@/lib/ui/unsaved-changes';

function ingredientIssueFailedDesc(failed, count) {
  if (!failed) return '분류·포장수량·단가·표기 누락과 단가 변동을 확인할 수 있어요';
  if (count == null) return '이슈 건수를 읽지 못했어요. 식자재 관리에서 직접 확인해 주세요';
  return `새로 읽지 못했어요. 마지막으로 확인한 건수는 ${count}건이에요`;
}

export default function TopBar({
  onOpenPalette,
  onToggleSidebar,
  activeCompany,
  companies = [],
  onCompanyChange,
  unmatchedCount = 0,
  menuMasterIssueCount = 0,
  ingredientIssueCount = 0,
  ingredientIssueFailed = false,
  photoSplitBytes = 0,
  canEdit = false,
}) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [companyOpen, setCompanyOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profile, setProfile] = useState(null);
  const [dark, setDark] = useState(false);
  const notifRef = useRef(null);
  const companyRef = useRef(null);
  const profileRef = useRef(null);
  const router = useRouter();

  useEffect(() => {
    const syncTheme = () => {
      setDark(document.documentElement.dataset.theme === 'dark' || getSetting('theme') === 'dark');
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setProfile(getProfile());
  }, []);
  useEffect(() => {
    const el = document.querySelector('.topbar');
    if (!el) return;
    const onScroll = () => {
      if (window.scrollY > 40) el.classList.add('scrolled');
      else el.classList.remove('scrolled');
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const toggleDark = () => {
    setDark(prev => {
      const next = !prev;
      setSetting('theme', next ? 'dark' : 'light');
      return next;
    });
  };

  useOutsideClick({ refs: notifRef, enabled: notifOpen, onOutside: () => setNotifOpen(false) });
  useOutsideClick({
    refs: companyRef,
    enabled: companyOpen,
    onOutside: () => setCompanyOpen(false),
  });
  useOutsideClick({
    refs: profileRef,
    enabled: profileOpen,
    onOutside: () => setProfileOpen(false),
  });

  const notifs = [
    ...(unmatchedCount > 0
      ? [
          {
            kind: 'alert',
            title: `미매칭 ${unmatchedCount}건 처리 필요`,
            time: '지금',
            desc: '메뉴 판매량 → 미매칭 관리에서 별칭/규칙/제외로 처리할 수 있어요',
            href: '/menu-sales/unmatched',
          },
        ]
      : []),
    ...(menuMasterIssueCount > 0
      ? [
          {
            kind: 'alert',
            title: `메뉴마스터 이슈 ${menuMasterIssueCount}건 확인 필요`,
            time: '지금',
            desc: '레시피·수량·단가·판매가 누락 항목을 확인할 수 있어요',
            href: '/menu-master',
          },
        ]
      : []),
    ...(ingredientIssueCount > 0 || ingredientIssueFailed
      ? [
          {
            kind: 'alert',
            title:
              ingredientIssueCount > 0
                ? `식자재관리 이슈 ${ingredientIssueCount}건 확인 필요`
                : '식자재관리 이슈 확인 필요',
            time: ingredientIssueFailed ? '갱신 실패' : '지금',
            desc: ingredientIssueFailedDesc(ingredientIssueFailed, ingredientIssueCount),
            href: '/ingredient/manage?view=issues',
          },
        ]
      : []),
    ...(photoSplitBytes > 0
      ? [
          {
            kind: 'alert',
            title: `분리 안 된 사진 ${Math.round(photoSplitBytes / 1024 / 1024)}MB`,
            time: '지금',
            desc: '기록 안에 사진 원본이 쌓여 화면이 느려질 수 있어요. 설정 > 시스템 > 사진 정리에서 분리하세요',
            href: '/settings/system',
          },
        ]
      : []),
  ];

  return (
    <header className="topbar">
      <button className="icon-btn mobile-only" onClick={onToggleSidebar} aria-label="메뉴 열기">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>

      <CompanyPicker
        companyRef={companyRef}
        companyOpen={companyOpen}
        onToggle={() => setCompanyOpen(v => !v)}
        activeCompany={activeCompany}
        companies={companies}
        onCompanyChange={onCompanyChange}
      />

      <button className="search" onClick={onOpenPalette} aria-label="통합 검색 열기 (Ctrl+K)">
        <Icon.search aria-hidden="true" style={{ width: 16, height: 16 }} />
        <span className="search-placeholder" aria-hidden="true">
          메뉴, 재료, 보고서 검색
        </span>
        <kbd aria-hidden="true">Ctrl K</kbd>
      </button>

      <div className="topbar-actions">
        <button
          className="icon-btn topbar-action-note"
          aria-label="새 노트 작성"
          onClick={() => {
            if (canEdit && confirmUnsavedLeave()) router.push('/note/write');
          }}
          disabled={!canEdit}
        >
          <Icon.plus aria-hidden="true" style={{ width: 18, height: 18 }} />
        </button>

        <ThemeToggle dark={dark} onToggle={toggleDark} />

        <NotificationPopover
          notifRef={notifRef}
          notifOpen={notifOpen}
          onToggle={() => setNotifOpen(v => !v)}
          notifs={notifs}
        />

        <ProfileMenu
          profileRef={profileRef}
          profileOpen={profileOpen}
          onToggle={() => setProfileOpen(v => !v)}
          profile={profile}
        />
      </div>
    </header>
  );
}
