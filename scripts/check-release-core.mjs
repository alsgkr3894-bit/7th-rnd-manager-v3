/** 배포 전 검사의 단계 목록과 결과 요약. */
const BIN = {
  eslint: 'node_modules/eslint/bin/eslint.js',
  jest: 'node_modules/jest/bin/jest.js',
  prettier: 'node_modules/prettier/bin/prettier.cjs',
};

export function releaseSteps({ screens = false } = {}) {
  const steps = [
    { name: '코드 형식', args: [BIN.prettier, '--check', '.', '--log-level', 'warn'] },
    { name: 'lint', args: [BIN.eslint, '.', '--max-warnings=0'] },
    {
      name: '테스트',
      args: [
        '--experimental-vm-modules',
        BIN.jest,
        '--testPathPattern=__tests__',
        '--no-coverage',
        '--runInBand',
        '--silent',
      ],
    },
    { name: '문서 수치', args: ['scripts/site-status-audit.mjs'] },
    { name: '화면 크기 예산', args: ['scripts/bundle-budget.mjs'] },
    { name: '화면 간 원가 일치', args: ['scripts/audit-recipe-cost.mjs'] },
    { name: '최신 백업 복원', args: ['prisma/verify-db-restore.mjs'] },
  ];
  if (screens) steps.push({ name: '화면 자동 검사', args: ['scripts/qa-screens.mjs'] });
  return steps;
}

export function summarizeSteps(results) {
  const lines = results.map(r => `${r.ok ? '통과' : '실패'}  ${r.name} — ${r.seconds}초`);
  const failed = results.filter(r => !r.ok);
  lines.push(
    failed.length
      ? `실패 ${failed.length}건: ${failed.map(r => r.name).join(', ')}`
      : '모든 검사 통과'
  );
  return { lines, ok: failed.length === 0 };
}
