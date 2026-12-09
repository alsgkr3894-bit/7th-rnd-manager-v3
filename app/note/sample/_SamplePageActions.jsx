'use client';

import { Icon } from '@/components/icons';
import { showToast } from '@/components/Toast';
import { downloadCsv } from '@/lib/download';
import {
  SAMPLE_RECORD_FILE_LABEL,
  SAMPLE_RECORD_LABEL,
  SAMPLE_RECORD_REPORT_TITLE,
  sampleIngredientGroupName,
  sampleNamesText,
} from '@/lib/sample';
import { buildSampleRecordsReportHtml } from '@/lib/sample/report-print';
import { withOriginalRecordPhotos } from '@/lib/image/photo-store';
import { openPrintWindowAfter } from '@/lib/print/window-print';

export function SamplePageActions({
  filtered,
  batchMode,
  compareMode,
  selected,
  canEdit = false,
  onBatchDelete,
  onExitBatchMode,
  onExitCompareMode,
  onStartBatchMode,
  onStartCompareMode,
  onCreateSample,
}) {
  const rows = Array.isArray(filtered) ? filtered : [];
  const selectedCount = selected?.size || 0;

  function handleExport() {
    const headers = [
      '제목',
      '기록 구분',
      '식자재 묶음',
      '샘플명',
      '카테고리',
      '업체',
      '테스트일',
      '별점',
      '설명',
      '태그',
    ];
    const csvRows = rows.map(sample => [
      sample.title || '',
      sample.recordType || '샘플테스트',
      sampleIngredientGroupName(sample),
      sampleNamesText(sample),
      sample.category || '',
      sample.company || '',
      sample.testDate || '',
      sample.rating != null ? sample.rating : '',
      sample.description || '',
      sample.tags || '',
    ]);
    downloadCsv([headers, ...csvRows], `${SAMPLE_RECORD_FILE_LABEL}.csv`);
  }

  async function handlePrintPdf() {
    if (rows.length === 0) {
      showToast(`PDF로 출력할 ${SAMPLE_RECORD_LABEL}이 없어요`, 'warn');
      return;
    }
    let opened = false;
    try {
      opened = await openPrintWindowAfter(
        async () =>
          buildSampleRecordsReportHtml(await withOriginalRecordPhotos(rows), {
            title: SAMPLE_RECORD_REPORT_TITLE,
            scopeLabel: '현재 필터 결과',
          }),
        { width: 980, height: 1000 }
      );
    } catch (error) {
      showToast('PDF 출력 실패: ' + (error?.message || '알 수 없는 오류'), 'error');
      return;
    }
    if (opened)
      showToast(`${SAMPLE_RECORD_LABEL} ${rows.length}건 PDF 출력 창을 열었어요`, 'ok', 1800);
  }

  return (
    <div className="sample-actions">
      {!batchMode && !compareMode && (
        <>
          <button className="btn" onClick={handleExport} disabled={rows.length === 0}>
            <Icon.download style={{ width: 14, height: 14 }} /> 엑셀로 내보내기
          </button>
          <button className="btn" onClick={handlePrintPdf} disabled={rows.length === 0}>
            <Icon.doc style={{ width: 14, height: 14 }} /> PDF 출력
          </button>
        </>
      )}
      {batchMode ? (
        <>
          <button
            className="btn sm"
            style={{ color: 'var(--negative)', fontWeight: 700 }}
            onClick={onBatchDelete}
            disabled={!canEdit}
          >
            선택 삭제 ({selectedCount})
          </button>
          <button className="btn sm" onClick={onExitBatchMode}>
            취소
          </button>
        </>
      ) : compareMode ? (
        <>
          <button className="btn sm" onClick={onExitCompareMode}>
            비교 취소
          </button>
        </>
      ) : (
        <>
          <button className="btn sm" onClick={onStartBatchMode} disabled={!canEdit}>
            선택
          </button>
          <button className="btn sm" onClick={onStartCompareMode}>
            비교
          </button>
          <button className="btn primary" onClick={onCreateSample} disabled={!canEdit}>
            <Icon.plus style={{ width: 14, height: 14 }} /> 새 샘플 작성
          </button>
        </>
      )}
    </div>
  );
}
