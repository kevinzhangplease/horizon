// Browser smoke test. Needs Playwright installed (not a repo dependency):
//   PORT=3002 npm run preview     (in one terminal)
//   node tests/e2e/smoke.mjs      (in another)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const answer = async (page, v) => { await page.click(`[data-rsvp="${v}"]`); const pop = await page.$('dialog[open] [data-scope="event"]'); if (pop) await pop.click(); await page.waitForTimeout(120); }; // an event with several days or in a series asks what the answer applies to: say "the whole event"
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const iso = (n) => new Date(Date.now() + n * 864e5).toISOString();
await p.route('**/data/changes.json', (r) => r.fulfill({ json: { changes: [
  { at: iso(-1), topicId: 'sports', eventId: 'sports--las-vegas--2027', title: 'Las Vegas Grand Prix', type: 'moved', from: '2027-11-19', to: '2027-11-20' },
  { at: iso(-2), topicId: 'sports', eventId: 'x', title: 'Gone Open', type: 'removed', from: '2027-02-01' },
] } }));
await p.goto(base + '/', { waitUntil: 'networkidle' });

const text = (sel) => p.$$eval(sel, (els) => els.map((e) => e.textContent.trim()));
check('dashboard has what-changed strip (inside Behind the scenes)', (await text('details[data-behind] #chgHead')).length === 1);
check('next-up cards per category', (await p.$$('.np')).length >= 5);
check('coverage section lists categories', (await p.$$('.cov')).length >= 8);
check('the dashboard no longer repeats every event as a table (the Agenda has them)', (await p.$$('table.events')).length === 0);
await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
check('Moved badge shows on the changed event', (await p.$$('.badge-moved')).length > 0);
await p.goto(base + '/', { waitUntil: 'networkidle' });

const all = await p.$eval('.chip[data-topic=""] .count', (e) => Number(e.textContent));
await p.selectOption('#statusFilter', 'tbd');
const tbd = await p.$eval('.chip[data-topic=""] .count', (e) => Number(e.textContent));
check('status filter narrows the list', tbd > 0 && tbd < all, `(${all} -> ${tbd})`);
check('status filter is in the address', (await p.evaluate(() => location.hash)).includes('s=tbd'));
await p.selectOption('#statusFilter', 'all');

await p.click('.np >> nth=0');
check('drawer opens', await p.isVisible('#drawer'));
check('drawer address has the event', (await p.evaluate(() => location.hash)).includes('e='));
await answer(p, 'going');
check('Going counts toward Mine', (await p.$eval('[data-mine-toggle] .count', (e) => e.textContent)) === '1');
await p.keyboard.press('Escape');
check('drawer closes on Esc', !(await p.isVisible('#drawer')));
await p.click('[data-mine-toggle]');
check('Mine filter', (await p.$eval('.chip[data-topic=""] .count', (e) => Number(e.textContent))) === 1);
await p.click('[data-mine-toggle]');

await p.goto(base + '/#v=calendar&t=sports&d=2027-03-14', { waitUntil: 'networkidle' });
check('link restores month view', (await p.$eval('.segmented [aria-selected="true"]', (e) => e.dataset.view)) === 'calendar');
check('link restores topic filter', (await p.$$eval('.chip[aria-pressed="true"]', (e) => e.map((x) => x.dataset.topic))).includes('sports'));
check('link restores pinned day', (await p.$('.dp-pinned')) !== null);
await p.goto(base + '/#e=planning--lgma-conference--2027', { waitUntil: 'networkidle' });
check('link opens an event', await p.isVisible('#drawer'));
check('deadline listed for LGMA', (await p.textContent('#drawer')).includes('Registration opens'));
await p.goto(base + '/#e=sports--all-england-open-super-1000--2027', { waitUntil: 'networkidle' });
check('derived tag shown for BWF finals', (await p.textContent('#drawer')).includes('derived'));

await p.goto(base + '/', { waitUntil: 'networkidle' });
await p.click('#optionsBtn');
await p.click('[data-pref="density"][data-val="compact"]');
check('compact density applied', (await p.getAttribute('html', 'data-density')) === 'compact');
await p.click('[data-pref="textSize"][data-val="large"]');
check('large text applied', (await p.getAttribute('html', 'data-text')) === 'large');
await p.click('[data-pref="contrast"][data-val="high"]');
check('high contrast applied', (await p.getAttribute('html', 'data-contrast')) === 'high');
await p.click('[data-pref-reset]');

await p.click('#optionsBtn');
await p.click('#subscribeBtn');
check('per-category feeds listed', (await p.$$('.feed-row')).length >= 5);

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
