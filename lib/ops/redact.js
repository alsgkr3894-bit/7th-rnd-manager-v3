/**
 * lib/ops/redact.js — 진단 파일·운영 로그에서 민감한 값을 가린다 (순수)
 */
const MASK = '[가림]';
// 키 이름만으로 값을 통째로 가린다
const SENSITIVE_KEY =
  /pass(word)?|pwd|token|secret|cookie|authorization|session|card|account|login|userid|email|database_url/i;

const PATTERNS = [
  // 접속 문자열의 계정·비밀번호
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s:@]+:[^/\s@]+@/gi, `$1${MASK}@`],
  // 세션 쿠키
  [/v3:session=[^;\s]+/gi, `v3:session=${MASK}`],
  // 카드번호처럼 보이는 13~19자리(공백·하이픈 허용). 백업 파일의 날짜-시각(8자리-6자리)은 남긴다
  [/\b(?!\d{8}-\d{6}\b)\d(?:[ -]?\d){12,18}\b/g, MASK],
  // 이메일
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, MASK],
  // key=value 형태의 비밀 값
  [/((?:password|passwd|pwd|token|secret|apikey|api_key)\s*[=:]\s*)\S+/gi, `$1${MASK}`],
  // 주소의 쿼리 문자열(검색어 등)
  [/(https?:\/\/[^\s?#]+)[?#]\S*/gi, '$1'],
];

export function redactText(value) {
  return PATTERNS.reduce((text, [pattern, to]) => text.replace(pattern, to), String(value));
}

/** 객체·배열을 따라가며 민감 키와 민감 모양의 문자열을 가린 사본을 만든다. */
export function redact(value, depth = 0) {
  if (depth > 12) return MASK;
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map(item => redact(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SENSITIVE_KEY.test(key) && item != null && item !== '' ? MASK : redact(item, depth + 1),
      ])
    );
  }
  return value;
}
