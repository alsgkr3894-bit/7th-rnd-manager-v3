import { describe, expect, test } from '@jest/globals';
import {
  buildPermissionModules,
  effectiveModuleLevel,
  filterNavSectionsByPermission,
  normalizeModulePermissions,
  resolveModuleIdForPath,
} from '../../lib/auth/module-permissions.js';

const SECTIONS = [
  {
    sectionLabel: '개발 메모',
    groups: [
      {
        id: 'note',
        label: '메뉴개발노트',
        children: [
          { id: 'note-calendar', label: '일정 달력', href: '/note/calendar' },
          { id: 'note-list', label: '노트 목록', href: '/note' },
        ],
      },
    ],
  },
  {
    sectionLabel: 'RND',
    groups: [
      {
        id: 'rnd',
        label: 'RND 업무',
        children: [
          { id: 'rnd-journal', label: '연구일지', href: '/note/journal' },
          { id: 'rnd-promo', label: '프로모션', href: '/note/promo?tab=1' },
        ],
      },
    ],
  },
  {
    sectionLabel: '시스템',
    groups: [
      {
        id: 'settings',
        label: '설정',
        children: [{ id: 'settings-account', label: '계정 관리', href: '/settings/account' }],
      },
    ],
  },
];
const MODULES = buildPermissionModules(SECTIONS);
const IDS = MODULES.flatMap(m => m.children.map(c => c.id));

describe('모듈·하위 메뉴 권한', () => {
  test('사이드바 그룹이 모듈, 하위 항목이 권한 단위가 된다', () => {
    expect(MODULES.map(m => m.id)).toEqual(['note', 'rnd', 'settings']);
    expect(IDS).toEqual([
      'note-calendar',
      'note-list',
      'rnd-journal',
      'rnd-promo',
      'settings-account',
    ]);
  });

  test('주소는 가장 길게 겹치는 메뉴로 판정한다(작성·상세 화면 포함)', () => {
    expect(resolveModuleIdForPath(MODULES, '/note/journal')).toBe('rnd-journal');
    expect(resolveModuleIdForPath(MODULES, '/note/write')).toBe('note-list');
    expect(resolveModuleIdForPath(MODULES, '/note/sample/12')).toBe('note-list');
    expect(resolveModuleIdForPath(MODULES, '/note/promo')).toBe('rnd-promo');
    expect(resolveModuleIdForPath(MODULES, '/notebook')).toBeNull();
    expect(resolveModuleIdForPath(MODULES, '/')).toBeNull();
  });

  test('저장값이 없으면 역할 기본값, 조회자는 편집까지 못 올린다', () => {
    const admin = { role: 'admin', modulePermissions: [{ moduleId: 'note-list', level: 'view' }] };
    expect(effectiveModuleLevel(admin, 'admin', 'note-list')).toBe('view');
    expect(effectiveModuleLevel(admin, 'admin', 'rnd-journal')).toBe('edit');
    const viewer = {
      role: 'viewer',
      modulePermissions: [{ moduleId: 'note-list', level: 'edit' }],
    };
    expect(effectiveModuleLevel(viewer, 'viewer', 'note-list')).toBe('view');
    expect(effectiveModuleLevel(viewer, 'viewer', null)).toBe('view');
  });

  test('서버 로그인이 조회자면 관리자 계정의 편집 권한도 보기로 내려간다', () => {
    const admin = { role: 'admin', modulePermissions: [] };
    expect(effectiveModuleLevel(admin, 'viewer', 'note-list')).toBe('view');
  });

  test('관리자 계정의 계정 관리 메뉴는 줄일 수 없다(잠김 방지)', () => {
    const admin = {
      role: 'admin',
      modulePermissions: [{ moduleId: 'settings-account', level: 'hidden' }],
    };
    expect(effectiveModuleLevel(admin, 'admin', 'settings-account')).toBe('edit');
    expect(normalizeModulePermissions(admin.modulePermissions, 'admin', IDS)).toEqual([]);
  });

  test('저장 정리: 기본값과 같은 항목·모르는 메뉴·잘못된 값은 빼고, 역할 상한으로 자른다', () => {
    const list = [
      { moduleId: 'note-list', level: 'edit' },
      { moduleId: 'note-calendar', level: 'hidden' },
      { moduleId: 'unknown', level: 'hidden' },
      { moduleId: 'rnd-journal', level: 'bad' },
    ];
    expect(normalizeModulePermissions(list, 'admin', IDS)).toEqual([
      { moduleId: 'note-calendar', level: 'hidden' },
    ]);
    expect(
      normalizeModulePermissions([{ moduleId: 'note-list', level: 'edit' }], 'viewer', IDS)
    ).toEqual([]);
  });

  test('숨김 메뉴는 사이드바에서 빠지고, 모두 숨긴 모듈은 통째로 빠진다', () => {
    const account = {
      role: 'admin',
      modulePermissions: [
        { moduleId: 'note-calendar', level: 'hidden' },
        { moduleId: 'rnd-journal', level: 'hidden' },
        { moduleId: 'rnd-promo', level: 'hidden' },
      ],
    };
    const out = filterNavSectionsByPermission(SECTIONS, account, 'admin');
    expect(out.map(s => s.sectionLabel)).toEqual(['개발 메모', '시스템']);
    expect(out[0].groups[0].children.map(c => c.id)).toEqual(['note-list']);
  });
});
