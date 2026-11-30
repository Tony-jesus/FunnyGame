/**
 * GET  /api/needs — 신청 목록 (기본: 내 것 / scope=all 이면 5명 전체)
 * POST /api/needs — 새 신청: 본인 보유분에서 먼저 차감하고, 부족분 후보를 돌려줍니다.
 */
import { openDb } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { needDetail, createNeed } from '../_lib/needs.js';
import { json, fail, readJson, cleanText, clampInt } from '../_lib/http.js';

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
  const created = await createNeed(db, auth.session.memberId, body);
  if (!created.ok) return fail(created.message, created.status);
  return json({
    ok: true,
    need: created.need,
    selfUsed: created.selfUsed,
    selfAvailableBefore: created.selfAvailableBefore,
    shortage: created.shortage,
    candidates: created.candidates
  }, created.status);
}
