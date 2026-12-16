import { StoreRowValidationError, applyStoreRowOperations } from '@/lib/server/store-row-sync';
import {
  normalizeStoreRowQuery,
  readStoreRowManifest,
  readStoreRowPage,
} from '@/lib/server/store-row-read';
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

/**
 * 저장된 store_rows 를 브라우저로 내려준다.
 * - `?manifest=1&brandId=…` → 스토어별 행 수/분기행 수 요약
 * - `?brandId=…&storeName=…&after=…` → recordKey 커서 기반 한 페이지
 */
async function handleGET(request) {
  try {
    assertLocalRequest(request);
    assertAuthenticatedRequest(request);
    const { searchParams } = new URL(request.url);

    if (searchParams.get('manifest') === '1') {
      const manifest = await readStoreRowManifest(getPrismaClient(), {
        brandId: searchParams.get('brandId'),
      });
      return Response.json(manifest);
    }

    const page = await readStoreRowPage(getPrismaClient(), normalizeStoreRowQuery(searchParams));
    return Response.json(page);
  } catch (error) {
    if (error instanceof RequestNotLocalError) {
      return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
    }
    if (error instanceof SessionAuthenticationError) {
      return Response.json({ ok: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }
    console.error('[api/db/store-rows] 조회 실패');
    return Response.json(
      {
        ok: false,
        error: '스토어 데이터 조회에 실패했습니다.',
        checkedAt: new Date().toISOString(),
      },
      // 잘못된 요청은 400, DB 장애 등은 503 — 화면이 원인을 구분하고 다시 시도할 수 있게
      { status: error instanceof StoreRowValidationError ? 400 : 503 }
    );
  }
}

// 샌드박스(scripts/dev-sandbox.mjs)에서 RND_SANDBOX_REJECT_WRITES=1로 켠다. 브라우저 쪽
// 읽기전용 강제(lib/db/sync-mode.js NEXT_PUBLIC_SERVER_SYNC_FORCE_READONLY)를 우회해도
// (예: localStorage override, 다른 클라이언트) 서버가 한 번 더 거부하는 이중 안전장치 —
// 2026-09-17 샌드박스 브라우저가 실서버 Postgres에 테스트 데이터를 덮어쓴 사고 이후 추가.
function isSandboxWriteRejected() {
  return process.env.RND_SANDBOX_REJECT_WRITES === '1';
}

async function handlePOST(request) {
  try {
    assertLocalRequest(request);
    assertAdminRequest(request);
    if (isSandboxWriteRejected()) {
      return Response.json(
        { ok: false, error: '샌드박스 서버는 쓰기를 받지 않습니다.' },
        { status: 403 }
      );
    }
    const payload = await readLimitedJson(request);
    const { auditEvents = [], ...result } = await applyStoreRowOperations(
      getPrismaClient(),
      payload
    );
    // 저장이 끝난 뒤에 적는다 — 중간에 실패한(롤백된) 작업은 이력에 남지 않는다
    for (const { action, ...fields } of auditEvents) {
      appendAuditLog(action, { ...fields, requestUpserts: result.upserted });
    }
    return Response.json(result);
  } catch (error) {
    if (error instanceof RequestNotLocalError) {
      return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
    }
    if (error instanceof SessionAuthenticationError) {
      return Response.json({ ok: false, error: '로그인이 필요합니다.' }, { status: 401 });
    }
    if (error instanceof SessionForbiddenError) {
      return Response.json({ ok: false, error: VIEWER_FORBIDDEN_MESSAGE }, { status: 403 });
    }
    if (error instanceof RequestBodyTooLargeError || error?.name === 'RequestBodyTooLargeError') {
      return Response.json(
        { ok: false, error: '요청 데이터가 너무 큽니다. 여러 번으로 나누어 다시 시도해 주세요.' },
        { status: 413 }
      );
    }
    // 내부 오류 상세(DB 제약·컬럼명·경로 등)는 서버 로그에만 남기고 클라이언트에는 일반 메시지.
    console.error('[api/db/store-rows] 처리 실패');
    // 요청 자체가 잘못된 경우(검증 실패·깨진 JSON)만 400 — 클라이언트가 그 작업을 영구 거절로 격리한다.
    // DB 다운·연결 실패·교착 같은 서버 쪽 일시 오류는 503으로 답해 큐에 남겨 재시도하게 한다
    // (전엔 전부 400이라 Postgres가 잠깐 내려가면 그 사이 저장이 재시도 없이 버려졌다).
    // instanceof는 실행 환경(realm)이 다르면 어긋나므로 이름으로도 판별한다(깨진 JSON = SyntaxError)
    const badRequest =
      error instanceof StoreRowValidationError ||
      error?.name === 'StoreRowValidationError' ||
      error?.name === 'SyntaxError';
    return Response.json(
      {
        ok: false,
        error: '스토어 동기화 처리에 실패했습니다.',
        checkedAt: new Date().toISOString(),
      },
      { status: badRequest ? 400 : 503 }
    );
  }
}

export async function GET(request) {
  return measureApi('db/store-rows GET', () => handleGET(request));
}

export async function POST(request) {
  return measureApi('db/store-rows POST', () => handlePOST(request));
}
