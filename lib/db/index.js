/**
 * lib/db/index.js — DB 모듈 public API
 *
 * 외부에서는 항상 이 파일을 통해 import:
 *   import { initDB, getAll, put } from '@/lib/db';
 *
 * 내부 분할 (feedback_v3_proactive_maintenance 원칙):
 *   - constants.js: DB 식별자, store 목록
 *   - init.js:      initDB, _getDB
 *   - schema.js:    store 정의 (onupgradeneeded)
 *   - operations.js: CRUD 공통 함수
 */

export { DB_NAME, DB_VERSION, ALL_STORES } from './constants';
export { initDB } from './init';
export {
  getAll,
  getById,
  getByIndex,
  put,
  bulkPut,
  deleteById,
  runTransaction,
  clearStore,
  deleteWithChildren,
  checkUploadHash,
  deleteFileWithLog,
  exportAll,
  exportAllForBrand,
  exportSelected,
  exportSelectedBackupBlob,
  exportSelectedForBrand,
  importAll,
  importAllToBrand,
  hasStore,
  deleteDatabase,
  restoreRecord,
  replaceStoreForBrand,
} from './operations';
export {
  MODULE_GROUPS,
  COMMON_STORES,
  LEGACY_RESERVED_STORES,
  LEGACY_RESERVED_STORE_SET,
  MODULE_KEYS,
  storesForScopes,
} from './module-stores';
export { collectStoreStats } from './store-stats';
export {
  SYNC_MODE,
  resolveSyncMode,
  isAuthoritativeClient,
  setSyncModeOverride,
  hasSyncModeOverride,
} from './sync-mode';
export {
  hydrateFromServer,
  readServerManifest,
  readHydrateJournal,
  HYDRATE_JOURNAL_KEY,
} from './server-hydrate';
