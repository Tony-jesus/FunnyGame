/**
 * boardgame-20 — 공통 HTTP 도우미
 * ------------------------------------------------------------------
 * Cloudflare Pages Functions 에서 쓰는 JSON 응답·요청 본문 읽기 도우미입니다.
 * 이 파일은 functions/_lib/ 아래에 있어 라우트로 노출되지 않습니다.
 */

export const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, X-Requested-With, Authorization',
  'Access-Control-Max-Age': '86400'
};

export function json(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: JSON_HEADERS
  });
}

export function ok(body) {
  return json(Object.assign({ ok: true }, body || {}));
}

export function fail(message, status, extra) {
  return json(Object.assign({ ok: false, error: message }, extra || {}), status || 400);
}

export async function readJson(request) {
  if (!request || typeof request.json !== 'function') return {};
  try {
    const body = await request.json();
    return (body && typeof body === 'object') ? body : {};
  } catch (e) {
    return {};
  }
}

export function preflight() {
  return new Response(null, { status: 204, headers: JSON_HEADERS });
}

export function methodNotAllowed(allow) {
  return new Response(JSON.stringify({ ok: false, error: '지원하지 않는 메서드입니다.' }), {
    status: 405,
    headers: Object.assign({ Allow: allow || 'GET, POST' }, JSON_HEADERS)
  });
}

/** 문자열 정리 (앞뒤 공백 제거, 제어문자 제거) */
export function cleanText(value, maxLength) {
  let s = String(value === undefined || value === null ? '' : value);
  s = s.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (maxLength && s.length > maxLength) s = s.slice(0, maxLength);
  return s;
}

/** 저장된 시각(UTC ISO) → 한국 시간 'MM/DD HH:MM' */
export function kstStamp(value) {
  const text = String(value || '');
  if (!text) return '';
  const d = new Date(text);
  if (Number.isNaN(d.getTime())) return '';
  const k = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const p = n => String(n).padStart(2, '0');
  return p(k.getUTCMonth() + 1) + '/' + p(k.getUTCDate()) + ' ' + p(k.getUTCHours()) + ':' + p(k.getUTCMinutes());
}

/** 오늘 날짜(한국 시간) YYYY-MM-DD */
export function todayKst() {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

/** YYYY-MM-DD 형식인지 (실제 달력에 있는 날짜인지) */
export function isValidDate(value) {
  const s = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 그 날짜가 속한 주의 월요일 ~ 일요일 */
export function weekRange(dateStr) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = d.getUTCDay();               // 0=일 … 6=토
  const diffToMonday = (day + 6) % 7;      // 월요일까지 며칠 전인지
  const start = new Date(d.getTime() - diffToMonday * 86400000);
  const end = new Date(start.getTime() + 6 * 86400000);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10), monday: start };
}

export function clampInt(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
