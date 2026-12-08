// Runs the program on your own computer (not used on Netlify).
//
//   npm install      (once)
//   npm start        then open http://localhost:8888
//
// Serves /public, runs the real /api code against a private local database
// (the .pedigree-local folder in your home folder), and fakes the sign-in so every screen can be tried:
// sign in with any email; the password "viewer" or "editor" gives that access,
// anything else gives admin. Nothing here touches the live site.
//
// For the automated tests on Linux, setting PGHOST uses a local Postgres server instead.

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler } from '../netlify/lib/handler.mjs';

const PORT = Number(process.env.PORT || 8888);
const ROOT = fileURLToPath(new URL('../public/', import.meta.url));

async function openDatabase() {
  if (process.env.PGHOST) {
    const { createPsqlPool } = await import('./psql-pool.mjs');
    return createPsqlPool({ host: process.env.PGHOST, port: process.env.PGPORT || 5432, database: process.env.PGDATABASE || 'pedigree_dev' });
  }
  const { createLocalPool } = await import('./local-db.mjs');
  return createLocalPool();
}

let pool;
try {
  pool = await openDatabase();
} catch (err) {
  console.error(`\nCould not start: ${err.message}\n`);
  process.exit(1);
}

const users = [
  { id: 'u-admin', email: 'admin@example.com', role: 'admin', status: 'active' },
  { id: 'u-viewer', email: 'friend@example.com', role: 'viewer', status: 'invited' },
];
const tokenUser = (token) => {
  const m = /^dev-(admin|editor|viewer|none)-(.+)$/.exec(token || '');
  if (!m) return null;
  return { id: m[1] === 'admin' ? 'u-admin' : `u-${m[1]}`, email: m[2], role: m[1] === 'none' ? null : m[1] };
};

const handle = createHandler({
  pool,
  auth: { async getUser(req) { return tokenUser((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')); } },
  identityAdmin: {
    async list() { return users; },
    async invite(_req, email, role) { const u = { id: `u-${Date.now()}`, email, role, status: 'invited' }; users.push(u); return u; },
    async setRole(_req, id, role) { const u = users.find((x) => x.id === id); u.role = role; return u; },
    async remove(_req, id) { users.splice(users.findIndex((x) => x.id === id), 1); return true; },
  },
});

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      const body = await readBody(req);
      const r = await handle(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    if (url.pathname.startsWith('/.netlify/identity/')) {
      const body = (await readBody(req)).toString();
      const path = url.pathname.replace('/.netlify/identity', '');
      const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (path === '/token') {
        const p = new URLSearchParams(body);
        if (p.get('grant_type') === 'refresh_token') return send(200, { access_token: p.get('refresh_token'), refresh_token: p.get('refresh_token'), expires_in: 3600 });
        const pw = p.get('password');
        if (pw === 'wrong') return send(400, { error: 'invalid_grant', error_description: 'No user found with that email, or password invalid.' });
        const role = ['viewer', 'editor', 'none'].includes(pw) ? pw : 'admin';
        const t = `dev-${role}-${p.get('username')}`;
        return send(200, { access_token: t, refresh_token: t, expires_in: 3600 });
      }
      if (path === '/verify') { const t = 'dev-admin-invited@example.com'; return send(200, { access_token: t, refresh_token: t, expires_in: 3600 }); }
      if (path === '/user') { const u = tokenUser((req.headers.authorization || '').replace(/^Bearer\s+/i, '')); return u ? send(200, { id: u.id, email: u.email, app_metadata: { roles: [u.role] } }) : send(401, { msg: 'unauthorized' }); }
      if (path === '/recover' || path === '/logout') return send(200, {});
      return send(404, { msg: 'not found' });
    }
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = normalize(join(ROOT, rel));
    if (!file.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (err) {
    if (err.code === 'ENOENT') { res.writeHead(404); res.end('Not found'); return; }
    console.error(err);
    res.writeHead(500); res.end('Server error');
  }
}).on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`\nPort ${PORT} is already in use. Close the other window running the program, or run:  set PORT=8889 && npm start\n`);
  else console.error(err);
  process.exit(1);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Pedigree is running at  http://localhost:${PORT}`);
  console.log('  Sign in with any email. Password "viewer" or "editor" tries that access; anything else is admin.');
  console.log('  Press Ctrl+C to stop.\n');
});
