// Drag the category buttons to set their priority; events on the same day follow that order. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));
const mk = (id, topicId, title) => ({ id, topicId, title, status: 'confirmed', start: day(5), end: null, expectedMonth: day(5).slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now' });

const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.route('**/data/events.json', async (route) => {
  const doc = await (await route.fetch()).json();
  doc.events.push(mk('t--cars', 'cars', 'Test Car Thing'), mk('t--sports', 'sports', 'Test Sports Thing'));
  await route.fulfill({ json: doc });
});
await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
await p.evaluate(() => localStorage.removeItem('horizon:topicOrder'));
await p.reload({ waitUntil: 'networkidle' });

const chipIds = () => p.$$eval('.chip[data-topic]', (e) => e.map((x) => x.dataset.topic).filter(Boolean));
const rowOrder = () => p.$$eval('.row-title', (e) => e.map((x) => x.textContent.trim()).filter((t) => /^Test (Car|Sports) Thing$/.test(t)));
const before = await chipIds();
check('categories start in their usual order (sports before cars)', before.indexOf('sports') < before.indexOf('cars'));
check('same-day events follow that order (sports first)', (await rowOrder()).join('|') === 'Test Sports Thing|Test Car Thing', (await rowOrder()).join('|'));

// drag the Cars chip onto the left half of the first category chip
const src = await (await p.$('.chip[data-topic="cars"]')).boundingBox();
const first = await (await p.$(`.chip[data-topic="${before[0]}"]`)).boundingBox();
await p.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
await p.mouse.down();
await p.mouse.move(src.x + src.width / 2 - 20, src.y + src.height / 2, { steps: 4 });
await p.mouse.move(first.x + 6, first.y + first.height / 2, { steps: 12 });
await p.mouse.up();
await p.waitForTimeout(300);
const after = await chipIds();
check('dragging a category moves it', after[0] === 'cars', after.slice(0, 3).join(','));
check('the other categories keep their order', after.slice(1).join(',') === before.filter((x) => x !== 'cars').join(','));
check('dropping does not also filter by that category', (await p.$$('.chip[aria-pressed="true"]')).length === 1 && (await p.$eval('.chip[data-topic=""]', (e) => e.getAttribute('aria-pressed'))) === 'true');
check('same-day events now list the new top priority first', (await rowOrder()).join('|') === 'Test Car Thing|Test Sports Thing', (await rowOrder()).join('|'));
check('the order is saved', JSON.parse(await p.evaluate(() => localStorage.getItem('horizon:topicOrder')))[0] === 'cars');
await p.reload({ waitUntil: 'networkidle' });
check('the order survives a reload', (await chipIds())[0] === 'cars');

// week view and day card follow it too
await p.goto(base + `/#v=week&w=${day(5)}`, { waitUntil: 'networkidle' });
await p.reload({ waitUntil: 'networkidle' });
await p.waitForTimeout(300);
const col = await p.$$eval(`.wk-col[data-day="${day(5)}"] .wk-title`, (e) => e.map((x) => x.textContent.trim()).filter((t) => /^Test (Car|Sports) Thing$/.test(t)));
check('week view lists the day in priority order', col.join('|') === 'Test Car Thing|Test Sports Thing', col.join('|'));

// keyboard: Alt + Right moves the focused chip one place later
await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
await p.focus('.chip[data-topic="cars"]');
await p.keyboard.press('Alt+ArrowRight');
await p.waitForTimeout(200);
const kb = await chipIds();
check('Alt + Right moves a focused category later', kb[0] !== 'cars' && kb[1] === 'cars', kb.slice(0, 3).join(','));

// a plain click still filters
await p.click('.chip[data-topic="sports"]');
check('a plain click still filters by category', (await p.$eval('.chip[data-topic="sports"]', (e) => e.getAttribute('aria-pressed'))) === 'true');
await p.click('.chip[data-topic=""]');

// reset
await p.click('#optionsBtn');
await p.click('[data-reset-order]');
await p.waitForTimeout(200);
const reset = await chipIds();
check('Reset order restores the usual order', reset.join(',') === before.join(','), reset.slice(0, 3).join(','));

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
