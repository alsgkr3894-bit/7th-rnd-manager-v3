/**
 * lib/auth/module-permissions.js — 계정별 모듈·하위 메뉴 권한 (숨김 / 보기 / 편집)
 *
 * 사이드바 NAV_SECTIONS의 그룹(모듈)과 그 하위 메뉴가 권한 단위다. 권한은 하위 메뉴마다 저장하고,
 * 모듈 단위 설정은 화면에서 하위 메뉴 전체에 한 번에 적용한다.
 *
 * 권한은 역할(관리자/조회자)을 줄이기만 한다 — 조회자 계정에 '편집'을 줄 수 없고, 관리자 계정이라도
 * '보기'로 둔 메뉴에서는 저장·삭제가 막힌다. 계정 관리 메뉴는 관리자 계정에서 줄일 수 없다(잠김 방지).
 */

export const MODULE_PERMISSION_LEVELS = ['hidden', 'view', 'edit'];

export const MODULE_PERMISSION_LABELS = {
  hidden: '숨김',
  view: '보기',
  edit: '편집',
};

/** 관리자 계정에서 줄일 수 없는 메뉴 — 줄이면 권한을 되돌릴 화면에 못 들어간다 */
export const LOCKED_ADMIN_MODULE_IDS = ['settings-account'];

function pathOf(href) {
  return String(href || '').split(/[?#]/)[0];
}

/** NAV_SECTIONS → [{ id, label, sectionLabel, children: [{ id, label, href }] }] */
export function buildPermissionModules(sections) {
  const modules = [];
  for (const section of Array.isArray(sections) ? sections : []) {
    for (const group of section?.groups || []) {
      const children = (group.children || [])
        .filter(child => child?.id && child?.href)
        .map(child => ({ id: child.id, label: child.label, href: child.href }));
      if (!children.length && group.href) {
        children.push({ id: group.id, label: group.label, href: group.href });
      }
      if (!children.length) continue;
      modules.push({
        id: group.id,
        label: group.label,
        sectionLabel: section.sectionLabel,
        children,
      });
    }
  }
  return modules;
}

/** 주소에 해당하는 하위 메뉴 id. 가장 길게 겹치는 메뉴 주소를 고른다. 해당 없으면 null(제한 없음). */
export function resolveModuleIdForPath(modules, pathname) {
  const path = pathOf(pathname);
  if (!path || path === '/') return null;
  let best = null;
  let bestLength = 0;
  for (const group of modules || []) {
    for (const child of group.children || []) {
      const href = pathOf(child.href);
      if (!href || href === '/') continue;
      const matches = path === href || path.startsWith(href.endsWith('/') ? href : `${href}/`);
      if (matches && href.length > bestLength) {
        best = child.id;
        bestLength = href.length;
      }
    }
  }
  return best;
}

function roleMaxLevel(role) {
  return role === 'admin' ? 'edit' : 'view';
}

function rank(level) {
  return MODULE_PERMISSION_LEVELS.indexOf(level);
}

/** 계정에 저장된 권한 목록 [{ moduleId, level }] → Map */
export function modulePermissionMap(account) {
  const map = new Map();
  for (const item of Array.isArray(account?.modulePermissions) ? account.modulePermissions : []) {
    if (item?.moduleId && MODULE_PERMISSION_LEVELS.includes(item.level)) {
      map.set(item.moduleId, item.level);
    }
  }
  return map;
}

/** 계정·역할 기준 하위 메뉴의 실제 권한. 저장값이 없으면 역할 기본값(관리자 편집, 조회자 보기). */
export function effectiveModuleLevel(account, role, moduleId) {
  const max = roleMaxLevel(role);
  if (!moduleId) return max;
  if (role === 'admin' && LOCKED_ADMIN_MODULE_IDS.includes(moduleId)) return 'edit';
  const stored = modulePermissionMap(account).get(moduleId);
  if (!stored) return max;
  return rank(stored) < rank(max) ? stored : max;
}

/** 저장 전 정리: 알 수 없는 메뉴·값을 빼고, 역할 기본값과 같은 항목은 저장하지 않는다. */
export function normalizeModulePermissions(list, role, validModuleIds) {
  const valid = new Set(validModuleIds || []);
  const max = roleMaxLevel(role);
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(list) ? list : []) {
    const moduleId = String(item?.moduleId || '');
    if (!valid.has(moduleId) || seen.has(moduleId)) continue;
    if (!MODULE_PERMISSION_LEVELS.includes(item.level)) continue;
    if (role === 'admin' && LOCKED_ADMIN_MODULE_IDS.includes(moduleId)) continue;
    const level = rank(item.level) < rank(max) ? item.level : max;
    if (level === max) continue;
    seen.add(moduleId);
    out.push({ moduleId, level });
  }
  return out.sort((a, b) => a.moduleId.localeCompare(b.moduleId));
}

/** 사이드바 섹션에서 숨김 메뉴를 뺀다. 하위 메뉴가 모두 숨김이면 모듈도 뺀다. */
export function filterNavSectionsByPermission(sections, account, role) {
  return (Array.isArray(sections) ? sections : [])
    .map(section => {
      const groups = (section.groups || [])
        .map(group => {
          if (!group.children?.length) {
            return effectiveModuleLevel(account, role, group.id) === 'hidden' ? null : group;
          }
          const children = group.children.filter(
            child => effectiveModuleLevel(account, role, child.id) !== 'hidden'
          );
          return children.length ? { ...group, children } : null;
        })
        .filter(Boolean);
      return groups.length ? { ...section, groups } : null;
    })
    .filter(Boolean);
}
