/**
 * PATCH  /api/game-notes/:id — 메모 수정 / 해결·다시 열기 { note?, status? }
 * DELETE /api/game-notes/:id — 특이사항 삭제(해제)
 */
import { openDb } from '../../_lib/db.js';
import { requireMember } from '../../_lib/session.js';
import { listGameNotes } from '../../_lib/notes.js';
import { json, fail, readJson, cleanText } from '../../_lib/http.js';

async function loadNote(db, id) {
  return db.prepare('SELECT * FROM game_notes WHERE id = ?').bind(id).first();
}

export async function onRequestPatch(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const id = Number(context.params && context.params.id);
  if (!Number.isInteger(id) || id <= 0) return fail('특이사항 번호가 올바르지 않습니다.', 400);
  const row = await loadNote(db, id);
  if (!row) return fail('없는 특이사항입니다.', 404);

  const body = await readJson(context.request);
  const now = new Date().toISOString();
  const sets = [];
  const params = [];

  if (body.note !== undefined) {
    const note = cleanText(body.note, 200);
    if (!note) return fail('메모 내용을 적어 주세요.', 400);
    sets.push('note = ?'); params.push(note);
  }
  if (body.status !== undefined) {
    const status = body.status === 'resolved' ? 'resolved' : 'open';
    sets.push('status = ?'); params.push(status);
    sets.push('resolved_at = ?'); params.push(status === 'resolved' ? now : null);
  }
  if (!sets.length) return fail('바꿀 내용이 없습니다.', 400);
  sets.push('updated_at = ?'); params.push(now);
  params.push(id);
  await db.prepare('UPDATE game_notes SET ' + sets.join(', ') + ' WHERE id = ?').bind(...params).run();

  return json({ ok: true, notes: await listGameNotes(db, row.game_id) });
}

export async function onRequestDelete(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const id = Number(context.params && context.params.id);
  if (!Number.isInteger(id) || id <= 0) return fail('특이사항 번호가 올바르지 않습니다.', 400);
  const row = await loadNote(db, id);
  if (!row) return fail('없는 특이사항입니다.', 404);

  await db.prepare('DELETE FROM game_notes WHERE id = ?').bind(id).run();
  return json({ ok: true, deleted: id, notes: await listGameNotes(db, row.game_id) });
}
