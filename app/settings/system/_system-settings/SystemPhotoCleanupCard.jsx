'use client';
import { useState } from 'react';
import { showToast } from '@/components/Toast';
import { useDBLoad } from '@/hooks/useDBLoad';
import { downloadRecoveryPoint, recoveryNote } from '@/lib/backup/recovery-point';
import { formatNumber } from '@/lib/format';
import {
  PHOTO_MIGRATION_STORES,
  readPhotoMigrationPlan,
  runPhotoMigration,
} from '@/lib/image/photo-migration';
import {
  PHOTO_STORES,
  readOrphanPhotoPlan,
  runOrphanPhotoCleanup,
} from '@/lib/image/photo-orphans';

const STORE_LABELS = {
  menu_dev_notes: '메뉴개발노트',
  sample_records: '샘플',
  market_research: '시장조사',
  promo_records: '프로모션·행사',
  cost_ingredients: '식자재',
};

export function SystemPhotoCleanupCard({ isAdmin }) {
  const {
    data: plan,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(readPhotoMigrationPlan, {
    initialData: null,
  });
  const orphans = useDBLoad(readOrphanPhotoPlan, { initialData: null });
  const [busy, setBusy] = useState(false);
  const [moved, setMoved] = useState(0);
  const [cleaning, setCleaning] = useState(false);
  const total = plan?.total ?? 0;
  const orphanTotal = orphans.data?.total ?? 0;

  async function handleCleanOrphans() {
    setCleaning(true);
    try {
      const recovery = await downloadRecoveryPoint(PHOTO_STORES, '사진원본정리');
      const removed = await runOrphanPhotoCleanup();
      showToast(
        `남은 사진 원본 ${formatNumber(removed)}장을 지웠어요${recoveryNote(recovery)}`,
        'ok'
      );
    } catch (error) {
      showToast(`사진 원본 정리 실패: ${error?.message || String(error)}`, 'error');
    } finally {
      setCleaning(false);
      orphans.reload();
    }
  }

  async function handleRun() {
    setBusy(true);
    setMoved(0);
    try {
      const recovery = await downloadRecoveryPoint(PHOTO_MIGRATION_STORES, '사진분리');
      const done = await runPhotoMigration(setMoved);
      showToast(`사진 ${formatNumber(done)}장을 분리했어요${recoveryNote(recovery)}`, 'ok');
    } catch (error) {
      showToast(`사진 분리 실패: ${error?.message || String(error)}`, 'error');
    } finally {
      setBusy(false);
      reload();
      orphans.reload();
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>사진 정리</h2>
      <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 12, lineHeight: 1.6 }}>
        노트·샘플·시장조사·식자재 기록 안에 든 사진 원본을 별도 사진 저장소로 옮기고, 기록에는 작은
        미리보기만 남깁니다. 목록 화면이 가벼워지고, 확대 보기·PDF 출력은 원본을 씁니다. 식자재의
        중복 대표 사진도 함께 지웁니다. 실행 전에 네 저장소의 복구 파일을 자동으로 내려받습니다.
      </p>
      {loading && !plan ? (
        <div style={{ color: 'var(--text-3)', fontSize: 13 }}>확인 중…</div>
      ) : errorMessage ? (
        <div style={{ color: 'var(--negative)', fontSize: 13 }}>
          기록을 읽지 못했습니다: {errorMessage}
        </div>
      ) : (
        <>
          <div style={{ fontSize: 13, marginBottom: 10 }}>
            옮길 사진 <b>{formatNumber(total)}장</b>
            {total > 0 &&
              ` (${Object.entries(plan.counts)
                .filter(([, count]) => count > 0)
                .map(([store, count]) => `${STORE_LABELS[store]} ${formatNumber(count)}`)
                .join(' · ')})`}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn primary sm"
              disabled={!isAdmin || busy || total === 0}
              onClick={handleRun}
            >
              {busy ? `옮기는 중… ${formatNumber(moved)}장` : '복구 파일 받고 사진 분리'}
            </button>
            {!isAdmin && (
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                관리자만 실행할 수 있습니다
              </span>
            )}
          </div>
        </>
      )}
      <div style={{ borderTop: '1px solid var(--border)', marginTop: 14, paddingTop: 12 }}>
        <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 10, lineHeight: 1.6 }}>
          사진을 빼거나 작성을 취소하면 원본만 사진 저장소에 남습니다. 어느 기록도 쓰지 않는 원본을
          지웁니다. 올린 지 하루가 안 된 원본은 다른 탭에서 작성 중일 수 있어 남깁니다. 식자재
          사진은 지금 선택한 브랜드만 정리합니다. 실행 전에 사진 저장소의 복구 파일을 자동으로
          내려받습니다.
        </p>
        {orphans.loading && !orphans.data ? (
          <div style={{ color: 'var(--text-3)', fontSize: 13 }}>확인 중…</div>
        ) : orphans.errorMessage ? (
          <div style={{ color: 'var(--negative)', fontSize: 13 }}>
            사진 저장소를 읽지 못했습니다: {orphans.errorMessage}
          </div>
        ) : (
          <>
            <div style={{ fontSize: 13, marginBottom: 10 }}>
              지울 원본 <b>{formatNumber(orphanTotal)}장</b>
              {orphans.data?.recent > 0 &&
                ` (하루가 안 돼 남기는 원본 ${formatNumber(orphans.data.recent)}장)`}
            </div>
            <button
              type="button"
              className="btn sm"
              disabled={!isAdmin || cleaning || busy || orphanTotal === 0}
              onClick={handleCleanOrphans}
            >
              {cleaning ? '정리 중…' : '복구 파일 받고 남은 원본 정리'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
