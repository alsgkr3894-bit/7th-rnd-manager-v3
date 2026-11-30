/** 화면 검사에서 브라우저 없이 계산하는 부분(판정·비교·대상 화면). */
import { ROUTE_CLASSIFICATIONS, ROUTE_KIND } from '../lib/navigation/route-classification.js';

export const VIEWS = Object.freeze([
  // 전체 검사를 하는 PC 화면
  { name: 'pc', width: 1440, height: 900, full: true },
  // 1440×900 화면을 200%로 확대하면 CSS 크기가 절반이 된다
  { name: 'zoom200', width: 720, height: 450 },
  // 휴대폰 크기는 가로로 삐져나오는지만 본다
  { name: 'w390', width: 390, height: 844 },
  { name: 'w320', width: 320, height: 800 },
]);

/** 브라우저 인쇄를 실제로 쓰는 화면 */
export const PRINT_ROUTES = Object.freeze(['/report/cost', '/report/price', '/report/sales']);

export function screenRoutes() {
  return ROUTE_CLASSIFICATIONS.filter(
    item =>
      item.kind !== ROUTE_KIND.REDIRECT &&
      item.kind !== ROUTE_KIND.DYNAMIC_DETAIL &&
      !item.route.includes('[')
  ).map(item => item.route);
}

/** 한 화면·한 크기의 관찰값 → 실패 설명 목록 */
export function findProblems(view, probe) {
  const problems = [];
  if (probe.fatal) return [`화면을 열지 못함: ${probe.fatal}`];
  if (probe.overflowX > 1) problems.push(`가로로 ${probe.overflowX}px 넘침`);
  if (!view.full) return problems;
  if (probe.status >= 500) problems.push(`서버 응답 ${probe.status}`);
  if (probe.pageErrors?.length) problems.push(`화면 오류: ${probe.pageErrors[0]}`);
  if (!probe.hasMain) problems.push('본문 영역(main)이 없음');
  if (!probe.hasHeading) problems.push('제목(h1)이 없음');
  if (probe.unlabeled?.length)
    problems.push(`이름 없는 입력·버튼 ${probe.unlabeled.length}개: ${probe.unlabeled[0]}`);
  if (probe.duplicateIds?.length) problems.push(`중복 id: ${probe.duplicateIds.join(', ')}`);
  if (probe.keyboard) {
    const { moved, hidden, noIndicator } = probe.keyboard;
    if (moved < 3) problems.push(`Tab 이동이 ${moved}곳에서 멈춤`);
    if (hidden.length) problems.push(`보이지 않는 곳으로 초점 이동: ${hidden[0]}`);
    if (noIndicator.length)
      problems.push(`초점 표시 없음 ${noIndicator.length}곳: ${noIndicator[0]}`);
  }
  return problems;
}

/**
 * 두 번 저장한 계산 스타일 비교.
 * @param {Record<string, Record<string, string[]>>} before 화면 → 요소 경로 → 속성값
 * @returns {{ route: string, changed: number, missing: number, added: number, samples: string[] }[]}
 */
export function compareStyleSnapshots(before, after, props, { maxSamples = 5 } = {}) {
  const out = [];
  for (const route of Object.keys(before)) {
    const a = before[route];
    const b = after[route] ?? {};
    let changed = 0;
    let missing = 0;
    const samples = [];
    for (const [path, values] of Object.entries(a)) {
      const other = b[path];
      if (!other) {
        missing += 1;
        continue;
      }
      const diff = values.findIndex((value, i) => value !== other[i]);
      if (diff < 0) continue;
      changed += 1;
      if (samples.length < maxSamples)
        samples.push(`${path} ${props[diff]}: ${values[diff]} → ${other[diff]}`);
    }
    const added = Object.keys(b).filter(path => !a[path]).length;
    if (changed || missing || added) out.push({ route, changed, missing, added, samples });
  }
  return out;
}
