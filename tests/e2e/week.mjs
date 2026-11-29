// Week view: seven days, navigation, deadlines, shareable address. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));
const b = await chromium.launch();
const errs = [];
for (const [label, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { ...devices['Pixel 7'] }]]) {
  const p = await (await b.newContext(opts)).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/data/events.json', async (route) => {
    const doc = await (await route.fetch()).json();
    doc.events.push(
      { id: 't--wk', topicId: 'ns-events', title: 'Test Week Fair', status: 'confirmed', start: day(2), end: day(3), expectedMonth: day(2).slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now', startTime: '10:00', timeZone: 'America/Vancouver', timeUtc: null },
      { id: 't--far', topicId: 'ns-events', title: 'Test Next Week Fair', status: 'confirmed', start: day(9), end: null, expectedMonth: day(9).slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now' });
    await route.fulfill({ json: doc });
  });
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  await p.click('[data-view="week"]');
  await p.waitForTimeout(200);
  check(`${label}: week tab opens the week view`, (await p.$$('.wk-day')).length === 7);
  check(`${label}: address records the view`, (await p.evaluate(() => location.hash)).includes('v=week'));
  check(`${label}: this week is labelled`, (await p.textContent('#wkTitle')).includes('This week'));
  check(`${label}: exactly one day is today`, (await p.$$('.wk-day.today')).length === 1);
  await p.goto(base + `/#v=week&w=${day(2)}`, { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  const text = await p.textContent('.wk-grid');
  check(`${label}: an event in the shown week appears`, text.includes('Test Week Fair'));
  check(`${label}: a multi-day event appears on at least one day`, (await p.$$('.wk-ev:has(.wk-title:text-is("Test Week Fair"))')).length >= 1);
  await p.goto(base + '/#v=week', { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  await p.click('[data-week="1"]');
  await p.waitForTimeout(200);
  check(`${label}: address records the week`, (await p.evaluate(() => location.hash)).includes('w='));
  check(`${label}: next week is no longer labelled "This week"`, !(await p.textContent('#wkTitle')).includes('This week'));
  await p.click('[data-week="0"]');
  await p.waitForTimeout(150);
  check(`${label}: Today button returns`, (await p.textContent('#wkTitle')).includes('This week'));
  await p.click('.wk-ev >> nth=0');
  check(`${label}: clicking an event opens its details`, await p.isVisible('#drawer'));
  await p.keyboard.press('Escape');
  if (label === 'phone') check('phone: no sideways scrolling', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: `/tmp/week-${label}.png`, fullPage: false });
}
check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
