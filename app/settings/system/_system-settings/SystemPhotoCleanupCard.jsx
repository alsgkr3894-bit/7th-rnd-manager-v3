'use client';
import { useState } from 'react';
import { showToast } from '@/components/Toast';
import { useDBLoad } from '@/hooks/useDBLoad';
import { downloadRecoveryPoint, recoveryNote } from '@/lib/backup/recovery-point';
import { formatNumber } from '@/lib/format';
import {
  INGREDIENT_STORE,
  readIngredientPhotoDedupePlan,
  runIngredientPhotoDedupe,
} from '@/lib/ingredient/photo-dedupe';

export function SystemPhotoCleanupCard({ isAdmin }) {
  const {
    data: plan,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(readIngredientPhotoDedupePlan, {
    initialData: null,
  });
  const [busy, setBusy] = useState(false);
  const count = plan?.targets.length ?? 0;

  async function handleRun() {
    setBusy(true);
    try {
      const recovery = await downloadRecoveryPoint([INGREDIENT_STORE], '식자재사진정리');
      const fresh = await readIngredientPhotoDedupePlan();
      const done = await runIngredientPhotoDedupe(fresh.targets);
      showToast(
        `식자재 ${formatNumber(done)}건의 중복 사진을 정리했어요${recoveryNote(recovery)}`,
        'ok'
      );
    } catch (error) {
      showToast(`사진 정리 실패: ${error?.message || String(error)}`, 'error');
    } finally {
      setBusy(false);
      reload();
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>사진 정리</h2>
      <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 12, lineHeight: 1.6 }}>
        식자재 행마다 같은 사진이 대표 사진(photo)과 포장·상세·실물 칸에 두 번 저장돼 있습니다. 대표
        사진 사본을 지워 저장 용량과 화면 로딩을 줄입니다. 실행 전에 식자재 복구 파일을 자동으로
        내려받습니다.
      </p>
      {loading && !plan ? (
        <div style={{ color: 'var(--text-3)', fontSize: 13 }}>확인 중…</div>
      ) : errorMessage ? (
        <div style={{ color: 'var(--negative)', fontSize: 13 }}>
          식자재를 읽지 못했습니다: {errorMessage}
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13 }}>
            정리 대상 <b>{formatNumber(count)}건</b>
            {plan?.skipped > 0 && ` · 다른 사진이라 건너뜀 ${formatNumber(plan.skipped)}건`}
          </span>
          <button
            type="button"
            className="btn primary sm"
            disabled={!isAdmin || busy || count === 0}
            onClick={handleRun}
          >
            {busy ? '정리 중…' : '복구 파일 받고 정리'}
          </button>
          {!isAdmin && (
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
              관리자만 실행할 수 있습니다
            </span>
          )}
        </div>
      )}
    </div>
  );
}
