/**
 * GET  /api/game-notes?gameId=12 — 게임의 특이사항 목록 (소유자별)
 * POST /api/game-notes — 특이사항 추가/갱신 { gameId, memberId, note }
 */
import { openDb, getMember } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { listGameNotes, upsertNote } from '../_lib/notes.js';
import { json, fail, readJson, cleanText } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const gameId = Number(url.searchParams.get('gameId'));
  if (!Number.isInteger(gameId) || gameId <= 0) return fail('게임을 골라 주세요.', 400);

  const game = await db.prepare('SELECT id, name FROM games WHERE id = ?').bind(gameId).first();
  if (!game) return fail('없는 게임입니다.', 404);

  return json({ ok: true, game, notes: await listGameNotes(db, gameId) });
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const gameId = Number(body.gameId);
  const memberId = Number(body.memberId);
 	const note = cleanText(body.note, 200);
  if (!Number.isInteger(gameId) || gameId <= 0) return fail('게임을 골라 주세요.', 400);
  if (!Number.isInteger(memberId) || memberId <= 0) return fail('누구의 게임인지 골라 주세요.', 400);
  if (!note) return fail('특이사항 내용을 적어 주세요.', 400);

  const game = await db.prepare('SELECT id FROM games WHERE id = ?').bind(gameId).first();
  if (!game) return fail('없는 게임입니다.', 404);
  const owner = await getMember(db, memberId);
  if (!owner) return fail('없는 멤버입니다.', 400);

  await upsertNote(db, { gameId, memberId, note, status: body.status === 'resolved' ? 'resolved' : 'open' });
  return json({ ok: true, notes: await listGameNotes(db, gameId) }, 201);
}
