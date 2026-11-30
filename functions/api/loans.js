/**
 * GET /api/loans — 현재 대여 중 현황 (전체 멤버, 누구에게서 → 누구에게)
 * ------------------------------------------------------------------
 * · 대여 요청(reserved) · 대여 중(active) · 반납 완료(returned) 세 상태를
 *   한 목록으로 돌려줍니다. (반납 끝난 건은 최근 90일만)
 * · 본인 보유분을 자기가 쓰는 건(self)도 타인 대여와 똑같이 들어갑니다.
 *   → 소유자와 사용자가 같아 relation='self' 로 구분합니다.
 * · 쿼리
 *     ?state=reserved|active|returned   그 상태만
 *     (없으면 전부 — 대여 중 → 대여 요청 → 반납 완료 순)
 * · 응답
 *     { ok, count, reservedCount, returnedCount,
 *       counts: { active, reserved, returned },
 *       totals: { loans, reserved, returned, qty, games, holders },
 *       loans: [...] }
 *     loans[i] = { id, gameId, gameName, category, qty, state, stateLabel, extended, extendedCount,
 *                  ownerId, ownerName, holderId, holderName, relation, isSelf,
 *                  useDate, dueDate, whenKst, changedKst, appliedAtKst, overdue, ownerNote }
 */
import { openDb } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { json, fail, todayKst, kstStamp, cleanText } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const me = auth.session.memberId;
  const url = new URL(context.request.url);
  const only = cleanText(url.searchParams.get('state'), 12);
  /* 반납 완료는 최근 90일 것만 — 끝난 건이 무한정 쌓이지 않게 */
  const cutoff = new Date(Date.now() - 90 * 86400000).toISOString();

  const rows = await db.prepare(
    `SELECT a.id, a.qty, a.state, a.due_date, a.extended_count, a.created_at, a.updated_at, a.activated_at,
            n.id AS need_id, n.use_date, n.created_at AS need_created_at,
            g.id AS game_id, g.name AS game_name, g.category,
            a.provider_member_id AS owner_id, om.name AS owner_name, om.color AS owner_color,
            n.member_id AS holder_id, hm.name AS holder_name, hm.color AS holder_color,
            gn.note AS owner_note
       FROM allocations a
       JOIN needs n ON n.id = a.need_id
       JOIN games g ON g.id = n.game_id
       JOIN members om ON om.id = a.provider_member_id
       JOIN members hm ON hm.id = n.member_id
       LEFT JOIN game_notes gn
              ON gn.game_id = n.game_id AND gn.member_id = a.provider_member_id AND gn.status = 'open'
      WHERE (a.state IN ('reserved', 'active')
             OR (a.state = 'returned' AND COALESCE(a.updated_at, a.created_at) >= ?))
        AND n.status <> 'cancelled'
      ORDER BY CASE a.state WHEN 'active' THEN 0 WHEN 'reserved' THEN 1 WHEN 'returned' THEN 2 ELSE 3 END,
               CASE WHEN a.state IN ('reserved', 'active') THEN COALESCE(a.due_date, n.use_date) END ASC,
               COALESCE(a.updated_at, a.created_at) DESC,
               a.id DESC
      LIMIT 300`
  ).bind(cutoff).all();

  const today = todayKst();
  const STATE_LABELS = { reserved: '대여 요청', active: '대여 중', returned: '반납 완료' };
  const all = (rows.results || []).map(r => {
    const state = STATE_LABELS[r.state] ? r.state : 'reserved';
    const active = state === 'active';
    const holderId = Number(r.holder_id);
    const ownerId = Number(r.owner_id);
    const extendedCount = Number(r.extended_count) || 0;
    const isSelf = holderId === ownerId;
    // 대여 중이면 건네받은 시각, 아직 전달 전이면 신청한 시각
    const when = active
      ? (r.activated_at || r.updated_at || r.created_at)
      : (r.need_created_at || r.created_at);
    // 마지막 상태 변경 시각 — 받았어요 · 연장 · 전달 완료 버튼을 누른 시점
    const changed = r.updated_at || r.activated_at || r.created_at;
    return {
      id: Number(r.id),
      needId: Number(r.need_id),
      gameId: Number(r.game_id),
      gameName: r.game_name,
      category: r.category || null,
      qty: Number(r.qty) || 0,
      state,
      stateLabel: STATE_LABELS[state],
      extended: (state === 'active' || state === 'returned') && extendedCount > 0,
      extendedCount,
      ownerId,
      ownerName: r.owner_name,
      ownerColor: r.owner_color,
      holderId,
      holderName: r.holder_name,
      holderColor: r.holder_color,
      relation: isSelf ? 'self' : (holderId === me ? 'borrowed' : (ownerId === me ? 'lent' : 'other')),
      isSelf,
      useDate: r.use_date || null,
      dueDate: r.due_date || null,
      when: when || null,
      whenKst: kstStamp(when),
      changed: changed || null,
      changedKst: kstStamp(changed),
      appliedAtKst: kstStamp(r.need_created_at || r.created_at),
      overdue: !!(state !== 'returned' && r.due_date && r.due_date < today),
      ownerNote: r.owner_note || ''
    };
  });

  const activeLoans = all.filter(l => l.state === 'active');
  const reservedLoans = all.filter(l => l.state === 'reserved');
  const returnedLoans = all.filter(l => l.state === 'returned');
  const shown = ['active', 'reserved', 'returned'].includes(only)
    ? all.filter(l => l.state === only)
    : all;

  const gameIds = new Set(activeLoans.map(l => l.gameId));
  /* '빌려 간 사람'은 다른 사람에게 나간 건만 — 내 보유분 사용(self)은 뺍니다. */
  const holderIds = new Set(activeLoans.filter(l => !l.isSelf).map(l => l.holderId));

  return json({
    ok: true,
    date: today,
    count: activeLoans.length,
    reservedCount: reservedLoans.length,
    returnedCount: returnedLoans.length,
    counts: {
      active: activeLoans.length,
      reserved: reservedLoans.length,
      returned: returnedLoans.length
    },
    totals: {
      loans: activeLoans.length,
      reserved: reservedLoans.length,
      returned: returnedLoans.length,
      qty: activeLoans.reduce((sum, l) => sum + l.qty, 0),
      games: gameIds.size,
      holders: holderIds.size
    },
    loans: shown
  });
}
