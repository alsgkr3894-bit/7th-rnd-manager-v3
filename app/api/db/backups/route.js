import {
  BackupBusyError,
  createLocalDbBackup,
  listLocalDbBackups,
} from '@/lib/server/local-db-backups';
import { assertLocalRequest, RequestNotLocalError } from '@/lib/server/request-guard';
import {
  assertAdminRequest,
  assertAuthenticatedRequest,
  SessionAuthenticationError,
  SessionForbiddenError,
  VIEWER_FORBIDDEN_MESSAGE,
} from '@/lib/server/session-auth';
import { measureApi } from '@/lib/server/ops/metrics';
import { nudgeOpsTick } from '@/lib/server/ops/runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function forbidden() {
  return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
}

function unauthorized() {
  return Response.json({ ok: false, error: '로그인이 필요합니다.' }, { status: 401 });
}

async function handleGET(request) {
  try {
    assertLocalRequest(request);
    assertAuthenticatedRequest(request);
    return Response.json(listLocalDbBackups());
  } catch (error) {
    if (error instanceof RequestNotLocalError) return forbidden();
    if (error instanceof SessionAuthenticationError) return unauthorized();
    console.error('[api/db/backups] 목록 조회 실패');
    return Response.json(
      {
        ok: false,
        error: '백업 목록을 불러오지 못했습니다.',
        checkedAt: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}

async function handlePOST(request) {
  try {
    assertLocalRequest(request);
    assertAdminRequest(request);
    const result = await createLocalDbBackup();
    // 새 백업은 곧바로 복원 검증한다(운영 작업이 켜진 서버에서만)
    nudgeOpsTick();
    return Response.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof RequestNotLocalError) return forbidden();
    if (error instanceof SessionAuthenticationError) return unauthorized();
    if (error instanceof SessionForbiddenError) {
      return Response.json({ ok: false, error: VIEWER_FORBIDDEN_MESSAGE }, { status: 403 });
    }
    if (error instanceof BackupBusyError) {
      return Response.json(
        { ok: false, error: '다른 백업이 진행 중입니다. 잠시 뒤 다시 시도해 주세요.' },
        { status: 409 }
      );
    }
    console.error('[api/db/backups] 백업 생성 실패');
    return Response.json(
      {
        ok: false,
        error: '백업 생성에 실패했습니다.',
        checkedAt: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}

export async function GET(request) {
  return measureApi('db/backups GET', () => handleGET(request));
}

export async function POST(request) {
  return measureApi('db/backups POST', () => handlePOST(request));
}
