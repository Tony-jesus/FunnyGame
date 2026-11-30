/**
 * GET /api/allocations?scope=borrowed|lent|all — 내 대여 건 목록
 */
import { openDb } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { json, fail, todayKst, kstStamp } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const scope = url.searchParams.get('scope') || 'all';
  const me = auth.session.memberId;

  const rows = await db.prepare(
    `SELECT a.id, a.qty, a.state, a.due_date, a.extended_count, a.memo, a.returned_at, a.updated_at,
            a.provider_member_id, a.created_at,
            n.id AS need_id, n.member_id AS requester_id, n.use_date, n.qty AS need_qty,
            g.id AS game_id, g.name AS game_name, g.category,
            gn.note AS owner_note, gn.updated_at AS owner_note_updated,
            pm.name AS provider_name, pm.color AS provider_color,
            rm.name AS requester_name, rm.color AS requester_color
       FROM allocations a
       JOIN needs n ON n.id = a.need_id
       JOIN games g ON g.id = n.game_id
       JOIN members pm ON pm.id = a.provider_member_id
       JOIN members rm ON rm.id = n.member_id
       LEFT JOIN game_notes gn ON gn.game_id = n.game_id AND gn.member_id = a.provider_member_id AND gn.status = 'open'
      WHERE n.status <> 'cancelled'
        AND (n.member_id = ? OR a.provider_member_id = ?)
        AND a.state <> 'cancelled'
      ORDER BY (a.state IN ('reserved','active')) DESC, COALESCE(a.due_date, n.use_date) ASC, a.id DESC`
  ).bind(me, me).all();

  const items = (rows.results || []).map(r => {
    const isBorrowed = r.requester_id === me && r.provider_member_id !== me;
    const isLent = r.provider_member_id === me && r.requester_id !== me;
    return {
      id: r.id,
      needId: r.need_id,
      gameId: r.game_id,
      gameName: r.game_name,
      category: r.category,
      qty: Number(r.qty) || 0,
      state: r.state,
      useDate: r.use_date,
      dueDate: r.due_date,
      extendedCount: Number(r.extended_count) || 0,
      memo: r.memo || '',
      returnedAt: r.returned_at,
      updatedAt: r.updated_at || null,
      changedKst: kstStamp(r.updated_at || r.created_at),
      stateLabel: ({ reserved: '대여 요청', active: '대여 중', returned: '반납 완료' })[r.state] || r.state,
      ownerId: r.provider_member_id,
      ownerName: r.provider_name,
      providerId: r.provider_member_id,
      providerName: r.provider_name,
      providerColor: r.provider_color,
      requesterId: r.requester_id,
      requesterName: r.requester_name,
      requesterColor: r.requester_color,
      relation: isBorrowed ? 'borrowed' : (isLent ? 'lent' : 'self'),
      ownerNote: r.owner_note || '',
      overdue: !!(r.due_date && r.due_date < todayKst() && (r.state === 'reserved' || r.state === 'active'))
    };
  });

  const filtered = scope === 'borrowed' ? items.filter(i => i.relation === 'borrowed')
    : scope === 'lent' ? items.filter(i => i.relation === 'lent')
    : scope === 'self' ? items.filter(i => i.relation === 'self')
    : items;

  return json({ ok: true, scope, count: filtered.length, allocations: filtered });
}
