import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';

const prismaUsed = jest.fn();
jest.unstable_mockModule('@/lib/server/prisma', () => ({
  getPrismaClient: () => {
    prismaUsed();
    throw new Error('DB에 닿으면 안 된다');
  },
}));

let dir;
let auth;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'rnd-viewer-api-'));
  process.env.RND_AUTH_STATE_PATH = join(dir, 'auth.json');
  auth = await import('@/lib/server/session-auth');
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  auth.createLoginChallenge();
  auth.bootstrapPassword({
    password: '1234',
    setupToken: readFileSync(auth.setupTokenPath(), 'utf8').trim(),
  });
  warn.mockRestore();
});
afterAll(() => {
  delete process.env.RND_AUTH_STATE_PATH;
  rmSync(dir, { recursive: true, force: true });
});

const cookieFor = role => auth.issueSessionCookie({ role }).split(';')[0];
const post = (path, cookie) =>
  new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { host: 'localhost:3000', cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ operations: [], values: { 'v3:note-sort': 'new' } }),
  });

describe('조회자 세션은 쓰기 API에서 403', () => {
  test.each([
    ['/api/db/store-rows', '@/app/api/db/store-rows/route.js'],
    ['/api/db/settings', '@/app/api/db/settings/route.js'],
    ['/api/db/backups', '@/app/api/db/backups/route.js'],
    ['/api/db/conflicts', '@/app/api/db/conflicts/route.js'],
  ])('%s POST', async (path, module) => {
    const { POST } = await import(module);
    const response = await POST(post(path, cookieFor('viewer')));

    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain('조회자');
    expect(prismaUsed).not.toHaveBeenCalled();
  });

  test('관리자 세션은 같은 요청이 권한 검사를 통과한다', async () => {
    const { POST } = await import('@/app/api/db/store-rows/route.js');
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const response = await POST(post('/api/db/store-rows', cookieFor('admin')));
    quiet.mockRestore();

    expect(response.status).not.toBe(403);
  });
});
