import { readAuditLog } from '@/lib/server/audit-log';
import { assertLocalRequest, RequestNotLocalError } from '@/lib/server/request-guard';
import { assertAuthenticatedRequest, SessionAuthenticationError } from '@/lib/server/session-auth';
import { measureApi } from '@/lib/server/ops/metrics';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET ?limit=… → 서버 삭제·복원·충돌 해결 이력(최신순). 읽기 전용. */
async function handleGET(request) {
  try {
    assertLocalRequest(request);
    assertAuthenticatedRequest(request);
    const { searchParams } = new URL(request.url);
    const entries = readAuditLog({ limit: searchParams.get('limit') });
    return Response.json({ ok: true, entries, checkedAt: new Date().toISOString() });
  } catch (error) {
    if (error instanceof RequestNotLocalError) {
      return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
    }
    if (error instanceof SessionAuthenticationError) {
      return Response.json({ ok: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }
    console.error('[api/db/audit] 조회 실패');
    return Response.json(
      { ok: false, error: '이력을 불러오지 못했습니다.', checkedAt: new Date().toISOString() },
      { status: 500 }
    );
  }
}

export async function GET(request) {
  return measureApi('db/audit GET', () => handleGET(request));
}
