import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appendAuditLog, readAuditLog } from '../../lib/server/audit-log.js';
import { applyStoreRowOperations } from '../../lib/server/store-row-sync.js';

let dir;
let path;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rnd-audit-'));
  path = join(dir, 'audit.jsonl');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

// 삭제된 행 수를 돌려주는 가짜 prisma
function fakePrisma({ deleteCount = 0 } = {}) {
  const tx = {
    brand: { upsert: async () => {} },
    storeRow: { findUnique: async () => null, deleteMany: async () => ({ count: deleteCount }) },
    serverSetting: {
      createManyAndReturn: async ({ data }) => data.map(row => ({ key: row.key })),
      deleteMany: async () => ({ count: 0 }),
      findMany: async () => [],
    },
    $executeRaw: async () => 1,
    $queryRaw: async sql => sql.values.filter((_, i) => i % 3 === 0).map(key => ({ key })),
  };
  return { $transaction: async work => work(tx) };
}

describe('감사 이력 파일', () => {
  test('작업을 한 줄씩 남기고 최신순으로 읽는다', () => {
    appendAuditLog('store.clear', { storeName: 'menu_master', count: 95 }, { path });
    appendAuditLog(
      'conflict.resolve',
      { storeName: 'sample_records', resolution: 'keep-base' },
      { path }
    );
    const entries = readAuditLog({ path });
    expect(entries.map(entry => entry.action)).toEqual(['conflict.resolve', 'store.clear']);
    expect(entries[1]).toMatchObject({ storeName: 'menu_master', count: 95 });
    expect(typeof entries[0].at).toBe('string');
  });

  test('숫자·문자·불리언만 남기고 중첩 객체(데이터 내용)는 버린다', () => {
    appendAuditLog(
      'store.clear',
      { storeName: 'menu_master', data: { secret: 1 }, rows: [1, 2], ok: true },
      { path }
    );
    const [entry] = readAuditLog({ path });
    expect(entry).toMatchObject({ storeName: 'menu_master', ok: true });
    expect(entry).not.toHaveProperty('data');
    expect(entry).not.toHaveProperty('rows');
  });

  test('파일이 가득 차면 보관 파일로 넘기고 이어서 읽는다', () => {
    const options = { path, maxBytes: 200, archives: 2 };
    for (let i = 0; i < 12; i += 1)
      appendAuditLog('store.clear', { storeName: `s${i}`, count: i }, options);
    expect(existsSync(`${path}.1`)).toBe(true);
    // 보관은 2개까지만 — 오래된 것부터 사라진다
    expect(existsSync(`${path}.3`)).toBe(false);
    const entries = readAuditLog({ ...options, limit: 500 });
    expect(entries[0].storeName).toBe('s11');
    expect(entries.length).toBeGreaterThan(3);
  });

  test('깨진 줄이 있어도 나머지를 읽고, 파일이 없으면 빈 목록', () => {
    expect(readAuditLog({ path })).toEqual([]);
    appendAuditLog('store.clear', { storeName: 'a' }, { path });
    appendFileSync(path, '{깨진 줄\n');
    expect(readAuditLog({ path })).toHaveLength(1);
  });

  test('쓸 수 없는 경로여도 던지지 않는다', () => {
    expect(() =>
      appendAuditLog(
        'store.clear',
        { storeName: 'a' },
        { path: join(dir, 'no', 'such', 'dir', 'x') }
      )
    ).not.toThrow();
  });
});

describe('서버 저장 요청의 감사 이벤트', () => {
  const run = (operations, count) =>
    applyStoreRowOperations(fakePrisma({ deleteCount: count }), { operations });

  test('저장소 비우기는 실제 지운 행 수와 함께 이벤트로 돌려준다', async () => {
    const result = await run([{ type: 'clear', storeName: 'price_rows' }], 3386);
    expect(result.auditEvents).toEqual([
      { action: 'store.clear', storeName: 'price_rows', brandId: 'main', count: 3386 },
    ]);
  });

  test('10건 이상 지우면 대량 삭제로, 그 미만이면 기록하지 않는다', async () => {
    const del = n =>
      Array.from({ length: n }, (_, i) => ({
        type: 'delete',
        storeName: 'cost_ingredients',
        recordKey: String(i + 1),
      }));
    const many = await run(del(12), 12);
    expect(many.auditEvents).toEqual([
      {
        action: 'store.bulk-delete',
        storeName: 'cost_ingredients',
        brandId: 'main',
        count: 12,
        requested: 12,
      },
    ]);
    const few = await run(del(3), 3);
    expect(few.auditEvents).toEqual([]);
  });

  test('저장만 하는 요청은 이벤트가 없다', async () => {
    const result = await run(
      [{ type: 'upsert', storeName: 'cost_ingredients', recordKey: '1', data: { id: 1 } }],
      0
    );
    expect(result.auditEvents).toEqual([]);
  });
});

describe('라우트 연결', () => {
  test('store-rows·conflicts 라우트가 이력을 적고, 응답에는 이벤트를 싣지 않는다', () => {
    const storeRows = readFileSync('app/api/db/store-rows/route.js', 'utf8');
    expect(storeRows).toContain('appendAuditLog(action');
    expect(storeRows).toContain('const { auditEvents = [], ...result }');
    expect(readFileSync('app/api/db/conflicts/route.js', 'utf8')).toContain(
      "appendAuditLog('conflict.resolve'"
    );
    const audit = readFileSync('app/api/db/audit/route.js', 'utf8');
    expect(audit).toContain('assertAuthenticatedRequest(request)');
    expect(audit).not.toContain('export async function POST');
  });

  test('테스트는 저장소 루트의 실제 이력 파일을 건드리지 않는다', () => {
    expect(process.env.RND_AUDIT_LOG_PATH).toContain('rnd-audit-log-test-');
    expect(readFileSync('.gitignore', 'utf8')).toContain('/.audit-log.jsonl');
  });
});
