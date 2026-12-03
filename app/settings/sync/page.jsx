'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { showToast } from '@/components/Toast';
import { getActiveBrandId } from '@/lib/active-brand';
import { collectStoreStats } from '@/lib/db';
import {
  SYNC_MODE,
  hasSyncModeOverride,
  isSyncModeForcedReadonly,
  resolveSyncMode,
  setSyncModeOverride,
} from '@/lib/db/sync-mode';
import { hydrateFromServer, readHydrateJournal, readServerManifest } from '@/lib/db/server-hydrate';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import {
  clearServerStoreSyncDeadLetters,
  discardPendingServerStoreSync,
  drainServerStoreSyncQueue,
  getPendingServerStoreSyncCount,
  getServerStoreSyncDeadLetters,
  resumeServerStoreSync,
  retryServerStoreSyncNow,
} from '@/lib/db/server-sync';
import { clearSyncGuard, evaluateSyncGuard, getSyncGuardState } from '@/lib/db/sync-guard';
import { hydratePlatformsFromDB } from '@/lib/cost/margin/platforms';
import { pullSettingsFromServer } from '@/lib/settings-sync/client';
import { formatNumber } from '@/lib/format';
import { ServerRepushCard } from './_ServerRepushCard';
import { ConflictCard } from './_ConflictCard';
import { AuditLogCard } from './_AuditLogCard';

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

function StatRow({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
      <span style={{ color: 'var(--text-3)' }}>{label}</span>
      <span className="num" style={{ fontWeight: 700 }}>
        {value}
      </span>
    </div>
  );
}

export default function ServerSyncPage() {
  const { isAdmin, ready: roleReady } = useCurrentRole();
  const [mode, setMode] = useState(SYNC_MODE.AUTHORITATIVE);
  const [overridden, setOverridden] = useState(false);
  const [brandId, setBrandId] = useState('main');
  const [manifest, setManifest] = useState(null);
  const [localStats, setLocalStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null);
  const [journal, setJournal] = useState(null);
  const [deadLetters, setDeadLetters] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [guardState, setGuardState] = useState(getSyncGuardState());

  const isReadonly = mode === SYNC_MODE.READONLY;
  const forcedReadonly = isSyncModeForcedReadonly();

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const activeBrand = getActiveBrandId();
    setBrandId(activeBrand);
    resumeServerStoreSync().then(() => {
      setDeadLetters(getServerStoreSyncDeadLetters());
      setPendingCount(getPendingServerStoreSyncCount());
    });
    evaluateSyncGuard(activeBrand).then(setGuardState);
    try {
      const [serverManifest, stats] = await Promise.all([
        readServerManifest(activeBrand),
        collectStoreStats().catch(() => ({})),
      ]);
      setManifest(serverManifest);
      setLocalStats(stats || {});
    } catch (error) {
      console.error('[settings/sync] 서버 조회 실패', error);
      setLoadError(error?.message || '서버에 연결하지 못했습니다.');
      setManifest(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setMode(resolveSyncMode());
    setOverridden(hasSyncModeOverride());
    setJournal(readHydrateJournal());
    refresh();
  }, [refresh]);

  useEffect(() => {
    function onGuardEvent(event) {
      setGuardState(event?.detail || getSyncGuardState());
    }
    window.addEventListener('server-sync:guard', onGuardEvent);
    return () => window.removeEventListener('server-sync:guard', onGuardEvent);
  }, []);

  const rows = useMemo(() => {
    const serverStores = manifest?.stores || [];
    return serverStores.map(entry => ({
      ...entry,
      localRows: localStats[entry.storeName] || 0,
    }));
  }, [manifest, localStats]);

  function toggleOverride() {
    const next = isReadonly ? SYNC_MODE.AUTHORITATIVE : SYNC_MODE.READONLY;
    // 읽기 전용을 운영 PC로 바꾸면 이 브라우저의 쓰기가 서버를 덮어쓴다 — 관리자만, 확인 후에만
    if (next === SYNC_MODE.AUTHORITATIVE) {
      if (!roleReady || !isAdmin) {
        showToast('관리자만 운영 PC로 지정할 수 있습니다', 'error');
        return;
      }
      const ok = window.confirm(
        '이 PC를 운영 PC(쓰기 가능)로 지정합니다.\n이 브라우저에서 저장한 내용이 서버 데이터를 덮어씁니다.\n\n운영 PC가 아닌 곳에서는 지정하지 마세요. 진행할까요?'
      );
      if (!ok) return;
    }
    if (!setSyncModeOverride(next)) {
      showToast('모드를 저장하지 못했습니다', 'error');
      return;
    }
    setMode(resolveSyncMode());
    setOverridden(hasSyncModeOverride());
    showToast('모드를 변경했습니다. 새로고침하면 전체 화면에 반영됩니다.', 'ok');
  }

  function clearOverride() {
    setSyncModeOverride(null);
    setMode(resolveSyncMode());
    setOverridden(false);
    showToast('자동 판정으로 되돌렸습니다', 'ok');
  }

  /** 못 보낸 변경을 먼저 보내 보고, 그래도 남은 건수를 돌려준다. */
  async function sendPendingChanges() {
    try {
      retryServerStoreSyncNow();
      await drainServerStoreSyncQueue();
    } catch (error) {
      console.warn('[settings/sync] 못 보낸 변경이 남음', error?.message);
    }
    return getPendingServerStoreSyncCount();
  }

  async function handleHydrate() {
    if (running) return;
    // 운영 PC에서 실행하면 서버의 낡은 상태로 로컬 원본을 덮어쓸 수 있다.
    if (!isReadonly) {
      const unsent = await sendPendingChanges();
      const ok = window.confirm(
        '이 PC는 운영 PC(쓰기 동기화 켜짐)로 판정됐습니다.\n' +
          '서버에서 불러오면 이 PC의 로컬 데이터가 서버 내용으로 덮어써집니다.\n\n' +
          (unsent > 0
            ? `서버에 아직 보내지 못한 변경이 ${formatNumber(unsent)}건 있습니다. 불러오면 이 변경은 사라집니다.\n\n`
            : '') +
          '정말 진행할까요?'
      );
      if (!ok) return;
      if (unsent > 0) await discardPendingServerStoreSync();
    } else {
      const ok = window.confirm(
        '서버 데이터로 이 PC의 로컬 데이터를 덮어씁니다.\n이 PC에서 따로 입력한 내용은 사라집니다.\n\n진행할까요?'
      );
      if (!ok) return;
    }

    setRunning(true);
    setProgress({ phase: 'start' });
    try {
      const result = await hydrateFromServer(brandId, { onProgress: setProgress });
      setJournal(result);
      // 화면 설정도 서버 값으로 맞춘다. 실패해도 데이터는 불러온 상태다
      const settings = await pullSettingsFromServer().catch(error => {
        console.warn('[settings/sync] 화면 설정 불러오기 실패', error?.message);
        return null;
      });
      if (!settings) showToast('화면 설정은 불러오지 못했습니다. 다시 시도해 주세요.', 'warn');
      // 서버에서 실제로 불러왔으니 "로컬이 비어 있는 authoritative" 가드는 해제한다 —
      // 안 그러면 방금 받아온 데이터도 계속 서버로 안 밀린다(lib/db/sync-guard.js).
      clearSyncGuard();
      // 서버에서 받은 마진 플랫폼 수수료가 이 브라우저 값보다 최근이면 바로 따라간다
      await hydratePlatformsFromDB();
      if (result.ok) {
        showToast(`서버 데이터 ${formatNumber(result.totalRows)}건을 불러왔습니다`, 'ok');
      } else {
        showToast(`일부 실패: ${result.failed.map(f => f.storeName).join(', ')}`, 'warn');
      }
      await refresh();
    } catch (error) {
      console.error('[settings/sync] 하이드레이션 실패', error);
      showToast(error?.message || '서버 데이터를 불러오지 못했습니다', 'error');
    } finally {
      setRunning(false);
    }
  }

  const plannedRows = progress?.plannedRows || manifest?.totalRows || 0;
  const doneRows = progress?.totalRows || 0;
  const pct = plannedRows > 0 ? Math.min(100, Math.round((doneRows / plannedRows) * 100)) : 0;

  return (
    <main className="main">
      <PageHeader
        breadcrumb={['설정 / 백업', '서버 데이터 불러오기']}
        title="서버 데이터 불러오기"
        sub="운영 PC의 서버 DB에 쌓인 데이터를 이 브라우저로 내려받아 같은 내용을 봅니다."
        actions={
          <button className="btn" type="button" onClick={refresh} disabled={loading || running}>
            새로고침
          </button>
        }
      />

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
              <button className="btn sm" type="button" onClick={toggleOverride}>
                {isReadonly ? '운영 PC로 지정' : '읽기 전용으로 지정'}
              </button>
              {overridden && (
                <button className="btn sm" type="button" onClick={clearOverride}>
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
              이 브라우저의 변경 사항은 서버 DB에 자동 저장됩니다. 다른 PC는 이 데이터를 내려받아
              보게 됩니다.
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

      <section className="card" style={{ marginTop: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <div>
            <div className="card-title" style={{ margin: 0 }}>
              서버 · 로컬 비교
            </div>
            <div className="card-sub">브랜드 {brandId}</div>
          </div>
          <button
            className="btn primary"
            type="button"
            onClick={handleHydrate}
            disabled={running || loading || !manifest || (manifest.totalRows || 0) === 0}
          >
            {running ? '불러오는 중…' : '서버에서 불러오기'}
          </button>
        </div>

        {loadError && (
          <div
            style={{
              border: '1px solid var(--negative)',
              borderRadius: 8,
              padding: '12px 14px',
              fontSize: 13,
              color: 'var(--negative)',
              marginBottom: 12,
            }}
          >
            서버에 연결하지 못했습니다 — {loadError}
            <div style={{ color: 'var(--text-3)', marginTop: 6, fontSize: 12 }}>
              운영 PC의 서버가 켜져 있는지, LAN 접속이 허용됐는지(RND_ALLOW_LAN) 확인해주세요.
            </div>
          </div>
        )}

        {running && (
          <div style={{ marginBottom: 12 }}>
            <div
              style={{
                height: 8,
                borderRadius: 999,
                background: 'var(--surface-2)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: 'var(--accent)',
                  transition: 'width .2s',
                }}
              />
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
              {progress?.storeName ? `${progress.storeName} · ` : ''}
              {formatNumber(doneRows)} / {formatNumber(plannedRows)}건
            </div>
          </div>
        )}

        {loading ? (
          <div style={{ color: 'var(--text-3)', fontSize: 13 }}>불러오는 중…</div>
        ) : rows.length === 0 ? (
          <div style={{ color: 'var(--text-3)', fontSize: 13 }}>
            서버에 저장된 데이터가 없습니다.
          </div>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <StatRow label="서버 총 행" value={formatNumber(manifest.totalRows)} />
              <StatRow label="스토어" value={formatNumber(rows.length)} />
              <StatRow label="무시된 중복" value={formatNumber(manifest.totalForkedRows || 0)} />
            </div>
            <div className="paper-table-scroll" style={{ overflowX: 'auto' }}>
              <table className="paper-table">
                <thead>
                  <tr>
                    <th>스토어</th>
                    <th style={{ width: 90, textAlign: 'right' }}>서버</th>
                    <th style={{ width: 90, textAlign: 'right' }}>이 PC</th>
                    <th style={{ width: 90, textAlign: 'right' }}>차이</th>
                    <th style={{ width: 90, textAlign: 'right' }}>무시된 중복</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => {
                    const diff = row.rows - row.localRows;
                    return (
                      <tr key={row.storeName}>
                        <td>
                          {row.storeName}
                          {row.shared && (
                            <span className="chip" style={{ marginLeft: 6, fontSize: 10 }}>
                              공용
                            </span>
                          )}
                        </td>
                        <td className="num" style={{ textAlign: 'right' }}>
                          {formatNumber(row.rows)}
                        </td>
                        <td className="num" style={{ textAlign: 'right' }}>
                          {formatNumber(row.localRows)}
                        </td>
                        <td
                          className="num"
                          style={{
                            textAlign: 'right',
                            color: diff === 0 ? 'var(--text-3)' : 'var(--accent-text)',
                          }}
                        >
                          {diff === 0 ? '—' : `${diff > 0 ? '+' : ''}${formatNumber(diff)}`}
                        </td>
                        <td
                          className="num"
                          style={{
                            textAlign: 'right',
                            color: row.forkedRows > 0 ? 'var(--negative)' : 'var(--text-3)',
                          }}
                        >
                          {row.forkedRows > 0 ? formatNumber(row.forkedRows) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {isAdmin && !forcedReadonly && !isReadonly && (manifest?.totalForkedRows || 0) > 0 && (
        <ConflictCard
          brandId={brandId}
          forkedTotal={manifest.totalForkedRows}
          disabled={running || loading}
          onResolved={refresh}
        />
      )}

      {isAdmin && !forcedReadonly && !isReadonly && <AuditLogCard />}

      {!forcedReadonly && !isReadonly && (
        <ServerRepushCard
          disabled={running || loading || guardState.blocked}
          onDone={async () => {
            setDeadLetters(getServerStoreSyncDeadLetters());
            await refresh();
          }}
        />
      )}

      {pendingCount > 0 && (
        <section
          className="card"
          style={{ marginTop: 16, borderColor: 'var(--warn)' }}
          role="status"
        >
          <div className="card-title" style={{ color: 'var(--warn)' }}>
            서버에 아직 보내지 못한 변경 {formatNumber(pendingCount)}건
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>
            이 브라우저에 보관돼 있어 창을 닫거나 PC를 다시 켜도 남습니다. 서버가 응답하면 자동으로
            보냅니다.
          </div>
        </section>
      )}

      {deadLetters.length > 0 && (
        <section
          className="card"
          style={{ marginTop: 16, borderColor: 'var(--negative)' }}
          data-testid="sync-dead-letters"
        >
          <div className="card-title" style={{ color: 'var(--negative)' }}>
            서버가 거절해 건너뛴 저장 {deadLetters.length}건
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5 }}>
            아래 항목은 로컬에는 저장됐지만 서버가 받지 않았습니다. 이 브라우저의 다른 저장은 계속
            서버로 전송됩니다. 반복되면 개발자에게 알려주세요.
          </div>
          <ul style={{ margin: '8px 0 0 16px', fontSize: 12, color: 'var(--text-3)' }}>
            {deadLetters.slice(-10).map((item, index) => (
              <li key={`${item.at}-${index}`}>
                {item.at.slice(0, 10)} {item.at.slice(11, 19)} (UTC) · {item.storeName}
                {item.recordKey != null ? `#${item.recordKey}` : ''} · {item.type} — {item.error}
              </li>
            ))}
          </ul>
          <button
            className="btn sm"
            type="button"
            style={{ marginTop: 10 }}
            onClick={() => {
              clearServerStoreSyncDeadLetters();
              setDeadLetters([]);
            }}
          >
            목록 지우기
          </button>
        </section>
      )}

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-title">마지막 불러오기</div>
        {journal ? (
          <div style={{ display: 'grid', gap: 6, fontSize: 13, marginTop: 8 }}>
            <StatRow label="시각" value={journal.finishedAt || '—'} />
            <StatRow label="브랜드" value={journal.brandId || '—'} />
            <StatRow label="적용 행" value={formatNumber(journal.totalRows || 0)} />
            <StatRow
              label="결과"
              value={journal.ok ? '성공' : `실패 ${journal.failed?.length || 0}건`}
            />
            {journal.failed?.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--negative)' }}>
                실패: {journal.failed.map(f => f.storeName).join(', ')}
              </div>
            )}
            {journal.skipped?.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                건너뜀: {journal.skipped.map(s => s.storeName).join(', ')}
              </div>
            )}
          </div>
        ) : (
          <div style={{ color: 'var(--text-3)', fontSize: 13, marginTop: 8 }}>
            아직 불러온 적이 없습니다.
          </div>
        )}
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="card-title">알아두기</div>
        <ul
          style={{
            margin: '8px 0 0',
            paddingLeft: 18,
            fontSize: 12,
            color: 'var(--text-3)',
            lineHeight: 1.8,
          }}
        >
          <li>
            불러오기는 이 PC의 로컬 데이터를 서버 내용으로 <b>덮어씁니다</b>.
          </li>
          <li>서버 데이터는 그 시점의 사본입니다. 최신 내용을 보려면 다시 불러와야 합니다.</li>
          <li>
            브랜드 목록과 화면 설정(테마·필터·출력 옵션 등)은 브라우저에만 저장되어 함께 내려오지
            않습니다. 이 PC에서 처음 보는 화면은 기본값으로 표시될 수 있습니다.
          </li>
          <li>
            &quot;무시된 중복&quot;은 과거에 여러 브라우저가 같은 항목을 각자 올려서 서버가 갈라
            놓은 행입니다. 불러올 때 제외됩니다.
          </li>
          <li>
            <b>사이트 로그인정보와 법인카드 내역서는 내려오지 않습니다.</b> 비밀번호·결제 내역이라
            네트워크로 내보내지 않으며, 운영 PC에서만 볼 수 있습니다.
          </li>
        </ul>
      </section>
    </main>
  );
}
