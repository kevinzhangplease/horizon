#!/usr/bin/env node
// Quick health check of every source link (no AI, no research). Dead links are flagged and
// "confirmed" events whose source page is gone are shown as tentative until someone re-verifies them.
//
//   node scripts/check.mjs [--dry-run]

import './lib/proxy.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { checkUrl } from './lib/links.mjs';
import { writeFeeds } from './lib/outputs.mjs';

const ROOT = process.env.HORIZON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVENTS_FILE = path.join(ROOT, 'data/events.json');
const readJson = async (f, fb) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fb; } };

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()); }));
}

async function main() {
  const doc = await readJson(EVENTS_FILE, { events: [] });
  const topics = (await readJson(path.join(ROOT, 'data/topics.json'), { topics: [] })).topics || [];
  const now = new Date().toISOString();
  const urls = [...new Set((doc.events || []).flatMap((e) => [e.sourceUrl, ...(e.related || []).map((r) => r.sourceUrl)]).filter(Boolean))];
  console.log(`Checking ${urls.length} source links…`);
  const results = new Map();
  await pool(urls, 8, async (u) => results.set(u, await checkUrl(u)));

  let dead = 0, unknown = 0, downgraded = 0;
  for (const e of doc.events || []) {
    if (!e.sourceUrl) continue;
    const r = results.get(e.sourceUrl);
    e.linkCheckedAt = now;
    e.linkState = r.state;
    if (r.state === 'dead') {
      dead++;
      console.log(`  ✗ dead link: ${e.title} — ${e.sourceUrl}`);
      if (e.status === 'confirmed') {
        e.status = 'tentative';
        e.windowLabel = e.windowLabel || 'Source link no longer opens';
        e.notes = `${e.notes ? `${e.notes} ` : ''}Source link no longer opens, so this is not shown as confirmed.`;
        downgraded++;
      }
    } else if (r.state === 'unknown') unknown++;
  }
  console.log(`\nLinks: ${urls.length - dead - unknown} ok · ${dead} dead · ${unknown} could not be checked from here.`);
  if (downgraded) console.log(`${downgraded} event(s) moved from confirmed to tentative.`);
  if (process.argv.includes('--dry-run')) return console.log('(dry run — nothing written)');
  doc.linksCheckedAt = now;
  await writeFile(EVENTS_FILE, JSON.stringify(doc, null, 2) + '\n');
  await writeFeeds(ROOT, doc.events, topics);
}

main().catch((e) => { console.error(`Error: ${e.message}`); process.exitCode = 1; });
