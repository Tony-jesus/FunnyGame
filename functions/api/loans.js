/**
 * GET /api/loans — 현재 대여 중 현황 (전체 멤버, 누구에게서 → 누구에게)
 * ------------------------------------------------------------------
 * · 대여 중(active) + 대여 요청(reserved) 배정을 한 목록으로 돌려줍니다.
 * · 본인 보유분을 자기가 쓰는 건(self)은 '이동'이 아니므로 뺍니다.
 * · 쿼리
 *     ?state=active   대여 중만
 *     ?state=reserved 대여 요청만
 *     (없으면 둘 다 — active 먼저)
 * · 응답
 *     { ok, count, reservedCount, totals: { loans, reserved, qty, games, holders }, loans: [...] }
 *     loans[i] = { id, gameId, gameName, category, qty, state, stateLabel, extended, extendedCount,
 *                  ownerId, ownerName, holderId, holderName, relation,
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
      WHERE a.state IN ('reserved', 'active')
        AND n.status <> 'cancelled'
        AND n.member_id <> a.provider_member_id
      ORDER BY CASE WHEN a.state = 'active' THEN 0 ELSE 1 END,
               COALESCE(a.due_date, n.use_date) ASC,
               a.id ASC`
  ).all();

  const today = todayKst();
  const all = (rows.results || []).map(r => {
    const active = r.state === 'active';
    const holderId = Number(r.holder_id);
    const ownerId = Number(r.owner_id);
    const extendedCount = Number(r.extended_count) || 0;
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
      state: active ? 'active' : 'reserved',
      stateLabel: active ? '대여 중' : '대여 요청',
      extended: active && extendedCount > 0,
      extendedCount,
      ownerId,
      ownerName: r.owner_name,
      ownerColor: r.owner_color,
      holderId,
      holderName: r.holder_name,
      holderColor: r.holder_color,
      relation: holderId === me ? 'borrowed' : (ownerId === me ? 'lent' : 'other'),
      useDate: r.use_date || null,
      dueDate: r.due_date || null,
      when: when || null,
      whenKst: kstStamp(when),
      changed: changed || null,
      changedKst: kstStamp(changed),
      appliedAtKst: kstStamp(r.need_created_at || r.created_at),
      overdue: !!(r.due_date && r.due_date < today),
      ownerNote: r.owner_note || ''
    };
  });

  const activeLoans = all.filter(l => l.state === 'active');
  const reservedLoans = all.filter(l => l.state === 'reserved');
  const shown = only === 'active' ? activeLoans : only === 'reserved' ? reservedLoans : all;

  const gameIds = new Set(activeLoans.map(l => l.gameId));
  const holderIds = new Set(activeLoans.map(l => l.holderId));

  return json({
    ok: true,
    date: today,
    count: activeLoans.length,
    reservedCount: reservedLoans.length,
    totals: {
      loans: activeLoans.length,
      reserved: reservedLoans.length,
      qty: activeLoans.reduce((sum, l) => sum + l.qty, 0),
      games: gameIds.size,
      holders: holderIds.size
    },
    loans: shown
  });
}
