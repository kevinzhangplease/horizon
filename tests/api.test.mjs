import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

process.env.ADMIN_PIN = '4821';
process.env.GITHUB_TOKEN = 't';
process.env.GITHUB_REPO = 'me/horizon';

const calls = [];
globalThis.fetch = async (url, opts = {}) => {
  calls.push({ url, method: opts.method || 'GET', body: opts.body && JSON.parse(opts.body) });
  if (url.includes('/runs?') && globalThis.__busy) return new Response(JSON.stringify({ workflow_runs: [{ status: 'in_progress' }] }), { status: 200 });
  if (url.endsWith('/repos/me/horizon')) return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 });
  if (url.includes('/contents/') && (opts.method || 'GET') === 'GET') {
    const content = Buffer.from(JSON.stringify({ topics: [] })).toString('base64');
    return new Response(JSON.stringify({ content, sha: 'abc' }), { status: 200 });
  }
  return opts.method === 'POST' ? new Response(null, { status: 204 }) : new Response('{}', { status: 200 });
};

function req(method, pin, body) {
  const r = Readable.from([JSON.stringify(body || {})]);
  r.method = method; r.headers = pin ? { 'x-admin-pin': pin } : {};
  return r;
}
function res() {
  return { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
}

test('wrong PIN is refused and nothing is sent to GitHub', async () => {
  const { default: refresh } = await import('../api/refresh.js');
  calls.length = 0;
  const r = res();
  await refresh(req('POST', '0000'), r);
  assert.equal(r.statusCode, 401);
  assert.equal(calls.length, 0);
});

test('correct PIN starts the workflow for one topic', async () => {
  const { default: refresh } = await import('../api/refresh.js');
  calls.length = 0;
  const r = res();
  await refresh(req('POST', '4821', { topic: 'f1' }), r);
  assert.equal(r.statusCode, 202);
  const dispatch = calls.find((c) => c.url.endsWith('/actions/workflows/update.yml/dispatches'));
  assert.deepEqual(dispatch.body, { ref: 'main', inputs: { topic: 'f1' } });
});

test('saving topics commits cleaned JSON with the previous sha', async () => {
  const { default: topics } = await import('../api/topics.js');
  calls.length = 0;
  const r = res();
  await topics(req('POST', '4821', { topics: [{ name: 'Cricket', rules: 'World Cup final' }] }), r);
  assert.equal(r.statusCode, 200);
  const put = calls.find((c) => c.method === 'PUT');
  assert.equal(put.body.sha, 'abc');
  const saved = JSON.parse(Buffer.from(put.body.content, 'base64').toString());
  assert.equal(saved.topics[0].id, 'cricket');
});

test('GET on a write endpoint is refused', async () => {
  const { default: topics } = await import('../api/topics.js');
  const r = res();
  await topics(req('GET', '4821'), r);
  assert.equal(r.statusCode, 405);
});

test('refuses to start a second update while one is running', async () => {
  const { default: refresh } = await import('../api/refresh.js');
  globalThis.__busy = true;
  calls.length = 0;
  const r = res();
  await refresh(req('POST', '4821'), r);
  globalThis.__busy = false;
  assert.equal(r.statusCode, 409);
  assert.ok(!calls.some((c) => c.url.endsWith('/dispatches')));
});
