// Going / Not going from the day panel and the event card: "just this one, or the whole event / series?"
// Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));

// four quiet days in a row (no real events), so only our test events are on them
const all = (await (await fetch(base + '/data/events.json')).json()).events;
const busy = (x) => all.some((e) => e.start && e.start <= x && (e.end || e.start) >= x) || all.some((e) => (e.related || []).some((r) => r.date === x));
let n0 = 30;
for (; n0 < 320; n0++) if (![0, 1, 2, 3].some((k) => busy(day(n0 + k)))) break;
const [D0, D1, D2, D3] = [0, 1, 2, 3].map((k) => day(n0 + k));
const mk = (id, title, start, end, extra = {}) => ({ id, topicId: 'ns-events', title, status: 'confirmed', start, end, expectedMonth: start.slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now', ...extra });

const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.route('**/data/events.json', async (r) => {
  const doc = await (await r.fetch()).json();
  doc.events.push(
    mk('t--run', 'Test Three Day Run', D0, D2),
    mk('t--once', 'Test One Off', D3, null),
    mk('t--s1', 'Test Series One', D1, null, { series: 'Test Series' }),
    mk('t--s2', 'Test Series Two', D3, null, { series: 'Test Series' }));
  await r.fulfill({ json: doc });
});
const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('horizon:rsvp') || '{}'));
const popup = () => p.$('dialog[open] .scope-pop');
const popText = async () => (await p.textContent('dialog[open] .scope-pop')).replace(/\s+/g, ' ');
const pin = async (d) => { await p.goto(base + `/#v=calendar&d=${d}`, { waitUntil: 'networkidle' }); await p.waitForTimeout(500); };
const card = (title) => `.daycard .dp-row:has(.dp-title:text-is("${title}"))`;

await p.goto(base + '/', { waitUntil: 'networkidle' });
await p.evaluate(() => { localStorage.removeItem('horizon:rsvp'); localStorage.removeItem('horizon:rsvpT'); });

// ---- the day panel has two small buttons under the icon
await pin(D1);
await p.waitForTimeout(300);
const layout = await p.$eval(card('Test Three Day Run'), (e) => { const ic = e.querySelector('.dp-ic').getBoundingClientRect(); const bs = [...e.querySelectorAll('.dp-rb')].map((x) => [x.dataset.dayRsvp, x.getBoundingClientRect()]); return { kinds: bs.map((x) => x[0]), below: bs.every(([, r]) => r.top >= ic.bottom - 1), small: bs.every(([, r]) => r.width <= 24) }; });
check('day panel card has two small buttons (Going, Not going) under the icon', layout.kinds.join() === 'going,no' && layout.below && layout.small, JSON.stringify(layout));

// ---- a multi-day event asks: just this day, or all days
await p.click(`${card('Test Three Day Run')} [data-day-rsvp="going"]`);
await p.waitForTimeout(200);
check('a pop-up asks what the answer applies to', !!(await popup()));
const txt = await popText();
check('it offers this day and all days of the event', /Just .*\d/.test(txt) && txt.includes('All days of this event'), txt);
await p.click('[data-scope="day"]');
await p.waitForTimeout(300);
let s = await stored();
check('"Just this day" stores that day only', s[`t--run#${D1}`] === 'going' && s['t--run'] === undefined, JSON.stringify(s));
check('the pop-up closed', !(await popup()));
const pills = await p.$$eval(`.cal-cell[data-day="${D1}"] .pill`, (e) => e.map((x) => [x.textContent, x.className.includes('is-going')]));
const pills0 = await p.$$eval(`.cal-cell[data-day="${D0}"] .pill`, (e) => e.map((x) => [x.textContent, x.className.includes('is-going')]));
check('that day shows Going, the other days of the event do not', pills.some(([t, g]) => /Three Day/.test(t) && g) && pills0.some(([t, g]) => /Three Day/.test(t) && !g), JSON.stringify({ pills, pills0 }));
check('the day panel button shows it is pressed', (await p.getAttribute(`${card('Test Three Day Run')} [data-day-rsvp="going"]`, 'aria-pressed')) === 'true');

// ---- all days: replaces the day answer
await p.click(`${card('Test Three Day Run')} [data-day-rsvp="no"]`);
await p.waitForTimeout(200);
await p.click('[data-scope="event"]');
await p.waitForTimeout(300);
s = await stored();
check('"All days" stores the whole event and drops the one-day answer', s['t--run'] === 'no' && !Object.keys(s).some((k) => k.startsWith('t--run#')), JSON.stringify(s));

// ---- cancel does nothing
await p.click(`${card('Test Three Day Run')} [data-day-rsvp="going"]`);
await p.waitForTimeout(200);
await p.click('[data-scope-cancel]');
await p.waitForTimeout(200);
s = await stored();
check('Cancel changes nothing', s['t--run'] === 'no' && !(await popup()), JSON.stringify(s));

// ---- an event with no days or series to choose from just applies
await pin(D3);
await p.waitForTimeout(300);
await p.click(`${card('Test One Off')} [data-day-rsvp="going"]`);
await p.waitForTimeout(250);
s = await stored();
check('a one-off event is answered straight away, no pop-up', !(await popup()) && s['t--once'] === 'going', JSON.stringify(s));

// ---- a series: just this event, or all of them
await p.click(`${card('Test Series Two')} [data-day-rsvp="going"]`);
await p.waitForTimeout(200);
const stxt = await popText();
check('a series offers "just this one" and "all N events"', /Just this one/.test(stxt) && /All 2 events in “Test Series”/.test(stxt), stxt);
await p.click('[data-scope="series"]');
await p.waitForTimeout(300);
s = await stored();
check('"All events in the series" answers every member', s['t--s1'] === 'going' && s['t--s2'] === 'going', JSON.stringify(s));
await p.click(`${card('Test Series Two')} [data-day-rsvp="going"]`);
await p.waitForTimeout(200);
check('pressing the same answer again offers to remove it', (await popText()).includes('Remove'));
await p.click('[data-scope="series"]');
await p.waitForTimeout(300);
s = await stored();
check('removing it clears the whole series', s['t--s1'] === undefined && s['t--s2'] === undefined, JSON.stringify(s));

// ---- the event card (drawer) does the same
await p.evaluate(() => { localStorage.removeItem('horizon:rsvp'); localStorage.removeItem('horizon:rsvpT'); });
await p.goto(base + `/?fresh=1#e=t--run`, { waitUntil: 'networkidle' }); // a different address, so the page loads from scratch with the event card open
await p.click('#drawer [data-rsvp="going"]');
await p.waitForTimeout(200);
check('the event card asks too, and lets you pick a day', !!(await popup()) && !!(await p.$('dialog[open] #scopeDay')));
await p.fill('#scopeDay', D2);
await p.click('[data-scope="day"]');
await p.waitForTimeout(300);
s = await stored();
check('the picked day is stored', s[`t--run#${D2}`] === 'going', JSON.stringify(s));
check('the event card notes that the answer differs on some days', (await p.textContent('#drawer')).includes('Different on some days'));
await p.click('#drawer [data-rsvp="maybe"]');
await p.waitForTimeout(200);
await p.click('[data-scope="event"]');
await p.waitForTimeout(300);
s = await stored();
check('the event card can answer the whole event (Maybe)', s['t--run'] === 'maybe' && !Object.keys(s).some((k) => k.includes('#')), JSON.stringify(s));
check('"Mine" counts an event once', (await p.$eval('[data-mine-toggle] .count', (e) => e.textContent)) === '1');

// ---- opened from a day, the card knows which day
await pin(D1);
await p.waitForTimeout(300);
await p.click(`${card('Test Three Day Run')} .dp-title`);
await p.waitForTimeout(400);
await p.click('#drawer [data-rsvp="no"]');
await p.waitForTimeout(200);
check('opened from a day, the pop-up names that day (no date picker)', (await popText()).includes('Just') && !(await p.$('dialog[open] #scopeDay')));
await p.click('[data-scope-cancel]');

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
