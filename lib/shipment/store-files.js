/**
 * lib/shipment/store-files.js — shipment_files / shipment_rows / upload_log
 *
 * 정책:
 *   - 같은 fileHash는 중복 차단 (DUPLICATE_HASH). 교체 저장(replaceFileIds)은 교체되는 파일의 기록만 예외
 *   - 파일 삭제 시 연결된 rows / upload_log 모두 원자적 삭제
 */

import {
  getAll,
  getByIndex,
  runTransaction,
  hasStore,
  checkUploadHash,
  deleteFileWithLog,
} from '../db';
import { asDisplayText, asFiniteNumber, asObjectArray } from '../ui/prop-guards.js';
import { assertActiveAdmin } from '@/lib/auth/guard';

/** 모든 shipment_files (최신순) */
export async function getShipmentFiles() {
  if (!hasStore('shipment_files')) return [];
  const files = asObjectArray(await getAll('shipment_files'));
  return files.sort((a, b) => {
    const ay = asFiniteNumber(a.year, 0) ?? 0;
    const by = asFiniteNumber(b.year, 0) ?? 0;
    const am = asFiniteNumber(a.month, 0) ?? 0;
    const bm = asFiniteNumber(b.month, 0) ?? 0;
    if (ay !== by) return by - ay;
    if (am !== bm) return bm - am;
    return asDisplayText(b.uploadedAt).localeCompare(asDisplayText(a.uploadedAt));
  });
}

/** fileId에 연결된 shipment_rows */
export async function getShipmentRowsByFileId(fileId) {
  if (!hasStore('shipment_rows')) return [];
  if (fileId == null) return [];
  return asObjectArray(await getByIndex('shipment_rows', 'fileId', fileId));
}

/** 같은 fileHash가 upload_log에 있는지 (module=shipment) */
export async function checkHashExists(fileHash) {
  return checkUploadHash(fileHash, 'shipment');
}

/**
 * 같은 fileHash(module=shipment)로 올라간 출고 파일들.
 * @returns {Promise<{ logs: object[], files: object[] }>} files는 지금 남아 있는 파일만
 */
export async function getShipmentFilesByHash(fileHash) {
  if (!fileHash || !hasStore('upload_log')) return { logs: [], files: [] };
  const logs = asObjectArray(await getByIndex('upload_log', 'fileHash', fileHash)).filter(
    log => log.module === 'shipment'
  );
  const ids = new Set(logs.map(log => log.linkedFileId));
  const files = (await getShipmentFiles()).filter(file => ids.has(file.id));
  return { logs, files };
}

/**
 * shipment_files + shipment_rows + upload_log 원자적 저장.
 * replaceFileIds가 있으면 그 파일들의 행·파일·업로드 기록 삭제와 새 저장을 한 트랜잭션에서 한다 —
 * 중간에 실패하면 삭제까지 모두 되돌아간다. 같은 fileHash 검사는 교체되는 파일의 기록을 뺀다.
 *
 * @param {{ meta, rows, log, replaceFileIds?: number[] }} payload
 * @returns {number} fileId
 * @throws Error('DUPLICATE_HASH')
 */
export async function saveShipmentUpload({ meta, rows, log, replaceFileIds = [] }) {
  await assertActiveAdmin('제때 출고량 업로드 저장');
  const replaceIds = new Set(replaceFileIds);
  const isOtherFileLog = entry =>
    entry.module === 'shipment' && !replaceIds.has(entry.linkedFileId);
  // 빠른 사전 차단. 트랜잭션 밖이라 멀티탭/연속클릭 race는 아래 트랜잭션 내 재확인이
  // 최종 권위를 가진다.
  if (replaceIds.size === 0) {
    if (await checkHashExists(log.fileHash)) throw new Error('DUPLICATE_HASH');
  } else if ((await getShipmentFilesByHash(log.fileHash)).logs.some(isOtherFileLog)) {
    throw new Error('DUPLICATE_HASH');
  }

  const fileHash = log?.fileHash;
  let fileId;
  let duplicate = false;
  try {
    await runTransaction(['shipment_files', 'shipment_rows', 'upload_log'], 'readwrite', tx => {
      const removeReplaced = () => {
        const fileStore = tx.objectStore('shipment_files');
        const rowStore = tx.objectStore('shipment_rows');
        const logStore = tx.objectStore('upload_log');
        for (const id of replaceIds) {
          fileStore.delete(id);
          const rowKeysReq = rowStore.index('fileId').getAllKeys(id);
          rowKeysReq.onsuccess = () => {
            for (const key of rowKeysReq.result) rowStore.delete(key);
          };
          const logsReq = logStore.index('linkedFileId').getAll(id);
          logsReq.onsuccess = () => {
            for (const entry of logsReq.result) {
              if (entry.module === 'shipment') logStore.delete(entry.id);
            }
          };
        }
      };
      const saveAll = () => {
        removeReplaced();
        const fileReq = tx.objectStore('shipment_files').add(meta);
        fileReq.onerror = () => tx.abort();
        fileReq.onsuccess = () => {
          fileId = fileReq.result;
          const rowStore = tx.objectStore('shipment_rows');
          for (const r of rows) {
            rowStore.add({ ...r, fileId, year: meta.year, month: meta.month });
          }
          tx.objectStore('upload_log').add({ ...log, linkedFileId: fileId });
        };
      };
      // fileHash가 없으면 중복 개념이 없으므로(기존 checkHashExists와 동일) 바로 저장.
      if (!fileHash) {
        saveAll();
        return;
      }
      // 같은 트랜잭션 안에서 같은 fileHash(module=shipment) 재확인 — TOCTOU race 차단.
      const dupReq = tx.objectStore('upload_log').index('fileHash').getAll(fileHash);
      dupReq.onsuccess = () => {
        if (dupReq.result.some(isOtherFileLog)) {
          duplicate = true;
          tx.abort();
          return;
        }
        saveAll();
      };
    });
  } catch (err) {
    if (duplicate) throw new Error('DUPLICATE_HASH');
    throw err;
  }
  return fileId;
}

/** shipment_files 단건 삭제 + 연결된 shipment_rows / upload_log 모두 삭제. */
export async function deleteShipmentFile(fileId) {
  await assertActiveAdmin('제때 출고량 업로드 삭제');
  return deleteFileWithLog('shipment_files', 'shipment_rows', fileId, 'shipment');
}
