/**
 * POST /api/needs/:id/allocate — 부족한 수량을 다른 사람에게 받기
 *   body: { picks: [{memberId, qty}], auto?: true, dueDate?, memo? }
 *   · 본인 보유분은 신청할 때 이미 차감되었습니다. 여기서는 '다른 사람' 몫만 정합니다.
 *   · 누구에게 몇 개 받을지 직접 고르거나(auto=false), 여유가 많은 사람부터 자동 배정(auto=true).
 *   · 서버가 그 날짜의 가용 수량을 다시 계산해 초과 배정을 막고,
 *     저장 뒤 한 번 더 확인해 넘치면 방금 넣은 배정을 되돌립니다.
 */
import { openDb, availableQty, getMember } from '../../../_lib/db.js';
import { requireMember } from '../../../_lib/session.js';
import { needDetail, candidatesFor, recomputeNeedStatus } from '../../../_lib/needs.js';
import { json, fail, readJson, isValidDate, addDays, todayKst } from '../../../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const needId = Number(context.params && context.params.id);
  if (!Number.isInteger(needId) || needId <= 0) return fail('신청 번호가 올바르지 않습니다.', 400);

  const need = await db.prepare(
    `SELECT n.*, g.name AS game_name FROM needs n JOIN games g ON g.id = n.game_id WHERE n.id = ?`
  ).bind(needId).first();
  if (!need) return fail('없는 신청입니다.', 404);
  if (need.member_id !== auth.session.memberId) return fail('내가 올린 신청에만 매칭할 수 있습니다.', 403);
  if (need.status === 'cancelled') return fail('취소된 신청입니다.', 409);

  const sumRow = await db.prepare(
    "SELECT COALESCE(SUM(qty), 0) AS q FROM allocations WHERE need_id = ? AND state <> 'cancelled'"
  ).bind(needId).first();
  const allocated = sumRow ? Number(sumRow.q) || 0 : 0;
  const remaining = Math.max(0, Number(need.qty) - allocated);
  if (remaining === 0) return fail('이미 필요한 수량이 모두 채워졌습니다.', 409, { code: 'already_full' });

  const body = await readJson(context.request);
  const dueDateInput = body.dueDate ? String(body.dueDate) : '';
  if (dueDateInput && (!isValidDate(dueDateInput) || dueDateInput < need.use_date)) {
    return fail('반납 예정일은 사용일(' + need.use_date + ') 이후 날짜여야 합니다.', 400);
  }
  const dueDate = dueDateInput || addDays(need.use_date, 7);

  const candidates = await candidatesFor(db, need);
  const availableBy = new Map(candidates.map(c => [c.memberId, c.available]));

  // 1) 받을 사람 정하기
  let picks = [];
  if (body.auto === true) {
    let left = remaining;
    for (const c of candidates) {
      if (left <= 0) break;
      const take = Math.min(left, c.available);
      if (take > 0) {
        picks.push({ memberId: c.memberId, qty: take });
        left -= take;
      }
    }
    if (!picks.length) {
      return fail('그 날짜에 빌릴 수 있는 여유 수량이 없습니다. 날짜를 바꾸거나 직접 보유한 게임을 이용해 주세요.', 409, {
        code: 'no_availability',
        candidates
      });
    }
  } else if (Array.isArray(body.picks)) {
    const merged = new Map();
    for (const raw of body.picks) {
      const memberId = Number(raw && raw.memberId);
      const qty = Number(raw && raw.qty);
      if (!Number.isInteger(memberId) || !Number.isInteger(qty) || qty < 1 || qty > 99) {
        return fail('받을 사람과 수량을 확인해 주세요.', 400);
      }
      if (memberId === need.member_id) {
        return fail('본인 몫은 신청할 때 자동으로 차감됩니다. 다른 사람만 고를 수 있습니다.', 400);
      }
      merged.set(memberId, (merged.get(memberId) || 0) + qty);
    }
    picks = Array.from(merged, ([memberId, qty]) => ({ memberId, qty }));
    if (!picks.length) return fail('받을 사람을 한 명 이상 골라 주세요.', 400);
  } else {
    return fail('받을 사람을 고르거나 자동 매칭을 선택해 주세요.', 400);
  }

  const totalPicks = picks.reduce((sum, p) => sum + p.qty, 0);
  if (totalPicks > remaining) {
    return fail('남은 필요 수량(' + remaining + '개)보다 많이 배정할 수 없습니다.', 400, { remaining, requested: totalPicks });
  }

  // 2) 사람별 가용 수량 확인 (한 명이라도 모자라면 아무것도 저장하지 않음)
  const shortages = [];
  for (const p of picks) {
    const member = await getMember(db, p.memberId);
    if (!member) return fail('없는 멤버입니다.', 400);
    const available = availableBy.has(p.memberId)
      ? availableBy.get(p.memberId)
      : (await availableQty(db, p.memberId, need.game_id, need.use_date)).available;
    if (p.qty > available) {
      shortages.push({ memberId: p.memberId, name: member.name, requested: p.qty, available });
    }
  }
  if (shortages.length) {
    return fail('여유 수량이 모자란 사람이 있습니다: ' +
      shortages.map(s => s.name + ' ' + s.available + '개(요청 ' + s.requested + '개)').join(', '),
      409, { code: 'over_capacity', shortages, candidates });
  }

  // 3) 저장
  const now = new Date().toISOString();
  const insertedIds = [];
  for (const p of picks) {
    const res = await db.prepare(
      `INSERT INTO allocations (need_id, provider_member_id, qty, state, due_date, extended_count, memo, created_at, updated_at)
       VALUES (?, ?, ?, 'reserved', ?, 0, ?, ?, ?)`
    ).bind(needId, p.memberId, p.qty, dueDate, body.memo ? String(body.memo).slice(0, 200) : null, now, now).run();
    if (res && res.meta) insertedIds.push(Number(res.meta.last_row_id));
  }

  // 4) 저장 뒤 재확인 — 넘치면 방금 넣은 것을 되돌립니다.
  const overflow = [];
  for (const p of picks) {
    const info = await availableQty(db, p.memberId, need.game_id, need.use_date);
    if (info.busy > info.qty) overflow.push({ memberId: p.memberId, qty: info.qty, busy: info.busy });
  }
  if (overflow.length) {
    if (insertedIds.length) {
      await db.prepare(
        'DELETE FROM allocations WHERE id IN (' + insertedIds.map(() => '?').join(',') + ')'
      ).bind(...insertedIds).run();
    }
    return fail('같은 순간 다른 신청이 먼저 수량을 가져갔습니다. 다시 확인해 주세요.', 409, { code: 'race_lost', overflow });
  }

  const status = await recomputeNeedStatus(db, needId);
  const detail = await needDetail(db, needId, { withCandidates: true });

  return json({
    ok: true,
    need: detail,
    status,
    allocatedNow: totalPicks,
    remaining: detail.remaining,
    dueDate,
    auto: body.auto === true
  });
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;
  const needId = Number(context.params && context.params.id);
  const need = await db.prepare('SELECT * FROM needs WHERE id = ?').bind(needId).first();
  if (!need) return fail('없는 신청입니다.', 404);
  return json({
    ok: true,
    remaining: Math.max(0, Number(need.qty) - 0),
    candidates: await candidatesFor(db, need),
    today: todayKst()
  });
}
