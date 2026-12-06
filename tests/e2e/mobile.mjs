// Phone-layout browser test (needs Playwright; see smoke.mjs for how to start the preview).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const b = await chromium.launch();
const errs = [];

// ---- a phone
const phone = await b.newContext({ ...devices['iPhone 13'] });
const p = await phone.newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(base + '/', { waitUntil: 'networkidle' });
check('phone detected automatically', await p.evaluate(() => document.documentElement.classList.contains('mobile')));
const noXScroll = () => p.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth + 1);
const tabBar = () => p.evaluate(() => { const r = document.querySelector('.segmented[aria-label="View"]').getBoundingClientRect(); return { atBottom: Math.abs(r.bottom - innerHeight) < 2, wide: r.width >= innerWidth - 1 }; });
const tb = await tabBar();
check('tabs are a bottom bar', tb.atBottom && tb.wide);
for (const v of ['dashboard', 'agenda', 'calendar', 'year']) {
  await p.tap(`[data-view="${v}"]`);
  await p.waitForTimeout(350);
  check(`${v}: no sideways scrolling`, await noXScroll());
}
// rows: date column on the left; title, category line and tags stacked on the right; nothing beside the title
await p.tap('[data-view="agenda"]');
await p.waitForTimeout(300);
const rowInfo = await p.evaluate(() => {
  const r = document.querySelector('.row');
  const rb = r.getBoundingClientRect();
  const d = r.querySelector('.datebox').getBoundingClientRect();
  const t = r.querySelector('.row-title').getBoundingClientRect();
  const m = r.querySelector('.row-meta').getBoundingClientRect();
  const e = r.querySelector('.row-end').getBoundingClientRect();
  return { dateW: d.width, titleW: t.width, rowW: rb.width, order: t.bottom <= m.top + 2 && m.bottom <= e.top + 6 || e.height === 0, sameLeft: Math.abs(t.left - m.left) < 2 };
});
check('date column is narrow', rowInfo.dateW <= 56, `(${Math.round(rowInfo.dateW)}px)`);
check('title gets the full right-hand width', rowInfo.titleW >= rowInfo.rowW - 80, `(${Math.round(rowInfo.titleW)} of ${Math.round(rowInfo.rowW)})`);
check('title, category line and tags are stacked in that order', rowInfo.order && rowInfo.sameLeft);
check('TBD is not repeated in the tags', await p.evaluate(() => ![...document.querySelectorAll('.row')].some((r) => r.querySelector('.datebox .day.small') && /\bTBD\b/.test(r.querySelector('.row-end')?.textContent || ''))));

const gap = await p.evaluate(() => { const r = [...document.querySelectorAll('.row')].find((x) => x.querySelector('.row-meta .loc:not(.loc-tbd)') && !x.querySelector('.cat-sub')).querySelector('.row-meta'); return r.querySelector('.loc').getBoundingClientRect().left - r.querySelector('.ticon svg').getBoundingClientRect().right; });
check('category icon sits close to the location (rows without a sub-category)', gap <= 7, `(${Math.round(gap)}px)`);
check('events without a place say "Location TBD"', await p.evaluate(() => [...document.querySelectorAll('.row')].some((r) => r.querySelector('.row-meta .loc-tbd')?.textContent === 'Location TBD')));
await p.evaluate(() => { document.querySelector('.chips-scroll').scrollLeft = 600; });
await p.waitForTimeout(200);
const allLeft = await p.evaluate(() => document.querySelector('.chip[data-topic=""]').getBoundingClientRect().left);
const scrolled = await p.evaluate(() => document.querySelector('.chips-scroll').scrollLeft > 100);
check('"All" stays at the left while the categories scroll', scrolled && allLeft >= 0 && allLeft <= 14, `(${Math.round(allLeft)}px)`);
await p.evaluate(() => { document.querySelector('.chips-scroll').scrollLeft = 0; });

// month view: tap a day with an event -> bottom sheet
await p.tap('[data-view="calendar"]');
await p.waitForTimeout(350);
check('month grid is compact', (await p.$eval('#calScroller', (e) => e.clientHeight)) < 420);
const todayVan = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date()); // a day that always has events (Christmas market runs to 24 Dec); the site's "today" is Vancouver time
await p.tap(`.cal-cell[data-day="${todayVan}"]`);
await p.waitForTimeout(300);
const sheet = await p.evaluate(() => { const c = document.querySelector('.daycard'); const cs = c && getComputedStyle(c); return c && cs.position; });
check('tapped day opens a bottom sheet', sheet === 'fixed', `(${sheet})`);
check('sheet is inside the screen', await p.evaluate(() => { const r = document.querySelector('.daycard').getBoundingClientRect(); return r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }));
await p.tap('[data-unpin]');
check('Unpin closes the sheet', (await p.$('.dp-pinned')) === null);
// next month via button
await p.tap('[data-cal="1"]');
await p.waitForTimeout(600);
const [ty, tm] = todayVan.split('-').map(Number);
const nextMonthName = new Intl.DateTimeFormat('en-CA', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(ty, tm, 1))); // the month after the site's "today" month
check('next month button works', (await p.textContent('#calTitle')).includes(nextMonthName), `(${nextMonthName})`);
// drawer is a bottom sheet
await p.tap('[data-view="dashboard"]');
await p.tap('.np >> nth=0');
await p.waitForTimeout(300);
check('details open as a bottom sheet', await p.evaluate(() => { const r = document.querySelector('#drawer').getBoundingClientRect(); return r.bottom >= innerHeight - 1 && r.width >= innerWidth - 1 && r.top > 0; }));
await p.keyboard.press('Escape');
// options panel fits
await p.tap('#optionsBtn');
check('options panel fits the screen', await p.evaluate(() => { const r = document.querySelector('#optionsPanel').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }));
await p.tap('#optionsBtn');

// ---- a desktop window that gets narrower
const d = await b.newPage({ viewport: { width: 1280, height: 800 } });
d.on('pageerror', (e) => errs.push(e.message));
await d.goto(base + '/', { waitUntil: 'networkidle' });
check('desktop is not in phone layout', !(await d.evaluate(() => document.documentElement.classList.contains('mobile'))));
await d.setViewportSize({ width: 600, height: 800 });
await d.waitForTimeout(400);
check('narrowing the window switches to phone layout', await d.evaluate(() => document.documentElement.classList.contains('mobile')));
await d.setViewportSize({ width: 1280, height: 800 });
await d.waitForTimeout(400);
check('widening switches back', !(await d.evaluate(() => document.documentElement.classList.contains('mobile'))));
// forced phone layout on a big screen
await d.click('#optionsBtn');
await d.click('[data-pref="layout"][data-val="phone"]');
check('Options can force phone layout', await d.evaluate(() => document.documentElement.classList.contains('mobile')));
await d.click('[data-pref-reset]');
check('reset returns to automatic', !(await d.evaluate(() => document.documentElement.classList.contains('mobile'))));

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
