#!/usr/bin/env node
// Local preview server. Serves the site and mocks the /api endpoints (PIN "1234").
//   node scripts/dev-server.mjs [--sample]   (--sample shows tests/fixtures/events.sample.json)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE = process.argv.includes('--sample');
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ics': 'text/calendar' };

const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/status') return json(res, 200, { configured: true, run: { status: 'completed', conclusion: 'success' } });
    if (req.headers['x-admin-pin'] !== '1234') return json(res, 401, { error: 'Wrong PIN' });
    if (url.pathname === '/api/topics') {
      let body = '';
      for await (const c of req) body += c;
      return json(res, 200, { ok: true, topics: JSON.parse(body).topics });
    }
    return json(res, 200, { ok: true, startedAt: new Date().toISOString() });
  }
  let file = url.pathname === '/' ? '/index.html' : url.pathname;
  if (SAMPLE && file === '/data/events.json') file = '/tests/fixtures/events.sample.json';
  const full = path.join(ROOT, path.normalize(file));
  if (!full.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try {
    const data = await readFile(full);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
}).listen(PORT, () => console.log(`Horizon preview on http://localhost:${PORT}${SAMPLE ? ' (sample data)' : ''}`));
