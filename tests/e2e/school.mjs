// School days off and holidays are shaded and explained. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));

await p.goto(base + '/#v=calendar&m=2027-03&d=2027-03-16', { waitUntil: 'networkidle' });
await p.waitForTimeout(400);
check('spring break days are shaded in the month view', (await p.$$('.cal-page[data-ym="2027-03"] .cal-cell.lay-break')).length >= 10);
check('Good Friday is a holiday cell', (await p.$$('.cal-page[data-ym="2027-03"] .cal-cell[data-day="2027-03-26"].lay-holiday, .cal-page[data-ym="2027-03"] .cal-cell[data-day="2027-03-26"].lay-break')).length === 1);
check('day pane says why there is no school', (await p.textContent('.daycard')).includes('Spring break'));

await p.goto(base + '/#v=calendar&m=2027-02&d=2027-02-12', { waitUntil: 'networkidle' });
await p.waitForTimeout(300);
check('Pro-D day explained', (await p.textContent('.daycard')).includes('Pro-D'));

await p.click('[data-view="year"]');
await p.waitForTimeout(300);
check('year view shades days off', (await p.$$('.y-day.lay-holiday, .y-day.lay-break, .y-day.lay-pd')).length > 10);

await p.click('#optionsBtn');
await p.click('[data-pref-toggle="showSchool"]');
await p.waitForTimeout(250);
check('Options can switch the shading off', (await p.$$('.y-day.lay-holiday, .y-day.lay-break, .y-day.lay-pd')).length === 0);
await p.click('[data-pref-reset]');

// live feed: the site reads /api/school; when it is down the saved copy is used
await p.route('**/api/school', (r) => r.fulfill({ json: { fetchedAt: new Date().toISOString(), days: [{ start: '2027-03-17', kind: 'pd', label: 'Live Test Pro-D: no school' }] } }));
await p.goto(base + '/#v=calendar&m=2027-03&d=2027-03-17', { waitUntil: 'networkidle' });
await p.reload({ waitUntil: 'networkidle' }); // a hash-only change does not reload the data
await p.waitForTimeout(300);
check('live school days are used when the feed answers', (await p.textContent('.daycard')).includes('Live Test Pro-D'));
check('and the legend says so', (await p.textContent('.legend-src')).includes('live'));
await p.unroute('**/api/school');
await p.route('**/api/school', (r) => r.fulfill({ status: 502, json: { error: 'down' } }));
await p.goto(base + '/#v=calendar&m=2027-02&d=2027-02-12', { waitUntil: 'networkidle' });
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(300);
check('saved copy is used when the feed is down', (await p.textContent('.daycard')).includes('Pro-D'));
check('and the legend says so', (await p.textContent('.legend-src')).includes('saved copy'));

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
