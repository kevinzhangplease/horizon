// News view: headlines per category, safe links, link to the event, filters, empty state. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));
const mk = (topicId, n, ago, extra = {}) => ({ id: `${topicId}--${n}`, topicId, title: `Test headline ${n} for ${topicId}`, source: 'Test Wire', url: `https://example.com/${topicId}/${n}`, publishedAt: day(-ago), summary: `Summary sentence number ${n} for the ${topicId} category.`, ...extra });
const items = [
  mk('sports', 1, 1, { sub: 'Tennis', eventId: 'sports--super-bowl-lxi--2027' }),
  mk('sports', 2, 4),
  mk('tech', 1, 0),
  { ...mk('tech', 2, 2), url: 'javascript:alert(1)' },
];
const b = await chromium.launch();
const errs = [];
for (const [label, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['phone', { ...devices['Pixel 7'] }]]) {
  const p = await (await b.newContext(opts)).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.route('**/data/news.json', (r) => r.fulfill({ json: { generatedAt: new Date(Date.now() - 2 * 864e5).toISOString(), items } }));
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  await p.click('[data-view="news"]');
  await p.waitForTimeout(200);
  check(`${label}: News tab opens the news view`, (await p.$$('.nw-card')).length === 2);
  check(`${label}: address records the view`, (await p.evaluate(() => location.hash)).includes('v=news'));
  check(`${label}: headlines are grouped under their category`, (await p.$$('.nw-card:has(.nw-head:has-text("Sports")) .nw-item')).length === 2);
  check(`${label}: newest headline first`, (await p.$$eval('.nw-card:has(.nw-head:has-text("Sports")) .nw-title', (e) => e.map((x) => x.textContent)))[0].includes('headline 1'));
  check(`${label}: a link with an unsafe address is not shown`, !(await p.textContent('.nw-grid')).includes('headline 2 for tech'));
  const a = await p.$eval('.nw-title', (e) => ({ target: e.target, rel: e.rel, href: e.href }));
  check(`${label}: links open the article in a new tab safely`, a.target === '_blank' && /noopener/.test(a.rel) && a.href.startsWith('https://'));
  check(`${label}: shows source, age and sub-category`, /Test Wire · Yesterday · Tennis/.test(await p.textContent('.nw-grid')));
  check(`${label}: says how old the snapshot is`, (await p.textContent('.nw-note')).includes('2 days ago'));
  check(`${label}: category chips count headlines on this view`, (await p.textContent('.chip[data-topic="sports"] .count')) === '2' && (await p.textContent('.chip[data-topic=""] .count')) === '3');
  await p.click('.nw-ev');
  check(`${label}: "See event" opens the event details`, await p.isVisible('#drawer') && (await p.textContent('#drawerTitle')).includes('Super Bowl'));
  await p.keyboard.press('Escape');
  await p.click('.chip[data-topic="tech"]');
  await p.waitForTimeout(150);
  check(`${label}: the category chips filter the news`, (await p.$$('.nw-card')).length === 1);
  await p.click('.chip[data-topic=""]');
  await p.fill('#search', 'number 2 for the sports');
  await p.waitForTimeout(150);
  check(`${label}: search filters headlines`, (await p.$$('.nw-item')).length === 1);
  if (label === 'phone') check('phone: no sideways scrolling', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: `/tmp/news-${label}.png` });
  await p.fill('#search', '');
  // empty state
  const q = await (await b.newContext(opts)).newPage();
  await q.route('**/data/news.json', (r) => r.fulfill({ json: { generatedAt: null, items: [] } }));
  await q.goto(base + '/#v=news', { waitUntil: 'networkidle' });
  check(`${label}: empty state tells you how to fill it`, (await q.textContent('.nw-note')).includes('/horizon-news'));
}
check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
