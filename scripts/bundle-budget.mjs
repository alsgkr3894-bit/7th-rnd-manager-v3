/**
 * scripts/bundle-budget.mjs — 화면별 첫 로딩 크기 예산.
 *
 *   npm run audit:bundle              # 빌드(.next-check) 후 scripts/bundle-budget.json과 비교
 *   npm run audit:bundle -- --update  # 지금 크기를 새 기준으로 저장
 *   npm run audit:bundle -- --dist .next   # 이미 만든 빌드를 그대로 검사
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { compareBudget, measureBuild } from './bundle-budget-core.mjs';
import { buildSite } from './isolated-site.mjs';

const BASELINE = fileURLToPath(new URL('./bundle-budget.json', import.meta.url));
const argv = process.argv.slice(2);
const distArg = argv.includes('--dist') ? argv[argv.indexOf('--dist') + 1] : null;
const dist = distArg ?? '.next-check';

try {
  if (!distArg) buildSite(dist);
  const current = measureBuild(dist);
  if (argv.includes('--update')) {
    writeFileSync(BASELINE, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`기준 저장: 화면 ${Object.keys(current).length}개`);
  } else {
    const { failures, warnings } = compareBudget(
      current,
      JSON.parse(readFileSync(BASELINE, 'utf8'))
    );
    for (const text of warnings) console.log(`경고  ${text}`);
    for (const text of failures) console.log(`초과  ${text}`);
    console.log(
      `화면 ${Object.keys(current).length}개 검사 · 초과 ${failures.length} · 경고 ${warnings.length}`
    );
    if (failures.length) process.exitCode = 1;
  }
} finally {
  if (!distArg) rmSync(dist, { recursive: true, force: true });
}
