import { describe, expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { circuitState, retryDelayFor } from '../../lib/ops/backoff.js';
import { classifyError } from '../../lib/ops/classify-error.js';
import { redact, redactText } from '../../lib/ops/redact.js';
import { buildStatusTiles, listOpsProblems } from '../../lib/ops/status-view.js';
import { buildDiagnostics } from '../../lib/ops/diagnostics.js';
import { planOpsTasks } from '../../lib/server/ops/plan.js';

// 점검 6단계: 운영 관측과 자동 복구
const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const HOUR = 3_600_000;
const NOW = Date.parse('2026-11-30T10:00:00.000Z');

describe('재시도 간격·회로 차단', () => {
  test('30초에서 두 배씩 늘고 5분에서 멈춘다', () => {
    expect([1, 2, 3, 4, 5, 20].map(n => retryDelayFor(n))).toEqual([
      30_000, 60_000, 120_000, 240_000, 300_000, 300_000,
    ]);
  });

  test('실패가 없으면 열리지 않고, 3회부터는 긴 대기', () => {
    expect(circuitState({}, NOW).open).toBe(false);
    const at = new Date(NOW - 2 * HOUR).toISOString();
    expect(circuitState({ failures: 1, lastFailureAt: at }, NOW).open).toBe(false);
    expect(circuitState({ failures: 3, lastFailureAt: at }, NOW).open).toBe(true);
    const old = new Date(NOW - 7 * HOUR).toISOString();
    expect(circuitState({ failures: 3, lastFailureAt: old }, NOW).open).toBe(false);
  });
});

describe('오류 분류', () => {
  const category = error => classifyError(error).category;
  test('상태코드와 오류 이름으로 원인을 나눈다', () => {
    expect(category({ status: 401 })).toBe('auth');
    expect(category({ status: 403 })).toBe('auth');
    expect(category({ status: 400 })).toBe('data');
    expect(category({ status: 429 })).toBe('network');
    expect(category({ status: 503 })).toBe('server');
    expect(category(new TypeError('Failed to fetch'))).toBe('network');
    expect(category({ name: 'QuotaExceededError' })).toBe('db-init');
    expect(category({ name: 'DataError' })).toBe('data');
    expect(category(new TypeError("Cannot read properties of null (reading 'x')"))).toBe('render');
    expect(category(new Error('뭔가'))).toBe('unknown');
    expect(category(undefined)).toBe('unknown');
  });

  test('결과에 원본 메시지를 담지 않고 할 일과 코드를 준다', () => {
    const info = classifyError(Object.assign(new Error('비밀번호=abc123 실패'), { status: 503 }));
    expect(info.code).toBe('server-503');
    expect(info.action).toBeTruthy();
    expect(JSON.stringify(info)).not.toContain('abc123');
  });
});

describe('가림 처리', () => {
  test('카드번호·비밀번호·세션 쿠키·접속 문자열·이메일·주소 인자를 가린다', () => {
    expect(redactText('카드 4111-1111-1111-1111 결제')).not.toContain('4111');
    expect(redactText('password=hunter22')).not.toContain('hunter22');
    expect(redactText('Cookie: v3:session=abc.def.ghi; x=1')).not.toContain('abc.def');
    expect(redactText('postgresql://user:s3cret@127.0.0.1/db')).not.toContain('s3cret');
    expect(redactText('메일 someone@example.com')).not.toContain('someone@');
    expect(redactText('http://localhost:3000/search?q=비밀')).toBe('http://localhost:3000/search');
  });

  test('민감한 키의 값은 통째로 가리고, 백업 파일 이름·시각은 남긴다', () => {
    const out = redact({
      token: 'abc',
      cardNumber: 1234,
      nested: [{ sessionId: 'zzz', latestName: 'backup-20261130-094827.dump' }],
      at: '2026-11-30T09:48:27.000Z',
    });
    expect(out.token).toBe('[가림]');
    expect(out.cardNumber).toBe('[가림]');
    expect(out.nested[0].sessionId).toBe('[가림]');
    expect(out.nested[0].latestName).toBe('backup-20261130-094827.dump');
    expect(out.at).toBe('2026-11-30T09:48:27.000Z');
  });
});

describe('운영 작업 계획', () => {
  const latest = hours => ({ name: 'a.dump', mtimeMs: NOW - hours * HOUR });
  test('20시간이 지나면 백업, 검증 결과가 없는 백업은 검증', () => {
    expect(planOpsTasks({ now: NOW, latest: latest(21), latestVerify: 'ok' })).toMatchObject({
      backup: true,
      verify: false,
    });
    expect(planOpsTasks({ now: NOW, latest: latest(1), latestVerify: 'missing' })).toMatchObject({
      backup: false,
      verify: true,
    });
    expect(planOpsTasks({ now: NOW, latest: null, latestVerify: 'missing' })).toMatchObject({
      backup: true,
      verify: false,
    });
  });

  test('실패 결과가 있는 백업은 다시 검증하지 않고, 연속 실패 중에는 기다린다', () => {
    expect(planOpsTasks({ now: NOW, latest: latest(1), latestVerify: 'failed' }).verify).toBe(
      false
    );
    const failing = {
      failures: 3,
      lastFailureAt: new Date(NOW - HOUR).toISOString(),
    };
    const plan = planOpsTasks({
      now: NOW,
      latest: latest(30),
      latestVerify: 'missing',
      state: { backup: failing, verify: failing },
    });
    expect(plan).toMatchObject({ backup: false, verify: false });
    expect(plan.reasons).toHaveLength(2);
  });
});

const healthyStatus = () => ({
  ok: true,
  db: { ok: true, latencyMs: 3 },
  backup: {
    latestAt: '2026-11-30T00:48:00.000Z',
    latestAgeHours: 2,
    stale: false,
    latestVerification: { ok: true },
    copy: { ok: true },
  },
  disk: {
    minFreeGb: 20,
    disks: [
      {
        role: 'backup',
        label: '원본 백업 드라이브',
        drive: 'C:',
        connected: true,
        freeGb: 600,
        low: false,
      },
    ],
  },
  scheduler: { enabled: true, backup: { failures: 0 }, verify: { failures: 0 } },
});

describe('상태 타일', () => {
  test('항목을 따로 보여주고 정상이면 문제가 없다', () => {
    const tiles = buildStatusTiles({
      online: true,
      app: { ok: true, latencyMs: 5 },
      status: healthyStatus(),
      idb: { ok: true, openMs: 2 },
      sync: { enabled: true, pending: 0, deadLetters: 0, consecutiveFailures: 0 },
      guard: { blocked: false },
    });
    expect(tiles.map(t => t.id)).toEqual([
      'internet',
      'app',
      'db',
      'idb',
      'sync',
      'backup',
      'verify',
      'copy',
      'disk-backup',
      'scheduler',
    ]);
    expect(tiles.every(t => t.tone === 'ok')).toBe(true);
    expect(listOpsProblems(healthyStatus())).toEqual([]);
  });

  test('백업 지연·검증 실패·디스크 부족·DB 끊김·연속 실패를 문제로 올린다', () => {
    const status = healthyStatus();
    status.db = { ok: false };
    status.backup.stale = true;
    status.backup.latestVerification = { ok: false };
    status.disk.disks[0] = { ...status.disk.disks[0], low: true, freeGb: 3 };
    status.scheduler.backup = { failures: 4, lastErrorCode: 'disk-full' };
    expect(listOpsProblems(status).map(t => t.id)).toEqual([
      'db',
      'backup',
      'verify',
      'disk-backup',
      'scheduler',
    ]);
  });

  test('USB 사본 드라이브를 빼면(연결 안 됨·사본 없음) 배너 문제로 올린다', () => {
    const status = healthyStatus();
    status.disk.disks.push({
      role: 'copy',
      label: '사본 백업 드라이브',
      drive: 'F:',
      connected: false,
      freeGb: null,
      low: false,
    });
    expect(listOpsProblems(status).map(t => t.id)).toEqual(['disk-copy']);

    status.backup.copy = { ok: false, reason: 'unavailable' };
    const ids = listOpsProblems(status).map(t => t.id);
    expect(ids).toEqual(['copy', 'disk-copy']);
    const copyTileRow = buildStatusTiles({ status }).find(t => t.id === 'copy');
    expect(copyTileRow.summary).toBe('드라이브 연결 안 됨');
  });

  test('막힌 브라우저·거절 작업·인터넷 끊김을 각각 구분한다', () => {
    const tiles = buildStatusTiles({
      online: false,
      app: { ok: false },
      sync: { enabled: true, pending: 3, deadLetters: 0, consecutiveFailures: 0 },
      guard: { blocked: true },
    });
    const byId = Object.fromEntries(tiles.map(t => [t.id, t]));
    expect(byId.internet.tone).toBe('warn');
    expect(byId.app.tone).toBe('error');
    expect(byId.sync.tone).toBe('error');
    expect(byId.db.tone).toBe('unknown');
  });
});

describe('진단 파일', () => {
  test('거절 작업은 저장소별 개수만, 레코드 키·오류 원문은 넣지 않는다', () => {
    const report = buildDiagnostics({
      deadLetters: [
        { storeName: 'menu_master', type: 'upsert', recordKey: '77', error: '비밀 내용' },
        { storeName: 'menu_master', type: 'upsert', recordKey: '78', error: '비밀 내용' },
      ],
      clientErrors: [{ at: 'x', area: 'page', category: 'render', code: 'render-TypeError' }],
    });
    expect(report.rejectedOperations).toEqual([
      { storeName: 'menu_master', type: 'upsert', count: 2 },
    ]);
    const text = JSON.stringify(report);
    expect(text).not.toContain('"77"');
    expect(text).not.toContain('비밀 내용');
  });
});

describe('화면 연결', () => {
  test('오류 화면은 원본 메시지를 보여주지 않고 분류 결과를 쓴다', () => {
    for (const file of [
      'components/ErrorBoundary.jsx',
      'app/_shared/RouteError.jsx',
      'app/error.jsx',
    ]) {
      const src = read(file);
      expect(src).toContain('classifyError');
      expect(src).toContain('recordClientError');
      expect(src).not.toMatch(/\{\s*msg\s*\}|\{\s*error\.message\s*\}/);
    }
    expect(read('app/error.jsx')).not.toContain('서버 연결 오류 감지됨');
  });

  test('홈 위젯은 하나씩 경계로 감싼다', () => {
    expect(read('components/home/HomeDashboardRows.jsx')).toContain('<WidgetBoundary');
    expect(read('app/page.jsx')).toContain('<WidgetBoundary name="action-center">');
  });

  test('상태 화면·알림·메뉴·시작 훅이 연결돼 있다', () => {
    expect(read('components/AppShell.jsx')).toContain('<OpsAlertBanner />');
    expect(read('lib/menu.js')).toContain("href: '/settings/status'");
    expect(read('instrumentation.js')).toContain('startOpsRuntime');
    expect(read('scripts/start-next-dev-server.mjs')).toContain('RND_OPS_SCHEDULER');
    expect(read('scripts/start-local-site.ps1')).toContain('/api/ping');
  });

  test('모든 DB·로그인 API가 응답 시간을 잰다', () => {
    for (const file of [
      'app/api/db/health/route.js',
      'app/api/db/backups/route.js',
      'app/api/db/store-rows/route.js',
      'app/api/db/settings/route.js',
      'app/api/db/status/route.js',
      'app/api/auth/session/route.js',
    ]) {
      expect(read(file)).toContain('measureApi(');
    }
  });
});
