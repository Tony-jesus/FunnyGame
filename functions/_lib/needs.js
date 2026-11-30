/**
 * boardgame-20 — 신청(needs)·배정(allocations) 공용 로직
 * ------------------------------------------------------------------
 * · 신청 하나의 상태: open(아직 부족) · matched(수량 채움) · cancelled(취소)
 * · 배정 하나의 상태: reserved(받기로 함) → active(대여 중) → returned(반납 완료)
 *                    reserved/active 에서 cancelled(취소)
 */
import { availableQty, listMembers } from './db.js';
import { listGameNotes, noteFor } from './notes.js';

export const ALLOC_STATES = ['reserved', 'active', 'returned', 'cancelled'];

export async function recomputeNeedStatus(db, needId) {
  const need = await db.prepare('SELECT id, qty, status FROM needs WHERE id = ?').bind(needId).first();
  if (!need) return null;
  if (need.status === 'cancelled') return need.status;

  const sum = await db.prepare(
    "SELECT COALESCE(SUM(qty), 0) AS q FROM allocations WHERE need_id = ? AND state <> 'cancelled'"
  ).bind(needId).first();
  const allocated = sum ? Number(sum.q) || 0 : 0;
  const status = allocated >= Number(need.qty) ? 'matched' : 'open';
  await db.prepare('UPDATE needs SET status = ? WHERE id = ?').bind(status, needId).run();
  return status;
}

export async function getAllocation(db, allocationId) {
  return db.prepare(
    `SELECT a.*, n.member_id AS requester_id, n.game_id, n.use_date, n.qty AS need_qty,
            n.status AS need_status, g.name AS game_name
       FROM allocations a
       JOIN needs n ON n.id = a.need_id
       JOIN games g ON g.id = n.game_id
      WHERE a.id = ?`
  ).bind(allocationId).first();
}

/** 신청 상세 — 배정 목록 + 남은 수량 + (부족하면) 받을 수 있는 사람 후보 */
export async function needDetail(db, needId, options) {
  const opts = options || {};
  const need = await db.prepare(
    `SELECT n.*, g.name AS game_name, g.kind AS game_kind, g.category, g.subcategory,
            m.name AS member_name, m.short_name AS member_short
       FROM needs n
       JOIN games g ON g.id = n.game_id
       JOIN members m ON m.id = n.member_id
      WHERE n.id = ?`
  ).bind(needId).first();
  if (!need) return null;

  const rows = await db.prepare(
    `SELECT a.id, a.provider_member_id, a.qty, a.state, a.due_date, a.extended_count,
            a.memo, a.returned_at, a.created_at, a.updated_at, m.name AS provider_name
       FROM allocations a JOIN members m ON m.id = a.provider_member_id
      WHERE a.need_id = ?
      ORDER BY a.id`
  ).bind(needId).all();

  const allocations = (rows.results || []).map(a => ({
    id: a.id,
    providerId: a.provider_member_id,
    providerName: a.provider_name,
    ownerName: a.provider_name,
    qty: Number(a.qty) || 0,
    state: a.state,
    dueDate: a.due_date,
    extendedCount: Number(a.extended_count) || 0,
    memo: a.memo || '',
    returnedAt: a.returned_at,
    createdAt: a.created_at,
    updatedAt: a.updated_at,
    isSelf: a.provider_member_id === need.member_id
  }));

  const allocatedQty = allocations
    .filter(a => a.state !== 'cancelled')
    .reduce((sum, a) => sum + a.qty, 0);
  const remaining = Math.max(0, Number(need.qty) - allocatedQty);

  const detail = {
    id: need.id,
    memberId: need.member_id,
    memberName: need.member_name,
    gameId: need.game_id,
    gameName: need.game_name,
    gameKind: need.game_kind,
    category: need.category,
    subcategory: need.subcategory,
    qty: Number(need.qty),
    useDate: need.use_date,
    status: need.status,
    memo: need.memo || '',
    createdAt: need.created_at,
    allocations,
    allocatedQty,
    remaining,
    candidates: []
  };

  if (opts.withCandidates && remaining > 0 && need.status !== 'cancelled') {
    detail.candidates = await candidatesFor(db, need);
  }
  detail.gameNotes = await listGameNotes(db, need.game_id, 'open');
  return detail;
}

/** 다른 4명 중 그 날짜에 여유가 있는 사람 (여유 0인 사람도 함께 표시) */
export async function candidatesFor(db, need) {
  const members = await listMembers(db);
  const out = [];
  for (const m of members) {
    if (m.id === need.member_id || !m.active) continue;
    const info = await availableQty(db, m.id, need.game_id, need.use_date);
    const note = await noteFor(db, need.game_id, m.id);
    out.push({
      memberId: m.id,
      name: m.name,
      shortName: m.shortName,
      color: m.color,
      holding: info.qty,
      busy: info.busy,
      available: info.available,
      note: note && note.status === 'open' ? note.note : '',
      noteUpdatedAt: note ? note.updatedAt : null
    });
  }
  out.sort((a, b) => b.available - a.available || a.memberId - b.memberId);
  return out;
}
