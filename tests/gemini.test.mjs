import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rankModels, classifyError } from '../scripts/lib/gemini.mjs';

test('rankModels prefers newest stable flash, skips lite/embedding', () => {
  const list = ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.8-flash-lite', 'gemini-4-flash-preview-11-2026',
    'gemini-flash-latest', 'gemini-4-pro', 'text-embedding-004'].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] }));
  assert.deepEqual(rankModels(list), ['gemini-4-flash-preview-11-2026', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-flash-latest']);
});

test('classifyError: zero quota moves on, short limits wait, bad key stops', () => {
  assert.equal(classifyError(429, 'limit: 0').action, 'next-model');
  assert.equal(classifyError(429, 'GenerateRequestsPerDayPerProjectPerModel').action, 'next-model');
  assert.deepEqual(classifyError(429, '"retryDelay": "20s"'), { action: 'retry', waitMs: 21000 });
  assert.equal(classifyError(404, '').action, 'next-model');
  assert.equal(classifyError(400, 'API key not valid').action, 'fatal');
});

test('replay of first live run: recovers by switching model, quickly', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'horizon-'));
  const out = path.join(dir, 'events.json');
  const started = Date.now();
  const log = execFileSync('node', ['scripts/update.mjs', '--dry-run', '--out', out, '--topic', 'nfl-nba'], {
    env: { ...process.env, GEMINI_API_KEY: 'test', FETCH_MOCK: 'tests/fixtures/fetch-mock.mjs', GEMINI_PAUSE_MS: '0', TODAY: '2026-11-28', GEMINI_MODEL: 'gemini-2.5-flash' },
    encoding: 'utf8',
  });
  assert.ok(Date.now() - started < 10000, 'should not sit in retry loops');
  assert.match(log, /gemini-2\.5-flash unavailable \(429/);
  assert.match(log, /using model gemini-3\.8-flash/);
  const doc = JSON.parse(readFileSync(out, 'utf8'));
  const sb = doc.events.find((e) => e.title === 'Super Bowl LXI');
  assert.equal(sb.status, 'confirmed');
  assert.equal(doc.events.find((e) => e.title === 'NBA Finals').status, 'tbd');
  assert.equal(doc.topics['nfl-nba'].lastError, null);
});

test('when every model has no quota: stops fast, explains, changes nothing', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'horizon-'));
  const out = path.join(dir, 'events.json');
  const started = Date.now();
  let log = '';
  try {
    execFileSync('node', ['scripts/update.mjs', '--dry-run', '--out', out], {
      env: { ...process.env, GEMINI_API_KEY: 'test', FETCH_MOCK: 'tests/fixtures/fetch-mock.mjs', MOCK_MODE: 'noquota', GEMINI_PAUSE_MS: '0', TODAY: '2026-11-28', GEMINI_MODEL: '' },
      encoding: 'utf8',
    });
  } catch (e) { log = e.stdout; }
  assert.ok(log, 'run should exit with failure');
  assert.ok(Date.now() - started < 10000, 'no long retry loops');
  assert.match(log, /Diagnosis: quota hit → search_grounding_free_tier_requests \[SearchGroundingFreeTier\] limit 0/);
  assert.match(log, /WORKS without web search/);
  assert.match(log, /Stopping/);
  assert.equal((log.match(/▶/g) || []).length, 1, 'should not grind through every topic');
});
