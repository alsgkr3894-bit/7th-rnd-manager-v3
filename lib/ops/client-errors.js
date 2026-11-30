/**
 * lib/ops/client-errors.js — 이 브라우저에서 난 화면 오류의 짧은 기록(진단 파일용)
 *
 * 범주·코드·화면 영역·시각만 남긴다. 메시지·데이터는 저장하지 않는다.
 */
import { classifyError } from './classify-error';

export const CLIENT_ERROR_LOG_KEY = 'v3:ops:client-errors';
export const MAX_CLIENT_ERRORS = 50;

export function readClientErrors() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const parsed = JSON.parse(localStorage.getItem(CLIENT_ERROR_LOG_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** @returns {ReturnType<typeof classifyError>} 분류 결과(화면에 그대로 쓴다) */
export function recordClientError(error, area = 'app') {
  const info = classifyError(error);
  try {
    if (typeof localStorage !== 'undefined') {
      const entry = {
        at: new Date().toISOString(),
        area: String(area).slice(0, 40),
        category: info.category,
        code: info.code,
      };
      localStorage.setItem(
        CLIENT_ERROR_LOG_KEY,
        JSON.stringify([entry, ...readClientErrors()].slice(0, MAX_CLIENT_ERRORS))
      );
    }
  } catch {
    // 저장할 수 없어도 화면 안내는 그대로 한다
  }
  return info;
}
