// Going / Maybe / Not going, clashes, and priority for deadlines of events you are going to. Needs Playwright.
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
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5)); // the site's own "today" is Vancouver time
const [d1, d2] = [day(20), day(21)];
await p.route('**/data/events.json', async (route) => {
  const doc = await (await route.fetch()).json();
  const mk = (id, title, start, end, extra = {}) => ({ id, topicId: 'ns-events', title, status: 'confirmed', start, end, expectedMonth: start.slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now', ...extra });
  doc.events.push(mk('t--a', 'Test Festival A', d1, d2), mk('t--b', 'Test Festival B', d2, null),
    mk('t--c', 'Test Conference', day(40), null, { related: [{ label: 'Registration closes', date: day(5), sourceUrl: null }] }));
  await route.fulfill({ json: doc });
});
await p.goto(base + '/#e=t--a', { waitUntil: 'networkidle' });
await answer(p, 'going');
check('Going button is pressed', (await p.getAttribute('[data-rsvp="going"]', 'aria-pressed')) === 'true');
await p.keyboard.press('Escape');
check('no clash with only one going', !(await p.textContent('#view')).includes('Clashes with'));

await p.goto(base + '/#e=t--b', { waitUntil: 'networkidle' });
await answer(p, 'maybe');
await p.keyboard.press('Escape');
await p.waitForTimeout(150);
check('overlapping Going + Maybe shows a clash', (await p.textContent('#view')).includes('Clashes with'));
check('Mine counts both', (await p.$eval('[data-mine-toggle] .count', (e) => e.textContent)) === '2');

await p.goto(base + `/#v=calendar&d=${d2}`, { waitUntil: 'networkidle' });
await p.waitForTimeout(300);
check('day pane warns about the clash', (await p.textContent('.daycard')).includes('Clash'));

await p.goto(base + '/#e=t--b', { waitUntil: 'networkidle' });
await answer(p, 'no');
await p.keyboard.press('Escape');
await p.waitForTimeout(150);
check('Not going keeps the event in the lists, in full', (await p.textContent('#view')).includes('Test Festival B'));
check('and removes the clash', !(await p.textContent('#view')).includes('Clashes with'));
await p.click('#optionsBtn');
await p.click('[data-pref-toggle="hideNo"]');
await p.waitForTimeout(150);
await p.click('#optionsBtn');
check('Options can hide Not going events', !(await p.textContent('#view')).includes('Test Festival B'));
await p.click('#optionsBtn');
await p.click('[data-pref-reset]');
await p.click('#optionsBtn');

// deadline of an event I am going to rises to the top and is marked
await p.goto(base + '/#e=t--c', { waitUntil: 'networkidle' });
await answer(p, 'going');
await p.keyboard.press('Escape');
await p.waitForTimeout(150);
const first = await p.$eval('section:has(#headsHead) .chg-text', (e) => e.textContent); // your own alerts sit in "Heads up", outside the folded Behind the scenes
check("deadline for an event I'm going to is first in Heads up", first.includes("You're going: Registration closes"), first);

// reload keeps answers
await p.reload({ waitUntil: 'networkidle' });
check('answers survive a reload', (await p.$eval('[data-mine-toggle] .count', (e) => e.textContent)) === '2');

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
