'use client';

import { useMemo, useRef, useState } from 'react';
import { DateInput } from '@/components/DateInput';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { showToast } from '@/components/Toast';
import { useDBLoad } from '@/hooks/useDBLoad';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { formatNumber } from '@/lib/format';
import { formatLocalDateInput } from '@/lib/date/local-date';
import { downloadBlob, openBlobInNewTab } from '@/lib/download';
import { UPLOAD_EXT, UPLOAD_MAX_MB } from '@/lib/upload-policy';
import {
  addArchiveDocument,
  dataUrlToBlob,
  ARCHIVE_DOCUMENT_KINDS,
  loadArchiveDocuments,
  removeArchiveDocument,
  updateArchiveDocumentMeta,
} from '@/lib/archive/document-store';

export default function ArchiveDocumentsPage() {
  const { isAdmin, ready } = useCurrentRole();
  const canEdit = ready && isAdmin;
  const {
    data: rows,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(loadArchiveDocuments, {
    initialData: [],
    onError: err => console.warn('[archive-documents] load failed:', err),
  });
  const [removeTarget, setRemoveTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('전체');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const shown = useMemo(
    () =>
      rows.filter(row => {
        const date = row.docDate || formatLocalDateInput(row.createdAt);
        return (
          (kindFilter === '전체' || (row.kind || '기타') === kindFilter) &&
          (!from || date >= from) &&
          (!to || date <= to) &&
          (!query.trim() ||
            row.title
              .normalize('NFC')
              .toLowerCase()
              .includes(query.trim().normalize('NFC').toLowerCase()))
        );
      }),
    [rows, kindFilter, from, to, query]
  );
  const fileRef = useRef(null);
  const isEmpty = !loading && !errorMessage && rows.length === 0;

  async function run(action, success) {
    setBusy(true);
    try {
      await action();
      showToast(success, 'ok');
      reload();
    } catch (error) {
      showToast(error?.message || '알 수 없는 오류', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="main">
      <PageHeader
        breadcrumb={['아카이브', '서류 보관함']}
        title="서류 보관함"
        sub={isEmpty ? '보관한 서류가 없습니다' : `서류 ${rows.length}건`}
        actions={
          canEdit ? (
            <button className="btn primary" disabled={busy} onClick={() => fileRef.current.click()}>
              {busy ? '처리 중…' : '파일 올리기'}
            </button>
          ) : null
        }
      />
      <input
        ref={fileRef}
        type="file"
        aria-label="보관할 파일"
        accept={UPLOAD_EXT.document.join(',')}
        style={{ display: 'none' }}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) run(() => addArchiveDocument(file), '서류를 보관했습니다');
        }}
      />

      {errorMessage ? (
        <section className="card" style={{ marginTop: 18, color: 'var(--negative)' }}>
          데이터베이스 오류: {errorMessage}
        </section>
      ) : isEmpty ? (
        <section className="card" style={{ marginTop: 18 }}>
          <EmptyState
            title="보관한 서류가 없습니다"
            desc={`PDF·이미지 파일을 올려 둘 수 있습니다 (파일당 최대 ${UPLOAD_MAX_MB.document}MB).`}
          />
        </section>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '14px 0' }}>
            <input
              className="form-input"
              style={{ width: 220 }}
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="서류명 검색"
              aria-label="서류명 검색"
            />
            <select
              className="form-input"
              style={{ width: 110 }}
              value={kindFilter}
              onChange={event => setKindFilter(event.target.value)}
              aria-label="구분"
            >
              {['전체', ...ARCHIVE_DOCUMENT_KINDS].map(kind => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
            <DateInput
              className="form-input"
              style={{ width: 140 }}
              value={from}
              onChange={event => setFrom(event.target.value)}
            />
            <span style={{ alignSelf: 'center' }}>~</span>
            <DateInput
              className="form-input"
              style={{ width: 140 }}
              value={to}
              min={from || undefined}
              onChange={event => setTo(event.target.value)}
            />
            <span style={{ alignSelf: 'center', fontSize: 12, color: 'var(--text-3)' }}>
              {shown.length}건 표시
            </span>
          </div>
          <div className="pt-scroll">
            <table className="pt-table">
              <thead>
                <tr>
                  <th className="pt-head">서류명</th>
                  <th className="pt-head">구분</th>
                  <th className="pt-head">공문 날짜</th>
                  <th className="pt-head">올린 날짜</th>
                  <th className="pt-head">크기</th>
                  <th className="pt-head">작업</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(row => (
                  <tr key={row.id}>
                    <td className="pt-name">{row.title}</td>
                    <td>
                      {canEdit ? (
                        <select
                          className="form-input"
                          value={row.kind || '기타'}
                          disabled={busy}
                          onChange={event =>
                            run(
                              () => updateArchiveDocumentMeta(row, { kind: event.target.value }),
                              '구분을 바꿨습니다'
                            )
                          }
                          aria-label={`${row.title} 구분`}
                        >
                          {ARCHIVE_DOCUMENT_KINDS.map(kind => (
                            <option key={kind}>{kind}</option>
                          ))}
                        </select>
                      ) : (
                        row.kind || '기타'
                      )}
                    </td>
                    <td>
                      {canEdit ? (
                        <DateInput
                          className="form-input"
                          style={{ width: 140 }}
                          value={row.docDate || ''}
                          disabled={busy}
                          onChange={event =>
                            run(
                              () => updateArchiveDocumentMeta(row, { docDate: event.target.value }),
                              '공문 날짜를 바꿨습니다'
                            )
                          }
                        />
                      ) : (
                        row.docDate || '-'
                      )}
                    </td>
                    <td>{formatLocalDateInput(row.createdAt)}</td>
                    <td>{formatNumber(Math.ceil(row.sizeBytes / 1024))}KB</td>
                    <td>
                      <button
                        type="button"
                        className="pt-mini"
                        onClick={() => openBlobInNewTab(dataUrlToBlob(row.dataUrl))}
                      >
                        열기
                      </button>{' '}
                      <button
                        type="button"
                        className="pt-mini"
                        onClick={() =>
                          downloadBlob(dataUrlToBlob(row.dataUrl), row.fileName, { keepName: true })
                        }
                      >
                        내려받기
                      </button>
                      {canEdit && (
                        <>
                          {' '}
                          <button
                            type="button"
                            className="pt-mini"
                            onClick={() => setRemoveTarget(row)}
                          >
                            삭제
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={`${removeTarget?.title} 서류를 삭제할까요?`}
        message="보관한 파일이 지워집니다. 되돌릴 수 없습니다."
        confirmLabel="삭제"
        danger
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => {
          const target = removeTarget;
          setRemoveTarget(null);
          run(() => removeArchiveDocument(target.id), '서류를 삭제했습니다');
        }}
      />
    </main>
  );
}
