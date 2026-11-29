// Week view: desktop = scrolling weeks with a side pane that fits the screen; phone = stacked days. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));
const b = await chromium.launch();
const errs = [];
for (const [label, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { ...devices['Pixel 7'] }]]) {
  const wide = label === 'desktop';
  const p = await (await b.newContext(opts)).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/data/events.json', async (route) => {
    const doc = await (await route.fetch()).json();
    doc.events.push(
      { id: 't--wk', topicId: 'ns-events', title: 'Test Week Fair', status: 'confirmed', start: day(2), end: day(3), expectedMonth: day(2).slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now' },
      { id: 't--far', topicId: 'ns-events', title: 'Test Next Week Fair', status: 'confirmed', start: day(9), end: null, expectedMonth: day(9).slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now' });
    await route.fulfill({ json: doc });
  });
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  await p.click('[data-view="week"]');
  await p.waitForTimeout(300);
  const cols = wide ? '.wk-col' : '.wk-day';
  check(`${label}: week tab opens the week view`, (await p.$$(cols)).length >= 7);
  check(`${label}: address records the view`, (await p.evaluate(() => location.hash)).includes('v=week'));
  check(`${label}: this week is labelled`, (await p.textContent('#wkTitle')).includes('This week'));
  check(`${label}: exactly one day is today`, (await p.$$(`${cols}.today`)).length === 1);
  if (wide) {
    check('desktop: 2/3 + 1/3 layout with a side pane', (await p.$$('.cal-layout > .cal-side')).length === 1);
    check('desktop: the page fits the screen (no page scrolling)', await p.evaluate(() => document.body.classList.contains('fit') && document.documentElement.scrollHeight <= window.innerHeight + 1));
    check('desktop: weeks are stacked and scroll', await p.$eval('#wkScroller', (s) => s.scrollHeight > s.clientHeight * 10));
    const t0 = await p.textContent('#wkTitle');
    await p.hover('#wkScroller');
    await p.mouse.wheel(0, 900);
    await p.waitForTimeout(1800);
    const t1 = await p.textContent('#wkTitle');
    check('desktop: scrolling moves to the next week (title and address change)', t0 !== t1 && (await p.evaluate(() => location.hash)).includes('w='), `(${t0.trim()} -> ${t1.trim()})`);
    await p.click('[data-week="-1"]');
    await p.waitForTimeout(1800);
    check('desktop: previous arrow returns to this week', (await p.textContent('#wkTitle')).includes('This week'));
    await p.hover(`.wk-col.today`);
    await p.waitForTimeout(300);
    check('desktop: hovering a day previews it in the side pane', (await p.textContent('#calSide')).includes('Click the day to keep this open'));
    await p.click('.wk-col.today .wk-head');
    await p.waitForTimeout(200);
    check('desktop: clicking a day pins it', (await p.textContent('#calSide')).includes('Pinned') && (await p.evaluate(() => location.hash)).includes('d='));
    await p.keyboard.press('Escape');
  }
  await p.goto(base + `/#v=week&w=${day(2)}`, { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(300);
  if (wide) {
    const shown = await p.evaluate(() => { const s = document.querySelector('#wkScroller'); const i = Math.round(s.scrollTop / s.clientHeight); return s.children[i].textContent; });
    check('desktop: a link to a week opens at that week', shown.includes('Test Week Fair'));
  } else {
    check('phone: an event in the shown week appears', (await p.textContent('.wk-grid')).includes('Test Week Fair'));
  }
  await p.goto(base + '/#v=week', { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  if (!wide) {
    await p.click('[data-week="1"]');
    await p.waitForTimeout(200);
    check('phone: next week is no longer labelled "This week"', !(await p.textContent('#wkTitle')).includes('This week'));
    await p.click('[data-week="0"]');
    await p.waitForTimeout(150);
    check('phone: Today button returns', (await p.textContent('#wkTitle')).includes('This week'));
    check('phone: no sideways scrolling', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  await p.click('.wk-ev >> nth=0');
  check(`${label}: clicking an event opens its details`, await p.isVisible('#drawer'));
  await p.keyboard.press('Escape');
  await p.screenshot({ path: `/tmp/week-${label}.png`, fullPage: false });
}
check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
