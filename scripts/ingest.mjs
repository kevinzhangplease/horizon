#!/usr/bin/env node
// Saves research results into the site's data, after strict checking.
//
//   node scripts/ingest.mjs --findings path/to/findings.json [--replace] [--no-links] [--dry-run]
//   node scripts/ingest.mjs --rebuild        # re-check saved data and regenerate calendar.ics
//
// findings.json looks like:
//   { "f1": [ { "title": "...", "status": "confirmed|tentative|tbd", "start": "YYYY-MM-DD" | null, ... } ], "tech": [ ... ] }
// Topics listed in the file are updated; topics not listed are left untouched.
// --replace: throw away a listed topic's old events first (use after its rules changed).

import './lib/proxy.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { todayIn, windowFor } from '../lib/dates.mjs';
import { buildICS } from '../lib/ics.mjs';
import { normalizeEvent } from './lib/validate.mjs';
import { mergeTopic, sortEvents, isPast } from './lib/merge.mjs';
import { applyVerification } from './lib/verify.mjs';
import { checkUrl } from './lib/links.mjs';

const ROOT = process.env.HORIZON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOPICS_FILE = path.join(ROOT, 'data/topics.json');
const EVENTS_FILE = path.join(ROOT, 'data/events.json');
const ICS_FILE = path.join(ROOT, 'calendar.ics');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const readJson = async (f, fb) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fb; } };
const log = (...a) => console.log(...a);

async function main() {
  const runAt = new Date().toISOString();
  const today = process.env.TODAY || val('--today') || todayIn();
  const window = windowFor(today);
  const topics = (await readJson(TOPICS_FILE, { topics: [] })).topics || [];
  const topicIds = new Set(topics.map((t) => t.id));
  const saved = await readJson(EVENTS_FILE, { events: [], topics: {}, generatedAt: null });
  const meta = { ...(saved.topics || {}) };
  let all = (saved.events || []).filter((e) => topicIds.has(e.topicId) && !isPast(e, today));
  const before = (saved.events || []).length;
  let generatedAt = saved.generatedAt || null;
  let problems = 0;

  if (flag('--rebuild')) {
    log('Rebuilding from saved data…');
  } else {
    const file = val('--findings');
    if (!file) throw new Error('Give --findings <file.json> (or --rebuild).');
    const findings = JSON.parse(await readFile(path.resolve(file), 'utf8'));
    const ids = Object.keys(findings);
    if (!ids.length) throw new Error('The findings file has no topics in it.');
    log(`Saving research · today ${today} · window to ${window.end} · ${ids.length} topic(s)`);

    for (const id of ids) {
      if (!topicIds.has(id)) { log(`\n✗ "${id}" is not a topic in data/topics.json — skipped.`); problems++; continue; }
      const raw = findings[id];
      if (!Array.isArray(raw)) { log(`\n✗ "${id}": expected a list of events — skipped.`); problems++; continue; }
      log(`\n▶ ${topics.find((t) => t.id === id).name}`);

      const fresh = [];
      const rejected = {};
      for (const r of raw) {
        const { event, reason } = normalizeEvent(r, id, { today, windowEnd: window.end });
        if (event) fresh.push(event);
        else rejected[reason] = [...(rejected[reason] || []), String(r?.title || '(untitled)')];
      }

      const states = new Map();
      if (!flag('--no-links')) {
        const urls = [...new Set(fresh.filter((e) => e.status === 'confirmed').map((e) => e.sourceUrl).filter(Boolean))];
        await Promise.all(urls.map(async (u) => states.set(u, await checkUrl(u))));
      }
      applyVerification(fresh, states, runAt);

      const old = flag('--replace') ? [] : all.filter((e) => e.topicId === id);
      const { events, stats } = mergeTopic(old, fresh, { today, runAt });
      for (const e of events) if (e.status === 'confirmed' && e.lastSeen === runAt) e.verifiedAt = runAt;

      all = all.filter((e) => e.topicId !== id).concat(events);
      meta[id] = { lastSuccess: runAt, lastError: null, count: events.length };
      generatedAt = runAt;

      const counts = events.reduce((m, e) => ({ ...m, [e.status]: (m[e.status] || 0) + 1 }), {});
      log(`   received ${raw.length} · accepted ${fresh.length} · now showing ${events.length} ${JSON.stringify(counts)}`);
      for (const [why, titles] of Object.entries(rejected)) log(`   rejected (${why}): ${titles.join('; ')}`);
      if (stats.keptFromBefore) log(`   kept from earlier runs (not re-reported this time): ${stats.keptFromBefore}`);
      if (stats.droppedMissing) log(`   removed (no longer reported): ${stats.droppedMissing}`);
      for (const e of fresh.filter((x) => x.status !== 'confirmed' && x.notes && /verified|opened|link/.test(x.notes))) log(`   ⚠ ${e.title}: ${e.notes}`);
    }
  }

  for (const id of Object.keys(meta)) if (!topicIds.has(id)) delete meta[id];
  const sorted = sortEvents(all);
  const doc = { generatedAt, window, topics: meta, events: sorted };
  if (flag('--dry-run')) { log('\n(dry run — nothing written)'); return problems; }
  await writeFile(EVENTS_FILE, JSON.stringify(doc, null, 2) + '\n');
  await writeFile(ICS_FILE, buildICS(sorted, Object.fromEntries(topics.map((t) => [t.id, t]))));
  log(`\nEvents on the site: ${before} before → ${sorted.length} after. Wrote data/events.json and calendar.ics.`);
  return problems;
}

main().then((p) => { process.exitCode = p ? 2 : 0; }).catch((e) => { console.error(`Error: ${e.message}`); process.exitCode = 1; });
