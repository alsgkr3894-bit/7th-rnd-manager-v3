'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAppJson } from '@/lib/session';
import { initDB } from '@/lib/db';
import { getSlowReadStats } from '@/lib/db/slow-read';
import { getServerStoreSyncStatus } from '@/lib/db/server-sync';
import { getSyncGuardState } from '@/lib/db/sync-guard';
import { classifyError } from '@/lib/ops/classify-error';
import { retryDelayFor } from '@/lib/ops/backoff';

export const REFRESH_MS = 30_000;

async function pingApp() {
  const started = performance.now();
  try {
    await fetchAppJson('/api/ping');
    return { ok: true, latencyMs: Math.round(performance.now() - started) };
  } catch {
    return { ok: false, latencyMs: null };
  }
}

async function probeBrowserStore() {
  const started = performance.now();
  try {
    const db = await initDB();
    await new Promise((resolve, reject) => {
      const name = db.objectStoreNames[0];
      const request = db.transaction(name, 'readonly').objectStore(name).count();
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
    });
    const openMs = Math.round(performance.now() - started);
    const estimate = await navigator.storage?.estimate?.().catch(() => null);
    const usagePercent =
      estimate?.quota > 0 ? Math.round((estimate.usage / estimate.quota) * 100) : null;
    const slow = getSlowReadStats();
    return {
      ok: true,
      openMs,
      usagePercent,
      slowReads: slow.reduce((sum, item) => sum + (item.count || 0), 0),
      slowest: slow.slice(0, 5),
    };
  } catch (error) {
    return { ok: false, error: classifyError(error) };
  }
}

/** 상태 화면용 — 30초마다 새로 확인하고, 서버가 계속 실패하면 간격을 5분까지 늘린다. */
export function useSystemStatus() {
  const [snapshot, setSnapshot] = useState({ online: undefined });
  const [loading, setLoading] = useState(true);
  const failuresRef = useRef(0);
  const timerRef = useRef(null);
  const aliveRef = useRef(true);

  const refresh = useCallback(async () => {
    clearTimeout(timerRef.current);
    setLoading(true);
    const [app, idb, server] = await Promise.all([
      pingApp(),
      probeBrowserStore(),
      fetchAppJson('/api/db/status').then(
        status => ({ status }),
        error => ({ statusError: classifyError(error) })
      ),
    ]);
    if (!aliveRef.current) return;
    failuresRef.current = server.status ? 0 : failuresRef.current + 1;
    setSnapshot({
      online: navigator.onLine,
      app,
      idb,
      status: server.status || null,
      statusError: server.statusError || null,
      sync: getServerStoreSyncStatus(),
      guard: getSyncGuardState(),
    });
    setLoading(false);
    const delay = failuresRef.current
      ? retryDelayFor(failuresRef.current, { base: REFRESH_MS })
      : REFRESH_MS;
    timerRef.current = setTimeout(() => {
      if (document.visibilityState === 'visible') void refresh();
      else timerRef.current = setTimeout(refresh, delay);
    }, delay);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void refresh();
    const onNetwork = () => setSnapshot(prev => ({ ...prev, online: navigator.onLine }));
    window.addEventListener('online', onNetwork);
    window.addEventListener('offline', onNetwork);
    return () => {
      aliveRef.current = false;
      clearTimeout(timerRef.current);
      window.removeEventListener('online', onNetwork);
      window.removeEventListener('offline', onNetwork);
    };
  }, [refresh]);

  return { snapshot, loading, refresh };
}
