/**
 * GET  /api/games — 보유 보드게임 목록 (검색·분류 필터·5명 수량·실시간 가용 수량)
 * POST /api/games — 새 게임(또는 기타 물품) 추가 + 내 보유 수량 설정
 */
import { openDb, listMembers, busyMap, claimsMap, availableQty } from '../_lib/db.js';
import { notesForGames } from '../_lib/notes.js';
import { requireMember } from '../_lib/session.js';
import { json, fail, readJson, cleanText, todayKst, isValidDate, clampInt } from '../_lib/http.js';

function likeEscape(text) {
  return String(text).replace(/[\\%_]/g, ch => '\\' + ch);
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const q = cleanText(url.searchParams.get('q'), 60);
  const category = cleanText(url.searchParams.get('category'), 30);
  const kind = cleanText(url.searchParams.get('kind'), 10) || 'all';
  const mine = url.searchParams.get('mine') === '1';
  const limit = clampInt(url.searchParams.get('limit'), 1, 200, 40);
  const offset = clampInt(url.searchParams.get('offset'), 0, 100000, 0);
  const dateParam = url.searchParams.get('date') || '';
  const date = isValidDate(dateParam) ? dateParam : todayKst();

  const where = [];
  const params = [];
  if (q) {
    where.push("(g.name LIKE ? ESCAPE '\\' OR COALESCE(g.category, '') LIKE ? ESCAPE '\\' OR COALESCE(g.subcategory, '') LIKE ? ESCAPE '\\')");
    const like = '%' + likeEscape(q) + '%';
    params.push(like, like, like);
  }
  if (category && category !== '전체') {
    if (category === '미분류') where.push('g.category IS NULL');
    else { where.push('g.category = ?'); params.push(category); }
  }
  if (kind === 'game' || kind === 'etc') {
    where.push('g.kind = ?');
    params.push(kind);
  }
  if (mine) {
    where.push('EXISTS (SELECT 1 FROM holdings h WHERE h.game_id = g.id AND h.member_id = ? AND h.qty > 0)');
    params.push(auth.session.memberId);
  }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const countRow = await db.prepare('SELECT COUNT(*) AS n FROM games g' + whereSql).bind(...params).first();
  const total = countRow ? Number(countRow.n) || 0 : 0;

  const rows = await db.prepare(
    `SELECT g.id, g.name, g.category, g.subcategory, g.kind
       FROM games g${whereSql}
      ORDER BY g.name COLLATE NOCASE
      LIMIT ? OFFSET ?`
  ).bind(...params, limit, offset).all();
  const games = rows.results || [];
  const ids = games.map(g => g.id);

  const holdings = new Map();
  if (ids.length) {
    const hRows = await db.prepare(
      'SELECT game_id, member_id, qty FROM holdings WHERE game_id IN (' + ids.map(() => '?').join(',') + ')'
    ).bind(...ids).all();
    for (const row of hRows.results || []) {
      holdings.set(row.game_id + ':' + row.member_id, Number(row.qty) || 0);
    }
  }
  const busy = await busyMap(db, date, ids);
  const claims = await claimsMap(db, date, ids);
  const noteMap = await notesForGames(db, ids);
  const members = await listMembers(db);

  const items = games.map(g => {
    const qtyBy = {};
    const availableBy = {};
    let totalQty = 0;
    for (const m of members) {
      const qty = holdings.get(g.id + ':' + m.id) || 0;
      const used = busy.get(g.id + ':' + m.id) || 0;
      qtyBy[m.id] = qty;
      availableBy[m.id] = Math.max(0, qty - used);
      if (m.active) totalQty += qty;
    }
    return {
      id: g.id,
      name: g.name,
      category: g.category || null,
      subcategory: g.subcategory || null,
      kind: g.kind,
      qty: qtyBy,
      available: availableBy,
      totalQty,
      myAvailable: availableBy[auth.session.memberId] || 0,
      claims: claims.get(g.id) || [],
      notes: (noteMap.get(g.id) || []).map(n => ({
        id: n.id, memberId: n.memberId, memberName: n.memberName, color: n.memberColor,
        note: n.note, updatedAt: n.updatedAt
      }))
    };
  });

  return json({
    ok: true,
    date,
    total,
    limit,
    offset,
    members,
    games: items,
    categories: await categoryCounts(db)
  });
}

async function categoryCounts(db) {
  const rows = await db.prepare(
    `SELECT COALESCE(category, '미분류') AS name, COUNT(*) AS count
       FROM games GROUP BY COALESCE(category, '미분류') ORDER BY count DESC`
  ).all();
  return (rows.results || []).map(r => ({ name: r.name, count: Number(r.count) }));
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const name = cleanText(body.name, 80);
  if (!name) return fail('게임 이름을 입력해 주세요.', 400);

  const kind = body.kind === 'etc' ? 'etc' : 'game';
  const category = cleanText(body.category, 30) || null;
  const subcategory = cleanText(body.subcategory, 40) || null;
  const qty = body.qty === undefined || body.qty === null || body.qty === '' ? 0 : Number(body.qty);
  if (!Number.isInteger(qty) || qty < 0 || qty > 999) {
    return fail('보유 수량은 0~999 사이 정수로 입력해 주세요.', 400);
  }

  const existing = await db.prepare('SELECT id, name FROM games WHERE name = ?').bind(name).first();
  if (existing) {
    return fail('이미 목록에 있는 게임입니다: ' + existing.name, 409, { code: 'duplicate', gameId: existing.id });
  }

  const now = new Date().toISOString();
  const inserted = await db.prepare(
    'INSERT INTO games (name, category, subcategory, kind, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(name, category, subcategory, kind, auth.session.memberId, now).run();
  const gameId = inserted && inserted.meta ? Number(inserted.meta.last_row_id) : null;
  if (!gameId) return fail('게임을 저장하지 못했습니다.', 500);

  if (qty > 0) {
    await db.prepare('INSERT OR REPLACE INTO holdings (game_id, member_id, qty, updated_at) VALUES (?, ?, ?, ?)')
      .bind(gameId, auth.session.memberId, qty, now).run();
  }

  return json({
    ok: true,
    game: { id: gameId, name, category, subcategory, kind, qty, available: qty },
    myAvailable: qty
  }, 201);
}
