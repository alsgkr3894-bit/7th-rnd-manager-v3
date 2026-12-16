import {
  assertLocalRequest,
  isLoopbackRequest,
  loginClientKey,
  RequestNotLocalError,
} from '@/lib/server/request-guard';
import { readLimitedJson, RequestBodyTooLargeError } from '@/lib/server/request-body-limit';
import {
  assertAuthenticatedRequest,
  AuthStateError,
  bootstrapPassword,
  changePassword,
  clearSessionCookie,
  createLoginChallenge,
  issueSessionCookie,
  isSessionConfigured,
  isViewerPasswordConfigured,
  LoginFailedError,
  LoginLockedError,
  PasswordPolicyError,
  revokeAllSessions,
  SessionAuthenticationError,
  SessionForbiddenError,
  setViewerPassword,
  verifyLoginChallenge,
} from '@/lib/server/session-auth';
import { measureApi } from '@/lib/server/ops/metrics';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const AUTH_BODY_LIMIT = 4096;

function json(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers });
}

function withCookie(cookie, body = {}) {
  return json({ ok: true, ...body }, 200, { 'Set-Cookie': cookie });
}

function fail(error, status, headers) {
  return json({ ok: false, error }, status, headers);
}

function isSecure(request) {
  return new URL(request.url).protocol === 'https:';
}

/** 원인을 알려 줘도 되는 오류만 문장을 그대로 보낸다 — 나머지는 fallback. */
function errorResponse(error, fallback, fallbackStatus = 401) {
  if (error instanceof RequestBodyTooLargeError) return fail('잘못된 요청입니다.', 413);
  if (error instanceof RequestNotLocalError) return fail('허용되지 않은 요청입니다.', 403);
  if (error instanceof LoginLockedError) {
    return fail(error.message, 429, { 'Retry-After': String(error.retryAfterSeconds) });
  }
  if (error instanceof LoginFailedError) return fail(error.message, 401);
  if (error instanceof PasswordPolicyError) return fail(error.message, 400);
  if (error instanceof SessionAuthenticationError) return fail(error.message, 401);
  if (error instanceof SessionForbiddenError) return fail(error.message, 403);
  if (error instanceof AuthStateError) return fail(error.message, 500);
  return fail(fallback, fallbackStatus);
}

async function handleGET(request) {
  try {
    assertLocalRequest(request);
    if (new URL(request.url).searchParams.get('me') === '1') {
      const { role, remember } = assertAuthenticatedRequest(request);
      return json(
        { ok: true, role, remember, viewerPasswordConfigured: isViewerPasswordConfigured() },
        200,
        { 'Cache-Control': 'no-store' }
      );
    }
    return json({ ok: true, ...createLoginChallenge() });
  } catch (error) {
    return errorResponse(error, '로그인 상태를 확인하지 못했습니다.', 500);
  }
}

async function handlePOST(request) {
  try {
    assertLocalRequest(request);
    const body = await readLimitedJson(request, AUTH_BODY_LIMIT);
    const clientKey = loginClientKey(request);
    let role = 'admin';
    if (!isSessionConfigured()) {
      if (!isLoopbackRequest(request)) {
        return fail('운영 PC에서 서버 인증을 먼저 설정해 주세요.', 409);
      }
      bootstrapPassword(body, { clientKey });
    } else {
      role = verifyLoginChallenge(body, {
        clientKey,
        requireRole: body.requireRole === 'admin' ? 'admin' : null,
      });
    }
    return withCookie(
      issueSessionCookie({ remember: body.remember, secure: isSecure(request), role }),
      { role }
    );
  } catch (error) {
    return errorResponse(error, '로그인에 실패했습니다.');
  }
}

async function handlePUT(request) {
  try {
    assertLocalRequest(request);
    // 새 비밀번호 원문이 실려 오므로 HTTPS 없이는 운영 PC에서만 받는다
    if (!isLoopbackRequest(request) && !isSecure(request)) {
      return fail('비밀번호 변경은 운영 PC에서만 할 수 있습니다.', 403);
    }
    const body = await readLimitedJson(request, AUTH_BODY_LIMIT);
    const options = { clientKey: loginClientKey(request) };
    const { remember, role } =
      body.target === 'viewer'
        ? setViewerPassword(request, body, options)
        : changePassword(request, body, options);
    // 이전 세션은 모두 무효가 됐으므로 지금 쓰는 브라우저에는 새로 발급한다
    return withCookie(issueSessionCookie({ remember, secure: isSecure(request), role }), {
      role,
    });
  } catch (error) {
    // 로그인은 돼 있는 상태에서 현재 비밀번호만 틀린 것은 401(로그인 필요)과 구분한다
    if (error instanceof LoginFailedError) return fail(error.message, 403);
    return errorResponse(error, '인증 설정을 변경하지 못했습니다.');
  }
}

async function handleDELETE(request) {
  try {
    assertLocalRequest(request);
    if (new URL(request.url).searchParams.get('all') === '1') revokeAllSessions(request);
    return withCookie(clearSessionCookie({ secure: isSecure(request) }));
  } catch (error) {
    return errorResponse(error, '로그아웃하지 못했습니다.');
  }
}

export async function GET(request) {
  return measureApi('auth/session GET', () => handleGET(request));
}

export async function POST(request) {
  return measureApi('auth/session POST', () => handlePOST(request));
}

export async function PUT(request) {
  return measureApi('auth/session PUT', () => handlePUT(request));
}

export async function DELETE(request) {
  return measureApi('auth/session DELETE', () => handleDELETE(request));
}
