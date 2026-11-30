/**
 * PUT /api/games/:id/holdings — 내 보유 수량 수정
 *   · 다른 사람 수량은 바꿀 수 없습니다. (세션의 본인 것만)
 *   · 지금 대여/사용 중인 수량보다 적게 줄일 수는 없습니다.
 */
import { openDb, availableQty, requiredQty } from '../../../_lib/db.js';
import { requireMember } from '../../../_lib/session.js';
import { json, readJson, fail, todayKst } from '../../../_lib/http.js';

export async function onRequestPut(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const gameId = Number(context.params && context.params.id);
  if (!Number.isInteger(gameId) || gameId <= 0) return fail('게임 번호가 올바르지 않습니다.', 400);

  const game = await db.prepare('SELECT id, name FROM games WHERE id = ?').bind(gameId).first();
  if (!game) return fail('없는 게임입니다.', 404);

  const body = await readJson(context.request);
  const qty = Number(body.qty);
  if (!Number.isInteger(qty) || qty < 0 || qty > 999) {
    return fail('수량은 0~999 사이 정수로 입력해 주세요.', 400);
  }

  const nowInfo = await availableQty(db, auth.session.memberId, gameId, todayKst());
  const floor = Math.max(nowInfo.busy, await requiredQty(db, auth.session.memberId, gameId, todayKst()));
  if (qty < floor) {
    return fail(
      '이미 빌려주기로 했거나 대여·사용 중인 ' + floor + '개보다 적게 줄일 수 없습니다. 먼저 반납을 완료해 주세요.',
      409,
      { busy: nowInfo.busy, required: floor }
    );
  }

  const now = new Date().toISOString();
  if (qty === 0) {
    await db.prepare('DELETE FROM holdings WHERE game_id = ? AND member_id = ?')
      .bind(gameId, auth.session.memberId).run();
  } else {
    await db.prepare(
      'INSERT INTO holdings (game_id, member_id, qty, updated_at, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?)\n' +
      'ON CONFLICT(game_id, member_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at,\n' +
      '  added_at = COALESCE(holdings.added_at, excluded.added_at), added_by = COALESCE(holdings.added_by, excluded.added_by)'
    ).bind(gameId, auth.session.memberId, qty, now, now, auth.session.memberId).run();
  }

  return json({
    ok: true,
    gameId,
    memberId: auth.session.memberId,
    qty,
    busy: nowInfo.busy,
    available: Math.max(0, qty - nowInfo.busy)
  });
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;
  const gameId = Number(context.params && context.params.id);
  const rows = await db.prepare('SELECT member_id, qty FROM holdings WHERE game_id = ?').bind(gameId).all();
  const date = todayKst();
  const per = {};
  for (const row of rows.results || []) {
    per[row.member_id] = await availableQty(db, row.member_id, gameId, date);
  }
  return json({ ok: true, gameId, date, holdings: per });
}
