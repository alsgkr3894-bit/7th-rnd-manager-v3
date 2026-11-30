/**
 * lib/server/ops/log.js — 구조화 운영 로그(.ops-log.jsonl)
 *
 * 한 줄에 {at, area, code, ...숫자·짧은 문자열}. 요청 본문·데이터 내용은 넘기지 않으며,
 * 문자열은 가림 처리(redact)를 거친다. 1MB를 넘으면 이전 파일 하나만 남기고 새로 시작한다.
 */
import { appendFileSync, existsSync, renameSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { redact } from '@/lib/ops/redact';

export const OPS_LOG_MAX_BYTES = 1024 * 1024;
const MAX_TEXT = 300;

export function opsLogPath(options = {}) {
  return resolve(
    options.cwd || process.cwd(),
    options.path || process.env.RND_OPS_LOG_PATH || '.ops-log.jsonl'
  );
}

function scalarFields(fields) {
  return Object.fromEntries(
    Object.entries(fields || {})
      .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
      .map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, MAX_TEXT) : value])
  );
}

export function appendOpsLog(area, code, fields = {}, options = {}) {
  const path = opsLogPath(options);
  const entry = {
    at: new Date().toISOString(),
    area,
    code,
    ...redact(scalarFields(fields)),
  };
  try {
    const max = options.maxBytes || OPS_LOG_MAX_BYTES;
    if (
      existsSync(/* turbopackIgnore: true */ path) &&
      statSync(/* turbopackIgnore: true */ path).size >= max
    ) {
      renameSync(/* turbopackIgnore: true */ path, `${path}.1`);
    }
    appendFileSync(/* turbopackIgnore: true */ path, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (error) {
    console.warn('[ops-log] 기록 실패:', error?.code || 'unknown');
  }
  return entry;
}
