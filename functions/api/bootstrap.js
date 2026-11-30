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

  const changed = await db.prepare("SELECT value FROM settings WHERE key = 'entry_code_changed_at'").first();

  return json({
    ok: true,
    me,
    members: await listMembers(db),
    stats: {
      items: Number(totals.items) || 0,
      games: Number(totals.games) || 0,
      etc: Number(totals.etc) || 0,
      totalQty: Number(totals.totalQty) || 0,
      memberTotals,
      openNeeds: openNeeds ? Number(openNeeds.n) : 0
    },
    categories: (catRows.results || []).map(r => ({ name: r.name, count: Number(r.count) })),
    customEntryCode: !!changed
  });
}
