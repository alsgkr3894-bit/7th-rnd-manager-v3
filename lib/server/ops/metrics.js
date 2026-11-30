/**
 * lib/server/ops/metrics.js — API 응답 시간·이벤트 루프 지연·메모리 (메모리 보관)
 *
 * 경로 이름과 걸린 시간·상태 코드 묶음만 센다. 요청 내용·주소 인자는 받지 않는다.
 * next dev는 경로마다 모듈을 따로 만들 수 있어 저장소는 globalThis에 하나만 둔다.
 */
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

const KEY = Symbol.for('rnd.ops.metrics');
export const MAX_SAMPLES_PER_ROUTE = 500;

function store() {
  if (!globalThis[KEY]) globalThis[KEY] = { routes: new Map(), loop: null };
  return globalThis[KEY];
}

export function recordApiTiming(route, ms, status) {
  const { routes } = store();
  let entry = routes.get(route);
  if (!entry) {
    entry = { durations: [], count: 0, clientErrors: 0, serverErrors: 0 };
    routes.set(route, entry);
  }
  entry.count += 1;
  if (status >= 500) entry.serverErrors += 1;
  else if (status >= 400) entry.clientErrors += 1;
  entry.durations.push(ms);
  if (entry.durations.length > MAX_SAMPLES_PER_ROUTE) entry.durations.shift();
}

export function percentile(values, ratio) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1));
  return Math.round(sorted[index] * 10) / 10;
}

/** 핸들러 실행 시간을 재고 응답 상태를 센다. 던진 오류는 500으로 세고 그대로 던진다. */
export async function measureApi(route, handler) {
  const started = performance.now();
  let status = 500;
  try {
    const response = await handler();
    status = response?.status ?? 200;
    return response;
  } finally {
    recordApiTiming(route, performance.now() - started, status);
  }
}

export function startEventLoopMonitor() {
  const state = store();
  if (state.loop) return;
  state.loop = monitorEventLoopDelay({ resolution: 20 });
  state.loop.enable();
}

function eventLoopP95Ms() {
  const { loop } = store();
  if (!loop || !loop.count) return null;
  // 히스토그램은 나노초, 측정 간격(20ms)만큼을 뺀 값이 지연이다
  return Math.max(0, Math.round((loop.percentile(95) / 1e6 - 20) * 10) / 10);
}

export function readServerMetrics() {
  const memory = process.memoryUsage();
  const toMb = bytes => Math.round(bytes / 1024 / 1024);
  const routes = [...store().routes].map(([route, entry]) => ({
    route,
    count: entry.count,
    clientErrors: entry.clientErrors,
    serverErrors: entry.serverErrors,
    p50Ms: percentile(entry.durations, 0.5),
    p95Ms: percentile(entry.durations, 0.95),
  }));
  return {
    uptimeSec: Math.round(process.uptime()),
    memory: { rssMb: toMb(memory.rss), heapUsedMb: toMb(memory.heapUsed) },
    eventLoopP95Ms: eventLoopP95Ms(),
    routes: routes.sort((a, b) => b.count - a.count),
  };
}

export function resetServerMetrics() {
  const state = store();
  state.routes.clear();
  state.loop?.disable();
  state.loop = null;
}
