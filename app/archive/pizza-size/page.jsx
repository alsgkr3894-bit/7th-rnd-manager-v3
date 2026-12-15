'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { showToast } from '@/components/Toast';
import { PizzaSizeTable } from '@/components/archive/PizzaSizeTable';
import { useDBLoad } from '@/hooks/useDBLoad';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { formatLocalDateInput } from '@/lib/date/local-date';
import {
  addPizzaSizeBrand,
  importPizzaSizeSeed,
  loadPizzaSizes,
  removePizzaSizeBrand,
  updatePizzaSize,
} from '@/lib/archive/pizza-size-store';

export default function PizzaSizePage() {
  const { isAdmin, ready } = useCurrentRole();
  const canEdit = ready && isAdmin;
  const {
    data: rows,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(loadPizzaSizes, {
    initialData: [],
    onError: err => console.warn('[pizza-size] load failed:', err),
  });
  const [editing, setEditing] = useState(false);
  const [newBrand, setNewBrand] = useState('');
  const [removeTarget, setRemoveTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const isEmpty = !loading && !errorMessage && rows.length === 0;
  const isEditing = editing && canEdit;
  const updatedAt = rows.reduce((max, row) => (row.updatedAt > max ? row.updatedAt : max), '');

  async function run(action, success) {
    setBusy(true);
    try {
      await action();
      if (success) showToast(success, 'ok');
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
        breadcrumb={['아카이브', '브랜드별 피자 사이즈']}
        title="브랜드별 피자 사이즈"
        sub={
          isEmpty
            ? '등록된 자료가 없습니다'
            : `브랜드 ${rows.length}곳${updatedAt ? ` · 마지막 수정 ${formatLocalDateInput(updatedAt)}` : ''}`
        }
        actions={
          canEdit && rows.length > 0 ? (
            <button
              className={`btn${isEditing ? ' primary' : ''}`}
              onClick={() => setEditing(value => !value)}
            >
              {isEditing ? '편집 끝내기' : '편집'}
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
            title="아직 브랜드 사이즈 자료가 없습니다"
            desc={
              canEdit
                ? '2026.10.20 기준 표(브랜드 16곳)를 한 번에 불러올 수 있습니다.'
                : '관리자가 자료를 불러오면 이곳에 표시됩니다.'
            }
            action={canEdit ? (busy ? '불러오는 중…' : '2026.10.20 기준 자료 불러오기') : undefined}
            onAction={() => !busy && run(importPizzaSizeSeed, '자료를 불러왔습니다')}
          />
        </section>
      ) : (
        <>
          {isEditing && (
            <div className="pt-toolbar">
              <input
                className="form-input"
                placeholder="브랜드명"
                aria-label="새 브랜드명"
                value={newBrand}
                onChange={event => setNewBrand(event.target.value)}
              />
              <button
                className="btn sm"
                disabled={busy || !newBrand.trim()}
                onClick={() =>
                  run(() => addPizzaSizeBrand(newBrand), '브랜드를 추가했습니다').then(
                    ok => ok && setNewBrand('')
                  )
                }
              >
                브랜드 추가
              </button>
              <span className="pt-foot" style={{ margin: 0 }}>
                칸을 고치고 Enter(또는 다른 곳 클릭)를 누르면 저장됩니다. 비우면 X로 표시합니다.
              </span>
            </div>
          )}
          <PizzaSizeTable
            rows={rows}
            editing={isEditing}
            onSave={(id, field, value) => run(() => updatePizzaSize(id, field, value))}
            onRemove={setRemoveTarget}
          />
        </>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={`${removeTarget?.brandName} 브랜드를 삭제할까요?`}
        message="이 브랜드의 사이즈 정보가 지워집니다. 되돌릴 수 없습니다."
        confirmLabel="삭제"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const target = removeTarget;
          setRemoveTarget(null);
          run(() => removePizzaSizeBrand(target.id), '브랜드를 삭제했습니다');
        }}
      />
    </main>
  );
}
