/**
 * 아주 작은 D1 흉내(mock) — 검증용
 * ------------------------------------------------------------------
 * Cloudflare D1 의 prepare().bind().first()/all()/run() 인터페이스를
 * Node.js 내장 SQLite(node:sqlite)로 그대로 흉내 냅니다.
 * 그래서 함수 안의 SQL(CREATE TABLE / SELECT / INSERT OR REPLACE)이
 * "진짜 SQLite"에서 실행됩니다. (문자열만 검사하는 가짜 테스트가 아님)
 *
 * · 실행: node test/run-tests.mjs   (Node.js 22.5 이상, node:sqlite 내장)
 * · 이 파일은 배포에 필요 없습니다. 검증용입니다.
 */

import { DatabaseSync } from 'node:sqlite';

function plain(row) {
  if (row === undefined || row === null) return null;
  const out = {};
  for (const key of Object.keys(row)) out[key] = row[key];
  return out;
}

class MockStatement {
  constructor(sqlite, sql, params) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.params = params || [];
  }

  bind(...values) {
    return new MockStatement(this.sqlite, this.sql, values);
  }

  async first(column) {
    const row = plain(this.sqlite.prepare(this.sql).get(...this.params));
    if (row && column) return row[column];
    return row;
  }

  async all() {
    const rows = this.sqlite.prepare(this.sql).all(...this.params).map(plain);
    return {
      results: rows,
      success: true,
      meta: { changes: 0, rows_read: rows.length, rows_written: 0 }
    };
  }

  async run() {
    const info = this.sqlite.prepare(this.sql).run(...this.params);
    return {
      success: true,
      results: [],
      meta: {
        changes: Number(info.changes || 0),
        last_row_id: Number(info.lastInsertRowid || 0),
        rows_read: 0,
        rows_written: Number(info.changes || 0)
      }
    };
  }
}

/**
 * D1 처럼 동작하는 객체를 만듭니다.
 * @param {string} [file] ':memory:' 또는 SQLite 파일 경로
 */
export function createMockD1(file) {
  const sqlite = new DatabaseSync(file || ':memory:');

  return {
    __sqlite: sqlite,
    prepare(sql) {
      return new MockStatement(sqlite, sql, []);
    },
    async batch(statements) {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      return results;
    },
    exec(sql) {
      sqlite.exec(sql);
    }
  };
}
