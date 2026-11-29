import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applyVerification } from '../scripts/lib/verify.mjs';

const run = (root, script, args) => spawnSync('node', [script, ...args], {
  encoding: 'utf8', env: { ...process.env, HORIZON_ROOT: root, TODAY: '2026-11-28' },
});
function scratch() {
  const root = mkdtempSync(path.join(tmpdir(), 'horizon-'));
  mkdirSync(path.join(root, 'data'));
  cpSync('data/topics.json', path.join(root, 'data/topics.json'));
  writeFileSync(path.join(root, 'data/events.json'), JSON.stringify({ generatedAt: null, window: null, topics: {}, events: [] }));
  return root;
}
const ev = (o) => ({ title: 'Monaco Grand Prix', status: 'confirmed', start: '2027-06-04', end: '2027-06-06',
  sourceUrl: 'https://www.formula1.com/x', sourceName: 'F1', ...o });

test('verification rule: confirmed needs a checked source', () => {
  const mk = (o) => ({ status: 'confirmed', sourceUrl: 'https://a.com/x', notes: null, windowLabel: null, ...o });
  const cases = [
    [mk({ sourceChecked: true }), undefined, 'confirmed'],
    [mk({ sourceChecked: false }), { state: 'ok' }, 'tentative'], // a loading link alone never confirms a date
    [mk({ sourceChecked: false }), { state: 'unknown' }, 'tentative'],
    [mk({ sourceChecked: true }), { state: 'dead' }, 'tentative'],
    [mk({ status: 'tbd', sourceChecked: true }), undefined, 'tbd'],
  ];
  for (const [e, state, want] of cases) {
    applyVerification([e], new Map(state ? [[e.sourceUrl, state]] : []), 'now');
    assert.equal(e.status, want);
    assert.ok(!('sourceChecked' in e));
  }
});

test('topics tool: add, edit rules flags re-research, remove deletes its events', () => {
  const root = scratch();
  let r = run(root, 'scripts/topics.mjs', ['upsert', '--name', 'Cricket', '--rules', 'ICC World Cup final only']);
  assert.match(r.stdout, /Added topic "Cricket" \(id: cricket\)/);
  assert.match(r.stdout, /NEEDS_RESEARCH: cricket/);
  r = run(root, 'scripts/topics.mjs', ['upsert', '--id', 'cricket', '--color', '#16A34A']);
  assert.match(r.stdout, /Rules unchanged/);
  r = run(root, 'scripts/topics.mjs', ['upsert', '--id', 'cricket', '--rules', 'World Cup and Ashes']);
  assert.match(r.stdout, /NEEDS_RESEARCH/);

  const findings = path.join(root, 'f.json');
  writeFileSync(findings, JSON.stringify({ cricket: [ev({ title: 'ICC Final', sourceChecked: true })] }));
  r = run(root, 'scripts/ingest.mjs', ['--findings', findings, '--no-links']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  let doc = JSON.parse(readFileSync(path.join(root, 'data/events.json'), 'utf8'));
  assert.equal(doc.events[0].status, 'confirmed');
  assert.ok(doc.events[0].verifiedAt);
  assert.match(readFileSync(path.join(root, 'calendar.ics'), 'utf8'), /SUMMARY:ICC Final/);

  r = run(root, 'scripts/topics.mjs', ['remove', '--id', 'cricket']);
  assert.match(r.stdout, /Removed topic "Cricket" and its 1 event/);
  doc = JSON.parse(readFileSync(path.join(root, 'data/events.json'), 'utf8'));
  assert.equal(doc.events.length, 0);
  assert.ok(!readFileSync(path.join(root, 'calendar.ics'), 'utf8').includes('ICC Final'));
});

test('ingest: unchecked source is downgraded, bad items rejected, unknown topic skipped, never guesses', () => {
  const root = scratch();
  const findings = path.join(root, 'f.json');
  writeFileSync(findings, JSON.stringify({
    sports: [
      ev({ title: 'Canadian Grand Prix', start: '2027-05-21', end: '2027-05-23' }), // confirmed but source never checked
      ev({ title: 'Old Race', start: '2026-10-01', end: '2026-10-03', sourceChecked: true }),
      ev({ title: 'Far Future', start: '2029-01-01', end: null, sourceChecked: true }),
      { title: 'Vegas Grand Prix', status: 'tbd', start: '2027-06-31', expectedMonth: '2027-11' }, // impossible date
    ],
    nonsense: [],
  }));
  const r = run(root, 'scripts/ingest.mjs', ['--findings', findings, '--no-links']);
  assert.equal(r.status, 2, 'a skipped topic is reported as a problem');
  assert.match(r.stdout, /"nonsense" is not a topic/);
  const doc = JSON.parse(readFileSync(path.join(root, 'data/events.json'), 'utf8'));
  const byTitle = Object.fromEntries(doc.events.map((e) => [e.title, e]));
  assert.equal(byTitle['Canadian Grand Prix'].status, 'tentative');
  assert.equal(byTitle['Vegas Grand Prix'].status, 'tbd');
  assert.equal(byTitle['Vegas Grand Prix'].start, null);
  assert.ok(!byTitle['Old Race'] && !byTitle['Far Future']);
});

test('ingest --replace drops old events of that topic; default merge keeps them one round', () => {
  const root = scratch();
  const f = path.join(root, 'f.json');
  const write = (list) => writeFileSync(f, JSON.stringify({ sports: list }));
  write([ev({ title: 'Monaco Grand Prix', sourceChecked: true }), ev({ title: 'Canadian Grand Prix', start: '2027-05-21', end: '2027-05-23', sourceChecked: true })]);
  run(root, 'scripts/ingest.mjs', ['--findings', f, '--no-links']);
  write([ev({ title: 'Monaco Grand Prix', sourceChecked: true })]);
  run(root, 'scripts/ingest.mjs', ['--findings', f, '--no-links']);
  let doc = JSON.parse(readFileSync(path.join(root, 'data/events.json'), 'utf8'));
  assert.equal(doc.events.length, 2, 'missing event survives one run');
  run(root, 'scripts/ingest.mjs', ['--findings', f, '--no-links', '--replace']);
  doc = JSON.parse(readFileSync(path.join(root, 'data/events.json'), 'utf8'));
  assert.equal(doc.events.length, 1);
});
