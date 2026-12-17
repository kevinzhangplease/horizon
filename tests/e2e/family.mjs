// Kids badge, cost, "This weekend" filter, where to watch and results. Needs Playwright (see smoke.mjs).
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
const dow = new Date(day(0) + 'T12:00:00Z').getUTCDay();
const toFri = dow === 0 ? -2 : dow === 6 ? -1 : (5 - dow + 7) % 7;
const sat = dow === 0 ? day(0) : day(toFri + 1); // this weekend's Saturday (on a Sunday, today: yesterday would already be past)
await p.route('**/data/events.json', async (route) => {
  const doc = await (await route.fetch()).json();
  const mk = (id, title, start, extra = {}) => ({ id, topicId: 'ns-events', title, status: 'confirmed', start, end: null, expectedMonth: start.slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now', ...extra });
  doc.events.push(
    mk('t--kids', 'Test Kids Fair', sat, { kids: true, cost: 'Free', ages: 'All ages', setting: 'outdoor' }),
    mk('t--adults', 'Test Adults Gala', sat),
    mk('t--later', 'Test Kids Later', day(30), { kids: true }),
    mk('t--game', 'Test Final', day(50), { topicId: 'sports', watch: { text: 'Sportsnet (Canada)', url: 'https://sportsnet.ca' } }),
    mk('t--past', 'Test Race Done', day(-2), { topicId: 'sports', result: { text: 'Winner: Test Driver', url: null } }),
  );
  await route.fulfill({ json: doc });
});
await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' }); // the full list lives in the Agenda (the dashboard no longer repeats it as a table)
await p.click('[data-weekend-toggle]');
await p.waitForTimeout(150);
const view = await p.textContent('#view');
check('"This weekend" shows the kids event this weekend', view.includes('Test Kids Fair'));
check('and hides adult and later events', !view.includes('Test Adults Gala') && !view.includes('Test Kids Later'));
check('filter is in the address', (await p.evaluate(() => location.hash)).includes('fw=1'));
check('row shows Kids badge and cost', (await p.$$('.badge-kids')).length > 0 && view.includes('Free'));
await p.click('[data-weekend-toggle]');

await p.goto(base + '/#e=t--kids', { waitUntil: 'networkidle' });
const t = await p.textContent('#drawer');
check('details show kids, cost, ages and setting', t.includes('Kids') && t.includes('Free') && t.includes('All ages') && t.includes('Outdoors'));
await p.goto(base + '/#e=t--game', { waitUntil: 'networkidle' });
check('details show where to watch with a link', (await p.textContent('#drawer')).includes('Sportsnet (Canada)') && (await p.$$('#drawer a[href="https://sportsnet.ca/"]')).length === 1);

await p.keyboard.press('Escape');
await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
await p.click('#optionsBtn');
await p.click('[data-pref-toggle="showPast"]');
await p.click('#optionsBtn');
await p.waitForTimeout(200);
check('finished events show their result (past 7 days on)', (await p.textContent('#view')).includes('Result: Winner: Test Driver'));
await p.click('#optionsBtn');
await p.click('[data-pref-reset]');

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
