/**
 * boardgame-20 — 게임·소유자별 특이사항(부속품 누락·분실·파손 등)
 * ------------------------------------------------------------------
 * · game_notes 는 (게임, 소유자) 한 쌍에 한 줄입니다.
 *   반납할 때 메모를 적으면 그 게임 주인(빌려준 사람)의 특이사항으로 자동 기록됩니다.
 * · status: 'open' = 주의가 필요한 메모 / 'resolved' = 해결됨(배지에서 빠짐)
 * · note 에 '이상 없음'처럼 정상이라는 뜻이면 기존 주의 메모를 해결됨으로 바꿉니다.
 */

export const NORMAL_PATTERN = /(이상\s*없|정상|문제\s*없|없음|완전)/;

export function isNormalNote(text) {
  return NORMAL_PATTERN.test(String(text || ''));
}

export async function listGameNotes(db, gameId, status) {
  const params = [gameId];
  let sql = `SELECT n.id, n.game_id AS gameId, n.member_id AS memberId, n.note, n.status,
                    n.source_allocation_id AS sourceAllocationId,
                    n.created_at AS createdAt, n.updated_at AS updatedAt, n.resolved_at AS resolvedAt,
                    m.name AS memberName, m.short_name AS memberShort, m.color AS memberColor
               FROM game_notes n JOIN members m ON m.id = n.member_id
              WHERE n.game_id = ?`;
  if (status) { sql += ' AND n.status = ?'; params.push(status); }
  sql += " ORDER BY (n.status = 'open') DESC, n.updated_at DESC, n.id";
  const res = await db.prepare(sql).bind(...params).all();
  return res.results || [];
}

export async function notesForGames(db, gameIds) {
  if (!Array.isArray(gameIds) || !gameIds.length) return new Map();
  const placeholders = gameIds.map(() => '?').join(',');
  const res = await db.prepare(
    "SELECT n.id, n.game_id AS gameId, n.member_id AS memberId, n.note, n.status, " +
    "n.updated_at AS updatedAt, m.name AS memberName, m.color AS memberColor " +
    "FROM game_notes n JOIN members m ON m.id = n.member_id " +
    "WHERE n.game_id IN (" + placeholders + ") AND n.status = 'open' " +
    "ORDER BY n.updated_at DESC"
  ).bind(...gameIds).all();
  const map = new Map();
  for (const row of res.results || []) {
    if (!map.has(row.gameId)) map.set(row.gameId, []);
    map.get(row.gameId).push(row);
  }
  return map;
}

export async function noteFor(db, gameId, memberId) {
  return db.prepare(
    "SELECT id, note, status, updated_at AS updatedAt FROM game_notes WHERE game_id = ? AND member_id = ?"
  ).bind(gameId, memberId).first();
}

/**
 * 반납 메모 → 특이사항 자동 기록.
 * · 정상 메모이고 기존 메모가 없으면 아무것도 만들지 않습니다.
 * · 정상 메모이고 기존 메모가 있으면 '해결됨'으로 바꿉니다.
 * · 그 외에는 주의 메모로 저장/갱신합니다.
 */
export async function recordReturnNote(db, { gameId, memberId, note, allocationId }) {
  const text = String(note || '').trim().slice(0, 200);
  if (!text) return null;
  const now = new Date().toISOString();
  const existing = await noteFor(db, gameId, memberId);
  if (isNormalNote(text) && !existing) return null;
  const status = isNormalNote(text) ? 'resolved' : 'open';
  await db.prepare(
    `INSERT INTO game_notes (game_id, member_id, note, status, source_allocation_id, created_at, updated_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (game_id, member_id) DO UPDATE SET
       note = excluded.note,
       status = excluded.status,
       source_allocation_id = excluded.source_allocation_id,
       updated_at = excluded.updated_at,
       resolved_at = excluded.resolved_at`
  ).bind(gameId, memberId, text, status, allocationId || null, now, now, status === 'resolved' ? now : null).run();
  return noteFor(db, gameId, memberId);
}

export async function upsertNote(db, { gameId, memberId, note, status }) {
  const text = String(note || '').trim().slice(0, 200);
  if (!text) return null;
  const now = new Date().toISOString();
  const state = status === 'resolved' ? 'resolved' : 'open';
  await db.prepare(
    `INSERT INTO game_notes (game_id, member_id, note, status, source_allocation_id, created_at, updated_at, resolved_at)
     VALUES (?, ?, ?, ?, NULL, ?, ?, ?)
     ON CONFLICT (game_id, member_id) DO UPDATE SET
       note = excluded.note,
       status = excluded.status,
       updated_at = excluded.updated_at,
       resolved_at = excluded.resolved_at`
  ).bind(gameId, memberId, text, state, now, now, state === 'resolved' ? now : null).run();
  return noteFor(db, gameId, memberId);
}
