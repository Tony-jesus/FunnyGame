/**
 * POST /api/admin/password — 관리자 비밀번호 바꾸기 (관리자 모드에서만)
 *   body: { currentPassword, newPassword }
 */
import { openDb } from '../../_lib/db.js';
import { requireAdmin, verifyAdminCode, ensureAdminCode, changeAdminCode } from '../../_lib/session.js';
import { json, fail, readJson } from '../../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireAdmin(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const currentPassword = String(body.currentPassword === undefined ? '' : body.currentPassword).trim();
  const newPassword = String(body.newPassword === undefined ? '' : body.newPassword).trim();
  if (!currentPassword) return fail('지금 관리자 비밀번호를 입력해 주세요.', 400);
  if (!/^[0-9A-Za-z가-힣]{4,12}$/.test(newPassword)) {
    return fail('새 관리자 비밀번호는 공백 없이 4~12자(숫자·영문·한글)로 정해 주세요.', 400);
  }
  if (body.newPasswordConfirm !== undefined && String(body.newPasswordConfirm).trim() !== newPassword) {
    return fail('새 관리자 비밀번호 확인이 일치하지 않습니다.', 400);
  }

  await ensureAdminCode(db, auth.secret);
  if (!(await verifyAdminCode(db, auth.secret, currentPassword))) {
    return fail('지금 관리자 비밀번호가 맞지 않습니다.', 401, { code: 'admin_wrong' });
  }
  await changeAdminCode(db, auth.secret, newPassword);
  return json({ ok: true, changed: true, message: '관리자 비밀번호를 바꿨습니다.' });
}
