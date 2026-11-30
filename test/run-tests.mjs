#!/usr/bin/env node
/**
 * boardgame-20 (FunnyGame) — 테스트 스위트
 * ------------------------------------------------------------------
 * 실행:
 *   /workspace/tmp/nodejs/bin/node --experimental-sqlite test/run-tests.mjs
 *
 * · functions/api/*.js 를 실제로 호출하고, 응답과 SQLite(D1 흉내) 안의 값을 함께 확인합니다.
 * · 문자열만 검사하는 가짜 테스트가 아니라 node:sqlite 에서 진짜 SQL 이 실행됩니다.
 */

import { createMockD1 } from './mock-d1.mjs';
import fs from 'node:fs';

import * as enterApi from '../functions/api/enter.js';
import * as bootstrapApi from '../functions/api/bootstrap.js';
import * as gamesApi from '../functions/api/games.js';
import * as holdingsApi from '../functions/api/games/[id]/holdings.js';
import * as needsApi from '../functions/api/needs.js';
import * as needApi from '../functions/api/needs/[id].js';
import * as allocateApi from '../functions/api/needs/[id]/allocate.js';
import * as allocationApi from '../functions/api/allocations/[id].js';
import * as allocationsApi from '../functions/api/allocations.js';
import * as weekApi from '../functions/api/week.js';
import * as historyApi from '../functions/api/history.js';
import * as settingsApi from '../functions/api/settings.js';
import * as switchApi from '../functions/api/switch.js';
import * as membersApi from '../functions/api/members.js';
import * as memberApi from '../functions/api/members/[id].js';
import * as gameNotesApi from '../functions/api/game-notes.js';
import * as gameNoteApi from '../functions/api/game-notes/[id].js';
import * as needsBoardApi from '../functions/api/needs/board.js';
import * as repeatApi from '../functions/api/needs/[id]/repeat.js';
import * as movesApi from '../functions/api/games/[id]/moves.js';
import * as loansApi from '../functions/api/loans.js';
import * as adminEnterApi from '../functions/api/admin/enter.js';
import * as adminExitApi from '../functions/api/admin/exit.js';
import * as adminPasswordApi from '../functions/api/admin/password.js';
import * as resetLoansApi from '../functions/api/reset-loans.js';
import { openDb } from '../functions/_lib/db.js';

/* ---------------- 테스트 도구 ---------------- */
let passed = 0;
const failures = [];
let currentTest = '';

function test(name, fn) {
  currentTest = name;
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failures.push({ name, error: err });
    console.log('  ✗ ' + name + ' — ' + err.message);
  }
}
function assert(cond, message) {
  if (!cond) throw new Error(message || '조건이 거짓입니다.');
}
function assertEqual(actual, expected, message) {
  if (actual !== expected) throw new Error((message || '값이 다릅니다') + ' — 기대 ' + expected + ', 실제 ' + actual);
}
function assertDeep(actual, expected, message) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error((message || '값이 다릅니다') + ' — 기대 ' + b + ', 실제 ' + a);
}

const db = createMockD1();
const env = { DB: db };

async function call(mod, method, options) {
  const opts = options || {};
  const headers = {};
  if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const request = new Request('http://localhost' + (opts.path || '/api/test'), {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
  });
  const fn = mod['onRequest' + method.charAt(0) + method.slice(1).toLowerCase()];
  if (!fn) throw new Error('핸들러 없음: ' + method + ' ' + (opts.path || ''));
  const res = await fn({ request, env: opts.env || env, params: opts.params || {} });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  return { status: res.status, data };
}

async function sql(query, params) {
  const stmt = db.prepare(query);
  const bound = params && params.length ? stmt.bind(...params) : stmt;
  const res = await bound.all();
  return res.results || [];
}
async function sqlOne(query, params) {
  const rows = await sql(query, params);
  return rows[0] || null;
}

/* ---------------- 날짜 ---------------- */
const TODAY = new Date().toLocaleDateString('sv-SE');
function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function mondayOf(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  const diff = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}
const WEEK_START = addDays(mondayOf(TODAY), 7);       // 다음 주 월요일
const WEEK_END = addDays(WEEK_START, 6);              // 다음 주 일요일
const USE_W = addDays(WEEK_START, 2);                 // 다음 주 수요일

const tokens = {};
let members = [];

/* =====================================================================
   1. 입장 코드 · 세션
   ===================================================================== */
console.log('\n[1] 입장 코드 · 세션');
const enterWrong = await call(enterApi, 'POST', { body: { code: '0000' } });
test('틀린 입장 코드는 401', () => assertEqual(enterWrong.status, 401));

const enterOk = await call(enterApi, 'POST', { body: { code: '1234' } });
test('공통 코드 1234 로 입장', () => {
  assertEqual(enterOk.status, 200);
  assert(/^[A-Za-z0-9_-]+\.[0-9a-f]{64}$/.test(enterOk.data.token), 'HMAC 서명 토큰 형식');
  assertEqual(enterOk.data.members.length, 5);
  assertDeep(enterOk.data.members.map(m => m.name), ['강신미', '윤정연', '이민아', '김선정', '최세현']);
  assertEqual(enterOk.data.member, null);
});
members = enterOk.data.members;
const guestToken = enterOk.data.token;

for (const m of members) {
  const r = await call(enterApi, 'POST', { body: { code: '1234', memberId: m.id } });
  tokens[m.id] = r.data.token;
}
test('5명 각각 본인 토큰 발급', () => {
  assertEqual(Object.keys(tokens).length, 5);
  for (const m of members) assert(tokens[m.id], m.name + ' 토큰');
});

const noToken = await call(bootstrapApi, 'GET', {});
test('토큰 없이 bootstrap 은 401', () => assertEqual(noToken.status, 401));
const badToken = await call(bootstrapApi, 'GET', { token: guestToken.slice(0, -2) + '00' });
test('서명이 바뀐 토큰은 401', () => assertEqual(badToken.status, 401));

const guestBootstrap = await call(bootstrapApi, 'GET', { token: guestToken });
test('본인 미선택 토큰도 bootstrap 은 가능(me=null)', () => {
  assertEqual(guestBootstrap.status, 200);
  assertEqual(guestBootstrap.data.me, null);
});

/* =====================================================================
   2. 시드 무결성 (시트 603종 · 2,574개)
   ===================================================================== */
console.log('\n[2] 시트 초기 데이터 무결성');
const boot = await call(bootstrapApi, 'GET', { token: tokens[1] });
test('bootstrap 통계 — 603종 · 2,574개', () => {
  assertEqual(boot.status, 200);
  assertEqual(boot.data.stats.items, 603, '게임+기타 종수');
  assertEqual(boot.data.stats.games, 587, '보드게임 종수');
  assertEqual(boot.data.stats.etc, 16, '기타 물품 종수');
  assertEqual(boot.data.stats.totalQty, 2574, '보유 수량 합계');
});
test('5명 보유 합계가 시트와 일치', () => {
  const t = boot.data.stats.memberTotals;
  assertEqual(t[1], 728, '강신미');
  assertEqual(t[2], 593, '윤정연');
  assertEqual(t[3], 347, '이민아');
  assertEqual(t[4], 295, '김선정');
  assertEqual(t[5], 611, '최세현');
});

const gameCount = await sqlOne('SELECT COUNT(*) AS n FROM games');
const holdingSum = await sqlOne('SELECT SUM(qty) AS s FROM holdings');
const historyCount = await sqlOne('SELECT COUNT(*) AS n FROM usage_log');
test('DB 실제 행 수 — games 603 · holdings 합 2,574 · history 1,480', () => {
  assertEqual(Number(gameCount.n), 603);
  assertEqual(Number(holdingSum.s), 2574);
  assertEqual(Number(historyCount.n), 1480);
});

const frog = await sql("SELECT member_id, qty FROM holdings WHERE game_id = 8 ORDER BY member_id");
const beaver = await sql("SELECT member_id, qty FROM holdings WHERE game_id = 4 ORDER BY member_id");
test('개구리 뒤집기 = 4·4·1·1·4', () => assertDeep(frog.map(r => r.qty), [4, 4, 1, 1, 4]));
test('13비버의 전설 = 1·2·1·1·1', () => assertDeep(beaver.map(r => r.qty), [1, 2, 1, 1, 1]));

const cat = await sqlOne("SELECT category, subcategory FROM games WHERE name = '고피쉬 자음모음'");
test('주제 분류 연결 (고피쉬 자음모음 → 국어/언어)', () => {
  assertEqual(cat.category, '국어');
  assertEqual(cat.subcategory, '언어 (스토리텔링)');
});
const tagged = await sqlOne('SELECT COUNT(*) AS n FROM games WHERE category IS NOT NULL');
test('주제 분류가 붙은 게임 134종', () => assertEqual(Number(tagged.n), 134));

const histRow = await sql("SELECT member_id, game_name FROM usage_log WHERE used_on = '2026-03-04' AND member_id = 1");
test('2026년 시트 사용 기록 (2026-03-04 강신미 서펜티나)', () => {
  assert(histRow.some(r => r.game_name === '서펜티나'), '서펜티나 기록');
});

/* =====================================================================
   3. 보유 목록 · 검색 · 수량 수정
   ===================================================================== */
console.log('\n[3] 보유 목록 · 검색 · 수량 수정');
const search = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('서펜티나') });
test('게임명 검색 + 5명 수량/가용 수량', () => {
  assertEqual(search.status, 200);
  const g = search.data.games.find(x => x.name === '서펜티나');
  assert(g, '서펜티나 검색 결과');
  assertDeep([1, 2, 3, 4, 5].map(id => g.qty[id]), [4, 3, 1, 3, 4]);
  assertDeep([1, 2, 3, 4, 5].map(id => g.available[id]), [4, 3, 1, 3, 4]);
});

const catSearch = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?category=' + encodeURIComponent('수학') + '&limit=200' });
test('주제 분류 필터 (수학)', () => {
  assert(catSearch.data.total > 0, '수학 게임이 있어야 함');
  assert(catSearch.data.games.every(g => g.category === '수학'), '모두 수학');
});

const textSearch = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('국어') + '&limit=200' });
test('주제명으로도 검색', () => assert(textSearch.data.total > 0));

const etcOnly = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?kind=etc&limit=100' });
test('기타 물품만 보기 = 16종', () => {
  assertEqual(etcOnly.data.total, 16);
  assert(etcOnly.data.games.every(g => g.kind === 'etc'));
});

const mineOnly = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?mine=1&limit=200' });
test('내 보유만 보기 (강신미)', () => assert(mineOnly.data.total > 0 && mineOnly.data.games.every(g => g.qty[1] > 0)));

const setHold = await call(holdingsApi, 'PUT', { token: tokens[1], path: '/api/games/8/holdings', params: { id: '8' }, body: { qty: 3 } });
test('내 보유 수량 수정 (4 → 3)', () => {
  assertEqual(setHold.status, 200);
  assertEqual(setHold.data.qty, 3);
});
const afterHold = await sql("SELECT qty FROM holdings WHERE game_id = 8 AND member_id = 1");
test('수정 값이 DB에 반영', () => assertEqual(Number(afterHold[0].qty), 3));
await call(holdingsApi, 'PUT', { token: tokens[1], path: '/api/games/8/holdings', params: { id: '8' }, body: { qty: 4 } });

const badQty = await call(holdingsApi, 'PUT', { token: tokens[1], path: '/api/games/8/holdings', params: { id: '8' }, body: { qty: -2 } });
test('음수 수량은 400', () => assertEqual(badQty.status, 400));

/* =====================================================================
   4. 필요 신청 — 본인 우선 차감
   ===================================================================== */
console.log('\n[4] 필요 신청 — 본인 보유분 우선 차감');
const need1 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: 8, qty: 2, useDate: TODAY, memo: '테스트' } });
test('내 보유분에서 먼저 2개 차감 — 타인 대여처럼 대여 요청으로 시작', () => {
  assertEqual(need1.status, 201);
  assertEqual(need1.data.selfUsed, 2);
  assertEqual(need1.data.shortage, 0);
  assertEqual(need1.data.need.status, 'matched');
  assertEqual(need1.data.need.allocations.length, 1);
  assertEqual(need1.data.need.allocations[0].state, 'reserved', '본인 보유분도 대여 요청으로 시작');
  assertEqual(need1.data.need.allocations[0].providerId, 1);
});
const availAfter = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('개구리 뒤집기') });
test('가용 수량이 즉시 4 → 2로 줄어듦', () => {
  const g = availAfter.data.games.find(x => x.name === '개구리 뒤집기');
  assertEqual(g.qty[1], 4);
  assertEqual(g.available[1], 2);
});

/* =====================================================================
   5. 부족분 매칭 — 직접 고르기
   ===================================================================== */
console.log('\n[5] 부족분 매칭 (직접 고르기)');
const need2 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: 8, qty: 3, useDate: TODAY } });
test('3개 신청 — 내 가용 2개 사용, 1개 부족', () => {
  assertEqual(need2.status, 201);
  assertEqual(need2.data.selfUsed, 2);
  assertEqual(need2.data.shortage, 1);
  assertEqual(need2.data.need.status, 'open');
  const c = need2.data.candidates;
  assertEqual(c.length, 4, '다른 4명 후보');
  assertEqual(c[0].available, 4, '가장 여유 많은 사람 4개');
});
const need2Id = need2.data.need.id;
const alloc2 = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(need2Id) },
  body: { picks: [{ memberId: 2, qty: 1 }] }
});
test('김선정(2번)에게 1개 받기로 확정', () => {
  assertEqual(alloc2.status, 200);
  assertEqual(alloc2.data.need.status, 'matched');
  const a = alloc2.data.need.allocations.find(x => x.providerId === 2);
  assert(a, '2번 배정');
  assertEqual(a.qty, 1);
  assertEqual(a.state, 'reserved');
  assertEqual(a.dueDate, addDays(TODAY, 7), '기본 반납 예정일 = 사용일 + 7일');
  assertEqual(a.ownerName, '윤정연', '배정에 원소유자 표시');
});
const afterAlloc = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('개구리 뒤집기') });
test('빌려준 사람·빌린 사람 가용 수량이 함께 줄어듦', () => {
  const g = afterAlloc.data.games.find(x => x.name === '개구리 뒤집기');
  assertEqual(g.available[1], 0, '강신미 가용 0');
  assertEqual(g.available[2], 3, '윤정연 가용 3');
});

/* =====================================================================
   6. 수량 초과 차단 · 권한
   ===================================================================== */
console.log('\n[6] 수량 초과 차단 · 권한');
const need3 = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: 3, qty: 2, useDate: TODAY } });
test('내가 0개 가진 게임 2개 신청 — 후보는 강신미 1개뿐', () => {
  assertEqual(need3.status, 201);
  assertEqual(need3.data.selfUsed, 0);
  assertEqual(need3.data.shortage, 2);
  assertEqual(need3.data.candidates.find(c => c.memberId === 1).available, 1);
});
const over = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(need3.data.need.id) },
  body: { picks: [{ memberId: 1, qty: 2 }] }
});
test('보유 1개인데 2개 요청 → 409', () => {
  assertEqual(over.status, 409);
  assertEqual(over.data.code, 'over_capacity');
});
const stored = await sql('SELECT COUNT(*) AS n FROM allocations WHERE need_id = ?', [need3.data.need.id]);
test('초과 요청은 DB에 한 줄도 저장되지 않음', () => assertEqual(Number(stored[0].n), 0));

const tooMany = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(need3.data.need.id) },
  body: { picks: [{ memberId: 1, qty: 1 }, { memberId: 5, qty: 3 }] }
});
test('남은 필요 수량보다 많이 고르면 400', () => assertEqual(tooMany.status, 400));

const selfPick = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(need3.data.need.id) },
  body: { picks: [{ memberId: 2, qty: 1 }] }
});
test('본인을 받을 사람으로 고르면 400', () => assertEqual(selfPick.status, 400));

const notMine = await call(allocateApi, 'POST', {
  token: tokens[3], params: { id: String(need2Id) },
  body: { auto: true }
});
test('남의 신청에 매칭 시도 → 403', () => assertEqual(notMine.status, 403));

/* =====================================================================
   7. 대여 상태 전환 · 기간 연장 · 반납
   ===================================================================== */
console.log('\n[7] 대여 상태 전환 · 연장 · 반납');
const alloc2Row = (await sql('SELECT * FROM allocations WHERE need_id = ? AND provider_member_id = 2', [need2Id]))[0];
const alloc2Id = Number(alloc2Row.id);
const act = await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(alloc2Id) }, body: { action: 'activate' } });
test('받기로 함 → 대여 중', () => {
  assertEqual(act.status, 200);
  assertEqual(act.data.allocation.state, 'active');
});
const ext = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(alloc2Id) },
  body: { action: 'extend', dueDate: addDays(TODAY, 14), memo: '다음 모임까지' }
});
test('기간 연장 — 새 반납일 + 연장 횟수 1', () => {
  assertEqual(ext.status, 200);
  assertEqual(ext.data.allocation.due_date, addDays(TODAY, 14));
  assertEqual(Number(ext.data.allocation.extended_count), 1);
  assert(ext.data.allocation.memo && ext.data.allocation.memo.includes('연장'), '연장 메모');
});
const extBack = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(alloc2Id) },
  body: { action: 'extend', dueDate: addDays(TODAY, 10) }
});
test('지금 반납일보다 앞선 날짜로 연장 → 400', () => assertEqual(extBack.status, 400));

const beforeReturn = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('개구리 뒤집기') });
const ret = await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(alloc2Id) }, body: { action: 'return' } });
test('반납 완료 → 상태 returned · 반납일 기록', () => {
  assertEqual(ret.status, 200);
  assertEqual(ret.data.allocation.state, 'returned');
  assertEqual(ret.data.allocation.returned_at, TODAY);
});
const earlyGame = await call(gamesApi, 'POST', { token: tokens[2], body: { name: '테스트 조기반납', qty: 2 } });
const earlyNeed = await call(needsApi, 'POST', { token: tokens[4], body: { gameId: earlyGame.data.game.id, qty: 1, useDate: TODAY } });
const earlyAllocRes = await call(allocateApi, 'POST', {
  token: tokens[4], params: { id: String(earlyNeed.data.need.id) }, body: { picks: [{ memberId: 2, qty: 1 }] }
});
const earlyRowBefore = await sqlOne('SELECT id, state FROM allocations WHERE need_id = ?', [earlyNeed.data.need.id]);
test('대여 요청(reserved) 상태 배정 준비', () => {
  assertEqual(earlyAllocRes.status, 200);
  assertEqual(earlyRowBefore.state, 'reserved');
});
const earlyReturn = await call(allocationApi, 'PATCH', {
  token: tokens[4], params: { id: String(earlyRowBefore.id) }, body: { action: 'return', memo: '바로 반납' }
});
test('대여 요청 상태에서도 반납했어요 → returned', () => {
  assertEqual(earlyReturn.status, 200);
  assertEqual(earlyReturn.data.allocation.state, 'returned');
  assertEqual(earlyReturn.data.allocation.returned_at, TODAY);
  assert(earlyReturn.data.allocation.memo && earlyReturn.data.allocation.memo.includes('바로 반납'), '반납 메모');
});
const earlyGameAfter = await call(gamesApi, 'GET', {
  token: tokens[4], path: '/api/games?q=' + encodeURIComponent('테스트 조기반납')
});
test('대여 요청 반납 — 가용 수량 즉시 복구', () => {
  const g = earlyGameAfter.data.games.find(x => x.id === earlyGame.data.game.id);
  assertEqual(g.available[2], 2, '2번(윤정연) 가용 복구');
});

// 대여 중(active) 상태의 신청도 본인이면 바로 삭제 — 배정도 함께 사라진다
const liveNeed = await call(needsApi, 'POST', { token: tokens[4], body: { gameId: earlyGame.data.game.id, qty: 1, useDate: TODAY } });
const liveAllocRes = await call(allocateApi, 'POST', {
  token: tokens[4], params: { id: String(liveNeed.data.need.id) }, body: { picks: [{ memberId: 2, qty: 1 }] }
});
const liveRow = await sqlOne('SELECT id FROM allocations WHERE need_id = ?', [liveNeed.data.need.id]);
await call(allocationApi, 'PATCH', { token: tokens[4], params: { id: String(liveRow.id) }, body: { action: 'activate' } });
const liveBefore = await call(gamesApi, 'GET', { token: tokens[4], path: '/api/games?q=' + encodeURIComponent('테스트 조기반납') });
const liveDel = await call(needApi, 'DELETE', {
  token: tokens[4], params: { id: String(liveNeed.data.need.id) }, path: '/api/needs/' + liveNeed.data.need.id + '?purge=1'
});
const liveLeft = await sql('SELECT id FROM allocations WHERE need_id = ?', [liveNeed.data.need.id]);
const liveAfter = await call(gamesApi, 'GET', { token: tokens[4], path: '/api/games?q=' + encodeURIComponent('테스트 조기반납') });
test('대여 중(active) 신청도 즉시 삭제 — 배정 0건·가용 복구', () => {
  assertEqual(liveAllocRes.status, 200);
  assertEqual(liveBefore.data.games.find(x => x.id === earlyGame.data.game.id).available[2], 1, '대여 중이라 가용 1');
  assertEqual(liveDel.status, 200);
  assertEqual(liveDel.data.deleted, liveNeed.data.need.id);
  assertEqual(liveLeft.length, 0, 'allocations 없음');
  assertEqual(liveAfter.data.games.find(x => x.id === earlyGame.data.game.id).available[2], 2, '가용 복구');
});

const afterReturn = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('개구리 뒤집기') });
test('반납 즉시 가용 수량 복구 (2번 3 → 4)', () => {
  const g = afterReturn.data.games.find(x => x.name === '개구리 뒤집기');
  assertEqual(g.available[2], 4);
  assertEqual(beforeReturn.data.games.find(x => x.name === '개구리 뒤집기').available[2], 3);
});

/* 취소 */
const need4 = await call(needsApi, 'POST', { token: tokens[3], body: { gameId: 8, qty: 3, useDate: TODAY } });
const alloc4 = await call(allocateApi, 'POST', {
  token: tokens[3], params: { id: String(need4.data.need.id) },
  body: { picks: [{ memberId: 4, qty: 1 }] }
});
test('김선정(4번)이 1개 받기로 함', () => assertEqual(alloc4.status, 200));
const alloc4Id = alloc4.data.need.allocations.find(a => a.providerId === 4).id;
const cancelAlloc = await call(allocationApi, 'PATCH', { token: tokens[3], params: { id: String(alloc4Id) }, body: { action: 'cancel' } });
test('받기 전 배정 취소 → 신청은 다시 부족 상태', () => {
  assertEqual(cancelAlloc.status, 200);
  assertEqual(cancelAlloc.data.allocation.state, 'cancelled');
  assertEqual(cancelAlloc.data.needStatus, 'open');
});
const realloc = await call(allocateApi, 'POST', {
  token: tokens[3], params: { id: String(need4.data.need.id) },
  body: { auto: true }
});
test('자동 매칭으로 나머지 2개 채우기', () => {
  assertEqual(realloc.status, 200);
  assertEqual(realloc.data.need.status, 'matched');
  assertEqual(realloc.data.allocatedNow, 2);
});

/* =====================================================================
   8. 주간 모임 대시보드
   ===================================================================== */
console.log('\n[8] 주간 모임 챙길 목록');
const weekNeed1 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: 27, qty: 2, useDate: USE_W } });
const weekAlloc1 = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(weekNeed1.data.need.id) },
  body: { picks: [{ memberId: 2, qty: 1 }] }
});
test('다음 주 받을 게임 (고피쉬 자음모음 · 윤정연에게 1개)', () => {
  assertEqual(weekAlloc1.status, 200);
  const a = weekAlloc1.data.need.allocations.find(x => x.providerId === 2 && !x.isSelf);
  assertEqual(a.dueDate, addDays(USE_W, 7));
});

const weekNeed2 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: 4, qty: 2, useDate: USE_W } });
const weekAlloc2 = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(weekNeed2.data.need.id) },
  body: { picks: [{ memberId: 3, qty: 1 }], dueDate: WEEK_END }
});
test('반납 예정일을 이번 주 일요일로 지정', () => {
  assertEqual(weekAlloc2.status, 200);
  const a = weekAlloc2.data.need.allocations.find(x => x.providerId === 3 && !x.isSelf);
  assertEqual(a.dueDate, WEEK_END);
});

const giveNeed = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: 8, qty: 5, useDate: USE_W } });
test('윤정연: 5개 신청 — 이번 주에 빌려준 2개를 뺀 2개 사용 + 3개 부족', () => {
  assertEqual(giveNeed.data.selfUsed, 2, '내 보유 4개 중 이번 주에 나간 2개 제외');
  assertEqual(giveNeed.data.shortage, 3);
});
const giveAlloc = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(giveNeed.data.need.id) },
  body: { picks: [{ memberId: 1, qty: 1 }], dueDate: WEEK_END }
});
test('강신미가 윤정연에게 1개 빌려주기로 함', () => {
  assertEqual(giveAlloc.status, 200);
  const a = giveAlloc.data.need.allocations.find(x => x.providerId === 1 && !x.isSelf);
  assertEqual(a.dueDate, WEEK_END);
});

const weekFor1 = await call(weekApi, 'GET', { token: tokens[1], path: '/api/week?date=' + USE_W });
test('이번 주 대여·반납 — 대여해 줄/받을 게임 / 반납 목록', () => {
  assertEqual(weekFor1.status, 200);
  assertEqual(weekFor1.data.weekStart, WEEK_START);
  assertEqual(weekFor1.data.weekEnd, WEEK_END);
  assertEqual(weekFor1.data.counts.giving, 1, '내가 줄 게임 1건');
  assertEqual(weekFor1.data.giving[0].memberId, 2, '윤정연에게');
  assertEqual(weekFor1.data.counts.receiving, 2, '내가 받을 게임 2건');
  assertEqual(weekFor1.data.receiving.find(g => g.memberId === 2).items[0].gameName, '고피쉬 자음모음', '윤정연에게서');
  assertEqual(weekFor1.data.receiving.find(g => g.memberId === 3).items[0].gameName, '13비버의 전설', '이민아에게서');
  assertEqual(weekFor1.data.counts.returnToGive, 1, '내가 반납할 게임 1건');
  assertEqual(weekFor1.data.returnToGive[0].memberId, 3, '이민아에게 반납');
  assertEqual(weekFor1.data.counts.returnToGet, 1, '돌려받을 게임 1건');
  assertEqual(weekFor1.data.returnToGet[0].memberId, 2, '윤정연에게서 돌려받음');
});
const weekFor2 = await call(weekApi, 'GET', { token: tokens[2], path: '/api/week?date=' + USE_W });
test('윤정연 화면 — 주는 것/받는 것/돌려줄 것 반대 방향', () => {
  assertEqual(weekFor2.data.counts.receiving, 1);
  assertEqual(weekFor2.data.receiving[0].memberId, 1);
  assertEqual(weekFor2.data.counts.returnToGive, 1);
  assertEqual(weekFor2.data.returnToGive[0].memberId, 1);
});

/* 앞으로 빌려주기로 한 수량은 보유 수량에서 뺄 수 없음 */
const lendFuture = await call(needsApi, 'POST', { token: tokens[5], body: { gameId: 4, qty: 2, useDate: USE_W } });
const lendFutureAlloc = await call(allocateApi, 'POST', {
  token: tokens[5], params: { id: String(lendFuture.data.need.id) },
  body: { picks: [{ memberId: 2, qty: 1 }] }
});
const cutHold = await call(holdingsApi, 'PUT', { token: tokens[2], path: '/api/games/4/holdings', params: { id: '4' }, body: { qty: 0 } });
test('미래 대여 약속이 있으면 수량 축소 차단', () => {
  assertEqual(lendFutureAlloc.status, 200);
  assertEqual(cutHold.status, 409, '약속된 수량보다 적게 줄이기');
  assertEqual(cutHold.data.required, 1);
});

test('주간 목록 — 원소유자와 받는/주는 사람이 함께 표시', () => {
  const givingItem = weekFor1.data.giving[0].items[0];
  assertEqual(givingItem.ownerName, '강신미');
  assertEqual(givingItem.targetName, '윤정연');
  const recvItem = weekFor1.data.receiving.find(g => g.memberId === 2).items[0];
  assertEqual(recvItem.ownerName, '윤정연');
  assertEqual(recvItem.targetName, '강신미');
  const returnItem = weekFor1.data.returnToGive[0].items[0];
  assertEqual(returnItem.ownerName, '이민아');
  assertEqual(returnItem.gameName, '13비버의 전설');
});
const rentalView = await call(allocationsApi, 'GET', { token: tokens[1], path: '/api/allocations?scope=all' });
test('대여 목록 — ownerName 필드', () => {
  const row = rentalView.data.allocations.find(a => a.gameName === '개구리 뒤집기' && a.relation === 'lent');
  assert(row && row.ownerName === '강신미', '빌려준 게임의 소유자');
  const borrowed = rentalView.data.allocations.find(a => a.gameName === '고피쉬 자음모음' && a.relation === 'borrowed');
  assert(borrowed && borrowed.ownerName === '윤정연', '빌린 게임의 소유자');
});

/* =====================================================================
   9. 이력 (연·월·주)
   ===================================================================== */
console.log('\n[9] 연·월·주 이력');
const hist2026 = await call(historyApi, 'GET', { token: tokens[1], path: '/api/history?year=2026&month=3' });
test('2026년 3월 — 시트 기록 + 월/주 집계', () => {
  assertEqual(hist2026.status, 200);
  assertEqual(hist2026.data.months.length, 12);
  assert(hist2026.data.yearTotals.total > 700, '2026년 전체 기록');
  assert(hist2026.data.weeks.length >= 4, '3월 주별 집계');
  const hit = hist2026.data.entries.find(e => e.date === '2026-03-04' && e.memberId === 1 && e.gameName === '서펜티나');
  assert(hit, '2026-03-04 서펜티나 기록');
  assertEqual(hist2026.data.months[2].total > 0, true);
});
test('주별 사용 — 최신 주가 맨 위, 주 안 내역도 최신 날짜 순', () => {
  const starts = hist2026.data.weeks.map(w => w.weekStart);
  assertDeep(starts, [...starts].sort().reverse(), '주 내림차순');
  for (const w of hist2026.data.weeks) {
    const dates = w.items.map(i => i.date);
    assertDeep(dates, [...dates].sort().reverse(), w.weekStart + '~' + w.weekEnd + ' 내역 내림차순');
  }
});
const hist2025 = await call(historyApi, 'GET', { token: tokens[1], path: '/api/history?year=2025' });
test('2025년 기록 · 사용 연도 목록', () => {
  assert(hist2025.data.years.includes(2025) && hist2025.data.years.includes(2026), '연도 목록');
  assert(hist2025.data.yearTotals.total > 500, '2025년 기록');
});
const useMonth = USE_W.slice(0, 7);
const histRental = await call(historyApi, 'GET', { token: tokens[1], path: '/api/history?year=' + USE_W.slice(0, 4) + '&month=' + Number(USE_W.slice(5, 7)) });
test('새 대여 기록이 이력에 대여(rental)로 표시', () => {
  const rental = histRental.data.entries.find(e => e.source === 'rental' && e.date === USE_W);
  assert(rental, '대여 기록');
  assert(rental.ownerName, '원소유자 표시');
  assert(rental.requesterName, '받는 사람 표시');
});
test('이력 출처 — 시트 기존 기록(sheet) vs 사이트 취합(site)', () => {
  const sheetEntry = hist2026.data.entries.find(e => e.date === '2026-03-04' && e.gameName === '서펜티나');
  assert(sheetEntry, '시트 기록');
  assertEqual(sheetEntry.origin, 'sheet');
  const siteEntry = histRental.data.entries.find(e => e.origin === 'site');
  assert(siteEntry, '사이트 기록');
  assert(['rental', 'self'].includes(siteEntry.source), '사이트 기록 출처');
  const sheetWeek = hist2026.data.weeks.flatMap(w => w.items);
  assert(sheetWeek.every(i => i.origin === 'sheet'), '3월 주별 내역은 모두 시트');
  const siteWeek = histRental.data.weeks.flatMap(w => w.items);
  assert(siteWeek.some(i => i.origin === 'site'), '새 대여 주별 내역에 사이트 기록');
});
test('주별 상세 — 그 주에 쓴 게임명과 대여 소유자', () => {
  const week = histRental.data.weeks.find(w => USE_W >= w.weekStart && USE_W <= w.weekEnd);
  assert(week && Array.isArray(week.items) && week.items.length > 0, '주별 내역');
  const rental = week.items.find(i => i.date === USE_W && i.source === 'rental' && i.gameName === '고피쉬 자음모음');
  assert(rental, '주별 대여 내역');
  assertEqual(rental.memberId, 1);
  assertEqual(rental.ownerName, '윤정연');
  const selfItem = week.items.find(i => i.source === 'self');
  assert(selfItem, '본인 사용 내역도 포함');
});

/* =====================================================================
   10. 설정 · 입장 코드 변경
   ===================================================================== */
console.log('\n[10] 설정 · 입장 코드 변경');
const settingsGet = await call(settingsApi, 'GET', { token: tokens[1] });
test('설정 조회 — 기본 코드 사용 중 · 관리자 아님', () => {
  assertEqual(settingsGet.status, 200);
  assertEqual(settingsGet.data.customEntryCode, false);
  assertEqual(settingsGet.data.isAdmin, false);
  assert(!('entryCode' in settingsGet.data) && !('code' in settingsGet.data), '코드 원문은 내려주지 않음');
});
const notAdminChange = await call(settingsApi, 'POST', { token: tokens[1], body: { action: 'change-code', currentCode: '1234', newCode: 'test5678' } });
test('관리자 모드가 아니면 입장 코드 변경은 403', () => {
  assertEqual(notAdminChange.status, 403);
  assertEqual(notAdminChange.data.code, 'admin_required');
});
const adminWrong = await call(adminEnterApi, 'POST', { token: tokens[1], path: '/api/admin/enter', body: { password: '9999' } });
test('관리자 비밀번호가 틀리면 401', () => assertEqual(adminWrong.status, 401));
const adminEnter = await call(adminEnterApi, 'POST', { token: tokens[1], path: '/api/admin/enter', body: { password: '1234' } });
const adminToken = adminEnter.data.token;
test('관리자 모드 시작 — 관리자 표시가 붙은 새 토큰', () => {
  assertEqual(adminEnter.status, 200);
  assertEqual(adminEnter.data.isAdmin, true);
  assert(adminToken && adminToken !== tokens[1], '새 토큰');
});
const bootAdmin = await call(bootstrapApi, 'GET', { token: adminToken });
test('bootstrap 에도 관리자 모드 표시', () => assertEqual(bootAdmin.data.isAdmin, true));
const wrongChange = await call(settingsApi, 'POST', { token: adminToken, body: { action: 'change-code', currentCode: '9999', newCode: 'test5678' } });
test('현재 코드가 틀리면 변경 거부', () => assertEqual(wrongChange.status, 401));
const shortChange = await call(settingsApi, 'POST', { token: adminToken, body: { action: 'change-code', currentCode: '1234', newCode: '12' } });
test('4자 미만 새 코드는 400', () => assertEqual(shortChange.status, 400));
const change = await call(settingsApi, 'POST', { token: adminToken, body: { action: 'change-code', currentCode: '1234', newCode: 'test5678' } });
test('관리자 모드에서 입장 코드 변경 성공', () => assertEqual(change.status, 200));
const oldCode = await call(enterApi, 'POST', { body: { code: '1234' } });
const newCode = await call(enterApi, 'POST', { body: { code: 'test5678' } });
test('이전 코드 401 · 새 코드 200', () => {
  assertEqual(oldCode.status, 401);
  assertEqual(newCode.status, 200);
});
const settingsAfter = await call(settingsApi, 'GET', { token: adminToken });
test('설정 화면에 코드 변경 표시', () => assertEqual(settingsAfter.data.customEntryCode, true));
await call(settingsApi, 'POST', { token: adminToken, body: { action: 'change-code', currentCode: 'test5678', newCode: '1234' } });

/* =====================================================================
   11. 게임 추가 · 신청 취소 · 본인 전환
   ===================================================================== */
console.log('\n[11] 게임 추가 · 신청 취소 · 본인 전환');
const addGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 신규 게임', category: '수학', subcategory: '수연산', qty: 2 } });
test('새 게임 추가 + 내 보유 수량 2', () => {
  assertEqual(addGame.status, 201);
  assertEqual(addGame.data.game.qty, 2);
});
const dupGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 신규 게임', qty: 1 } });
test('같은 이름 추가는 409', () => {
  assertEqual(dupGame.status, 409);
  assertEqual(dupGame.data.code, 'duplicate');
});
const newSearch = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 신규') });
test('추가한 게임이 검색되고 5명 열에 표시', () => {
  const g = newSearch.data.games[0];
  assert(g, '검색 결과');
  assertEqual(g.qty[1], 2);
  assertEqual(g.qty[2], 0);
});

const need5 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: 5, qty: 1, useDate: TODAY } });
test('신청 생성 (가문의왕관 1개)', () => assertEqual(need5.status, 201));
const cancelNeed = await call(needApi, 'DELETE', { token: tokens[1], params: { id: String(need5.data.need.id) } });
const needRow = await sqlOne('SELECT status FROM needs WHERE id = ?', [need5.data.need.id]);
const allocRows = await sql("SELECT state FROM allocations WHERE need_id = ?", [need5.data.need.id]);
test('취소 상태가 DB에 반영', () => {
  assertEqual(needRow.status, 'cancelled');
  assert(allocRows.every(a => a.state === 'cancelled'), '배정 취소');
});
const g5 = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('가문의왕관') });
test('취소 후 가용 수량 1로 복구', () => assertEqual(g5.data.games[0].available[1], 1));

/* 신청 삭제(purge) — DB에서 완전히 사라짐 */
const purgeNeed = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: 5, qty: 1, useDate: TODAY } });
const purgeId = purgeNeed.data.need.id;
const purgeOther = await call(needApi, 'DELETE', {
  token: tokens[1], params: { id: String(purgeId) }, path: '/api/needs/' + purgeId + '?purge=1'
});
test('남의 신청 삭제는 403', () => assertEqual(purgeOther.status, 403));
const purgeMine = await call(needApi, 'DELETE', {
  token: tokens[2], params: { id: String(purgeId) }, path: '/api/needs/' + purgeId + '?purge=1'
});
const purgeNeedRow = await sqlOne('SELECT id FROM needs WHERE id = ?', [purgeId]);
const purgeAllocRows = await sql('SELECT id FROM allocations WHERE need_id = ?', [purgeId]);
const purgeMineList = await call(needsApi, 'GET', { token: tokens[2], path: '/api/needs?scope=mine&status=all' });
test('내 신청 삭제 — needs·allocations 함께 제거', () => {
  assertEqual(purgeMine.status, 200);
  assertEqual(purgeMine.data.deleted, purgeId);
  assertEqual(purgeNeedRow, null, 'needs 행 없음');
  assertEqual(purgeAllocRows.length, 0, 'allocations 행 없음');
});
test('삭제한 신청은 내 신청 목록·DB에서 사라짐', () => {
  assert(!(purgeMineList.data.needs || []).some(n => n.id === purgeId), '목록에 없음');
});
const purgeGone = await call(needApi, 'DELETE', {
  token: tokens[2], params: { id: String(purgeId) }, path: '/api/needs/' + purgeId + '?purge=1'
});
test('이미 삭제한 신청 다시 삭제는 404', () => assertEqual(purgeGone.status, 404));

const switchRes = await call(switchApi, 'POST', { token: tokens[1], body: { memberId: 4 } });
test('본인 전환 토큰', () => {
  assertEqual(switchRes.status, 200);
  assertEqual(switchRes.data.member.name, '김선정');
});
const switchedBoot = await call(bootstrapApi, 'GET', { token: switchRes.data.token });
test('전환한 본인으로 bootstrap', () => assertEqual(switchedBoot.data.me.name, '김선정'));

/* =====================================================================
   12. 권한 · 입장 시도 제한
   ===================================================================== */
console.log('\n[12] 권한 · 입장 시도 제한');
const guestAdd = await call(gamesApi, 'POST', { token: guestToken, body: { name: '게스트 게임' } });
test('본인 미선택 토큰은 쓰기 불가 (member_required)', () => {
  assertEqual(guestAdd.status, 400);
  assertEqual(guestAdd.data.code, 'member_required');
});
const noAuthAdd = await call(gamesApi, 'POST', { body: { name: '무토큰' } });
test('토큰 없이 쓰기 401', () => assertEqual(noAuthAdd.status, 401));
const noAuthWeek = await call(weekApi, 'GET', {});
test('토큰 없이 주간 목록 401', () => assertEqual(noAuthWeek.status, 401));

for (let i = 0; i < 10; i++) await call(enterApi, 'POST', { body: { code: 'xxxx' } });
const locked = await call(enterApi, 'POST', { body: { code: '1234' } });
test('10번 틀리면 10분 잠금 (429)', () => {
  assertEqual(locked.status, 429);
  assert(locked.data.retryAfterMinutes >= 1);
});
await db.prepare("UPDATE settings SET value = '' WHERE key = 'entry_fail'").run();
const unlocked = await call(enterApi, 'POST', { body: { code: '1234' } });
test('잠금 해제 후 정상 입장', () => assertEqual(unlocked.status, 200));

/* =====================================================================
   13. 멤버 동적 추가 · 특이사항
   ===================================================================== */
console.log('\n[13] 멤버 추가 · 특이사항');

// --- 멤버 추가
const addMember = await call(membersApi, 'POST', { token: tokens[1], body: { name: '박하늘', shortName: '하늘' } });
const newId = addMember.data && addMember.data.member ? addMember.data.member.id : 0;
test('새 멤버 추가 (박하늘)', () => {
  assertEqual(addMember.status, 201);
  assertEqual(addMember.data.member.name, '박하늘');
  assertEqual(addMember.data.member.active, 1);
  assertEqual(addMember.data.members.length, 6);
});
const bootAfterMember = await call(bootstrapApi, 'GET', { token: tokens[1] });
test('bootstrap 게임 열에 새 멤버가 자동 반영', () => {
  assertEqual(bootAfterMember.data.members.length, 6);
  assertEqual(bootAfterMember.data.members.find(m => m.id === newId).name, '박하늘');
});
const dupMember = await call(membersApi, 'POST', { token: tokens[1], body: { name: '박하늘' } });
test('같은 이름 멤버 추가는 409', () => assertEqual(dupMember.status, 409));

// --- 새 멤버 계정으로 게임 보유 등록
const enterNew = await call(enterApi, 'POST', { body: { code: '1234', memberId: newId } });
const newToken = enterNew.data.token;
test('새 멤버가 입장 코드로 입장', () => assertEqual(enterNew.status, 200));

const newMemberHold = await call(holdingsApi, 'PUT', { token: newToken, params: { id: '5' }, body: { qty: 2 } });
test('새 멤버 보유 2개 등록', () => assertEqual(newMemberHold.status, 200));
const newMemberList = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('가문의왕관') });
test('보유 표에 새 멤버 열 값이 표시', () => {
  const g = newMemberList.data.games[0];
  assertEqual(g.qty[newId], 2);
});

const newMemberNeed = await call(needsApi, 'POST', { token: newToken, body: { gameId: 5, qty: 2, useDate: TODAY } });
test('새 멤버가 본인 보유분으로 신청 (자동 충당)', () => {
  assertEqual(newMemberNeed.status, 201);
  assertEqual(newMemberNeed.data.selfUsed, 2);
  assertEqual(newMemberNeed.data.need.status, 'matched');
});

// --- 이름 수정 · 비활성화
const rename = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { name: '박하늘샘' } });
test('멤버 이름 수정', () => {
  assertEqual(rename.status, 200);
  assertEqual(rename.data.member.name, '박하늘샘');
});
const renameDup = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { name: '강신미' } });
test('다른 멤버 이름으로 바꾸면 409', () => assertEqual(renameDup.status, 409));

const deactivateSelf = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: '1' }, body: { active: false } });
test('본인 비활성화는 400', () => assertEqual(deactivateSelf.status, 400));

const deactivate = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { active: false } });
test('새 멤버 비활성화', () => {
  assertEqual(deactivate.status, 200);
  assertEqual(deactivate.data.member.active, 0);
});
const enterInactive = await call(enterApi, 'POST', { body: { code: '1234', memberId: newId } });
const switchInactive = await call(switchApi, 'POST', { token: tokens[1], body: { memberId: newId } });
test('비활성 멤버로는 입장·전환 불가', () => {
  assertEqual(enterInactive.status, 400);
  assertEqual(switchInactive.status, 400);
});
const inactiveUse = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('가문의왕관') });
const inactiveBoot = await call(bootstrapApi, 'GET', { token: tokens[1] });
test('비활성 멤버는 목록에 남되 active=0', () => {
  assertEqual(inactiveBoot.data.members.find(m => m.id === newId).active, 0);
  assertEqual(inactiveUse.data.games[0].qty[newId], 2);
});

const reactivate = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { active: true } });
test('다시 사용으로 되돌리기', () => assertEqual(reactivate.data.member.active, 1));

// --- 특이사항: 반납 메모 → 게임 주의 메모
const noteNeed = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: 5, qty: 1, useDate: TODAY } });
const noteAlloc = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(noteNeed.data.need.id) },
  body: { picks: [{ memberId: 1, qty: 1 }] }
});
const noteAllocId = noteAlloc.data.need.allocations.find(a => a.providerId === 1 && !a.isSelf).id;
await call(allocationApi, 'PATCH', { token: tokens[2], params: { id: String(noteAllocId) }, body: { action: 'activate' } });
const returnWithNote = await call(allocationApi, 'PATCH', {
  token: tokens[2], params: { id: String(noteAllocId) },
  body: { action: 'return', memo: '주사위 1개 분실' }
});
test('반납 시 특이사항 입력 → 게임 주인 메모로 기록', () => {
  assertEqual(returnWithNote.status, 200);
  assertEqual(returnWithNote.data.allocation.state, 'returned');
  assert(returnWithNote.data.note, '저장된 특이사항');
  assertEqual(returnWithNote.data.note.note, '주사위 1개 분실');
  assertEqual(returnWithNote.data.note.status, 'open');
});

const notesOfGame = await call(gameNotesApi, 'GET', { token: tokens[1], path: '/api/game-notes?gameId=5' });
test('게임 특이사항 목록에 소유자와 함께 표시', () => {
  assertEqual(notesOfGame.status, 200);
  const note = notesOfGame.data.notes.find(n => n.memberId === 1);
  assert(note, '강신미 특이사항');
  assertEqual(note.note, '주사위 1개 분실');
});
const gamesWithNote = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('가문의왕관') });
test('보유 목록에 ⚠ 특이사항 배지 데이터', () => {
  const g = gamesWithNote.data.games[0];
  assertEqual(g.notes.length, 1);
  assertEqual(g.notes[0].memberName, '강신미');
  assertEqual(g.notes[0].note, '주사위 1개 분실');
});

const otherNeed = await call(needsApi, 'POST', { token: tokens[3], body: { gameId: 5, qty: 1, useDate: TODAY } });
const candsWithNote = await call(needApi, 'GET', { token: tokens[3], params: { id: String(otherNeed.data.need.id) } });
test('매칭 후보에 주의 메모가 함께 보임', () => {
  const c = candsWithNote.data.need.candidates.find(x => x.memberId === 1);
  assertEqual(c.note, '주사위 1개 분실');
});
const rentalList = await call(allocationsApi, 'GET', { token: tokens[2], path: '/api/allocations?scope=borrowed' });
test('대여 목록에도 게임 주의 메모 표시', () => {
  const row = rentalList.data.allocations.find(a => a.gameName === '가문의왕관');
  assertEqual(row.ownerNote, '주사위 1개 분실');
});

const noteId = notesOfGame.data.notes.find(n => n.memberId === 1).id;
const editNote = await call(gameNoteApi, 'PATCH', { token: tokens[1], params: { id: String(noteId) }, body: { note: '주사위 1개 분실 (확인 필요)' } });
test('특이사항 메모 수정', () => {
  assertEqual(editNote.status, 200);
  assertEqual(editNote.data.notes.find(n => n.id === noteId).note, '주사위 1개 분실 (확인 필요)');
});
const resolveNote = await call(gameNoteApi, 'PATCH', { token: tokens[1], params: { id: String(noteId) }, body: { status: 'resolved' } });
const afterResolveGames = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('가문의왕관') });
test('해결 처리하면 ⚠ 배지가 사라짐', () => {
  assertEqual(resolveNote.status, 200);
  assert(resolveNote.data.notes.find(n => n.id === noteId).status === 'resolved');
  assertEqual(afterResolveGames.data.games[0].notes.length, 0);
});
const reopenNote = await call(gameNoteApi, 'PATCH', { token: tokens[1], params: { id: String(noteId) }, body: { status: 'open' } });
test('다시 열기 가능', () => assertEqual(reopenNote.data.notes.find(n => n.id === noteId).status, 'open'));

// 정상 메모로 반납하면 기존 주의 메모가 해결됨으로
const noteNeed2 = await call(needsApi, 'POST', { token: tokens[3], body: { gameId: 5, qty: 1, useDate: TODAY } });
const noteAlloc2 = await call(allocateApi, 'POST', {
  token: tokens[3], params: { id: String(noteNeed2.data.need.id) },
  body: { picks: [{ memberId: 1, qty: 1 }] }
});
const noteAlloc2Id = noteAlloc2.data.need.allocations.find(a => a.providerId === 1 && !a.isSelf).id;
await call(allocationApi, 'PATCH', { token: tokens[3], params: { id: String(noteAlloc2Id) }, body: { action: 'activate' } });
const normalReturn = await call(allocationApi, 'PATCH', {
  token: tokens[3], params: { id: String(noteAlloc2Id) },
  body: { action: 'return', memo: '이상 없음' }
});
test('이상 없음으로 반납하면 기존 주의 메모가 해결됨', () => {
  assertEqual(normalReturn.status, 200);
  assertEqual(normalReturn.data.note.status, 'resolved');
});
const deleteNote = await call(gameNoteApi, 'DELETE', { token: tokens[1], params: { id: String(noteId) } });
test('특이사항 삭제(해제)', () => {
  assertEqual(deleteNote.status, 200);
  assertEqual(deleteNote.data.notes.length, 0);
});

// --- 비활성 멤버는 매칭 후보·합계에서 빠짐
const newMemberGame = await call(gamesApi, 'POST', {
  token: tokens[1],
  body: { name: '테스트 새멤버게임', qty: 3, ownerId: newId }
});
const needForB = await call(needsApi, 'POST', { token: tokens[4], body: { gameId: newMemberGame.data.game.id, qty: 1, useDate: TODAY } });
test('새 멤버 보유 게임이 매칭 후보에 나옴', () => {
  assertEqual(newMemberGame.status, 201);
  const c = needForB.data.candidates.find(x => x.memberId === newId);
  assert(c && c.available >= 3, '새 멤버 여유 수량');
});
const deactivateFree = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { active: false } });
const needDetailAfter = await call(needApi, 'GET', { token: tokens[4], params: { id: String(needForB.data.need.id) } });
const newMemberGameList = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 새멤버게임') });
test('비활성화하면 매칭 후보에서 빠지고 합계에서도 제외', () => {
  assertEqual(deactivateFree.status, 200);
  assert(!needDetailAfter.data.need.candidates.some(x => x.memberId === newId), '후보 제외');
  assertEqual(newMemberGameList.data.games[0].qty[newId] >= 3, true);
});
await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { active: true } });

// --- 비활성 멤버가 빌려주는 중이면 비활성화 불가
const lendByNew = await call(needsApi, 'POST', { token: tokens[4], body: { gameId: 5, qty: 2, useDate: USE_W } });
const lendByNewAlloc = await call(allocateApi, 'POST', {
  token: tokens[4], params: { id: String(lendByNew.data.need.id) },
  body: { picks: [{ memberId: newId, qty: 1 }] }
});
test('새 멤버가 빌려주기로 한 대여 생성', () => assertEqual(lendByNewAlloc.status, 200));
const deactivateBusy = await call(memberApi, 'PATCH', { token: tokens[1], params: { id: String(newId) }, body: { active: false } });
test('빌려주는 중인 멤버는 비활성화 409', () => {
  assertEqual(deactivateBusy.status, 409);
  assertEqual(deactivateBusy.data.openAllocations > 0, true);
});

/* =====================================================================
   14. 전체 멤버 현황 · 선점자 · 신청 시각
   ===================================================================== */
console.log('\n[14] 전체 멤버 현황 · 선점자 · 신청 시각');

function kstStamp(iso) {
  const d = new Date(iso);
  const k = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const p = n => String(n).padStart(2, '0');
  return p(k.getUTCMonth() + 1) + '/' + p(k.getUTCDate()) + ' ' + p(k.getUTCHours()) + ':' + p(k.getUTCMinutes());
}
const STAMP_RE = /^\d{2}\/\d{2} \d{2}:\d{2}$/;

const BOARD_DATE = addDays(TODAY, 60);
const BOARD_DATE2 = addDays(TODAY, 61);

// A: 나 2 · 윤정연 2 — 내가 4개 신청 → 내 2 + 윤정연 2 = 채움
const boardGameA = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 현황게임A', qty: 2 } });
await call(holdingsApi, 'PUT', { token: tokens[2], params: { id: String(boardGameA.data.game.id) }, body: { qty: 2 } });
const boardGameAId = boardGameA.data.game.id;
const boardNeedA = await call(needsApi, 'POST', {
  token: tokens[1], body: { gameId: boardGameAId, qty: 4, useDate: BOARD_DATE, memo: '현황 테스트' }
});
const boardAllocA = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(boardNeedA.data.need.id) }, body: { auto: true }
});
// B: 나 1 — 3개 신청 → 부족 2
const boardGameB = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 현황게임B', qty: 1 } });
const boardNeedB = await call(needsApi, 'POST', {
  token: tokens[1], body: { gameId: boardGameB.data.game.id, qty: 3, useDate: BOARD_DATE }
});
// C: 윤정연도 한 건 (다른 멤버 그룹)
const boardGameC = await call(gamesApi, 'POST', { token: tokens[2], body: { name: '테스트 현황게임C', qty: 1 } });
const boardNeedC = await call(needsApi, 'POST', {
  token: tokens[2], body: { gameId: boardGameC.data.game.id, qty: 1, useDate: BOARD_DATE }
});
// D: 다른 날짜 1건
const boardGameD = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 현황게임D', qty: 1 } });
const boardNeedD = await call(needsApi, 'POST', {
  token: tokens[1], body: { gameId: boardGameD.data.game.id, qty: 1, useDate: BOARD_DATE2 }
});
test('현황 준비 — 채움 1건 · 부족 1건 · 다른 멤버 1건 · 다른 날짜 1건', () => {
  assertEqual(boardAllocA.status, 200);
  assertEqual(boardAllocA.data.need.status, 'matched');
  assertEqual(boardNeedB.data.need.status, 'open');
  assertEqual(boardNeedC.data.need.status, 'matched');
  assertEqual(boardNeedD.data.need.status, 'matched');
});

const board = await call(needsBoardApi, 'GET', {
  token: tokens[1], path: '/api/needs/board?from=' + BOARD_DATE + '&to=' + BOARD_DATE
});
test('전체 멤버 현황 — 기간 안의 신청을 멤버별로 묶어 반환', () => {
  assertEqual(board.status, 200);
  assert(board.data.members.length >= 5, '멤버 목록');
  assertEqual(board.data.totals.needs, 3);
  assertEqual(board.data.totals.qty, 8);
  assertEqual(board.data.totals.open, 1);
  assertEqual(board.data.totals.matched, 2);
  assertEqual(board.data.totals.shortage, 2);
  const me = board.data.members.find(m => m.memberId === 1);
  assertEqual(me.counts.needs, 2);
  assertEqual(me.counts.open, 1);
  assertEqual(me.shortage, 2);
  assertEqual(board.data.members.find(m => m.memberId === 2).counts.needs, 1, '윤정연 1건');
});
const boardNeedARow = board.data.members.find(m => m.memberId === 1).needs.find(n => n.id === boardNeedA.data.need.id);
test('멤버별 신청 — 내 보유·빌린 사람(원소유자)·부족·상태', () => {
  assert(boardNeedARow, 'A 신청이 현황에 있음');
  assertEqual(boardNeedARow.selfQty, 2);
  assertEqual(boardNeedARow.borrowedQty, 2);
  assertEqual(boardNeedARow.remaining, 0);
  assertEqual(boardNeedARow.status, 'matched');
  assertEqual(boardNeedARow.allocations.find(a => !a.isSelf).providerName, '윤정연', '원소유자 표시');
  assertEqual(boardNeedARow.allocations.find(a => !a.isSelf).dueDate, addDays(BOARD_DATE, 7));
});
const boardNeedA1Row = await sqlOne('SELECT created_at FROM needs WHERE id = ?', [boardNeedA.data.need.id]);
test('신청 시각을 한국 시간 MM/DD HH:MM 으로 반환', () => {
  assert(STAMP_RE.test(boardNeedARow.createdAtKst), boardNeedARow.createdAtKst);
  assertEqual(boardNeedARow.createdAtKst, kstStamp(boardNeedA1Row.created_at));
});

const boardMine = await call(needsBoardApi, 'GET', {
  token: tokens[1], path: '/api/needs/board?from=' + BOARD_DATE + '&to=' + BOARD_DATE + '&memberId=1'
});
test('멤버 필터 — 한 사람 신청만', () => {
  assertEqual(boardMine.data.totals.needs, 2);
  assert(boardMine.data.members.filter(m => m.counts.needs > 0).every(m => m.memberId === 1));
  assertEqual(boardMine.data.members.find(m => m.memberId === 1).counts.needs, boardMine.data.totals.needs);
});
const boardOpen = await call(needsBoardApi, 'GET', {
  token: tokens[1], path: '/api/needs/board?from=' + BOARD_DATE + '&to=' + BOARD_DATE + '&status=open'
});
test('상태 필터 — 부족한 신청만', () => {
  assertEqual(boardOpen.data.totals.needs, 1);
  assert(boardOpen.data.members.every(m => m.needs.every(n => n.status === 'open')));
  assertEqual(boardOpen.data.totals.matched, 0);
});
const boardD = await call(needsBoardApi, 'GET', {
  token: tokens[1], path: '/api/needs/board?from=' + BOARD_DATE2 + '&to=' + BOARD_DATE2
});
test('날짜 범위 — 그 날 신청만', () => {
  assertEqual(boardD.data.totals.needs, 1);
  assertEqual(boardD.data.members.find(m => m.memberId === 1).needs[0].gameName, '테스트 현황게임D');
});
const badRange = await call(needsBoardApi, 'GET', {
  token: tokens[1], path: '/api/needs/board?from=' + BOARD_DATE2 + '&to=' + BOARD_DATE
});
test('끝 날짜가 시작보다 앞서면 400', () => assertEqual(badRange.status, 400));

const CLAIM_DATE = addDays(TODAY, 200);
const CLAIM_DATE2 = addDays(TODAY, 220);

// 선점: 나 1 · 이민아 1 → 내가 2개 신청하면 내 1 + 이민아에게서 1
const claimGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 선점게임', qty: 1 } });
await call(holdingsApi, 'PUT', { token: tokens[3], params: { id: String(claimGame.data.game.id) }, body: { qty: 1 } });
const claimGameId = claimGame.data.game.id;
const claimNeed = await call(needsApi, 'POST', {
  token: tokens[1], body: { gameId: claimGameId, qty: 2, useDate: CLAIM_DATE }
});
const claimAlloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(claimNeed.data.need.id) }, body: { auto: true }
});
test('선점 준비 — 내가 2개(내 1 + 이민아 1) 가져감', () => {
  assertEqual(claimAlloc.status, 200);
  assertEqual(claimAlloc.data.need.status, 'matched');
});

const claimGames = await call(gamesApi, 'GET', {
  token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 선점게임') + '&date=' + CLAIM_DATE
});
const claimItem = claimGames.data.games.find(g => g.id === claimGameId);
test('보유 목록 — 선점한 사람과 수량·원소유자·신청 시각', () => {
  assertEqual(claimItem.claims.length, 2, JSON.stringify(claimItem.claims));
  const selfClaim = claimItem.claims.find(c => c.isSelf);
  const borrowedClaim = claimItem.claims.find(c => !c.isSelf);
  assertEqual(selfClaim.memberName, '강신미');
  assertEqual(selfClaim.qty, 1);
  assertEqual(borrowedClaim.memberName, '강신미');
  assertEqual(borrowedClaim.ownerName, '이민아');
  assertEqual(borrowedClaim.qty, 1);
  assert(STAMP_RE.test(selfClaim.createdAtKst), selfClaim.createdAtKst);
  assertEqual(claimItem.available[1], 0, '내 가용 0');
  assertEqual(claimItem.available[3], 0, '이민아 가용 0');
});

const claimDetail = await call(needApi, 'GET', { token: tokens[1], params: { id: String(claimNeed.data.need.id) } });
test('신청 상세 — 선점 현황과 신청 시각', () => {
  assertEqual(claimDetail.status, 200);
  assertEqual(claimDetail.data.need.claims.length, 2);
  assert(STAMP_RE.test(claimDetail.data.need.createdAtKst), claimDetail.data.need.createdAtKst);
});
const openClaimNeed = await call(needsApi, 'POST', {
  token: tokens[5], body: { gameId: claimGameId, qty: 1, useDate: CLAIM_DATE }
});
const openClaimDetail = await call(needApi, 'GET', { token: tokens[5], params: { id: String(openClaimNeed.data.need.id) } });
test('받을 사람 후보에 선점한 사람과 원소유자 표시', () => {
  assertEqual(openClaimNeed.data.shortage, 1, '여유가 없어 부족');
  const cand = openClaimDetail.data.need.candidates.find(c => c.memberId === 3);
  assert(cand, '이민아 후보');
  assertEqual(cand.available, 0);
  assertEqual(cand.claims.length, 1, '이민아 몫을 누가 가져갔는지');
  assertEqual(cand.claims[0].memberName, '강신미');
  assertEqual(cand.claims[0].ownerName, '이민아');
  assert(STAMP_RE.test(cand.claims[0].createdAtKst), cand.claims[0].createdAtKst);
});

// 다른 사람이 먼저 가져간 경우 (원소유자와 신청자가 다름)
const claimGame2 = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 선점게임2', qty: 2 } });
await call(holdingsApi, 'PUT', { token: tokens[2], params: { id: String(claimGame2.data.game.id) }, body: { qty: 1 } });
const claimGame2Id = claimGame2.data.game.id;
const claimNeed2 = await call(needsApi, 'POST', {
  token: tokens[2], body: { gameId: claimGame2Id, qty: 2, useDate: CLAIM_DATE2 }
});
await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(claimNeed2.data.need.id) }, body: { auto: true }
});
const claimGames2 = await call(gamesApi, 'GET', {
  token: tokens[4], path: '/api/games?q=' + encodeURIComponent('테스트 선점게임2') + '&date=' + CLAIM_DATE2
});
const claimItem2 = claimGames2.data.games.find(g => g.id === claimGame2Id);
test('다른 사람이 먼저 가져간 게임 — 신청자와 원소유자가 함께 표시', () => {
  const borrowed = claimItem2.claims.find(c => !c.isSelf);
  assertEqual(borrowed.memberName, '윤정연', '먼저 신청한 사람');
  assertEqual(borrowed.ownerName, '강신미', '원소유자');
  assertEqual(borrowed.qty, 1);
  assert(STAMP_RE.test(borrowed.createdAtKst), borrowed.createdAtKst);
});

const cancelDate = addDays(TODAY, 240);
const cancelGame = await call(gamesApi, 'POST', { token: tokens[4], body: { name: '테스트 현황취소', qty: 1 } });
const boardCancelNeed = await call(needsApi, 'POST', { token: tokens[4], body: { gameId: cancelGame.data.game.id, qty: 1, useDate: cancelDate } });
await call(needApi, 'DELETE', { token: tokens[4], params: { id: String(boardCancelNeed.data.need.id) } });
const boardCancelled = await call(needsBoardApi, 'GET', {
  token: tokens[5], path: '/api/needs/board?from=' + cancelDate + '&to=' + cancelDate
});
test('전체 현황 — 취소한 신청은 빠짐', () => {
  assertEqual(boardCancelled.status, 200);
  assertEqual(boardCancelled.data.totals.needs, 0);
});

/* =====================================================================
   16. 취소한 신청 '다시 신청'
   ===================================================================== */
console.log('\n[16] 취소한 신청 다시 신청');
const REPEAT_DATE = addDays(TODAY, 300);
const repeatGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 재신청게임', qty: 2 } });
const repeatGameId = repeatGame.data.game.id;
const repeatNeed = await call(needsApi, 'POST', {
  token: tokens[1], body: { gameId: repeatGameId, qty: 2, useDate: REPEAT_DATE, memo: '다시 신청 테스트' }
});
const repeatNeedId = repeatNeed.data.need.id;
const cancelledForRepeat = await call(needApi, 'DELETE', { token: tokens[1], params: { id: String(repeatNeedId) } });
test('다시 신청 준비 — 신청을 취소', () => {
  assertEqual(cancelledForRepeat.status, 200);
  assertEqual(repeatNeed.data.need.status, 'matched');
});

const repeat1 = await call(repeatApi, 'POST', { token: tokens[1], params: { id: String(repeatNeedId) } });
test('취소한 신청을 같은 게임·수량·날짜·메모로 다시 신청', () => {
  assertEqual(repeat1.status, 201);
  assertEqual(repeat1.data.repeatedFrom, repeatNeedId);
  const n = repeat1.data.need;
  assert(n.id !== repeatNeedId, '새 신청 번호');
  assertEqual(n.gameId, repeatGameId);
  assertEqual(n.qty, 2);
  assertEqual(n.useDate, REPEAT_DATE);
  assertEqual(n.memo, '다시 신청 테스트');
  assertEqual(n.status, 'matched');
  assertEqual(repeat1.data.selfUsed, 2, '본인 보유분 자동 차감');
  assertEqual(n.allocations.filter(a => a.isSelf).length, 1);
  assert(STAMP_RE.test(n.createdAtKst), n.createdAtKst);
});
const originalRepeatNeed = await sqlOne('SELECT status FROM needs WHERE id = ?', [repeatNeedId]);
const repeatCount = await sqlOne('SELECT COUNT(*) AS n FROM needs WHERE game_id = ?', [repeatGameId]);
test('원래 신청은 취소 상태로 남고 새 신청이 한 건 추가됨', () => {
  assertEqual(originalRepeatNeed.status, 'cancelled');
  assertEqual(Number(repeatCount.n), 2);
});

const repeatAgain = await call(repeatApi, 'POST', { token: tokens[1], params: { id: String(repeat1.data.need.id) } });
test('취소되지 않은 신청은 다시 신청 불가 (409)', () => {
  assertEqual(repeatAgain.status, 409);
  assertEqual(repeatAgain.data.code, 'not_cancelled');
});
const repeatOther = await call(repeatApi, 'POST', { token: tokens[2], params: { id: String(repeatNeedId) } });
test('남의 신청은 다시 신청 불가 (403)', () => assertEqual(repeatOther.status, 403));
const repeatMissing = await call(repeatApi, 'POST', { token: tokens[1], params: { id: '999999' } });
test('없는 신청은 404', () => assertEqual(repeatMissing.status, 404));

// 부족한 신청을 다시 신청하면 후보를 함께 돌려줍니다.
const shortRepeatGame = await call(gamesApi, 'POST', { token: tokens[3], body: { name: '테스트 재신청부족', qty: 1 } });
const shortFirst = await call(needsApi, 'POST', {
  token: tokens[3], body: { gameId: shortRepeatGame.data.game.id, qty: 3, useDate: REPEAT_DATE }
});
await call(needApi, 'DELETE', { token: tokens[3], params: { id: String(shortFirst.data.need.id) } });
const shortRepeat = await call(repeatApi, 'POST', { token: tokens[3], params: { id: String(shortFirst.data.need.id) } });
test('부족한 신청을 다시 신청하면 후보까지 반환', () => {
  assertEqual(shortRepeat.status, 201);
  assertEqual(shortRepeat.data.need.status, 'open');
  assertEqual(shortRepeat.data.selfUsed, 1, '본인 보유 1개 먼저 차감');
  assertEqual(shortRepeat.data.shortage, 2);
  assert(shortRepeat.data.candidates.length >= 1, '받을 사람 후보');
});

/* =====================================================================
   17. 부족 사유 · 수량 이동 내역
   ===================================================================== */
console.log('\n[17] 부족 사유 · 수량 이동 내역');
const REASON_DATE = addDays(TODAY, 320);

const reasonGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 부족사유', qty: 2 } });
await call(holdingsApi, 'PUT', { token: tokens[2], params: { id: String(reasonGame.data.game.id) }, body: { qty: 2 } });
const reasonGameId = reasonGame.data.game.id;
const reasonNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: reasonGameId, qty: 3, useDate: REASON_DATE } });
await call(allocateApi, 'POST', { token: tokens[1], params: { id: String(reasonNeed.data.need.id) }, body: { auto: true } });
const reasonDetail = await call(movesApi, 'GET', {
  token: tokens[3], params: { id: String(reasonGameId) }, path: '/api/games/' + reasonGameId + '/moves?date=' + REASON_DATE + '&qty=4'
});
test('부족 사유 — 선점된 수량 때문에 부족(보유는 충분)', () => {
  assertEqual(reasonDetail.status, 200);
  assertEqual(reasonDetail.data.totals.holding, 4, '전체 보유 4개');
  assertEqual(reasonDetail.data.totals.busy, 3, '3개 선점');
  assertEqual(reasonDetail.data.totals.available, 1);
  assertEqual(reasonDetail.data.mine.holding, 0);
  assertEqual(reasonDetail.data.shortage, 3);
  assertDeep(reasonDetail.data.reasons, ['claimed']);
  assertEqual(reasonDetail.data.owners.length >= 5, true);
  const owner1 = reasonDetail.data.owners.find(o => o.memberId === 1);
  assertEqual(owner1.holding, 2);
  assertEqual(owner1.busy, 2);
  assertEqual(owner1.available, 0);
  const claimed = reasonDetail.data.claims.filter(c => !c.isSelf);
  assert(claimed.length >= 1, '선점 내역');
  assertEqual(claimed[0].ownerName, '윤정연');
  assert(claimed[0].createdAtKst && STAMP_RE.test(claimed[0].createdAtKst), claimed[0].createdAtKst);
  assertEqual(claimed[0].state, 'reserved');
});
const reasonBoth = await call(movesApi, 'GET', {
  token: tokens[3], params: { id: String(reasonGameId) }, path: '/api/games/' + reasonGameId + '/moves?date=' + REASON_DATE + '&qty=6'
});
test('부족 사유 — 선점 + 원래 수량 부족을 함께 알려줌', () => {
  assertEqual(reasonBoth.data.totals.holding, 4);
  assertDeep(reasonBoth.data.reasons, ['claimed', 'holding']);
  assertEqual(reasonBoth.data.shortage, 5, '6개 중 다른 분 여유 1개');
});

const holdOnlyGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 부족사유2', qty: 1 } });
const holdOnlyDetail = await call(movesApi, 'GET', {
  token: tokens[3], params: { id: String(holdOnlyGame.data.game.id) },
  path: '/api/games/' + holdOnlyGame.data.game.id + '/moves?date=' + REASON_DATE + '&qty=3'
});
test('부족 사유 — 원래 보유 수량이 적어 부족', () => {
  assertEqual(holdOnlyDetail.data.totals.holding, 1);
  assertEqual(holdOnlyDetail.data.totals.busy, 0);
  assertEqual(holdOnlyDetail.data.claims.length, 0);
  assertDeep(holdOnlyDetail.data.reasons, ['holding']);
  assertEqual(holdOnlyDetail.data.shortage, 2);
});

const reasonMine = await call(movesApi, 'GET', {
  token: tokens[1], params: { id: String(reasonGameId) },
  path: '/api/games/' + reasonGameId + '/moves?date=' + addDays(REASON_DATE, 1) + '&qty=3'
});
test('내 기준 — 내 보유 2개 사용, 나머지는 다른 분 여유로 채움', () => {
  assertEqual(reasonMine.data.mine.holding, 2);
  assertEqual(reasonMine.data.mine.selfUsed, 2);
  assertEqual(reasonMine.data.othersAvailable, 1, '윤정연 2개 중 1개는 앞선 대여로 나가 있음');
  assertEqual(reasonMine.data.shortage, 0);
  assertDeep(reasonMine.data.reasons, []);
});

const ownerShort = await call(movesApi, 'GET', {
  token: tokens[1], params: { id: String(claimGameId) },
  path: '/api/games/' + claimGameId + '/moves?date=' + CLAIM_DATE + '&qty=2&ownerId=3'
});
test('고른 소유자 기준 부족 — 그분 몫이 이미 나가 있음', () => {
  assertEqual(ownerShort.status, 200);
  assert(ownerShort.data.owner, '고른 소유자 정보');
  assertEqual(ownerShort.data.owner.memberId, 3);
  assertEqual(ownerShort.data.owner.available, 0);
  assertEqual(ownerShort.data.ownerShortage, 2);
  assert(ownerShort.data.reasons.includes('claimed'));
  assert(ownerShort.data.reasons.includes('owner'));
});

const moveMissing = await call(movesApi, 'GET', { token: tokens[1], params: { id: '999999' }, path: '/api/games/999999/moves' });
test('없는 게임의 이동 내역은 404', () => assertEqual(moveMissing.status, 404));

/* =====================================================================
   18. 이번 주 대여·반납 — 반납 완료 · 돌려받았음
   ===================================================================== */
console.log('\n[18] 이번 주 대여·반납 처리');
const WEEK_MONDAY = mondayOf(TODAY);
const WEEK_SUNDAY = addDays(WEEK_MONDAY, 6);

const weekGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 주간반납', qty: 1 } });
const weekNeed = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: weekGame.data.game.id, qty: 1, useDate: TODAY } });
const weekNeedAlloc = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(weekNeed.data.need.id) },
  body: { picks: [{ memberId: 1, qty: 1 }], dueDate: WEEK_SUNDAY }
});
const weekAllocId = weekNeedAlloc.data.need.allocations.find(a => a.providerId === 1 && !a.isSelf).id;
test('이번 주 안에 반납할 대여 준비 (윤정연 ← 강신미)', () => {
  assertEqual(weekNeedAlloc.status, 200);
  assert(weekAllocId > 0, '배정 번호');
});

const weekGiveView = await call(weekApi, 'GET', { token: tokens[2], path: '/api/week?date=' + TODAY });
const giveItems = weekGiveView.data.returnToGive.flatMap(g => g.items);
const giveItem = giveItems.find(i => i.allocationId === weekAllocId);
test('내가 반납할 게임 — 배정 번호와 반납 예정일', () => {
  assert(giveItem, '반납 목록에 있어야 함');
  assertEqual(giveItem.gameName, '테스트 주간반납');
  assertEqual(giveItem.dueDate, WEEK_SUNDAY);
  assertEqual(giveItem.allocationId, weekAllocId, '반납 완료 버튼이 쓸 배정 번호');
});
const weekGetView = await call(weekApi, 'GET', { token: tokens[1], path: '/api/week?date=' + TODAY });
const getItem = weekGetView.data.returnToGet.flatMap(g => g.items).find(i => i.allocationId === weekAllocId);
test('돌려받을 게임 — 소유자 화면에도 같은 배정 번호', () => {
  assert(getItem, '돌려받을 목록에 있어야 함');
  assertEqual(getItem.allocationId, weekAllocId);
  assertEqual(getItem.targetName, '윤정연');
});

const weekReturned = await call(allocationApi, 'PATCH', {
  token: tokens[2], params: { id: String(weekAllocId) },
  body: { action: 'return', memo: '이상 없음' }
});
test('반납 완료 — 상태 returned, 반납일 기록', () => {
  assertEqual(weekReturned.status, 200);
  assertEqual(weekReturned.data.allocation.state, 'returned');
  assertEqual(weekReturned.data.allocation.returned_at, TODAY);
});
const weekGiveAfter = await call(weekApi, 'GET', { token: tokens[2], path: '/api/week?date=' + TODAY });
const weekGetAfter = await call(weekApi, 'GET', { token: tokens[1], path: '/api/week?date=' + TODAY });
test('반납 뒤 주간 목록에서 빠짐 (양쪽 화면)', () => {
  const stillGive = weekGiveAfter.data.returnToGive.flatMap(g => g.items).some(i => i.allocationId === weekAllocId);
  const stillGet = weekGetAfter.data.returnToGet.flatMap(g => g.items).some(i => i.allocationId === weekAllocId);
  assertEqual(stillGive, false);
  assertEqual(stillGet, false);
});
const weekGameAfter = await call(gamesApi, 'GET', {
  token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 주간반납') + '&date=' + WEEK_SUNDAY
});
test('반납 즉시 가용 수량 복구', () => {
  const g = weekGameAfter.data.games.find(x => x.id === weekGame.data.game.id);
  assertEqual(g.available[1], 1);
});

test('주간 API — 주 시작(월요일)·끝(일요일)을 함께 반환(시점 배지용)', () => {
  assertEqual(weekGiveAfter.data.weekStart, WEEK_MONDAY);
  assertEqual(weekGiveAfter.data.weekEnd, WEEK_SUNDAY);
});

/* =====================================================================
   19. 화면 파일 — 제작자 푸터
   ===================================================================== */
console.log('\n[19] 화면 파일 · 제작자 푸터');
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const creditLine = 'Produced by 정헌수 (Tony Jesus Jung) in 2026 · 7underbar@gmail.com';
const appJs = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const appCss = fs.readFileSync(new URL('../public/app.css', import.meta.url), 'utf8');
test('탭 순서 — 필요 신청 · 매칭이 첫 탭, 관리자 탭은 관리자 모드에서만', () => {
  const tabbar = indexHtml.slice(indexHtml.indexOf('id="tabbar"'), indexHtml.indexOf('</nav>'));
  const tabs = [...tabbar.matchAll(/data-tab="([a-z]+)"/g)].map(m => m[1]);
  assertDeep(tabs, ['holds', 'week', 'rentals', 'history', 'settings', 'admin']);
  const labels = [...tabbar.matchAll(/<span class="lbl-long">([^<]+)<\/span>/g)].map(m => m[1]);
  assertDeep(labels, ['필요 신청 · 매칭', '이번 주 대여·반납', '내 대여 관리', '이력', '설정', '🛡️ 관리자']);
  const shorts = [...tabbar.matchAll(/<span class="lbl-short">([^<]+)<\/span>/g)].map(m => m[1]);
  assertDeep(shorts, ['필요 신청', '대여·반납', '내 대여', '이력', '설정', '🛡️']);
  assertEqual(tabs.length, 6, '상단 탭 6개(관리자 탭 포함)');
  assert(indexHtml.includes('id="adminTab" class="tab tab-admin hidden"'), '관리자 탭은 기본 숨김');
  assert(!tabbar.includes('data-tab="needs"'), '별도 필요 신청 탭 없음');
  assert(!tabbar.includes('전체 보유 현황<'), '보유 현황은 상단 탭이 아니라 1번 탭 안');
  assert(appJs.includes("tab: 'holds'"), '기본 탭은 1번 탭(보유 현황 표)');
  assert(appJs.includes("replace('#', '') || 'holds'"), '첫 화면 기본값');
});
test('1번 탭 다시 누르면 기본 보유 표로 복귀', () => {
  assert(appJs.includes("state.holdsView = (tab === 'holds' && sub === 'needs') ? 'needs' : 'table';"), '탭 선택 시 표로 초기화');
  assert(appJs.includes("if (action === 'tab') { closeModal(); setTab(el.dataset.tab); return; }"), '상단 탭 = setTab');
  assert(appJs.includes("if (state.holdsView === 'board') return renderHoldsBoard(main);"), '전체 멤버 현황은 1번 탭 안');
});
test('전체 보유 현황 안 필요 신청 · 매칭 연결', () => {
  assert(appJs.includes("if (tab === 'needs') { sub = 'needs'; tab = 'holds'; }"), '#needs 해시 → 보유 현황');
  assert(appJs.includes('function renderHoldsNeeds(main)'), '보유 현황 안 필요 신청 보기');
  assert(appJs.includes("if (state.holdsView === 'needs') return renderHoldsNeeds(main);"), '보유 현황 하위 보기 라우팅');
  assert(appJs.includes('data-action="holds-table">← 보유 게임 표 보기'), '표로 돌아가기 버튼');
  assert(appJs.includes('function showHoldsView(view)'), '하위 보기 전환');
  assert(appJs.includes("'#needs' : '#holds'"), '#needs 해시 유지');
  assert(appJs.includes('새 필요 신청'), '새 필요 신청 카드');
  assert(appJs.includes('내 신청 현황'), '내 신청 현황 카드');
});
test('보유 표 선점/내 사용 구분 — 보는 사람 기준', () => {
  assert(appJs.includes('filter(c => c.isSelf && c.memberId === meId)'), '내 사용은 내 것만');
  assert(appJs.includes('function otherClaimHtml(item)'), '다른 사람 선점 줄');
  assert(appJs.includes("선점: ' + claimText(others)"), '선점 라벨');
  assert(appJs.includes('c.memberId !== meId && c.isSelf'), '남의 본인 사용만 선점으로');
});
test('사용 이력 — 기존 시트(회색) vs 11/30~ 사이트 신규(파랑) 구분과 범례', () => {
  assert(appJs.includes("hchip ' + (it.origin === 'site' ? 'site' : 'sheet')"), '주별 칩 색 구분');
  assert(appJs.includes('기존 시트 기록'), '범례 — 기존 시트');
  assert(appJs.includes('11/30~ 사이트 신규 기록'), '범례 — 11/30~ 사이트 신규');
  assert(appJs.includes('hchip-legend'), '범례 위치');
  assert(appCss.includes('.hchip.site { background: #e8f0fe; border-color: #c6dafc; color: #1a73e8; }'), '사이트 칩 파란색');
  assert(appCss.includes('.hchip.sheet'), '시트 칩 중립(회색)색');
});
test('내 대여 관리 — 상태는 인라인 선택기(대여 요청·대여 중·반납 완료)', () => {
  assert(appJs.includes('function allocStateSelectHtml(a)'), '상태 선택기');
  assert(appJs.includes('data-alloc-state="\' + a.id +'), '선택기 연결');
  assert(appJs.includes('allocStateSelectHtml(a)'), '표에서 선택기 사용');
  assert(!appJs.includes('data-label=\"반납했어요\">반납했어요'), '중복 반납 버튼 없음');
  const rentalRows = appJs.slice(appJs.indexOf('function rentalsRows'), appJs.indexOf('async function loadRentals'));
  assert(!rentalRows.includes('alloc-activate'), '받았어요 버튼 제거');
  assert(!rentalRows.includes('data-action="alloc-return"'), '반납했어요 버튼 제거');
  assert(rentalRows.includes('alloc-extend'), '연장은 유지');
  assert(rentalRows.includes('alloc-cancel'), '취소는 유지');
  assert(rentalRows.includes('state-time'), '변경 시각 표시');
});
test('내 신청 카드 — 삭제는 확인창 없이 즉시', () => {
  assert(appJs.includes('data-action="delete-need"'), '삭제 버튼');
  assert(appJs.includes("needs/' + el.dataset.id + '?purge=1'"), 'purge 삭제 호출');
  const branch = appJs.slice(appJs.indexOf("if (action === 'delete-need')"), appJs.indexOf("if (action === 'cancel-need')"));
  assert(!branch.includes('confirm('), 'confirm 없이 즉시 삭제');
  assert(branch.includes("toast('삭제했습니다.', 'success')"), '삭제 토스트');
  assert(branch.includes('reloadNeedsViews(); await refreshAfterLoanChange();'), '목록 즉시 갱신');
});
test('보유 게임 화면 제목 — 전체 보유 게임 현황 (추가 가능)', () => {
  assert(appJs.includes("'전체 보유 게임 현황 (추가 가능)'"), '1번 탭 기본 화면 제목');
  assert(indexHtml.includes('필요 신청 · 매칭'), '상단 1번 탭 이름');
});
test('입장 화면 기본 코드 안내 문구는 없음', () => {
  assert(!indexHtml.includes('처음에는'), '기본 코드 안내 제거');
  assert(!indexHtml.includes('입장 후 설정에서 바꿀 수 있어요'), '안내 문구 제거');
});
test('입장·본인 선택·본 화면 모두에 제작자 푸터', () => {
  const count = indexHtml.split(creditLine).length - 1;
  assertEqual(count, 3, '푸터 문구 3곳');
  assert(indexHtml.includes('class="credit"'), '입장/멤버 화면 푸터');
  assert(indexHtml.includes('class="credit app-credit"'), '본 화면 고정 푸터');
});

test('app.js 문법 오류 없음 (브라우저에서 바로 실행 가능)', () => {
  new Function(appJs);
});

test('상단 헤더 — 로그아웃 버튼 (모든 화면 · 모바일 포함)', () => {
  const header = indexHtml.slice(indexHtml.indexOf('<header class="topbar">'), indexHtml.indexOf('</header>'));
  const right = header.slice(header.indexOf('class="topbar-right"'));
  assert(right.includes('id="logoutButton"'), '헤더 우측 로그아웃 버튼');
  assert(right.indexOf('id="logoutButton"') > right.indexOf('id="meButton"'), '사용자 전환 버튼 옆');
  assert(header.includes('data-action="logout"'), '로그아웃 동작');
  assert(indexHtml.split('id="logoutButton"').length - 1 === 1, '입장 화면에는 없음 — 헤더에만');
  assert(appJs.includes('function logout(silent)'), '로그아웃 함수');
  assert(appJs.includes("localStorage.removeItem('fg.token')"), '토큰 삭제');
  assert(appJs.includes("if (input) { input.value = ''; input.focus(); }"), '입장 코드 입력값 초기화');
  assert(appJs.includes("const err = $('#loginError');"), '오류 문구 초기화');
  assert(appJs.includes("showLogin();\n}"), '첫 입장 화면으로 복귀');
  assert(appJs.includes("if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);"), '로그아웃 시 URL 해시 제거');
  assert(appCss.includes('.logout-btn'), '로그아웃 스타일');
  assert(appCss.includes('.logout-btn { height: 36px; padding: 0 8px; font-size: 13px; }'), '모바일 컴팩트 배치');
  assert(indexHtml.includes('<span class="lbl-short">나가기</span>'), '모바일 나가기 라벨');
});

test('보유 현황 상단 — 필요 신청 · 매칭 · 전체 멤버 신청 현황 · + 게임 추가', () => {
  const a = appJs.indexOf('data-action="holds-needs"');
  const b = appJs.indexOf('data-action="holds-board"');
  const c = appJs.indexOf('data-action="add-game">＋ 게임 추가');
  assert(appJs.includes('class="btn filled" data-action="holds-needs">필요 신청 · 매칭'), '강조된 필요 신청 · 매칭 버튼');
  assert(appCss.includes('.btn.filled { background: var(--blue); border-color: var(--blue); color: #fff;'), '파란 primary 스타일');
  assert(appJs.includes('data-action="holds-needs">필요 신청 · 매칭</button>'), '버튼 이름');
  assert(b > a, '전체 멤버 신청 현황이 두 번째');
  assert(c > b, '+ 게임 추가가 세 번째');
  assert(appJs.includes('보유 게임 표 보기'), '보유 표 보기 토글');
  assert(!appJs.includes('data-action="needs-view"'), '필요 신청 화면의 전환 버튼 제거');
  assert(!appJs.includes('data-action="holds-needs">내 신청<'), '예전 내 신청 라벨 없음');
  assert(appJs.includes('👥 전체 멤버 신청·매칭 현황'), '현황 화면 제목');
  assert(appJs.includes('function boardVisible()'), '보유 현황 안 현황 보기');
});

test('새 게임 추가 모달 — 게임 이름 · 소유자 이름 · 보유 수량', () => {
  assert(appJs.includes('for="agName">게임 이름'), '게임 이름 라벨');
  assert(appJs.includes('for="agOwner">소유자 이름'), '소유자 이름 라벨');
  assert(appJs.includes('for="agQty">보유 수량'), '보유 수량 라벨');
  assert(appJs.includes('id="agOwner"'), '소유자 선택');
  assert(appJs.includes('ownerId: ownerSelect'), 'ownerId 전송');
  assert(appJs.includes('목록에서 소유자 수량을 고쳐 주세요'), '안내 문구');
  assert(!appJs.includes('for="agName">이름<'), '예전 이름 라벨 없음');
});

test('텍스트로 일괄 등록 제거 — ＋ 게임 추가만', () => {
  assert(!appJs.includes('일괄 등록'), '프런트에 일괄 등록 없음');
  assert(!indexHtml.includes('일괄'), '화면에 일괄 등록 버튼 없음');
  assert(appJs.includes('＋ 게임 추가'), '게임 추가 버튼');
  assert(!fs.existsSync(new URL('../functions/api/holdings/bulk.js', import.meta.url)), 'bulk API 삭제');
  assert(!fs.existsSync(new URL('../functions/_lib/bulk.js', import.meta.url)), 'bulk 파서 삭제');
});

test('보유 목록에 추가 일시·최초 소유자 표시', () => {
  assert(appJs.includes('addedAtKst'), '추가 시각');
  assert(appJs.includes("'추가: '"), '추가: 라벨');
  assert(appJs.includes('최초 소유자'), '최초 소유자 표시');
  assert(appJs.includes('whereaboutsHtml(item)'), '현 위치 줄');
  assert(appJs.includes('📍 현 위치:'), '현 위치 문구');
  assert(appJs.includes('📍 대여 요청:'), '대여 요청 문구');
  assert(appCss.includes('.where-line'), '현 위치 스타일');
  assert(appJs.includes('id="addedOnly"'), '새로 추가만 필터');
  assert(appJs.includes("params.set('origin', 'user')"), 'origin=user 필터');
});

test('내 대여 관리 — 상단 탭·화면 제목', () => {
  assert(indexHtml.includes('<span class="lbl-long">내 대여 관리</span><span class="lbl-short">내 대여</span>'), '상단 탭 이름');
  assert(appJs.includes("rentals: ['내 대여 관리',"), '화면 제목');
  assert(!appJs.includes("rentals: ['대여 관리',"), '예전 제목 없음');
  assert(!indexHtml.includes('>대여 관리<'), '예전 탭 이름 없음');
});

test('이번 주 대여 및 반납 — 탭·카드 이름', () => {
  assert(indexHtml.includes('이번 주 대여·반납'), '상단 탭');
  assert(appJs.includes("'이번 주 대여 및 반납'"), '페이지 제목');
  for (const title of ['대여해 줄 게임', '대여받을 게임', '반납할 게임', '돌려받을 게임']) {
    assert(appJs.includes("'" + title + "'"), title + ' 카드');
  }
  assert(!indexHtml.includes('이번 주 모임'), '예전 탭 이름 없음');
  assert(!appJs.includes("'내가 줄 게임'"), '예전 카드 이름 없음');
  assert(!appJs.includes("'내가 받을 게임'"), '예전 카드 이름 없음');
  assert(!appJs.includes("'내가 반납할 게임'"), '예전 카드 이름 없음');
});

test('카드 배지 — 사용할 예정(파랑) · 사용 완료(초록)', () => {
  assert(appJs.includes("'사용할 예정'"), '사용할 예정');
  assert(appJs.includes("'사용 완료'"), '사용 완료');
  assert(appJs.includes('weekUseBadge(isReturn)'), '반납 카드는 사용 완료');
  assert(appJs.includes('weekUseBadge(false)'), '나머지 카드는 사용할 예정');
  assert(!appJs.includes("text = '다음 주'"), '예전 다음 주 배지 없음');
  assert(appCss.includes('.week-stamp.week-plan'), '사용할 예정 색');
  assert(appCss.includes('.week-stamp.week-done'), '사용 완료 색');
});

test('주차 버튼 — 이전/다음 주 대신 월 선택 + 월요일 주차', () => {
  assert(!appJs.includes('data-dir="-7"'), '이전 주 버튼 제거');
  assert(!appJs.includes('이전 주<'), '이전 주 라벨 제거');
  assert(appJs.includes("pick: 'week-pick'"), '대여·반납 주차 선택');
  assert(appJs.includes("nav: 'week-month'"), '월 이동');
  assert(appJs.includes("pick: 'need-pick'"), '사용 날짜 주차 선택');
  assert(appJs.includes("pick: 'board-week'"), '전체 현황 주차 선택');
  assert(appJs.includes('id="needWeekPicks"'), '신청 폼 주차 버튼');
  assert(appJs.includes('id="boardWeekPicks"'), '현황 주차 버튼');
  assert(appJs.includes('function mondaysOfMonth'), '월요일 계산');
});

/* 주차 계산 도우미는 app.js 안에 그대로 두고, 그 부분만 떼어 진짜로 실행해 봅니다. */
const weekChunk = appJs.slice(appJs.indexOf('function monthKeyOf'), appJs.indexOf('function esc('));
const weekHelpers = new Function(weekChunk + '; return { mondaysOfMonth, shiftMonth, monthLabel, weekChipLabel };')();
test('이번 주 카드 — 상태 변경 버튼 없이 4색 상태 배지만', () => {
  assert(!appJs.includes('data-label="전달 완료"'), '전달 완료 버튼 없음');
  assert(!appJs.includes('data-label="수령 완료"'), '수령 완료 버튼 없음');
  assert(!appJs.includes('data-action="week-return"'), '반납·돌려받음 버튼 없음');
  assert(!appJs.includes('data-action="week-activate"'), '주간 카드 상태 변경 버튼 없음');
  const card = appJs.slice(appJs.indexOf('function weekCard('), appJs.indexOf('function mondayOf('));
  assert(card.includes('badge(i.state)'), '상태 배지');
  assert(card.includes('i.changedKst'), '변경 시각');
  assert(!card.includes('data-action="week-'), '주간 카드에 상태 버튼 없음');
});

test('월별 월요일 주차 — 2026년 12월은 12/7 · 14 · 21 · 28', () => {
  assertDeep(weekHelpers.mondaysOfMonth('2026-12'), ['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
  assertDeep(weekHelpers.mondaysOfMonth('2026-11'), ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  assertEqual(weekHelpers.monthLabel('2026-12'), '2026년 12월');
  assertEqual(weekHelpers.shiftMonth('2026-12', 1), '2027-01');
  assertEqual(weekHelpers.shiftMonth('2026-01', -1), '2025-12');
  assert(weekHelpers.weekChipLabel('2026-12-07', 0).includes('12월 1주'), '1주 라벨');
  assert(weekHelpers.weekChipLabel('2026-12-07', 0).includes('12/7'), '12/7 표기');
});

/* =====================================================================
   20. 새 게임 추가 — 소유자 지정 · 추가 일시
   ===================================================================== */
console.log('\n[20] 새 게임 추가 — 소유자 지정 · 추가 일시');
const ownerGame = await call(gamesApi, 'POST', {
  token: tokens[1],
  body: { name: '테스트 소유자지정', category: '수학', subcategory: '수연산', qty: 3, ownerId: 3 }
});
test('소유자(이민아) 지정 추가 — 그 사람 보유 3개', () => {
  assertEqual(ownerGame.status, 201);
  assertEqual(ownerGame.data.owner.id, 3);
  assertEqual(ownerGame.data.owner.name, '이민아');
  assertEqual(ownerGame.data.game.ownerId, 3);
  assertEqual(ownerGame.data.game.qty, 3);
});
const ownerGameRow = await sqlOne(
  'SELECT g.origin, g.created_by, g.created_at, h.member_id, h.qty, h.added_at, h.added_by ' +
  'FROM games g JOIN holdings h ON h.game_id = g.id WHERE g.name = ?', ['테스트 소유자지정']
);
test('DB — 지정 소유자에게 저장 · origin=user · added_at 기록', () => {
  assertEqual(Number(ownerGameRow.member_id), 3, '소유자');
  assertEqual(Number(ownerGameRow.qty), 3, '수량');
  assertEqual(ownerGameRow.origin, 'user', 'origin');
  assertEqual(Number(ownerGameRow.added_by), 1, '등록한 사람');
  assert(ownerGameRow.added_at, 'added_at');
});
const ownerSearch = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 소유자지정') });
test('목록 — 추가 일시(MM/DD HH:MM)와 최초 소유자', () => {
  const it = ownerSearch.data.games[0];
  assert(it, '검색 결과');
  assertEqual(it.origin, 'user');
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(it.addedAtKst), 'KST 추가 일시: ' + it.addedAtKst);
  assertEqual(it.firstOwnerName, '이민아');
  assertEqual(it.qty[3], 3);
  assertEqual(it.qty[1], 0);
});

const defaultOwnerGame = await call(gamesApi, 'POST', { token: tokens[2], body: { name: '테스트 기본소유자', qty: 2 } });
test('소유자를 안 고르면 지금 본인 보유로 저장', () => {
  assertEqual(defaultOwnerGame.status, 201);
  assertEqual(defaultOwnerGame.data.owner.name, '윤정연');
  assertEqual(defaultOwnerGame.data.game.ownerId, 2);
});
const badOwner = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 없는소유자', qty: 1, ownerId: 9999 } });
test('없는 소유자를 고르면 400 (invalid_owner)', () => {
  assertEqual(badOwner.status, 400);
  assertEqual(badOwner.data.code, 'invalid_owner');
});

const seedOrigin = await sqlOne("SELECT origin, created_by FROM games WHERE name = '개구리 뒤집기'");
test('시트에서 들어온 603종은 origin=seed 로 구분', () => {
  assertEqual(seedOrigin.origin, 'seed');
  assertEqual(seedOrigin.created_by, null);
});
const onlyNew = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?origin=user&limit=200' });
test('새로 추가만 — 추가한 게임만 최신순', () => {
  assert(onlyNew.data.total >= 2, '추가한 게임 수');
  assert(onlyNew.data.games.every(g => g.origin === 'user'), '전부 origin=user');
  assertEqual(onlyNew.data.games[0].name, '테스트 기본소유자');
});

const holdBefore = await sqlOne(
  'SELECT added_at FROM holdings WHERE game_id = ? AND member_id = 3', [ownerGame.data.game.id]
);
await call(holdingsApi, 'PUT', { token: tokens[3], params: { id: String(ownerGame.data.game.id) }, body: { qty: 5 } });
const holdAfter = await sqlOne(
  'SELECT qty, added_at FROM holdings WHERE game_id = ? AND member_id = 3', [ownerGame.data.game.id]
);
test('수량을 고쳐도 처음 추가 시각은 유지', () => {
  assertEqual(Number(holdAfter.qty), 5);
  assertEqual(holdAfter.added_at, holdBefore.added_at);
});

/* --- 예전 스키마(이미 운영 중인 D1) 자동 마이그레이션 */
const legacy = createMockD1();
legacy.exec('CREATE TABLE members (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, short_name TEXT, color TEXT, sort INTEGER NOT NULL DEFAULT 0);');
legacy.exec("INSERT INTO members (id, name, short_name, color, sort) VALUES (1, '강신미', '신미', '#e4572e', 1)");
legacy.exec('CREATE TABLE games (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, category TEXT, subcategory TEXT, kind TEXT NOT NULL DEFAULT \'game\', created_by INTEGER, created_at TEXT);');
legacy.exec("INSERT INTO games (id, name, created_by, created_at) VALUES (1, '옛 시트게임', NULL, '2026-11-01T00:00:00.000Z')");
legacy.exec("INSERT INTO games (id, name, created_by, created_at) VALUES (2, '옛 추가게임', 1, '2026-11-02T00:00:00.000Z')");
legacy.exec('CREATE TABLE holdings (game_id INTEGER NOT NULL, member_id INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 0, updated_at TEXT, PRIMARY KEY (game_id, member_id));');
legacy.exec("INSERT INTO holdings (game_id, member_id, qty, updated_at) VALUES (1, 1, 2, '2026-11-01T00:00:00.000Z')");
await openDb({ DB: legacy });
const legacyGameCols = (await legacy.prepare('PRAGMA table_info(games)').all()).results.map(r => r.name);
const legacyHoldCols = (await legacy.prepare('PRAGMA table_info(holdings)').all()).results.map(r => r.name);
const legacyOrigins = (await legacy.prepare('SELECT name, origin FROM games ORDER BY id').all()).results;
const legacyHold = (await legacy.prepare('SELECT added_at FROM holdings WHERE game_id = 1').all()).results[0];
test('예전 D1 스키마에 origin · added_at · added_by 자동 추가', () => {
  assert(legacyGameCols.includes('origin'), 'games.origin');
  assert(legacyHoldCols.includes('added_at'), 'holdings.added_at');
  assert(legacyHoldCols.includes('added_by'), 'holdings.added_by');
  assertEqual(legacyOrigins[0].origin, 'seed', '시트 게임');
  assertEqual(legacyOrigins[1].origin, 'user', '사용자 추가 게임');
  assertEqual(legacyHold.added_at, '2026-11-01T00:00:00.000Z', '기존 보유 줄 시각 보정');
});

/* =====================================================================
   21. 주간 카드 — 전달 완료 · 수령 완료
   ===================================================================== */
console.log('\n[21] 주간 카드 — 전달 완료 · 수령 완료');
const handoverGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 전달게임', qty: 2 } });
const handoverNeed = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: handoverGame.data.game.id, qty: 1, useDate: TODAY } });
await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(handoverNeed.data.need.id) }, body: { picks: [{ memberId: 1, qty: 1 }] }
});
const handoverAlloc = await sqlOne('SELECT id, state FROM allocations WHERE need_id = ? AND provider_member_id = 1', [handoverNeed.data.need.id]);
const weekGiveBefore = await call(weekApi, 'GET', { token: tokens[1] });
const weekRecvBefore = await call(weekApi, 'GET', { token: tokens[2] });
const giveBeforeItem = weekGiveBefore.data.giving.flatMap(g => g.items).find(i => i.gameId === handoverGame.data.game.id);
const recvBeforeItem = weekRecvBefore.data.receiving.flatMap(g => g.items).find(i => i.gameId === handoverGame.data.game.id);
test('주고받을 게임 — 아직 전달 전(reserved) 상태로 보임', () => {
  assert(giveBeforeItem, '대여해 줄 게임');
  assert(recvBeforeItem, '대여받을 게임');
  assertEqual(giveBeforeItem.state, 'reserved');
  assertEqual(recvBeforeItem.state, 'reserved');
  assertEqual(giveBeforeItem.allocationId, Number(handoverAlloc.id));
});

const wrongMemberActivate = await call(allocationApi, 'PATCH', { token: tokens[3], params: { id: String(handoverAlloc.id) }, body: { action: 'activate' } });
test('관계없는 멤버는 전달 완료 불가 (403)', () => assertEqual(wrongMemberActivate.status, 403));

const activated = await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(handoverAlloc.id) }, body: { action: 'activate' } });
test('전달 완료 → 대여 요청에서 대여 중으로', () => {
  assertEqual(activated.status, 200);
  assertEqual(activated.data.allocation.state, 'active');
});
const handGiveAfter = await call(weekApi, 'GET', { token: tokens[1] });
const handRecvAfter = await call(weekApi, 'GET', { token: tokens[2] });
const giveAfterItem = handGiveAfter.data.giving.flatMap(g => g.items).find(i => i.gameId === handoverGame.data.game.id);
const recvAfterItem = handRecvAfter.data.receiving.flatMap(g => g.items).find(i => i.gameId === handoverGame.data.game.id);
test('대여해 줄 게임 — 전달됨(active) · 대여받을 게임 — 수령됨(active)', () => {
  assertEqual(giveAfterItem.state, 'active');
  assertEqual(recvAfterItem.state, 'active');
});

/* =====================================================================
   22. 전체 보유 현황 — 현 위치 표시
   ===================================================================== */
console.log('\n[22] 전체 보유 현황 — 현 위치 표시');
const whereSearch = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 전달게임') });
const whereItem = whereSearch.data.games[0];
test('현 위치 — 대여 중인 사람 · 소유자 · 수량 · 일시 · 반납일', () => {
  const w = (whereItem.whereabouts || [])[0];
  assert(w, 'whereabouts');
  assertEqual(w.state, 'active');
  assertEqual(w.holderName, '윤정연');
  assertEqual(w.ownerName, '강신미');
  assertEqual(w.qty, 1);
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(w.whenKst), 'KST 일시: ' + w.whenKst);
});

// 아직 전달 전인 대여 요청도 위치에 보입니다.
const whereNeed = await call(needsApi, 'POST', { token: tokens[3], body: { gameId: handoverGame.data.game.id, qty: 1, useDate: TODAY } });
await call(allocateApi, 'POST', {
  token: tokens[3], params: { id: String(whereNeed.data.need.id) }, body: { picks: [{ memberId: 1, qty: 1 }] }
});
const whereSearch2 = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 전달게임') });
const whereList = whereSearch2.data.games[0].whereabouts || [];
test('현 위치 — 대여 중 다음에 대여 요청(예약)도 함께', () => {
  assertEqual(whereList.length, 2);
  assertEqual(whereList[0].state, 'active');
  assertEqual(whereList[1].state, 'reserved');
  assertEqual(whereList[1].holderName, '이민아');
  assertEqual(whereList[1].useDate, TODAY);
});

// 내가 내 보유분을 쓰는 건도 타인 대여와 같은 3단계로 현 위치에 나옵니다.
const selfGame22 = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 본인사용위치', qty: 1 } });
const selfNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: selfGame22.data.game.id, qty: 1, useDate: TODAY } });
const selfAlloc22 = (selfNeed.data.need.allocations || []).find(a => a.isSelf);
test('내 보유분 사용 신청 접수 — 본인 배정도 대여 요청으로 시작', () => {
  assertEqual(selfNeed.status, 201);
  assertEqual(selfNeed.data.selfUsed, 1);
  assert(selfAlloc22, '본인 배정');
  assertEqual(selfAlloc22.state, 'reserved');
  assertEqual(selfAlloc22.ownerName, '강신미');
});
const whereSearch3 = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 본인사용위치') });
const whereList3 = whereSearch3.data.games[0].whereabouts || [];
test('현 위치에 본인↔본인 건도 같은 줄로 (소유 → 내 보유 사용)', () => {
  assertEqual(whereList3.length, 1, '현 위치 한 줄');
  assertEqual(whereList3[0].isSelf, true, 'isSelf');
  assertEqual(whereList3[0].state, 'reserved', '대여 요청으로 시작');
  assertEqual(whereList3[0].holderId, whereList3[0].ownerId, '소유자 = 사용자');
  assertEqual(whereList3[0].holderName, '강신미');
  assertEqual(whereList3[0].qty, 1);
});

/* =====================================================================
   23. 📦 현재 대여 중 N건 — 현황 탭 버튼 · 누구에게서 누구에게
   ===================================================================== */
console.log('\n[23] 📦 현재 대여 중 현황 탭 버튼');

// 지금 DB에 실제로 나가 있는 대여 건(본인 보유분 사용 포함)을 기준으로 기대값을 만듭니다.
const activeRows = await sql(
  `SELECT a.id, a.qty, a.due_date, a.extended_count, g.name AS game_name,
          om.name AS owner_name, hm.name AS holder_name, n.use_date,
          (n.member_id = a.provider_member_id) AS is_self
     FROM allocations a
     JOIN needs n ON n.id = a.need_id
     JOIN games g ON g.id = n.game_id
     JOIN members om ON om.id = a.provider_member_id
     JOIN members hm ON hm.id = n.member_id
    WHERE a.state = 'active' AND n.status <> 'cancelled'`
);
const reservedRows = await sql(
  `SELECT a.id FROM allocations a JOIN needs n ON n.id = a.need_id
    WHERE a.state = 'reserved' AND n.status <> 'cancelled'`
);
const loansRes = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const loansData = loansRes.data;
test('현재 대여 중 API — 건수 · 수량 · 게임 종류 집계', () => {
  assertEqual(loansRes.status, 200);
  assertEqual(loansData.count, activeRows.length, '대여 중 건수');
  assertEqual(loansData.reservedCount, reservedRows.length, '대여 요청 건수');
  assertEqual(loansData.totals.loans, activeRows.length);
  assertEqual(loansData.totals.qty, activeRows.reduce((s, r) => s + Number(r.qty), 0), '대여 중 수량 합');
  assertEqual(loansData.totals.games, new Set(activeRows.map(r => r.game_name)).size, '게임 종류');
  assertEqual(loansData.loans.length,
    loansData.counts.active + loansData.counts.reserved + loansData.counts.returned, '목록 길이(3상태)');
});
test('대여 중 내역 — 소유자 → 대여자 · 일시 · 반납 예정일 · 상태', () => {
  const item = loansData.loans.find(l => l.gameName === '테스트 전달게임' && l.state === 'active');
  assert(item, '전달게임 대여 중 건');
  const db = activeRows.find(r => r.game_name === '테스트 전달게임');
  assertEqual(item.ownerName, '강신미', '원소유자');
  assertEqual(item.holderName, '윤정연', '대여자');
  assertEqual(item.qty, 1, '수량');
  assertEqual(item.stateLabel, '대여 중');
  assertEqual(item.dueDate, db.due_date, '반납 예정일');
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(item.whenKst), '대여 일시 MM/DD HH:MM: ' + item.whenKst);
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(item.appliedAtKst), '신청 일시: ' + item.appliedAtKst);
  assertEqual(item.relation, 'lent', '강신미 기준 = 내가 빌려준 것');
});
test('대여 요청(reserved)도 구분해 표시', () => {
  const reserved = loansData.loans.filter(l => l.state === 'reserved');
  assert(reserved.length === reservedRows.length, '대여 요청 건수');
  const one = reserved.find(l => l.gameName === '테스트 전달게임');
  assert(one, '전달게임 대여 요청');
  assertEqual(one.holderName, '이민아');
  assertEqual(one.stateLabel, '대여 요청');
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(one.appliedAtKst), '신청 일시: ' + one.appliedAtKst);
});
const onlyActiveRes = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans?state=active' });
test('?state=active — 대여 중만', () => {
  assertEqual(onlyActiveRes.data.loans.length, activeRows.length);
  assert(onlyActiveRes.data.loans.every(l => l.state === 'active'), '전부 active');
});

// 연장한 건은 '연장' 으로 구분해 보입니다.
const handoverActiveRow = activeRows.find(r => r.game_name === '테스트 전달게임');
const extendLoan = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(handoverActiveRow.id) }, body: { action: 'extend', dueDate: addDays(handoverActiveRow.due_date || TODAY, 3) }
});
test('대여 중 건 연장 — 연장 횟수 기록', () => {
  assertEqual(extendLoan.status, 200);
  assertEqual(extendLoan.data.allocation.extended_count >= 1, true);
});
const loansAfterExtend = await call(loansApi, 'GET', { token: tokens[2], path: '/api/loans?state=active' });
const extendedItem = loansAfterExtend.data.loans.find(l => l.gameName === '테스트 전달게임');
test('연장한 건은 extended · extendedCount 로 표시 (연장 배지)', () => {
  assert(extendedItem, '연장 건');
  assertEqual(extendedItem.extended, true);
  assert(extendedItem.extendedCount >= 1, '연장 횟수');
  assertEqual(extendedItem.relation, 'borrowed', '윤정연 기준 = 내가 빌린 것');
  assertEqual(extendedItem.dueDate, addDays(handoverActiveRow.due_date || TODAY, 3));
});

// 다른 멤버도 같은 전체 현황을 봅니다.
const loansOther = await call(loansApi, 'GET', { token: tokens[5], path: '/api/loans' });
test('다른 멤버에게도 같은 전체 대여 현황', () => {
  assertEqual(loansOther.data.count, loansData.count);
  assertEqual(loansOther.data.totals.qty, loansData.totals.qty);
});

// 아래 표 — 대여 중인 게임만 추리기
const loanGames = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?loan=active&limit=200' });
test('표 필터(loan=active) — 대여 중인 게임만', () => {
  assert(loanGames.data.total >= 1, '대여 중 게임 수');
  const names = loanGames.data.games.map(g => g.name);
  assert(names.includes('테스트 전달게임'), '대여 중 게임 포함');
  assert(!loanGames.data.games.some(g => g.name === '테스트 기본소유자'), '대여 없는 게임 제외');
  assert(loanGames.data.total < 603, '전체보다 적음');
  const expectedGames = new Set(activeRows.map(r => r.game_name));
  assert(loanGames.data.games.every(g => expectedGames.has(g.name)), '전부 대여 중 게임');
});

// 0건일 때도 0건으로 — 새 DB에서는 대여가 하나도 없습니다.
const emptyDb = createMockD1();
const emptyEnv = { DB: emptyDb };
const emptyEnter = await call(enterApi, 'POST', { env: emptyEnv, body: { code: '1234', memberId: 1 } });
const emptyLoans = await call(loansApi, 'GET', { env: emptyEnv, token: emptyEnter.data.token, path: '/api/loans' });
test('대여가 0건이면 count 0 · 빈 목록', () => {
  assertEqual(emptyLoans.data.count, 0);
  assertEqual(emptyLoans.data.reservedCount, 0);
  assertEqual(emptyLoans.data.loans.length, 0);
  assertEqual(emptyLoans.data.totals.qty, 0);
});
const emptyBootstrap = await call(bootstrapApi, 'GET', { env: emptyEnv, token: emptyEnter.data.token });
test('입장 직후 통계에도 대여 중 건수(0건 포함)', () => {
  assertEqual(emptyBootstrap.data.stats.activeLoans, 0);
  assertEqual(emptyBootstrap.data.stats.reservedLoans, 0);
});

/* --- 화면 파일 — 버튼 위치와 문구 */
const allocCols = (await sql('PRAGMA table_info(allocations)')).map(r => r.name);
const schemaSql = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const allocateJs = fs.readFileSync(new URL('../functions/api/allocations/[id].js', import.meta.url), 'utf8');
const activateBranch = allocateJs.slice(allocateJs.indexOf("if (action === 'activate')"), allocateJs.indexOf("if (action === 'return')"));
test('주제 분류 칩 바로 위 3배너 — 대여 요청 · 현재 대여 중 · 반납 완료 (0건도 표시)', () => {
  assert(appJs.includes('function loansTabHtml()'), '배너 묶음');
  assert(appJs.includes("box('reserved', '대여 요청', l.reservedCount)"), '대여 요청 배너');
  assert(appJs.includes("box('active', '현재 대여 중', l.activeCount)"), '현재 대여 중 배너');
  assert(appJs.includes("box('returned', '반납 완료', l.returnedCount)"), '반납 완료 배너');
  assert(appJs.indexOf('id="loanBar"') > -1, '대여 현황 바');
  assert(appJs.indexOf('id="loanBar"') < appJs.indexOf('id="catChips"'), '분류 칩보다 위');
  assert(appJs.includes("Number(num) || 0"), '0건도 숫자로');
  assert(appJs.includes('건</span>'), '건 표기');
  assert(appJs.includes("data-action=\"loan-open\""), '배너 클릭');
  for (const s of ['st-reserved', 'st-active', 'st-returned']) assert(appCss.includes('.loan-tab.' + s), '배너 색 ' + s);
});
test('클릭하면 소유자 → 대여자 · 일시 · 반납일 · 상태 내역', () => {
  assert(appJs.includes('function loanPanelHtml()'), '내역 패널');
  assert(appJs.includes("' 님 소유"), '원소유자 표기');
  assert(appJs.includes("' 님' + (self ? ' (내 보유 사용)' : ' · ' + label)"), '대여자 · 상태 표기(내 보유분은 내 보유 사용)');
  assert(appJs.includes('(내 보유 사용)'), '본인 보유분 표기');
  assert(appJs.includes("const timeLabel = l.state === 'reserved' ? '신청 ' : '변경 '"), '마지막 변경(대여/신청) 일시');
  assert(appJs.includes('">반납 \' + (l.dueDate ? fmtShort(l.dueDate) : \'미정\')'), '반납 예정일');
  assert(appJs.includes('badge(l.state)'), '4상태 배지');
  assert(appJs.includes("연장 ' + (Number(l.extendedCount) || 1) + '회"), '연장 표시');
  assert(appJs.includes('LOAN_FILTERS'), '4부류 필터 칩');
  assert(appJs.includes('function loanRowHtml(l)'), '내역 한 줄');
});
test('배너를 누르면 그 상태만 추리기 · 같은 배너/돌아가기로 즉시 해제', () => {
  assert(appJs.includes('function openLoans(which)'), '열기');
  assert(appJs.includes("const target = which || 'active'"), '배너 상태로 열기');
  assert(appJs.includes('state.games.loan = target'), '표 필터');
  assert(appJs.includes("params.set('loan', g.loan)"), 'API 필터 전달');
  assert(appJs.includes('function closeLoans()'), '닫기');
  assert(appJs.includes("if (action === 'toggle-loans') { toggleLoans(); return; }"), '같은 버튼 재클릭 토글');
  assert(appJs.includes('← 전체 보기로 돌아가기'), '돌아가기 버튼');
  assert(appJs.includes('전체 보기로 돌아가기</button>'), '돌아가기 버튼 동작');
  assert(appJs.includes('loan-filter-hint'), '표 위 안내줄');
  assert(appCss.includes('.loan-tab {'), '버튼 스타일');
  assert(appCss.includes('.loan-row {'), '내역 줄 스타일');
  assert(appJs.includes('function resetLoansView()'), '다른 탭으로 갈 때 초기화');
});
test('대여 중 건네받은 시각(activated_at)을 따로 기록', () => {
  assert(allocCols.includes('activated_at'), 'allocations.activated_at');
  assert(schemaSql.includes('activated_at TEXT'), 'schema.sql 에도 컬럼');
  assert(activateBranch.includes('activated_at = COALESCE(activated_at, ?)'), 'activate 시 기록');
});
/* =====================================================================
   24. 매칭 모달 — 내 보유분 맨 첫 줄 자동 체크
   ===================================================================== */
console.log('\n[24] 매칭 모달 — 내 보유분 행 자동 체크');
/* 모달의 본인 행 계산·HTML 함수는 app.js 안에 그대로 두고, 그 부분만 떼어 진짜로 실행합니다. */
const selfEscChunk = appJs.slice(appJs.indexOf('function esc('), appJs.indexOf('function activeMembers('));
const selfMatchChunk = appJs.slice(appJs.indexOf('function matchSelfPlan'), appJs.indexOf('/* ---------------- 연장 모달'));
const selfHelpers = new Function(selfEscChunk + selfMatchChunk + '\nreturn { matchSelfPlan, matchSelfRowHtml };')();

test('매칭 모달 함수를 app.js 에서 떼어 실행할 수 있음', () => {
  assert(typeof selfHelpers.matchSelfPlan === 'function', 'matchSelfPlan');
  assert(typeof selfHelpers.matchSelfRowHtml === 'function', 'matchSelfRowHtml');
});

/* 신청자(강신미) 보유 4개 · 이번 신청 6개 → 내 보유 4개 자동 사용, 2개 부족 */
const mmGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 내보유매칭', category: '수학', qty: 4 } });
const mmGameId = mmGame.data.game.id;
await call(holdingsApi, 'PUT', { token: tokens[3], params: { id: String(mmGameId) }, body: { qty: 2 } });
const SELF_DATE = addDays(TODAY, 15);
const mmNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: mmGameId, qty: 6, useDate: SELF_DATE } });
test('API — 내 보유 4개 중 4개 자동 사용 · 2개 부족', () => {
  assertEqual(mmNeed.status, 201);
  assertEqual(mmNeed.data.selfUsed, 4);
  assertEqual(mmNeed.data.shortage, 2);
  assertEqual(mmNeed.data.need.remaining, 2);
  const s = mmNeed.data.need.selfInfo;
  assert(s, 'selfInfo 가 함께 내려옴');
  assertEqual(s.memberId, 1, '신청자 본인');
  assertEqual(s.name, '강신미');
  assertEqual(s.holding, 4, '내 보유');
  assertEqual(s.used, 4, '이번 신청에 쓴 내 보유분');
});
const mmNeedId = mmNeed.data.need.id;
const mmPlan = selfHelpers.matchSelfPlan(mmNeed.data.need, mmNeed.data.selfUsed);
test('모달 계산 — 내 보유 행 자동 체크 · 수량 4', () => {
  assert(mmPlan, '행이 나옴');
  assertEqual(mmPlan.checked, true, '자동 체크');
  assertEqual(mmPlan.qty, 4, '수량 칸');
  assertEqual(mmPlan.label, '강신미 님 소유', '이름');
  assertEqual(mmPlan.tag, '(내 보유)', '내 보유 표시');
  assert(mmPlan.sub.includes('보유 4개'), '보유 수량 안내');
});
const mmRow = selfHelpers.matchSelfRowHtml(mmPlan);
test('행 모양 — ☑ 체크 · 수량칸 4 · (내 보유) · 다른 사람 목록과 분리', () => {
  assert(mmRow.includes('(내 보유)'), '(내 보유) 표시');
  assert(mmRow.includes('강신미 님 소유'), '이름');
  assert(/<input type="checkbox"[^>]*checked[^>]*disabled/.test(mmRow), '체크된 채 고정');
  assert(mmRow.includes('value="4"'), '수량 칸 4');
  assert(mmRow.includes('data-self-row'), '본인 행 식별');
  assert(!mmRow.includes('data-cand-check'), '다른 사람 체크 목록에 안 섞임');
  assert(!mmRow.includes('data-cand-qty'), '다른 사람 수량에 안 섞임');
});

test('모달 본문 — 본인 행이 목록 맨 첫 줄 · 부족분만 아래 사람들', () => {
  assert(appJs.includes('matchSelfRowHtml(selfPlan)'), '본인 행 사용');
  assert(appJs.includes('shortage: left, selfPlan }'), '본인 행 상태 보관');
  assert(appJs.includes("'<div class=\"cand-list\">' + selfRow + (left > 0 ? rows : '')"), '내 보유 행이 맨 위, 남은 부족분만 아래에');
  assert(appJs.includes('const showList = !!selfRow || left > 0'), '내 보유로 충분해도 목록(본인 행)을 보여줌');
});

const mmAlloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(mmNeedId) },
  body: { picks: [{ memberId: 3, qty: 2 }] }
});
test('부족분 2개만 다른 사람에게 — 내 4 + 남의 2 = 6개로 채움', () => {
  assertEqual(mmAlloc.status, 200);
  const allocs = mmAlloc.data.need.allocations;
  assertEqual(allocs.filter(a => a.isSelf).reduce((s, a) => s + a.qty, 0), 4, '내 보유분');
  assertEqual(allocs.reduce((s, a) => s + a.qty, 0), 6, '전체 할당');
  assertEqual(mmAlloc.data.need.remaining, 0, '남은 수량 0');
  assertEqual(mmAlloc.data.need.status, 'matched', '채움');
  assertEqual(mmAlloc.data.need.selfInfo.used, 4, '다시 계산해도 내 보유 4');
});

const mmDetail = await call(needApi, 'GET', { token: tokens[1], params: { id: String(mmNeedId) } });
const mmPlanAfter = selfHelpers.matchSelfPlan(mmDetail.data.need, null);
test('채운 뒤 다시 열어도 내 보유 행은 체크·수량 그대로', () => {
  assertEqual(mmDetail.data.need.remaining, 0);
  assertEqual(mmPlanAfter.checked, true);
  assertEqual(mmPlanAfter.qty, 4);
  assertEqual(mmPlanAfter.holding, 4);
});

const mmOnlyNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: mmGameId, qty: 2, useDate: addDays(SELF_DATE, 1) } });
test('내 보유 2개로 충분한 신청 — 내 보유 행 2개 체크 · 부족 0', () => {
  assertEqual(mmOnlyNeed.status, 201);
  assertEqual(mmOnlyNeed.data.selfUsed, 2);
  assertEqual(mmOnlyNeed.data.shortage, 0);
  assertEqual(mmOnlyNeed.data.need.status, 'matched');
  const p = selfHelpers.matchSelfPlan(mmOnlyNeed.data.need, mmOnlyNeed.data.selfUsed);
  assertEqual(p.checked, true, '충분해도 열어볼 때 체크');
  assertEqual(p.qty, 2);
  assertEqual(mmOnlyNeed.data.need.remaining, 0);
  assertEqual(mmOnlyNeed.data.need.allocations.filter(a => a.isSelf).length, 1, '본인 몫 한 줄');
});

test('내 보유 0 · 다른 사람에게만 받는 신청은 내 보유 행 없음', () => {
  const none = selfHelpers.matchSelfPlan({ id: 9001, qty: 2, memberId: 2, memberName: '윤정연', allocations: [], selfInfo: { memberId: 2, name: '윤정연', holding: 0, used: 0, available: 0 } }, 0);
  assertEqual(none, null);
  const noInfo = selfHelpers.matchSelfPlan({ id: 9002, qty: 1, memberId: 2, memberName: '윤정연', allocations: [] }, 0);
  assertEqual(noInfo, null);
});

test('보유 1개 · 필요 5개 → 내 보유 1개 체크·수량 1 (작은 값)', () => {
  const p = selfHelpers.matchSelfPlan({ id: 9003, qty: 5, memberId: 1, memberName: '강신미', allocations: [], selfInfo: { memberId: 1, name: '강신미', holding: 1, used: 1, available: 0 } }, 1);
  assertEqual(p.checked, true);
  assertEqual(p.qty, 1);
  assertEqual(p.holding, 1);
});

test('필요 수량보다 큰 값을 넘겨도 수량은 필요 수량까지만', () => {
  const p = selfHelpers.matchSelfPlan(mmOnlyNeed.data.need, 9);
  assertEqual(p.qty, 2);
  const s = mmOnlyNeed.data.need.selfInfo;
  assertEqual(s.used, 2, '내 보유 사용');
});

test('내 보유 행 스타일 — 파란 테두리 · (내 보유) 칩 · 고정 수량칸', () => {
  assert(appCss.includes('.cand.self {'), '본인 행');
  assert(appCss.includes('.cand .self-tag'), '(내 보유) 칩');
  assert(appCss.includes('.cand input.qty-input:disabled'), '고정 수량칸');
  assert(appCss.includes('box-shadow: inset 3px 0 0 var(--blue)'), '체크된 본인 행 강조');
});

/* 캐시 무력화 — 일반 새로고침만으로 최신 app.js/app.css 가 내려오게 */
test('app.js · app.css 에 버전 쿼리 (캐시 무력화)', () => {
  assert(/<link rel="stylesheet" href="app\.css\?v=\d{8}_\d+">/.test(indexHtml), 'app.css 버전 쿼리');
  assert(/<script src="app\.js\?v=\d{8}_\d+"><\/script>/.test(indexHtml), 'app.js 버전 쿼리');
});

/* =====================================================================
   25. 내 대여 관리 — 현 상태 열 · 대여 중 건수 즉시 반영
   ===================================================================== */
console.log('\n[25] 내 대여 관리 — 현 상태 열 · 대여 중 건수 즉시 반영');
test('내 대여 관리 — 마지막 열은 기존 그대로 할 일 · 따로 만든 상태 열/버튼 없음', () => {
  assert(appJs.includes('<th>연장</th><th>할 일</th>'), '마지막 열 할 일');
  assert(!appJs.includes('<th>현 상태</th>'), '현 상태 열 없음');
  assert(!appJs.includes(">현 상태<"), '현 상태 버튼/라벨 없음');
  assert(appJs.includes('<th>수량</th><th>상태</th>'), '기존 상태 열은 그대로');
});

test('상태 변경 뒤 대여 중 건수·현 위치·목록을 한 번에 새로 읽음', () => {
  const chunk = appJs.slice(appJs.indexOf('async function refreshAfterLoanChange()'), appJs.indexOf('/** 대여 중 보기 열기'));
  assert(chunk.length > 0, '공통 새로고침 함수');
  for (const target of ['loadLoans()', 'loadGames()', 'loadNeeds()', 'loadRentals()', 'loadWeek(state.weekDate)']) {
    assert(chunk.includes(target), '새로고침 대상: ' + target);
  }
  assert(chunk.includes("api('bootstrap')"), 'bootstrap 다시 읽기');
  assert(chunk.includes('state.loans.activeCount = Number(b.stats.activeLoans) || 0'), '대여 중 건수 갱신');
  assert(chunk.includes('paintLoans()'), '📦 대여 중 버튼 다시 그리기');
  assert(chunk.includes('updateGamesTable()'), '📍 현 위치 표 다시 그리기');
});

test('상태 선택·받았어요·반납·연장·취소가 모두 공통 새로고침을 부름', () => {
  const blocks = {
    '상태 선택기': appJs.slice(appJs.indexOf("const sel = ev.target.closest('[data-alloc-state]')"), appJs.indexOf("const cb = ev.target.closest('[data-cand-check]')")),
    '받았어요/취소': appJs.slice(appJs.indexOf("if (action === 'alloc-activate'"), appJs.indexOf("if (action === 'alloc-return')")),
    '반납했어요': appJs.slice(appJs.indexOf("if (form.id === 'returnForm')"), appJs.indexOf("if (form.id === 'noteEditForm')")),
    '연장': appJs.slice(appJs.indexOf("if (form.id === 'extendForm')"), appJs.indexOf('/* 후보를 다시 그리는'))
  };
  for (const [name, block] of Object.entries(blocks)) {
    assert(block.includes('refreshAfterLoanChange()'), name + ' — 새로고침');
  }
});

test('첫 탭으로 돌아오면 항상 대여 중 건수·표를 새로 읽음', () => {
  assert(appJs.includes("else if (tab === 'holds') { loadLoans(); loadGames(); }"), '탭 전환 때 캐시만 쓰지 않음');
  assert(!appJs.includes("else if (tab === 'holds') { loadLoans(); if (!state.games.items.length) loadGames(); }"), '예전 캐시 조건 없음');
});

/* 실제 데이터로 — 받았어요 · 반납했어요 순간에 bootstrap · loans · 현 위치가 함께 바뀌는지 */
const rtGame = await call(gamesApi, 'POST', { token: tokens[3], body: { name: '테스트 실시간갱신', category: '수학', qty: 2 } });
const rtGameId = rtGame.data.game.id;
const rtNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: rtGameId, qty: 1, useDate: addDays(TODAY, 3) } });
const rtAlloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(rtNeed.data.need.id) },
  body: { picks: [{ memberId: 3, qty: 1 }] }
});
const rtAllocId = rtAlloc.data.need.allocations.find(a => !a.isSelf).id;
const bootReserved = await call(bootstrapApi, 'GET', { token: tokens[1] });
test('대여 요청 상태 — bootstrap 이 대여 요청으로 셈', () => {
  assertEqual(rtAlloc.status, 200);
  assert(bootReserved.data.stats.reservedLoans >= 1, '대여 요청 1건 이상');
});

const actLive = await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(rtAllocId) }, body: { action: 'activate' } });
const bootActive = await call(bootstrapApi, 'GET', { token: tokens[1] });
const loansActive = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const rtWhereActive = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 실시간갱신') });
test('받았어요 → 대여 중 +1 · 대여 요청 -1 (bootstrap 즉시)', () => {
  assertEqual(actLive.status, 200);
  assertEqual(bootActive.data.stats.activeLoans, bootReserved.data.stats.activeLoans + 1);
  assertEqual(bootActive.data.stats.reservedLoans, bootReserved.data.stats.reservedLoans - 1);
});
test('같은 순간 loans 목록 · 現 위치에도 반영', () => {
  assertEqual(loansActive.data.count, bootActive.data.stats.activeLoans);
  assert(loansActive.data.loans.some(l => l.id === rtAllocId && l.state === 'active'), '대여 중 목록');
  const item = rtWhereActive.data.games.find(g => g.id === rtGameId);
  assert(item, '게임 행');
  assertEqual((item.whereabouts || []).length, 1, '현 위치 한 줄');
  assertEqual(item.whereabouts[0].state, 'active');
  assertEqual(item.whereabouts[0].holderName, '강신미');
});

const rtWhereActiveRow = rtWhereActive.data.games.find(g => g.id === rtGameId).whereabouts[0];
test('현 위치 시각 — 받았어요를 누른 순간(MM/DD HH:MM)', () => {
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(rtWhereActiveRow.changedKst), 'KST 스탬프: ' + rtWhereActiveRow.changedKst);
  const age = Date.now() - new Date(rtWhereActiveRow.changed).getTime();
  assert(age >= 0 && age < 60000, '방금 시각 (' + age + 'ms)');
  const loan = loansActive.data.loans.find(l => l.id === rtAllocId);
  assertEqual(loan.changedKst, rtWhereActiveRow.changedKst, '대여 중 패널도 같은 변경 시각');
  assert(appJs.includes("'변경 ' + (w.changedKst || w.whenKst)"), '현 위치 줄에 변경 시각');
  assert(appJs.includes("const timeLabel = l.state === 'reserved' ? '신청 ' : '변경 '"), '대여 내역에도 변경 시각');
});

await new Promise(r => setTimeout(r, 20));
const RT_LATER = addDays(addDays(TODAY, 3), 21);
const rtExtend = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rtAllocId) }, body: { action: 'extend', dueDate: RT_LATER }
});
const rtWhereExt = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 실시간갱신') });
test('연장을 누르면 현 위치 시각도 연장 시각으로 바뀜', () => {
  assertEqual(rtExtend.status, 200);
  const w = rtWhereExt.data.games.find(g => g.id === rtGameId).whereabouts[0];
  assert(w, '현 위치 유지');
  assert(w.changed > rtWhereActiveRow.changed, '더 최근 시각 — ' + w.changed + ' > ' + rtWhereActiveRow.changed);
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(w.changedKst), 'KST 스탬프');
  assertEqual(w.dueDate, RT_LATER, '늘어난 반납 예정일');
  assertEqual(w.when, rtWhereActiveRow.when, '처음 받은 시각은 그대로');
});

const retLive = await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(rtAllocId) }, body: { action: 'return' } });
const bootReturned = await call(bootstrapApi, 'GET', { token: tokens[1] });
const rtWhereReturned = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 실시간갱신') });
test('반납했어요 → 대여 중 -1 · 현 위치 사라짐', () => {
  assertEqual(retLive.status, 200);
  assertEqual(bootReturned.data.stats.activeLoans, bootActive.data.stats.activeLoans - 1);
  const item = rtWhereReturned.data.games.find(g => g.id === rtGameId);
  assertEqual((item.whereabouts || []).length, 0, '현 위치 없음');
});

/* =====================================================================
   26. 대여 상태 3단계 통일 — 상태 변경은 내 대여 관리 한 곳에서
   ===================================================================== */
console.log('\n[26] 대여 상태 3단계 통일');
const relChunk = appJs.slice(appJs.indexOf('const ALLOC_STATE_LABELS'), appJs.indexOf('/** 대여 상태 선택기'));
const selectChunk = appJs.slice(appJs.indexOf('function allocStateSelectHtml'), appJs.indexOf('async function loadNeeds'));
const stateFx = new Function(relChunk + selectChunk + '; return { statesForRelation, allocStateLabel, allocStateSelectHtml };')();

test('관계(빌린 건·빌려준 건·내 보유분) 모두 같은 3단계', () => {
  for (const rel of ['borrowed', 'lent', 'self']) {
    assertDeep(stateFx.statesForRelation(rel), ['reserved', 'active', 'returned'], rel);
  }
  assertEqual(stateFx.allocStateLabel('reserved'), '대여 요청');
  assertEqual(stateFx.allocStateLabel('active'), '대여 중');
  assertEqual(stateFx.allocStateLabel('returned'), '반납 완료');
  assertEqual(stateFx.allocStateLabel('confirmed'), 'confirmed', '반납 확인 상태 없음');
});

const lentSel = stateFx.allocStateSelectHtml({ id: 7, state: 'active', relation: 'lent' });
const borrowSel = stateFx.allocStateSelectHtml({ id: 8, state: 'reserved', relation: 'borrowed' });
test('상태 선택기 — 현재 상태 선택 · 3단계 옵션(반납 확인 없음) · 색 클래스', () => {
  assert(lentSel.includes('data-alloc-state="7"'), '대여 번호');
  assert(lentSel.includes('class="state-select st-active"'), '현재 상태 색');
  assert(lentSel.includes('<option value="active" selected>대여 중</option>'), '현재 상태 선택');
  for (const label of ['대여 요청', '반납 완료']) assert(lentSel.includes('>' + label + '<'), label);
  assert(!lentSel.includes('반납 확인'), '반납 확인 없음');
  assertEqual((lentSel.match(/<option /g) || []).length, 3, '옵션 3개');
  assert(lentSel.includes('<option value="reserved" disabled>대여 요청</option>'), '대여 요청은 표시만(선택 불가)');
  assert(lentSel.includes('<option value="active" selected>대여 중</option>'), '대여 중 선택 가능');
  assert(lentSel.includes('<option value="returned">반납 완료</option>'), '반납 완료 선택 가능');
  assert(borrowSel.includes('<option value="reserved" selected disabled>대여 요청</option>'), '시작 상태는 대여 요청');
  assert(borrowSel.includes('st-reserved'), '빌린 건 예약 색');
});

/* 서버 — 상태 직접 바꾸기 · 권한 · 반납 완료 즉시 가용 수량 원복 */
const stGame = await call(gamesApi, 'POST', { token: tokens[3], body: { name: '테스트 상태통일', category: '수학', qty: 2 } });
const stGameId = stGame.data.game.id;
const stNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: stGameId, qty: 1, useDate: TODAY } });
const stAlloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(stNeed.data.need.id) },
  body: { picks: [{ memberId: 3, qty: 1 }] }
});
const stAllocId = stAlloc.data.need.allocations.find(a => !a.isSelf).id;
const stGames1 = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 상태통일') });
test('대여 요청 상태 — 소유자 가용이 1개 돌아간 상태로 시작', () => {
  assertEqual(stAlloc.status, 200);
  const g = stGames1.data.games.find(x => x.id === stGameId);
  assertEqual(g.qty[3], 2, '이민아 보유 2');
  assertEqual(g.available[3], 1, '대여 요청 중엔 가용 1');
  assertEqual((g.whereabouts || []).length, 1, '현 위치에 대여 요청');
});

const stBad = await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(stAllocId) }, body: { action: 'status', state: 'nonsense' } });
test('없는 상태 값은 400', () => assertEqual(stBad.status, 400));

const stReturned = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(stAllocId) }, body: { action: 'status', state: 'returned' }
});
const stGames2 = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 상태통일') });
const stLoansReturned = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans?state=returned' });
test('반납 완료 — 즉시 원소유자 가용 원복 · 현 위치에서 정리', () => {
  assertEqual(stReturned.status, 200);
  assertEqual(stReturned.data.allocation.state, 'returned');
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(stReturned.data.changedKst), '변경 시각: ' + stReturned.data.changedKst);
  const g = stGames2.data.games.find(x => x.id === stGameId);
  assertEqual(g.available[3], 2, '가용 수량 1 → 2 원복');
  assertEqual((g.whereabouts || []).length, 0, '현 위치 더 이상 타인 대여 중 아님');
  assert(stLoansReturned.data.loans.some(l => l.id === stAllocId), '반납 완료 탭에 남음');
  assert(!stLoansReturned.data.loans.some(l => l.id === stAllocId && l.state !== 'returned'), '반납 완료 상태');
});

const stConfirmGone = await call(allocationApi, 'PATCH', { token: tokens[3], params: { id: String(stAllocId) }, body: { action: 'status', state: 'confirmed' } });
test('반납 확인 상태는 없음 — confirmed 는 400', () => assertEqual(stConfirmGone.status, 400));

const stLoansAll = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const stHist = await call(historyApi, 'GET', { token: tokens[1], path: '/api/history?year=' + TODAY.slice(0, 4) + '&month=' + Number(TODAY.slice(5, 7)) });
const stEntry = (stHist.data.entries || []).find(e => e.gameName === '테스트 상태통일');
test('현황·이력에 반납 완료 내역이 남음 · confirmed 없음', () => {
  assert(stLoansAll.data.counts.returned >= 1, '반납 완료 건수');
  assert(stLoansAll.data.loans.some(l => l.id === stAllocId && l.state === 'returned'), '현황 목록');
  assertEqual(stLoansAll.data.counts.confirmed, undefined, 'confirmed 집계 없음');
  assert(stEntry, '이력에 남음');
  assertEqual(stEntry.origin, 'site', '사이트 신규 기록');
});

/* 화면 — 상태 변경은 내 대여 관리 한 곳뿐 */
test('이번 주·내 신청 현황은 상태 변경 버튼 없이 배지만', () => {
  const weekCard = appJs.slice(appJs.indexOf('function weekCard('), appJs.indexOf('function mondayOf('));
  assert(weekCard.includes('badge(i.state)'), '이번 주 카드 상태 배지');
  assert(!weekCard.includes('data-action'), '이번 주 카드 상태 버튼 없음');
  const allocRows = appJs.slice(appJs.indexOf('function allocRow('), appJs.indexOf('function bindNeedForm('));
  assert(allocRows.includes('badge(a.state)'), '내 신청 현황 상태 배지');
  assert(!allocRows.includes('alloc-activate'), '받았어요 버튼 없음');
  assert(!allocRows.includes('alloc-return'), '반납 완료 버튼 없음');
  assert(allocRows.includes('상태 변경은 내 대여 관리에서'), '변경 위치 안내');
  assert(!appJs.includes("badge('active', '전달됨')"), '전달됨 따로 없음');
});

const stGamesActive = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 상태통일') + '&loan=active' });
const stGamesReturned = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?q=' + encodeURIComponent('테스트 상태통일') + '&loan=returned' });
test('배너 → 표 필터 — 그 상태의 게임만 남기고 나머지는 빈 표', () => {
  assertEqual(stGamesReturned.data.total, 1, '반납 완료 게임');
  assertEqual(stGamesActive.data.total, 0, '대여 중 아님');
});

test('현황 패널 필터 칩 — 전체 · 대여 요청 · 대여 중 · 반납 완료', () => {
  assert(appJs.includes("const LOAN_FILTERS = [['all', '전체'], ['reserved', '대여 요청'], ['active', '대여 중'], ['returned', '반납 완료']]"), '칩 목록');
  const panel = appJs.slice(appJs.indexOf('function loanPanelHtml()'), appJs.indexOf('function loanRowHtml('));
  assert(panel.includes('loanFilterChipsHtml()'), '패널에 필터');
  assert(panel.includes("group('대여 요청', 'reserved'") && panel.includes("group('대여 중', 'active'") && panel.includes("group('반납 완료', 'returned'"), '3부류 묶음');
  assert(!appJs.includes('confirmed'), '반납 확인 없음');
  assert(appJs.includes("if (action === 'loan-filter')"), '칩 클릭');
});

test('3단계 색 — 대여 요청 노랑 · 대여 중 파랑 · 반납 완료 초록', () => {
  assert(appCss.includes('.badge.reserved { background: #fef7e0; color: #b06000; }'), '대여 요청 노랑');
  assert(appCss.includes('.badge.active { background: #e8f0fe; color: #1a73e8; }'), '대여 중 파랑');
  assert(appCss.includes('.badge.returned { background: #e6f4ea; color: #137333; }'), '반납 완료 초록');
  assert(!appCss.includes('confirmed'), '반납 확인 색 없음');
  for (const s of ['reserved', 'active', 'returned']) assert(appCss.includes('.state-select.st-' + s), '선택기 색 ' + s);
});

/* 이력 — 기입 시각 · 시트/사이트 구분 */
const histSite = (stHist.data.entries || []).find(e => e.gameName === '테스트 상태통일');
const histSheetRow = await sqlOne("SELECT used_on FROM usage_log WHERE used_on LIKE '2027-%' LIMIT 1");
console.log('  · 2027 시트 선데이터:', histSheetRow ? histSheetRow.used_on : '없음');
test('이력 — 사이트 신규 기록에 기입 시각(MM/DD HH:MM)', () => {
  assert(histSite, '이력 항목');
  assertEqual(histSite.origin, 'site');
  assert(/^\d{2}\/\d{2} \d{2}:\d{2}$/.test(histSite.createdKst), '기입 시각: ' + histSite.createdKst);
  assert(appJs.includes(">기입 ' + esc(e.createdKst || '-')"), '표에 기입 시각');
  assert(appJs.includes(">기입 ' + esc(it.createdKst || '-')"), '주별 칩에 기입 시각');
});
const hist2027 = await call(historyApi, 'GET', { token: tokens[1], path: '/api/history?year=2027&month=1' });
test('2027년 시트 데이터도 회색(기존 시트 기록) · 기입 시각 없음', () => {
  const sheetEntries = (hist2027.data.entries || []).filter(e => e.origin === 'sheet');
  assert(sheetEntries.length > 0, '2027 시트 항목');
  assert(sheetEntries.every(e => !e.createdKst), '시트 항목엔 기입 시각 없음');
});

/* =====================================================================
   27. 반납 메모 — 내 대여 관리에서 '반납 완료' 선택 · 반납 완료 후 메모 수정
   ===================================================================== */
console.log('\n[27] 반납 메모 — 반납 완료 선택 · 메모 수정');

/* 화면 — 상태 선택기에서 '반납 완료'를 고르면 반납 메모 모달 */
const rmSel = stateFx.allocStateSelectHtml({ id: 9, state: 'active', relation: 'borrowed' });
test('상태 선택기 — 지금 상태(data-state)를 들고 있어 취소하면 되돌릴 수 있음', () => {
  assert(rmSel.includes('data-state="active"'), 'data-state');
  assert(rmSel.includes('data-alloc-state="9"'), '대여 번호');
});
const rmChange = appJs.slice(appJs.indexOf("const sel = ev.target.closest('[data-alloc-state]')"), appJs.indexOf("const cb = ev.target.closest('[data-cand-check]')"));
test('반납 완료를 고르면 반납 메모 모달 — 저장 전에는 상태를 바꾸지 않음', () => {
  assert(rmChange.includes("if (target === 'returned')"), '반납 완료 분기');
  assert(rmChange.includes('sel.value = sel.dataset.state'), '취소 → 원래 상태로 복원');
  assert(rmChange.includes("openReturnModal(id, '반납 완료', a || null, { mode: 'status' })"), '반납 메모 모달 열기');
  assert(rmChange.indexOf("if (target === 'returned')") < rmChange.indexOf("await api('allocations/' + id"), '모달이 먼저');
});

const rmModal = appJs.slice(appJs.indexOf('function openReturnModal'), appJs.indexOf('/** 배정 메모에서 마지막으로'));
test('반납 메모 모달 — 비워두고 저장 가능 · 수정 모드는 기존 메모를 채움', () => {
  assert(rmModal.includes('id="returnMemo"'), '메모 입력');
  assert(rmModal.includes("esc(memo)"), '기존 메모 채움');
  assert(rmModal.includes('비워 두고 바로 완료해도 됩니다.'), '비워두기 안내');
  assert(rmModal.includes("editMode ? '반납 메모 수정'"), '수정 제목');
  assert(rmModal.includes("(editMode && a ? lastReturnMemo(a.memo) : '')"), '기존 반납 메모 읽기');
  assert(rmModal.includes("data-mode="), '저장 모드 표시');
  assert(rmModal.includes("(o.mode || 'return')"), '기본 모드');
});
const rmSubmit = appJs.slice(appJs.indexOf("if (form.id === 'returnForm')"), appJs.indexOf("if (form.id === 'noteEditForm')"));
test('반납 메모 저장 — 선택기는 status+state, 수정은 return-note', () => {
  assert(rmSubmit.includes("mode === 'status' ? { action: 'status', state: 'returned', memo }"), '상태 선택 저장');
  assert(rmSubmit.includes("{ action: 'return-note', memo }"), '메모 수정 저장');
  assert(rmSubmit.includes("editMode && !memo"), '수정은 빈 내용 막음');
  assert(rmSubmit.includes('refreshAfterLoanChange()'), '새로고침');
});

test('반납 완료 행 — 할 일에 반납 메모/메모 수정 버튼 · 적은 메모 표시', () => {
  const rows = appJs.slice(appJs.indexOf('function rentalsRows'), appJs.indexOf('async function loadRentals'));
  assert(rows.includes('data-action="alloc-return-note"'), '버튼');
  assert(rows.includes("(returnMemo ? '메모 수정' : '반납 메모')"), '라벨');
  assert(rows.includes('lastReturnMemo(a.memo)'), '저장된 반납 메모');
  assert(rows.includes('📝 반납 메모: '), '표에 메모 표시');
  assert(appJs.includes("if (action === 'alloc-return-note')"), '버튼 클릭');
  assert(appJs.includes("openReturnModal(id, '반납 메모', a || null, { mode: 'edit' })"), '수정 모달');
  assert(appCss.includes('table.grid td.name .return-memo'), '메모 줄 색');
});

const rmMemoChunk = appJs.slice(appJs.indexOf('/** 배정 메모에서 마지막으로'), appJs.indexOf('async function openNotes'));
const rmMemoFx = new Function(rmMemoChunk + '; return { lastReturnMemo };')();
test('배정 메모에서 마지막 반납 메모만 골라냄', () => {
  assertEqual(rmMemoFx.lastReturnMemo('2026-11-30 연장 → 2026-12-07 | 2026-12-08 반납: 주사위 1개 분실'), '주사위 1개 분실');
  assertEqual(rmMemoFx.lastReturnMemo('내 보유분'), '');
  assertEqual(rmMemoFx.lastReturnMemo(''), '');
  assertEqual(rmMemoFx.lastReturnMemo('2026-12-08 반납: 이상 없음'), '이상 없음');
});

/* 서버 — 내 대여 관리에서 반납 완료 + 메모 */
const rmGame = await call(gamesApi, 'POST', { token: tokens[3], body: { name: '테스트 반납메모', category: '전략', qty: 2 } });
const rmGameId = rmGame.data.game.id;
const rmNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: rmGameId, qty: 1, useDate: TODAY } });
const rmAlloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(rmNeed.data.need.id) }, body: { picks: [{ memberId: 3, qty: 1 }] }
});
const rmAllocId = rmAlloc.data.need.allocations.find(a => !a.isSelf).id;
const rmPath = '/api/games?q=' + encodeURIComponent('테스트 반납메모');

const rmReturn = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAllocId) },
  body: { action: 'status', state: 'returned', memo: '주사위 1개 분실' }
});
const rmRow1 = await sqlOne('SELECT state, memo, returned_at, updated_at FROM allocations WHERE id = ?', [rmAllocId]);
const rmGames1 = await call(gamesApi, 'GET', { token: tokens[1], path: rmPath });
test('반납 완료 선택 + 반납 메모 → 배정 메모·원소유자 특이사항에 함께 기록', () => {
  assertEqual(rmReturn.status, 200);
  assertEqual(rmReturn.data.allocation.state, 'returned');
  assertEqual(rmRow1.returned_at, TODAY);
  assert(rmRow1.memo.includes('반납: 주사위 1개 분실'), '배정 메모: ' + rmRow1.memo);
  assert(rmReturn.data.note && rmReturn.data.note.note === '주사위 1개 분실', '특이사항');
  assertEqual(rmReturn.data.note.status, 'open');
  const item = rmGames1.data.games.find(g => g.id === rmGameId);
  assert((item.notes || []).some(n => n.note === '주사위 1개 분실' && n.memberName === '이민아'), '전체 보유 게임 현황 ⚠ 메모');
  assertEqual(item.available[3], 2, '가용 수량 원복');
});
const rmHist = await call(historyApi, 'GET', {
  token: tokens[1], path: '/api/history?year=' + TODAY.slice(0, 4) + '&month=' + Number(TODAY.slice(5, 7))
});
test('반납 메모를 남긴 건도 이력에 남음', () => {
  const e = (rmHist.data.entries || []).find(x => x.gameName === '테스트 반납메모');
  assert(e && e.origin === 'site', '이력 항목');
});

/* 반납 완료 행 — 반납 메모 수정 */
const rmEdit = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAllocId) }, body: { action: 'return-note', memo: '카드 2장 파손' }
});
const rmRow2 = await sqlOne('SELECT state, memo, updated_at FROM allocations WHERE id = ?', [rmAllocId]);
const rmGames2 = await call(gamesApi, 'GET', { token: tokens[1], path: rmPath });
test('반납 메모 수정 — 배정 메모의 반납 줄을 바꾸고 특이사항도 갱신', () => {
  assertEqual(rmEdit.status, 200);
  assertEqual(rmEdit.data.allocation.state, 'returned', '상태는 반납 완료 그대로');
  assert(rmRow2.memo.includes('반납: 카드 2장 파손'), '새 메모: ' + rmRow2.memo);
  assert(!rmRow2.memo.includes('주사위 1개 분실'), '이전 반납 메모는 교체');
  assertEqual(rmRow2.updated_at, rmRow1.updated_at, '메모만 고치면 상태 변경 시각은 그대로');
  assertEqual(rmEdit.data.note.note, '카드 2장 파손');
  const item = rmGames2.data.games.find(g => g.id === rmGameId);
  assert((item.notes || []).some(n => n.note === '카드 2장 파손'), '특이사항 갱신');
  assert(!(item.notes || []).some(n => n.note === '주사위 1개 분실'), '이전 특이사항 없음');
});
const rmNormal = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAllocId) }, body: { action: 'return-note', memo: '이상 없음' }
});
const rmGames3 = await call(gamesApi, 'GET', { token: tokens[1], path: rmPath });
test('반납 메모를 이상 없음으로 고치면 특이사항은 해결됨', () => {
  assertEqual(rmNormal.status, 200);
  assertEqual(rmNormal.data.note.status, 'resolved');
  const item = rmGames3.data.games.find(g => g.id === rmGameId);
  assertEqual((item.notes || []).length, 0, '주의 메모 목록에서 빠짐');
});

const rmEmpty = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAllocId) }, body: { action: 'return-note', memo: '   ' }
});
test('반납 메모 수정 — 빈 내용은 400', () => assertEqual(rmEmpty.status, 400));

/* 대여 중인 건은 반납 메모 수정 불가 · 메모 없이 반납 완료도 그대로 동작 */
const rmGame2 = await call(gamesApi, 'POST', { token: tokens[3], body: { name: '테스트 반납메모2', qty: 1 } });
const rmNeed2 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: rmGame2.data.game.id, qty: 1, useDate: TODAY } });
const rmAlloc2 = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(rmNeed2.data.need.id) }, body: { picks: [{ memberId: 3, qty: 1 }] }
});
const rmAlloc2Id = rmAlloc2.data.need.allocations.find(a => !a.isSelf).id;
const rmTooEarly = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAlloc2Id) }, body: { action: 'return-note', memo: '미리 적기' }
});
test('아직 반납 전인 건에는 반납 메모 수정 불가(409)', () => assertEqual(rmTooEarly.status, 409));

const rmNoMemo = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAlloc2Id) }, body: { action: 'status', state: 'returned' }
});
const rmRow3 = await sqlOne('SELECT memo FROM allocations WHERE id = ?', [rmAlloc2Id]);
test('메모를 비워두고 반납 완료 — 그대로 완료', () => {
  assertEqual(rmNoMemo.status, 200);
  assertEqual(rmNoMemo.data.allocation.state, 'returned');
  assertEqual(rmNoMemo.data.note, null, '특이사항 없음');
  assert(!String(rmRow3.memo || '').includes('반납:'), '빈 반납 메모 줄 없음');
});
const rmFirstNote = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(rmAlloc2Id) }, body: { action: 'return-note', memo: '부속품 확인 필요' }
});
const rmRow4 = await sqlOne('SELECT memo FROM allocations WHERE id = ?', [rmAlloc2Id]);
test('반납 메모 없이 끝낸 건에도 나중에 반납 메모 추가', () => {
  assertEqual(rmFirstNote.status, 200);
  assert(String(rmRow4.memo || '').includes('반납: 부속품 확인 필요'), '배정 메모: ' + rmRow4.memo);
  assertEqual(rmFirstNote.data.note.note, '부속품 확인 필요');
});

/* =====================================================================
   28. 본인 보유분도 대여 요청 → 대여 중 → 반납 완료 — 전체 현황 동기화
   ===================================================================== */
console.log('\n[28] 본인 보유분 3단계 — 3배너 · 현 위치 · 가용 수량');

// 강신미가 새 게임 2개를 갖고, 그중 1개를 자기가 쓰겠다고 신청합니다.
const sgGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 내보유통일', category: '수학', qty: 2 } });
const sgGameId = sgGame.data.game.id;
const sgPath = '/api/games?q=' + encodeURIComponent('테스트 내보유통일');
const sgBootBefore = await call(bootstrapApi, 'GET', { token: tokens[1] });
const sgLoansBefore = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });

const sgNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: sgGameId, qty: 1, useDate: TODAY } });
const sgSelf = (sgNeed.data.need.allocations || []).find(a => a.isSelf);
test('내 보유분 신청 — 대여 요청(reserved)으로 생성', () => {
  assertEqual(sgNeed.status, 201);
  assertEqual(sgNeed.data.selfUsed, 1);
  assert(sgSelf, '본인 배정');
  assertEqual(sgSelf.state, 'reserved');
  assertEqual(sgSelf.providerName, '강신미');
});

const sgGames1 = await call(gamesApi, 'GET', { token: tokens[1], path: sgPath });
const sgLoans1 = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const sgBoot1 = await call(bootstrapApi, 'GET', { token: tokens[1] });
test('전체 보유 게임 현황 — 📍 현 위치: 강신미 님 소유 → 강신미 님 (내 보유 사용) 대여 요청', () => {
  const g = sgGames1.data.games.find(x => x.id === sgGameId);
  assert(g, '게임 행');
  const w = (g.whereabouts || []).find(x => x.isSelf);
  assert(w, '현 위치 본인 줄');
  assertEqual(w.state, 'reserved');
  assertEqual(w.ownerName, '강신미');
  assertEqual(w.holderName, '강신미');
  assertEqual(w.qty, 1);
  assertEqual(g.available[1], 1, '가용 2 → 1');
});
test('3배너 — 대여 요청 +1 · bootstrap stats 도 같은 숫자', () => {
  assertEqual(sgLoans1.data.reservedCount, sgLoansBefore.data.reservedCount + 1, '대여 요청 배너 +1');
  assertEqual(sgBoot1.data.stats.reservedLoans, sgBootBefore.data.stats.reservedLoans + 1, 'bootstrap 대여 요청 +1');
  assertEqual(sgBoot1.data.stats.activeLoans, sgBootBefore.data.stats.activeLoans, '대여 중은 그대로');
  const row = sgLoans1.data.loans.find(l => l.id === sgSelf.id);
  assert(row, '현황 목록에 본인 보유분 건');
  assertEqual(row.relation, 'self');
  assertEqual(row.isSelf, true);
  assertEqual(row.ownerName, row.holderName);
  assertEqual(row.stateLabel, '대여 요청');
});
test('현황 패널 문구 — 소유 → 내 보유 사용', () => {
  assert(appJs.includes("' 님 (내 보유 사용) 대여 중"), '현 위치 본인 줄');
  assert(appJs.includes("' 님' + (self ? ' (내 보유 사용)' : ' · ' + label)"), '대여 현황 본인 줄');
});

const sgActivate = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(sgSelf.id) }, body: { action: 'status', state: 'active' }
});
const sgGames2 = await call(gamesApi, 'GET', { token: tokens[1], path: sgPath });
const sgLoans2 = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const sgBoot2 = await call(bootstrapApi, 'GET', { token: tokens[1] });
const sgFilter2 = await call(gamesApi, 'GET', { token: tokens[1], path: '/api/games?loan=active&limit=200' });
test('내 대여 관리에서 대여 중으로 변경 — 3배너·현 위치·표 필터에 같이 반영', () => {
  assertEqual(sgActivate.status, 200);
  assertEqual(sgActivate.data.allocation.state, 'active');
  assertEqual(sgLoans2.data.reservedCount, sgLoans1.data.reservedCount - 1, '대여 요청 -1');
  assertEqual(sgLoans2.data.count, sgLoans1.data.count + 1, '대여 중 +1');
  assertEqual(sgBoot2.data.stats.activeLoans, sgBoot1.data.stats.activeLoans + 1, 'bootstrap 대여 중 +1');
  assertEqual(sgBoot2.data.stats.reservedLoans, sgBoot1.data.stats.reservedLoans - 1, 'bootstrap 대여 요청 -1');
  const w = (sgGames2.data.games.find(x => x.id === sgGameId).whereabouts || []).find(x => x.isSelf);
  assert(w, '현 위치 유지');
  assertEqual(w.state, 'active');
  assert(sgFilter2.data.games.some(g => g.id === sgGameId), '대여 중 표 필터에도 포함');
});

const sgReturn = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(sgSelf.id) }, body: { action: 'status', state: 'returned' }
});
const sgGames3 = await call(gamesApi, 'GET', { token: tokens[1], path: sgPath });
const sgLoans3 = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const sgBoot3 = await call(bootstrapApi, 'GET', { token: tokens[1] });
test('반납 완료 — 가용 수량 원복 · 현 위치 정리 · 배너 이동', () => {
  assertEqual(sgReturn.status, 200);
  assertEqual(sgReturn.data.allocation.state, 'returned');
  assertEqual(sgReturn.data.availabilityRestored, true);
  const g = sgGames3.data.games.find(x => x.id === sgGameId);
  assertEqual(g.available[1], 2, '가용 1 → 2 원복');
  assertEqual((g.whereabouts || []).filter(x => x.isSelf).length, 0, '현 위치에서 정리');
  assertEqual(sgLoans3.data.count, sgLoans2.data.count - 1, '대여 중 -1');
  assertEqual(sgLoans3.data.returnedCount, sgLoans2.data.returnedCount + 1, '반납 완료 +1');
  assertEqual(sgBoot3.data.stats.activeLoans, sgBoot2.data.stats.activeLoans - 1, 'bootstrap 대여 중 -1');
  assertEqual(sgBoot3.data.stats.reservedLoans, sgBoot2.data.stats.reservedLoans, '대여 요청은 그대로');
});
const sgReturnedList = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans?state=returned' });
test('반납 완료 배너 목록에 본인 보유분 건도 남음', () => {
  const row = sgReturnedList.data.loans.find(l => l.id === sgSelf.id);
  assert(row, '반납 완료 목록');
  assertEqual(row.state, 'returned');
  assertEqual(row.relation, 'self');
});
const sgRentals = await call(allocationsApi, 'GET', { token: tokens[1], path: '/api/allocations?scope=self' });
test('내 대여 관리 — 내 보유분 사용 3건 모두 같은 3단계', () => {
  const row = (sgRentals.data.allocations || []).find(a => a.id === sgSelf.id);
  assert(row, '내 대여 관리 행');
  assertEqual(row.relation, 'self');
  assertEqual(row.state, 'returned');
});

/* =====================================================================
   29. 🛡️ 관리자 모드 — 입장 코드 · 대여 현황 리셋
   ===================================================================== */
console.log('\n[29] 관리자 모드 — 입장 코드 · 대여 현황 리셋');

const noAdminReset = await call(resetLoansApi, 'POST', { token: tokens[1], path: '/api/reset-loans', body: { scope: 'reserved' } });
test('관리자 모드가 아니면 리셋은 403', () => {
  assertEqual(noAdminReset.status, 403);
  assertEqual(noAdminReset.data.code, 'admin_required');
});
const badScope = await call(resetLoansApi, 'POST', { token: adminToken, path: '/api/reset-loans', body: { scope: 'nonsense' } });
test('없는 리셋 범위는 400', () => assertEqual(badScope.status, 400));

/* 준비 — 이민아(3) 게임 3개로 내 보유분 1개(대여 요청) + 대여 중 1건 + 반납 완료 1건 */
const rsGame = await call(gamesApi, 'POST', { token: tokens[3], body: { name: '테스트 리셋게임', qty: 3 } });
const rsGameId = rsGame.data.game.id;
const rsPath = '/api/games?q=' + encodeURIComponent('테스트 리셋게임');
const rsSelfNeed = await call(needsApi, 'POST', { token: tokens[3], body: { gameId: rsGameId, qty: 1, useDate: TODAY } });
const rsSelfAllocId = (rsSelfNeed.data.need.allocations || []).find(a => a.isSelf).id;
const rsBorrow = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: rsGameId, qty: 1, useDate: TODAY } });
const rsBorrowAlloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(rsBorrow.data.need.id) }, body: { picks: [{ memberId: 3, qty: 1 }] }
});
const rsActiveId = rsBorrowAlloc.data.need.allocations.find(a => !a.isSelf).id;
await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(rsActiveId) }, body: { action: 'status', state: 'active' } });
const rsBorrow2 = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: rsGameId, qty: 1, useDate: TODAY } });
const rsBorrow2Alloc = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(rsBorrow2.data.need.id) }, body: { picks: [{ memberId: 3, qty: 1 }] }
});
const rsReturnedId = rsBorrow2Alloc.data.need.allocations.find(a => !a.isSelf).id;
await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(rsReturnedId) }, body: { action: 'status', state: 'returned' } });

const rsHeldBefore = Number((await sqlOne('SELECT COUNT(*) AS n FROM holdings')).n);
const rsGamesBefore = Number((await sqlOne('SELECT COUNT(*) AS n FROM games')).n);
const rsUsageBefore = Number((await sqlOne('SELECT COUNT(*) AS n FROM usage_log')).n);
const rsAvailBefore = await call(gamesApi, 'GET', { token: tokens[3], path: rsPath });
test('리셋 전 — 대여 요청 포함 가용 3 → 1', () => {
  assertEqual(rsAvailBefore.data.games.find(g => g.id === rsGameId).available[3], 1);
});

const rsResetReserved = await call(resetLoansApi, 'POST', { token: adminToken, path: '/api/reset-loans', body: { scope: 'reserved' } });
const rsAvailAfterReserved = await call(gamesApi, 'GET', { token: tokens[3], path: rsPath });
const rsLeftReserved = await sqlOne("SELECT COUNT(*) AS n FROM allocations WHERE state = 'reserved'");
const rsSelfNeedRow = await sqlOne('SELECT COUNT(*) AS n FROM needs WHERE id = ?', [rsSelfNeed.data.need.id]);
test('대여 요청 리셋 — 그 상태만 비우고 원소유자 수량 원복', () => {
  assertEqual(rsResetReserved.status, 200);
  assert(rsResetReserved.data.removedAllocations >= 2, '지운 건수: ' + rsResetReserved.data.removedAllocations);
  assertEqual(Number(rsLeftReserved.n), 0, '대여 요청 0건');
  assertEqual(rsResetReserved.data.counts.reserved, 0);
  assertEqual(Number(rsSelfNeedRow.n), 0, '빈 신청도 함께 정리');
  assertEqual(rsAvailAfterReserved.data.games.find(g => g.id === rsGameId).available[3], 2, '본인 보유분 1개 원복');
  assert((rsAvailAfterReserved.data.games.find(g => g.id === rsGameId).whereabouts || []).every(w => w.state === 'active'), '대여 중은 그대로');
});

const rsResetActive = await call(resetLoansApi, 'POST', { token: adminToken, path: '/api/reset-loans', body: { scope: 'active' } });
const rsAvailAfterActive = await call(gamesApi, 'GET', { token: tokens[3], path: rsPath });
test('대여 중 리셋 — 대여 중만 비우고 가용 수량 원복', () => {
  assertEqual(rsResetActive.status, 200);
  assertEqual(rsResetActive.data.counts.active, 0);
  assertEqual(rsAvailAfterActive.data.games.find(g => g.id === rsGameId).available[3], 3, '가용 2 → 3');
  assertEqual((rsAvailAfterActive.data.games.find(g => g.id === rsGameId).whereabouts || []).length, 0, '현 위치 정리');
});

const rsResetReturned = await call(resetLoansApi, 'POST', { token: adminToken, path: '/api/reset-loans', body: { scope: 'returned' } });
test('반납 완료 리셋 — 반납 완료 목록만 비움', () => {
  assertEqual(rsResetReturned.status, 200);
  assert(rsResetReturned.data.removedAllocations >= 1);
  assertEqual(rsResetReturned.data.counts.returned, 0);
});

const rsFullReset = await call(resetLoansApi, 'POST', { token: adminToken, path: '/api/reset-loans', body: { scope: 'all' } });
const rsLeftAll = await sqlOne('SELECT COUNT(*) AS n FROM allocations');
const rsHeldAfter = Number((await sqlOne('SELECT COUNT(*) AS n FROM holdings')).n);
const rsGamesAfter = Number((await sqlOne('SELECT COUNT(*) AS n FROM games')).n);
const rsUsageAfter = Number((await sqlOne('SELECT COUNT(*) AS n FROM usage_log')).n);
const rsBootAfter = await call(bootstrapApi, 'GET', { token: tokens[1] });
const rsLoansAfter = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans' });
const rsAvailAfterAll = await call(gamesApi, 'GET', { token: tokens[3], path: rsPath });
test('전체 리셋 — 대여 0건 · 모든 게임 가용 수량 원복 · 보유/시트 이력 보존', () => {
  assertEqual(rsFullReset.status, 200);
  assertEqual(Number(rsLeftAll.n), 0, '배정 0건');
  assertEqual(rsFullReset.data.counts.reserved, 0);
  assertEqual(rsFullReset.data.counts.active, 0);
  assertEqual(rsFullReset.data.counts.returned, 0);
  assertEqual(rsHeldAfter, rsHeldBefore, 'holdings 그대로');
  assertEqual(rsGamesAfter, rsGamesBefore, '게임 목록 그대로');
  assertEqual(rsUsageAfter, rsUsageBefore, 'usage_log 그대로');
  assert(rsFullReset.data.preserved.holdings && rsFullReset.data.preserved.games && rsFullReset.data.preserved.usageLog, '보존 확인');
  assertEqual(rsBootAfter.data.stats.activeLoans, 0);
  assertEqual(rsBootAfter.data.stats.reservedLoans, 0);
  assertEqual(rsLoansAfter.data.loans.length, 0);
  assertEqual(rsAvailAfterAll.data.games.find(g => g.id === rsGameId).available[3], 3, '전부 원복');
});

/* 관리자 비밀번호 · 관리자 모드 종료 */
const adminPwWrong = await call(adminPasswordApi, 'POST', { token: adminToken, path: '/api/admin/password', body: { currentPassword: '9999', newPassword: 'admin5678' } });
test('관리자 비밀번호 변경 — 지금 비밀번호가 틀리면 401', () => assertEqual(adminPwWrong.status, 401));
const adminPwShort = await call(adminPasswordApi, 'POST', { token: adminToken, path: '/api/admin/password', body: { currentPassword: '1234', newPassword: '12' } });
test('새 관리자 비밀번호 4자 미만은 400', () => assertEqual(adminPwShort.status, 400));
const adminPwOk = await call(adminPasswordApi, 'POST', { token: adminToken, path: '/api/admin/password', body: { currentPassword: '1234', newPassword: 'admin5678' } });
test('관리자 비밀번호 변경 성공', () => assertEqual(adminPwOk.status, 200));
const reEnterOld = await call(adminEnterApi, 'POST', { token: tokens[1], path: '/api/admin/enter', body: { password: '1234' } });
const reEnterNew = await call(adminEnterApi, 'POST', { token: tokens[1], path: '/api/admin/enter', body: { password: 'admin5678' } });
test('바꾼 뒤에는 새 비밀번호로만 관리자 모드', () => {
  assertEqual(reEnterOld.status, 401);
  assertEqual(reEnterNew.status, 200);
});
await call(adminPasswordApi, 'POST', { token: adminToken, path: '/api/admin/password', body: { currentPassword: 'admin5678', newPassword: '1234' } });

const adminExit = await call(adminExitApi, 'POST', { token: adminToken, path: '/api/admin/exit' });
const bootAfterExit = await call(bootstrapApi, 'GET', { token: adminExit.data.token });
const resetAfterExit = await call(resetLoansApi, 'POST', { token: adminExit.data.token, path: '/api/reset-loans', body: { scope: 'all' } });
test('관리자 모드 종료 — 같은 본인 · 리셋은 다시 403', () => {
  assertEqual(adminExit.status, 200);
  assertEqual(adminExit.data.isAdmin, false);
  assertEqual(bootAfterExit.data.isAdmin, false);
  assert(bootAfterExit.data.me && bootAfterExit.data.me.id === 1, '본인 그대로');
  assertEqual(resetAfterExit.status, 403);
});

/* 화면 — 일반 설정에서는 입장 코드 카드가 없고, 관리자 탭은 관리자 모드에서만 */
test('화면 — 관리자 탭은 관리자 모드일 때만 · 일반 설정에는 입장 코드 카드 없음', () => {
  const settingsChunk = appJs.slice(appJs.indexOf('function renderSettings'), appJs.indexOf('function resetScopeButtonsHtml'));
  assert(!settingsChunk.includes('id="codeForm"'), '일반 설정에 코드 변경 카드 없음');
  assert(settingsChunk.includes('data-action="admin-open"'), '🛡️ 관리자 모드 켜기 버튼');
  assert(settingsChunk.includes('관리자 모드 사용 중'), '관리자일 때 표시');
  const resetChunk = appJs.slice(appJs.indexOf('function resetScopeButtonsHtml'), appJs.indexOf('function renderAdmin'));
  for (const s of ['reserved', 'active', 'returned', 'all']) {
    assert(resetChunk.includes("btn('" + s + "'"), '리셋 버튼 ' + s);
  }
  assert(appJs.includes("data-scope=\"All\"") || appJs.includes('data-scope="' + "' + scope + '"), '상태별 리셋 버튼');
  const adminChunk = appJs.slice(appJs.indexOf('function renderAdmin'), appJs.indexOf('function openAdminModal'));
  assert(adminChunk.includes('id="codeForm"'), '관리자 탭에 입장 코드 변경');
  assert(adminChunk.includes('id="adminPwForm"'), '관리자 비밀번호 변경');
  assert(adminChunk.includes('data-action="admin-exit"'), '관리자 모드 종료');
  assert(adminChunk.includes('resetScopeButtonsHtml()'), '대여 현황 리셋');
  assert(indexHtml.includes('id="adminTab"'), '상단 관리자 탭');
  assert(indexHtml.includes('tab-admin hidden'), '기본은 숨김');
  assert(appJs.includes("classList.toggle('hidden', !state.isAdmin)"), '관리자일 때만 보임');
  assert(appJs.includes('RESET_CONFIRM'), '확인창 문구');
  assert(appJs.includes('reset-loans'), '리셋 API 호출');
});

/* =====================================================================
   30. 대여 중은 반납 완료 전까지 매일 계속 '나가 있음' — 소유·현 위치 추적
   ===================================================================== */
console.log('\n[30] 대여 중 영속 추적 — use_date·due_date·isSelf 와 무관');

const FUTURE = addDays(TODAY, 10);
const LATER = addDays(TODAY, 40);

/* 최세현(5)이 2개 보유 — 강신미(1)가 10일 뒤 사용으로 1개 대여 요청 → 받아서 대여 중 */
const wtGame = await call(gamesApi, 'POST', { token: tokens[5], body: { name: '테스트 대여중추적', qty: 2 } });
const wtId = wtGame.data.game.id;
const wtPath = '/api/games?q=' + encodeURIComponent('테스트 대여중추적');
const wtNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: wtId, qty: 1, useDate: FUTURE } });
const wtPick = await call(allocateApi, 'POST', {
  token: tokens[1], params: { id: String(wtNeed.data.need.id) }, body: { picks: [{ memberId: 5, qty: 1 }] }
});
const wtAllocId = wtPick.data.need.allocations.find(a => !a.isSelf).id;
const wtBefore = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath });
test('대여 요청(reserved)은 전과 같이 날짜 기준 — 미래 신청은 오늘 가용을 줄이지 않음', () => {
  const g = wtBefore.data.games.find(x => x.id === wtId);
  assert(g, '게임 행');
  assertEqual(g.available[5], 2, '최세현 오늘 가용 2');
  assertEqual((g.onLoan || {})[1] || 0, 0, '아직 빌려온 수량 아님');
  const w = (g.whereabouts || []).find(x => x.allocationId === wtAllocId);
  assert(w, '현 위치 줄');
  assertEqual(w.state, 'reserved');
});

const wtAct = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(wtAllocId) }, body: { action: 'status', state: 'active' }
});
const wtToday = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath });
const wtFutureDay = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath + '&date=' + FUTURE });
const wtLater = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath + '&date=' + LATER });
test('대여 중(active)은 use_date 가 미래여도 오늘부터 원소유자 가용에서 빠짐', () => {
  assertEqual(wtAct.status, 200);
  assertEqual(wtAct.data.allocation.state, 'active');
  const g = wtToday.data.games.find(x => x.id === wtId);
  assertEqual(g.qty[5], 2, '보유 수량은 그대로 2');
  assertEqual(g.available[5], 1, '최세현 오늘 가용 2 → 1');
});
test('반납 예정일이 지난 뒤에도, 먼 미래 날짜에도 계속 나가 있음 (날짜 무관)', () => {
  const gF = wtFutureDay.data.games.find(x => x.id === wtId);
  const gL = wtLater.data.games.find(x => x.id === wtId);
  assertEqual(gF.available[5], 1, '사용일 당일도 가용 1');
  assertEqual(gL.available[5], 1, '반납 예정일(사용일+7일)이 한참 지난 40일 뒤에도 가용 1');
});
test('표 칸 — 빌려간 사람(강신미) 칸에 +N 대여 중, 원소유자(최세현) 칸은 가용 감소', () => {
  const g = wtLater.data.games.find(x => x.id === wtId);
  assertEqual(g.onLoan[1], 1, '강신미 칸 +1 대여 중');
  assertEqual(g.onLoan[5] || 0, 0, '최세현 칸에는 대여 중 없음');
  assertEqual(g.selfUse[1] || 0, 0, '본인 보유 사용 아님');
  assertEqual(g.available[5], 1, '원소유자 가용 감소');
  assertEqual(g.qty[1], 0, '빌린 사람 보유 수량은 0 그대로');
});
test('📍 현 위치 — 대여 중 배지는 날짜가 바뀌어도 매일 유지', () => {
  const g = wtLater.data.games.find(x => x.id === wtId);
  const w = (g.whereabouts || []).find(x => x.allocationId === wtAllocId);
  assert(w, '현 위치 유지');
  assertEqual(w.state, 'active');
  assertEqual(w.holderId, 1);
  assertEqual(w.ownerId, 5);
  assertEqual(w.isSelf, false);
  assertEqual(w.overdue, false);
  assertEqual(w.overdueDays, 0);
});

/* 대여 중인 1개는 다른 사람에게 다시 나가지 않음 */
const wtNeed2 = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: wtId, qty: 2, useDate: LATER } });
const wtOver = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(wtNeed2.data.need.id) }, body: { picks: [{ memberId: 5, qty: 2 }] }
});
test('대여 중으로 나가 있는 1개는 남에게 다시 배정되지 않음 (초과 배정 409)', () => {
  assertEqual(wtNeed2.status, 201);
  assertEqual(wtOver.status, 409);
  assertEqual(wtOver.data.code, 'over_capacity');
  assertEqual(wtOver.data.shortages[0].available, 1, '남은 1개만 가능');
});

/* 사용일 10일 전 · 반납 예정일 3일 전(기본 사용일+7일)으로 받은 대여 → 기한 지남 */
const PAST_USE = addDays(TODAY, -10);
const PAST_DUE = addDays(PAST_USE, 7);
const pdNeed = await call(needsApi, 'POST', { token: tokens[2], body: { gameId: wtId, qty: 1, useDate: PAST_USE } });
const pdPick = await call(allocateApi, 'POST', {
  token: tokens[2], params: { id: String(pdNeed.data.need.id) }, body: { picks: [{ memberId: 5, qty: 1 }] }
});
const pdAllocId = pdPick.data.need.allocations.find(a => !a.isSelf).id;
await call(allocationApi, 'PATCH', { token: tokens[2], params: { id: String(pdAllocId) }, body: { action: 'status', state: 'active' } });
const wtOverdue = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath });
const pdLoans = await call(loansApi, 'GET', { token: tokens[1], path: '/api/loans?state=active' });
test('반납 예정일이 지난 대여 중 — 가용은 그대로 빠져 있고 ⚠️ 반납 지연(D+3)', () => {
  const g = wtOverdue.data.games.find(x => x.id === wtId);
  assertEqual(g.available[5], 0, '최세현 가용 2 → 0 (둘 다 나가 있음)');
  assertEqual(g.onLoan[2], 1, '윤정연 칸 +1 대여 중');
  const w = (g.whereabouts || []).find(x => x.allocationId === pdAllocId);
  assert(w, '현 위치 유지');
  assertEqual(w.state, 'active');
  assertEqual(w.overdue, true, '기한 지남');
  assertEqual(w.overdueDays, 3, '반납 예정일(' + PAST_DUE + ')에서 3일 지남');
  const row = pdLoans.data.loans.find(l => l.id === pdAllocId);
  assert(row, '대여 현황 목록');
  assertEqual(row.overdue, true);
});

const pdReturn = await call(allocationApi, 'PATCH', {
  token: tokens[2], params: { id: String(pdAllocId) }, body: { action: 'status', state: 'returned' }
});
const wtAfterB = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath });
test('반납 완료한 1개만 원소유자에게 돌아오고, 나머지 대여 중은 그대로', () => {
  assertEqual(pdReturn.status, 200);
  const g = wtAfterB.data.games.find(x => x.id === wtId);
  assertEqual(g.available[5], 1, '가용 0 → 1 (강신미 건은 아직 대여 중)');
  assertEqual(g.onLoan[2] || 0, 0, '윤정연 +대여 중 사라짐');
  assertEqual(g.onLoan[1], 1, '강신미는 그대로');
  const ids = (g.whereabouts || []).map(w => w.allocationId);
  assertEqual(ids.includes(pdAllocId), false, '반납한 건은 현 위치에서 정리');
  assertEqual(ids.includes(wtAllocId), true, '대여 중인 건은 현 위치 유지');
});

const wtReturn = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(wtAllocId) }, body: { action: 'status', state: 'returned' }
});
const wtDone = await call(gamesApi, 'GET', { token: tokens[1], path: wtPath });
test('모두 반납 완료해야 원소유자 가용 2로 원복 · 현 위치 0 · 대여 중 표시 0', () => {
  assertEqual(wtReturn.status, 200);
  const g = wtDone.data.games.find(x => x.id === wtId);
  assertEqual(g.available[5], 2, '가용 1 → 2');
  assertEqual((g.whereabouts || []).length, 0, '현 위치 정리');
  assertEqual((g.onLoan || {})[1] || 0, 0, '대여 중 표시 사라짐');
});

/* 본인 보유분(내 보유 사용)도 같은 규칙 — isSelf 라고 예외 없음 */
const sfGame = await call(gamesApi, 'POST', { token: tokens[1], body: { name: '테스트 본인보유추적', qty: 2 } });
const sfId = sfGame.data.game.id;
const sfPath = '/api/games?q=' + encodeURIComponent('테스트 본인보유추적');
const sfNeed = await call(needsApi, 'POST', { token: tokens[1], body: { gameId: sfId, qty: 1, useDate: addDays(TODAY, 5) } });
const sfAlloc = (sfNeed.data.need.allocations || []).find(a => a.isSelf);
const sfBefore = await call(gamesApi, 'GET', { token: tokens[1], path: sfPath });
test('내 보유 사용(대여 요청)은 사용일 전에는 아직 차감되지 않음', () => {
  assert(sfAlloc, '본인 배정');
  assertEqual(sfBefore.data.games.find(g => g.id === sfId).available[1], 2);
});
await call(allocationApi, 'PATCH', { token: tokens[1], params: { id: String(sfAlloc.id) }, body: { action: 'status', state: 'active' } });
const sfAfter = await call(gamesApi, 'GET', { token: tokens[1], path: sfPath + '&date=' + addDays(TODAY, 30) });
test('본인 보유분도 대여 중이면 반납 완료 전까지 날짜와 상관없이 계속 빠져 있음', () => {
  const g = sfAfter.data.games.find(x => x.id === sfId);
  assertEqual(g.available[1], 1, '30일 뒤에도 가용 1');
  assertEqual(g.selfUse[1], 1, '내 보유 사용 중 1');
  assertEqual((g.onLoan || {})[1] || 0, 0, '빌려온 수량은 아님');
  const w = (g.whereabouts || []).find(x => x.isSelf);
  assert(w, '현 위치 본인 줄 유지');
  assertEqual(w.state, 'active');
});
const sfReturn = await call(allocationApi, 'PATCH', {
  token: tokens[1], params: { id: String(sfAlloc.id) }, body: { action: 'status', state: 'returned' }
});
const sfDone = await call(gamesApi, 'GET', { token: tokens[1], path: sfPath });
test('본인 보유분도 반납 완료를 눌러야 가용 2로 원복', () => {
  assertEqual(sfReturn.status, 200);
  const g = sfDone.data.games.find(x => x.id === sfId);
  assertEqual(g.available[1], 2, '가용 1 → 2');
  assertEqual(g.selfUse[1] || 0, 0, '내 보유 사용 표시 사라짐');
  assertEqual((g.whereabouts || []).length, 0, '현 위치 정리');
});

/* 화면 — 표 칸의 +N 대여 중 · 📍 현 위치의 반납 지연 */
test('화면 — 빌린 사람 칸에 `+N 대여 중` · 원소유자 칸의 가용 감소', () => {
  assert(appJs.includes("+' + onLoan + ' 대여 중"), '+N 대여 중 셀');
  assert(appJs.includes('class="onloan"'), 'onloan 클래스');
  assert(appJs.includes('item.onLoan'), 'API 의 onLoan 사용');
  assert(appCss.includes('td small.onloan'), 'onloan 스타일');
});
test('화면 — 반납 예정일이 지나면 📍 현 위치에 ⚠️ 반납 지연(D+N)', () => {
  assert(appJs.includes('⚠️ 반납 지연'), '경고 문구');
  assert(appJs.includes('w.overdue'), '서버 overdue 사용');
  assert(appJs.includes('overdueDays'), '지난 일수');
  assert(appCss.includes('.where-line.late'), '지연 줄 스타일');
});

/* 캐시 무력화 */
test('캐시 무력화 — app.css/app.js ?v=20261201_1', () => {
  assert(indexHtml.includes('app.css?v=20261201_1'), 'css 버전');
  assert(indexHtml.includes('app.js?v=20261201_1'), 'js 버전');
});

/* ---------------- 결과 ---------------- */
console.log('\n' + '─'.repeat(56));
if (failures.length) {
  console.log('실패 ' + failures.length + '건 / 통과 ' + passed + '건');
  for (const f of failures) console.log('  · ' + f.name + '\n    ' + f.error.stack.split('\n').slice(0, 4).join('\n    '));
  process.exit(1);
} else {
  console.log('전체 통과 — ' + passed + '개 테스트');
  process.exit(0);
}
