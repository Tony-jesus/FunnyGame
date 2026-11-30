/**
 * POST /api/admin/enter — 관리자 모드 켜기
 *   body: { password }
 *   · 이미 본인으로 입장한 상태에서 관리자 비밀번호(기본 1234)를 한 번 더 확인하고,
 *     같은 본인에 '관리자' 표시가 붙은 새 토큰을 돌려줍니다.
 *   · 관리자 비밀번호는 입장 코드와 별개로 D1 settings 에 솔트 + HMAC 해시로만 저장됩니다.
 */
import { openDb } from '../../_lib/db.js';
import {
  requireMember, getSessionSecret, ensureAdminCode, verifyAdminCode, createSessionToken
} from '../../_lib/session.js';
import { json, fail, readJson } from '../../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const password = String(body.password === undefined ? '' : body.password).trim();
  if (!password) return fail('관리자 비밀번호를 입력해 주세요.', 400);

  const secret = await getSessionSecret(env, db);
  await ensureAdminCode(db, secret);
  if (!(await verifyAdminCode(db, secret, password))) {
    return fail('관리자 비밀번호가 맞지 않습니다.', 401, { code: 'admin_wrong' });
  }

  const token = await createSessionToken(secret, auth.session.memberId, true);
  return json({
    ok: true,
    isAdmin: true,
    token: token.token,
    member: auth.member,
    expiresAt: new Date(token.payload.exp * 1000).toISOString()
  });
}
