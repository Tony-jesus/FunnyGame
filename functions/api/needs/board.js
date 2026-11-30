/**
 * GET /api/needs/board — 전체 멤버의 신청·매칭 현황
 * ------------------------------------------------------------------
 * ?from=YYYY-MM-DD&to=YYYY-MM-DD&memberId=2&status=open|matched
 * → 활성 멤버별로 묶어서, 각자 무엇을 몇 개 신청했고
 *   본인 보유분을 몇 개 썼는지 / 누구에게서 몇 개 받는지(원소유자) / 부족 / 상태를 돌려줍니다.
 * · 한 번에 세 번의 조회(needs+games+members / allocations / members)로 만들어
 *   신청이 많아도 D1 왕복이 늘지 않습니다.
 * · 취소된 신청은 기본으로 빼고, status=all 로 요청하면 포함합니다.
 */
import { openDb, listMembers } from '../../_lib/db.js';
import { requireMember } from '../../_lib/session.js';
import { json, fail, cleanText, isValidDate, clampInt, kstStamp } from '../../_lib/http.js';

function placeholders(n) {
  return Array.from({ length: n }, () => '?').join(',');
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const from = cleanText(url.searchParams.get('from'), 10);
  const to = cleanText(url.searchParams.get('to'), 10);
  const status = cleanText(url.searchParams.get('status'), 10);
  const memberId = Number(url.searchParams.get('memberId'));
  const limit = clampInt(url.searchParams.get('limit'), 1, 500, 300);

  if (from && !isValidDate(from)) return fail('시작 날짜(YYYY-MM-DD)를 확인해 주세요.', 400);
  if (to && !isValidDate(to)) return fail('끝 날짜(YYYY-MM-DD)를 확인해 주세요.', 400);
  if (from && to && from > to) return fail('끝 날짜는 시작 날짜 이후여야 합니다.', 400);

  const where = [];
  const params = [];
  if (status === 'all') {
    // 그대로
  } else if (status === 'open' || status === 'matched') {
    where.push('n.status = ?'); params.push(status);
  } else {
    where.push("n.status <> 'cancelled'");
  }
  if (from) { where.push('n.use_date >= ?'); params.push(from); }
  if (to) { where.push('n.use_date <= ?'); params.push(to); }
  if (Number.isInteger(memberId) && memberId > 0) { where.push('n.member_id = ?'); params.push(memberId); }

  const rows = await db.prepare(
    `SELECT n.id, n.member_id, n.game_id, n.qty, n.use_date, n.status, n.memo, n.created_at,
            g.name AS game_name, g.category, g.subcategory, g.kind,
            m.name AS member_name, m.short_name, m.color
       FROM needs n
       JOIN games g ON g.id = n.game_id
       JOIN members m ON m.id = n.member_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY n.use_date, n.id
      LIMIT ?`
  ).bind(...params, limit).all();

  const needs = (rows.results || []).map(r => ({
    id: Number(r.id),
    memberId: Number(r.member_id),
    memberName: r.member_name,
    memberShort: r.short_name || r.member_name,
    memberColor: r.color,
    gameId: Number(r.game_id),
    gameName: r.game_name,
    category: r.category || null,
    subcategory: r.subcategory || null,
    kind: r.kind,
    qty: Number(r.qty),
    useDate: r.use_date,
    status: r.status,
    memo: r.memo || '',
    createdAt: r.created_at,
    createdAtKst: kstStamp(r.created_at),
    allocations: [],
    selfQty: 0,
    borrowedQty: 0,
    allocatedQty: 0,
    remaining: Number(r.qty)
  }));

  if (needs.length) {
    const ids = needs.map(n => n.id);
    const allocRows = await db.prepare(
      `SELECT a.id, a.need_id, a.provider_member_id, a.qty, a.state, a.due_date,
              m.name AS provider_name, m.short_name AS provider_short, m.color AS provider_color
         FROM allocations a
         JOIN members m ON m.id = a.provider_member_id
        WHERE a.need_id IN (${placeholders(ids.length)})
          AND a.state <> 'cancelled'
        ORDER BY a.id`
    ).bind(...ids).all();
    const byNeed = new Map(needs.map(n => [n.id, n]));
    for (const a of allocRows.results || []) {
      const need = byNeed.get(Number(a.need_id));
      if (!need) continue;
      const isSelf = Number(a.provider_member_id) === need.memberId;
      const qty = Number(a.qty) || 0;
      need.allocations.push({
        id: Number(a.id),
        providerId: Number(a.provider_member_id),
        providerName: a.provider_name,
        providerShort: a.provider_short || a.provider_name,
        providerColor: a.provider_color,
        qty,
        state: a.state,
        dueDate: a.due_date,
        isSelf
      });
      if (isSelf) need.selfQty += qty;
      else need.borrowedQty += qty;
      need.allocatedQty += qty;
    }
    for (const need of needs) {
      need.remaining = Math.max(0, need.qty - need.allocatedQty);
      need.ownerNames = need.allocations.filter(a => !a.isSelf).map(a => a.providerName);
    }
  }

  const members = await listMembers(db);
  const groups = new Map();
  for (const m of members) {
    groups.set(m.id, {
      memberId: m.id,
      name: m.name,
      shortName: m.shortName || m.name,
      color: m.color,
      active: Number(m.active) ? 1 : 0,
      needs: [],
      counts: { needs: 0, open: 0, matched: 0 },
      qty: 0,
      selfQty: 0,
      borrowedQty: 0,
      shortage: 0
    });
  }
  for (const need of needs) {
    const g = groups.get(need.memberId);
    if (!g) continue;
    g.needs.push(need);
    g.counts.needs += 1;
    if (need.status === 'open') g.counts.open += 1;
    if (need.status === 'matched') g.counts.matched += 1;
    g.qty += need.qty;
    g.selfQty += need.selfQty;
    g.borrowedQty += need.borrowedQty;
    g.shortage += need.remaining;
  }

  const all = Array.from(groups.values());
  const totals = {
    members: all.filter(g => g.active).length,
    needs: needs.length,
    open: needs.filter(n => n.status === 'open').length,
    matched: needs.filter(n => n.status === 'matched').length,
    qty: needs.reduce((sum, n) => sum + n.qty, 0),
    selfQty: needs.reduce((sum, n) => sum + n.selfQty, 0),
    borrowedQty: needs.reduce((sum, n) => sum + n.borrowedQty, 0),
    shortage: needs.reduce((sum, n) => sum + n.remaining, 0)
  };

  return json({
    ok: true,
    from: from || null,
    to: to || null,
    status: status || 'active',
    memberId: Number.isInteger(memberId) && memberId > 0 ? memberId : null,
    totals,
    members: all,
    count: needs.length
  });
}
