/**
 * 검사용 격리 사이트: 최신 DB 백업을 임시 클러스터에 복원하고, 별도 빌드를 서버 쓰기 거부 상태로 띄운다.
 * 운영 DB·평소 사이트(.next, 3000번 포트)·실제 로그인 파일은 쓰지 않는다.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = process.cwd();
const NEXT = join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const VERIFY = join(ROOT, 'prisma', 'verify-db-restore.mjs');

export function runNode(args, env = {}) {
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error(`실패: node ${args.join(' ')}`);
}

function isPortBusy(port) {
  return new Promise(resolve => {
    const socket = net.createConnection(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

/** 빌드가 고치는 추적 파일(jsconfig 등)이 없도록 별도 폴더에만 쓴다. */
export function buildSite(distDir) {
  runNode([NEXT, 'build'], { NEXT_DIST_DIR: distDir });
}

/**
 * @returns {Promise<{ base: string, password: string, authStatePath: string, stop: () => void }>}
 */
export async function startIsolatedSite({ port, distDir, build = true }) {
  if (await isPortBusy(port)) throw new Error(`${port}번 포트가 이미 사용 중입니다.`);
  const work = mkdtempSync(join(tmpdir(), 'rnd-qa-'));
  const envFile = join(work, 'restore.json');
  let server = null;
  let restored = false;
  const stop = () => {
    server?.kill();
    if (restored) runNode([VERIFY, '--cleanup', envFile]);
    restored = false;
    rmSync(work, { recursive: true, force: true });
  };
  try {
    runNode([VERIFY, '--keep', '--env-out', envFile]);
    restored = true;
    const { url } = JSON.parse(readFileSync(envFile, 'utf8'));
    if (build) buildSite(distDir);
    const authStatePath = join(work, 'auth.json');
    server = spawn(process.execPath, [NEXT, 'start', '-H', '127.0.0.1', '-p', String(port)], {
      cwd: ROOT,
      env: {
        ...process.env,
        DATABASE_URL: url,
        NEXT_DIST_DIR: distDir,
        RND_SANDBOX_REJECT_WRITES: '1',
        RND_OPS_SCHEDULER: '0',
        RND_AUTH_STATE_PATH: authStatePath,
      },
      stdio: 'ignore',
    });
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; ; i += 1) {
      try {
        await fetch(`${base}/api/ping`);
        break;
      } catch (error) {
        if (i >= 90) throw error;
        await new Promise(done => setTimeout(done, 1000));
      }
    }
    return { base, password: `Qa-${randomBytes(12).toString('hex')}`, authStatePath, stop };
  } catch (error) {
    stop();
    throw error;
  }
}

/** 서버의 업무 데이터를 이 브라우저로 불러온다(이미 불러온 프로필이면 건너뛴다). */
export async function hydrateBrowser(page, base) {
  await page.goto(`${base}/settings/sync`, { waitUntil: 'networkidle' });
  const done = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('v3:server-hydrate:last') || 'null'));
  if ((await done())?.ok) return await done();
  await page.getByRole('button', { name: '서버에서 불러오기' }).first().click();
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('v3:server-hydrate:last') || 'null')?.finishedAt,
    null,
    { timeout: 900_000, polling: 2000 }
  );
  await page.waitForTimeout(3000);
  const result = await done();
  if (!result.ok) throw new Error('서버에서 불러오기에 실패했습니다.');
  return result;
}
