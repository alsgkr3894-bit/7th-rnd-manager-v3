'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { showToast } from '@/components/Toast';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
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
import { SyncModeCard } from './_SyncModeCard';
import { SyncCompareCard } from './_SyncCompareCard';
import { DeadLettersCard, PendingChangesCard } from './_UnsentCards';
import { LastHydrateCard, SyncNotesCard } from './_SyncInfoCards';

export default function ServerSyncPage() {
  const { isAdmin, ready: roleReady } = useCurrentRole();
  const { showConfirm, confirmElement } = useConfirmDialog();
  const [mode, setMode] = useState(SYNC_MODE.AUTHORITATIVE);
  const [overridden, setOverridden] = useState(false);
  const [brandId, setBrandId] = useState('main');
  const [manifest, setManifest] = useState(null);
  const [localStats, setLocalStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [running, setRunning] = useState(false);
  const hydrateLockRef = useRef(false);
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

  async function toggleOverride() {
    const next = isReadonly ? SYNC_MODE.AUTHORITATIVE : SYNC_MODE.READONLY;
    // 읽기 전용을 운영 PC로 바꾸면 이 브라우저의 쓰기가 서버를 덮어쓴다 — 관리자만, 확인 후에만
    if (next === SYNC_MODE.AUTHORITATIVE) {
      if (!roleReady || !isAdmin) {
        showToast('관리자만 운영 PC로 지정할 수 있습니다', 'error');
        return;
      }
      const ok = await showConfirm({
        title: '동기화',
        confirmLabel: '진행',
        danger: true,
        message:
          '이 PC를 운영 PC(쓰기 가능)로 지정합니다.\n이 브라우저에서 저장한 내용이 서버 데이터를 덮어씁니다.\n\n운영 PC가 아닌 곳에서는 지정하지 마세요. 진행할까요?',
      });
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
    if (running || hydrateLockRef.current) return;
    hydrateLockRef.current = true;
    try {
      await runHydrate();
    } finally {
      hydrateLockRef.current = false;
    }
  }

  async function runHydrate() {
    // 운영 PC에서 실행하면 서버의 낡은 상태로 로컬 원본을 덮어쓸 수 있다.
    if (!isReadonly) {
      const unsent = await sendPendingChanges();
      const ok = await showConfirm({
        title: '동기화',
        confirmLabel: '진행',
        danger: true,
        message:
          '이 PC는 운영 PC(쓰기 동기화 켜짐)로 판정됐습니다.\n' +
          '서버에서 불러오면 이 PC의 로컬 데이터가 서버 내용으로 덮어써집니다.\n\n' +
          (unsent > 0
            ? `서버에 아직 보내지 못한 변경이 ${formatNumber(unsent)}건 있습니다. 불러오면 이 변경은 사라집니다.\n\n`
            : '') +
          '정말 진행할까요?',
      });
      if (!ok) return;
      if (unsent > 0) await discardPendingServerStoreSync(brandId);
    } else {
      const ok = await showConfirm({
        title: '동기화',
        confirmLabel: '진행',
        danger: true,
        message:
          '서버 데이터로 이 PC의 로컬 데이터를 덮어씁니다.\n이 PC에서 따로 입력한 내용은 사라집니다.\n\n진행할까요?',
      });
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
      // 일부 저장소가 실패하면 그 저장소는 일부만 남아 있으니 가드를 유지한다(재전송 시 서버 행 삭제 방지)
      if (result.ok) clearSyncGuard();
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

      <SyncModeCard
        mode={mode}
        isReadonly={isReadonly}
        forcedReadonly={forcedReadonly}
        overridden={overridden}
        guardState={guardState}
        onToggleOverride={toggleOverride}
        onClearOverride={clearOverride}
      />

      <SyncCompareCard
        brandId={brandId}
        manifest={manifest}
        rows={rows}
        loading={loading}
        loadError={loadError}
        running={running}
        progress={progress}
        onHydrate={handleHydrate}
      />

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

      {pendingCount > 0 && <PendingChangesCard pendingCount={pendingCount} />}

      {deadLetters.length > 0 && (
        <DeadLettersCard
          deadLetters={deadLetters}
          onClear={() => {
            clearServerStoreSyncDeadLetters();
            setDeadLetters([]);
          }}
        />
      )}

      <LastHydrateCard journal={journal} />

      <SyncNotesCard />
      {confirmElement}
    </main>
  );
}
