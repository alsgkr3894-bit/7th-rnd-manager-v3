/**
 * scripts/check-release.mjs — 변경을 올리기 전에 한 번에 돌리는 검사.
 *
 *   npm run check:release                # 형식·lint·테스트·문서 수치·크기 예산·원가·백업 복원 (몇 분)
 *   npm run check:release -- --screens   # 위 + 모든 화면 자동 검사 (10분 이상)
 *
 * 하나가 실패해도 끝까지 돌리고 마지막에 모아 보여준다. 운영 DB는 읽기만 한다.
 */
import { spawnSync } from 'node:child_process';

import { releaseSteps, summarizeSteps } from './check-release-core.mjs';

const results = [];
for (const step of releaseSteps({ screens: process.argv.includes('--screens') })) {
  console.log(`\n=== ${step.name}`);
  const started = Date.now();
  const run = spawnSync(process.execPath, step.args, { stdio: 'inherit' });
  results.push({
    name: step.name,
    ok: run.status === 0,
    seconds: Math.round((Date.now() - started) / 1000),
  });
}
const { lines, ok } = summarizeSteps(results);
console.log(`\n${lines.join('\n')}`);
process.exitCode = ok ? 0 : 1;
