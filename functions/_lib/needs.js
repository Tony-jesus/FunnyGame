/**
 * boardgame-20 — 신청(needs)·배정(allocations) 공용 로직
 * ------------------------------------------------------------------
 * · 신청 하나의 상태: open(아직 부족) · matched(수량 채움) · cancelled(취소)
 * · 배정 하나의 상태: reserved(받기로 함) → active(대여 중) → returned(반납 완료)
 *                    reserved/active 에서 cancelled(취소)
 */
import { availableQty, claimsMap, listMembers } from './db.js';
import { listGameNotes, noteFor } from './notes.js';
import { kstStamp, isValidDate, todayKst, cleanText } from './http.js';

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
            m.name AS member_name, m.short_name AS member_short, m.color AS member_color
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
    changedKst: kstStamp(a.updated_at || a.created_at),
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
    createdAtKst: kstStamp(need.created_at),
    claims: [],
    allocations,
    allocatedQty,
    remaining,
    candidates: []
  };

  /* 매칭 모달의 맨 첫 줄 — 신청자 본인의 보유분(이미 확정된 몫) */
  if (opts.withCandidates) {
    const mine = await availableQty(db, need.member_id, need.game_id, need.use_date);
    detail.selfInfo = {
      memberId: need.member_id,
      name: need.member_name,
      shortName: need.member_short,
      color: need.member_color || null,
      holding: mine.qty,
      busy: mine.busy,
      available: mine.available,
      used: allocations
        .filter(a => a.isSelf && a.state !== 'cancelled')
        .reduce((sum, a) => sum + a.qty, 0)
    };
  }

  if (opts.withCandidates && remaining > 0 && need.status !== 'cancelled') {
    detail.candidates = await candidatesFor(db, need);
  }
  detail.gameNotes = await listGameNotes(db, need.game_id, 'open');
  detail.claims = (await claimsMap(db, need.use_date, [need.game_id])).get(Number(need.game_id)) || [];
  return detail;
}

/** 다른 4명 중 그 날짜에 여유가 있는 사람 (여유 0인 사람도 함께 표시) */
export async function candidatesFor(db, need) {
  const members = await listMembers(db);
  const claims = (await claimsMap(db, need.use_date, [need.game_id])).get(Number(need.game_id)) || [];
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
      claims: claims.filter(c => c.ownerId === m.id),
      note: note && note.status === 'open' ? note.note : '',
      noteUpdatedAt: note ? note.updatedAt : null
    });
  }
  out.sort((a, b) => b.available - a.available || a.memberId - b.memberId);
  return out;
}


/**
 * 단건 필요 신청 생성 — POST /api/needs 와 '다시 신청'(needs/:id/repeat) 이 함께 씁니다.
 * · 본인 보유분에서 먼저 차감하고, 부족하면 후보를 돌려줍니다.
 * · 본인 보유분(내가 사용) 배정도 타인 대여와 똑같이 '대여 요청'(reserved)으로 시작하고,
 *   내 대여 관리에서 '대여 중'(active) → '반납 완료'(returned)로 바뀝니다.
 * · 규칙(수량 1~99, 날짜 형식·지난 날짜 30일 제한)은 두 경로 모두 동일합니다.
 */
export async function createNeed(db, memberId, input) {
  const gameId = Number(input && input.gameId);
  const qty = Number(input && input.qty);
  const useDate = String((input && input.useDate) || '').trim();

  if (!Number.isInteger(gameId) || gameId <= 0) return { ok: false, status: 400, message: '게임을 선택해 주세요.' };
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
    return { ok: false, status: 400, message: '필요 수량은 1~99 사이 정수로 입력해 주세요.' };
  }
  if (!isValidDate(useDate)) return { ok: false, status: 400, message: '사용 날짜(YYYY-MM-DD)를 확인해 주세요.' };
  if (useDate < todayKst()) {
    const past = new Date(todayKst() + 'T00:00:00Z').getTime() - new Date(useDate + 'T00:00:00Z').getTime();
    if (past > 30 * 86400000) {
      return { ok: false, status: 400, message: '지난 날짜는 30일 전까지만 등록할 수 있습니다.' };
    }
  }

  const game = await db.prepare('SELECT id, name FROM games WHERE id = ?').bind(gameId).first();
  if (!game) return { ok: false, status: 404, message: '없는 게임입니다.' };

  const mine = await availableQty(db, memberId, gameId, useDate);
  const selfQty = Math.min(qty, mine.available);
  const shortage = qty - selfQty;
  const now = new Date().toISOString();

  const inserted = await db.prepare(
    'INSERT INTO needs (member_id, game_id, qty, use_date, status, memo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).bind(memberId, gameId, qty, useDate, shortage > 0 ? 'open' : 'matched',
    cleanText(input && input.memo, 200) || null, now).run();
  const needId = inserted && inserted.meta ? Number(inserted.meta.last_row_id) : null;
  if (!needId) return { ok: false, status: 500, message: '신청을 저장하지 못했습니다.' };

  if (selfQty > 0) {
    /* 타인에게 받는 배정과 같은 '대여 요청'으로 시작 — 내 대여 관리에서 대여 중·반납 완료로 바꿉니다. */
    await db.prepare(
      `INSERT INTO allocations (need_id, provider_member_id, qty, state, due_date, memo, created_at, updated_at)
       VALUES (?, ?, ?, 'reserved', ?, '내 보유분', ?, ?)`
    ).bind(needId, memberId, selfQty, useDate, now, now).run();
  }

  const need = await needDetail(db, needId, { withCandidates: true });
  const candidates = shortage > 0
    ? await candidatesFor(db, { member_id: memberId, game_id: gameId, use_date: useDate })
    : [];
  return {
    ok: true,
    status: 201,
    need,
    selfUsed: selfQty,
    selfAvailableBefore: mine.available,
    shortage,
    candidates
  };
}
