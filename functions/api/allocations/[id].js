/**
 * PATCH /api/allocations/:id — 대여 상태 바꾸기
 *   { action: 'status', state }         상태 직접 선택 (reserved 대여 요청 · active 대여 중 ·
 *                                       returned 반납 완료)
 *   { action: 'activate' }                  예약 → 대여 중 (받았을 때)
 *   { action: 'return' }                    대여 중 → 반납 완료 (가용 수량 즉시 복구)
 *   { action: 'extend', dueDate, memo }     기간 연장 (연장 횟수 +1, 새 반납 예정일)
 *   { action: 'cancel' }                    받기로 한 것을 취소 (아직 받기 전)
 * GET /api/allocations/:id — 한 건 조회
 */
import { openDb } from '../../_lib/db.js';
import { requireMember } from '../../_lib/session.js';
import { getAllocation, recomputeNeedStatus } from '../../_lib/needs.js';
import { recordReturnNote } from '../../_lib/notes.js';
import { json, fail, readJson, isValidDate, todayKst, cleanText, kstStamp } from '../../_lib/http.js';

/** 화면과 같은 3단계 — 대여 요청 · 대여 중 · 반납 완료 */
export const ALLOC_STATES = ['reserved', 'active', 'returned'];

function idOf(context) {
  const id = Number(context.params && context.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function withMemo(oldMemo, line) {
  const base = oldMemo ? String(oldMemo) : '';
  const next = base ? base + ' | ' + line : line;
  return next.slice(0, 500);
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;
  const id = idOf(context);
  const row = id ? await getAllocation(db, id) : null;
  if (!row) return fail('없는 대여 건입니다.', 404);
  return json({ ok: true, allocation: row });
}

export async function onRequestPatch(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const id = idOf(context);
  if (!id) return fail('대여 번호가 올바르지 않습니다.', 400);

  const row = await getAllocation(db, id);
  if (!row) return fail('없는 대여 건입니다.', 404);

  const me = auth.session.memberId;
  const isRequester = row.requester_id === me;
  const isProvider = row.provider_member_id === me;
  if (!isRequester && !isProvider) return fail('이 대여 건을 바꿀 권한이 없습니다.', 403);

  const body = await readJson(context.request);
  const action = cleanText(body.action, 20);
  const now = new Date().toISOString();
  const today = todayKst();

  if (action === 'status') {
    const target = cleanText(body.state, 20);
    if (!ALLOC_STATES.includes(target)) {
      return fail('상태는 대여 요청(reserved) · 대여 중(active) · 반납 완료(returned) 중 하나여야 합니다.', 400, { states: ALLOC_STATES });
    }
    if (row.state === 'cancelled') return fail('취소된 대여 건입니다.', 409, { state: row.state });
    if (row.state === target) {
      return json({ ok: true, allocation: await getAllocation(db, id), unchanged: true, changedKst: kstStamp(row.updated_at) });
    }
    const sets = ['state = ?', 'updated_at = ?'];
    const params = [target, now];
    if (target === 'active') { sets.push('activated_at = COALESCE(activated_at, ?)'); params.push(now); }
    if (target === 'returned') {
      sets.push('returned_at = COALESCE(returned_at, ?)'); params.push(today);
    }
    params.push(id);
    await db.prepare('UPDATE allocations SET ' + sets.join(', ') + ' WHERE id = ?').bind(...params).run();
    return json({
      ok: true,
      allocation: await getAllocation(db, id),
      statusChanged: target,
      changedAt: now,
      changedKst: kstStamp(now),
      availabilityRestored: target === 'returned'
    });
  }

  if (action === 'activate') {
    if (row.state !== 'reserved') return fail('아직 받기 전인 건만 대여 중으로 바꿀 수 있습니다.', 409, { state: row.state });
    await db.prepare("UPDATE allocations SET state = 'active', activated_at = COALESCE(activated_at, ?), updated_at = ? WHERE id = ?").bind(now, now, id).run();
    return json({ ok: true, allocation: await getAllocation(db, id) });
  }

  if (action === 'return') {
    if (row.state !== 'reserved' && row.state !== 'active') {
      return fail('이미 반납되었거나 취소된 건입니다.', 409, { state: row.state });
    }
    const returnMemo = cleanText(body.memo, 200);
    await db.prepare(
      "UPDATE allocations SET state = 'returned', returned_at = ?, updated_at = ?, memo = ? WHERE id = ?"
    ).bind(today, now, returnMemo ? withMemo(row.memo, today + ' 반납: ' + returnMemo) : row.memo, id).run();
    // 반납 메모는 게임 주인(빌려준 사람)의 특이사항으로도 자동 기록
    const savedNote = returnMemo
      ? await recordReturnNote(db, { gameId: row.game_id, memberId: row.provider_member_id, note: returnMemo, allocationId: id })
      : null;
    return json({ ok: true, allocation: await getAllocation(db, id), availabilityRestored: true, note: savedNote });
  }

  if (action === 'extend') {
    if (row.state !== 'reserved' && row.state !== 'active') {
      return fail('반납이 끝난 건은 연장할 수 없습니다.', 409, { state: row.state });
    }
    const dueDate = String(body.dueDate || '');
    if (!isValidDate(dueDate)) return fail('새 반납 예정일(YYYY-MM-DD)을 확인해 주세요.', 400);
    if (row.due_date && dueDate <= row.due_date) {
      return fail('지금 반납 예정일(' + row.due_date + ')보다 뒤 날짜로만 연장할 수 있습니다.', 400, { currentDueDate: row.due_date });
    }
    if (dueDate < row.use_date) return fail('사용일보다 앞선 날짜로는 연장할 수 없습니다.', 400);
    const memo = withMemo(row.memo, today + ' 연장 → ' + dueDate + (body.memo ? ' (' + cleanText(body.memo, 100) + ')' : ''));
    await db.prepare(
      'UPDATE allocations SET due_date = ?, extended_count = extended_count + 1, memo = ?, updated_at = ? WHERE id = ?'
    ).bind(dueDate, memo, now, id).run();
    return json({ ok: true, allocation: await getAllocation(db, id) });
  }

  if (action === 'cancel') {
    if (row.state !== 'reserved') return fail('아직 받기 전인 건만 취소할 수 있습니다.', 409, { state: row.state });
    await db.prepare(
      "UPDATE allocations SET state = 'cancelled', updated_at = ?, memo = ? WHERE id = ?"
    ).bind(now, withMemo(row.memo, today + ' 취소'), id).run();
    const status = await recomputeNeedStatus(db, row.need_id);
    return json({ ok: true, allocation: await getAllocation(db, id), needStatus: status });
  }

  return fail("action 은 'status' · 'activate' · 'return' · 'extend' · 'cancel' 중 하나여야 합니다.", 400);
}
