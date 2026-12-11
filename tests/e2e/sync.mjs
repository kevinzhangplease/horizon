// Going / Maybe / Not going answers follow you between devices (a desktop and a phone share one fake server).
// Needs Playwright (see smoke.mjs). The server logic is the real one from lib/rsvpsync.mjs with an in-memory store.
import { createRequire } from 'node:module';
import { handleRsvp } from '../../lib/rsvpsync.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const mem = {};
const store = { read: async (k) => mem[k] || {}, write: async (k, v) => { mem[k] = v; } };
let configured = true;
const attach = async (p) => p.route('**/api/rsvp', async (r) => {
  const out = await handleRsvp(JSON.parse(r.request().postData() || '{}'), configured ? store : null);
  await r.fulfill({ status: out.status, contentType: 'application/json', body: JSON.stringify(out.body) });
});
const answers = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('horizon:rsvp') || '{}'));
const tick = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // the page checks for news when you come back to it

const answer = async (page, v) => { await page.click(`[data-rsvp="${v}"]`); const pop = await page.$('dialog[open] [data-scope="event"]'); if (pop) await pop.click(); await page.waitForTimeout(120); }; // an event with several days or in a series asks what the answer applies to: say "the whole event"
const b = await chromium.launch();
const errs = [];
const A = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const B = await (await b.newContext({ ...devices['Pixel 7'] })).newPage();
for (const p of [A, B]) { p.on('pageerror', (e) => errs.push(e.message)); await attach(p); }

// not set up yet: the page says so and keeps working locally
configured = false;
await A.goto(base + '/', { waitUntil: 'networkidle' });
await A.click('#optionsBtn');
await A.click('[data-sync-on]');
await A.waitForTimeout(500);
check('before the storage is connected, Options says the server part is not set up', (await A.textContent('#optionsPanel')).includes('not set up yet'));
await A.click('[data-sync-off]');
configured = true;

// turn sync on at A
await A.click('[data-sync-on]');
await A.waitForTimeout(500);
const link = await A.$eval('.sync-box input[readonly]', (e) => e.value);
check('Options shows a private link after turning sync on', /#sync=[a-f0-9]{32}$/.test(link), link);
check('Options says it is synced', (await A.textContent('#optionsPanel')).includes('synced just now'));
await A.keyboard.press('Escape');

// answer at A
const ev1 = 'planning--lgma-conference--2027';
const ev2 = 'sports--super-bowl-lxi--2027';
await A.goto(base + `/#e=${ev1}`, { waitUntil: 'networkidle' });
await answer(A, 'going');
await A.waitForTimeout(1000);
check('the answer reaches the server', Object.values(mem).some((m) => m[ev1]?.v === 'going'));

// join at B with the link
await B.goto(link, { waitUntil: 'networkidle' });
await B.waitForTimeout(800);
check('the phone picks up the answer', (await answers(B))[ev1] === 'going', JSON.stringify(await answers(B)));
check('the code is removed from the address bar', !(await B.evaluate(() => location.href)).includes('sync='));

// answer at B, see it at A
await B.goto(base + `/#e=${ev2}`, { waitUntil: 'networkidle' });
await answer(B, 'no');
await B.waitForTimeout(1000);
await tick(A);
await A.waitForTimeout(800);
const a1 = await answers(A);
check('the computer picks up the phone’s Not going', a1[ev2] === 'no' && a1[ev1] === 'going', JSON.stringify(a1));

// the newest answer wins when both change the same event
await A.waitForTimeout(30);
await A.goto(base + `/#e=${ev1}`, { waitUntil: 'networkidle' });
await answer(A, 'maybe');
await A.waitForTimeout(1000);
await tick(B);
await B.waitForTimeout(800);
check('a later change on the computer replaces the earlier one on the phone', (await answers(B))[ev1] === 'maybe', JSON.stringify(await answers(B)));

// clearing spreads too
await answer(A, 'maybe'); // tap again to clear
await A.waitForTimeout(1000);
await tick(B);
await B.waitForTimeout(800);
check('clearing an answer clears it on the other device', (await answers(B))[ev1] === undefined);

// the calendar updates by itself after a sync
await A.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
await B.goto(base + `/#e=${ev1}`, { waitUntil: 'networkidle' });
await answer(B, 'going');
await B.waitForTimeout(1000);
await tick(A);
await A.waitForTimeout(900);
check('the other device’s cards update without a reload (Going turns the card green)', (await A.$$('.row.is-going')).length >= 1);

// join with a pasted code
await B.evaluate(() => localStorage.removeItem('horizon:syncKey'));
await B.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
await B.reload({ waitUntil: 'networkidle' });
await B.keyboard.press('Escape');
await B.click('#optionsBtn');
await B.fill('#syncJoin', `my code is ${link.split('#sync=')[1]}`);
await B.click('[data-sync-join]');
await B.waitForTimeout(700);
check('joining with a pasted code works', (await B.textContent('#optionsPanel')).includes('synced'));
await B.fill('#syncJoin', 'nonsense').catch(() => {});

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
