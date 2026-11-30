import { getPrismaClient } from '@/lib/server/prisma';
import { readSystemStatus } from '@/lib/server/ops/status';
import { measureApi } from '@/lib/server/ops/metrics';
import { appendOpsLog } from '@/lib/server/ops/log';
import { assertLocalRequest, RequestNotLocalError } from '@/lib/server/request-guard';
import { assertAuthenticatedRequest, SessionAuthenticationError } from '@/lib/server/session-auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function getStatus(request) {
  try {
    assertLocalRequest(request);
    assertAuthenticatedRequest(request);
    return Response.json(await readSystemStatus({ prisma: getPrismaClient() }));
  } catch (error) {
    if (error instanceof RequestNotLocalError) {
      return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
    }
    if (error instanceof SessionAuthenticationError) {
      return Response.json({ ok: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }
    appendOpsLog('api', 'status-failed', { name: error?.name || 'Error' });
    return Response.json({ ok: false, error: '시스템 상태를 읽지 못했습니다.' }, { status: 503 });
  }
}

export async function GET(request) {
  return measureApi('db/status GET', () => getStatus(request));
}
