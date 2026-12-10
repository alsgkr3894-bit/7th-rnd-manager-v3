/**
 * lib/ui/date-input.js — 숫자만 이어서 쳐도 되는 날짜 입력(20261210 → 2026-12-10)의 순수 로직.
 * 브라우저 기본 날짜칸은 연도 4자리를 쳐도 다음 칸으로 넘어가지 않아 따로 만들었다.
 */

/** 입력 글자에서 숫자 8자리까지만 남겨 YYYY-MM-DD 모양으로 만든다(입력 중에는 일부만 나온다). */
export function formatDateDigits(raw) {
  const digits = String(raw ?? '')
    .replace(/\D/g, '')
    .slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)].filter(Boolean).join('-');
}

/** YYYY-MM-DD 가 실제로 있는 날짜인지(2월 30일 같은 날짜는 아니다). */
export function isValidIsoDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [year, month, day] = text.split('-').map(Number);
  if (year < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** 글자 앞쪽에 숫자가 n개 있을 때 그 바로 뒤 위치(커서 복원용). */
export function caretAfterDigits(text, digitCount) {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i++) {
    if (/\d/.test(text[i])) seen++;
    if (seen === digitCount) return i + 1;
  }
  return text.length;
}
