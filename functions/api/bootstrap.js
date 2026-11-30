/**
 * GET /api/bootstrap — 입장 직후 화면에 필요한 기본 정보
 *   멤버 5명 · 전체 통계 · 주제 분류 · 내 정보 · 진행 중인 내 신청 수
 */
import { openDb, listMembers, getMember } from '../_lib/db.js';
import { requireSession } from '../_lib/session.js';
import { json, fail } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try {
    db = await openDb(env);
  } catch (err) {
    return fail(err.message, 500);
  }

  const auth = await requireSession(context);
  if (!auth.ok) return auth.response;

  const me = auth.session.memberId ? await getMember(db, auth.session.memberId) : null;

  const totals = await db.prepare(
    `SELECT COUNT(*) AS items,
            SUM(CASE WHEN g.kind = 'game' THEN 1 ELSE 0 END) AS games,
            SUM(CASE WHEN g.kind = 'etc' THEN 1 ELSE 0 END) AS etc,
            (SELECT COALESCE(SUM(h.qty), 0) FROM holdings h JOIN members m ON m.id = h.member_id WHERE COALESCE(m.active, 1) = 1) AS totalQty
       FROM games g`
  ).first();

  const memberRows = await db.prepare(
    `SELECT m.id, COALESCE(SUM(h.qty), 0) AS qty
       FROM members m LEFT JOIN holdings h ON h.member_id = m.id
      GROUP BY m.id ORDER BY m.sort`
  ).all();
  const memberTotals = {};
  for (const row of memberRows.results || []) memberTotals[row.id] = Number(row.qty) || 0;

  const catRows = await db.prepare(
    `SELECT COALESCE(category, '미분류') AS name, COUNT(*) AS count
       FROM games GROUP BY COALESCE(category, '미분류') ORDER BY count DESC`
  ).all();

  const openNeeds = me ? await db.prepare(
    `SELECT COUNT(*) AS n FROM needs WHERE member_id = ? AND status = 'open'`
  ).bind(me.id).first() : null;

  // 상단 '📦 현재 대여 중 N건' 버튼용 — 전체 멤버 기준 지금 나가 있는 대여 건수
  // (본인 보유분을 자기가 쓰는 건도 같은 3단계로 집계합니다.)
  const loanRows = await db.prepare(
    `SELECT CASE WHEN a.state = 'active' THEN 'active' ELSE 'reserved' END AS kind, COUNT(*) AS n
       FROM allocations a JOIN needs n ON n.id = a.need_id
      WHERE a.state IN ('reserved', 'active')
        AND n.status <> 'cancelled'
      GROUP BY kind`
  ).all();
  const loanCounts = { active: 0, reserved: 0 };
  for (const row of loanRows.results || []) {
    if (row.kind === 'active') loanCounts.active = Number(row.n) || 0;
    else loanCounts.reserved = Number(row.n) || 0;
  }

  const changed = await db.prepare("SELECT value FROM settings WHERE key = 'entry_code_changed_at'").first();

  return json({
    ok: true,
    me,
    isAdmin: !!auth.session.admin,
    members: await listMembers(db),
    stats: {
      items: Number(totals.items) || 0,
      games: Number(totals.games) || 0,
      etc: Number(totals.etc) || 0,
      totalQty: Number(totals.totalQty) || 0,
      memberTotals,
      openNeeds: openNeeds ? Number(openNeeds.n) : 0,
      activeLoans: loanCounts.active,
      reservedLoans: loanCounts.reserved
    },
    categories: (catRows.results || []).map(r => ({ name: r.name, count: Number(r.count) })),
    customEntryCode: !!changed
  });
}
