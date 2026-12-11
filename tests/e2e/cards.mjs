// Going cards in reverse colours, Not going one-liners at the bottom, tags on their own line, Compact spacing and Text size
// reaching the calendars. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() + n * 864e5));
// a quiet day (no events at all), so the cards are not pushed under "+N more" by real data
const all = (await (await fetch(base + '/data/events.json')).json()).events;
let d = day(40);
for (let n = 40; n < 330; n++) { const x = day(n); if (!all.some((e) => e.start && e.start <= x && (e.end || e.start) >= x) && !all.some((e) => (e.related || []).some((r) => r.date === x))) { d = x; break; } }
const mk = (id, topicId, title, extra = {}) => ({ id, topicId, title, status: 'confirmed', start: d, end: null, expectedMonth: d.slice(0, 7), sourceUrl: 'https://x.ca', verifiedAt: 'now', location: 'Test Place', ...extra });
const route = async (p) => p.route('**/data/events.json', async (r) => {
  const doc = await (await r.fetch()).json();
  doc.events.push(mk('t--no', 'sports', 'Test Not Going Thing'), mk('t--go', 'cars', 'Test Going Thing'), mk('t--plain', 'tech', 'Test Plain Thing', { status: 'tentative', windowLabel: 'Date to be confirmed' }), mk('t--maybe', 'science', 'Test Maybe Thing'));
  await r.fulfill({ json: doc });
});
const setRsvp = async (p) => {
  await p.evaluate(() => localStorage.setItem('horizon:rsvp', JSON.stringify({ 't--no': 'no', 't--go': 'going', 't--maybe': 'maybe' })));
  await p.reload({ waitUntil: 'networkidle' });
};


// the Going colour is the event's own category colour, darkened: build the expected colour in the browser and compare
const expectedGoing = (p, sel) => p.$eval(sel, (el) => {
  const c = getComputedStyle(el).getPropertyValue('--c').trim();
  const t = document.createElement('i');
  t.style.background = `color-mix(in srgb, ${c} 62%, #000)`;
  document.body.appendChild(t);
  const want = getComputedStyle(t).backgroundColor;
  t.remove();
  return { want, got: getComputedStyle(el).backgroundColor, isOldGreen: getComputedStyle(el).backgroundColor === 'rgb(22, 101, 52)' };
});

const b = await chromium.launch();
const errs = [];

// ---------- desktop
{
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await route(p);
  await p.goto(base + `/#v=week&w=${d}`, { waitUntil: 'networkidle' });
  await setRsvp(p);
  await p.waitForTimeout(400);
  const col = `.wk-col[data-day="${d}"]`;
  const titles = await p.$$eval(`${col} .wk-title`, (e) => e.map((x) => x.textContent.trim()).filter((t) => /^Test /.test(t)));
  check('week: the Not going event is last in its day', titles[titles.length - 1] === 'Test Not Going Thing', titles.join(' | '));

  const no = await p.$eval(`${col} .wk-ev:has(.wk-title:text-is("Test Not Going Thing"))`, (e) => ({ h: e.getBoundingClientRect().height, meta: getComputedStyle(e.querySelector('.wk-meta')).display, cls: e.className }));
  const plain = await p.$eval(`${col} .wk-ev:has(.wk-title:text-is("Test Plain Thing"))`, (e) => e.getBoundingClientRect().height);
  check('week: Not going is shortened to one line', no.cls.includes('is-no') && no.meta === 'none' && no.h < plain * 0.6, JSON.stringify({ no: Math.round(no.h), plain: Math.round(plain) }));

  const go = await p.$eval(`${col} .wk-ev:has(.wk-title:text-is("Test Going Thing"))`, (e) => {
    const cs = getComputedStyle(e);
    const ic = e.querySelector('.wk-ic').getBoundingClientRect();
    const mk = e.querySelector('.rsvp-mark')?.getBoundingClientRect();
    return { bg: cs.backgroundColor, color: getComputedStyle(e.querySelector('.wk-title')).color, markBelow: mk ? mk.top >= ic.bottom - 1 && Math.abs(mk.left - ic.left) < 12 : false, markSize: mk ? mk.width : 99 };
  });
  const gw = await expectedGoing(p, `${col} .wk-ev:has(.wk-title:text-is("Test Going Thing"))`);
  check('week: Going card uses its category colour (not one fixed green), with white text', gw.got === gw.want && !gw.isOldGreen && go.color === 'rgb(255, 255, 255)', JSON.stringify({ ...gw, color: go.color }));
  check('week: the round check is small and sits just below the icon on the left', go.markBelow && go.markSize <= 16, JSON.stringify(go));

  // month cell
  await p.goto(base + `/#v=calendar&d=${d}`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  const pills = await p.$$eval(`.cal-cell[data-day="${d}"] .pill`, (e) => e.filter((x) => /Test /.test(x.textContent)).map((x) => [x.textContent.trim(), x.className, getComputedStyle(x).backgroundColor, x.getBoundingClientRect().height]));
  const names = pills.map((x) => x[0]);
  check('month: the Not going event is listed after the others (when it fits)', names.length === 0 || !names.some((n) => /Not Going/.test(n)) || /Not Going/.test(names[names.length - 1]), names.join(' | '));
  const goPill = pills.find((x) => /Going Thing/.test(x[0]) && !/Not/.test(x[0]));
  check('month: a Going pill uses its category colour', !goPill || (goPill[2] !== 'rgb(22, 101, 52)' && goPill[2] !== 'rgba(0, 0, 0, 0)'), JSON.stringify(goPill));
  const noPill = pills.find((x) => /Not Going/.test(x[0]));
  check('month: a Not going pill is one line', !noPill || noPill[3] <= 24, JSON.stringify(noPill));

  // day pane (right column): the Not going event is still there in full
  await p.click(`.cal-cell[data-day="${d}"]`);
  await p.waitForTimeout(300);
  const pane = await p.$eval('.daycard', (e) => e.textContent);
  check('side pane still shows the Not going event in full', pane.includes('Test Not Going Thing') && pane.includes('Test Place'));
  const dp = await p.$eval('.daycard .dp-row.is-no', (e) => { const ic = e.querySelector('.dp-ic').getBoundingClientRect(); const bs = [...e.querySelectorAll('.dp-rb')].map((b) => b.getBoundingClientRect()); return { meta: getComputedStyle(e.querySelector('.dp-meta')).display, buttons: bs.length, below: bs.every((b) => b.top >= ic.bottom - 1 && b.left >= ic.left - 8), pressedNo: e.querySelector('.dp-rb-no').getAttribute('aria-pressed'), h: e.getBoundingClientRect().height }; });
  check('side pane card keeps its info lines and has two small buttons under the icon (Not going pressed)', dp.meta !== 'none' && dp.buttons === 2 && dp.below && dp.pressedNo === 'true' && dp.h > 36, JSON.stringify(dp));

  // list rows: tags on their own line under the info lines
  await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
  const tagLine = await p.$eval('.row:has(.row-title:text-is("Test Plain Thing"))', (r) => {
    const meta = r.querySelector('.row-meta').getBoundingClientRect();
    const end = r.querySelector('.row-end').getBoundingClientRect();
    const title = r.querySelector('.row-title').getBoundingClientRect();
    return { below: end.top >= meta.bottom - 1, wide: end.left <= title.left + 2 };
  });
  check('list cards: tags (Tentative etc.) are on their own line under the info', tagLine.below && tagLine.wide, JSON.stringify(tagLine));
  const goRow = await p.$eval('.row:has(.row-title:text-is("Test Going Thing"))', (r) => ({ bg: getComputedStyle(r).backgroundColor, color: getComputedStyle(r.querySelector('.row-title')).color }));
  const gr = await expectedGoing(p, '.row:has(.row-title:text-is("Test Going Thing"))');
  check('list cards: Going uses its category colour with white text', gr.got === gr.want && !gr.isOldGreen && goRow.color === 'rgb(255, 255, 255)', JSON.stringify({ ...gr, color: goRow.color }));
  check('list cards: Not going still listed', (await p.textContent('#view')).includes('Test Not Going Thing'));

  // Compact spacing changes the lists AND the calendars
  const measure = async () => {
    await p.goto(base + `/#v=agenda`, { waitUntil: 'networkidle' });
    const row = await p.$eval('.row', (r) => r.getBoundingClientRect().height);
    await p.goto(base + `/#v=week&w=${d}`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(300);
    const wk = await p.$eval(`${col} .wk-ev:has(.wk-title:text-is("Test Plain Thing"))`, (e) => e.getBoundingClientRect().height);
    await p.goto(base + `/#v=calendar`, { waitUntil: 'networkidle' });
    await p.waitForTimeout(300);
    const cell = await p.$$eval('.cal-cell[data-day] .pill', (e) => e.filter((x) => x.offsetParent && getComputedStyle(x).display !== 'none').length); // events that fit in the month grid
    return { row, wk, cell };
  };
  const normal = await measure();
  await p.evaluate(() => localStorage.setItem('horizon:prefs', JSON.stringify({ density: 'compact' })));
  await p.reload({ waitUntil: 'networkidle' });
  const compact = await measure();
  check('Compact: list cards are clearly shorter', compact.row < normal.row * 0.85, JSON.stringify({ normal: normal.row, compact: compact.row }));
  check('Compact: week cards are clearly shorter', compact.wk < normal.wk * 0.88, JSON.stringify({ normal: normal.wk, compact: compact.wk }));
  check('Compact: the month calendar fits more events into each day', compact.cell > normal.cell, JSON.stringify({ normal: normal.cell, compact: compact.cell }));

  // Text size reaches the calendars and the page still fits
  await p.evaluate(() => localStorage.setItem('horizon:prefs', JSON.stringify({ textSize: 'xlarge' })));
  await p.goto(base + `/#v=week&w=${d}`, { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  const big = await p.$eval(`${col} .wk-title`, (e) => e.getBoundingClientRect().height);
  await p.evaluate(() => localStorage.setItem('horizon:prefs', JSON.stringify({ textSize: 'small' })));
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  const small = await p.$eval(`${col} .wk-title`, (e) => e.getBoundingClientRect().height);
  check('Text size: Larger and Small change the text in the week calendar', big > small * 1.2, JSON.stringify({ small, big }));
  await p.evaluate(() => localStorage.setItem('horizon:prefs', JSON.stringify({ textSize: 'xlarge' })));
  await p.goto(base + '/#v=calendar', { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  check('Text size: the month calendar still fits the screen at the largest size', await p.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 2 && document.documentElement.scrollWidth <= window.innerWidth + 2));
  await p.click('#optionsBtn');
  check('Options offers four text sizes', (await p.$$('[data-pref="textSize"]')).length === 4);
}

// ---------- phone
{
  const p = await (await b.newContext({ ...devices['Pixel 7'] })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await route(p);
  await p.goto(base + '/#v=agenda', { waitUntil: 'networkidle' });
  await setRsvp(p);
  const t = await p.$eval('.row:has(.row-title:text-is("Test Plain Thing"))', (r) => ({ below: r.querySelector('.row-end').getBoundingClientRect().top >= r.querySelector('.row-meta').getBoundingClientRect().bottom - 1 }));
  check('phone: tags are on their own line', t.below);
  const g = await p.$eval('.row:has(.row-title:text-is("Test Going Thing"))', (r) => getComputedStyle(r).backgroundColor);
  check('phone: Going card uses its category colour', g !== 'rgb(22, 101, 52)' && g !== 'rgba(0, 0, 0, 0)', g);
  check('phone: no sideways scrolling', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: '/tmp/cards-phone.png' });
}

check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
