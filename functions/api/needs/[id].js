/**
 * GET    /api/needs/:id — 신청 상세 + 받을 수 있는 사람 후보
 * DELETE /api/needs/:id — 신청 취소 (아직 받기 전인 배정만 함께 취소)
 */
import { openDb } from '../../_lib/db.js';
import { requireMember } from '../../_lib/session.js';
import { needDetail, recomputeNeedStatus } from '../../_lib/needs.js';
import { json, fail } from '../../_lib/http.js';

function needIdOf(context) {
  const id = Number(context.params && context.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const needId = needIdOf(context);
  if (!needId) return fail('신청 번호가 올바르지 않습니다.', 400);

  const detail = await needDetail(db, needId, { withCandidates: true });
  if (!detail) return fail('없는 신청입니다.', 404);
  return json({ ok: true, need: detail });
}

export async function onRequestDelete(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const needId = needIdOf(context);
  if (!needId) return fail('신청 번호가 올바르지 않습니다.', 400);

  const need = await db.prepare('SELECT * FROM needs WHERE id = ?').bind(needId).first();
  if (!need) return fail('없는 신청입니다.', 404);
  if (need.member_id !== auth.session.memberId) return fail('내가 올린 신청만 취소할 수 있습니다.', 403);
  if (need.status === 'cancelled') return json({ ok: true, alreadyCancelled: true });

  const active = await db.prepare(
    "SELECT COUNT(*) AS n FROM allocations WHERE need_id = ? AND state = 'active' AND provider_member_id <> ?"
  ).bind(needId, need.member_id).first();
  if (active && Number(active.n) > 0) {
    return fail('이미 받은 게임이 있습니다. 먼저 반납을 완료한 뒤 취소해 주세요.', 409);
  }

  await db.prepare(
    "UPDATE allocations SET state = 'cancelled', updated_at = ? WHERE need_id = ? AND state IN ('reserved', 'active')"
  ).bind(new Date().toISOString(), needId).run();
  await db.prepare("UPDATE needs SET status = 'cancelled' WHERE id = ?").bind(needId).run();
  await recomputeNeedStatus(db, needId);

  return json({ ok: true, cancelled: needId });
}
