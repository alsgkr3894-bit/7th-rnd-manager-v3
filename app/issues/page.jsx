'use client';
import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { IssueTable } from '@/components/issues/IssueTable';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { useDBLoad } from '@/hooks/useDBLoad';
import { usePagination } from '@/hooks/usePagination';
import { useVisibilityRefresh } from '@/hooks/useVisibilityRefresh';
import { ISSUE_SOURCES } from '@/lib/issues/build';
import { collectIssues } from '@/lib/issues/collect';
import { filterRoleVisibleItems, getRoleSafeHref } from '@/lib/navigation/role-visibility';

const PAGE_SIZE = 60;

export default function Page() {
  const { isAdmin, ready } = useCurrentRole();
  const canEdit = ready && isAdmin;
  const { data, loading, errorMessage, reload } = useDBLoad(collectIssues, {
    onError: err => console.error('[issues] 불러오기 실패', err),
  });
  // 다른 화면에서 고치고 돌아오면 다시 검사한다 — 실제로 해결된 항목만 사라진다
  useVisibilityRefresh(reload);
  const [source, setSource] = useState('all');

  const items = useMemo(
    () =>
      filterRoleVisibleItems(data?.items ?? [], canEdit).map(item => ({
        ...item,
        href: getRoleSafeHref(item.href, canEdit),
      })),
    [data?.items, canEdit]
  );
  const failed = data?.failed ?? [];
  const failedIds = new Set(failed.map(entry => entry.id));
  const filtered = useMemo(
    () => (source === 'all' ? items : items.filter(item => item.source === source)),
    [items, source]
  );
  const { page, goTo, totalPages, paged, total } = usePagination(filtered, PAGE_SIZE);
  const checkedAt = data?.checkedAt ? new Date(data.checkedAt).toLocaleTimeString('ko-KR') : '';

  const selectSource = id => {
    setSource(id);
    goTo(1);
  };

  return (
    <main className="main page-enter">
      <PageHeader
        breadcrumb={['설정', '통합 이슈함']}
        title="통합 이슈함"
        sub={
          loading
            ? '검사 중…'
            : `확인할 항목 ${items.length}건${checkedAt ? ` · 마지막 확인 ${checkedAt}` : ''}`
        }
        actions={
          <button type="button" className="btn primary" onClick={reload} disabled={loading}>
            다시 검사
          </button>
        }
      />

      {errorMessage && (
        <div className="card" role="alert" style={{ padding: 20, color: 'var(--negative)' }}>
          검사하지 못했습니다: {errorMessage}
        </div>
      )}
      {failed.length > 0 && (
        <div
          className="card"
          role="alert"
          style={{ padding: 14, marginBottom: 12, color: 'var(--negative)', fontSize: 13 }}
        >
          확인하지 못한 구분: {failed.map(entry => entry.label).join(', ')} — 해당 항목은 아래
          목록에 없습니다. 다시 검사해 주세요.
        </div>
      )}

      {data && (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {[{ id: 'all', label: '전체' }, ...ISSUE_SOURCES].map(tab => {
              const count =
                tab.id === 'all' ? items.length : items.filter(i => i.source === tab.id).length;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={'chip' + (source === tab.id ? ' active' : '')}
                  aria-pressed={source === tab.id}
                  onClick={() => selectSource(tab.id)}
                >
                  {tab.label} {failedIds.has(tab.id) ? '확인 실패' : count}
                </button>
              );
            })}
          </div>

          {filtered.length === 0 ? (
            <div
              className="card"
              style={{ padding: 40, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}
            >
              {failedIds.has(source) || (source === 'all' && failed.length > 0)
                ? '확인하지 못한 구분이 있습니다.'
                : '확인할 항목이 없습니다.'}
            </div>
          ) : (
            <>
              <IssueTable items={paged} />
              <Pagination
                page={page}
                totalPages={totalPages}
                onPage={goTo}
                total={total}
                pageSize={PAGE_SIZE}
              />
            </>
          )}
        </>
      )}
    </main>
  );
}
