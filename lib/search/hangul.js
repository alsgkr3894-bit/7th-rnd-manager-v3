/**
 * lib/search/hangul.js — 한글 초성 검색
 */
const CHOSUNG = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const SYLLABLE_FIRST = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const SYLLABLES_PER_CHOSUNG = 588;

// 한글 입력기는 자음을 이어 치면 겹받침 글자로 합친다("ㄹㄱ" → "ㄺ")
const COMPOUND_JAMO = {
  ㄳ: 'ㄱㅅ',
  ㄵ: 'ㄴㅈ',
  ㄶ: 'ㄴㅎ',
  ㄺ: 'ㄹㄱ',
  ㄻ: 'ㄹㅁ',
  ㄼ: 'ㄹㅂ',
  ㄽ: 'ㄹㅅ',
  ㄾ: 'ㄹㅌ',
  ㄿ: 'ㄹㅍ',
  ㅀ: 'ㄹㅎ',
  ㅄ: 'ㅂㅅ',
};

/** 완성된 한글은 초성으로, 나머지 글자는 그대로 */
export function toChosung(text) {
  let result = '';
  for (const char of String(text ?? '')) {
    const code = char.charCodeAt(0);
    result +=
      code >= SYLLABLE_FIRST && code <= SYLLABLE_LAST
        ? CHOSUNG[Math.floor((code - SYLLABLE_FIRST) / SYLLABLES_PER_CHOSUNG)]
        : char;
  }
  return result;
}

/**
 * 검색어가 자음만 두 글자 이상이면 초성 비교용 문자열, 아니면 null.
 * 한 글자는 거의 모든 항목에 맞아 초성 검색으로 보지 않는다.
 */
export function chosungQuery(query) {
  const compact = String(query ?? '').replace(/\s+/g, '');
  const split = Array.from(compact, char => COMPOUND_JAMO[char] || char).join('');
  return split.length >= 2 && Array.from(split).every(char => CHOSUNG.includes(char))
    ? split
    : null;
}
