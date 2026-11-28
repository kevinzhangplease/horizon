import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isISODate, isISOMonth } from '../lib/dates.mjs';

const run = (root, script, args) => spawnSync('node', [script, ...args], { encoding: 'utf8', env: { ...process.env, HORIZON_ROOT: root, TODAY: '2026-11-28' } });
function scratch() {
  const root = mkdtempSync(path.join(tmpdir(), 'horizon-'));
  mkdirSync(path.join(root, 'data'));
  cpSync('data/topics.json', path.join(root, 'data/topics.json'));
  writeFileSync(path.join(root, 'data/events.json'), JSON.stringify({ generatedAt: null, window: null, topics: {}, events: [] }));
  return root;
}
const ev = (o) => ({ title: 'Monaco Grand Prix', status: 'confirmed', start: '2027-06-06', sourceUrl: 'https://www.formula1.com/x', sourceName: 'F1', sourceChecked: true, ...o });
const ingest = (root, findings, extra = []) => {
  const f = path.join(root, 'f.json');
  writeFileSync(f, JSON.stringify(findings));
  return run(root, 'scripts/ingest.mjs', ['--findings', f, '--no-links', ...extra]);
};
const read = (root, f) => JSON.parse(readFileSync(path.join(root, f), 'utf8'));

test('data safety: every saved event is valid and honestly labelled', () => {
  const { events } = JSON.parse(readFileSync('data/events.json', 'utf8'));
  const topics = new Set(JSON.parse(readFileSync('data/topics.json', 'utf8')).topics.map((t) => t.id));
  const ids = new Set();
  for (const e of events) {
    assert.ok(!ids.has(e.id), `duplicate id ${e.id}`); ids.add(e.id);
    assert.ok(topics.has(e.topicId), `${e.id}: unknown topic`);
    assert.ok(['confirmed', 'tentative', 'tbd'].includes(e.status), `${e.id}: bad status`);
    if (e.start) { assert.ok(isISODate(e.start), `${e.id}: bad start`); if (e.end) assert.ok(isISODate(e.end) && e.end > e.start, `${e.id}: bad end`); }
    else { assert.equal(e.status, 'tbd', `${e.id}: no date but not tbd`); assert.ok(isISOMonth(e.expectedMonth), `${e.id}: tbd needs expectedMonth`); }
    if (e.status === 'confirmed' && !e.personal) { assert.ok(e.sourceUrl, `${e.id}: confirmed without source`); assert.ok(e.verifiedAt, `${e.id}: confirmed but never verified`); }
    for (const r of e.related || []) assert.ok(r.label && (r.when || isISODate(r.date)), `${e.id}: bad related date`);
  }
});

test('changes feed records new, moved and removed events; partial runs leave the rest alone', () => {
  const root = scratch();
  let r = ingest(root, { f1: [ev({}), ev({ title: 'Canadian Grand Prix', start: '2027-06-13' })] });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(root, 'data/changes.json').changes[0].type, 'new-topic');

  r = ingest(root, { f1: [ev({ start: '2027-06-07' }), ev({ title: 'Canadian Grand Prix', start: '2027-06-13' }), ev({ title: 'Miami Grand Prix', start: '2027-05-02' })] });
  const types = read(root, 'data/changes.json').changes.map((c) => `${c.type}:${c.title}`);
  assert.ok(types.includes('moved:Monaco Grand Prix'));
  assert.ok(types.includes('new:Miami Grand Prix'));

  // a partial run that reports only one event must not count the others as missing
  for (let i = 0; i < 3; i++) ingest(root, { f1: [ev({ start: '2027-06-07' })] }, ['--partial']);
  assert.equal(read(root, 'data/events.json').events.length, 3);
  // a normal run drops events that stay missing
  ingest(root, { f1: [ev({ start: '2027-06-07' })] });
  ingest(root, { f1: [ev({ start: '2027-06-07' })] });
  assert.equal(read(root, 'data/events.json').events.length, 1);
  assert.ok(read(root, 'data/changes.json').changes.some((c) => c.type === 'removed'));
});

test('related deadlines, derived flag and expected basis are kept; per-topic feeds are written', () => {
  const root = scratch();
  const r = ingest(root, { planning: [
    ev({ title: 'LGMA Conference', start: '2027-06-15', end: '2027-06-17', derived: true,
      related: [{ label: 'Early-bird registration closes', date: '2027-04-30', sourceUrl: 'https://lgma.ca/x', sourceChecked: true }, { label: 'Past one', date: '2020-01-01' }] }),
    { title: 'UBCM Convention', status: 'tbd', expectedMonth: '2027-09', expectedBasis: '2026 edition: 14-18 Sep' },
  ] });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const events = read(root, 'data/events.json').events;
  const lgma = events.find((e) => e.title === 'LGMA Conference');
  assert.equal(lgma.derived, true);
  assert.equal(lgma.related.length, 1);
  assert.equal(events.find((e) => e.title === 'UBCM Convention').expectedBasis, '2026 edition: 14-18 Sep');
  assert.match(readFileSync(path.join(root, 'calendar-planning.ics'), 'utf8'), /Early-bird registration closes/);
  assert.ok(existsSync(path.join(root, 'calendar.ics')));
});

test('personal events survive research runs; rename keeps events attached', () => {
  const root = scratch();
  let r = run(root, 'scripts/event.mjs', ['add', '--topic', 'planning', '--title', 'My abstract due', '--start', '2027-02-01']);
  assert.match(r.stdout, /Added/, r.stderr);
  ingest(root, { planning: [ev({ title: 'LGMA Conference', start: '2027-06-15' })] });
  ingest(root, { planning: [ev({ title: 'LGMA Conference', start: '2027-06-15' })] });
  ingest(root, { planning: [ev({ title: 'LGMA Conference', start: '2027-06-15' })] });
  assert.ok(read(root, 'data/events.json').events.some((e) => e.personal), 'personal event kept');
  r = run(root, 'scripts/topics.mjs', ['rename', '--id', 'planning', '--to', 'bc-planning']);
  assert.match(r.stdout, /Renamed/);
  const events = read(root, 'data/events.json').events;
  assert.ok(events.every((e) => e.topicId === 'bc-planning' && e.id.startsWith('bc-planning--')));
  assert.ok(existsSync(path.join(root, 'calendar-bc-planning.ics')));
  assert.ok(!existsSync(path.join(root, 'calendar-planning.ics')));
});

test('finished events stay for 7 days, then go', () => {
  const root = scratch();
  const base = { topicId: 'f1', status: 'confirmed', end: null, sourceUrl: 'https://x.com', verifiedAt: 'now', expectedMonth: '2026-11', missedRuns: 0 };
  writeFileSync(path.join(root, 'data/events.json'), JSON.stringify({ generatedAt: null, window: null, topics: {}, events: [
    { ...base, id: 'f1--recent--2026', title: 'Recent GP', start: '2026-11-25' },
    { ...base, id: 'f1--old--2026', title: 'Old GP', start: '2026-11-18' },
  ] }));
  assert.equal(run(root, 'scripts/ingest.mjs', ['--rebuild']).status, 0);
  assert.deepEqual(read(root, 'data/events.json').events.map((e) => e.title), ['Recent GP']);
});

test('the in-app skills guide describes every skill', async () => {
  const { SKILLS } = await import('../lib/skills.mjs');
  const { readdirSync } = await import('node:fs');
  const folders = readdirSync('.claude/skills').filter((d) => existsSync(`.claude/skills/${d}/SKILL.md`)).sort();
  assert.deepEqual(SKILLS.map((s) => s.id).sort(), folders);
});

test('schedules file is valid and holds only Horizon tasks', () => {
  const doc = JSON.parse(readFileSync('data/schedules.json', 'utf8'));
  assert.ok(Array.isArray(doc.tasks));
  for (const t of doc.tasks) { assert.ok(t.name && t.schedule && typeof t.enabled === 'boolean'); assert.ok(!/session_|trig_|cse_/.test(JSON.stringify(t)), 'no private ids'); }
});

test('exact times: clock time + zone become an exact moment; calendar export uses it', async () => {
  const { normalizeEvent } = await import('../scripts/lib/validate.mjs');
  const { zonedToUtcMs } = await import('../lib/dates.mjs');
  const { buildICS } = await import('../lib/ics.mjs');
  const win = { today: '2026-11-28', windowEnd: '2027-11-28' };
  const base = { title: 'Madrid Final', status: 'confirmed', start: '2027-06-05', sourceUrl: 'https://x.es', sourceChecked: true };
  // Europe/Madrid is UTC+2 in June, Los Angeles is UTC-7
  assert.equal(new Date(zonedToUtcMs('2027-06-05', '21:00', 'Europe/Madrid')).toISOString(), '2027-06-05T19:00:00.000Z');
  assert.equal(new Date(zonedToUtcMs('2027-06-05', '21:00', 'America/Los_Angeles')).toISOString(), '2027-06-06T04:00:00.000Z');
  let e = normalizeEvent({ ...base, startTime: '21:00', endTime: '23:30', timeZone: 'Europe/Madrid' }, 'sports', win).event;
  assert.equal(e.startsAt, '2027-06-05T19:00:00Z');
  assert.equal(e.endsAt, '2027-06-05T21:30:00Z');
  assert.match(buildICS([e], {}), /DTSTART:20270605T190000Z[\s\S]*DTEND:20270605T213000Z/);
  // a time without a zone is ignored, not guessed
  e = normalizeEvent({ ...base, startTime: '21:00' }, 'sports', win).event;
  assert.ok(!e.startsAt && !e.startTime);
  // a bad zone is ignored too
  e = normalizeEvent({ ...base, startTime: '21:00', timeZone: 'Mars/Olympus' }, 'sports', win).event;
  assert.ok(!e.startsAt);
  // legacy UTC times still work
  e = normalizeEvent({ ...base, startTimeUtc: '13:00' }, 'sports', win).event;
  assert.equal(e.startsAt, '2027-06-05T13:00:00Z');
  // personal event with a time
  const root = scratch();
  const r = run(root, 'scripts/event.mjs', ['add', '--topic', 'f1', '--title', 'Dinner', '--start', '2027-02-01', '--time', '18:30', '--tz', 'Europe/Madrid']);
  assert.match(r.stdout, /Added/, r.stderr);
  assert.equal(read(root, 'data/events.json').events[0].startsAt, '2027-02-01T17:30:00Z');
});

test('data safety: a saved exact time always has a valid zone and matching UTC time', () => {
  const { events } = JSON.parse(readFileSync('data/events.json', 'utf8'));
  for (const e of events.filter((x) => x.startsAt)) {
    assert.ok(e.start && e.startsAt.startsWith('20'), `${e.id}: bad startsAt`);
    assert.equal(e.startsAt.slice(11, 16), e.timeUtc, `${e.id}: timeUtc mismatch`);
    if (e.startTime) assert.ok(e.timeZone, `${e.id}: time without zone`);
  }
});

test('different festivals that share generic words are not merged', async () => {
  const { dedupe } = await import('../scripts/lib/merge.mjs');
  const mk = (title) => ({ topicId: 'film', id: title, title, status: 'tbd', start: null, expectedMonth: '2027-09' });
  const out = dedupe([mk('Toronto International Film Festival 2027'), mk('Vancouver International Film Festival 2027'), mk('Venice Film Festival 2027')]);
  assert.equal(out.length, 3);
  assert.equal(dedupe([mk('Monaco Grand Prix'), mk('Monaco GP 2027')]).length, 1); // real duplicates still collapse
});
