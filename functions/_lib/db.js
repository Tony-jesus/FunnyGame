/**
 * boardgame-20 — D1 스키마·초기 데이터
 * ------------------------------------------------------------------
 * · env.DB (Cloudflare D1, 바인딩 이름 DB) 하나만 연결하면 첫 요청에서
 *   아래 테이블을 만들고, 시트에서 뽑은 초기 데이터(seed.js)를 한 번 넣습니다.
 * · 이미 넣은 데이터는 다시 덮어쓰지 않습니다(사용자가 수정한 수량 보존).
 *   → seed_version 값이 없을 때만 새로 넣습니다.
 * · 모든 INSERT 는 OR IGNORE 라서, 첫 요청이 동시에 두 번 와도 중복되지 않습니다.
 */

import { SEED } from './seed.js';
import { kstStamp } from './http.js';

export const SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS members (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL UNIQUE,
     short_name TEXT,
     color TEXT,
     sort INTEGER NOT NULL DEFAULT 0,
     active INTEGER NOT NULL DEFAULT 1,
     created_at TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS games (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL UNIQUE,
     category TEXT,
     subcategory TEXT,
     kind TEXT NOT NULL DEFAULT 'game',
     created_by INTEGER,
     created_at TEXT,
     origin TEXT NOT NULL DEFAULT 'user'
   )`,
  `CREATE TABLE IF NOT EXISTS holdings (
     game_id INTEGER NOT NULL,
     member_id INTEGER NOT NULL,
     qty INTEGER NOT NULL DEFAULT 0,
     updated_at TEXT,
     added_at TEXT,
     added_by INTEGER,
     PRIMARY KEY (game_id, member_id)
   )`,
  `CREATE TABLE IF NOT EXISTS usage_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     member_id INTEGER NOT NULL,
     game_id INTEGER,
     game_name TEXT NOT NULL,
     used_on TEXT NOT NULL,
     source TEXT NOT NULL DEFAULT 'sheet',
     UNIQUE (used_on, member_id, game_name)
   )`,
  `CREATE TABLE IF NOT EXISTS needs (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     member_id INTEGER NOT NULL,
     game_id INTEGER NOT NULL,
     qty INTEGER NOT NULL,
     use_date TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open',
     memo TEXT,
     created_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS game_notes (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     game_id INTEGER NOT NULL,
     member_id INTEGER NOT NULL,
     note TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open',
     source_allocation_id INTEGER,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     resolved_at TEXT,
     UNIQUE (game_id, member_id)
   )`,
  `CREATE TABLE IF NOT EXISTS allocations (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     need_id INTEGER NOT NULL,
     provider_member_id INTEGER NOT NULL,
     qty INTEGER NOT NULL DEFAULT 0,
     state TEXT NOT NULL DEFAULT 'reserved',
     due_date TEXT,
     extended_count INTEGER NOT NULL DEFAULT 0,
     memo TEXT,
     returned_at TEXT,
     activated_at TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT
   )`,
  'CREATE INDEX IF NOT EXISTS idx_alloc_need ON allocations(need_id)',
  'CREATE INDEX IF NOT EXISTS idx_alloc_provider ON allocations(provider_member_id, state)',
  'CREATE INDEX IF NOT EXISTS idx_needs_member ON needs(member_id, use_date)',
  'CREATE INDEX IF NOT EXISTS idx_usage_date ON usage_log(used_on)',
  'CREATE INDEX IF NOT EXISTS idx_games_name ON games(name)',
  'CREATE INDEX IF NOT EXISTS idx_game_notes_game ON game_notes(game_id, status)'
];

const ready = new WeakSet();

/** 큰 INSERT 는 D1 바인딩 파라미터 한도(100개)에 맞춰 20행씩 나눕니다. */
function chunk(rows, size) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

async function tableColumns(db, table) {
  const info = await db.prepare('PRAGMA table_info(' + table + ')').all();
  const rows = info.results || [];
  if (!rows.length) return null;          // 아직 없는 테이블 → 새로 만든 것으로 봅니다.
  return new Set(rows.map(r => r.name));
}

async function tableIsEmpty(db, table) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM ' + table).first();
  return !row || Number(row.n) === 0;
}

export async function ensureSchema(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('D1 데이터베이스(DB)가 연결되지 않았습니다.');
  }
  if (ready.has(db)) return;

  // D1 왕복을 줄이기 위해 스키마 생성도 batch 로 한 번에 보냅니다.
  if (typeof db.batch === 'function') {
    await db.batch(SCHEMA_SQL.map(sql => db.prepare(sql)));
  } else {
    for (const sql of SCHEMA_SQL) await db.prepare(sql).run();
  }

  // 예전에 만든 테이블(새 컬럼 없음)도 그대로 쓸 수 있게 컬럼을 더합니다.
  // → 운영 D1 은 그대로 두고 배포만 해도 첫 요청에서 자동으로 마이그레이션됩니다.
  try {
    const memberCols = await tableColumns(db, 'members');
    if (memberCols) {
      if (!memberCols.has('active')) await db.prepare('ALTER TABLE members ADD COLUMN active INTEGER NOT NULL DEFAULT 1').run();
      if (!memberCols.has('created_at')) await db.prepare('ALTER TABLE members ADD COLUMN created_at TEXT').run();
    }

    const gameCols = await tableColumns(db, 'games');
    if (gameCols) {
      const gameBackfill = "UPDATE games SET origin = CASE WHEN created_by IS NULL THEN 'seed' ELSE 'user' END WHERE origin IS NULL OR origin = ''";
      if (!gameCols.has('origin')) {
        await db.prepare('ALTER TABLE games ADD COLUMN origin TEXT').run();
        await db.prepare(gameBackfill).run();
      } else {
        const unknown = await db.prepare("SELECT COUNT(*) AS n FROM games WHERE origin IS NULL OR origin = ''").first();
        if (unknown && Number(unknown.n) > 0) await db.prepare(gameBackfill).run();
      }
    }

    const allocCols = await tableColumns(db, 'allocations');
    if (allocCols) {
      if (!allocCols.has('activated_at')) await db.prepare('ALTER TABLE allocations ADD COLUMN activated_at TEXT').run();
      // 이미 대여 중인 건은 마지막으로 바뀐 시각을 '건네받은 시각'으로 채워 둡니다.
      await db.prepare("UPDATE allocations SET activated_at = COALESCE(activated_at, updated_at, created_at) WHERE state = 'active' AND activated_at IS NULL").run();
    }

    const holdCols = await tableColumns(db, 'holdings');
    if (holdCols) {
      if (!holdCols.has('added_at')) await db.prepare('ALTER TABLE holdings ADD COLUMN added_at TEXT').run();
      if (!holdCols.has('added_by')) await db.prepare('ALTER TABLE holdings ADD COLUMN added_by INTEGER').run();
      // 이미 있던 보유 줄은 게임이 등록된 시각을 '처음 추가된 시각'으로 채워 둡니다.
      const empty = await db.prepare('SELECT COUNT(*) AS n FROM holdings WHERE added_at IS NULL').first();
      if (empty && Number(empty.n) > 0) {
        await db.prepare('UPDATE holdings SET added_at = (SELECT created_at FROM games WHERE games.id = holdings.game_id) WHERE added_at IS NULL').run();
      }
    }
  } catch (e) {
    // PRAGMA 를 지원하지 않는 환경이면 새로 만든 테이블이라 그대로 진행합니다.
  }

  const marker = await db.prepare("SELECT value FROM settings WHERE key = 'seed_version'").first();
  const empty = await tableIsEmpty(db, 'games');
  if (!marker && empty) {
    await seedDatabase(db);
  } else if (!marker) {
    // 이미 직접 넣은 데이터가 있는 DB — 다시 덮어쓰지 않고 표시만 남깁니다.
    await setSetting(db, 'seed_version', SEED.version);
  }

  ready.add(db);
}

export async function seedDatabase(db) {
  const now = new Date().toISOString();

  const statements = [];

  // 1) 회원
  for (const m of SEED.members) {
    statements.push(db.prepare(
      'INSERT OR IGNORE INTO members (id, name, short_name, color, sort, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
    ).bind(m.id, m.name, m.shortName, m.color, m.id, now));
  }

  // 2) 게임 · 기타 물품
  for (const part of chunk(SEED.games, 12)) {
    const values = part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const params = [];
    for (const g of part) {
      params.push(g.id, g.name, g.category || null, g.subcategory || null, g.kind || 'game', null, now, 'seed');
    }
    statements.push(db.prepare(
      'INSERT OR IGNORE INTO games (id, name, category, subcategory, kind, created_by, created_at, origin) VALUES ' + values
    ).bind(...params));
  }

  // 3) 5명 보유 수량
  for (const part of chunk(SEED.holdings, 24)) {
    const values = part.map(() => '(?, ?, ?, ?)').join(', ');
    const params = [];
    for (const [gameId, memberId, qty] of part) params.push(gameId, memberId, qty, now);
    statements.push(db.prepare(
      'INSERT OR IGNORE INTO holdings (game_id, member_id, qty, updated_at) VALUES ' + values
    ).bind(...params));
  }

  // 4) 2025·2026학년도 주별 사용 기록
  for (const part of chunk(SEED.history, 19)) {
    const values = part.map(() => '(?, ?, ?, ?, ?)').join(', ');
    const params = [];
    for (const [memberId, gameId, gameName, usedOn] of part) {
      params.push(memberId, gameId || null, gameName, usedOn, 'sheet');
    }
    statements.push(db.prepare(
      'INSERT OR IGNORE INTO usage_log (member_id, game_id, game_name, used_on, source) VALUES ' + values
    ).bind(...params));
  }

  // 모아 둔 INSERT 를 40개씩 batch 로 보냅니다. (먼저 넣고, 성공한 뒤 표시)
  for (const part of chunk(statements, 40)) {
    if (typeof db.batch === 'function') await db.batch(part);
    else for (const stmt of part) await stmt.run();
  }

  await setSetting(db, 'seed_version', SEED.version);
  await setSetting(db, 'seeded_at', now);
  await setSetting(db, 'game_count', String(SEED.stats.itemCount));
}

/** env.DB 를 확인하고 스키마·시드까지 준비한 뒤 돌려줍니다. */
export async function openDb(env) {
  const db = env && env.DB;
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('D1 데이터베이스(DB)가 연결되지 않았습니다.');
  }
  await ensureSchema(db);
  return db;
}

/* ---------------- settings 읽기/쓰기 ---------------- */

export async function getSetting(db, key, fallback) {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  if (!row) return fallback === undefined ? null : fallback;
  return row.value;
}

export async function setSetting(db, key, value) {
  const now = new Date().toISOString();
  await db.prepare(
    'INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)'
  ).bind(key, String(value), now).run();
}

/* ---------------- 회원 ---------------- */

export async function listMembers(db) {
  const res = await db.prepare(
    'SELECT id, name, short_name AS shortName, color, COALESCE(active, 1) AS active, sort FROM members ORDER BY sort, id'
  ).all();
  return (res.results || []).map(m => Object.assign({}, m, { active: Number(m.active) ? 1 : 0 }));
}

export async function getMember(db, id) {
  const row = await db.prepare(
    'SELECT id, name, short_name AS shortName, color, COALESCE(active, 1) AS active, sort FROM members WHERE id = ?'
  ).bind(id).first();
  if (!row) return null;
  return Object.assign({}, row, { active: Number(row.active) ? 1 : 0 });
}

/* ---------------- 수량(가용 수량) 계산 ----------------
 * busy(대여/사용 중) = 그 날짜에 이미 나가 있는(원소유자 손을 떠난) 수량
 *
 * · 대여 중(active) — 물건은 이미 빌린 사람에게 있습니다.
 *   → use_date 가 미래여도, due_date(반납 예정일)가 지났어도, 본인 보유분(isSelf)이어도
 *     '반납 완료(returned)' 또는 '취소(cancelled)'로 바뀌기 전까지는 매일 계속 나가 있는 것으로 셉니다.
 *     (반납 완료를 눌러야만 원소유자 가용 수량으로 돌아옵니다.)
 * · 대여 요청(reserved) — 아직 건네받기 전이라 날짜 기준으로만 선점합니다.
 *   · 다른 사람에게 줄 것: use_date ≤ date 이고 아직 반납 전 → 그날부터 계속 나가 있음
 *   · 내가 쓰는 것(self): use_date 당일 하루만 차감 (그날 쓰고 돌아옴)
 *
 * ? 자리표시자 순서: date, date (BUSY_FILTER 안에서 고정)
 */
export const BUSY_FILTER = `(a.state = 'active'
          OR (n.use_date <= ?
              AND (n.member_id <> a.provider_member_id OR COALESCE(a.due_date, n.use_date) >= ?)))`;

export const BUSY_SELECT = `
  SELECT n.game_id AS game_id, a.provider_member_id AS member_id, COALESCE(SUM(a.qty), 0) AS qty
    FROM allocations a
    JOIN needs n ON n.id = a.need_id
   WHERE a.state IN ('reserved', 'active')
     AND n.status <> 'cancelled'
     AND ` + BUSY_FILTER;

/**
 * 선점 현황 — 그 날짜에 이미 나가 있는(가용 수량을 줄이고 있는) 대여·신청.
 * busyMap 과 똑같은 조건으로 세므로 '가용 0'의 이유가 그대로 보입니다.
 *   · 대여 중(active)은 날짜와 상관없이 반납 완료 전까지 계속 들어갑니다.
 * → [{ memberId, memberName, ownerId, ownerName, qty, useDate, dueDate, createdAt, createdAtKst, state, isSelf }]
 */
export async function claimsMap(db, date, gameIds) {
  const params = [date, date];
  let sql = `SELECT n.game_id AS game_id, n.member_id AS requester_id, a.provider_member_id AS owner_id,
                    SUM(a.qty) AS qty, MIN(n.use_date) AS first_date,
                    MAX(COALESCE(a.due_date, n.use_date)) AS last_due,
                    MIN(n.created_at) AS created_at,
                    CASE WHEN MAX(CASE WHEN a.state = 'active' THEN 1 ELSE 0 END) = 1 THEN 'active' ELSE 'reserved' END AS state,
                    rm.name AS requester_name, rm.color AS requester_color,
                    om.name AS owner_name
               FROM allocations a
               JOIN needs n ON n.id = a.need_id
               JOIN members rm ON rm.id = n.member_id
               JOIN members om ON om.id = a.provider_member_id
              WHERE a.state IN ('reserved', 'active')
                AND n.status <> 'cancelled'
                AND ` + BUSY_FILTER;
  if (Array.isArray(gameIds) && gameIds.length) {
    sql += ' AND n.game_id IN (' + gameIds.map(() => '?').join(',') + ')';
    params.push(...gameIds);
  }
  sql += ' GROUP BY n.game_id, n.member_id, a.provider_member_id ORDER BY MIN(n.created_at), MIN(a.id)';
  const res = await db.prepare(sql).bind(...params).all();
  const map = new Map();
  for (const row of res.results || []) {
    const gameId = Number(row.game_id);
    if (!map.has(gameId)) map.set(gameId, []);
    map.get(gameId).push({
      memberId: Number(row.requester_id),
      memberName: row.requester_name,
      memberColor: row.requester_color,
      ownerId: Number(row.owner_id),
      ownerName: row.owner_name,
      qty: Number(row.qty) || 0,
      useDate: row.first_date,
      dueDate: row.last_due,
      createdAt: row.created_at,
      createdAtKst: kstStamp(row.created_at),
      state: row.state,
      isSelf: Number(row.requester_id) === Number(row.owner_id)
    });
  }
  return map;
}

/** (게임, 회원)별 오늘/지정일 기준 가용 수량 맵 */
export async function busyMap(db, date, gameIds) {
  const params = [date, date];
  let sql = BUSY_SELECT;
  if (Array.isArray(gameIds) && gameIds.length) {
    sql += ' AND n.game_id IN (' + gameIds.map(() => '?').join(',') + ')';
    params.push(...gameIds);
  }
  sql += ' GROUP BY n.game_id, a.provider_member_id';
  const res = await db.prepare(sql).bind(...params).all();
  const map = new Map();
  for (const row of res.results || []) {
    map.set(row.game_id + ':' + row.member_id, Number(row.qty) || 0);
  }
  return map;
}

/**
 * (게임, 회원)별 '지금 빌려와 들고 있는' 수량 — active(대여 중) 중 아직 반납 전인 건.
 * 표에서 빌려간 사람 칸에 `+N 대여 중` 을 찍기 위한 값입니다.
 *   · borrowed = 다른 사람에게서 빌려와 들고 있는 수량 (원소유자 → 이 사람으로 이동)
 *   · self     = 자기 보유분을 자기가 쓰고 있는 수량
 * → Map<'gameId:memberId', { borrowed, self }>
 */
export async function borrowedInMap(db, gameIds) {
  const map = new Map();
  if (!Array.isArray(gameIds) || !gameIds.length) return map;
  const res = await db.prepare(
    `SELECT n.game_id AS game_id, n.member_id AS member_id,
            COALESCE(SUM(CASE WHEN n.member_id = a.provider_member_id THEN 0 ELSE a.qty END), 0) AS borrowed,
            COALESCE(SUM(CASE WHEN n.member_id = a.provider_member_id THEN a.qty ELSE 0 END), 0) AS self_qty
       FROM allocations a
       JOIN needs n ON n.id = a.need_id
      WHERE a.state = 'active'
        AND n.status <> 'cancelled'
        AND n.game_id IN (` + gameIds.map(() => '?').join(',') + `)
      GROUP BY n.game_id, n.member_id`
  ).bind(...gameIds).all();
  for (const row of res.results || []) {
    map.set(row.game_id + ':' + row.member_id, {
      borrowed: Number(row.borrowed) || 0,
      self: Number(row.self_qty) || 0
    });
  }
  return map;
}

/** 수량을 줄일 때 지켜야 하는 최소값 — 오늘과 앞으로의 약속 날짜 중 가장 많이 나가 있는 수량 */
export async function requiredQty(db, memberId, gameId, date) {
  const rows = await db.prepare(
    `SELECT DISTINCT n.use_date AS d
       FROM allocations a JOIN needs n ON n.id = a.need_id
      WHERE a.provider_member_id = ?
        AND n.game_id = ?
        AND a.state IN ('reserved', 'active')
        AND n.status <> 'cancelled'
      ORDER BY n.use_date
      LIMIT 60`
  ).bind(memberId, gameId).all();
  const dates = new Set([date]);
  for (const row of rows.results || []) if (row.d) dates.add(row.d);
  let max = 0;
  for (const d of Array.from(dates).slice(0, 60)) {
    const info = await availableQty(db, memberId, gameId, d);
    if (info.busy > max) max = info.busy;
  }
  return max;
}

/** 한 회원의 한 게임 가용 수량 */
export async function availableQty(db, memberId, gameId, date) {
  const row = await db.prepare(
    `SELECT COALESCE(h.qty, 0) AS qty,
            (SELECT COALESCE(SUM(a.qty), 0)
               FROM allocations a JOIN needs n ON n.id = a.need_id
              WHERE a.provider_member_id = ?
                AND n.game_id = ?
                AND a.state IN ('reserved', 'active')
                AND n.status <> 'cancelled'
                AND ` + BUSY_FILTER + `
            ) AS busy
       FROM holdings h
      WHERE h.game_id = ? AND h.member_id = ?`
  ).bind(memberId, gameId, date, date, gameId, memberId).first();
  const qty = row ? Number(row.qty) || 0 : 0;
  const busy = row ? Number(row.busy) || 0 : 0;
  return { qty, busy, available: Math.max(0, qty - busy) };
}
