/**
 * lib/auth/accounts.js — 로컬 계정 관리 (ref_accounts store)
 *
 * 역할: 'admin'(관리자) | 'viewer'(조회자)
 * 현재 활성 계정 ID는 브랜드별 localStorage key에 저장.
 * 기존 v3:auth 쿠키/middleware 로그인 게이트와 독립 공존.
 */
import { getAll, put, deleteById, hasStore } from '@/lib/db';
import { isAuthoritativeClient, isSandboxLocalEdit } from '@/lib/db/sync-mode';
import {
  ACCOUNT_ROLES,
  ACTIVE_ACCOUNT_KEY,
  activeAccountKeyForBrand,
} from '@/lib/auth/account-constants';
import { getActiveBrandId } from '@/lib/active-brand';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { getServerSessionRole } from '@/lib/auth/server-role';
import { NAV_SECTIONS } from '@/lib/menu';
import {
  buildPermissionModules,
  effectiveModuleLevel,
  normalizeModulePermissions,
  resolveModuleIdForPath,
} from '@/lib/auth/module-permissions';

export {
  ACCOUNT_ROLES,
  ROLE_LABELS,
  ACTIVE_ACCOUNT_KEY,
  ACTIVE_ACCOUNT_KEY_PREFIX,
  activeAccountKeyForBrand,
  isActiveAccountStorageKey,
} from '@/lib/auth/account-constants';

const STORE = 'ref_accounts';

function buildRecord(data) {
  return {
    name: (data.name || '').trim(),
    email: (data.email || '').trim(),
    role: ACCOUNT_ROLES.includes(data.role) ? data.role : 'viewer',
    createdAt: data.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function getAllAccounts(options = {}) {
  if (!hasStore(STORE)) return [];
  try {
    const rows = await getAll(STORE);
    return rows.sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
  } catch (err) {
    if (options.throwOnError) throw err;
    return [];
  }
}

export async function addAccount(data) {
  await assertActiveAdmin('계정 추가');
  if (!hasStore(STORE)) throw new Error('ref_accounts store 없음');
  const record = buildRecord(data);
  return put(STORE, record);
}

export async function updateAccount(data) {
  await assertActiveAdmin('계정 수정');
  if (!hasStore(STORE)) throw new Error('ref_accounts store 없음');
  if (!data.id) throw new Error('id가 필요합니다');
  const all = await getAll(STORE);
  const existing = all.find(r => r.id === data.id);
  if (!existing) throw new Error('계정을 찾을 수 없습니다');
  const nextRole = buildRecord({ ...existing, ...data }).role;
  if (existing.role === 'admin' && nextRole !== 'admin' && isLastAdmin(all, data.id)) {
    throw new Error('관리자가 한 명뿐이라 역할을 바꿀 수 없습니다');
  }
  return put(STORE, { ...existing, ...buildRecord({ ...existing, ...data }), id: data.id });
}

export async function deleteAccount(id) {
  await assertActiveAdmin('계정 삭제');
  if (!hasStore(STORE)) return;
  const all = await getAll(STORE);
  const target = all.find(r => r.id === id);
  if (target?.role === 'admin' && isLastAdmin(all, id)) {
    throw new Error('관리자가 한 명뿐이라 삭제할 수 없습니다');
  }
  await deleteById(STORE, id);
}

/** 계정의 모듈·하위 메뉴 권한 저장. list: [{ moduleId, level }] */
export async function updateAccountModulePermissions(id, list) {
  await assertActiveAdmin('계정 권한 수정');
  if (!hasStore(STORE)) throw new Error('ref_accounts store 없음');
  const all = await getAll(STORE);
  const existing = all.find(r => r.id === id);
  if (!existing) throw new Error('계정을 찾을 수 없습니다');
  const validIds = permissionModules().flatMap(group => group.children.map(child => child.id));
  const modulePermissions = normalizeModulePermissions(list, existing.role, validIds);
  return put(STORE, { ...existing, modulePermissions, updatedAt: new Date().toISOString() });
}

let cachedModules = null;
export function permissionModules() {
  if (!cachedModules) cachedModules = buildPermissionModules(NAV_SECTIONS);
  return cachedModules;
}

function isLastAdmin(all, id) {
  return !all.some(r => r.id !== id && r.role === 'admin');
}

export async function seedDefaultAdminIfEmpty() {
  if (!hasStore(STORE)) return;
  try {
    const all = await getAll(STORE);
    if (all.length > 0) return;
    await put(STORE, buildRecord({ name: '관리자', email: '', role: 'admin' }));
  } catch {
    // 초기화 실패는 무시
  }
}

function normalizeStoredAccountId(value) {
  if (value == null || value === '') return null;
  const id = Number(value);
  return Number.isFinite(id) ? id : null;
}

function getStoredAccountId(key) {
  if (typeof localStorage === 'undefined') return null;
  try {
    return normalizeStoredAccountId(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function setStoredAccountId(key, id) {
  if (typeof localStorage === 'undefined') return false;
  try {
    if (id == null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(id));
    return true;
  } catch {
    return false;
  }
}

export function getActiveAccountStorageKey(brandId = getActiveBrandId()) {
  return activeAccountKeyForBrand(brandId);
}

export function getActiveAccountId(brandId = getActiveBrandId()) {
  if (typeof window === 'undefined') return null;
  const key = getActiveAccountStorageKey(brandId);
  const scoped = getStoredAccountId(key);
  if (scoped != null) return scoped;
  if (key === activeAccountKeyForBrand('main')) {
    return getStoredAccountId(ACTIVE_ACCOUNT_KEY);
  }
  return null;
}

export function setActiveAccountId(id, brandId = getActiveBrandId()) {
  if (typeof window === 'undefined') return false;
  const key = getActiveAccountStorageKey(brandId);
  const scopedSaved = setStoredAccountId(key, id);
  let legacySaved = true;
  if (key === activeAccountKeyForBrand('main')) {
    legacySaved = setStoredAccountId(ACTIVE_ACCOUNT_KEY, id);
  }
  if (!scopedSaved || !legacySaved) return false;
  window.dispatchEvent?.(new CustomEvent('rnd:account-changed', { detail: { brandId, key } }));
  return true;
}

/**
 * 현재 계정과 역할. 역할은 서버 로그인·계정 역할만 반영한다(메뉴 권한은 getActiveRole/levelFor에서).
 * @returns {Promise<{ role: 'admin'|'viewer', account: object|null }>}
 */
export async function getActiveAccess() {
  // LAN 뷰어 브라우저는 계정 설정과 무관하게 항상 viewer다.
  const lanViewer = !isAuthoritativeClient() && !isSandboxLocalEdit();
  try {
    const all = await getAllAccounts({ throwOnError: true });
    const id = getActiveAccountId();
    const account = id != null ? all.find(a => a.id === id) || null : null;
    if (lanViewer) return { role: 'viewer', account };
    if ((await getServerSessionRole()) !== 'admin') return { role: 'viewer', account };
    return { role: account?.role === 'admin' ? 'admin' : 'viewer', account };
  } catch {
    return { role: 'viewer', account: null };
  }
}

/** 주소의 하위 메뉴 권한(숨김/보기/편집). 메뉴에 속하지 않는 주소는 역할 기본값. */
export function moduleLevelForPath(access, pathname) {
  const moduleId = resolveModuleIdForPath(permissionModules(), pathname);
  return effectiveModuleLevel(access?.account, access?.role, moduleId);
}

function currentPathname() {
  return typeof window === 'undefined' ? '' : window.location?.pathname || '';
}

/**
 * 편집 가능 여부를 'admin'|'viewer'로 돌려준다. 기본은 지금 보고 있는 메뉴의 권한까지 반영한다
 * (보기로 둔 메뉴에서는 관리자 계정도 'viewer'). options.ignoreModule이면 역할만 본다.
 */
export async function getActiveRole(options = {}) {
  const access = await getActiveAccess();
  if (access.role !== 'admin' || options.ignoreModule) return access.role;
  return moduleLevelForPath(access, options.pathname ?? currentPathname()) === 'edit'
    ? 'admin'
    : 'viewer';
}
