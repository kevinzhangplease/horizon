// Registration deadlines appear on the calendar, agenda, day pane, attention list and event rows.
// Needs Playwright (see smoke.mjs). Injects a sample dated deadline so the test does not depend on live data.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5)); // the site's own "today" is Vancouver time
const soon = day(10);
await p.route('**/data/events.json', async (route) => {
  const res = await route.fetch();
  const doc = await res.json();
  const ev = doc.events.find((e) => e.id === 'planning--lgma-conference--2027');
  ev.related = [{ label: 'Early-bird registration closes', date: soon, sourceUrl: 'https://www.lgma.ca/', checked: true }];
  await route.fulfill({ json: doc });
});
await p.goto(base + '/', { waitUntil: 'networkidle' });

const text = async () => p.textContent('#view');
check('attention list warns about the deadline', (await p.textContent('#attHead').catch(() => '')).length > 0 && (await text()).includes('Early-bird registration closes in 10 days'));
check('dashboard deadlines section lists it', (await p.$$eval('section:has(#dlHead) .row-title', (e) => e.map((x) => x.textContent))).includes('Early-bird registration closes'));
await p.click('[data-view="agenda"]');
await p.waitForTimeout(200);
check('event row shows its next deadline', (await p.$$eval('.dl-meta', (e) => e.map((x) => x.textContent))).some((t) => t.startsWith('Early-bird registration closes')));
check('agenda has a deadline row', (await text()).includes('Early-bird registration closes: LGMA'));

await p.goto(base + `/#v=calendar&d=${soon}`, { waitUntil: 'networkidle' });
await p.waitForTimeout(300);
check('month cell shows a deadline block', (await p.$$(`.cal-cell[data-day="${soon}"] .pill.deadline`)).length === 1);
check('pinned day pane lists the deadline', (await p.textContent('.daycard')).includes('Early-bird registration closes'));
await p.click('.daycard .dp-row[data-event="planning--lgma-conference--2027"]');
await p.waitForTimeout(200);
check('clicking the deadline opens its event', (await p.textContent('#drawerTitle')).includes('LGMA'));
await p.keyboard.press('Escape');

await p.click('[data-view="year"]');
await p.waitForTimeout(200);
check('year view marks the deadline day', (await p.$$(`[data-yday="${soon}"]`)).length === 1);

await p.click('#optionsBtn');
await p.click('[data-pref-toggle="showDeadlines"]');
await p.waitForTimeout(200);
await p.click('#optionsBtn');
await p.click('[data-view="agenda"]');
await p.waitForTimeout(200);
check('Options can hide deadlines from the calendar', !(await text()).includes('Early-bird registration closes: LGMA'));
await p.click('#optionsBtn');
await p.click('[data-pref-reset]');

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
