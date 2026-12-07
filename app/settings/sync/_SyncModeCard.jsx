import { SYNC_MODE } from '@/lib/db/sync-mode';
import { formatNumber } from '@/lib/format';

function ModeBadge({ mode }) {
  const readonly = mode === SYNC_MODE.READONLY;
  return (
    <span
      className="chip"
      style={{
        background: readonly ? 'var(--surface-2)' : 'var(--accent-soft)',
        color: readonly ? 'var(--text-2)' : 'var(--accent-text)',
        fontWeight: 800,
      }}
    >
      {readonly ? '읽기 전용 (LAN)' : '운영 PC (쓰기 동기화 켜짐)'}
    </span>
  );
}

export function SyncModeCard({
  mode,
  isReadonly,
  forcedReadonly,
  overridden,
  guardState,
  onToggleOverride,
  onClearOverride,
}) {
  return (
    <section className="card" style={{ marginTop: 18, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="card-title" style={{ margin: 0 }}>
          이 브라우저의 모드
        </div>
        <ModeBadge mode={mode} />
        {forcedReadonly ? (
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>환경변수로 고정됨</span>
        ) : (
          overridden && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>수동 지정됨</span>
        )}
        {!forcedReadonly && (
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button className="btn sm" type="button" onClick={onToggleOverride}>
              {isReadonly ? '운영 PC로 지정' : '읽기 전용으로 지정'}
            </button>
            {overridden && (
              <button className="btn sm" type="button" onClick={onClearOverride}>
                자동 판정
              </button>
            )}
          </div>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: 1.6 }}>
        {forcedReadonly ? (
          <>
            NEXT_PUBLIC_SERVER_SYNC_FORCE_READONLY 환경변수로 이 서버는 항상 읽기 전용으로 고정돼
            있습니다(샌드박스/검증용 서버). 서버로 아무것도 저장하지 않습니다.
          </>
        ) : isReadonly ? (
          <>
            이 브라우저는 서버로 아무것도 저장하지 않습니다. 여기서 입력·수정한 내용은 이 PC에만
            남고, 다시 불러오면 사라집니다. 데이터 수정은 운영 PC에서 해주세요.
          </>
        ) : (
          <>
            이 브라우저의 변경 사항은 서버 DB에 자동 저장됩니다. 다른 PC는 이 데이터를 내려받아 보게
            됩니다.
          </>
        )}
      </div>
      {!forcedReadonly && !isReadonly && guardState.blocked && (
        <div
          role="alert"
          style={{
            border: '1px solid var(--negative)',
            borderRadius: 8,
            padding: '10px 12px',
            fontSize: 12,
            color: 'var(--negative)',
            lineHeight: 1.6,
          }}
        >
          이 브라우저는 서버에 {formatNumber(guardState.serverRows)}건이 있는데 로컬은 비어
          있습니다. 서버 행을 덮어쓰지 않도록 &ldquo;서버에서 불러오기&rdquo; 전까지 이 브라우저의
          변경은 서버에 저장되지 않습니다
          {guardState.heldCount > 0 ? ` (보류 ${formatNumber(guardState.heldCount)}건)` : ''}.
        </div>
      )}
    </section>
  );
}
