/**
 * GET /api/week?date=YYYY-MM-DD — 주간 모임 챙길 목록
 *   · 내가 줄 게임 (받는 사람별)
 *   · 내가 받을 게임 (주는 사람별)
 *   · 내가 반납할 게임 / 돌려받을 게임 (연장 포함, 기한 지난 것도 표시)
 */
import { openDb } from '../_lib/db.js';
import { requireMember } from '../_lib/session.js';
import { json, fail, isValidDate, todayKst, weekRange, kstStamp } from '../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const dateParam = url.searchParams.get('date') || '';
  const date = isValidDate(dateParam) ? dateParam : todayKst();
  const { start, end } = weekRange(date);
  const me = auth.session.memberId;

  const res = await db.prepare(
    `SELECT a.id, a.qty, a.state, a.due_date, a.extended_count, a.memo, a.updated_at, a.created_at,
            n.id AS need_id, n.member_id AS requester_id, n.use_date,
            rm.name AS requester_name, rm.short_name AS requester_short, rm.color AS requester_color,
            a.provider_member_id AS provider_id,
            pm.name AS provider_name, pm.short_name AS provider_short, pm.color AS provider_color,
            g.id AS game_id, g.name AS game_name, g.category, g.kind,
            gn.note AS owner_note
       FROM allocations a
       JOIN needs n ON n.id = a.need_id
       JOIN games g ON g.id = n.game_id
       JOIN members rm ON rm.id = n.member_id
       JOIN members pm ON pm.id = a.provider_member_id
       LEFT JOIN game_notes gn ON gn.game_id = n.game_id AND gn.member_id = a.provider_member_id AND gn.status = 'open'
      WHERE a.state IN ('reserved', 'active') AND n.status <> 'cancelled'`
  ).all();

  const rows = res.results || [];
  const inWeek = d => d >= start && d <= end;

  const giving = new Map();
  const receiving = new Map();
  const returnToGive = new Map();
  const returnToGet = new Map();
  const selfUse = [];

  for (const r of rows) {
    const item = {
      allocationId: r.id,
      needId: r.need_id,
      gameId: r.game_id,
      gameName: r.game_name,
      qty: Number(r.qty) || 0,
      state: r.state,
      changedKst: kstStamp(r.updated_at || r.created_at),
      useDate: r.use_date,
      dueDate: r.due_date,
      extendedCount: Number(r.extended_count) || 0,
      memo: r.memo || '',
      ownerNote: r.owner_note || '',
      ownerName: r.provider_name,
      ownerColor: r.provider_color,
      targetName: r.requester_name,
      targetColor: r.requester_color
    };

    // 이번 주에 주고받는 것
    if (inWeek(r.use_date)) {
      if (r.provider_id === me && r.requester_id !== me) {
        addTo(giving, r.requester_id, r.requester_name, r.requester_color, item);
      }
      if (r.requester_id === me && r.provider_id !== me) {
        addTo(receiving, r.provider_id, r.provider_name, r.provider_color, item);
      }
      if (r.requester_id === me && r.provider_id === me) selfUse.push(item);
    }

    // 반납 기한이 이번 주까지인 것 (지난 주에 빌린 것 포함)
    if (r.due_date && r.due_date <= end) {
      if (r.requester_id === me && r.provider_id !== me) {
        addTo(returnToGive, r.provider_id, r.provider_name, r.provider_color, item);
      }
      if (r.provider_id === me && r.requester_id !== me) {
        addTo(returnToGet, r.requester_id, r.requester_name, r.requester_color, item);
      }
    }
  }

  const groups = map => Array.from(map.values()).map(g => ({
    memberId: g.memberId,
    name: g.name,
    color: g.color,
    items: g.items,
    totalQty: g.items.reduce((s, i) => s + i.qty, 0),
    overdue: g.items.some(i => i.dueDate && i.dueDate < todayKst())
  })).sort((a, b) => b.totalQty - a.totalQty || a.name.localeCompare(b.name, 'ko'));

  const givingList = groups(giving);
  const receivingList = groups(receiving);
  const giveBackList = groups(returnToGive);
  const getBackList = groups(returnToGet);

  return json({
    ok: true,
    date,
    weekStart: start,
    weekEnd: end,
    today: todayKst(),
    giving: givingList,
    receiving: receivingList,
    selfUse,
    returnToGive: giveBackList,
    returnToGet: getBackList,
    counts: {
      giving: givingList.reduce((s, g) => s + g.items.length, 0),
      receiving: receivingList.reduce((s, g) => s + g.items.length, 0),
      returnToGive: giveBackList.reduce((s, g) => s + g.items.length, 0),
      returnToGet: getBackList.reduce((s, g) => s + g.items.length, 0),
      qtyGiving: givingList.reduce((s, g) => s + g.totalQty, 0),
      qtyReceiving: receivingList.reduce((s, g) => s + g.totalQty, 0)
    }
  });
}

function addTo(map, memberId, name, color, item) {
  if (!map.has(memberId)) map.set(memberId, { memberId, name, color, items: [] });
  map.get(memberId).items.push(item);
}
