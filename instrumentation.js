/**
 * Next.js가 서버를 시작할 때 한 번 부른다. 성능 측정과 운영 작업(자동 백업·복원 검증)을 켠다.
 * 운영 작업은 평소 시작 스크립트(scripts/start-next-dev-server.mjs)로 켠 서버에서만 동작한다.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startOpsRuntime } = await import('./lib/server/ops/runtime');
    startOpsRuntime();
  }
}
