/**
 * lib/backup/restore-health.js — 복원 뒤의 건강검사 판정 (순수 함수).
 * "파일이 그대로 적용됐는가"와 "업무 데이터가 서로 맞는가"를 따로 판정한다.
 */
import { ISSUE_SOURCES } from '@/lib/issues/build';

/** 앱이 스스로 행을 더할 수 있는 저장소 — 백업보다 많은 것은 문제가 아니다 */
export const APP_WRITTEN_STORES = new Set(['work_log', 'settings']);

/**
 * 백업에 담긴 저장소의 행 수와 복원 직후의 행 수를 비교한다.
 * 백업에 없는 저장소와, 비-main 브랜드에서 건너뛰는 공용 저장소는 비교하지 않는다.
 */
export function compareRestoredCounts({
  backupStores = {},
  counts = {},
  knownStores,
  sharedStores,
  isMain,
}) {
  const known = new Set(knownStores);
  const mismatches = [];
  let checked = 0;
  for (const [store, rows] of Object.entries(backupStores)) {
    if (!known.has(store) || !Array.isArray(rows)) continue;
    if (!isMain && sharedStores.has(store)) continue;
    checked += 1;
    const expected = rows.length;
    const actual = counts[store] ?? 0;
    if (actual === expected) continue;
    if (APP_WRITTEN_STORES.has(store) && actual > expected) continue;
    mismatches.push({ store, expected, actual });
  }
  return { checked, mismatches };
}

/** 통합 이슈함 수집 결과와 원가 점검 결과 → 복원 전후를 비교할 숫자 */
export function summarizeMetrics({ issues = null, cost = null } = {}) {
  const count = filter => (issues ? issues.items.filter(filter).length : null);
  const report = cost?.report;
  const exact = report
    ? [
        ...report.불일치목록,
        ...report.보고서출력.원가표_vs_메뉴마스터_불일치,
        ...report.보고서출력.레시피시트_vs_원가표_불일치,
        ...report.보고서출력.단가가_식자재와_다른_줄,
      ]
    : null;
  const failed = [
    ...(issues ? issues.failed.map(entry => entry.label) : ISSUE_SOURCES.map(s => s.label)),
    ...(cost ? [] : ['원가 점검']),
  ];
  return {
    costMismatches: exact ? exact.length : null,
    costMenus: report ? report.보고서출력.원가표_메뉴마스터_비교건수 : null,
    brokenRefs: count(item => item.id.startsWith('refs:broken:')),
    discontinuedRefs: count(item => item.id.startsWith('refs:discontinued:')),
    ingredientIssues: count(item => item.source === 'ingredient'),
    recipeIssues: count(item => item.source === 'recipe'),
    failed,
  };
}

// 백업 내용에 따라 달라지는 것이 당연한 숫자 — 문제로 판정하지 않고 전후만 보여 준다
const INFO_METRICS = [
  { key: 'costMenus', label: '원가를 계산한 메뉴', href: '/cost/all-summary' },
  { key: 'ingredientIssues', label: '식자재 이슈', href: '/ingredient/manage?view=issues' },
  { key: 'recipeIssues', label: '메뉴 레시피 이슈', href: '/issues' },
  { key: 'discontinuedRefs', label: '단종·제외 식자재 사용', href: '/issues' },
];

function fileVerdict({ counts, errors }) {
  const realErrors = (errors || []).filter(
    error =>
      !['__shared_skipped__', '__legacy_skipped__', 'server_store_sync'].includes(error?.store)
  );
  if (!counts) return { status: 'unknown', mismatches: [], errors: realErrors.length, checked: 0 };
  const status = counts.mismatches.length || realErrors.length ? 'problem' : 'ok';
  return {
    status,
    mismatches: counts.mismatches,
    errors: realErrors.length,
    checked: counts.checked,
  };
}

function syncProblems({ sync, guardBlocked, errors }) {
  const problems = [];
  const add = label => problems.push({ label, href: '/settings/status' });
  if (guardBlocked || (sync && sync.enabled === false)) {
    add('복원한 데이터를 서버로 보내지 않음');
    return problems;
  }
  if ((errors || []).some(error => error?.store === 'server_store_sync')) add('서버 저장 실패');
  if (sync?.deadLetters > 0) add(`서버가 거절한 변경 ${sync.deadLetters}건`);
  if (sync?.pending > 0) add(`서버에 아직 못 보낸 변경 ${sync.pending}건`);
  return problems;
}

function businessVerdict({ after, sync, guardBlocked, errors }) {
  const problems = syncProblems({ sync, guardBlocked, errors });
  if (!after) return { status: problems.length ? 'problem' : 'unknown', problems };
  if (after.costMismatches > 0) {
    problems.push({
      label: `화면마다 다른 원가 ${after.costMismatches}건`,
      href: '/cost/all-summary',
    });
  }
  if (after.brokenRefs > 0) {
    problems.push({
      label: `식자재에 없는 제품코드를 쓰는 곳 ${after.brokenRefs}곳`,
      href: '/issues',
    });
  }
  if (after.failed.length > 0) {
    problems.push({ label: `계산·조회 실패: ${after.failed.join(', ')}`, href: '/issues' });
  }
  return { status: problems.length ? 'problem' : 'ok', problems };
}

/**
 * @param {{ counts: object|null, errors?: object[], before?: object|null, after?: object|null,
 *   sync?: object|null, guardBlocked?: boolean }} input
 */
export function evaluateRestoreHealth(input) {
  const { before = null, after = null } = input;
  const info = after
    ? INFO_METRICS.map(({ key, label, href }) => ({
        label,
        href,
        before: before?.[key] ?? null,
        after: after[key],
      }))
    : [];
  return { file: fileVerdict(input), business: businessVerdict(input), info };
}
