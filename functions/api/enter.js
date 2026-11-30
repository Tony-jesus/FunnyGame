/**
 * POST /api/enter — 공통 입장 코드 확인 + 세션 토큰 발급
 * GET  /api/enter — (관리용) 지금 입장 코드가 바뀐 적이 있는지만 확인
 */
import { openDb, listMembers, getMember } from '../_lib/db.js';
import {
  checkEntryLock, noteEntryFail, clearEntryFail, verifyEntryCode,
  getSessionSecret, ensureEntryCode, createSessionToken, JSON_HEADERS
} from '../_lib/session.js';
import { json, fail, readJson } from '../_lib/http.js';

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: JSON_HEADERS });
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try {
    db = await openDb(env);
  } catch (err) {
    return fail(err.message, 500);
  }

  const body = await readJson(context.request);
  const code = String(body.code === undefined ? '' : body.code).trim();

  const lock = await checkEntryLock(db);
  if (lock.locked) {
    const minutes = Math.max(1, Math.ceil((lock.until - Date.now()) / 60000));
    return fail('입장 코드를 여러 번 틀렸습니다. ' + minutes + '분 뒤에 다시 시도해 주세요.', 429, { retryAfterMinutes: minutes });
  }
  if (!code) return fail('입장 코드를 입력해 주세요.', 400);

  const secret = await getSessionSecret(env, db);
  await ensureEntryCode(db, secret);

  if (!(await verifyEntryCode(db, secret, code))) {
    const failInfo = await noteEntryFail(db);
    const left = Math.max(0, 10 - (Number(failInfo.count) || 0));
    return fail('입장 코드가 맞지 않습니다.' + (left > 0 ? ' (' + left + '번 더 틀리면 잠깐 잠깁니다)' : ''), 401);
  }
  await clearEntryFail(db);

  // 입장하면서 바로 본인을 고를 수도 있습니다. (안 고르면 memberId=null 토큰)
  let member = null;
  if (body.memberId !== undefined && body.memberId !== null && body.memberId !== '') {
    member = await getMember(db, Number(body.memberId));
    if (!member) return fail('없는 멤버입니다.', 400);
    if (!member.active) return fail('비활성화된 멤버입니다. 다른 멤버를 골라 주세요.', 400);
  }

  const token = await createSessionToken(secret, member ? member.id : null);
  return json({
    ok: true,
    token: token.token,
    member,
    members: await listMembers(db),
    expiresAt: new Date(token.payload.exp * 1000).toISOString()
  });
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  try {
    const db = await openDb(env);
    const changed = await db.prepare("SELECT value FROM settings WHERE key = 'entry_code_changed_at'").first();
    return json({ ok: true, customCode: !!changed, members: await listMembers(db) });
  } catch (err) {
    return fail(err.message, 500);
  }
}
