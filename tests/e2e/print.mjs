// Printable month: one landscape page with the month's events. Needs Playwright (see smoke.mjs).
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3002';
const fail = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`); if (!ok) fail.push(name); };

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { window.print = () => { window.__printed = true; }; }); // do not open a print dialog in the test
await p.goto(base + '/#v=calendar&m=2027-03', { waitUntil: 'networkidle' });
await p.waitForTimeout(400);
await p.click('[data-print]');
check('Print builds the sheet and asks the browser to print', await p.evaluate(() => window.__printed === true && !!document.getElementById('printSheet')));
const sheet = await p.textContent('#printSheet');
check('sheet has the month and its events', sheet.includes('March 2027') && sheet.includes('Spring break') && sheet.includes('Concacaf'));
await p.emulateMedia({ media: 'print' });
check('in print only the sheet is visible', await p.evaluate(() => getComputedStyle(document.querySelector('.app')).display === 'none' && getComputedStyle(document.getElementById('printSheet')).display !== 'none'));
const pdf = await p.pdf({ landscape: true, preferCSSPageSize: true });
const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
check('fits on one page', pages === 1, `(${pages} page(s))`);
check('no page errors', errs.length === 0, errs.join(' | '));
await b.close();
process.exit(fail.length ? 1 : 0);
