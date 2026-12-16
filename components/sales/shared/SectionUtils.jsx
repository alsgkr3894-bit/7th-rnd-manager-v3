import { Icon } from '@/components/icons';
import { showToast } from '@/components/Toast';
import { reclassifyAllFiles } from '@/lib/sales';
import { asDisplayText, clampInteger } from '@/lib/ui/prop-guards';
import { brandScopedKey } from '@/lib/brand-scoped-key';

/** 세 설정 섹션(Aliases·Rules·Excluded)이 공유하는 스타일·컴포넌트 */

const PENDING_KEY = 'v3:sales-pending-reclassify';

/** 규칙/별칭 변경 시 호출 — 재분류 미반영 상태를 localStorage에 기록 */
export function markPendingReclassify() {
  try {
    localStorage.setItem(brandScopedKey(PENDING_KEY), '1');
  } catch {}
}

/** 재분류 미반영 상태 확인 */
export function hasPendingReclassify() {
  try {
    return localStorage.getItem(brandScopedKey(PENDING_KEY)) === '1';
  } catch {
    return false;
  }
}

/** 재분류 완료 후 플래그 해제 */
export function clearPendingReclassify() {
  try {
    localStorage.removeItem(brandScopedKey(PENDING_KEY));
  } catch {}
}

/**
 * 규칙·별칭·제외 변경 후 이미 업로드된 데이터를 다시 분류해 보고서·통계에 즉시 반영.
 * (변경만 저장하면 기존 sales_rows는 옛 분류 결과를 유지하므로 호출 필요)
 * 실패해도 변경 자체는 유지되므로 토스트로만 안내한다.
 */
export async function reapplyToUploadedData() {
  // 시작 안내(짧게) — Toast는 id 기반 갱신/해제 API가 없어 진행률 표시 대신 시작/완료만 안내.
  // 실제 블로킹 방지는 reclassifyAllFiles가 파일 간 이벤트 루프를 양보(setTimeout 0)해 처리.
  showToast('기존 데이터 재분류 중…', 'info', 1800);
  try {
    const { files } = await reclassifyAllFiles();
    clearPendingReclassify();
    if (files > 0) showToast(`기존 업로드 ${files}개 파일에 반영했어요`, 'ok');
    else showToast('반영할 업로드 파일이 없어요', 'info', 2000);
  } catch (err) {
    console.error('[settings] 재분류 실패:', err);
    showToast(
      `기존 데이터 반영 중 오류가 발생했어요: ${err?.message || String(err)}`,
      'error',
      15000
    );
  }
}

export const inputStyle = {
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid var(--border)',
  background: 'var(--surface-2)',
  color: 'var(--text-1)',
  fontSize: 13,
};

export function SectionHeader({ title, count, adding, onAdd, disabled = false }) {
  const safeTitle = asDisplayText(title, '설정');
  const safeCount = clampInteger(count, { min: 0, fallback: 0 });
  const handleAdd = typeof onAdd === 'function' ? onAdd : null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700 }}>
        {safeTitle}{' '}
        <span style={{ color: 'var(--text-3)', fontWeight: 500, marginLeft: 6 }}>
          {safeCount}개
        </span>
      </div>
      <button
        type="button"
        className="btn sm"
        onClick={disabled ? undefined : handleAdd || undefined}
        disabled={disabled || !handleAdd}
      >
        {adding ? (
          '닫기'
        ) : (
          <>
            <Icon.plus style={{ width: 12, height: 12 }} /> 추가
          </>
        )}
      </button>
    </div>
  );
}

export function SectionEmpty({ children }) {
  return (
    <div style={{ padding: '16px 0', textAlign: 'center', color: 'var(--text-3)', fontSize: 12 }}>
      {children}
    </div>
  );
}
