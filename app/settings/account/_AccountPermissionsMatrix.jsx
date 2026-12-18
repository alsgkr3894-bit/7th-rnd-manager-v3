'use client';
import { useEffect, useMemo, useState } from 'react';
import { showToast } from '@/components/Toast';
import {
  ROLE_LABELS,
  permissionModules,
  updateAccountModulePermissions,
} from '@/lib/auth/accounts';
import {
  LOCKED_ADMIN_MODULE_IDS,
  MODULE_PERMISSION_LABELS,
  MODULE_PERMISSION_LEVELS,
  effectiveModuleLevel,
} from '@/lib/auth/module-permissions';

const LEVEL_COLORS = {
  hidden: 'var(--negative)',
  view: 'var(--text-2)',
  edit: 'var(--positive)',
};

function levelsFor(account) {
  const map = {};
  for (const group of permissionModules()) {
    for (const child of group.children) {
      map[child.id] = effectiveModuleLevel(account, account?.role, child.id);
    }
  }
  return map;
}

function LevelButtons({ value, allowed, disabled, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: 'inline-flex', gap: 4 }}>
      {MODULE_PERMISSION_LEVELS.map(level => {
        const active = value === level;
        const blocked = disabled || !allowed.includes(level);
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={active}
            className={'btn xs' + (active ? ' primary' : '')}
            disabled={blocked}
            onClick={() => onChange(level)}
            style={{ minWidth: 44, color: active ? undefined : LEVEL_COLORS[level] }}
          >
            {MODULE_PERMISSION_LABELS[level]}
          </button>
        );
      })}
    </div>
  );
}

/** 계정별 모듈·하위 메뉴 권한 (숨김 / 보기 / 편집) */
export function AccountPermissionsMatrix({ accounts = [], isAdmin = false, onSaved }) {
  const modules = useMemo(() => permissionModules(), []);
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? null);
  const account = accounts.find(item => item.id === accountId) || null;
  const [levels, setLevels] = useState(() => levelsFor(account));
  const [open, setOpen] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (accountId == null && accounts[0]) setAccountId(accounts[0].id);
  }, [accounts, accountId]);

  useEffect(() => {
    setLevels(levelsFor(account));
  }, [account]);

  const role = account?.role === 'admin' ? 'admin' : 'viewer';
  const allowed = role === 'admin' ? MODULE_PERMISSION_LEVELS : ['hidden', 'view'];
  const original = useMemo(() => levelsFor(account), [account]);
  const dirty = Object.keys(levels).some(id => levels[id] !== original[id]);
  const isLocked = id => role === 'admin' && LOCKED_ADMIN_MODULE_IDS.includes(id);

  function setGroup(group, level) {
    setLevels(prev => {
      const next = { ...prev };
      for (const child of group.children) {
        if (!isLocked(child.id)) next[child.id] = level;
      }
      return next;
    });
  }

  async function save() {
    if (!account) return;
    setSaving(true);
    try {
      await updateAccountModulePermissions(
        account.id,
        Object.entries(levels).map(([moduleId, level]) => ({ moduleId, level }))
      );
      window.dispatchEvent(new CustomEvent('rnd:account-changed', { detail: {} }));
      showToast(`${account.name || '계정'} 권한을 저장했습니다`, 'ok');
      await onSaved?.();
    } catch (error) {
      showToast(`권한 저장 실패: ${error?.message || String(error)}`, 'error', 8000);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 14,
        }}
      >
        <div>
          <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>메뉴 권한</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            계정마다 모듈과 그 안의 메뉴별로 숨김·보기·편집을 정합니다. 조회자 계정은 편집을 줄 수
            없고, 관리자 계정의 계정 관리 메뉴는 항상 편집입니다.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <select
            className="form-input"
            style={{ width: 200 }}
            aria-label="권한을 설정할 계정"
            value={accountId ?? ''}
            onChange={event => setAccountId(Number(event.target.value))}
          >
            {accounts.map(item => (
              <option key={item.id} value={item.id}>
                {item.name || `계정 ${item.id}`} ({ROLE_LABELS[item.role] || item.role})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn primary"
            disabled={!isAdmin || !account || !dirty || saving}
            onClick={save}
          >
            {saving ? '저장 중…' : '권한 저장'}
          </button>
        </div>
      </div>

      {!account ? (
        <div style={{ fontSize: 13, color: 'var(--text-3)' }}>계정이 없습니다.</div>
      ) : (
        <div style={{ display: 'grid', gap: 6 }}>
          {modules.map(group => {
            const childLevels = group.children.map(child => levels[child.id]);
            const same = childLevels.every(level => level === childLevels[0]);
            const expanded = !!open[group.id];
            return (
              <div
                key={group.id}
                style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    type="button"
                    className="btn xs"
                    aria-expanded={expanded}
                    onClick={() => setOpen(prev => ({ ...prev, [group.id]: !expanded }))}
                    style={{ fontWeight: 800 }}
                  >
                    {expanded ? '▾' : '▸'} {group.label}
                    <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--text-3)' }}>
                      {group.sectionLabel} · {group.children.length}개 메뉴
                      {same ? '' : ' · 메뉴별 다름'}
                    </span>
                  </button>
                  <LevelButtons
                    label={`${group.label} 전체 권한`}
                    value={same ? childLevels[0] : ''}
                    allowed={allowed}
                    disabled={!isAdmin}
                    onChange={level => setGroup(group, level)}
                  />
                </div>
                {expanded && (
                  <div style={{ display: 'grid', gap: 4, marginTop: 8, paddingLeft: 18 }}>
                    {group.children.map(child => (
                      <div
                        key={child.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 12,
                          fontSize: 13,
                        }}
                      >
                        <span>
                          {child.label}
                          {isLocked(child.id) && (
                            <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--text-3)' }}>
                              고정
                            </span>
                          )}
                        </span>
                        <LevelButtons
                          label={`${child.label} 권한`}
                          value={levels[child.id]}
                          allowed={allowed}
                          disabled={!isAdmin || isLocked(child.id)}
                          onChange={level => setLevels(prev => ({ ...prev, [child.id]: level }))}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
