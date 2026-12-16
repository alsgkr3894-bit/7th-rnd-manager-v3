'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/ui/PageHeader';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { MarketDetailModal } from './_MarketDetailModal';
import { MarketListPanel } from './_MarketListPanel';
import { MarketPhotoLightbox } from './_MarketPhotoLightbox';
import { MarketWriteModal } from './_MarketWriteModal';
import { useMarketResearchList } from './useMarketResearchList';
import { useMarketWriteForm } from './useMarketWriteForm';
import { useMarketPrint } from './useMarketPrint';
import { resolveEditReturn } from '@/lib/note/edit-return';

export default function MarketResearchPage() {
  return (
    <Suspense
      fallback={
        <main className="main">
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>로딩 중…</div>
        </main>
      }
    >
      <MarketResearchContent />
    </Suspense>
  );
}

function MarketResearchContent() {
  const { isAdmin, ready: roleReady } = useCurrentRole();
  const canEdit = roleReady && isAdmin;
  const router = useRouter();
  const searchParams = useSearchParams();
  const editIdParam = searchParams.get('edit');
  const [detailRow, setDetailRow] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const openLightbox = (photo, photos) => setLightbox({ photo, photos });

  const list = useMarketResearchList();
  const write = useMarketWriteForm({
    canEdit,
    rows: list.rows,
    reload: list.load,
    editIdParam,
    closeDetail: () => setDetailRow(null),
    onFinishDeepLinkEdit: () => {
      const back = resolveEditReturn(window.location.search, '');
      if (back) router.push(back);
    },
  });
  const { form, writing, startWrite, closeWrite } = write;
  const print = useMarketPrint({
    filtered: list.filtered,
    filters: list.filters,
    query: list.query,
  });

  return (
    <main className="main market-page">
      {write.confirmElement}
      <PageHeader
        breadcrumb={['RND', '시장조사']}
        title="시장조사"
        sub="브랜드별 신제품과 시장 흐름을 모아 보고, 적용 아이디어를 기록합니다."
        actions={
          <>
            <button
              className="btn"
              type="button"
              onClick={print.printList}
              disabled={!canEdit || list.filtered.length === 0}
              title="지금 목록(필터·검색 결과)을 PDF로 출력합니다"
            >
              PDF 출력
            </button>
            <button
              className="btn primary"
              type="button"
              onClick={() => startWrite()}
              disabled={!canEdit}
            >
              <Icon.plus style={{ width: 14, height: 14 }} /> 작성하기
            </button>
          </>
        }
      />

      {!canEdit && roleReady ? (
        <section className="card" style={{ marginTop: 18 }}>
          관리자만 시장조사를 작성할 수 있습니다.
        </section>
      ) : (
        <MarketListPanel
          rows={list.rows}
          query={list.query}
          onQueryChange={list.setQuery}
          filters={list.filters}
          loading={list.loading}
          filtered={list.filtered}
          groupedRows={list.groupedRows}
          activeId={form.id}
          canEdit={canEdit}
          onDetail={setDetailRow}
          onEdit={row => startWrite(row)}
          onDelete={write.handleDelete}
          onPhotoClick={openLightbox}
        />
      )}

      {canEdit && !writing && (
        <button
          type="button"
          className="btn primary market-fab"
          onClick={() => startWrite()}
          title="시장조사 작성하기"
        >
          <Icon.plus style={{ width: 16, height: 16 }} /> 작성하기
        </button>
      )}

      {writing && (
        <MarketWriteModal
          form={form}
          canEdit={canEdit}
          saving={write.saving}
          dirty={write.dirty}
          brandOptions={list.brandOptions}
          countryOptions={list.countryOptions}
          onUpdate={write.update}
          onClose={closeWrite}
          onSave={write.handleSave}
        />
      )}

      {detailRow && (
        <MarketDetailModal
          row={detailRow}
          canEdit={canEdit}
          onClose={() => setDetailRow(null)}
          onPdf={() => print.printOne(detailRow)}
          onEdit={() => {
            const row = detailRow;
            setDetailRow(null);
            startWrite(row);
          }}
          onPhotoClick={openLightbox}
        />
      )}

      <MarketPhotoLightbox
        photo={lightbox?.photo}
        photos={lightbox?.photos}
        onClose={() => setLightbox(null)}
      />
    </main>
  );
}
