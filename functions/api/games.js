/**
 * GET  /api/games — 보유 보드게임 목록 (검색·분류 필터·5명 수량·실시간 가용 수량)
 * POST /api/games — 새 게임(또는 기타 물품) 추가 + 내 보유 수량 설정
 */
import { openDb, listMembers, busyMap, claimsMap, availableQty, borrowedInMap, getMember } from '../_lib/db.js';
import { notesForGames } from '../_lib/notes.js';
import { requireMember } from '../_lib/session.js';
import { json, fail, readJson, cleanText, todayKst, isValidDate, clampInt, kstStamp } from '../_lib/http.js';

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
  const onlyNew = url.searchParams.get('origin') === 'user';
  /* loan=reserved|active|returned — 그 상태의 대여가 있는 게임만 */
  const loanState = cleanText(url.searchParams.get('loan'), 12);
  const LOAN_FILTER_STATES = ['reserved', 'active', 'returned'];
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
  if (onlyNew) {
    where.push("COALESCE(g.origin, 'seed') = 'user'");
  }
  // 대여 중인 게임만 (그 상태의 배정이 있는 게임 — 본인 보유분 사용 포함)
  if (LOAN_FILTER_STATES.includes(loanState)) {
    where.push("EXISTS (SELECT 1 FROM allocations a JOIN needs n ON n.id = a.need_id " +
      "WHERE n.game_id = g.id AND a.state = ? AND n.status <> 'cancelled')");
    params.push(loanState);
  }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const countRow = await db.prepare('SELECT COUNT(*) AS n FROM games g' + whereSql).bind(...params).first();
  const total = countRow ? Number(countRow.n) || 0 : 0;

  const rows = await db.prepare(
    `SELECT g.id, g.name, g.category, g.subcategory, g.kind,
            g.created_by, g.created_at, COALESCE(g.origin, 'seed') AS origin
       FROM games g${whereSql}
      ORDER BY ${onlyNew ? 'g.created_at DESC, g.id DESC' : 'g.name COLLATE NOCASE'}
      LIMIT ? OFFSET ?`
  ).bind(...params, limit, offset).all();
  const games = rows.results || [];
  const ids = games.map(g => g.id);

  const holdings = new Map();
  const firstAdded = new Map();   // gameId → 이 게임을 처음 등록한 소유자
  if (ids.length) {
    const hRows = await db.prepare(
      'SELECT game_id, member_id, qty, added_at, added_by FROM holdings WHERE game_id IN (' + ids.map(() => '?').join(',') + ')'
    ).bind(...ids).all();
    for (const row of hRows.results || []) {
      const qty = Number(row.qty) || 0;
      holdings.set(row.game_id + ':' + row.member_id, qty);
      if (qty <= 0) continue;
      const prev = firstAdded.get(row.game_id);
      const at = row.added_at || '';
      if (!prev || (at && (!prev.addedAt || at < prev.addedAt))) {
        firstAdded.set(row.game_id, { memberId: Number(row.member_id), addedAt: at, addedBy: row.added_by });
      }
    }
  }
  const busy = await busyMap(db, date, ids);
  const claims = await claimsMap(db, date, ids);
  const noteMap = await notesForGames(db, ids);
  const borrowedIn = await borrowedInMap(db, ids);
  const today = todayKst();
  const whereabouts = await whereaboutsMap(db, ids, today);
  const members = await listMembers(db);
  const nameById = new Map(members.map(m => [m.id, m.name]));

  const items = games.map(g => {
    const qtyBy = {};
    const availableBy = {};
    const onLoanBy = {};
    const selfUseBy = {};
    let totalQty = 0;
    for (const m of members) {
      const qty = holdings.get(g.id + ':' + m.id) || 0;
      const used = busy.get(g.id + ':' + m.id) || 0;
      const held = borrowedIn.get(g.id + ':' + m.id) || { borrowed: 0, self: 0 };
      qtyBy[m.id] = qty;
      availableBy[m.id] = Math.max(0, qty - used);
      /* 빌려와서 지금 들고 있는 수량 — 표의 빌린 사람 칸에 `+N 대여 중` */
      onLoanBy[m.id] = held.borrowed;
      selfUseBy[m.id] = held.self;
      if (m.active) totalQty += qty;
    }
    const first = firstAdded.get(g.id) || null;
    const addedById = first && first.addedBy ? Number(first.addedBy) : (g.created_by ? Number(g.created_by) : null);
    const firstOwnerId = first ? first.memberId : addedById;
    return {
      id: g.id,
      name: g.name,
      category: g.category || null,
      subcategory: g.subcategory || null,
      kind: g.kind,
      origin: g.origin === 'user' ? 'user' : 'seed',
      addedAt: g.created_at || null,
      addedAtKst: kstStamp(g.created_at),
      addedBy: addedById,
      addedByName: addedById ? (nameById.get(addedById) || null) : null,
      firstOwnerId: firstOwnerId || null,
      firstOwnerName: firstOwnerId ? (nameById.get(firstOwnerId) || null) : null,
      qty: qtyBy,
      available: availableBy,
      onLoan: onLoanBy,
      selfUse: selfUseBy,
      totalQty,
      myAvailable: availableBy[auth.session.memberId] || 0,
      claims: claims.get(g.id) || [],
      whereabouts: whereabouts.get(g.id) || [],
      notes: (noteMap.get(g.id) || []).map(n => ({
        id: n.id, memberId: n.memberId, memberName: n.memberName, color: n.memberColor,
        note: n.note, updatedAt: n.updatedAt
      }))
    };
  });

  return json({
    ok: true,
    date,
    today,
    total,
    limit,
    offset,
    members,
    games: items,
    categories: await categoryCounts(db)
  });
}

/**
 * 현 위치 — 지금 밖으로 나가 있거나(대여 중) 나갈 예정(대여 요청)인 건.
 *   · 본인 보유분을 자기가 쓰는 건(내가 사용)도 같은 3단계로 함께 보입니다.
 *     → owner·holder가 같은 사람(isSelf: true)으로 내려갑니다.
 *   · 대여 중(active)은 use_date·due_date와 상관없이 반납 완료 전까지 매일 계속 나옵니다.
 *     반납 예정일이 오늘(KST)보다 지났으면 overdue=true + overdueDays(며칠 지났는지).
 * → [{ allocationId, state, qty, holderId, holderName, ownerId, ownerName, isSelf,
 *      useDate, dueDate, overdue, overdueDays, when, whenKst, changed, changedKst }]
 *   · changed/changedKst = 마지막 상태 변경(받았어요·반납·연장) 시각 — 📍 현 위치에 표시
 */
async function whereaboutsMap(db, gameIds, today) {
  const map = new Map();
  if (!Array.isArray(gameIds) || !gameIds.length) return map;
  const now = today || todayKst();
  const rows = await db.prepare(
    `SELECT a.id, a.qty, a.state, a.due_date, a.created_at, a.updated_at, a.activated_at,
            n.game_id, n.use_date, n.member_id AS holder_id, n.created_at AS need_created_at,
            hm.name AS holder_name, a.provider_member_id AS owner_id, om.name AS owner_name
       FROM allocations a
       JOIN needs n ON n.id = a.need_id
       JOIN members hm ON hm.id = n.member_id
       JOIN members om ON om.id = a.provider_member_id
      WHERE a.state IN ('reserved', 'active')
        AND n.status <> 'cancelled'
        AND n.game_id IN (` + gameIds.map(() => '?').join(',') + `)
      ORDER BY CASE WHEN a.state = 'active' THEN 0 ELSE 1 END, n.use_date, a.id`
  ).bind(...gameIds).all();
  for (const row of rows.results || []) {
    const gameId = Number(row.game_id);
    const active = row.state === 'active';
    const when = active ? (row.activated_at || row.created_at) : row.created_at;
    /* 마지막 상태 변경 시각 — 받았어요(activate) · 연장(extend) · 반납 후에도 남는 값 */
    const changed = row.updated_at || row.activated_at || row.created_at;
    /* 반납 예정일이 지났는데 아직 반납 완료 전 — 매일 같이 보이는 경고 */
    const overdue = !!(active && row.due_date && row.due_date < now);
    const overdueDays = overdue ? Math.floor((new Date(now + 'T00:00:00Z').getTime() - new Date(row.due_date + 'T00:00:00Z').getTime()) / 86400000) : 0;
    if (!map.has(gameId)) map.set(gameId, []);
    map.get(gameId).push({
      allocationId: Number(row.id),
      state: active ? 'active' : 'reserved',
      qty: Number(row.qty) || 0,
      holderId: Number(row.holder_id),
      holderName: row.holder_name,
      ownerId: Number(row.owner_id),
      ownerName: row.owner_name,
      isSelf: Number(row.holder_id) === Number(row.owner_id),
      useDate: row.use_date || null,
      dueDate: row.due_date || null,
      overdue,
      overdueDays,
      when: when || null,
      whenKst: kstStamp(when),
      changed: changed || null,
      changedKst: kstStamp(changed)
    });
  }
  return map;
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

  // 소유자 — 지정하지 않으면 지금 들어온 본인
  let ownerId = auth.session.memberId;
  if (body.ownerId !== undefined && body.ownerId !== null && body.ownerId !== '') {
    const picked = Number(body.ownerId);
    if (!Number.isInteger(picked) || picked <= 0) return fail('소유자 이름을 다시 골라 주세요.', 400, { code: 'invalid_owner' });
    ownerId = picked;
  }
  const owner = await getMember(db, ownerId);
  if (!owner) return fail('없는 멤버입니다.', 400, { code: 'invalid_owner' });
  if (!owner.active) return fail('비활성화된 멤버입니다. 다른 소유자를 골라 주세요.', 400, { code: 'invalid_owner' });

  const existing = await db.prepare('SELECT id, name FROM games WHERE name = ?').bind(name).first();
  if (existing) {
    return fail('이미 목록에 있는 게임입니다: ' + existing.name, 409, { code: 'duplicate', gameId: existing.id });
  }

  const now = new Date().toISOString();
  const inserted = await db.prepare(
    'INSERT INTO games (name, category, subcategory, kind, created_by, created_at, origin) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(name, category, subcategory, kind, auth.session.memberId, now, 'user').run();
  const gameId = inserted && inserted.meta ? Number(inserted.meta.last_row_id) : null;
  if (!gameId) return fail('게임을 저장하지 못했습니다.', 500);

  if (qty > 0) {
    await db.prepare(
      'INSERT INTO holdings (game_id, member_id, qty, updated_at, added_at, added_by) VALUES (?, ?, ?, ?, ?, ?)\n' +
      'ON CONFLICT(game_id, member_id) DO UPDATE SET qty = excluded.qty, updated_at = excluded.updated_at,\n' +
      '  added_at = COALESCE(holdings.added_at, excluded.added_at), added_by = COALESCE(holdings.added_by, excluded.added_by)'
    ).bind(gameId, ownerId, qty, now, now, auth.session.memberId).run();
  }

  return json({
    ok: true,
    game: {
      id: gameId, name, category, subcategory, kind, qty, available: qty,
      ownerId, ownerName: owner.name, origin: 'user', addedAt: now, addedAtKst: kstStamp(now)
    },
    owner: { id: owner.id, name: owner.name },
    myAvailable: ownerId === auth.session.memberId ? qty : 0
  }, 201);
}
