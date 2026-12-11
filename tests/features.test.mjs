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
  let r = ingest(root, { sports: [ev({}), ev({ title: 'Canadian Grand Prix', start: '2027-06-13' })] });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(read(root, 'data/changes.json').changes[0].type, 'new-topic');

  r = ingest(root, { sports: [ev({ start: '2027-06-07' }), ev({ title: 'Canadian Grand Prix', start: '2027-06-13' }), ev({ title: 'Miami Grand Prix', start: '2027-05-02' })] });
  const types = read(root, 'data/changes.json').changes.map((c) => `${c.type}:${c.title}`);
  assert.ok(types.includes('moved:Monaco Grand Prix'));
  assert.ok(types.includes('new:Miami Grand Prix'));

  // a partial run that reports only one event must not count the others as missing
  for (let i = 0; i < 3; i++) ingest(root, { sports: [ev({ start: '2027-06-07' })] }, ['--partial']);
  assert.equal(read(root, 'data/events.json').events.length, 3);
  // a normal run drops events that stay missing
  ingest(root, { sports: [ev({ start: '2027-06-07' })] });
  ingest(root, { sports: [ev({ start: '2027-06-07' })] });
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
  const base = { topicId: 'sports', status: 'confirmed', end: null, sourceUrl: 'https://x.com', verifiedAt: 'now', expectedMonth: '2026-11', missedRuns: 0 };
  writeFileSync(path.join(root, 'data/events.json'), JSON.stringify({ generatedAt: null, window: null, topics: {}, events: [
    { ...base, id: 'sports--recent--2026', title: 'Recent GP', start: '2026-11-25' },
    { ...base, id: 'sports--old--2026', title: 'Old GP', start: '2026-11-18' },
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
  const r = run(root, 'scripts/event.mjs', ['add', '--topic', 'sports', '--title', 'Dinner', '--start', '2027-02-01', '--time', '18:30', '--tz', 'Europe/Madrid']);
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
  const mk = (title) => ({ topicId: 'entertainment', id: title, title, status: 'tbd', start: null, expectedMonth: '2027-09' });
  const out = dedupe([mk('Toronto International Film Festival 2027'), mk('Vancouver International Film Festival 2027'), mk('Venice Film Festival 2027')]);
  assert.equal(out.length, 3);
  assert.equal(dedupe([mk('Monaco Grand Prix'), mk('Monaco GP 2027')]).length, 1); // real duplicates still collapse
});

test('family details, watch and result fields are kept and cleaned', async () => {
  const { normalizeEvent } = await import('../scripts/lib/validate.mjs');
  const win = { today: '2026-11-28', windowEnd: '2027-11-28' };
  const e = normalizeEvent({ title: 'Lights', status: 'confirmed', start: '2026-12-05', sourceUrl: 'https://x.ca', sourceChecked: true,
    kids: true, annual: true, cost: 'Free', ages: 'All ages', setting: 'outdoor', watch: { text: 'Sportsnet (Canada)', url: 'https://sportsnet.ca' }, result: { text: 'Won 3-1', url: 'javascript:alert(1)' } }, 'ns-events', win).event;
  assert.equal(e.kids, true);
  assert.equal(e.annual, true);
  assert.equal(e.cost, 'Free');
  assert.equal(e.setting, 'outdoor');
  assert.equal(e.watch.url, 'https://sportsnet.ca');
  assert.equal(e.result.url, null, 'unsafe links are dropped');
  const bad = normalizeEvent({ title: 'X', status: 'tbd', expectedMonth: '2027-03', setting: 'underwater', kids: 'yes' }, 'ns-events', win).event;
  assert.ok(!bad.setting && !bad.kids);
});

test('annual events get a next-year placeholder when they end; one-off events do not', async () => {
  const { rollForward } = await import('../scripts/lib/merge.mjs');
  const opts = { today: '2026-12-20', windowEnd: '2027-12-20', runAt: 'now' };
  const ended = [
    { id: 'ns-events--spirit--2026', topicId: 'ns-events', title: 'Spirit of the Season Festival', status: 'confirmed', start: '2026-11-28', end: null, annual: true, kids: true, setting: 'outdoor' },
    { id: 'sports--abu-dhabi--2026', topicId: 'sports', title: 'Abu Dhabi Grand Prix 2026', status: 'confirmed', start: '2026-12-06', end: null, annual: true },
    { id: 'elections--spain--2026', topicId: 'elections', title: 'Spain general election', status: 'confirmed', start: '2026-11-29', end: null },
  ];
  const out = rollForward(ended, [], opts);
  assert.equal(out.length, 2);
  const spirit = out.find((x) => x.title.startsWith('Spirit'));
  assert.equal(spirit.expectedMonth, '2027-11');
  assert.equal(spirit.status, 'tbd');
  assert.equal(spirit.expectedBasis, '2026 edition: 2026-11-28');
  assert.equal(spirit.kids, true);
  assert.equal(out.find((x) => x.topicId === 'sports').title, 'Abu Dhabi Grand Prix 2027', 'the year in the title moves on');
  // no duplicate if next year's event is already known
  const have = [{ topicId: 'ns-events', id: 'x', title: 'Spirit of the Season Festival', status: 'tbd', expectedMonth: '2027-11', start: null }];
  assert.equal(rollForward(ended.slice(0, 1), have, opts).length, 0);
  // beyond the 12-month window: left for a later update
  assert.equal(rollForward([{ ...ended[0], start: '2026-12-28' }], [], { ...opts, today: '2027-01-05', windowEnd: '2028-01-05' }).length, 1);
  assert.equal(rollForward([{ ...ended[0], start: '2026-12-28' }], [], { ...opts, today: '2027-01-05', windowEnd: '2027-06-05' }).length, 0);
});

test('ingest rolls annual events forward end to end', () => {
  const root = scratch();
  writeFileSync(path.join(root, 'data/events.json'), JSON.stringify({ generatedAt: null, window: null, topics: {}, events: [
    { id: 'sports--old--2026', topicId: 'sports', title: 'Old Grand Prix', status: 'confirmed', start: '2026-11-10', end: null, annual: true, expectedMonth: '2026-11', sourceUrl: 'https://x.com', verifiedAt: 'now', missedRuns: 0 },
  ] }));
  const r = run(root, 'scripts/ingest.mjs', ['--rebuild']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Next year's placeholder: Old Grand Prix \(2027-11\)/);
  const ev = read(root, 'data/events.json').events;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].autoRolled, true);
  assert.ok(read(root, 'data/changes.json').changes.some((c) => /rolled over/.test(c.to)));
});

test('school and holiday layer is valid', () => {
  const doc = JSON.parse(readFileSync('data/calendar-layer.json', 'utf8'));
  let prev = '';
  for (const d of doc.days) {
    assert.ok(isISODate(d.start) && (!d.end || (isISODate(d.end) && d.end > d.start)), `bad dates for ${d.label}`);
    assert.ok(['holiday', 'break', 'pd', 'note'].includes(d.kind), `bad kind for ${d.label}`);
    assert.ok(d.label && doc.sources[d.source], `${d.label}: missing label or source`);
    assert.ok(d.start >= prev, 'days must be in date order'); prev = d.start;
  }
});

test('school feed: days off are picked out of the real calendar, noise is left out', async () => {
  const { parseSchoolICS } = await import('../lib/schoolcal.mjs');
  const days = parseSchoolICS(readFileSync('tests/fixtures/school.sample.ics', 'utf8'));
  const on = (d) => days.filter((x) => x.start === d);
  assert.equal(on('2026-11-23')[0].kind, 'pd');
  assert.match(on('2026-11-23')[0].label, /School-based Pro-D/);
  assert.equal(on('2026-12-04').filter((x) => x.kind === 'pd').length, 1, 'duplicate feed entries for one day are merged');
  assert.match(on('2026-12-04')[0].label, /Curriculum/);
  const spring = days.find((x) => x.kind === 'break' && x.start === '2027-03-15');
  assert.equal(spring.end, '2027-03-26', 'the feed end date is exclusive');
  const conf = days.find((x) => x.label === 'Conferences');
  assert.deepEqual([conf.start, conf.end], ['2027-03-01', '2027-03-05']);
  assert.equal(days.find((x) => x.start === '2026-12-18').label, 'Last day before winter break');
  assert.equal(days.find((x) => x.start === '2027-02-24').label, 'Early dismissal 2 PM');
  assert.ok(!days.some((x) => /equinox|solstice|Diwali|Halloween|World/.test(x.label)), 'awareness days are ignored');
  assert.ok(days.every((x, i) => i === 0 || days[i - 1].start <= x.start), 'sorted by date');
  assert.deepEqual(parseSchoolICS('garbage'), []);
});

test('school endpoint returns the parsed days, and an error when the school site is down', async () => {
  const { default: handler } = await import('../api/school.js');
  const run = async (fetchImpl) => {
    const real = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler({}, res);
    globalThis.fetch = real;
    return res;
  };
  const ok = await run(async () => ({ ok: true, text: async () => readFileSync('tests/fixtures/school.sample.ics', 'utf8') }));
  assert.equal(ok.code, 200);
  assert.ok(ok.body.days.length > 20 && ok.body.fetchedAt);
  assert.match(ok.headers['Cache-Control'], /s-maxage=3600/);
  const down = await run(async () => { throw new Error('offline'); });
  assert.equal(down.code, 502);
  const html = await run(async () => ({ ok: true, text: async () => '<html>blocked</html>' }));
  assert.equal(html.code, 502, 'a page that is not a calendar is refused');
});

test('monthly series with similar titles are kept apart', async () => {
  const { dedupe } = await import('../scripts/lib/merge.mjs');
  const mk = (title, start) => ({ topicId: 'economy', id: title, title, status: 'confirmed', start, expectedMonth: start.slice(0, 7) });
  const out = dedupe([mk('Bank of Canada rate decision — January', '2027-01-27'), mk('Bank of Canada rate decision — March', '2027-03-03'), mk('Federal Reserve rate decision — January', '2027-01-27')]);
  assert.equal(out.length, 3);
  const race = dedupe([mk("UCI Road World Championships — elite women's road race", '2027-09-05'), mk("UCI Road World Championships — elite men's road race", '2027-08-29')]);
  assert.equal(race.length, 2);
});

test('sub-category is cleaned, kept, shown after the category and carried into calendar entries', async () => {
  const { catLabel } = await import('../lib/format.mjs');
  const { googleCalendarUrl } = await import('../lib/ics.mjs');
  const win = { today: '2026-11-29', windowEnd: '2027-11-28' };
  const { normalizeEvent } = await import('../scripts/lib/validate.mjs');
  const e = normalizeEvent({ title: 'Wimbledon 2027', status: 'tbd', expectedMonth: '2027-07', sub: '  Tennis ' }, 'sports', win).event;
  assert.equal(e.sub, 'Tennis');
  assert.equal(normalizeEvent({ title: 'Plain', status: 'tbd', expectedMonth: '2027-07' }, 'sports', win).event.sub, undefined);
  assert.equal(catLabel('Sports', 'Tennis'), 'Sports - Tennis');
  assert.equal(catLabel('Formula 1', undefined), 'Formula 1');
  assert.ok(decodeURIComponent(googleCalendarUrl({ title: 'X', status: 'confirmed', start: '2027-07-10' }, catLabel('Sports', 'Tennis')).replace(/\+/g, ' ')).includes('Sports - Tennis'));
});

test('news: a headline needs a https link, a recent real date and a summary; tracking tags do not make duplicates', async () => {
  const { cleanNewsItem, newsId, urlKey } = await import('../scripts/lib/news.mjs');
  const ctx = { today: '2026-11-28', eventIds: new Set(['sports--super-bowl-lxi--2027']) };
  const good = { title: 'Super Bowl LXI date and halftime show announced', source: 'ESPN', url: 'https://www.espn.com/nfl/story/abc?utm_source=x', publishedAt: '2026-11-26', summary: 'The league confirmed the game day and named the halftime performer.', eventId: 'sports--super-bowl-lxi--2027' };
  const ok = cleanNewsItem(good, 'sports', ctx);
  assert.ok(ok.item && ok.item.eventId === 'sports--super-bowl-lxi--2027' && ok.item.id.startsWith('sports--'));
  assert.equal(cleanNewsItem({ ...good, eventId: 'nope' }, 'sports', ctx).item.eventId, undefined, 'an unknown event id is dropped');
  assert.ok(cleanNewsItem({ ...good, url: 'http://insecure.example/a' }, 'sports', ctx).reason, 'http links are rejected');
  assert.ok(cleanNewsItem({ ...good, url: 'javascript:alert(1)' }, 'sports', ctx).reason);
  assert.match(cleanNewsItem({ ...good, publishedAt: '2026-09-01' }, 'sports', ctx).reason, /older/);
  assert.match(cleanNewsItem({ ...good, publishedAt: '2026-12-25' }, 'sports', ctx).reason, /future/);
  assert.ok(cleanNewsItem({ ...good, summary: '' }, 'sports', ctx).reason);
  assert.equal(urlKey('https://www.a.com/x/?utm_campaign=1#top'), urlKey('https://a.com/x'));
  assert.equal(newsId('sports', 'https://a.com/x?utm_source=1'), newsId('sports', 'https://www.a.com/x/'));
});

test('news: a listed category is replaced, others are kept until old, five per category, duplicates once', async () => {
  const { mergeNews } = await import('../scripts/lib/news.mjs');
  const it = (topicId, n, day, extra = {}) => ({ id: `${topicId}-${n}`, topicId, title: `Headline number ${n} for ${topicId}`, source: 'X', url: `https://x.com/${topicId}/${n}`, publishedAt: day, summary: 'A summary long enough to count.', ...extra });
  const ctx = { today: '2026-11-28', topicIds: new Set(['sports', 'tech']) };
  const existing = [it('sports', 1, '2026-11-20'), it('tech', 1, '2026-11-21'), it('tech', 2, '2026-10-01'), it('gone', 1, '2026-11-25')];
  const fresh = Array.from({ length: 7 }, (_, i) => it('sports', 10 + i, `2026-11-${20 + i}`)).concat([it('sports', 99, '2026-11-27', { url: 'https://x.com/sports/16?utm_source=a', title: 'Different title but same article' })]);
  const out = mergeNews(existing, { sports: fresh }, ctx);
  const sports = out.filter((x) => x.topicId === 'sports');
  assert.equal(sports.length, 5, 'five per category');
  assert.ok(!sports.some((x) => x.id === 'sports-1'), 'old headlines of a refreshed category are replaced');
  assert.equal(new Set(sports.map((x) => x.url.split('?')[0])).size, 5, 'the same article counts once');
  assert.deepEqual(out.filter((x) => x.topicId === 'tech').map((x) => x.id), ['tech-1'], 'unlisted category kept, but the 8-week-old one is dropped');
  assert.ok(!out.some((x) => x.topicId === 'gone'), 'a removed category disappears');
  assert.deepEqual(mergeNews(existing, { sports: [] }, ctx).filter((x) => x.topicId === 'sports').map((x) => x.id), ['sports-1'], 'an empty refresh keeps what was there');
});

test('news tool: saves valid headlines, rejects bad ones, and reports what it did', () => {
  const root = scratch();
  writeFileSync(path.join(root, 'data/news.json'), JSON.stringify({ generatedAt: null, items: [] }));
  const f = path.join(root, 'n.json');
  const good = { title: 'Wimbledon finals weekend moved after schedule change', source: 'BBC Sport', url: 'https://www.bbc.com/sport/tennis/1', publishedAt: '2026-11-27', summary: 'Organisers shifted the finals weekend by one day for broadcast reasons.' };
  writeFileSync(f, JSON.stringify({ sports: [good, { ...good, url: 'http://bad.example/x', title: 'Insecure link story here' }, { ...good, title: 'Old story that should not be accepted', url: 'https://www.bbc.com/o', publishedAt: '2026-01-01' }], nonsense: [good] }));
  const r = run(root, 'scripts/news.mjs', ['--findings', f, '--no-links']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /accepted 1/);
  assert.match(r.stdout, /rejected 2/);
  assert.match(r.stdout, /unknown category/);
  const news = read(root, 'data/news.json');
  assert.equal(news.items.length, 1);
  assert.ok(news.generatedAt);
});

test('data safety: every saved headline is valid, recent in shape, and within the per-category limit', () => {
  const { items } = JSON.parse(readFileSync('data/news.json', 'utf8'));
  const topics = new Set(JSON.parse(readFileSync('data/topics.json', 'utf8')).topics.map((t) => t.id));
  const counts = {};
  const urls = new Set();
  for (const x of items) {
    assert.ok(topics.has(x.topicId), `unknown category ${x.topicId}`);
    assert.match(x.url, /^https:\/\//);
    assert.ok(isISODate(x.publishedAt), `bad date on ${x.id}`);
    assert.ok(x.title && x.source && x.summary, `incomplete headline ${x.id}`);
    assert.ok(!urls.has(x.url), `duplicate link ${x.url}`); urls.add(x.url);
    counts[x.topicId] = (counts[x.topicId] || 0) + 1;
  }
  for (const [t, n] of Object.entries(counts)) assert.ok(n <= 5, `${t} has ${n} headlines`);
});

test('sync: answers merge by newest time, clears spread, and bad input is dropped', async () => {
  const { cleanItems, mergeItems, toItems, parseSyncCode, handleRsvp } = await import('../lib/rsvpsync.mjs');
  const now = 1_800_000_000_000;
  assert.deepEqual(cleanItems({ a: { v: 'going', t: now }, b: { v: 'perhaps', t: now }, 'bad id!': { v: 'no', t: now }, c: { v: null, t: now }, d: { v: 'no', t: now + 9e9 }, e: 5 }, now), { a: { v: 'going', t: now }, c: { v: null, t: now } });
  const { merged, changed } = mergeItems({ a: { v: 'going', t: 10 }, b: { v: 'no', t: 50 } }, { a: { v: 'no', t: 20 }, b: { v: 'going', t: 40 }, c: { v: 'maybe', t: 5 } });
  assert.ok(changed);
  assert.deepEqual(merged, { a: { v: 'no', t: 20 }, b: { v: 'no', t: 50 }, c: { v: 'maybe', t: 5 } }, 'the newer answer wins per event');
  assert.equal(mergeItems({ a: { v: 'going', t: 10 } }, { a: { v: null, t: 11 } }).merged.a.v, null, 'a clear is an answer too');
  assert.deepEqual(toItems({ a: 'going' }, { a: 7, b: 9 }), { a: { v: 'going', t: 7 }, b: { v: null, t: 9 } });
  assert.equal(toItems({ old: 'maybe' }, {}).old.t, 1, 'answers from before sync are the oldest');
  assert.equal(parseSyncCode('https://x.app/#sync=0123456789abcdef0123456789abcdef'), '0123456789abcdef0123456789abcdef');
  assert.equal(parseSyncCode('nonsense'), null);
  // the server logic, with a memory store
  const mem = {};
  const store = { read: async (k) => mem[k] || {}, write: async (k, v) => { mem[k] = v; } };
  const key = 'ab'.repeat(16);
  assert.equal((await handleRsvp({ k: 'short', items: {} }, store, now)).status, 400);
  assert.equal((await handleRsvp({ k: key, items: {} }, null, now)).status, 501, 'no storage connected yet');
  let r = await handleRsvp({ k: key, items: { x: { v: 'going', t: now - 5 } } }, store, now);
  assert.equal(r.status, 200);
  r = await handleRsvp({ k: key, items: { x: { v: 'no', t: now - 9 }, y: { v: 'maybe', t: now - 1 } } }, store, now);
  assert.deepEqual(r.body.items, { x: { v: 'going', t: now - 5 }, y: { v: 'maybe', t: now - 1 } }, 'an older answer does not overwrite a newer one');
  assert.deepEqual(Object.keys(mem), [key]);
  assert.equal((await handleRsvp({ k: key, items: {} }, { read: async () => { throw new Error('x'); }, write: async () => {} }, now)).status, 502);
});

test('answers for one day, a whole event or a series', async () => {
  const { effective, planChange, scopeChoices, seriesMembers, mineIds, isDayKey, baseId } = await import('../lib/rsvpscope.mjs');
  const run = { id: 'run', start: '2027-03-08', end: '2027-03-10' };
  const one = { id: 'one', start: '2027-03-12', end: null };
  const s1 = { id: 's1', start: '2027-04-01', end: null, series: 'S' };
  const s2 = { id: 's2', start: '2027-05-01', end: null, series: 'S' };
  const events = [run, one, s1, s2];
  assert.deepEqual(scopeChoices(events, run), ['day', 'event']);
  assert.deepEqual(scopeChoices(events, one), [], 'a single, unrelated event has nothing to choose');
  assert.deepEqual(scopeChoices(events, s1), ['event', 'series']);
  assert.equal(seriesMembers(events, one).length, 0);
  assert.equal(seriesMembers(events, s1).length, 2);
  // one day
  let r = {};
  const apply = (ops) => { for (const { key, value } of ops) { if (value) r[key] = value; else delete r[key]; } };
  apply(planChange(r, events, run, 'going', { scope: 'day', day: '2027-03-09' }));
  assert.deepEqual(r, { 'run#2027-03-09': 'going' });
  assert.equal(effective(r, 'run', '2027-03-09'), 'going');
  assert.equal(effective(r, 'run', '2027-03-08'), null, 'the other days are untouched');
  apply(planChange(r, events, run, 'going', { scope: 'day', day: '2027-03-09' }));
  assert.deepEqual(r, {}, 'the same answer again removes it');
  // a day answer beats the whole-event answer on that day only
  r = { run: 'going', 'run#2027-03-09': 'no' };
  assert.equal(effective(r, 'run', '2027-03-09'), 'no');
  assert.equal(effective(r, 'run', '2027-03-10'), 'going');
  // the whole event replaces one-day answers
  apply(planChange(r, events, run, 'maybe', { scope: 'event' }));
  assert.deepEqual(r, { run: 'maybe' });
  // the whole series
  r = { s1: 'going' };
  apply(planChange(r, events, s2, 'going', { scope: 'series' }));
  assert.deepEqual(r, { s1: 'going', s2: 'going' });
  apply(planChange(r, events, s2, 'going', { scope: 'series' }));
  assert.deepEqual(r, {}, 'everything already answered the same way: it clears the lot');
  // Mine counts an event once, whatever mix of whole-event and day answers it has
  assert.deepEqual([...mineIds({ run: 'going', 'run#2027-03-09': 'no', 'one#2027-03-12': 'maybe', s1: 'no' })].sort(), ['one', 'run']);
  assert.ok(isDayKey('x#2027-03-09') && !isDayKey('x#d0') && baseId('x#2027-03-09') === 'x');
});

test('series is kept through validation and re-saving', async () => {
  const { normalizeEvent } = await import('../scripts/lib/validate.mjs');
  const win = { today: '2026-11-28', windowEnd: '2027-11-28' };
  const e = normalizeEvent({ title: 'British Grand Prix', status: 'tbd', expectedMonth: '2027-07', series: '  Formula 1 Grand Prix ' }, 'sports', win).event;
  assert.equal(e.series, 'Formula 1 Grand Prix');
  const { mergeTopic } = await import('../scripts/lib/merge.mjs');
  const old = [{ ...e, id: 'sports--british--2027', firstSeen: 'x', lastSeen: 'x', missedRuns: 0 }];
  const fresh = [normalizeEvent({ title: 'British Grand Prix', status: 'tbd', expectedMonth: '2027-07' }, 'sports', win).event];
  const out = mergeTopic(old, fresh, { today: '2026-11-28', runAt: 'now' });
  assert.equal(out.events[0].series, 'Formula 1 Grand Prix', 'a re-save that forgets the series keeps it');
});
