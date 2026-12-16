import { StoreRowValidationError } from '@/lib/server/store-row-sync';
import { listStoreRowConflicts, resolveStoreRowConflict } from '@/lib/server/store-row-conflicts';
import { getPrismaClient } from '@/lib/server/prisma';
import { assertLocalRequest, RequestNotLocalError } from '@/lib/server/request-guard';
import { readLimitedJson, RequestBodyTooLargeError } from '@/lib/server/request-body-limit';
import {
  assertAdminRequest,
  assertAuthenticatedRequest,
  SessionAuthenticationError,
  SessionForbiddenError,
  VIEWER_FORBIDDEN_MESSAGE,
} from '@/lib/server/session-auth';
import { measureApi } from '@/lib/server/ops/metrics';
import { appendAuditLog } from '@/lib/server/audit-log';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function forbidden() {
  return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
}

function unauthorized() {
  return Response.json({ ok: false, error: '로그인이 필요합니다.' }, { status: 401 });
}

/**
 * GET  ?brandId=…&limit=…  → 충돌로 갈라진 행과 원본과의 필드별 차이
 * POST {brandId, storeName, forkedKey, resolution: 'keep-base'|'adopt-fork'} → 한 건 해결
 */
async function handleGET(request) {
  try {
    assertLocalRequest(request);
    assertAuthenticatedRequest(request);
    const { searchParams } = new URL(request.url);
    const result = await listStoreRowConflicts(getPrismaClient(), {
      brandId: searchParams.get('brandId'),
      limit: searchParams.get('limit'),
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof RequestNotLocalError) return forbidden();
    if (error instanceof SessionAuthenticationError) return unauthorized();
    console.error('[api/db/conflicts] 조회 실패');
    return Response.json(
      { ok: false, error: '충돌 목록을 불러오지 못했습니다.', checkedAt: new Date().toISOString() },
      { status: 503 }
    );
  }
}

async function handlePOST(request) {
  try {
    assertLocalRequest(request);
    assertAdminRequest(request);
    // 샌드박스 서버는 실서버 DB를 공유하므로 쓰기를 받지 않는다(store-rows와 같은 이중 안전장치)
    if (process.env.RND_SANDBOX_REJECT_WRITES === '1') {
      return Response.json(
        { ok: false, error: '샌드박스 서버는 쓰기를 받지 않습니다.' },
        { status: 403 }
      );
    }
    const payload = await readLimitedJson(request);
    const result = await resolveStoreRowConflict(getPrismaClient(), payload);
    appendAuditLog('conflict.resolve', {
      storeName: result.storeName,
      brandId: result.brandId,
      resolution: result.resolution,
      baseKey: result.baseKey,
    });
    return Response.json(result);
  } catch (error) {
    if (error instanceof RequestNotLocalError) return forbidden();
    if (error instanceof SessionAuthenticationError) return unauthorized();
    if (error instanceof SessionForbiddenError) {
      return Response.json({ ok: false, error: VIEWER_FORBIDDEN_MESSAGE }, { status: 403 });
    }
    if (error instanceof RequestBodyTooLargeError || error?.name === 'RequestBodyTooLargeError') {
      return Response.json({ ok: false, error: '요청 데이터가 너무 큽니다.' }, { status: 413 });
    }
    if (error instanceof StoreRowValidationError || error?.name === 'StoreRowValidationError') {
      return Response.json(
        { ok: false, error: '이미 해결됐거나 해결할 수 없는 항목입니다.' },
        { status: 400 }
      );
    }
    console.error('[api/db/conflicts] 해결 실패');
    return Response.json(
      { ok: false, error: '충돌을 해결하지 못했습니다.', checkedAt: new Date().toISOString() },
      { status: 503 }
    );
  }
}

export async function GET(request) {
  return measureApi('db/conflicts GET', () => handleGET(request));
}

export async function POST(request) {
  return measureApi('db/conflicts POST', () => handlePOST(request));
}
