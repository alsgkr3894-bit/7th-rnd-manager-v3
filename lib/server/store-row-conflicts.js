/**
 * lib/server/store-row-conflicts.js — 충돌로 갈라진(분기) 행의 조회·해결
 *
 * 다른 출처(clientId)가 같은 recordKey를 다른 값으로 저장하면 서버는 기존 행을 덮지 않고
 * `<key>__client:<hash>` 분기 행을 따로 만들고, 기본 조회에서는 숨긴다(store-row-sync.js의
 * resolveUpsertRecordKey). 지금까지는 "무시된 중복 N건"만 보였고, 분기 값이 무엇인지 알거나
 * 고를 방법이 없었다. 이 모듈은 분기 행을 원본과 필드 단위로 비교해 보여 주고, 두 가지로 해결한다.
 *
 * - keep-base  : 기존(기본) 행을 그대로 두고 분기 행을 지운다.
 * - adopt-fork : 분기 행의 값으로 기본 행을 교체하고 분기 행을 지운다(기본 행이 없으면 분기 행의 키를 기본 키로 바꾼다).
 *
 * 서버 사본만 바꾼다. 운영 PC의 데이터는 그대로이므로, 서버 값을 PC와 맞추려면 설정 / 동기화의
 * "서버로 전체 재전송"을 쓴다.
 */
import { ALL_STORES } from '../db/constants.js';
import { SHARED_STORE_NAMES } from '../db/module-stores.js';
import { validateStoreRecord } from '../db/store-schemas.js';
import { FORKED_KEY_MARKER, normalizeReadBrandId } from './store-row-read.js';
import { LAN_EXCLUDED_STORE_NAMES } from './sensitive-stores.js';
import { StoreRowValidationError } from './store-row-sync.js';

export const CONFLICT_RESOLUTIONS = ['keep-base', 'adopt-fork'];

const READABLE_STORES = ALL_STORES.filter(name => !LAN_EXCLUDED_STORE_NAMES.has(name));
const BRAND_STORES = READABLE_STORES.filter(name => !SHARED_STORE_NAMES.has(name));
const SHARED_STORES = READABLE_STORES.filter(name => SHARED_STORE_NAMES.has(name));
const KNOWN_STORE_SET = new Set(READABLE_STORES);

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;
const MAX_TEXT_CHARS = 160;
const MAX_DIFF_FIELDS = 40;
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

function isoOf(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

/** 화면에 보일 짧은 값. 사진(base64)·긴 목록이 응답을 부풀리지 않게 줄인다. */
export function summarizeValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return `[이미지·파일 ${value.length.toLocaleString()}자]`;
    return value.length > MAX_TEXT_CHARS ? `${value.slice(0, MAX_TEXT_CHARS)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return `[목록 ${value.length}개]`;
  if (typeof value === 'object') {
    let json;
    try {
      json = JSON.stringify(value);
    } catch {
      return '[표시할 수 없는 값]';
    }
    return json.length > MAX_TEXT_CHARS ? `${json.slice(0, MAX_TEXT_CHARS)}…` : json;
  }
  return String(value);
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stableJson(value) {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return String(value);
  }
}

/**
 * 최상위 필드를 비교해 다른 것만 돌려준다. 한쪽에만 있는 필드도 포함한다.
 * @returns {{ field: string, base: unknown, fork: unknown }[]}
 */
export function diffRecords(baseData, forkData) {
  const base = isRecord(baseData) ? baseData : {};
  const fork = isRecord(forkData) ? forkData : {};
  const fields = [...new Set([...Object.keys(base), ...Object.keys(fork)])].sort();
  const diffs = [];
  for (const field of fields) {
    if (stableJson(base[field]) === stableJson(fork[field])) continue;
    diffs.push({ field, base: summarizeValue(base[field]), fork: summarizeValue(fork[field]) });
    if (diffs.length >= MAX_DIFF_FIELDS) break;
  }
  return diffs;
}

export function baseKeyOfForked(recordKey) {
  const text = String(recordKey ?? '');
  const index = text.lastIndexOf(FORKED_KEY_MARKER);
  return index > 0 ? text.slice(0, index) : null;
}

function normalizeConflictRef({ brandId, storeName, forkedKey }) {
  const store = String(storeName ?? '').trim();
  if (!KNOWN_STORE_SET.has(store)) throw new StoreRowValidationError('Unknown storeName.');
  const key = String(forkedKey ?? '').trim();
  if (!key.includes(FORKED_KEY_MARKER) || !baseKeyOfForked(key)) {
    throw new StoreRowValidationError('Not a forked record key.');
  }
  return {
    storeName: store,
    forkedKey: key,
    brandId: SHARED_STORE_NAMES.has(store) ? 'main' : normalizeReadBrandId(brandId),
  };
}

/**
 * 분기 행 목록과 원본과의 차이.
 * @returns {Promise<{ ok: true, total: number, conflicts: object[] }>}
 */
export async function listStoreRowConflicts(prisma, { brandId, limit } = {}) {
  const safeBrandId = normalizeReadBrandId(brandId);
  const take = Math.min(MAX_LIMIT, Math.max(1, Number.parseInt(limit, 10) || DEFAULT_LIMIT));
  const where = {
    recordKey: { contains: FORKED_KEY_MARKER },
    OR: [
      { brandId: safeBrandId, storeName: { in: BRAND_STORES } },
      { brandId: 'main', storeName: { in: SHARED_STORES } },
    ],
  };

  const [total, forks] = await Promise.all([
    prisma.storeRow.count({ where }),
    prisma.storeRow.findMany({
      where,
      orderBy: [{ storeName: 'asc' }, { updatedAt: 'desc' }],
      take,
      select: {
        brandId: true,
        storeName: true,
        recordKey: true,
        data: true,
        sourceBackupId: true,
        updatedAt: true,
      },
    }),
  ]);

  const baseRefs = forks
    .map(fork => ({
      brandId: fork.brandId,
      storeName: fork.storeName,
      recordKey: baseKeyOfForked(fork.recordKey),
    }))
    .filter(ref => ref.recordKey);
  const bases = baseRefs.length
    ? await prisma.storeRow.findMany({
        where: { OR: baseRefs },
        select: { brandId: true, storeName: true, recordKey: true, data: true, updatedAt: true },
      })
    : [];
  const baseIndex = new Map(
    bases.map(base => [`${base.brandId}|${base.storeName}|${base.recordKey}`, base])
  );

  const conflicts = forks.map(fork => {
    const baseKey = baseKeyOfForked(fork.recordKey);
    const base = baseIndex.get(`${fork.brandId}|${fork.storeName}|${baseKey}`) ?? null;
    return {
      brandId: fork.brandId,
      storeName: fork.storeName,
      baseKey,
      forkedKey: fork.recordKey,
      baseExists: Boolean(base),
      baseUpdatedAt: isoOf(base?.updatedAt),
      forkUpdatedAt: isoOf(fork.updatedAt),
      // 출처 ID는 어느 브라우저가 올렸는지 구분하는 용도라 앞부분만 보여 준다
      source: fork.sourceBackupId ? String(fork.sourceBackupId).slice(0, 24) : null,
      diffs: base ? diffRecords(base.data, fork.data) : [],
      forkSummary: base ? null : summarizeValue(fork.data),
    };
  });

  return { ok: true, total, conflicts };
}

/**
 * 분기 행 하나를 해결한다.
 * @returns {Promise<{ ok: true, resolution: string, storeName: string, baseKey: string, brandId: string }>}
 */
export async function resolveStoreRowConflict(prisma, input = {}) {
  const resolution = String(input.resolution ?? '').trim();
  if (!CONFLICT_RESOLUTIONS.includes(resolution)) {
    throw new StoreRowValidationError('Unsupported resolution.');
  }
  const { brandId, storeName, forkedKey } = normalizeConflictRef(input);
  const baseKey = baseKeyOfForked(forkedKey);
  const scope = { brandId, storeName };

  await prisma.$transaction(async tx => {
    const fork = await tx.storeRow.findUnique({
      where: { brandId_storeName_recordKey: { ...scope, recordKey: forkedKey } },
    });
    if (!fork) throw new StoreRowValidationError('Conflict already resolved or not found.');

    if (resolution === 'adopt-fork') {
      const violation = validateStoreRecord(storeName, fork.data);
      if (violation) throw new StoreRowValidationError(`Invalid record: ${violation}`);

      const base = await tx.storeRow.findUnique({
        where: { brandId_storeName_recordKey: { ...scope, recordKey: baseKey } },
        select: { id: true },
      });
      if (base) {
        await tx.storeRow.update({
          where: { id: base.id },
          data: {
            data: fork.data,
            dataHash: fork.dataHash,
            legacyNumericId: fork.legacyNumericId,
            // 같은 출처가 다시 저장하면 분기되지 않고 이 행을 갱신하도록 출처를 옮긴다
            sourceBackupId: fork.sourceBackupId,
          },
        });
        await tx.storeRow.delete({ where: { id: fork.id } });
      } else {
        // 원본이 이미 지워졌으면 분기 행이 곧 유일한 값이므로 키만 원래 키로 되돌린다
        await tx.storeRow.update({ where: { id: fork.id }, data: { recordKey: baseKey } });
      }
    } else {
      await tx.storeRow.delete({ where: { id: fork.id } });
    }
  }, TRANSACTION_OPTIONS);

  return { ok: true, resolution, storeName, baseKey, brandId };
}
