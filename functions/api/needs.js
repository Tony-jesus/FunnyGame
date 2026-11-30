/**
 * GET  /api/needs — 신청 목록 (기본: 내 것 / scope=all 이면 5명 전체)
 * POST /api/needs — 새 신청: 본인 보유분에서 먼저 차감하고, 부족분 후보를 돌려줍니다.
 */
import { openDb, availableQty } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { needDetail, candidatesFor } from '../_lib/needs.js';
import { json, fail, readJson, cleanText, isValidDate, clampInt, todayKst } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const scope = url.searchParams.get('scope') === 'all' ? 'all' : 'mine';
  const status = cleanText(url.searchParams.get('status'), 20);
  const limit = clampInt(url.searchParams.get('limit'), 1, 200, 100);

  const where = [];
  const params = [];
  if (scope === 'mine') { where.push('n.member_id = ?'); params.push(auth.session.memberId); }
  if (status === 'open' || status === 'matched') { where.push('n.status = ?'); params.push(status); }
  else if (status !== 'all') where.push("n.status <> 'cancelled'");

  const rows = await db.prepare(
    `SELECT n.id FROM needs n${where.length ? ' WHERE ' + where.join(' AND ') : ''}
      ORDER BY n.use_date DESC, n.id DESC LIMIT ?`
  ).bind(...params, limit).all();

  const items = [];
  for (const row of rows.results || []) {
    items.push(await needDetail(db, row.id, { withCandidates: false }));
  }
  if (scope === 'all') items.sort((a, b) => (a.useDate < b.useDate ? 1 : -1));

  return json({ ok: true, scope, count: items.length, needs: items });
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const gameId = Number(body.gameId);
  const qty = Number(body.qty);
  const useDate = String(body.useDate || '').trim();

  if (!Number.isInteger(gameId) || gameId <= 0) return fail('게임을 선택해 주세요.', 400);
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) return fail('필요 수량은 1~99 사이 정수로 입력해 주세요.', 400);
  if (!isValidDate(useDate)) return fail('사용 날짜(YYYY-MM-DD)를 확인해 주세요.', 400);
  if (useDate < todayKst()) {
    // 지난 날짜도 기록용으로 허용하지만, 실수 방지를 위해 30일까지만
    const past = new Date(todayKst() + 'T00:00:00Z').getTime() - new Date(useDate + 'T00:00:00Z').getTime();
    if (past > 30 * 86400000) return fail('지난 날짜는 30일 전까지만 등록할 수 있습니다.', 400);
  }

  const game = await db.prepare('SELECT id, name FROM games WHERE id = ?').bind(gameId).first();
  if (!game) return fail('없는 게임입니다.', 404);

  const mine = await availableQty(db, auth.session.memberId, gameId, useDate);
  const selfQty = Math.min(qty, mine.available);
  const shortage = qty - selfQty;
  const now = new Date().toISOString();

  const inserted = await db.prepare(
    'INSERT INTO needs (member_id, game_id, qty, use_date, status, memo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(auth.session.memberId, gameId, qty, useDate, shortage > 0 ? 'open' : 'matched',
    cleanText(body.memo, 200) || null, now).run();
  const needId = inserted && inserted.meta ? Number(inserted.meta.last_row_id) : null;
  if (!needId) return fail('신청을 저장하지 못했습니다.', 500);

  if (selfQty > 0) {
    await db.prepare(
      `INSERT INTO allocations (need_id, provider_member_id, qty, state, due_date, memo, created_at, updated_at)
       VALUES (?, ?, ?, 'active', ?, '내 보유분', ?, ?)`
    ).bind(needId, auth.session.memberId, selfQty, useDate, now, now).run();
  }

  const detail = await needDetail(db, needId, { withCandidates: true });
  return json({
    ok: true,
    need: detail,
    selfUsed: selfQty,
    selfAvailableBefore: mine.available,
    shortage,
    candidates: shortage > 0 ? await candidatesFor(db, {
      member_id: auth.session.memberId, game_id: gameId, use_date: useDate
    }) : []
  }, 201);
}
