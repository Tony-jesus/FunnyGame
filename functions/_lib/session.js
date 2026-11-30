/**
 * boardgame-20 — 입장 코드와 세션 토큰 (서버 전용)
 * ------------------------------------------------------------------
 * · 입장 코드(기본 1234)는 D1 settings 에 솔트 + HMAC 해시로만 저장합니다.
 *   코드 원문은 어떤 응답에도 나가지 않습니다.
 * · 입장 성공 시 HMAC-SHA256 으로 서명한 세션 토큰을 발급합니다.
 *   token = base64url({v, memberId, iat, exp}) + '.' + HMAC(hex)
 *   memberId 는 '아직 아무도 고르지 않음'이면 null.
 * · 서명 키는 env.SESSION_SECRET 이 있으면 그것을, 없으면 D1 안에 한 번만
 *   만들어 둔 임의 값을 씁니다. (별도 환경변수 설정 없이 바로 동작)
 */

import { getSetting, setSetting, getMember } from './db.js';
import { JSON_HEADERS, fail } from './http.js';

const SECRET_KEY = 'sys_session_secret_v1';
const CODE_HASH_KEY = 'entry_code_hash';
const CODE_SALT_KEY = 'entry_code_salt';
const ADMIN_HASH_KEY = 'admin_code_hash';
const ADMIN_SALT_KEY = 'admin_code_salt';
const DEFAULT_CODE = '1234';
const DEFAULT_ADMIN_CODE = '1234';
export const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

function toHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return out;
}

function randomHex(bytes) {
  const arr = new Uint8Array(bytes || 32);
  crypto.getRandomValues(arr);
  return toHex(arr.buffer);
}

function b64urlEncode(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(value) {
  const s = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = s + (s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4)));
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(String(data)));
  return toHex(signature);
}

function safeEqual(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** 서명 키 — env 우선, 없으면 D1 에 최초 1회 생성 */
export async function getSessionSecret(env, db) {
  const fromEnv = env && typeof env.SESSION_SECRET === 'string' ? env.SESSION_SECRET.trim() : '';
  if (fromEnv) return fromEnv;
  let stored = await getSetting(db, SECRET_KEY, '');
  if (stored && stored.length >= 32) return stored;
  const generated = randomHex(32);
  await setSetting(db, SECRET_KEY, generated);
  stored = await getSetting(db, SECRET_KEY, '');
  return stored && stored.length >= 32 ? stored : generated;
}

/* ---------------- 입장 코드 ---------------- */

async function codeHash(secret, salt, code) {
  return hmacHex(secret, 'entry-code:' + salt + ':' + String(code).trim());
}

/** 기본 코드(1234)가 아직 없으면 만들어 둡니다. */
export async function ensureEntryCode(db, secret) {
  const existing = await getSetting(db, CODE_HASH_KEY, '');
  if (existing) return;
  const salt = randomHex(16);
  await setSetting(db, CODE_SALT_KEY, salt);
  await setSetting(db, CODE_HASH_KEY, await codeHash(secret, salt, DEFAULT_CODE));
}

export async function verifyEntryCode(db, secret, code) {
  const hash = await getSetting(db, CODE_HASH_KEY, '');
  const salt = await getSetting(db, CODE_SALT_KEY, '');
  if (!hash || !salt) return String(code).trim() === DEFAULT_CODE;
  return safeEqual(hash, await codeHash(secret, salt, code));
}

export async function changeEntryCode(db, secret, newCode) {
  const salt = randomHex(16);
  await setSetting(db, CODE_SALT_KEY, salt);
  await setSetting(db, CODE_HASH_KEY, await codeHash(secret, salt, newCode));
  await setSetting(db, 'entry_code_changed_at', new Date().toISOString());
}

/* ---------------- 관리자 모드 비밀번호 ----------------
 * · 입장 코드와 별개인 관리자 비밀번호(기본 1234)도 솔트 + HMAC 해시로만 저장합니다.
 * · 설정 → 🛡️ 관리자 모드 에서 한 번 더 확인하면 관리자 플래그가 붙은 토큰을 받습니다.
 */

async function adminCodeHash(secret, salt, code) {
  return hmacHex(secret, 'admin-code:' + salt + ':' + String(code).trim());
}

export async function ensureAdminCode(db, secret) {
  const existing = await getSetting(db, ADMIN_HASH_KEY, '');
  if (existing) return;
  const salt = randomHex(16);
  await setSetting(db, ADMIN_SALT_KEY, salt);
  await setSetting(db, ADMIN_HASH_KEY, await adminCodeHash(secret, salt, DEFAULT_ADMIN_CODE));
}

export async function verifyAdminCode(db, secret, code) {
  const hash = await getSetting(db, ADMIN_HASH_KEY, '');
  const salt = await getSetting(db, ADMIN_SALT_KEY, '');
  if (!hash || !salt) return String(code).trim() === DEFAULT_ADMIN_CODE;
  return safeEqual(hash, await adminCodeHash(secret, salt, code));
}

export async function changeAdminCode(db, secret, newCode) {
  const salt = randomHex(16);
  await setSetting(db, ADMIN_SALT_KEY, salt);
  await setSetting(db, ADMIN_HASH_KEY, await adminCodeHash(secret, salt, newCode));
  await setSetting(db, 'admin_code_changed_at', new Date().toISOString());
}

/* ---------------- 입장 시도 제한 ---------------- */
/* 10분 안에 10번 틀리면 10분 동안 잠급니다. (4자리 코드 대입 방지) */
const FAIL_LIMIT = 10;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

export async function checkEntryLock(db) {
  const raw = await getSetting(db, 'entry_fail', '');
  if (!raw) return { locked: false };
  try {
    const data = JSON.parse(raw);
    if (data && data.until && Number(data.until) > Date.now()) {
      return { locked: true, until: Number(data.until), count: Number(data.count) || 0 };
    }
  } catch (e) { /* 무시 */ }
  return { locked: false };
}

export async function noteEntryFail(db) {
  let data = { count: 0, first: Date.now(), until: 0 };
  try {
    const raw = await getSetting(db, 'entry_fail', '');
    if (raw) data = JSON.parse(raw) || data;
  } catch (e) { /* 무시 */ }
  if (!data.first || Date.now() - data.first > FAIL_WINDOW_MS) {
    data = { count: 0, first: Date.now(), until: 0 };
  }
  data.count = (Number(data.count) || 0) + 1;
  if (data.count >= FAIL_LIMIT) data.until = Date.now() + FAIL_WINDOW_MS;
  await setSetting(db, 'entry_fail', JSON.stringify(data));
  return data;
}

export async function clearEntryFail(db) {
  await setSetting(db, 'entry_fail', '');
}

/* ---------------- 토큰 ---------------- */

export async function createSessionToken(secret, memberId, isAdmin) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    memberId: memberId === undefined || memberId === null ? null : Number(memberId),
    iat: now,
    exp: now + TOKEN_TTL_SECONDS
  };
  if (isAdmin) payload.admin = true;
  const body = b64urlEncode(JSON.stringify(payload));
  const signature = await hmacHex(secret, body);
  return { token: body + '.' + signature, payload };
}

export async function verifySessionToken(secret, token) {
  const raw = String(token || '').trim();
  if (!raw || !secret) return null;
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = raw.slice(0, dot);
  const signature = raw.slice(dot + 1);
  if (!/^[0-9a-f]{64}$/i.test(signature)) return null;
  const expected = await hmacHex(secret, body);
  if (!safeEqual(expected, signature.toLowerCase())) return null;
  let payload;
  try { payload = JSON.parse(b64urlDecode(body)); } catch (e) { return null; }
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) return null;
  return payload;
}

/**
 * 요청의 Authorization 헤더를 검사합니다.
 * @returns {Promise<{ok:true, session:object, db:object, secret:string} | {ok:false, response:Response}>}
 */
export async function requireSession(context) {
  const env = (context && context.env) || {};
  const db = env.DB;
  if (!db || typeof db.prepare !== 'function') {
    return {
      ok: false,
      response: fail('D1 데이터베이스가 연결되지 않았습니다. Cloudflare Pages 설정의 D1 바인딩 이름이 DB 인지 확인해 주세요.', 500)
    };
  }
  const header = context && context.request && context.request.headers
    ? String(context.request.headers.get('Authorization') || '')
    : '';
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  if (!match) {
    return { ok: false, response: fail('입장이 필요합니다. 입장 코드를 입력해 주세요.', 401, { code: 'unauthorized' }) };
  }
  const secret = await getSessionSecret(env, db);
  const session = await verifySessionToken(secret, match[1]);
  if (!session) {
    return { ok: false, response: fail('입장 세션이 만료되었습니다. 다시 입장해 주세요.', 401, { code: 'unauthorized' }) };
  }
  return { ok: true, session, db, secret };
}

/** 세션에 '본인'이 선택되어 있어야 하는 API 용 */
export async function requireMember(context) {
  const auth = await requireSession(context);
  if (!auth.ok) return auth;
  if (!auth.session.memberId) {
    return { ok: false, response: fail('먼저 본인을 선택해 주세요.', 400, { code: 'member_required' }) };
  }
  const member = await getMember(auth.db, auth.session.memberId);
  if (!member) {
    return { ok: false, response: fail('멤버 정보를 찾을 수 없습니다. 다시 입장해 주세요.', 401, { code: 'member_missing' }) };
  }
  if (!member.active) {
    return { ok: false, response: fail('비활성화된 멤버입니다. 다른 멤버로 전환해 주세요.', 403, { code: 'member_inactive' }) };
  }
  return Object.assign({}, auth, { member });
}

/** 관리자 모드(비밀번호 확인 후 발급된 토큰) 전용 API */
export async function requireAdmin(context) {
  const auth = await requireMember(context);
  if (!auth.ok) return auth;
  if (!auth.session.admin) {
    return { ok: false, response: fail('관리자 모드에서만 할 수 있습니다. 설정에서 관리자 비밀번호를 입력해 주세요.', 403, { code: 'admin_required' }) };
  }
  return auth;
}

export { JSON_HEADERS };
