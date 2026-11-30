/**
 * GET /api/history?year=2026&month=11 — 연·월·주별 사용/대여 이력
 *   · years    : 기록이 있는 연도 목록
 *   · months   : 그 해 12개월 × 5명 사용 횟수
 *   · weeks    : (월을 고르면) 그 달의 주별 횟수
 *   · entries  : (월을 고르면) 날짜·사람·게임 목록 (시트 기록 + 대여 기록)
 *                site 기록은 createdKst(기입 MM/DD HH:MM)를 함께 줍니다.
 */
import { openDb } from '../_lib/db.js';
import { requireSession } from '../_lib/session.js';
import { json, fail, clampInt, weekRange, kstStamp } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireSession(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const thisYear = new Date(Date.now() + 9 * 3600 * 1000).getUTCFullYear();
  const year = clampInt(url.searchParams.get('year'), 2000, 2100, thisYear);
  const monthParam = url.searchParams.get('month');
  const month = monthParam ? clampInt(monthParam, 1, 12, 0) : 0;

  const from = year + '-01-01';
  const to = (year + 1) + '-01-01';
  const rows = await db.prepare(
    `SELECT origin, d, member_id, game_name, source, owner_name, requester_name, created_at FROM (
        SELECT 'sheet' AS origin, used_on AS d, member_id, game_name, source,
               NULL AS owner_name, NULL AS requester_name, NULL AS created_at
          FROM usage_log WHERE used_on >= ? AND used_on < ?
        UNION ALL
        SELECT 'site' AS origin, n.use_date AS d, n.member_id, g.name AS game_name,
               CASE WHEN a.provider_member_id = n.member_id THEN 'self' ELSE 'rental' END AS source,
               pm.name AS owner_name, rm.name AS requester_name, a.created_at AS created_at
          FROM allocations a
          JOIN needs n ON n.id = a.need_id
          JOIN games g ON g.id = n.game_id
          JOIN members pm ON pm.id = a.provider_member_id
          JOIN members rm ON rm.id = n.member_id
         WHERE a.state <> 'cancelled' AND n.use_date >= ? AND n.use_date < ?
     )
     ORDER BY d DESC`
  ).bind(from, to, from, to).all();
  const list = rows.results || [];

  const monthRows = [];
  for (let m = 1; m <= 12; m++) monthRows.push({ month: m, total: 0, byMember: {}, bySource: {} });

  const yearByMember = {};
  const yearBySource = {};
  for (const r of list) {
    const m = Number(String(r.d).slice(5, 7));
    const bucket = monthRows[m - 1];
    if (!bucket) continue;
    bucket.total += 1;
    bucket.byMember[r.member_id] = (bucket.byMember[r.member_id] || 0) + 1;
    bucket.bySource[r.source] = (bucket.bySource[r.source] || 0) + 1;
    yearByMember[r.member_id] = (yearByMember[r.member_id] || 0) + 1;
    yearBySource[r.source] = (yearBySource[r.source] || 0) + 1;
  }

  // 연도 목록 — 기록이 있는 해
  const yearsRows = await db.prepare(
    `SELECT DISTINCT substr(d, 1, 4) AS y FROM (
        SELECT used_on AS d FROM usage_log
        UNION ALL
        SELECT n.use_date AS d FROM allocations a JOIN needs n ON n.id = a.need_id WHERE a.state <> 'cancelled'
     ) ORDER BY y DESC`
  ).all();
  const years = (yearsRows.results || []).map(r => Number(r.y)).filter(Boolean);

  let weeks = [];
  let entries = [];
  let topGames = [];
  if (month) {
    const monthPrefix = year + '-' + String(month).padStart(2, '0');
    const monthList = list.filter(r => String(r.d).startsWith(monthPrefix));

    const weekMap = new Map();
    for (const r of monthList) {
      const { start, end } = weekRange(r.d);
      const key = start;
      if (!weekMap.has(key)) weekMap.set(key, { weekStart: start, weekEnd: end, total: 0, byMember: {}, bySource: {}, items: [] });
      const w = weekMap.get(key);
      w.total += 1;
      w.byMember[r.member_id] = (w.byMember[r.member_id] || 0) + 1;
      w.bySource[r.source] = (w.bySource[r.source] || 0) + 1;
      if (w.items.length < 80) {
        w.items.push({
          date: r.d,
          memberId: r.member_id,
          gameName: r.game_name,
          source: r.source,
          origin: r.origin,
          ownerName: r.owner_name || null,
          requesterName: r.requester_name || null,
          createdKst: r.origin === 'site' ? kstStamp(r.created_at) : ''
        });
      }
    }
    // 최신 주가 맨 위, 각 주 안의 내역도 최신 날짜 순
    weeks = Array.from(weekMap.values()).sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1));
    for (const w of weeks) w.items.sort((a, b) => (a.date === b.date ? b.memberId - a.memberId : (a.date < b.date ? 1 : -1)));

    entries = monthList.slice(0, 400).map(r => ({
      date: r.d,
      memberId: r.member_id,
      gameName: r.game_name,
      source: r.source,
      origin: r.origin,
      ownerName: r.owner_name || null,
      requesterName: r.requester_name || null,
      createdKst: r.origin === 'site' ? kstStamp(r.created_at) : ''
    }));

    const counts = new Map();
    for (const r of monthList) {
      const key = String(r.game_name || '').trim();
      if (!key) continue;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    topGames = Array.from(counts, ([gameName, count]) => ({ gameName, count }))
      .sort((a, b) => b.count - a.count || a.gameName.localeCompare(b.gameName, 'ko'))
      .slice(0, 8);
  }

  return json({
    ok: true,
    year,
    month,
    years,
    yearTotals: { total: list.length, byMember: yearByMember, bySource: yearBySource },
    months: monthRows,
    weeks,
    entries,
    topGames
  });
}
