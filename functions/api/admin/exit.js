/**
 * POST /api/admin/exit — 관리자 모드 끄기
 *   · 같은 본인 그대로, 관리자 표시만 빠진 토큰을 돌려줍니다.
 */
import { openDb } from '../../_lib/db.js';
import { requireSession, createSessionToken } from '../../_lib/session.js';
import { json, fail } from '../../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireSession(context);
  if (!auth.ok) return auth.response;

  const token = await createSessionToken(auth.secret, auth.session.memberId, false);
  return json({
    ok: true,
    isAdmin: false,
    token: token.token,
    expiresAt: new Date(token.payload.exp * 1000).toISOString()
  });
}
