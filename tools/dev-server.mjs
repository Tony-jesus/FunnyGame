#!/usr/bin/env node
/**
 * boardgame-20 (FunnyGame) —— 로컬 미리보기 서버
 * ------------------------------------------------------------------
 * Cloudflare Pages Functions 를 똑같이 흉내 내서, wrangler 없이도
 * public/ 화면과 /api/* 를 그대로 띄워 봅니다.
 *
 * 실행:
 *   /workspace/tmp/nodejs/bin/node --experimental-sqlite tools/dev-server.mjs
 *   PORT=8788 FRESH=1 ... (포트 변경 / DB 새로 만들기)
 *
 * · DB 는 SQLite 파일(.dev/boardgame.sqlite)을 D1 처럼 감싼 것입니다.
 * · 화면 확인·스크린샷 촬영용이며, 배포에는 필요 없습니다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createMockD1 } from '../test/mock-d1.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const API_DIR = path.join(ROOT, 'functions', 'api');
const PORT = Number(process.env.PORT || 8787);
// 기본은 메모리 DB — 미리보기용이라 서버를 끄면 초기화됩니다.
// 파일로 남기고 싶으면 DB_FILE=.dev/boardgame.sqlite 로 실행하세요.
const DB_FILE = process.env.DB_FILE || ':memory:';
if (DB_FILE !== ':memory:') {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  if (process.env.FRESH === '1' && fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
}

const db = createMockD1(DB_FILE);
// 로컬 파일 DB는 문장마다 fsync 하면 첫 시드가 10초 넘게 걸립니다. 미리보기용이라 속도를 우선합니다.
try {
  db.__sqlite.exec('PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF;');
} catch (e) { /* 무시 */ }
const env = { DB: db };

/* ---------------- 라우트 표 만들기 ---------------- */
const routes = [];
function walk(dir, segments) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      walk(path.join(dir, entry.name), segments.concat(entry.name));
    } else if (entry.name.endsWith('.js')) {
      const name = entry.name.replace(/\.js$/, '');
      routes.push({
        pattern: segments.concat(name === 'index' ? [] : [name]),
        file: path.join(dir, entry.name)
      });
    }
  }
}
walk(API_DIR, []);
// 정적 경로를 먼저 맞춥니다. (/api/needs/batch 가 /api/needs/[id] 보다 먼저)
const dynamicCount = r => r.pattern.filter(p => p.startsWith('[') && p.endsWith(']')).length;
routes.sort((a, b) => dynamicCount(a) - dynamicCount(b) || b.pattern.length - a.pattern.length);

const modules = new Map();
async function loadModule(file) {
  if (!modules.has(file)) modules.set(file, await import(pathToFileURL(file).href));
  return modules.get(file);
}

function matchRoute(parts) {
  for (const route of routes) {
    if (route.pattern.length !== parts.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const p = route.pattern[i];
      if (p.startsWith('[') && p.endsWith(']')) params[p.slice(1, -1)] = decodeURIComponent(parts[i]);
      else if (p !== parts[i]) { ok = false; break; }
    }
    if (ok) return { route, params };
  }
  return null;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost:' + PORT);

    if (url.pathname.startsWith('/api/')) {
      const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
      const hit = matchRoute(parts);
      if (!hit) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '없는 API 경로입니다.' }));
        return;
      }
      const mod = await loadModule(hit.route.file);
      const handlerName = 'onRequest' + req.method.charAt(0) + req.method.slice(1).toLowerCase();
      const handler = mod[handlerName];
      if (!handler) {
        res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', Allow: Object.keys(mod).filter(k => k.startsWith('onRequest')).join(', ') });
        res.end(JSON.stringify({ ok: false, error: '지원하지 않는 메서드입니다.' }));
        return;
      }
      const body = (req.method === 'GET' || req.method === 'HEAD') ? undefined : await readBody(req);
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
      const request = new Request('http://localhost:' + PORT + req.url, { method: req.method, headers, body });
      const response = await handler({ request, env, params: hit.params });
      const buffer = Buffer.from(await response.arrayBuffer());
      const outHeaders = {};
      response.headers.forEach((v, k) => { outHeaders[k] = v; });
      res.writeHead(response.status, outHeaders);
      res.end(buffer);
      return;
    }

    let filePath = path.join(PUBLIC, decodeURIComponent(url.pathname));
    if (url.pathname === '/' || url.pathname === '') filePath = path.join(PUBLIC, 'index.html');
    if (!filePath.startsWith(PUBLIC)) { res.writeHead(403); res.end('forbidden'); return; }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(PUBLIC, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error(err);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: err.message }));
  }
});

server.listen(PORT, () => {
  console.log('FunnyGame 로컬 서버: http://localhost:' + PORT + '  (DB: ' + DB_FILE + ')');
  console.log('라우트 ' + routes.length + '개');
});
