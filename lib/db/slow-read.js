/**
 * lib/db/slow-read.js — 1초가 넘는 전체 조회를 저장소별로 모아 알린다.
 * 같은 경고가 콘솔을 덮지 않게 처음과 그 뒤 10회마다만 쓰고, 횟수와 가장 오래 걸린 시간을 함께 적는다.
 */
export const SLOW_READ_MS = 1000;
const REPEAT_EVERY = 10;
const stats = new Map();
const KEPT_LONG_TASKS = 200;
const longTasks = [];

function keepLongTasks(entries) {
  longTasks.push(...entries);
  longTasks.splice(0, longTasks.length - KEPT_LONG_TASKS);
}

function watchLongTasks() {
  if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) return null;
  const watcher = new PerformanceObserver(list => keepLongTasks(list.getEntries()));
  watcher.observe({ type: 'longtask' });
  return watcher;
}

const longTaskWatcher = watchLongTasks();

function busyMsBetween(from, to) {
  if (!longTaskWatcher) return null;
  keepLongTasks(longTaskWatcher.takeRecords());
  const busy = longTasks.reduce((sum, task) => {
    const overlap = Math.min(to, task.startTime + task.duration) - Math.max(from, task.startTime);
    return sum + Math.max(0, overlap);
  }, 0);
  return Math.round(busy);
}

export function noteReadDuration(storeName, startedAt, rows) {
  const endedAt = performance.now();
  const ms = Math.round(endedAt - startedAt);
  if (!(ms > SLOW_READ_MS)) return;
  const screen = globalThis.location?.pathname ?? null;
  const busyMs = busyMsBetween(startedAt, endedAt);
  const entry = stats.get(storeName) || { count: 0, maxMs: 0 };
  entry.count += 1;
  if (ms >= entry.maxMs) Object.assign(entry, { maxMs: ms, screen, busyMs });
  stats.set(storeName, entry);
  if (entry.count !== 1 && entry.count % REPEAT_EVERY !== 0) return;
  const total = entry.count > 1 ? ` (누적 ${entry.count}회, 최대 ${entry.maxMs}ms)` : '';
  const busy = busyMs == null ? '알 수 없음' : `${busyMs}ms`;
  console.warn(
    `[DB] getAll('${storeName}') ${ms}ms — 데이터 ${rows}건 · 화면 ${screen} · 화면 바쁨 ${busy}${total}`
  );
}

export function getSlowReadStats() {
  return [...stats].map(([storeName, entry]) => ({ storeName, ...entry }));
}
