import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { textFromContent, hostsFromContent, searchErrors, describeError, costOf, emptyUsage, addUsage } from '../scripts/lib/claude.mjs';

function run(extra, args = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'horizon-'));
  const out = path.join(dir, 'events.json');
  const r = spawnSync('node', ['scripts/update.mjs', '--dry-run', '--out', out, ...args], {
    env: { ...process.env, ANTHROPIC_API_KEY: 'sk-test', FETCH_MOCK: 'tests/fixtures/fetch-mock.mjs', GEMINI_PAUSE_MS: '0', TODAY: '2026-11-28', ...extra },
    encoding: 'utf8',
  });
  return { ...r, log: r.stdout + r.stderr, out };
}

test('content helpers', () => {
  const c = [
    { type: 'text', text: 'a' },
    { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://www.f1.com/x' }] },
    { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'too_many_requests' } },
    { type: 'text', text: 'b', citations: [{ url: 'https://fia.com/y' }] },
  ];
  assert.equal(textFromContent(c), 'ab');
  assert.deepEqual([...hostsFromContent(c)].sort(), ['f1.com', 'fia.com']);
  assert.deepEqual(searchErrors(c), ['too_many_requests']);
});

test('cost estimate: tokens + $10 per 1,000 searches', () => {
  const u = emptyUsage();
  addUsage(u, { input_tokens: 1_000_000, output_tokens: 100_000, server_tool_use: { web_search_requests: 100 } });
  assert.equal(costOf(u).toFixed(2), (2 + 1 + 1).toFixed(2));
});

test('describeError gives plain reasons and marks fatal ones', () => {
  assert.equal(describeError({ status: 401, message: 'x' }).fatal, true);
  assert.match(describeError({ status: 400, message: 'Your credit balance is too low' }).message, /no credit left/);
  assert.match(describeError({ status: 400, message: 'web search is not enabled' }).message, /switched off/);
  assert.equal(describeError({ status: 529, message: 'overloaded' }).fatal, false);
});

test('Claude run: uses Sonnet 5.5, continues paused searches, parses events, reports cost', () => {
  const r = run({ MOCK_MODE: 'pause' }, ['--topic', 'nfl-nba']);
  assert.equal(r.status, 0, r.log);
  assert.match(r.log, /AI: claude-sonnet-5-5/);
  assert.match(r.log, /Estimated cost of this run: ~\$/);
  const doc = JSON.parse(readFileSync(r.out, 'utf8'));
  const sb = doc.events.find((e) => e.title === 'Super Bowl LXI');
  assert.equal(sb.status, 'confirmed');
  assert.equal(doc.events.find((e) => e.title === 'NBA Finals').status, 'tbd');
});

test('no Anthropic credit: stops after the first topic with a clear reason', () => {
  const r = run({ MOCK_MODE: 'nocredit' });
  assert.notEqual(r.status, 0);
  assert.match(r.log, /no credit left/);
  assert.match(r.log, /Stopping this run early/);
  assert.equal((r.log.match(/▶/g) || []).length, 1);
});

test('spending cap: stops starting new topics once the estimate is exceeded', () => {
  const r = run({ MAX_SPEND_USD: '0.05' });
  assert.match(r.log, /Spending cap reached/);
  assert.ok((r.log.match(/▶/g) || []).length < 6);
});
