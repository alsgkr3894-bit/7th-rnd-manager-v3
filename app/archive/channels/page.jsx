'use client';

import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ModalFrame } from '@/components/ui/ModalFrame';
import { showToast } from '@/components/Toast';
import { useDBLoad } from '@/hooks/useDBLoad';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import {
  CHANNEL_GROUPS,
  importChannelSeed,
  loadChannelInfo,
  removeChannelInfo,
  saveChannelInfo,
} from '@/lib/archive/channel-info';

const EMPTY_FORM = { group: CHANNEL_GROUPS[0], name: '', phone: '', fees: '' };

export default function ArchiveChannelsPage() {
  const { isAdmin, ready } = useCurrentRole();
  const canEdit = ready && isAdmin;
  const {
    data: rows,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(loadChannelInfo, {
    initialData: [],
    onError: err => console.warn('[archive-channels] load failed:', err),
  });
  const [query, setQuery] = useState('');
  const [form, setForm] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const isEmpty = !loading && !errorMessage && rows.length === 0;
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const digits = needle.replace(/\D/g, '');
    return rows.filter(
      row =>
        !needle ||
        [row.name, row.phone, row.fees].join('\n').toLowerCase().includes(needle) ||
        (digits.length >= 3 &&
          String(row.phone || '')
            .replace(/\D/g, '')
            .includes(digits))
    );
  }, [rows, query]);

  async function run(action, success) {
    setBusy(true);
    try {
      const result = await action();
      showToast(typeof success === 'function' ? success(result) : success, 'ok');
      reload();
      return true;
    } catch (error) {
      showToast(error?.message || '알 수 없는 오류', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="main">
      <PageHeader
        breadcrumb={['아카이브', '주문채널·연락처']}
        title="주문채널·연락처"
        sub={isEmpty ? '등록된 자료가 없습니다' : `${rows.length}건`}
        actions={
          canEdit && !errorMessage ? (
            <button className="btn primary" onClick={() => setForm(EMPTY_FORM)}>
              추가
            </button>
          ) : null
        }
      />

      {errorMessage ? (
        <section className="card" style={{ marginTop: 18, color: 'var(--negative)' }}>
          데이터베이스 오류: {errorMessage}
        </section>
      ) : isEmpty ? (
        <section className="card" style={{ marginTop: 18 }}>
          <EmptyState
            title="아직 주문채널·연락처 자료가 없습니다"
            desc={
              canEdit
                ? '배달 플랫폼·주문 채널의 연락처와 수수료 메모(배민, 쿠팡이츠, 요기요 등 13건)를 한 번에 불러올 수 있습니다.'
                : '관리자가 자료를 불러오면 이곳에 표시됩니다.'
            }
            action={canEdit ? (busy ? '불러오는 중…' : '기본 자료 불러오기') : undefined}
            onAction={() => !busy && run(importChannelSeed, count => `${count}건을 불러왔습니다`)}
          />
        </section>
      ) : (
        <>
          <div style={{ margin: '14px 0' }}>
            <input
              className="form-input"
              style={{ width: 260 }}
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="이름·전화번호·수수료 검색"
              aria-label="주문채널 검색"
            />
          </div>
          {CHANNEL_GROUPS.map(group => {
            const groupRows = shown.filter(row => row.group === group);
            if (groupRows.length === 0) return null;
            return (
              <section key={group} style={{ marginBottom: 18 }}>
                <h3 style={{ fontSize: 14, margin: '0 0 8px' }}>{group}</h3>
                <div className="pt-scroll">
                  <table className="pt-table">
                    <thead>
                      <tr>
                        <th className="pt-head">이름</th>
                        <th className="pt-head">연락처</th>
                        <th className="pt-head">수수료·메모</th>
                        {canEdit && <th className="pt-head">작업</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {groupRows.map(row => (
                        <tr key={row.id}>
                          <td className="pt-name">{row.name}</td>
                          <td>{row.phone || '-'}</td>
                          <td style={{ whiteSpace: 'pre-wrap' }}>{row.fees || '-'}</td>
                          {canEdit && (
                            <td>
                              <button
                                type="button"
                                className="pt-mini"
                                onClick={() => setForm(row)}
                              >
                                수정
                              </button>{' '}
                              <button
                                type="button"
                                className="pt-mini"
                                onClick={() => setRemoveTarget(row)}
                              >
                                삭제
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </>
      )}

      {form && (
        <ModalFrame
          title={form.id ? '주문채널·연락처 수정' : '주문채널·연락처 추가'}
          onClose={() => setForm(null)}
          width="min(560px, 96vw)"
          zIndex={300}
        >
          <div style={{ display: 'grid', gap: 12 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--text-3)' }}>구분</span>
              <select
                className="form-input"
                value={form.group}
                onChange={event => setForm(prev => ({ ...prev, group: event.target.value }))}
              >
                {CHANNEL_GROUPS.map(group => (
                  <option key={group}>{group}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--text-3)' }}>이름 *</span>
              <input
                className="form-input"
                value={form.name}
                onChange={event => setForm(prev => ({ ...prev, name: event.target.value }))}
                autoFocus
              />
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--text-3)' }}>연락처</span>
              <input
                className="form-input"
                value={form.phone}
                onChange={event => setForm(prev => ({ ...prev, phone: event.target.value }))}
              />
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontSize: 12, fontWeight: 900, color: 'var(--text-3)' }}>
                수수료·메모
              </span>
              <textarea
                className="form-input"
                rows={6}
                value={form.fees}
                onChange={event => setForm(prev => ({ ...prev, fees: event.target.value }))}
                placeholder="줄마다 한 항목씩 적어주세요."
              />
            </label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setForm(null)}>
                취소
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  run(() => saveChannelInfo(form), '저장했습니다').then(ok => ok && setForm(null))
                }
              >
                {busy ? '저장 중' : '저장'}
              </button>
            </div>
          </div>
        </ModalFrame>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={`${removeTarget?.name} 항목을 삭제할까요?`}
        message="되돌릴 수 없습니다."
        confirmLabel="삭제"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const target = removeTarget;
          setRemoveTarget(null);
          run(() => removeChannelInfo(target.id), '삭제했습니다');
        }}
      />
    </main>
  );
}
