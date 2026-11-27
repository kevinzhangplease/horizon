// Shared helpers for the PIN-protected server functions.
import { timingSafeEqual, createHash } from 'node:crypto';

export const WORKFLOW_FILE = 'update.yml';

export function config() {
  return {
    pin: process.env.ADMIN_PIN || '',
    token: process.env.GITHUB_TOKEN || '',
    repo: process.env.GITHUB_REPO || '',
    branch: process.env.GITHUB_BRANCH || '',
  };
}

export function missingConfig() {
  const c = config();
  return ['ADMIN_PIN', 'GITHUB_TOKEN', 'GITHUB_REPO'].filter((k) =>
    !{ ADMIN_PIN: c.pin, GITHUB_TOKEN: c.token, GITHUB_REPO: c.repo }[k]);
}

const hash = (s) => createHash('sha256').update(String(s)).digest();

/** Constant-time PIN comparison, with a short delay on failure to slow guessing. */
export async function checkPin(req) {
  const { pin } = config();
  const given = req.headers['x-admin-pin'] || '';
  const ok = Boolean(pin) && timingSafeEqual(hash(given), hash(pin));
  if (!ok) await new Promise((r) => setTimeout(r, 1200));
  return ok;
}

export async function github(pathname, { method = 'GET', body } = {}) {
  const { token, repo } = config();
  const res = await fetch(`https://api.github.com/repos/${repo}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'horizon-events',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  return { ok: res.ok, status: res.status, data };
}

/** Branch to save to: GITHUB_BRANCH if set, otherwise the repo's default branch. */
export async function targetBranch() {
  const { branch } = config();
  if (branch) return branch;
  const r = await github('');
  return (r.ok && r.data?.default_branch) || 'main';
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

/** Guard used by every write endpoint. Returns true if the request may proceed. */
export async function guard(req, res, method = 'POST') {
  if (req.method !== method) { send(res, 405, { error: 'Method not allowed' }); return false; }
  const missing = missingConfig();
  if (missing.length) {
    send(res, 500, { error: `Site not fully set up. Missing in Vercel settings: ${missing.join(', ')}` });
    return false;
  }
  if (!(await checkPin(req))) { send(res, 401, { error: 'Wrong PIN' }); return false; }
  return true;
}
