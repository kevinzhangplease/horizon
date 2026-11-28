import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isISODate, addMonths, windowFor } from '../lib/dates.mjs';
import { normalizeEvent, extractJsonArray, makeId } from '../scripts/lib/validate.mjs';
import { mergeTopic, applyVerdicts, applyLinkResults, dedupe } from '../scripts/lib/merge.mjs';
import { buildICS, googleCalendarUrl } from '../lib/ics.mjs';
import { cleanTopics } from '../lib/topics.mjs';
import { ICON_NAMES, ICONS, iconSvg } from '../lib/icons.mjs';
import { readFileSync } from 'node:fs';

const today = '2026-11-27';
const win = { today, windowEnd: windowFor(today).end };
const base = { title: 'Monaco Grand Prix', status: 'confirmed', start: '2027-06-04', end: '2027-06-06', sourceUrl: 'https://f1.com/x' };

test('dates', () => {
  assert.ok(isISODate('2028-02-29'));
  assert.ok(!isISODate('2027-02-29'));
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(windowFor(today).end, '2027-11-27');
});

test('normalize: keeps good confirmed event', () => {
  const { event } = normalizeEvent(base, 'f1', win);
  assert.equal(event.status, 'confirmed');
  assert.equal(event.expectedMonth, '2027-06');
});

test('normalize: rejects past, beyond window, no title', () => {
  assert.equal(normalizeEvent({ ...base, start: '2026-10-01', end: null }, 'f1', win).reason, 'already over');
  assert.equal(normalizeEvent({ ...base, start: '2028-01-01', end: null }, 'f1', win).reason, 'beyond 12-month window');
  assert.equal(normalizeEvent({ ...base, title: ' ' }, 'f1', win).reason, 'missing title');
});

test('normalize: keeps event already under way', () => {
  assert.ok(normalizeEvent({ ...base, start: '2026-11-25', end: '2026-11-29' }, 'f1', win).event);
});

test('normalize: confirmed without source becomes tentative', () => {
  const { event } = normalizeEvent({ ...base, sourceUrl: null }, 'f1', win);
  assert.equal(event.status, 'tentative');
});

test('normalize: invalid date becomes tbd, never a guess', () => {
  const { event } = normalizeEvent({ ...base, start: '2027-06-31', expectedMonth: '2027-06' }, 'f1', win);
  assert.equal(event.status, 'tbd');
  assert.equal(event.start, null);
});

test('normalize: drops absurd end dates, rejects javascript: urls', () => {
  const { event } = normalizeEvent({ ...base, end: '2027-12-30', sourceUrl: 'javascript:alert(1)' }, 'f1', win);
  assert.equal(event.end, null);
  assert.equal(event.sourceUrl, null);
});

test('extractJsonArray handles fences and wrappers', () => {
  assert.deepEqual(extractJsonArray('Sure!\n```json\n[{"a":1}]\n```'), [{ a: 1 }]);
  assert.deepEqual(extractJsonArray('{"events":[1]}'), [1]);
  assert.equal(extractJsonArray('nothing here'), null);
});

test('ids are stable across title drift', () => {
  assert.equal(makeId('f1', 'Monaco Grand Prix 2027', '2027'), makeId('f1', 'Formula 1 Monaco GP', '2027'));
});

test('merge: matches drifting titles, flags moved dates, keeps then drops missing', () => {
  const runAt = '2026-11-27T00:00:00Z';
  const old = [
    { ...normalizeEvent(base, 'f1', win).event, firstSeen: 'x', verifiedAt: 'v' },
    { ...normalizeEvent({ ...base, title: 'Canadian Grand Prix', start: '2027-05-21', end: '2027-05-23' }, 'f1', win).event },
  ];
  const fresh = [normalizeEvent({ ...base, title: 'Formula 1 Monaco Grand Prix 2027', start: '2027-06-05', end: '2027-06-07' }, 'f1', win).event];
  const r1 = mergeTopic(old, fresh, { today, runAt });
  assert.equal(r1.events.length, 2);
  const monaco = r1.events.find((e) => e.title.includes('Monaco'));
  assert.equal(monaco.id, old[0].id);
  assert.equal(monaco.previousStart, '2027-06-04');
  assert.equal(r1.changed.length, 1);
  const canada = r1.events.find((e) => e.title.includes('Canadian'));
  assert.equal(canada.missedRuns, 1);
  const r2 = mergeTopic(r1.events, fresh, { today, runAt });
  assert.equal(r2.events.length, 1, 'dropped after second missed run');
});

test('merge: unchanged confirmed date is not re-verified', () => {
  const e = { ...normalizeEvent(base, 'f1', win).event, verifiedAt: 'v' };
  const r = mergeTopic([e], [normalizeEvent(base, 'f1', win).event], { today, runAt: 'now' });
  assert.equal(r.changed.length, 0);
  assert.equal(r.events[0].verifiedAt, 'v');
});

test('dedupe keeps the most certain duplicate', () => {
  const a = normalizeEvent({ ...base, status: 'tentative' }, 'f1', win).event;
  const b = normalizeEvent(base, 'f1', win).event;
  assert.equal(dedupe([a, b])[0].status, 'confirmed');
});

test('verdicts: only "agree" stays confirmed', () => {
  const evs = ['agree', 'disagree', 'unsure'].map((v, i) => ({ ...normalizeEvent(base, 'f1', win).event, id: String(i) }));
  applyVerdicts(evs, [{ id: '0', verdict: 'agree' }, { id: '1', verdict: 'disagree' }], 'now');
  assert.deepEqual(evs.map((e) => e.status), ['confirmed', 'tentative', 'tentative']);
});

test('dead source link downgrades confirmed', () => {
  const e = normalizeEvent(base, 'f1', win).event;
  applyLinkResults([e], new Map([[e.sourceUrl, { ok: false }]]));
  assert.equal(e.status, 'tentative');
});

test('ics: all-day end is exclusive, tbd excluded, text escaped', () => {
  const e = normalizeEvent({ ...base, title: 'A, B; C' }, 'f1', win).event;
  const tbd = normalizeEvent({ title: 'X', status: 'tbd', expectedMonth: '2027-05' }, 'f1', win).event;
  const ics = buildICS([e, tbd], { f1: { name: 'Formula 1' } });
  assert.match(ics, /DTSTART;VALUE=DATE:20270604/);
  assert.match(ics, /DTEND;VALUE=DATE:20270607/);
  assert.ok(ics.includes('A\\, B\\; C'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
});

test('ics: timed event and google link', () => {
  const e = normalizeEvent({ ...base, end: null, startTimeUtc: '13:00' }, 'f1', win).event;
  assert.match(buildICS([e]), /DTSTART:20270604T130000Z/);
  assert.match(googleCalendarUrl(e, 'Formula 1'), /dates=20270604T130000Z%2F20270604T150000Z/);
});

test('cleanTopics validates and tracks rule changes', () => {
  const prev = [{ id: 'f1', name: 'F1', rules: 'old', ignore: '', updatedAt: 'then' }];
  const out = cleanTopics([
    { id: 'f1', name: 'F1', rules: 'old', ignore: '' },
    { name: 'Cricket World Cup!', rules: 'Finals', color: 'red' },
  ], prev, 'now');
  assert.equal(out[0].updatedAt, 'then');
  assert.equal(out[1].id, 'cricket-world-cup');
  assert.equal(out[1].updatedAt, 'now');
  assert.match(out[1].color, /^#[0-9A-F]{6}$/i); // invalid colour -> automatic palette colour
  assert.throws(() => cleanTopics([{ name: 'x', rules: '' }]));
});

test('different events that share generic words are never merged', () => {
  const mk = (title, start) => normalizeEvent({ title, status: 'confirmed', start, sourceUrl: 'https://a.com/x' }, 'bwf', win).event;
  const list = dedupe([
    mk('China Open (Super 1000)', '2027-09-02'),
    mk('Denmark Open (Super 1000)', '2027-10-14'),
    mk('Indonesia Open (Super 1000)', '2027-05-27'),
    mk('Sudirman Cup Finals', '2027-04-21'),
  ]);
  assert.equal(list.length, 4);
});

test('the same event under a drifting title is still merged', () => {
  const mk = (title) => normalizeEvent({ title, status: 'confirmed', start: '2027-06-04', sourceUrl: 'https://a.com/x' }, 'f1', win).event;
  assert.equal(dedupe([mk('Monaco Grand Prix'), mk('Formula 1 Monaco GP 2027')]).length, 1);
  assert.equal(dedupe([mk('All England Open'), mk('All England Open (Super 1000)')]).length, 1);
});

test('every saved topic has a valid icon, and icons are validated', () => {
  const topics = JSON.parse(readFileSync('data/topics.json', 'utf8')).topics;
  for (const t of topics) assert.ok(ICON_NAMES.includes(t.icon), `${t.id} has icon "${t.icon}"`);
  const out = cleanTopics([{ name: 'A', rules: 'x', icon: 'shuttlecock' }, { name: 'B', rules: 'x', icon: 'nonsense' }, { name: 'C', rules: 'x' }], [], 'now');
  assert.deepEqual(out.map((t) => t.icon), ['shuttlecock', 'calendar', 'calendar']);
  assert.match(iconSvg('does-not-exist'), /<svg/); // a typo never breaks the page
  assert.ok(Object.keys(ICONS).length >= 12);
});
