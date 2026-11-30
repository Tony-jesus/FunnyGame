/**
 * POST /api/needs/:id/repeat — 취소한 필요 신청을 같은 내용으로 다시 신청
 * ------------------------------------------------------------------
 * · 내가 올린 '취소' 상태의 신청만 다시 신청할 수 있습니다.
 * · 게임·수량·사용 날짜·메모를 그대로 새 신청으로 다시 등록하고,
 *   단건 신청과 똑같이 본인 보유분을 먼저 차감한 뒤 부족분 후보를 돌려줍니다.
 *   (취소된 원래 신청 기록은 그대로 남습니다)
 */
import { openDb } from '../../../_lib/db.js';
import { requireMember } from '../../../_lib/session.js';
import { createNeed } from '../../../_lib/needs.js';
import { json, fail } from '../../../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const id = Number(context.params && context.params.id);
  if (!Number.isInteger(id) || id <= 0) return fail('신청 번호가 올바르지 않습니다.', 400);

  const need = await db.prepare('SELECT * FROM needs WHERE id = ?').bind(id).first();
  if (!need) return fail('없는 신청입니다.', 404);
  if (need.member_id !== auth.session.memberId) return fail('내가 올린 신청만 다시 신청할 수 있습니다.', 403);
  if (need.status !== 'cancelled') {
    return fail('취소된 신청만 다시 신청할 수 있습니다.', 409, { code: 'not_cancelled', status: need.status });
  }

  const created = await createNeed(db, auth.session.memberId, {
    gameId: need.game_id,
    qty: need.qty,
    useDate: need.use_date,
    memo: need.memo || ''
  });
  if (!created.ok) return fail(created.message, created.status);

  return json({
    ok: true,
    repeatedFrom: id,
    need: created.need,
    selfUsed: created.selfUsed,
    selfAvailableBefore: created.selfAvailableBefore,
    shortage: created.shortage,
    candidates: created.candidates
  }, 201);
}
