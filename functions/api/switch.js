/**
 * POST /api/switch — 입장한 상태에서 '본인' 바꾸기 (상단 사용자 전환)
 *   body: { memberId }
 *   · 입장 코드를 다시 묻지 않고, 지금 세션 위에서 본인만 바꾼 새 토큰을 받습니다.
 */
import { openDb, getMember } from '../_lib/db.js';
import { requireSession, createSessionToken } from '../_lib/session.js';
import { json, fail, readJson } from '../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireSession(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const memberId = Number(body.memberId);
  if (!Number.isInteger(memberId) || memberId <= 0) return fail('멤버를 선택해 주세요.', 400);

  const member = await getMember(db, memberId);
  if (!member) return fail('없는 멤버입니다.', 400);
  if (!member.active) return fail('비활성화된 멤버입니다. 다른 멤버를 골라 주세요.', 400);

  const token = await createSessionToken(auth.secret, member.id);
  return json({
    ok: true,
    token: token.token,
    member,
    expiresAt: new Date(token.payload.exp * 1000).toISOString()
  });
}
