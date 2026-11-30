/**
 * POST /api/reset-loans — 대여 현황 리셋 (관리자 모드에서만)
 *   body: { scope: 'all' | 'reserved' | 'active' | 'returned' }
 *
 * · 그 상태의 배정(allocations)을 지우고, 빈 껍데기가 된 신청(needs)을 함께 정리합니다.
 *   → 지운 만큼 원소유자의 가용 수량이 곧바로 원래대로 돌아옵니다.
 * · 보유 수량(holdings) · 게임 목록(games) · 시트 과거 이력(usage_log)은 건드리지 않습니다.
 * · 되돌릴 수 없는 작업이라 화면에서는 확인창을 거쳐 부르고, 서버에서도 관리자 토큰을 확인합니다.
 */
import { openDb } from '../_lib/db.js';
import { requireAdmin } from '../_lib/session.js';
import { recomputeNeedStatus } from '../_lib/needs.js';
import { json, fail, readJson, cleanText } from '../_lib/http.js';

const SCOPES = { all: '전체', reserved: '대여 요청', active: '대여 중', returned: '반납 완료' };

async function countOf(db, table) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM ' + table).first();
  return row ? Number(row.n) || 0 : 0;
}

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireAdmin(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const scope = cleanText(body.scope, 12) || 'all';
  if (!SCOPES[scope]) {
    return fail('리셋 범위는 all · reserved · active · returned 중 하나여야 합니다.', 400, { scopes: Object.keys(SCOPES) });
  }

  /* 지우기 전에 보존해야 할 것들 — 응답에 그대로 담아 확인할 수 있게 합니다. */
  const before = {
    holdings: await countOf(db, 'holdings'),
    games: await countOf(db, 'games'),
    usageLog: await countOf(db, 'usage_log')
  };

  /* 이번 리셋으로 배정이 사라지는 신청들 */
  const affected = scope === 'all'
    ? await db.prepare('SELECT DISTINCT need_id FROM allocations').all()
    : await db.prepare('SELECT DISTINCT need_id FROM allocations WHERE state = ?').bind(scope).all();
  const needIds = Array.from(new Set((affected.results || []).map(r => Number(r.need_id)).filter(n => n > 0)));

  const removed = scope === 'all'
    ? await db.prepare('DELETE FROM allocations').run()
    : await db.prepare('DELETE FROM allocations WHERE state = ?').bind(scope).run();
  const removedAllocations = removed && removed.meta ? Number(removed.meta.changes) || 0 : 0;

  /* 배정이 하나도 남지 않은 신청은 '고아'라 함께 정리하고, 남은 신청은 상태를 다시 셉니다. */
  let removedNeeds = 0;
  for (const needId of needIds) {
    const left = await db.prepare(
      "SELECT COUNT(*) AS n FROM allocations WHERE need_id = ? AND state <> 'cancelled'"
    ).bind(needId).first();
    if (!left || Number(left.n) === 0) {
      await db.prepare('DELETE FROM allocations WHERE need_id = ?').bind(needId).run();
      await db.prepare('DELETE FROM needs WHERE id = ?').bind(needId).run();
      removedNeeds++;
    } else {
      await recomputeNeedStatus(db, needId);
    }
  }

  const after = {
    holdings: await countOf(db, 'holdings'),
    games: await countOf(db, 'games'),
    usageLog: await countOf(db, 'usage_log')
  };

  const stateRows = await db.prepare(
    `SELECT a.state AS state, COUNT(*) AS n
       FROM allocations a JOIN needs n ON n.id = a.need_id
      WHERE n.status <> 'cancelled'
      GROUP BY a.state`
  ).all();
  const counts = { reserved: 0, active: 0, returned: 0 };
  for (const row of stateRows.results || []) {
    if (counts[row.state] !== undefined) counts[row.state] = Number(row.n) || 0;
  }

  return json({
    ok: true,
    scope,
    label: SCOPES[scope],
    removedAllocations,
    removedNeeds,
    counts,
    /* 보존 확인 — 지운 뒤에도 같은 숫자여야 합니다. */
    preserved: {
      holdings: after.holdings === before.holdings,
      games: after.games === before.games,
      usageLog: after.usageLog === before.usageLog,
      holdingsCount: after.holdings,
      gamesCount: after.games,
      usageLogCount: after.usageLog
    }
  });
}
