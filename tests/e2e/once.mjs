// One-time events stand out and come first; events that run over several days fade slightly. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));
const mk = (id, topicId, title, start, end) => ({ id, topicId, title, status: 'confirmed', start, end, expectedMonth: start.slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now' });
const d = day(4);

const b = await chromium.launch();
const errs = [];
for (const [label, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { ...devices['Pixel 7'] }]]) {
  const p = await (await b.newContext(opts)).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/data/events.json', async (route) => {
    const doc = await (await route.fetch()).json();
    // the series belongs to the first category (higher priority), the one-time event to a later one
    doc.events.push(mk('t--series', 'sports', 'Test Series Run', d, day(6)), mk('t--once', 'cars', 'Test One Time Show', d, null));
    await route.fulfill({ json: doc });
  });
  await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
  const titles = () => p.$$eval('.row-title', (e) => e.map((x) => x.textContent.trim()).filter((t) => /^Test (Series Run|One Time Show)$/.test(t)));
  check(`${label}: a one-time event is listed above a series starting the same day, even from a lower-priority category`, (await titles()).join('|') === 'Test One Time Show|Test Series Run', (await titles()).join('|'));
  const once = await p.$eval('.row:has(.row-title:text-is("Test One Time Show"))', (r) => ({ cls: r.className, w: getComputedStyle(r.querySelector('.row-title')).fontWeight, o: getComputedStyle(r).opacity }));
  const series = await p.$eval('.row:has(.row-title:text-is("Test Series Run"))', (r) => ({ cls: r.className, o: getComputedStyle(r).opacity, w: getComputedStyle(r.querySelector('.row-title')).fontWeight }));
  check(`${label}: one-time event is marked and bold`, once.cls.includes('is-once') && Number(once.w) >= 700 && once.o === '1', JSON.stringify(once));
  // multi-day events are no longer faded (it made their text too faint); they are told apart by a plain (not bold) title and no coloured edge
  check(`${label}: a series event is marked, fully readable (not faded) and not bold`, series.cls.includes('is-series') && series.o === '1' && Number(series.w) < 700, JSON.stringify(series));

  if (label === 'desktop') {
    await p.goto(base + `/#v=week&w=${d}`, { waitUntil: 'networkidle' });
    await p.reload({ waitUntil: 'networkidle' });
    await p.waitForTimeout(300);
    const col = await p.$$eval(`.wk-col[data-day="${d}"] .wk-title`, (e) => e.map((x) => x.textContent.trim()).filter((t) => /^Test (Series Run|One Time Show)$/.test(t)));
    check('desktop: the week column lists the one-time event first', col.join('|') === 'Test One Time Show|Test Series Run', col.join('|'));
    const wk = await p.$$eval(`.wk-col[data-day="${d}"] .wk-ev`, (e) => e.filter((x) => /Test (Series Run|One Time Show)/.test(x.textContent)).map((x) => [x.className.includes('is-once') ? 'once' : 'series', getComputedStyle(x).opacity]));
    check('desktop: week cards carry the same marking (series not faded)', wk.some(([k]) => k === 'once') && wk.some(([k, o]) => k === 'series' && o === '1'), JSON.stringify(wk));
    await p.goto(base + `/#v=calendar&d=${d}`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(400);
    const cell = await p.$$eval(`.cal-cell[data-day="${d}"] .pill`, (e) => e.map((x) => [x.textContent.trim(), x.className.includes('is-once') ? 'once' : x.className.includes('is-series') ? 'series' : '']));
    const kinds = cell.map(([, k]) => k);
    const firstSeries = kinds.indexOf('series');
    check('desktop: month cell pills carry the marking and one-time ones come before any series pill', cell.some(([t, k]) => /One Time/.test(t) && k === 'once') && (firstSeries === -1 || kinds.slice(firstSeries).every((k) => k !== 'once')), JSON.stringify(cell));
    const tints = await p.$$eval(`.cal-cell[data-day="${d}"] .pill`, (e) => e.filter((x) => /Test (Series Run|One Time Show)/.test(x.textContent)).map((x) => [x.className.includes('is-once') ? 'once' : 'series', getComputedStyle(x).opacity, getComputedStyle(x).backgroundColor]));
    const alpha = (c) => Number((c.match(/[\d.]+(?=\))/) || [1])[0]);
    const [o1, s1] = [tints.find(([k]) => k === 'once'), tints.find(([k]) => k === 'series')];
    check('desktop: series pills are not faded but get a lighter tint than one-time pills', !!o1 && !!s1 && s1[1] === '1' && alpha(s1[2]) < alpha(o1[2]), JSON.stringify(tints));
  }
  await p.screenshot({ path: `/tmp/once-${label}.png` });
}
check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
