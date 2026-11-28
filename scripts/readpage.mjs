#!/usr/bin/env node
// Open a web page (or PDF) and print its readable text, optionally only lines matching a pattern.
// Use it to read an official source page and see the date for yourself (then set sourceChecked: true).
//
//   node scripts/readpage.mjs <url> [regex] [maxLines]
//   node scripts/readpage.mjs https://www.ces.tech/ "2027|January"      # only matching lines
//
// Works for HTML and PDF (PDF needs `pdftotext`, which is normally installed).

import './lib/proxy.mjs';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [url, pattern, max = '60'] = process.argv.slice(2);
if (!url) { console.error('Usage: readpage.mjs <url> [regex] [maxLines]'); process.exit(1); }

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&#8217;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));

try {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/pdf,*/*',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) { console.log(`FAILED ${res.status} ${url}`); process.exit(0); }
  const type = res.headers.get('content-type') || '';
  let lines;
  if (/pdf/i.test(type) || /\.pdf(\?|$)/i.test(url)) {
    const dir = mkdtempSync(path.join(tmpdir(), 'readpage-'));
    const file = path.join(dir, 'page.pdf');
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    const r = spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
    if (r.status !== 0) { console.log('FAILED could not read the PDF (pdftotext missing?)'); process.exit(0); }
    lines = r.stdout.split('\n');
  } else {
    const html = await res.text();
    lines = decode(html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '\n')).split('\n');
  }
  lines = lines.map((l) => l.trim()).filter(Boolean);
  const rx = pattern ? new RegExp(pattern, 'i') : null;
  const hits = (rx ? lines.filter((l) => rx.test(l)) : lines).filter((l) => l.length < 500);
  console.log(`OK ${res.status} ${res.url} · ${lines.length} lines${rx ? `, ${hits.length} matching` : ''}`);
  for (const l of hits.slice(0, Number(max))) console.log(`  ${l}`);
} catch (e) {
  console.log(`FAILED ${url}: ${e.cause?.code || e.message}`);
}
