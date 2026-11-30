/**
 * GET  /api/members — 멤버 목록 (비활성 포함, active 표시)
 * POST /api/members — 새 멤버 추가 { name, shortName?, color? }
 */
import { openDb, listMembers } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { json, fail, readJson, cleanText } from '../_lib/http.js';

const COLORS = ['#d93025', '#188038', '#1a73e8', '#9334e6', '#e37400', '#0b8043', '#a142f4', '#c5221f', '#00897b', '#5f6368'];

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;
  return json({ ok: true, members: await listMembers(db) });
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const name = cleanText(body.name, 20);
  if (name.length < 2) return fail('이름은 2자 이상 적어 주세요.', 400);
  if (name.length > 20) return fail('이름은 20자까지입니다.', 400);

  const exists = await db.prepare('SELECT id FROM members WHERE name = ? COLLATE NOCASE').bind(name).first();
  if (exists) return fail('이미 같은 이름의 멤버가 있습니다.', 409, { code: 'duplicate' });

  const all = await listMembers(db);
  const shortName = cleanText(body.shortName, 4) || (name.length > 2 ? name.slice(-2) : name);
  const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color || '')) ? String(body.color) : COLORS[all.length % COLORS.length];
  const sortRow = await db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM members').first();
  const sort = (sortRow ? Number(sortRow.m) || 0 : 0) + 1;

  const inserted = await db.prepare(
    'INSERT INTO members (name, short_name, color, sort, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  ).bind(name, shortName, color, sort, new Date().toISOString()).run();
  const id = inserted && inserted.meta ? Number(inserted.meta.last_row_id) : null;
  if (!id) return fail('멤버를 저장하지 못했습니다.', 500);

  const member = {
    id,
    name,
    shortName,
    color,
    sort,
    active: 1
  };
  return json({ ok: true, member, members: await listMembers(db) }, 201);
}
