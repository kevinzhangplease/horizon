// Small interactions: Undo after reset, "Copied" on the button, tab highlight, Options grows from the gear, folded sections animate, chips slide.
// Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const b = await chromium.launch();
for (const [label, vp] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await b.newContext({ viewport: vp, hasTouch: label === 'phone', isMobile: label === 'phone', permissions: ['clipboard-read', 'clipboard-write'] });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${base}/#v=agenda`, { waitUntil: 'networkidle' });

  // Undo after "Reset to defaults"
  await p.click('#optionsBtn');
  check(`${label}: Options grows out of the gear`, /px -?\d+px$/.test(await p.evaluate(() => document.querySelector('#optionsPanel').style.transformOrigin)));
  await p.click('#optionsPanel button:has-text("Dark")');
  await p.click('[data-pref-reset]');
  check(`${label}: reset puts the theme back`, (await p.evaluate(() => document.documentElement.getAttribute('data-theme'))) === null);
  await p.click('#toast .toast-undo');
  check(`${label}: Undo brings the theme back`, (await p.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'dark');
  await p.evaluate(() => localStorage.removeItem('horizon:prefs'));

  // Copy turns into "Copied" on the button itself
  await p.goto(`${base}/#v=agenda`, { waitUntil: 'networkidle' });
  await p.reload({ waitUntil: 'networkidle' });
  await p.click('[data-event]');
  await p.waitForSelector('[data-copy-link]');
  const btn = p.locator('[data-copy-link]');
  await btn.click();
  await p.waitForTimeout(120);
  check(`${label}: Copy link button says Copied`, /Copied/.test(await btn.textContent()));
  await p.waitForTimeout(1900);
  check(`${label}: ...then goes back`, /Copy link/.test(await btn.textContent()));

  // Tab highlight follows the selected tab and glides
  await p.keyboard.press('Escape');
  await p.goto(`${base}/#v=dashboard`, { waitUntil: 'networkidle' });
  const pillX = () => p.evaluate(() => Math.round(document.querySelector('.tab-pill').getBoundingClientRect().x));
  const selX = () => p.evaluate(() => Math.round(document.querySelector('.segmented [aria-selected="true"]').getBoundingClientRect().x));
  const x0 = await pillX();
  await p.click('[data-view="news"]');
  await p.waitForTimeout(70);
  const xMid = await pillX();
  await p.waitForTimeout(450);
  check(`${label}: tab highlight lands on the new tab`, (await pillX()) === (await selX()));
  check(`${label}: ...and glides there`, xMid !== x0 && xMid !== (await pillX()));

  // Folded section opens smoothly
  await p.click('[data-view="dashboard"]');
  await p.waitForTimeout(400);
  const d = p.locator('details[data-behind]');
  if (await d.count()) {
    const H = () => d.evaluate((e) => Math.round(e.getBoundingClientRect().height));
    if (await d.evaluate((e) => e.open)) { await d.locator('summary').click(); await p.waitForTimeout(450); }
    const closed = await H();
    await d.locator('summary').click();
    await p.waitForTimeout(80);
    const mid = await H();
    await p.waitForTimeout(500);
    const open = await H();
    check(`${label}: "Behind the scenes" opens smoothly`, mid > closed && mid < open, `${closed} → ${mid} → ${open}`);
  }
  check(`${label}: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}

// chips slide while dragging (desktop)
{
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto(`${base}/#v=agenda`, { waitUntil: 'networkidle' });
  const boxes = await p.$$eval('#chips .chip[data-topic]', (c) => c.filter((x) => x.dataset.topic).map((x) => { const r = x.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }));
  await p.mouse.move(...boxes[0]); await p.mouse.down();
  await p.mouse.move(boxes[0][0] + 12, boxes[0][1], { steps: 3 });
  await p.mouse.move(boxes[3][0] + 4, boxes[3][1], { steps: 4 });
  const sliding = await p.evaluate(() => [...document.querySelectorAll('#chips .chip[data-topic]')].filter((c) => c.getAnimations().length).length);
  await p.mouse.up();
  check('dragging a category slides the others out of the way', sliding >= 2, `${sliding} chips moving`);
}
await b.close();
console.log(fail.length ? `\n${fail.length} FAILED` : '\nall good');
process.exit(fail.length ? 1 : 0);
