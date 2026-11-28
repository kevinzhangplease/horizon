// Cards for today are highlighted; finished ones are greyed out. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const b = await chromium.launch();
const errs = [];
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
for (const [label, ctxOpts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { ...devices['Pixel 7'] }]]) {
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/data/events.json', async (route) => {
    const doc = await (await route.fetch()).json();
    const mk = (id, title, start, end, extra = {}) => ({ id, topicId: 'ns-events', title, status: 'confirmed', start, end, expectedMonth: start.slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now', ...extra });
    doc.events.push(
      mk('t--today', 'Test Today Fair', day(0), null),
      mk('t--past', 'Test Finished Fair', day(-3), null),
      mk('t--long', 'Test Long Market', day(-10), day(30)),
      mk('t--soon', 'Test Tomorrow Fair', day(1), null));
    await route.fulfill({ json: doc });
  });
  await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
  await p.evaluate(() => localStorage.setItem('horizon:prefs', JSON.stringify({ showPast: true })));
  await p.reload({ waitUntil: 'networkidle' });
  const cls = (title) => p.$eval(`.row:has(.row-title:text-is("${title}"))`, (r) => r.className);
  check(`${label}: today's card is highlighted`, (await cls('Test Today Fair')).includes('is-today'));
  check(`${label}: a finished card is greyed out`, (await cls('Test Finished Fair')).includes('is-past'));
  check(`${label}: a future card is plain`, !/is-(today|past)/.test(await cls('Test Tomorrow Fair')));
  check(`${label}: a long-running event is not highlighted as today`, !(await cls('Test Long Market')).includes('is-today'));
  check(`${label}: a long-running event has its passed start date greyed`, (await cls('Test Long Market')).includes('is-ongoing') && await p.$eval('.row.is-ongoing .datebox', (d) => getComputedStyle(d).filter.includes('grayscale')));
  check(`${label}: its title stays readable`, await p.$eval('.row.is-ongoing .row-title', (d) => Number(getComputedStyle(d).opacity) === 1));
  const style = await p.$eval('.row.is-past', (r) => ({ o: getComputedStyle(r).opacity, f: getComputedStyle(r).filter }));
  check(`${label}: past styling is applied`, Number(style.o) < 0.7 && style.f.includes('grayscale'));
  const tint = await p.evaluate(() => {
    const t = getComputedStyle(document.querySelector('.row.is-today')).backgroundColor;
    const plain = getComputedStyle([...document.querySelectorAll('.row')].find((r) => !/is-(today|past)/.test(r.className))).backgroundColor;
    return { t, plain };
  });
  check(`${label}: today has a tinted background`, tint.t !== 'rgba(0, 0, 0, 0)' && tint.t !== tint.plain, JSON.stringify(tint));
  await p.goto(base + '/#v=dashboard', { waitUntil: 'networkidle' });
  check(`${label}: dashboard table rows get the same treatment`, (await p.$$('.events tr.is-today')).length >= 1 && (await p.$$('.events tr.is-past')).length >= 1);
  await ctx.close();
}
check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
