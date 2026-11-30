/**
 * POST /api/holdings/bulk — 텍스트로 보유 게임 일괄 등록/수량 업데이트
 * ------------------------------------------------------------------
 * body: { ownerId, text, mode: 'add' | 'set', dryRun?: true }
 *   · ownerId : 5명(또는 추가된 멤버) 중 누구의 보유로 넣을지 (필수)
 *   · mode    : add = 이미 있는 게임은 수량을 더함 / set = 적은 수량으로 맞춤
 *   · dryRun  : true 면 저장하지 않고 미리보기만 돌려줌
 *
 * 한 줄에 `게임명 개수` (예: "스플렌더 2", "카탄, 1", "개구리 뒤집기 4개")
 * 개수를 안 적으면 1개입니다. 없는 게임은 새 보드게임으로 등록합니다.
 */
import { openDb, getMember, requiredQty } from '../../_lib/db.js';
import { requireMember } from '../../_lib/session.js';
import { parseBulkText, MAX_TEXT } from '../../_lib/bulk.js';
import { json, fail, readJson, cleanText, todayKst } from '../../_lib/http.js';

export async function onRequestPost(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const body = await readJson(context.request);
  const text = String(body.text === undefined || body.text === null ? '' : body.text);
  if (text.length > MAX_TEXT) return fail('한 번에 ' + MAX_TEXT + '자까지만 넣을 수 있습니다.', 400);

  const ownerId = Number(body.ownerId);
  if (!Number.isInteger(ownerId) || ownerId <= 0) return fail('누구의 보유로 등록할지 골라 주세요.', 400);
  const owner = await getMember(db, ownerId);
  if (!owner) return fail('없는 멤버입니다.', 400);
  if (!owner.active) return fail('비활성화된 멤버입니다. 다른 멤버를 골라 주세요.', 400);

  const mode = body.mode === 'set' ? 'set' : 'add';
  const dryRun = body.dryRun === true;
  const parsed = parseBulkText(text, mode);

  if (parsed.errors.length) {
    return fail(parsed.errors[0].message + ' (' + parsed.errors[0].line + '번째 줄: ' + parsed.errors[0].text + ')', 400, {
      code: 'invalid_lines',
      errors: parsed.errors,
      items: []
    });
  }
  if (!parsed.items.length) return fail('등록할 내용이 없습니다. 한 줄에 게임명과 개수를 적어 주세요.', 400);

  // 게임 이름 → id (정확히 일치, 없으면 대소문자 무시)
  const gameRows = await db.prepare('SELECT id, name FROM games').all();
  const byName = new Map();
  const byLower = new Map();
  for (const g of gameRows.results || []) {
    byName.set(g.name, g);
    const key = String(g.name).toLowerCase();
    if (!byLower.has(key)) byLower.set(key, g);
  }

  const items = [];
  for (const item of parsed.items) {
    const found = byName.get(item.name) || byLower.get(String(item.name).toLowerCase()) || null;
    const gameId = found ? Number(found.id) : null;
    const holding = gameId
      ? await db.prepare('SELECT qty FROM holdings WHERE game_id = ? AND member_id = ?').bind(gameId, ownerId).first()
      : null;
    const before = holding ? Number(holding.qty) || 0 : 0;
    const after = mode === 'add' ? before + item.qty : item.qty;

    let required = 0;
    if (gameId && mode === 'set' && item.qty < before) {
      required = await requiredQty(db, ownerId, gameId, todayKst());
    }

    let error = null;
    if (after > 999) error = '수량이 999개를 넘습니다.';
    else if (mode === 'set' && required > item.qty) {
      error = '이미 빌려주기로 했거나 대여 중인 ' + required + '개보다 적게 지정할 수 없습니다.';
    }

    items.push({
      line: item.lines[0],
      lines: item.lines,
      name: item.name,
      gameId,
      isNew: !gameId,
      before,
      qty: item.qty,
      after,
      delta: after - before,
      required,
      error
    });
  }

  const invalid = items.filter(it => it.error);
  if (invalid.length) {
    return fail(invalid[0].error + ' (' + invalid[0].name + ')', 409, { code: 'invalid_items', items });
  }

  const summary = {
    lines: parsed.usedLines,
    items: items.length,
    newGames: items.filter(it => it.isNew).length,
    changed: items.filter(it => !it.isNew && it.delta !== 0).length,
    unchanged: items.filter(it => it.delta === 0).length,
    qtyDelta: items.reduce((sum, it) => sum + it.delta, 0)
  };

  if (dryRun) {
    return json({ ok: true, dryRun: true, owner, mode, items, summary, today: todayKst() });
  }

  // 실제 저장
  const now = new Date().toISOString();
  for (const item of items) {
    if (item.isNew) {
      await db.prepare(
        "INSERT OR IGNORE INTO games (name, category, subcategory, kind, created_by, created_at) VALUES (?, NULL, NULL, 'game', ?, ?)"
      ).bind(item.name, auth.session.memberId, now).run();
      const row = await db.prepare('SELECT id FROM games WHERE name = ?').bind(item.name).first();
      item.gameId = row ? Number(row.id) : null;
    }
  }

  for (const item of items) {
    if (!item.gameId) continue;
    if (item.after <= 0) {
      await db.prepare('DELETE FROM holdings WHERE game_id = ? AND member_id = ?').bind(item.gameId, ownerId).run();
    } else {
      await db.prepare('INSERT OR REPLACE INTO holdings (game_id, member_id, qty, updated_at) VALUES (?, ?, ?, ?)')
        .bind(item.gameId, ownerId, item.after, now).run();
    }
  }

  return json({ ok: true, dryRun: false, owner, mode, items, summary, savedAt: now });
}
