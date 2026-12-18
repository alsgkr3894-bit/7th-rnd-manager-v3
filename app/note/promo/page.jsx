'use client';

import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { showToast } from '@/components/Toast';
import { PageHeader } from '@/components/ui/PageHeader';
import { NotePhotoLightbox } from '@/app/note/_NotePhotoLightbox';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import { useDBLoad } from '@/hooks/useDBLoad';
import { todayLocalDate } from '@/lib/date/local-date';
import {
  PROMO_KINDS,
  deletePromoRecord,
  getAllPromoRecords,
  promoPeriodError,
  promoPeriodLabel,
  promoStatus,
  savePromoRecord,
} from '@/lib/note/promo-records';
import { PromoDetailModal } from './_PromoDetailModal';
import { PromoWriteModal } from './_PromoWriteModal';

const STATUS_FILTERS = ['전체', '진행 중', '예정', '종료', '기간 미정'];

const EMPTY_FORM = {
  kind: PROMO_KINDS[0],
  title: '',
  startDate: '',
  endDate: '',
  brand: '',
  content: '',
  result: '',
  tags: '',
  photos: [],
  files: [],
};

const STATUS_COLOR = {
  '진행 중': 'var(--positive)',
  예정: 'var(--accent-text)',
  종료: 'var(--text-3)',
  '기간 미정': 'var(--text-3)',
};

function matchesQuery(row, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [row.title, row.brand, row.content, row.result, row.tags]
    .join('\n')
    .toLowerCase()
    .includes(needle);
}

export default function PromoRecordsPage() {
  const { isAdmin, ready: roleReady } = useCurrentRole();
  const canEdit = roleReady && isAdmin;
  const { showConfirm, confirmElement } = useConfirmDialog();
  const {
    data: rows,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(getAllPromoRecords, { initialData: [] });
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('전체');
  const [statusFilter, setStatusFilter] = useState('전체');
  const [form, setForm] = useState(null);
  const [formDirty, setFormDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const today = todayLocalDate();

  const visible = useMemo(
    () =>
      (rows || []).filter(
        row =>
          (kindFilter === '전체' || row.kind === kindFilter) &&
          (statusFilter === '전체' || promoStatus(row, today) === statusFilter) &&
          matchesQuery(row, query)
      ),
    [rows, kindFilter, statusFilter, query, today]
  );
  const brandOptions = useMemo(
    () => [...new Set((rows || []).map(row => row.brand).filter(Boolean))],
    [rows]
  );
  const detailRow = detail ? (rows || []).find(row => row.id === detail) || null : null;

  function startWrite(row = null) {
    if (!canEdit) return;
    setDetail(null);
    setForm({ ...EMPTY_FORM, ...(row || {}) });
    setFormDirty(false);
  }

  function update(field, value) {
    setFormDirty(true);
    setForm(prev => ({ ...prev, [field]: value }));
  }

  async function handleSave() {
    if (!canEdit || !form) return;
    if (!form.title.trim()) {
      showToast('제목을 입력해주세요', 'warn');
      return;
    }
    const periodError = promoPeriodError(form);
    if (periodError) {
      showToast(periodError, 'warn');
      return;
    }
    setSaving(true);
    try {
      await savePromoRecord(form);
      showToast(form.id ? '수정했습니다' : '저장했습니다', 'ok');
      setForm(null);
      await reload();
    } catch (error) {
      console.error('[note/promo] save failed', error);
      showToast(`저장 실패: ${error?.message || String(error)}`, 'error', 8000);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(row) {
    if (!canEdit) return;
    const ok = await showConfirm({
      title: '프로모션·행사 기록 삭제',
      message: '이 프로모션·행사 기록을 삭제할까요?',
      confirmLabel: '삭제',
      danger: true,
    });
    if (!ok) return;
    try {
      await deletePromoRecord(row.id);
      showToast('삭제했습니다', 'ok');
      setDetail(null);
      await reload();
    } catch (error) {
      console.error('[note/promo] delete failed', error);
      showToast(`삭제 실패: ${error?.message || String(error)}`, 'error', 8000);
    }
  }

  return (
    <main className="main market-page">
      {confirmElement}
      <PageHeader
        breadcrumb={['RND', '프로모션·행사']}
        title="프로모션·행사"
        sub="프로모션과 행사 내용을 기록해 두고, 나중에 다시 찾아봅니다."
        actions={
          <button
            className="btn primary"
            type="button"
            onClick={() => startWrite()}
            disabled={!canEdit}
          >
            <Icon.plus style={{ width: 14, height: 14 }} /> 작성하기
          </button>
        }
      />

      <section className="card market-list-card" style={{ marginTop: 18 }}>
        <div className="market-list-toolbar">
          <div className="market-list-title">
            <b>기록 목록</b>
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
              {visible.length}건 표시 · 총 {(rows || []).length}건
            </div>
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
          <input
            className="form-input"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="제목·브랜드·내용·태그 검색"
            aria-label="프로모션·행사 검색"
          />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {['전체', ...PROMO_KINDS].map(kind => (
              <button
                key={kind}
                type="button"
                className={'chip' + (kindFilter === kind ? ' active' : '')}
                onClick={() => setKindFilter(kind)}
              >
                {kind}
              </button>
            ))}
            <span style={{ width: 10 }} />
            {STATUS_FILTERS.map(status => (
              <button
                key={status}
                type="button"
                className={'chip' + (statusFilter === status ? ' active' : '')}
                onClick={() => setStatusFilter(status)}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {errorMessage ? (
          <div style={{ color: 'var(--negative)', fontSize: 13 }}>
            기록을 읽지 못했습니다: {errorMessage}
          </div>
        ) : loading && (rows || []).length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)' }}>로딩 중…</div>
        ) : visible.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)' }}>
            {(rows || []).length === 0
              ? '아직 기록이 없습니다. 작성하기로 첫 프로모션·행사를 남겨 보세요.'
              : '조건에 맞는 기록이 없습니다.'}
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {visible.map(row => {
              const status = promoStatus(row, today);
              const cover = (row.photos || []).find(photo => photo?.data);
              return (
                <button
                  key={row.id}
                  type="button"
                  className="card market-record-card"
                  onClick={() => setDetail(row.id)}
                  style={{
                    all: 'unset',
                    cursor: 'pointer',
                    display: 'grid',
                    gridTemplateColumns: cover ? '96px minmax(0,1fr)' : 'minmax(0,1fr)',
                    gap: 12,
                    padding: 14,
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    background: 'var(--surface)',
                  }}
                >
                  {cover && (
                    <img
                      src={cover.data}
                      alt=""
                      style={{
                        width: 96,
                        height: 96,
                        objectFit: 'cover',
                        borderRadius: 8,
                        display: 'block',
                      }}
                    />
                  )}
                  <div style={{ minWidth: 0, display: 'grid', gap: 6 }}>
                    <div className="market-record-head">
                      <b className="market-record-title">{row.title}</b>
                      <span className="chip">{row.kind}</span>
                      <span style={{ fontSize: 12, fontWeight: 800, color: STATUS_COLOR[status] }}>
                        {status}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                      {promoPeriodLabel(row)}
                      {row.brand ? ` · ${row.brand}` : ''}
                    </div>
                    {row.content && (
                      <div
                        style={{
                          fontSize: 13,
                          lineHeight: 1.55,
                          display: '-webkit-box',
                          WebkitLineClamp: 3,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {row.content}
                      </div>
                    )}
                    {row.tags && (
                      <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                        {row.tags
                          .split(',')
                          .map(tag => tag.trim())
                          .filter(Boolean)
                          .map(tag => `#${tag}`)
                          .join(' ')}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {form && (
        <PromoWriteModal
          form={form}
          brandOptions={brandOptions}
          saving={saving}
          dirty={formDirty}
          onUpdate={update}
          onClose={() => setForm(null)}
          onSave={handleSave}
        />
      )}

      {detailRow && (
        <PromoDetailModal
          row={detailRow}
          status={promoStatus(detailRow, today)}
          canEdit={canEdit}
          onClose={() => setDetail(null)}
          onEdit={() => startWrite(detailRow)}
          onDelete={() => handleDelete(detailRow)}
          onPhotoClick={(photo, photos) => setLightbox({ photo, photos })}
        />
      )}

      <NotePhotoLightbox
        photo={lightbox?.photo}
        photos={lightbox?.photos}
        title={detailRow?.title}
        onClose={() => setLightbox(null)}
      />
    </main>
  );
}
