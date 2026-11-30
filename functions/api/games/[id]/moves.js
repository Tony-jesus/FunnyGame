/**
 * GET /api/games/:id/moves?date=YYYY-MM-DD&qty=N — 수량 이동 · 부족 사유 상세
 * ------------------------------------------------------------------
 * · 게임의 소유자별 보유 수량, 그 날짜에 이미 나가 있는(선점·대여) 내역,
 *   내 요청 기준 부족 수량과 그 이유를 한 번에 돌려줍니다.
 * · 부족 이유(reasons) 코드
 *   - claimed : 먼저 신청한 사람이 있어 부족 (총 보유 X개 중 Y개 선점됨)
 *   - holding : 원래 전체 보유 수량이 요청 수량보다 적어 부족
 *   둘 다 해당하면 둘 다 내려갑니다.
 */
import { openDb, listMembers, claimsMap } from '../../../_lib/db.js';
import { requireMember } from '../../../_lib/session.js';
import { json, fail, isValidDate, clampInt, todayKst } from '../../../_lib/http.js';

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const gameId = Number(context.params && context.params.id);
  if (!Number.isInteger(gameId) || gameId <= 0) return fail('게임 번호가 올바르지 않습니다.', 400);

  const url = new URL(context.request.url);
  const dateParam = url.searchParams.get('date') || '';
  const date = isValidDate(dateParam) ? dateParam : todayKst();
  const qty = clampInt(url.searchParams.get('qty'), 1, 99, 1);
  const ownerParam = Number(url.searchParams.get('ownerId'));

  const game = await db.prepare(
    'SELECT id, name, kind, category, subcategory FROM games WHERE id = ?'
  ).bind(gameId).first();
  if (!game) return fail('없는 게임입니다.', 404);

  const members = (await listMembers(db)).filter(m => m.active);
  const holdRes = await db.prepare('SELECT member_id, qty FROM holdings WHERE game_id = ?').bind(gameId).all();
  const holding = new Map((holdRes.results || []).map(r => [Number(r.member_id), Number(r.qty) || 0]));

  const claims = (await claimsMap(db, date, [gameId])).get(gameId) || [];
  const busyByOwner = new Map();
  for (const c of claims) busyByOwner.set(c.ownerId, (busyByOwner.get(c.ownerId) || 0) + c.qty);

  const owners = members.map(m => {
    const held = holding.get(m.id) || 0;
    const busy = busyByOwner.get(m.id) || 0;
    return {
      memberId: m.id,
      name: m.name,
      shortName: m.shortName || m.name,
      color: m.color,
      holding: held,
      busy,
      available: Math.max(0, held - busy)
    };
  });

  const totalHolding = owners.reduce((sum, o) => sum + o.holding, 0);
  const totalBusy = owners.reduce((sum, o) => sum + o.busy, 0);
  const meId = auth.session.memberId;
  const mineOwner = owners.find(o => o.memberId === meId) || { holding: 0, busy: 0, available: 0 };
  const selfUsed = Math.min(qty, mineOwner.available);
  const needQty = qty - selfUsed;
  const othersAvailable = owners
    .filter(o => o.memberId !== meId)
    .reduce((sum, o) => sum + o.available, 0);
  const shortage = Math.max(0, needQty - othersAvailable);

  // 특정 소유자에게 받기로 했을 때 그 사람 기준의 여유·부족
  let owner = null;
  let ownerShortage = 0;
  if (Number.isInteger(ownerParam) && ownerParam > 0 && ownerParam !== meId) {
    const o = owners.find(x => x.memberId === ownerParam);
    if (o) {
      const canTake = Math.min(needQty, o.available);
      ownerShortage = Math.max(0, needQty - canTake);
      owner = {
        memberId: o.memberId, name: o.name, holding: o.holding, busy: o.busy,
        available: o.available, canTake, shortage: ownerShortage
      };
    }
  }

  const reasons = [];
  if (shortage > 0 && totalBusy > 0) reasons.push('claimed');
  if (shortage > 0 && totalHolding < qty) reasons.push('holding');
  if (ownerShortage > 0) reasons.push('owner');

  return json({
    ok: true,
    date,
    game: {
      id: Number(game.id),
      name: game.name,
      kind: game.kind,
      category: game.category || null,
      subcategory: game.subcategory || null
    },
    qty,
    totals: {
      holding: totalHolding,
      busy: totalBusy,
      available: Math.max(0, totalHolding - totalBusy)
    },
    mine: { memberId: meId, holding: mineOwner.holding, busy: mineOwner.busy, available: mineOwner.available, selfUsed },
    needQty,
    othersAvailable,
    shortage,
    owner,
    ownerShortage,
    reasons,
    owners,
    claims
  });
}
