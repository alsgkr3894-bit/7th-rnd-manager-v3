import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  compareRestoredCounts,
  evaluateRestoreHealth,
  summarizeMetrics,
} from '@/lib/backup/restore-health';
import { auditRecipeCost, COST_AUDIT_STORES } from '@/lib/cost/consistency-audit';

const read = path => readFileSync(resolve(path), 'utf8');
const context = {
  knownStores: ['menu_master', 'menu_dev_notes', 'work_log', 'settings'],
  sharedStores: new Set(['menu_dev_notes', 'work_log']),
  isMain: true,
};
const emptyData = () => Object.fromEntries(COST_AUDIT_STORES.map(name => [name, []]));
const synced = { enabled: true, pending: 0, deadLetters: 0 };
const cleanMetrics = {
  costMismatches: 0,
  costMenus: 3,
  brokenRefs: 0,
  discontinuedRefs: 2,
  ingredientIssues: 5,
  recipeIssues: 1,
  failed: [],
};
const evaluate = overrides =>
  evaluateRestoreHealth({
    counts: { checked: 3, mismatches: [] },
    errors: [],
    after: cleanMetrics,
    sync: synced,
    ...overrides,
  });

describe('복원 후 행 수 비교', () => {
  test('백업의 행 수와 다른 저장소만 알린다', () => {
    const result = compareRestoredCounts({
      ...context,
      backupStores: { menu_master: [{}, {}], menu_dev_notes: [], removed_store: [{}] },
      counts: { menu_master: 1, menu_dev_notes: 0 },
    });
    expect(result).toEqual({
      checked: 2,
      mismatches: [{ store: 'menu_master', expected: 2, actual: 1 }],
    });
  });

  test('다른 브랜드에서는 건너뛴 공용 저장소를 비교하지 않는다', () => {
    const result = compareRestoredCounts({
      ...context,
      isMain: false,
      backupStores: { menu_dev_notes: [{}], menu_master: [] },
      counts: { menu_dev_notes: 9 },
    });
    expect(result).toEqual({ checked: 1, mismatches: [] });
  });

  test('앱이 쓰는 저장소는 많아진 것은 넘어가고 모자란 것은 알린다', () => {
    const result = compareRestoredCounts({
      ...context,
      backupStores: { work_log: [{}], settings: [{}, {}] },
      counts: { work_log: 2, settings: 1 },
    });
    expect(result.mismatches).toEqual([{ store: 'settings', expected: 2, actual: 1 }]);
  });
});

describe('복원 건강검사 판정', () => {
  test('문제가 없으면 둘 다 정상이고 이슈 건수는 참고로만 둔다', () => {
    const result = evaluate({ before: { ...cleanMetrics, ingredientIssues: 9 } });
    expect(result.file.status).toBe('ok');
    expect(result.business).toEqual({ status: 'ok', problems: [] });
    expect(result.info.find(row => row.label === '식자재 이슈')).toMatchObject({
      before: 9,
      after: 5,
    });
  });

  test('행 수 불일치와 복원 실패는 파일 적용 문제다', () => {
    const mismatch = { checked: 1, mismatches: [{ store: 'a', expected: 1, actual: 0 }] };
    expect(evaluate({ counts: mismatch }).file.status).toBe('problem');
    expect(evaluate({ errors: [{ store: '__partial__' }] }).file.status).toBe('problem');
    expect(evaluate({ errors: [{ store: '__shared_skipped__' }] }).file.status).toBe('ok');
    expect(evaluate({ counts: null }).file.status).toBe('unknown');
  });

  test('서버 저장 실패는 파일 적용이 아니라 업무 정합성 문제다', () => {
    const result = evaluate({ errors: [{ store: 'server_store_sync' }] });
    expect(result.file.status).toBe('ok');
    expect(result.business.problems.map(p => p.label)).toEqual(['서버 저장 실패']);
  });

  test('원가 불일치·끊어진 연결·계산 실패·미전송·거절을 알린다', () => {
    const result = evaluate({
      after: { ...cleanMetrics, costMismatches: 2, brokenRefs: 1, failed: ['메뉴 품질'] },
      sync: { enabled: true, pending: 4, deadLetters: 1 },
    });
    expect(result.business.status).toBe('problem');
    expect(result.business.problems).toHaveLength(5);
  });

  test('보류되었거나 보낼 수 없으면 서버로 보내지 않는다고 알린다', () => {
    for (const overrides of [{ guardBlocked: true }, { sync: { ...synced, enabled: false } }]) {
      expect(evaluate(overrides).business.problems.map(p => p.label)).toEqual([
        '복원한 데이터를 서버로 보내지 않음',
      ]);
    }
  });

  test('검사하지 못한 것은 정상으로 보이지 않는다', () => {
    expect(evaluate({ after: null }).business.status).toBe('unknown');
  });

  test('수집에 실패한 숫자는 0이 아니라 없음이다', () => {
    const metrics = summarizeMetrics({});
    expect(metrics.costMismatches).toBeNull();
    expect(metrics.ingredientIssues).toBeNull();
    expect(metrics.failed).toContain('원가 점검');
  });
});

describe('원가 점검 공용 계산', () => {
  test('데이터가 없어도 계산하고 어긋남이 없다고 본다', () => {
    const { report, failed } = auditRecipeCost(emptyData());
    expect(failed).toBe(false);
    expect(report.최신단가파일).toBe('없음');
    expect(summarizeMetrics({ cost: { report } }).costMismatches).toBe(0);
  });

  test('명령줄 점검도 같은 함수를 쓴다', () => {
    expect(read('scripts/audit-recipe-cost.mjs')).toContain(
      'auditRecipeCost(data, { factor, jetteFactor })'
    );
  });
});

describe('복원 화면 연결', () => {
  const page = read('app/settings/restore/page.jsx');

  test('복원 전 상태를 읽고, 행 수는 작업 기록 전에 센다', () => {
    const order = [
      'await health.captureBefore()',
      'await importAll(',
      'readRestoredCounts()',
      "'RESTORE',",
      'health.start(',
    ].map(text => page.indexOf(text));
    expect(order.every(index => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test('서버 상태는 쌓인 작업을 보낸 뒤에 읽는다', () => {
    const data = read('lib/backup/restore-health-data.js');
    expect(data.indexOf('await drainServerStoreSyncQueue()')).toBeGreaterThan(0);
    expect(data.indexOf('await drainServerStoreSyncQueue()')).toBeLessThan(
      data.indexOf('sync: getServerStoreSyncStatus()')
    );
    expect(read('hooks/useRestoreHealth.js')).toContain('await readSyncState()');
  });

  test('검사 실패는 복원 결과와 따로 알린다', () => {
    const panel = read('components/settings/restore/RestoreHealthPanel.jsx');
    expect(panel).toContain('검사 못 함 — 복원 결과와는 별개입니다');
    expect(panel).toContain('새로고침하면 이 검사 결과는 사라집니다');
    expect(read('components/settings/restore/RestoreDoneCard.jsx')).toContain(
      '<RestoreHealthPanel health={health} onRecheck={onRecheck} />'
    );
  });
});
