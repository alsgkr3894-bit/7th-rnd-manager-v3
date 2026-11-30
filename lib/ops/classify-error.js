/**
 * lib/ops/classify-error.js — 오류를 원인 범주로 나누고 사용자가 할 일을 알려 준다 (순수)
 *
 * 범주: network(연결) · auth(로그인/권한) · db-init(브라우저 저장소) · data(입력·데이터) ·
 *       server(서버·DB) · render(화면) · unknown
 * 결과에는 원본 오류 메시지를 담지 않는다 — 화면·진단 파일에 내부 내용이 새지 않게.
 */
import { classifyDbError } from '@/lib/db/errors';

export const ERROR_CATEGORIES = {
  network: {
    title: '연결 오류',
    action:
      '사이트 서버가 켜져 있는지 확인한 뒤 다시 시도해 주세요. 설정 > 시스템 상태에서 확인할 수 있습니다.',
    retryable: true,
  },
  auth: {
    title: '로그인·권한 오류',
    action: '다시 로그인한 뒤 시도해 주세요.',
    retryable: false,
  },
  'db-init': {
    title: '브라우저 저장소 오류',
    action:
      '다른 탭을 닫고 새로고침해 주세요. 계속되면 브라우저 데이터를 지우지 말고 복구 안내(docs/RECOVERY.md)를 확인해 주세요.',
    retryable: true,
  },
  data: {
    title: '데이터 오류',
    action:
      '입력한 값이나 파일을 확인해 주세요. 같은 데이터에서 반복되면 진단 파일을 내려받아 두세요.',
    retryable: false,
  },
  server: {
    title: '서버·DB 오류',
    action: '잠시 뒤 다시 시도해 주세요. 계속되면 설정 > 시스템 상태에서 DB를 확인해 주세요.',
    retryable: true,
  },
  render: {
    title: '화면 오류',
    action: '다시 시도하거나 새로고침해 주세요. 저장한 데이터에는 영향이 없습니다.',
    retryable: true,
  },
  unknown: {
    title: '알 수 없는 오류',
    action: '다시 시도해 주세요. 계속되면 진단 파일을 내려받아 두세요.',
    retryable: true,
  },
};

const NETWORK_MESSAGE =
  /failed to fetch|networkerror|network request failed|load failed|fetch failed/i;
const DB_NAMES = new Set([
  'DbBlockedError',
  'QuotaExceededError',
  'VersionError',
  'UnknownError',
  'NotReadableError',
  'InvalidStateError',
  'TransactionInactiveError',
]);
const DATA_NAMES = new Set(['DataError', 'ConstraintError', 'DataCloneError', 'SyntaxError']);
const RENDER_NAMES = new Set(['TypeError', 'ReferenceError', 'RangeError']);

function categoryOf(error) {
  const status = Number(error?.status);
  if (status === 401 || status === 403) return 'auth';
  if (status === 408 || status === 429) return 'network';
  if (status >= 500) return 'server';
  if (status >= 400) return 'data';
  const name = String(error?.name || '');
  const message = String(error?.message || '');
  if (name === 'TypeError' && NETWORK_MESSAGE.test(message)) return 'network';
  if (name === 'AbortError' || name === 'TimeoutError') return 'network';
  if (classifyDbError(error) || DB_NAMES.has(name) || /indexeddb|object ?store/i.test(message)) {
    return 'db-init';
  }
  if (DATA_NAMES.has(name)) return 'data';
  if (RENDER_NAMES.has(name)) return 'render';
  return 'unknown';
}

/**
 * @returns {{ category: string, code: string, title: string, action: string, retryable: boolean }}
 * code는 범주와 상태코드·오류 이름만으로 만든다(예: "server-503", "db-init-QuotaExceededError").
 */
export function classifyError(error) {
  const category = categoryOf(error);
  const status = Number(error?.status);
  const detail = Number.isFinite(status) && status > 0 ? String(status) : safeName(error?.name);
  return {
    category,
    code: detail ? `${category}-${detail}` : category,
    ...ERROR_CATEGORIES[category],
  };
}

function safeName(name) {
  const text = String(name || '');
  return /^[A-Za-z]{1,40}$/.test(text) ? text : '';
}
