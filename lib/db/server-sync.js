import { getActiveBrandId } from '@/lib/active-brand';
import { fetchAppJson } from '@/lib/session';

import { LAN_EXCLUDED_STORE_NAMES } from '@/lib/server/sensitive-stores';
import { classifyError } from '@/lib/ops/classify-error';
import { retryDelayFor } from '@/lib/ops/backoff';
import { VIEWER_FORBIDDEN_MESSAGE } from '@/lib/auth/viewer-forbidden';

import { SHARED_STORE_NAMES } from './module-stores';
import { isAuthoritativeClient } from './sync-mode';
import {
  ensureSyncGuardEvaluated,
  getSyncGuardBrandId,
  isSyncGuardBlocked,
  isSyncGuardPending,
  noteSyncGuardHeld,
} from './sync-guard';
import { getSyncOutbox } from './sync-outbox';
import { assertStoreRecordFormat } from './store-schemas';

const FLUSH_DELAY_MS = 150;
const MAX_BATCH_SIZE = 100;
// 한 요청의 본문 상한(바이트). 사진이 든 저장은 몇 건만 모여도 커져, 서버가 원본·문자열·객체를 동시에
// 들고 있게 된다. 이보다 큰 작업 하나는 혼자 보낸다(서버의 작업 1건 상한은 16MB).
export const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const CLIENT_ID_KEY = 'v3:server-store-sync-client-id';
const WRITE_VERSION_KEY = 'v3:server-store-sync-version';
const NON_ID_KEY_PATHS = {
  settings: 'key',
  migration_flags: 'flag',
};

let queue = [];
// 서버 덮어쓰기 가드의 평가가 끝나기 전에 들어온 작업 — 평가 결과가 나올 때까지 큐에도 서버에도 넣지 않는다
let pendingOperations = [];
let releasingPending = false;
let flushTimer = null;
let flushPromise = null;
let disabledUntil = 0;
// 연속 실패 횟수 — 실패가 이어지면 재시도 간격을 30초에서 5분까지 늘린다(lib/ops/backoff.js)
let consecutiveFailures = 0;
let lastSuccessAt = null;
let lastFailureAt = null;
let lastFailureCode = null;
let hasWarned = false;
let unloadFlushInstalled = false;
// 서버가 영구 거절(4xx)한 작업. 큐 앞에 그대로 되돌리면 그 뒤의 모든 저장이 영원히 막히는
// "독약 알약"이 되므로 여기로 빼내고 나머지는 계속 흘려보낸다. 설정 화면에서 보여준다.
let deadLetters = [];
let deadLetterTotal = 0;
const MAX_DEAD_LETTERS = 200;
// 보관함 쓰기는 순서대로(추가가 끝난 뒤에 삭제) 이어 붙인다.
let outboxChain = Promise.resolve();
let outboxBatch = [];
let restorePromise = null;
let restored = false;
let operationSeq = 0;
let hasWarnedOutbox = false;
let lastWriteVersion = 0;
// 앱 DB에는 저장됐지만 아직 보관함에 옮겨 적지 못한 작업 수
let unsavedCount = 0;

function outboxTask(task) {
  outboxChain = outboxChain
    .then(() => task(getSyncOutbox()))
    .catch(error => {
      // 보관에 실패해도(저장 공간 부족 등) 이번 화면의 메모리 큐로는 계속 보낸다
      if (hasWarnedOutbox) return;
      hasWarnedOutbox = true;
      console.warn('[DB sync] 미전송 작업 보관 실패:', error?.message || String(error));
      import('@/components/Toast').then(({ showToast }) =>
        showToast(
          '서버에 아직 못 보낸 작업을 이 PC에 보관하지 못했어요(저장 공간 부족 등). 서버 연결을 확인하고, 보내기가 끝나기 전에는 창을 닫지 마세요.',
          'warn',
          15000
        )
      );
    });
  return outboxChain;
}

// 같은 작업 묶음(한 트랜잭션의 저장들)은 한 번에 보관한다
function keepInOutbox(operation) {
  if (!operation.opId) return;
  operationSeq += 1;
  unsavedCount += 1;
  installUnloadFlush();
  outboxBatch.push({ opId: operation.opId, queuedAt: Date.now(), seq: operationSeq, operation });
  if (outboxBatch.length > 1) return;
  outboxTask(async outbox => {
    const entries = outboxBatch.splice(0, outboxBatch.length);
    try {
      if (entries.length > 0) await outbox.add(entries);
    } finally {
      unsavedCount -= entries.length;
    }
  });
}

function dropFromOutbox(operations) {
  const opIds = operations.map(operation => operation.opId).filter(Boolean);
  if (opIds.length > 0) outboxTask(outbox => outbox.remove(opIds));
}

function discardHeld(operations) {
  dropFromOutbox(operations);
  for (let i = 0; i < operations.length; i += 1) noteSyncGuardHeld();
}

function touchesBrand(operation, brandId) {
  return (
    String(operation?.brandId || 'main') === String(brandId || 'main') ||
    SHARED_STORE_NAMES.has(operation?.storeName)
  );
}

function discardGuardedFromQueue() {
  const brandId = getSyncGuardBrandId();
  const held = queue.filter(operation => touchesBrand(operation, brandId));
  if (held.length === 0) return;
  queue = queue.filter(operation => !touchesBrand(operation, brandId));
  discardHeld(held);
}

/**
 * 지난번에 서버가 확인하지 못한 작업을 큐 앞에 되살린다. 첫 전송보다 반드시 먼저 끝나야
 * 오래된 값이 새 값을 뒤늦게 덮지 않는다.
 */
export function resumeServerStoreSync() {
  if (restored || !isBrowserSyncAvailable()) return Promise.resolve();
  if (!restorePromise) {
    restorePromise = restoreFromOutbox().finally(() => {
      restorePromise = null;
    });
  }
  return restorePromise;
}

async function restoreFromOutbox() {
  let entries = [];
  let letters = [];
  try {
    const outbox = getSyncOutbox();
    await outboxChain;
    [entries, letters] = await Promise.all([outbox.list(), outbox.listDeadLetters()]);
  } catch (error) {
    console.warn('[DB sync] 미전송 작업 읽기 실패:', error?.message || String(error));
    return;
  }
  deadLetters = [...letters, ...deadLetters].slice(-MAX_DEAD_LETTERS);
  const inMemory = new Set([...queue, ...pendingOperations].map(operation => operation.opId));
  let left = entries.map(entry => entry.operation).filter(op => !inMemory.has(op.opId));
  if (left.length > 0) {
    if (isSyncGuardPending()) await ensureSyncGuardEvaluated();
    if (isSyncGuardBlocked()) {
      const brandId = getSyncGuardBrandId();
      discardHeld(left.filter(op => touchesBrand(op, brandId)));
      left = left.filter(op => !touchesBrand(op, brandId));
    }
    if (left.length > 0) {
      installUnloadFlush();
      queue = [...left, ...queue];
    }
  }
  restored = true;
  scheduleFlush();
}

// 로그인 만료(401)·접근 거부(403)·시간 초과·요청 과다는 상황이 바뀌면 받아 준다 — 버리지 않고 다시 보낸다
const RETRYABLE_STATUSES = new Set([401, 403, 408, 409, 425, 429]);

function isPermanentRejection(error) {
  if (Number(error?.status) === 403 && error?.message === VIEWER_FORBIDDEN_MESSAGE) return true;
  const status = Number(error?.status);
  if (!Number.isFinite(status) || status < 400 || status >= 500) return false;
  return !RETRYABLE_STATUSES.has(status);
}

function parkDeadLetter(operation, error) {
  const letter = {
    at: new Date().toISOString(),
    type: operation.type,
    storeName: operation.storeName,
    recordKey: operation.recordKey ?? null,
    error: error?.message || String(error),
  };
  deadLetters.push(letter);
  deadLetterTotal += 1;
  outboxTask(outbox => outbox.addDeadLetter(letter));
  dropFromOutbox([operation]);
  if (deadLetters.length > MAX_DEAD_LETTERS) deadLetters = deadLetters.slice(-MAX_DEAD_LETTERS);
  console.warn(
    `[DB sync] 서버가 거절한 작업을 건너뜁니다: ${operation.type} ${operation.storeName}` +
      `${operation.recordKey != null ? `#${operation.recordKey}` : ''} — ${error?.message || error}`
  );
}

/** 서버가 영구 거절해 건너뛴 작업 목록(진단용, 브라우저에 보관). */
export function getServerStoreSyncDeadLetters() {
  return [...deadLetters];
}

export function getServerStoreSyncDeadLetterTotal() {
  return deadLetterTotal;
}

export function clearServerStoreSyncDeadLetters() {
  deadLetters = [];
  outboxTask(outbox => outbox.clearDeadLetters());
}

const requestBodyOf = serialized => `{"operations":[${serialized.join(',')}]}`;

// 서버가 응답 없이 멈추면 전송이 끝나지 않아 재시도도 돌지 않는다 — 시간을 넘기면 실패로 보고 다시 보낸다
const POST_TIMEOUT_MS = 60_000;

function postBody(body) {
  return fetchAppJson('/api/db/store-rows', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(POST_TIMEOUT_MS),
  });
}

const postOperations = operations =>
  postBody(requestBodyOf(operations.map(o => JSON.stringify(o))));

/** 문자열이 UTF-8로 차지하는 바이트 수(복사본을 만들지 않고 센다). */
export function utf8Bytes(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code < 0xdc00) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** 큐 앞에서 건수·바이트 상한까지 꺼낸다. 첫 작업은 상한보다 커도 꺼낸다. */
function takeNextBatch() {
  const serialized = [];
  let bytes = 0;
  for (const operation of queue) {
    if (serialized.length >= MAX_BATCH_SIZE) break;
    const text = JSON.stringify(operation);
    const size = utf8Bytes(text) + 1;
    if (serialized.length > 0 && bytes + size > MAX_BATCH_BYTES) break;
    serialized.push(text);
    bytes += size;
  }
  return { operations: queue.splice(0, serialized.length), body: requestBodyOf(serialized) };
}

// 배치가 4xx로 거절되면 어느 작업이 문제인지 모르므로 하나씩 다시 보내 문제 작업만 격리한다.
// 일시 장애(5xx/네트워크)는 여기서 다루지 않고 호출부가 배치를 되돌려 재시도한다.
async function isolateRejectedOperations(operations) {
  for (const operation of operations) {
    try {
      noteStaleResult(await postOperations([operation]));
      dropFromOutbox([operation]);
    } catch (error) {
      if (isPermanentRejection(error)) {
        parkDeadLetter(operation, error);
        continue;
      }
      throw error;
    }
  }
}

function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isBrowserSyncAvailable() {
  if (typeof window === 'undefined') return false;
  if (window.__RND_DISABLE_SERVER_STORE_SYNC__ === true) return false;
  // 뷰어(LAN) 브라우저는 서버로 아무것도 밀어 올리지 않는다. enqueue()에서 막으므로
  // installUnloadFlush()도 호출되지 않아 pagehide sendBeacon 경로까지 함께 닫힌다.
  if (!isAuthoritativeClient()) return false;
  return true;
}

function isEnabled() {
  return isBrowserSyncAvailable() && Date.now() >= disabledUntil;
}

export function keyPathForStore(storeName) {
  return NON_ID_KEY_PATHS[storeName] || 'id';
}

function makeRandomId() {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function makeClientId() {
  return `browser:${makeRandomId()}`;
}

function getClientId() {
  if (typeof localStorage === 'undefined') return '';
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing) return existing;
    const next = makeClientId();
    localStorage.setItem(CLIENT_ID_KEY, next);
    return next;
  } catch (error) {
    console.warn('[DB sync] client id unavailable:', error?.message || String(error));
    return '';
  }
}

function brandIdForStore(storeName, explicitBrandId) {
  if (SHARED_STORE_NAMES.has(storeName)) return 'main';
  if (explicitBrandId != null && explicitBrandId !== '') return explicitBrandId;
  return getActiveBrandId();
}

function recordWithResolvedKey(storeName, data, key) {
  if (!isPlainRecord(data)) return data;
  const keyPath = keyPathForStore(storeName);
  if (!keyPath || data[keyPath] != null || key == null) return data;
  return { ...data, [keyPath]: key };
}

function recordKeyFrom(key, data, storeName) {
  if (key != null) return String(key);
  const keyPath = keyPathForStore(storeName);
  if (isPlainRecord(data) && data[keyPath] != null) return String(data[keyPath]);
  if (isPlainRecord(data) && data.id != null) return String(data.id);
  return '';
}

function scheduleFlush() {
  if (flushTimer || flushPromise || !isEnabled()) return;
  // 잠깐 기다리는 것은 저장을 모으기 위해서다. 한 묶음이 꽉 찰 만큼 밀려 있으면 바로 보낸다 —
  // 대량 업로드에서 묶음마다 쉬면 전송 시간이 쉬는 시간으로 채워진다.
  const delay = queue.length >= MAX_BATCH_SIZE ? 0 : FLUSH_DELAY_MS;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushServerStoreSyncQueue();
  }, delay);
}

function scheduleRetryFlush() {
  if (flushTimer || flushPromise || queue.length === 0) return;
  const delay = Math.max(disabledUntil - Date.now(), FLUSH_DELAY_MS);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushServerStoreSyncQueue();
  }, delay);
}

// 페이지 언로드/브랜드 전환 직전의 잔여 큐를 sendBeacon으로 최대한 서버에 전달한다.
// 디바운스(150ms)·재시도 대기(30s) 구간에 탭이 닫히면 메모리 큐가 통째로 유실되던 문제를 완화.
// sendBeacon은 한 번에 약 64KB까지만 받는다 — 사진이 든 노트나 복원 배치처럼 큰 큐를 통째로 보내면
// 브라우저가 거절해 전부 유실됐다. 그 아래 크기로 쪼개 여러 번 보낸다.
export const BEACON_CHUNK_BYTES = 56 * 1024;

export function splitOperationsForBeacon(operations, maxBytes = BEACON_CHUNK_BYTES) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const operation of operations) {
    const bytes = JSON.stringify(operation).length + 1;
    if (current.length > 0 && size + bytes > maxBytes) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(operation);
    size += bytes;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function flushViaBeacon() {
  // 전송 중이거나 지난 작업을 되살리기 전이면 보내지 않는다 — 순서가 뒤바뀔 수 있다. 남은 작업은
  // 보관함에 있어 다음에 열 때 전송된다.
  if (queue.length === 0 || flushPromise || restorePromise) return;
  // 막힌 브라우저는 페이지를 닫을 때도 서버로 보내지 않는다
  if (isSyncGuardBlocked()) {
    discardGuardedFromQueue();
    if (queue.length === 0) return;
  }
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') return;
  // 여러 beacon은 도착 순서가 보장되지 않아 가장 오래된 한 묶음만 보낸다. 큐에서 빼지 않는다 —
  // 도착했는지 알 수 없고, 다시 보내도 서버가 작업 ID로 한 번만 적용한다.
  const [first] = splitOperationsForBeacon(queue.slice(0, MAX_BATCH_SIZE));
  try {
    const blob = new Blob([JSON.stringify({ operations: first })], { type: 'application/json' });
    navigator.sendBeacon('/api/db/store-rows', blob);
  } catch (error) {
    console.warn('[DB sync] beacon 전송 실패:', error?.message || String(error));
  }
}

function installUnloadFlush() {
  if (unloadFlushInstalled || typeof window === 'undefined') return;
  unloadFlushInstalled = true;
  window.addEventListener('pagehide', () => flushViaBeacon());
  window.addEventListener('beforeunload', event => {
    // 대량 복원처럼 옮겨 적는 데 시간이 걸릴 때 닫으면 그 묶음이 서버에 가지 않는다 — 브라우저가 묻게 한다
    if (unsavedCount > 0) {
      event?.preventDefault?.();
      if (event) event.returnValue = '';
      return;
    }
    flushViaBeacon();
  });
}

function readStoredWriteVersion() {
  if (typeof localStorage === 'undefined') return 0;
  try {
    return Number(localStorage.getItem(WRITE_VERSION_KEY)) || 0;
  } catch (error) {
    console.warn('[DB sync] 저장 순번 읽기 실패:', error?.message || String(error));
    return 0;
  }
}

function storeWriteVersion(version) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WRITE_VERSION_KEY, String(version));
  } catch (error) {
    console.warn('[DB sync] 저장 순번 기록 실패:', error?.message || String(error));
  }
}

export function nextWriteVersion() {
  const version = Math.max(Date.now(), lastWriteVersion + 1, readStoredWriteVersion() + 1);
  lastWriteVersion = version;
  storeWriteVersion(version);
  return version;
}

function withOpId(operation, options = {}) {
  const stamped = { ...operation, version: nextWriteVersion() };
  return options.persist === false ? stamped : { ...stamped, opId: makeRandomId() };
}

const sameRecordKey = operation =>
  operation.type === 'clear'
    ? null
    : JSON.stringify([
        operation.clientId || '',
        operation.brandId,
        operation.storeName,
        operation.recordKey,
      ]);

function supersedeQueued(keys) {
  if (keys.size === 0) return;
  const replaced = [];
  const keep = list =>
    list.filter(queued => {
      if (!keys.has(sameRecordKey(queued))) return true;
      replaced.push(queued);
      return false;
    });
  queue = keep(queue);
  pendingOperations.splice(0, pendingOperations.length, ...keep(pendingOperations));
  if (replaced.length > 0) dropFromOutbox(replaced);
}

// 트랜잭션 하나의 작업 묶음을 모으는 중이면 여기에 쌓았다가 한 번에 넣는다.
// 작업마다 큐 전체를 훑으면 3만 행 업로드(교체 시 6만 작업)에서 화면이 수 분간 멈췄다.
let collecting = null;

function enqueue(operation) {
  if (collecting) {
    collecting.push(operation);
    return;
  }
  enqueueAll([operation]);
}

function enqueueAll(operations) {
  if (!isBrowserSyncAvailable()) return;
  // 로그인정보·법인카드는 서버가 어차피 'Unknown storeName'으로 거절한다(lib/server/store-row-sync.js).
  // 큐에 넣으면 저장할 때마다 400 → dead letter로 쌓여 /settings/sync 경고만 늘어난다.
  // 브라우저 IndexedDB 저장은 이미 끝났고, 서버 사본을 만들지 않는 것이 이 store들의 정책이다.
  const sendable = operations.filter(
    operation => !LAN_EXCLUDED_STORE_NAMES.has(operation?.storeName)
  );
  if (sendable.length === 0) return;
  // 로컬이 비어 있는데 서버엔 데이터가 있는 authoritative 브라우저 — 서버 행을 id
  // 충돌로 덮어쓸 위험이 있어 "서버에서 불러오기" 전까지 푸시를 보류한다(lib/db/
  // sync-guard.js). 로컬 IndexedDB 쓰기는 이미 끝난 뒤라 화면 동작은 그대로다.
  if (isSyncGuardBlocked()) {
    for (let i = 0; i < sendable.length; i += 1) noteSyncGuardHeld();
    return;
  }
  // 같은 행의 작업은 마지막 것만 남긴다(하나씩 넣을 때 앞의 것을 지우던 것과 같은 결과).
  const lastIndex = new Map();
  sendable.forEach((operation, index) => {
    const key = sameRecordKey(operation);
    if (key) lastIndex.set(key, index);
  });
  const batch = sendable.filter((operation, index) => {
    const key = sameRecordKey(operation);
    return !key || lastIndex.get(key) === index;
  });
  supersedeQueued(new Set(lastIndex.keys()));
  // 아직 서버를 덮어써도 되는 브라우저인지 모른다 — 평가가 끝날 때까지 들고 있다가 결과에 따라 보낸다.
  // (새 브라우저에서 화면이 뜨자마자 기본 목록 시드가 서버 행을 덮어쓰려던 문제의 핵심 수정)
  const pending = isSyncGuardPending();
  for (const operation of batch) {
    keepInOutbox(operation);
    if (pending) holdUntilGuardEvaluated(operation);
    else acceptOperation(operation);
  }
}

function acceptOperation(operation) {
  installUnloadFlush();
  queue.push(operation);
  if (isEnabled()) scheduleFlush();
  else scheduleRetryFlush();
}

// 평가가 끝난 뒤 들고 있던 작업을 처리한다 — 막힌 브라우저면 버리고(로컬에는 이미 반영됨), 아니면 큐에 넣는다.
// 여러 곳에서 불러도 안전하다(처리하고 나면 비어 있다).
function releasePendingOperations() {
  const held = pendingOperations.splice(0, pendingOperations.length);
  if (held.length === 0) return;
  if (isSyncGuardBlocked()) {
    discardHeld(held);
    return;
  }
  for (const operation of held) acceptOperation(operation);
}

function holdUntilGuardEvaluated(operation) {
  pendingOperations.push(operation);
  if (releasingPending) return;
  releasingPending = true;
  // ensureSyncGuardEvaluated는 내부에서 모든 오류를 처리해 거절되지 않는다
  ensureSyncGuardEvaluated().finally(() => {
    releasingPending = false;
    releasePendingOperations();
  });
}

// clientId를 비우면 서버에서 sourceId=null이 되어, 같은 recordKey를 `__client:<hash>` 로
// 분기시키지 않고 그대로 덮어쓰며 삭제도 전역 적용된다(lib/server/store-row-sync.js 참고).
// 운영 PC가 단일 진실 공급원인 구조에서는 이 authoritative 동작이 맞다.
function clientIdForOptions(options = {}) {
  if (options.includeClientId === false) return '';
  if (isAuthoritativeClient()) return '';
  return getClientId();
}

export function queueStoreRowUpsert(storeName, key, data, options = {}) {
  if (!isPlainRecord(data)) return;
  const resolvedData = recordWithResolvedKey(storeName, data, key);
  const recordKey = recordKeyFrom(key, resolvedData, storeName);
  if (!recordKey) return;

  enqueue(
    withOpId(
      {
        type: 'upsert',
        clientId: clientIdForOptions(options),
        brandId: brandIdForStore(storeName, options.brandId),
        storeName,
        recordKey,
        legacyNumericId: Number.isInteger(resolvedData.id) ? resolvedData.id : null,
        data: resolvedData,
      },
      options
    )
  );
}

export function queueStoreRowDelete(storeName, key, options = {}) {
  const recordKey = recordKeyFrom(key, null, storeName);
  if (!recordKey) return;
  enqueue(
    withOpId(
      {
        type: 'delete',
        clientId: clientIdForOptions(options),
        brandId: brandIdForStore(storeName, options.brandId),
        storeName,
        recordKey,
      },
      options
    )
  );
}

export function queueStoreClear(storeName, options = {}) {
  enqueue(
    withOpId(
      {
        type: 'clear',
        clientId: clientIdForOptions(options),
        brandId: brandIdForStore(storeName, options.brandId),
        storeName,
      },
      options
    )
  );
}

export function captureStoreRequest(captures, type, storeName, request, dataOrKey) {
  const capture = () => {
    if (type === 'upsert') {
      captures.push({
        type,
        storeName,
        key: request?.result,
        data: dataOrKey,
      });
      return;
    }
    if (type === 'delete') {
      captures.push({ type, storeName, key: dataOrKey });
      return;
    }
    captures.push({ type, storeName });
  };

  if (request && typeof request.addEventListener === 'function') {
    request.addEventListener('success', capture, { once: true });
  } else {
    capture();
  }

  return request;
}

export function queueCapturedStoreSync(captures, options = {}) {
  const operations = [];
  collecting = operations;
  try {
    for (const capture of captures) {
      if (capture.type === 'upsert') {
        queueStoreRowUpsert(capture.storeName, capture.key, capture.data, options);
      } else if (capture.type === 'delete') {
        queueStoreRowDelete(capture.storeName, capture.key, options);
      } else if (capture.type === 'clear') {
        queueStoreClear(capture.storeName, options);
      }
    }
  } finally {
    collecting = null;
  }
  enqueueAll(operations);
}

export function wrapObjectStoreForServerSync(storeName, store, captures, options = {}) {
  return new Proxy(store, {
    get(target, prop) {
      if (prop === 'put' || prop === 'add') {
        return data => {
          // 트랜잭션 안에서 던지면 호출한 쪽(runTransaction)이 트랜잭션을 되돌린다.
          // 백업 복원은 켜지 않는다 — 형식이 어긋난 옛 백업도 되살릴 수 있어야 한다.
          if (options.checkFormat) assertStoreRecordFormat(storeName, data);
          return captureStoreRequest(captures, 'upsert', storeName, target[prop](data), data);
        };
      }
      if (prop === 'delete') {
        return key => captureStoreRequest(captures, 'delete', storeName, target.delete(key), key);
      }
      if (prop === 'clear') {
        return () => captureStoreRequest(captures, 'clear', storeName, target.clear());
      }

      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function wrapTransactionForServerSync(tx, captures, options = {}) {
  const stores = new Map();
  return new Proxy(tx, {
    get(target, prop) {
      if (prop === 'objectStore') {
        return storeName => {
          if (!stores.has(storeName)) {
            stores.set(
              storeName,
              wrapObjectStoreForServerSync(
                storeName,
                target.objectStore(storeName),
                captures,
                options
              )
            );
          }
          return stores.get(storeName);
        };
      }

      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function noteStaleResult(result) {
  const count = Number(result?.stale) || 0;
  if (count <= 0) return;
  console.warn(`[DB sync] 서버의 최신 데이터보다 오래된 저장 ${count}건을 덮어쓰지 않았습니다.`);
  import('@/components/Toast').then(({ showToast }) =>
    showToast(
      `다른 창이나 늦게 전송된 저장 ${count}건이 서버의 최신 데이터보다 오래되어 덮어쓰지 않았습니다. 설정 › 동기화의 충돌 목록에서 확인해 주세요.`,
      'warn',
      15000
    )
  );
}

function noteSendSuccess() {
  consecutiveFailures = 0;
  lastSuccessAt = new Date().toISOString();
  lastFailureCode = null;
}

async function sendNextBatch() {
  await resumeServerStoreSync();
  if (queue.length === 0) return null;
  // 큐에 들어간 뒤에 막힘으로 바뀌었을 수 있다(예: 가드가 다시 평가됨) — 보내기 직전에 한 번 더 확인한다
  if (isSyncGuardBlocked()) {
    discardGuardedFromQueue();
    if (queue.length === 0) return null;
  }

  const { operations, body } = takeNextBatch();
  try {
    // 보내기 전에 보관을 끝낸다 — 응답을 받기 전에 꺼져도 다시 보낼 수 있다
    await outboxChain;
    const result = await postBody(body);
    dropFromOutbox(operations);
    noteStaleResult(result);
    noteSendSuccess();
    return result;
  } catch (error) {
    let failure = error;
    // 4xx = 서버가 이 배치 안의 무언가를 영구 거절. 통째로 되돌려 재시도하면 그 뒤의 모든
    // 저장이 영원히 막히므로(실제로 수개월치 저장이 서버에 못 간 원인), 문제 작업만 격리한다.
    if (isPermanentRejection(error)) {
      try {
        await isolateRejectedOperations(operations);
        noteSendSuccess();
        return { ok: true, isolated: true };
      } catch (retryError) {
        failure = retryError;
      }
    }
    queue = [...operations, ...queue];
    consecutiveFailures += 1;
    lastFailureAt = new Date().toISOString();
    lastFailureCode = classifyError(failure).code;
    disabledUntil = Date.now() + retryDelayFor(consecutiveFailures);
    if (!hasWarned) {
      hasWarned = true;
      console.warn('[DB sync] server store sync failed:', failure?.message || String(failure));
    }
    return { ok: false, error: failure };
  }
}

export async function flushServerStoreSyncQueue() {
  if (flushPromise) return flushPromise;
  if (!isEnabled()) return null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  flushPromise = sendNextBatch().finally(() => {
    flushPromise = null;
    if (queue.length > 0) {
      if (isEnabled()) scheduleFlush();
      else scheduleRetryFlush();
    }
  });

  return flushPromise;
}

export async function drainServerStoreSyncQueue() {
  await resumeServerStoreSync();
  // 가드 평가를 기다리며 들고 있는 작업도 보낼 수 있는지 정해진 뒤에 비운다
  if (pendingOperations.length > 0) {
    await ensureSyncGuardEvaluated();
    releasePendingOperations();
  }
  while (queue.length > 0 && isEnabled()) {
    const result = await flushServerStoreSyncQueue();
    if (result?.ok === false) {
      throw result.error || new Error('Server DB sync failed.');
    }
  }
  await outboxChain;
  if (queue.length > 0) {
    throw new Error('Server DB sync is deferred because the API is unavailable.');
  }
}

/** 사용자가 지금 보내길 원할 때(네트워크 복구, 서버 불러오기 직전) 재시도 대기를 없앤다. */
export function retryServerStoreSyncNow() {
  disabledUntil = 0;
}

/** 전송 상태 요약(상태 화면·진단 파일용). 데이터 내용·오류 원문은 담지 않는다. */
export function getServerStoreSyncStatus() {
  return {
    enabled: isBrowserSyncAvailable(),
    pending: getPendingServerStoreSyncCount(),
    deadLetters: deadLetters.length,
    consecutiveFailures,
    lastSuccessAt,
    lastFailureAt,
    lastFailureCode,
    nextRetryAt: disabledUntil > Date.now() ? new Date(disabledUntil).toISOString() : null,
  };
}

/** 서버가 아직 확인하지 않은 작업 수(화면 안내용). */
export function getPendingServerStoreSyncCount() {
  return queue.length + pendingOperations.length;
}

/**
 * 아직 못 보낸 작업을 버린다. 서버 데이터로 이 PC를 덮어쓰기 직전에만 쓴다 — 남겨 두면 불러온
 * 뒤에 서버로 가서 이 PC와 서버가 어긋난다.
 */
export async function discardPendingServerStoreSync(brandId = getActiveBrandId()) {
  await resumeServerStoreSync();
  const operations = [...queue, ...pendingOperations].filter(operation =>
    touchesBrand(operation, brandId)
  );
  const dropped = new Set(operations);
  queue = queue.filter(operation => !dropped.has(operation));
  const keptPending = pendingOperations.filter(operation => !dropped.has(operation));
  pendingOperations.splice(0, pendingOperations.length, ...keptPending);
  dropFromOutbox(operations);
  await outboxChain;
  return operations.length;
}
