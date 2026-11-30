-- boardgame-20 (FunnyGame) — Cloudflare D1 스키마
-- ------------------------------------------------------------------
-- 이 파일은 "직접 테이블을 미리 만들고 싶을 때" 쓰는 SQL 입니다.
-- 그냥 배포하고 사이트를 열어도 functions/_lib/db.js 가 첫 요청에서
-- 같은 CREATE TABLE IF NOT EXISTS 를 실행하고 시트 데이터까지 넣습니다.
--
-- 수동 실행 (원격 D1):
--   npx wrangler d1 execute boardgame-db --remote --file=schema.sql
-- 로컬 미리보기:
--   npx wrangler d1 execute boardgame-db --local --file=schema.sql

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  short_name TEXT,
  color TEXT,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  category TEXT,
  subcategory TEXT,
  kind TEXT NOT NULL DEFAULT 'game',   -- 'game' | 'etc'
  created_by INTEGER,
  created_at TEXT,
  origin TEXT NOT NULL DEFAULT 'user'   -- 'user' = 사이트에서 추가 · 'seed' = 처음 시트 603종
);

CREATE TABLE IF NOT EXISTS holdings (
  game_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  added_at TEXT,                       -- 이 소유자가 이 게임을 처음 등록한 시각(UTC ISO)
  added_by INTEGER,                    -- 등록한 사람
  PRIMARY KEY (game_id, member_id)
);

CREATE TABLE IF NOT EXISTS usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  game_id INTEGER,
  game_name TEXT NOT NULL,
  used_on TEXT NOT NULL,               -- YYYY-MM-DD
  source TEXT NOT NULL DEFAULT 'sheet',
  UNIQUE (used_on, member_id, game_name)
);

CREATE TABLE IF NOT EXISTS needs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  game_id INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  use_date TEXT NOT NULL,              -- YYYY-MM-DD
  status TEXT NOT NULL DEFAULT 'open', -- open | matched | cancelled
  memo TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,          -- 게임 주인(소유자)
  note TEXT NOT NULL,                  -- 예: 주사위 1개 분실
  status TEXT NOT NULL DEFAULT 'open', -- open | resolved
  source_allocation_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE (game_id, member_id)
);

CREATE TABLE IF NOT EXISTS allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  need_id INTEGER NOT NULL,
  provider_member_id INTEGER NOT NULL,
  qty INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'reserved', -- reserved | active | returned | cancelled
  due_date TEXT,
  extended_count INTEGER NOT NULL DEFAULT 0,
  memo TEXT,
  returned_at TEXT,
  activated_at TEXT,                    -- 실제로 건네받아 '대여 중'이 된 시각(UTC ISO)
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_alloc_need ON allocations(need_id);
CREATE INDEX IF NOT EXISTS idx_alloc_provider ON allocations(provider_member_id, state);
CREATE INDEX IF NOT EXISTS idx_needs_member ON needs(member_id, use_date);
CREATE INDEX IF NOT EXISTS idx_usage_date ON usage_log(used_on);
CREATE INDEX IF NOT EXISTS idx_games_name ON games(name);
CREATE INDEX IF NOT EXISTS idx_game_notes_game ON game_notes(game_id, status);
