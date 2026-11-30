/**
 * GET  /api/settings — 설정 화면에 필요한 정보 (입장 코드 원문은 절대 내려주지 않음)
 * POST /api/settings — { action: 'change-code', currentCode, newCode }  ※ 관리자 모드에서만
 */
import { openDb, getMember, getSetting } from '../_lib/db.js';
import { requireSession, verifyEntryCode, changeEntryCode, getSessionSecret } from '../_lib/session.js';
import { json, fail, readJson, cleanText } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireSession(context);
  if (!auth.ok) return auth.response;

  const changedAt = await getSetting(db, 'entry_code_changed_at', '');
  const adminChangedAt = await getSetting(db, 'admin_code_changed_at', '');
  const seededAt = await getSetting(db, 'seeded_at', '');
  const seedVersion = await getSetting(db, 'seed_version', '');
  const member = auth.session.memberId ? await getMember(db, auth.session.memberId) : null;

  return json({
    ok: true,
    me: member,
    isAdmin: !!auth.session.admin,
    customEntryCode: !!changedAt,
    entryCodeChangedAt: changedAt || null,
    customAdminCode: !!adminChangedAt,
    adminCodeChangedAt: adminChangedAt || null,
    seededAt: seededAt || null,
    seedVersion: seedVersion || null
  });
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireSession(context);
  if (!auth.ok) return auth.response;

  /* 입장 코드는 관리자 모드에서만 바꿀 수 있습니다. (일반 설정 화면에는 이 카드가 없습니다) */
  if (!auth.session.admin) {
    return fail('입장 코드는 관리자 모드에서만 바꿀 수 있습니다.', 403, { code: 'admin_required' });
  }

  const body = await readJson(context.request);
  if (cleanText(body.action, 20) !== 'change-code') {
    return fail('지원하지 않는 설정 작업입니다.', 400);
  }

  const currentCode = String(body.currentCode === undefined ? '' : body.currentCode).trim();
  const newCode = String(body.newCode === undefined ? '' : body.newCode).trim();
  if (!currentCode) return fail('지금 사용 중인 입장 코드를 입력해 주세요.', 400);
  if (!/^[0-9A-Za-z가-힣]{4,12}$/.test(newCode)) {
    return fail('새 입장 코드는 공백 없이 4~12자(숫자·영문·한글)로 정해 주세요.', 400);
  }
  if (body.newCodeConfirm !== undefined && String(body.newCodeConfirm).trim() !== newCode) {
    return fail('새 입장 코드 확인이 일치하지 않습니다.', 400);
  }

  const secret = await getSessionSecret(env, db);
  if (!(await verifyEntryCode(db, secret, currentCode))) {
    return fail('현재 입장 코드가 맞지 않습니다.', 401);
  }
  await changeEntryCode(db, secret, newCode);
  return json({ ok: true, changed: true, message: '입장 코드를 바꿨습니다. 다음부터 새 코드로 입장해 주세요.' });
}
