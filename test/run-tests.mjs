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
test('내 보유분에서 먼저 2개 차감', () => {
  assertEqual(need1.status, 201);
  assertEqual(need1.data.selfUsed, 2);
  assertEqual(need1.data.shortage, 0);
  assertEqual(need1.data.need.status, 'matched');
  assertEqual(need1.data.need.allocations.length, 1);
  assertEqual(need1.data.need.allocations[0].state, 'active');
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
test('이번 주 모임 — 내가 줄 게임 / 받을 게임 / 반납 목록', () => {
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
});

/* =====================================================================
   10. 설정 · 입장 코드 변경
   ===================================================================== */
console.log('\n[10] 설정 · 입장 코드 변경');
const settingsGet = await call(settingsApi, 'GET', { token: tokens[1] });
test('설정 조회 — 기본 코드 사용 중', () => {
  assertEqual(settingsGet.status, 200);
  assertEqual(settingsGet.data.customEntryCode, false);
  assert(!('entryCode' in settingsGet.data) && !('code' in settingsGet.data), '코드 원문은 내려주지 않음');
});
const wrongChange = await call(settingsApi, 'POST', { token: tokens[1], body: { action: 'change-code', currentCode: '9999', newCode: 'test5678' } });
test('현재 코드가 틀리면 변경 거부', () => assertEqual(wrongChange.status, 401));
const shortChange = await call(settingsApi, 'POST', { token: tokens[1], body: { action: 'change-code', currentCode: '1234', newCode: '12' } });
test('4자 미만 새 코드는 400', () => assertEqual(shortChange.status, 400));
const change = await call(settingsApi, 'POST', { token: tokens[1], body: { action: 'change-code', currentCode: '1234', newCode: 'test5678' } });
test('입장 코드 변경 성공', () => assertEqual(change.status, 200));
const oldCode = await call(enterApi, 'POST', { body: { code: '1234' } });
const newCode = await call(enterApi, 'POST', { body: { code: 'test5678' } });
test('이전 코드 401 · 새 코드 200', () => {
  assertEqual(oldCode.status, 401);
  assertEqual(newCode.status, 200);
});
const settingsAfter = await call(settingsApi, 'GET', { token: tokens[1] });
test('설정 화면에 코드 변경 표시', () => assertEqual(settingsAfter.data.customEntryCode, true));
await call(settingsApi, 'POST', { token: tokens[1], body: { action: 'change-code', currentCode: 'test5678', newCode: '1234' } });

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
