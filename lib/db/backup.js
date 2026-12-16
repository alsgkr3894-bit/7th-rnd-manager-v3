import { ALL_STORES, DB_VERSION, dbNameFor } from './constants';
import { noteReadDuration } from './slow-read';
import { _getDB, openNamed, getNamed } from './init';
import { SHARED_STORE_NAMES } from './module-stores';
import {
  drainServerStoreSyncQueue,
  getServerStoreSyncDeadLetterTotal,
  queueCapturedStoreSync,
  wrapTransactionForServerSync,
} from './server-sync';
import { collectLocalStorage, restoreLocalStorage } from '@/lib/backup/local-storage-keys';
import { invalidStoreRowsOf } from '@/lib/backup/validation';
import { findRestoreValueIssues } from '@/lib/backup/store-schema';
import { createBackupBlobStreaming } from '@/lib/backup/file-format';
import {
  createRestoreJournal,
  endActiveRestore,
  updateRestoreJournal,
} from '@/lib/backup/restore-journal';
import { getActiveBrandId } from '@/lib/active-brand';
import { buildBackupSourceMetadata } from '@/lib/backup/brand-source';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { SENSITIVE_STORE_NAMES } from '@/lib/sensitive-stores';

// 스키마에서 제거된 구버전 store — 복원 시 조용히 건너뛰지 않고 사용자에게 알린다.
const LEGACY_REMOVED_STORES = new Set([
  'cost_recipes',
  'cost_pizza_detail',
  'cost_personal_detail',
  'cost_side_detail',
  'cost_set_detail',
  'nutrition_ingredient_values',
  'nutrition_allergy_links',
]);

// 실패로 보지 않는 정보성 skip 마커 (의도된 건너뜀).
const INFO_SKIP_STORES = new Set(['__shared_skipped__', '__legacy_skipped__']);

function getAllFromDb(db, storeName) {
  const t0 = performance.now();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => {
      noteReadDuration(storeName, t0, req.result.length);
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}

async function ensureMainDB() {
  const mainName = dbNameFor('main');
  try {
    getNamed(mainName);
  } catch {
    await openNamed(mainName);
  }
}

async function ensureBrandDB(brandId) {
  const name = dbNameFor(brandId);
  try {
    return getNamed(name);
  } catch {
    return openNamed(name);
  }
}

function dbForStore(name, brandId = getActiveBrandId()) {
  if (SHARED_STORE_NAMES.has(name)) return getNamed(dbNameFor('main'));
  if (brandId === getActiveBrandId()) return _getDB();
  return getNamed(dbNameFor(brandId));
}

// 한 번에 대기열에 넣는 쓰기 요청 수. 전부 한꺼번에 넣으면 복원 중 새로고침해도 브라우저가 대기열을
// 끝까지 처리한 뒤에야 취소해, 그동안(수 분) 화면이 데이터를 읽지 못한다.
export const WRITE_CHUNK_SIZE = 500;

function validRows(rows) {
  return Array.isArray(rows) ? rows.filter(r => r !== null && typeof r === 'object') : [];
}

/**
 * store에 레코드를 써 넣는다 — 단일 트랜잭션.
 *
 * @param {IDBDatabase} db
 * @param {Array<[string, object[]]>} entries [storeName, rows] 쌍
 * @param {{ clear?: boolean, syncToServer?: boolean, brandId?: string,
 *           onStoreQueued?: (storeName: string) => void }} [options]
 *   - `clear`(기본 true): 쓰기 전에 store를 비운다. 서버에서 여러 페이지를 이어 받을 때는
 *     첫 페이지만 true로 주고 이후엔 false로 이어 붙인다.
 *   - `syncToServer`(기본 true): false면 이 쓰기를 서버로 되밀지 않는다. 서버에서 내려받은
 *     데이터를 기록할 때 반드시 false여야 푸시 피드백 루프가 생기지 않는다.
 */
export function writeStoresInDbTransaction(db, entries, options = {}) {
  const pairs = Array.isArray(entries) ? entries : [];
  if (pairs.length === 0) return Promise.resolve({});
  const shouldClear = options.clear !== false;
  const storeNames = pairs.map(([storeName]) => storeName);
  const counts = {};

  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, 'readwrite');
    const captures = [];
    const writeTx =
      options.syncToServer === false ? tx : wrapTransactionForServerSync(tx, captures);
    // 개별 요청 실패 시 트랜잭션을 명시적으로 abort 해 부분 적용(일부 store만 clear되고
    // 새 데이터는 못 들어가는 손실)을 막는다. abort가 onabort→reject로 이어진다.
    const failTx = () => {
      try {
        tx.abort();
      } catch (abortErr) {
        console.warn('[DB] replaceStores request abort failed:', abortErr);
      }
    };
    let storeIndex = 0;
    let current = null; // 쓰고 있는 store: { name, store, rows, next }
    // 앞 묶음의 마지막 요청이 끝나면 다음 묶음을 넣는다 — 같은 트랜잭션이라 전부 적용되거나 전부 취소된다
    const queueChunk = () => {
      try {
        let queued = 0;
        let last = null;
        const track = request => {
          request.onerror = failTx;
          last = request;
          queued += 1;
        };
        while (queued < WRITE_CHUNK_SIZE && (current || storeIndex < pairs.length)) {
          if (!current) {
            const [name, rows] = pairs[storeIndex];
            storeIndex += 1;
            const store = writeTx.objectStore(name);
            current = { name, store, rows: validRows(rows), next: 0 };
            if (shouldClear) track(store.clear());
            continue;
          }
          if (current.next < current.rows.length) {
            track(current.store.put(current.rows[current.next]));
            current.next += 1;
            continue;
          }
          counts[current.name] = current.rows.length;
          options.onStoreQueued?.(current.name);
          current = null;
        }
        if (last && (current || storeIndex < pairs.length)) last.onsuccess = queueChunk;
      } catch (err) {
        failTx();
        reject(err);
      }
    };
    tx.oncomplete = () => {
      // 서버 동기화 태그는 반드시 "쓰기가 실제로 들어간" 브랜드(options.brandId)로 붙여야 한다.
      // 그렇지 않으면 활성 브랜드로 잘못 태깅돼 다른 브랜드의 서버 데이터를 clear+덮어쓴다.
      queueCapturedStoreSync(captures, { includeClientId: false, brandId: options.brandId });
      resolve(counts);
    };
    tx.onerror = () => reject(tx.error || new Error('replaceStores transaction error'));
    tx.onabort = () => reject(tx.error || new Error('replaceStores transaction aborted'));
    queueChunk();
  });
}

/**
 * store를 비우고 새 레코드로 교체 — 단일 트랜잭션.
 * writeStoresInDbTransaction의 clear:true 래퍼(복원 경로가 쓰는 기존 이름/시그니처 유지).
 */
export function replaceStoresInDbTransaction(db, entries, options = {}) {
  return writeStoresInDbTransaction(db, entries, { ...options, clear: true });
}

/**
 * store를 비우고 새 레코드로 교체 — 단일 트랜잭션.
 * 공유 store는 main DB, 나머지는 활성 브랜드 DB에 기록.
 */
export async function replaceStore(storeName, rows) {
  return replaceStoreForBrand(storeName, rows, getActiveBrandId());
}

export async function replaceStoreForBrand(storeName, rows, brandId) {
  await assertActiveAdmin('백업 store 직접 교체');
  if (SHARED_STORE_NAMES.has(storeName)) await ensureMainDB();
  else await ensureBrandDB(brandId);
  const db = dbForStore(storeName, brandId);
  const brandIdForSync = SHARED_STORE_NAMES.has(storeName) ? undefined : brandId;
  const counts = await replaceStoresInDbTransaction(db, [[storeName, rows]], {
    brandId: brandIdForSync,
  });
  return counts[storeName] || 0;
}

async function replaceStoreGroupForBrand(entries, brandId, options = {}) {
  const pairs = Array.isArray(entries) ? entries : [];
  if (pairs.length === 0) return {};
  const shared = SHARED_STORE_NAMES.has(pairs[0][0]);
  if (shared) await ensureMainDB();
  else await ensureBrandDB(brandId);
  const db = shared ? getNamed(dbNameFor('main')) : dbForStore(pairs[0][0], brandId);
  // 공유 store는 main DB에 살므로 서버 태그도 'main' 고정(server-sync가 처리).
  // 브랜드 스코프 store는 실제 기록된 대상 brandId로 태깅되도록 넘긴다.
  const brandIdForSync = shared ? undefined : brandId;
  return replaceStoresInDbTransaction(db, pairs, { ...options, brandId: brandIdForSync });
}

export async function exportAll(options = {}) {
  return exportSelected(ALL_STORES, { scopes: 'all' }, options);
}

export async function exportSelected(storeNames, meta = {}, options = {}) {
  return exportSelectedForBrand(getActiveBrandId(), storeNames, meta, options);
}

export async function exportAllForBrand(brandId, meta = {}, options = {}) {
  return exportSelectedForBrand(brandId, ALL_STORES, { scopes: 'all', ...meta }, options);
}

export async function prepareExport(brandId, requestedNames, options) {
  // 로그인정보·법인카드 등 민감 store가 포함될 수 있는 유일한 내보내기 경로.
  // 호출부(브랜드 백업/복원 전 자동백업)는 이미 admin을 확인하지만, 방어의 마지막 층으로 여기서도 막는다.
  await assertActiveAdmin('데이터 내보내기');
  // 평문 비밀번호·결제내역 store는 includeSensitive를 준 호출만 담는다. 뺄 때는 빈 배열이 아니라
  // 키 자체를 넣지 않는다 — 빈 배열로 담긴 store는 복원할 때 현재 데이터를 지운다.
  const excludedStores =
    options.includeSensitive === true
      ? []
      : requestedNames.filter(name => SENSITIVE_STORE_NAMES.has(name));
  const storeNames = requestedNames.filter(name => !excludedStores.includes(name));
  const hasShared = storeNames.some(n => SHARED_STORE_NAMES.has(n));
  if (hasShared) await ensureMainDB();
  const brandDb = await ensureBrandDB(brandId);

  const mainDb = hasShared ? getNamed(dbNameFor('main')) : null;
  const activeStoreNames = new Set(Array.from(brandDb.objectStoreNames));
  const mainStoreNames = mainDb ? new Set(Array.from(mainDb.objectStoreNames)) : new Set();

  const stores = {};
  const total = Math.max(storeNames.length, 1);
  let index = 0;
  const markProgress = store => {
    index += 1;
    options?.onProgress?.({ store, index, total });
  };

  const validNames = [];
  for (const name of storeNames) {
    if (!ALL_STORES.includes(name)) {
      console.warn(`[DB] exportSelected: 알 수 없는 store '${name}' (skip)`);
      markProgress(name);
      continue;
    }
    const isShared = SHARED_STORE_NAMES.has(name);
    const dbNames = isShared ? mainStoreNames : activeStoreNames;
    if (!dbNames.has(name)) {
      stores[name] = [];
      markProgress(name);
      continue;
    }
    validNames.push(name);
  }
  return { storeNames, excludedStores, stores, validNames, markProgress };
}

export async function exportSelectedForBrand(brandId, requestedNames, meta = {}, options = {}) {
  const { storeNames, excludedStores, stores, validNames, markProgress } = await prepareExport(
    brandId,
    requestedNames,
    options
  );

  const failedStores = [];
  const CHUNK = 2;
  for (let i = 0; i < validNames.length; i += CHUNK) {
    const chunk = validNames.slice(i, i + CHUNK);
    await Promise.all(
      chunk.map(async name => {
        try {
          stores[name] = await getAllFromDb(dbForStore(name, brandId), name);
        } catch (err) {
          console.warn(`[DB] exportSelected: ${name} 조회 실패 (제외):`, err);
          failedStores.push({ store: name, error: String(err?.message || err) });
        } finally {
          markProgress(name);
        }
      })
    );
  }

  const includeLocalStorage = options.includeLocalStorage !== false;
  const localStorageData = includeLocalStorage ? collectLocalStorage() : null;
  const requestedStores = storeNames.filter(name => ALL_STORES.includes(name));
  const sharedStoreNames = requestedStores.filter(name => SHARED_STORE_NAMES.has(name));
  const brandScopedStoreNames = requestedStores.filter(name => !SHARED_STORE_NAMES.has(name));

  return {
    version: 'v3',
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    stores,
    ...(failedStores.length ? { failedStores } : {}),
    ...(excludedStores.length ? { excludedStores } : {}),
    ...(localStorageData && Object.keys(localStorageData).length
      ? { localStorage: localStorageData }
      : {}),
    ...meta,
    ...buildBackupSourceMetadata(brandId),
    sharedStoreNames,
    brandScopedStoreNames,
  };
}

export async function exportBackupBlobForBrand(brandId, requestedNames, meta = {}, options = {}) {
  const { storeNames, excludedStores, stores, validNames, markProgress } = await prepareExport(
    brandId,
    requestedNames,
    options
  );
  const exportedAt = new Date().toISOString();
  const localStorageData = options.includeLocalStorage !== false ? collectLocalStorage() : null;
  const requestedStores = storeNames.filter(name => ALL_STORES.includes(name));
  const info = {
    version: 'v3',
    schemaVersion: DB_VERSION,
    exportedAt,
    ...(excludedStores.length ? { excludedStores } : {}),
    ...(localStorageData && Object.keys(localStorageData).length
      ? { localStorage: localStorageData }
      : {}),
    ...meta,
    ...buildBackupSourceMetadata(brandId),
    sharedStoreNames: requestedStores.filter(name => SHARED_STORE_NAMES.has(name)),
    brandScopedStoreNames: requestedStores.filter(name => !SHARED_STORE_NAMES.has(name)),
  };
  const failedStores = [];
  let fileRows = 0;
  async function* entries() {
    for (const [name, rows] of Object.entries(stores)) yield [name, rows];
    for (const name of validNames) {
      try {
        const rows = await getAllFromDb(dbForStore(name, brandId), name);
        fileRows += rows.length;
        yield [name, rows];
      } catch (err) {
        console.warn(`[DB] exportBackupBlob: ${name} 조회 실패 (제외):`, err);
        failedStores.push({ store: name, error: String(err?.message || err) });
      } finally {
        markProgress(name);
      }
    }
  }
  const blob = await createBackupBlobStreaming({
    info,
    entries: entries(),
    endExtras: () => (failedStores.length ? { failedStores } : {}),
  });
  return { blob, exportedAt, fileRows, failedStores };
}

export async function exportSelectedBackupBlob(storeNames, meta = {}, options = {}) {
  return exportBackupBlobForBrand(getActiveBrandId(), storeNames, meta, options);
}

export async function importAll(data, options = {}) {
  return importAllToBrand(data, getActiveBrandId(), { ...options, restoreLocalStorage: true });
}

function finalRestoreStatus(errors) {
  const realErrors = errors.filter(error => !INFO_SKIP_STORES.has(error.store));
  if (realErrors.some(error => error.store === '__partial__')) return 'failed_partial';
  if (realErrors.length > 0) return 'completed_with_errors';
  if (errors.length > 0) return 'completed_with_warnings';
  return 'completed';
}

export async function importAllToBrand(data, brandId, options = {}) {
  try {
    return await runImportToBrand(data, brandId, options);
  } finally {
    endActiveRestore();
  }
}

async function runImportToBrand(data, brandId, options) {
  await assertActiveAdmin('데이터 복원');
  if (!data || typeof data.stores !== 'object') {
    throw new Error('잘못된 백업 파일 형식입니다.');
  }
  let restoreJournal = createRestoreJournal({
    brandId,
    sourceBrandId: data.sourceBrandId || data.brandId || '',
    requestedStores: Object.keys(data.stores),
    restoreLocalStorage: Boolean(options.restoreLocalStorage && data.localStorage),
    fileName: options.fileName || data._fileName || '',
    safetyBackupFileName: options.safetyBackupFileName || '',
  });
  let imported = 0,
    skipped = 0;
  const errors = [];

  const entries = Object.entries(data.stores).filter(([storeName, rows]) => {
    if (!ALL_STORES.includes(storeName)) {
      console.warn(`[DB] importAll: 알 수 없는 store '${storeName}' (skip)`);
      skipped++;
      // 구버전 백업에 담긴 제거된 store(레거시 레시피·영양 참조 등)에 실제 데이터가 있으면
      // 조용히 건너뛰지 않고 "복원되지 않았다"는 사실을 사용자에게 명확히 알린다.
      if (LEGACY_REMOVED_STORES.has(storeName) && Array.isArray(rows) && rows.length > 0) {
        errors.push({
          store: '__legacy_skipped__',
          error: `구버전 store '${storeName}' ${rows.length}건은 현재 스키마에 없어 복원되지 않았습니다. 이 데이터가 필요하면 해당 구버전 앱에서 먼저 최신 형식으로 마이그레이션한 뒤 백업하세요.`,
        });
      }
      return false;
    }
    if (!Array.isArray(rows)) {
      errors.push({ store: storeName, error: 'store 데이터가 배열이 아닙니다.' });
      return false;
    }
    const invalidIndexes = invalidStoreRowsOf(rows);
    if (invalidIndexes.length > 0) {
      errors.push({
        store: storeName,
        error: `store 레코드가 객체가 아닙니다. index: ${invalidIndexes.slice(0, 5).join(', ')}`,
      });
      return false;
    }
    return true;
  });

  const valueIssues = findRestoreValueIssues(
    { stores: Object.fromEntries(entries), localStorage: data.localStorage },
    { includeLocalStorage: Boolean(options.restoreLocalStorage) }
  );
  if (valueIssues.length > 0) {
    errors.push({
      store: '__invalid_values__',
      error: `판매가·단가·기준수량·수수료 등에 음수·숫자 아닌 값이 있어 복원하지 않았습니다: ${valueIssues
        .slice(0, 8)
        .map(issue => `${issue.store}.${issue.field} ${issue.rows}행`)
        .join(', ')}`,
    });
  }

  if (errors.length > 0) {
    restoreJournal = updateRestoreJournal(restoreJournal, {
      status: 'blocked_invalid_backup',
      finishedAt: new Date().toISOString(),
      imported: 0,
      skipped,
      errors,
    });
    return { imported: 0, skipped, errors };
  }

  let progressIndex = 0;
  const markProgress = store => {
    progressIndex += 1;
    options.onProgress?.({ store, index: progressIndex, total: entries.length });
  };
  const sharedEntries = entries.filter(([storeName]) => SHARED_STORE_NAMES.has(storeName));
  // 공유 store(노트·샘플·일정·작업일지)는 항상 main(7번가) DB에 산다. 비-main 브랜드 백업에도
  // 백업 시점의 7번가 공유 데이터가 embed되는데, 이를 복원하면 brandId와 무관하게 현재 7번가
  // 공유 store를 clear+덮어쓰기해 데이터가 무경고로 손실된다(7번가 무변경 원칙 위반).
  // → 비-main 브랜드 복원에서는 공유 store 그룹을 적용하지 않고 건너뛴다.
  const restoreShared = brandId === 'main';
  if (!restoreShared && sharedEntries.length > 0) {
    skipped += sharedEntries.length;
    errors.push({
      store: '__shared_skipped__',
      error: `공유 store ${sharedEntries.length}개(노트·샘플·일정·작업일지)는 7번가 데이터 보호를 위해 비-main 브랜드 복원 시 적용하지 않았습니다.`,
    });
  }
  const storeGroups = [
    {
      name: 'brandScopedStores',
      entries: entries.filter(([storeName]) => !SHARED_STORE_NAMES.has(storeName)),
    },
    {
      name: 'sharedStores',
      entries: restoreShared ? sharedEntries : [],
    },
  ].filter(group => group.entries.length > 0);

  // 그룹별 트랜잭션은 그룹 내에서는 원자적이지만 그룹 간(브랜드↔공유)에는 원자성이 없다.
  // 한 그룹이 실패하면 이후 그룹을 적용하지 않고 중단해 불일치 폭을 최소화하고, 이미 적용된
  // 그룹이 있으면 "부분 복원" 사실을 명확히 errors로 알린다.
  const appliedGroups = [];
  for (let i = 0; i < storeGroups.length; i++) {
    const group = storeGroups[i];
    restoreJournal = updateRestoreJournal(restoreJournal, {
      status: 'running_group',
      currentGroup: group.name,
      imported,
      skipped,
      errors,
      appliedGroups,
    });
    try {
      const counts = await replaceStoreGroupForBrand(group.entries, brandId, {
        onStoreQueued: markProgress,
      });
      imported += Object.keys(counts).length;
      appliedGroups.push({ name: group.name, storeCount: Object.keys(counts).length });
      restoreJournal = updateRestoreJournal(restoreJournal, {
        status: 'running',
        currentGroup: group.name,
        imported,
        skipped,
        errors,
        appliedGroups,
      });
    } catch (err) {
      errors.push({
        store: group.name,
        error: err?.message || String(err),
      });
      const remaining = storeGroups.slice(i + 1).map(g => g.name);
      if (imported > 0 || remaining.length > 0) {
        errors.push({
          store: '__partial__',
          error: `부분 복원: '${group.name}' 그룹 실패로 중단${
            imported > 0 ? ` (이미 적용된 그룹 있음 — DB가 불일치 상태일 수 있음)` : ''
          }${remaining.length ? `, 미적용: ${remaining.join(', ')}` : ''}`,
        });
      }
      restoreJournal = updateRestoreJournal(restoreJournal, {
        status: 'failed_partial',
        failedGroup: group.name,
        finishedAt: new Date().toISOString(),
        imported,
        skipped,
        errors,
        appliedGroups,
      });
      break;
    }
  }

  // store 복원 중 "실제 오류"가 있으면 localStorage 복원은 진행하지 않는다(추가 부분 적용 방지).
  // __shared_skipped__/__legacy_skipped__는 의도된 건너뜀(정보성)이라 실패로 보지 않는다.
  let hasRealError = errors.some(e => !INFO_SKIP_STORES.has(e.store));
  let serverRejected = 0;
  if (!hasRealError && options.syncToServer !== false) {
    const rejectedBefore = getServerStoreSyncDeadLetterTotal();
    try {
      await drainServerStoreSyncQueue();
      serverRejected = getServerStoreSyncDeadLetterTotal() - rejectedBefore;
    } catch (err) {
      errors.push({
        store: 'server_store_sync',
        error: err?.message || String(err),
      });
    }
  }

  hasRealError = errors.some(
    e => !INFO_SKIP_STORES.has(e.store) && e.store !== 'server_store_sync'
  );
  if (!hasRealError && options.restoreLocalStorage && data.localStorage) {
    const localStorageErrors = [];
    // 브랜드 레지스트리는 병합(복원 이후 새로 만든 브랜드 보존), 활성 계정 키는 복원하지 않아
    // 특정 모듈만 복원해도 브랜드가 사라지거나 로그인 계정이 바뀌지 않도록 한다.
    restoreLocalStorage(data.localStorage, undefined, {
      mergeBrandMaster: true,
      skipAccountKeys: true,
      onError: error => localStorageErrors.push(error),
    });
    if (localStorageErrors.length > 0) {
      const keys = localStorageErrors.map(item => item.key).join(', ');
      errors.push({
        store: 'localStorage',
        error: `localStorage 복원 실패 ${localStorageErrors.length}건: ${keys}`,
      });
    }
  }

  if (serverRejected > 0) {
    errors.push({
      store: 'server_store_sync',
      error: `서버가 형식 검사로 거절한 행 ${serverRejected}건 — 이 브라우저에는 복원됐지만 서버에는 저장되지 않았습니다. 설정 > 동기화에서 확인하세요.`,
    });
  }

  restoreJournal = updateRestoreJournal(restoreJournal, {
    status: finalRestoreStatus(errors),
    currentGroup: null,
    finishedAt: new Date().toISOString(),
    imported,
    skipped,
    errors,
    appliedGroups,
  });

  return { imported, skipped, errors };
}
