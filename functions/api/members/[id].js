/**
 * PATCH /api/members/:id — 이름·짧은 이름 수정 / 비활성화·다시 사용
 *   body: { name?, shortName?, active? }
 *   · 본인은 비활성화할 수 없습니다. (다른 분으로 전환한 뒤)
 *   · 빌려주기로 했거나 대여 중인 게임이 있으면 비활성화할 수 없습니다.
 *   · 마지막 남은 사용 중 멤버는 비활성화할 수 없습니다.
 */
import { openDb, getMember, listMembers } from '../../_lib/db.js';
import { requireMember } from '../../_lib/session.js';
import { json, fail, readJson, cleanText } from '../../_lib/http.js';

export async function onRequestPatch(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }

  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;

  const id = Number(context.params && context.params.id);
  if (!Number.isInteger(id) || id <= 0) return fail('멤버 번호가 올바르지 않습니다.', 400);

  const member = await getMember(db, id);
  if (!member) return fail('없는 멤버입니다.', 404);

  const body = await readJson(context.request);
  const updates = {};

  if (body.name !== undefined) {
    const name = cleanText(body.name, 20);
    if (name.length < 2) return fail('이름은 2자 이상 적어 주세요.', 400);
    if (name !== member.name) {
      const dup = await db.prepare('SELECT id FROM members WHERE name = ? COLLATE NOCASE AND id <> ?').bind(name, id).first();
      if (dup) return fail('이미 같은 이름의 멤버가 있습니다.', 409, { code: 'duplicate' });
      updates.name = name;
    }
  }
  if (body.shortName !== undefined) {
    updates.short_name = cleanText(body.shortName, 4) || null;
  }
  if (body.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(body.color))) {
    updates.color = String(body.color);
  }

  if (body.active !== undefined) {
    const active = body.active === true || body.active === 1 || body.active === '1';
    if (!active) {
      if (id === auth.session.memberId) return fail('지금 사용 중인 본인은 비활성화할 수 없습니다. 다른 분으로 전환한 뒤 해 주세요.', 400);
      const open = await db.prepare(
        `SELECT COUNT(*) AS n FROM allocations a JOIN needs n ON n.id = a.need_id
          WHERE a.provider_member_id = ?
            AND a.state IN ('reserved', 'active')
            AND n.status <> 'cancelled'
            AND n.member_id <> a.provider_member_id`
      ).bind(id).first();
      if (open && Number(open.n) > 0) {
        return fail('아직 빌려주기로 했거나 대여 중인 게임이 ' + Number(open.n) + '건 있습니다. 반납이 끝난 뒤 비활성화해 주세요.', 409, { openAllocations: Number(open.n) });
      }
      const activeCount = (await listMembers(db)).filter(m => m.active).length;
      if (activeCount <= 1) return fail('사용 중인 멤버가 최소 한 명은 있어야 합니다.', 400);
    }
    updates.active = active ? 1 : 0;
  }

  if (!Object.keys(updates).length) return fail('바꿀 내용이 없습니다.', 400);

  const sets = [];
  const params = [];
  for (const [key, value] of Object.entries(updates)) {
    sets.push(key + ' = ?');
    params.push(value);
  }
  params.push(id);
  await db.prepare('UPDATE members SET ' + sets.join(', ') + ' WHERE id = ?').bind(...params).run();

  return json({ ok: true, member: await getMember(db, id), members: await listMembers(db) });
}

export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  let db;
  try { db = await openDb(env); } catch (err) { return fail(err.message, 500); }
  const auth = await requireMember(context);
  if (!auth.ok) return auth.response;
  const member = await getMember(db, Number(context.params && context.params.id));
  if (!member) return fail('없는 멤버입니다.', 404);
  return json({ ok: true, member });
}
