/**
 * lib/server/audit-log.js — 서버 데이터의 삭제·복원·충돌 해결 감사 이력(.audit-log.jsonl)
 *
 * 운영 로그(.ops-log.jsonl)는 1MB가 차면 지난 파일 하나만 남기고 버려 "언제 무엇이 지워졌는지"를
 * 나중에 찾기에 짧다. 그래서 삭제·복원 같은 드문 사건만 따로, 더 오래 남기는 별도 파일에 적는다.
 *
 * - 한 줄에 {at, action, ...숫자·짧은 문자열}. 데이터 내용(행 값·레코드 키 목록)은 담지 않는다.
 * - 2MB가 차면 `.audit-log.jsonl.1`로 넘기고, 보관 파일은 최대 4개(약 10MB, 수만 건)까지만 둔다.
 * - 기록 실패가 저장·삭제 자체를 막으면 안 되므로 예외를 삼키고 경고만 남긴다.
 */
import { existsSync, readFileSync, renameSync, rmSync, appendFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from '@/lib/ops/redact';

export const AUDIT_LOG_MAX_BYTES = 2 * 1024 * 1024;
export const AUDIT_LOG_ARCHIVES = 4;
const MAX_TEXT = 200;

/** 이력에 남기는 작업 종류 */
export const AUDIT_ACTIONS = {
  STORE_CLEAR: 'store.clear', // 저장소 전체 비우기
  STORE_BULK_DELETE: 'store.bulk-delete', // 한 번에 여러 행 삭제
  CONFLICT_RESOLVE: 'conflict.resolve', // 충돌 분기 행 해결
};

/** 한 요청에서 이 수 이상 지우면 '대량 삭제'로 기록한다(한두 건 삭제는 일상이라 적지 않는다) */
export const BULK_DELETE_AUDIT_MIN = 10;

export function auditLogPath(options = {}) {
  return resolve(
    options.cwd || process.cwd(),
    options.path || process.env.RND_AUDIT_LOG_PATH || '.audit-log.jsonl'
  );
}

function scalarFields(fields) {
  return Object.fromEntries(
    Object.entries(fields || {})
      .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
      .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, MAX_TEXT) : value])
  );
}

function rotate(path, archives) {
  rmSync(/* turbopackIgnore: true */ `${path}.${archives}`, { force: true });
  for (let i = archives - 1; i >= 1; i -= 1) {
    if (existsSync(/* turbopackIgnore: true */ `${path}.${i}`)) {
      renameSync(/* turbopackIgnore: true */ `${path}.${i}`, `${path}.${i + 1}`);
    }
  }
  renameSync(/* turbopackIgnore: true */ path, `${path}.1`);
}

/**
 * 이력 한 줄을 추가한다.
 * @param {string} action AUDIT_ACTIONS 값
 * @param {Record<string, string|number|boolean>} fields 숫자·짧은 문자열만(그 밖의 타입은 버린다)
 */
export function appendAuditLog(action, fields = {}, options = {}) {
  const path = auditLogPath(options);
  const entry = { at: new Date().toISOString(), action, ...redact(scalarFields(fields)) };
  try {
    const max = options.maxBytes || AUDIT_LOG_MAX_BYTES;
    if (
      existsSync(/* turbopackIgnore: true */ path) &&
      statSync(/* turbopackIgnore: true */ path).size >= max
    ) {
      rotate(path, options.archives || AUDIT_LOG_ARCHIVES);
    }
    appendFileSync(/* turbopackIgnore: true */ path, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (error) {
    console.warn('[audit-log] 기록 실패:', error?.code || 'unknown');
  }
  return entry;
}

function parseLines(path) {
  if (!existsSync(/* turbopackIgnore: true */ path)) return [];
  try {
    return readFileSync(/* turbopackIgnore: true */ path, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(line => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** 최신순으로 limit건. 현재 파일에서 모자라면 보관 파일을 이어서 읽는다. */
export function readAuditLog({ limit = 100, ...options } = {}) {
  const path = auditLogPath(options);
  const max = Math.min(500, Math.max(1, Number.parseInt(limit, 10) || 100));
  const archives = options.archives || AUDIT_LOG_ARCHIVES;
  const entries = [];
  for (const file of [path, ...Array.from({ length: archives }, (_, i) => `${path}.${i + 1}`)]) {
    entries.push(...parseLines(file).reverse());
    if (entries.length >= max) break;
  }
  return entries.slice(0, max);
}
