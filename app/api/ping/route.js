import { assertLocalRequest, RequestNotLocalError } from '@/lib/server/request-guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// 앱 서버가 살아 있는지만 알려 준다. 로그인 없이 부를 수 있고 아무 정보도 담지 않는다.
export async function GET(request) {
  try {
    assertLocalRequest(request);
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof RequestNotLocalError) {
      return Response.json({ ok: false, error: '허용되지 않은 요청입니다.' }, { status: 403 });
    }
    return Response.json({ ok: false }, { status: 500 });
  }
}
