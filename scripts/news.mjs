#!/usr/bin/env node
// Saves the news feed (data/news.json) after strict checking.
//
//   node scripts/news.mjs --findings path/to/news-findings.json [--no-links] [--dry-run]
//   node scripts/news.mjs --rebuild        # drop headlines that are too old, re-sort
//
// findings.json looks like:
//   { "sports": [ { "title": "...", "source": "Sportsnet", "url": "https://…", "publishedAt": "2026-11-27",
//                   "summary": "One plain sentence in your own words.", "eventId": "sports--super-bowl-lxi--2027" } ], "tech": [ … ] }
// A category listed in the file gets exactly those headlines (up to 5, newest first); categories not listed are kept
// until their headlines are 21 days old. Dead links (404/410) are rejected.

import './lib/proxy.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { todayIn } from '../lib/dates.mjs';
import { checkUrl } from './lib/links.mjs';
import { cleanNewsItem, mergeNews, PER_TOPIC, MAX_AGE_DAYS } from './lib/news.mjs';

const ROOT = process.env.HORIZON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NEWS_FILE = path.join(ROOT, 'data/news.json');
const TOPICS_FILE = path.join(ROOT, 'data/topics.json');
const EVENTS_FILE = path.join(ROOT, 'data/events.json');

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i === -1 ? null : args[i + 1]; };
const readJson = async (f, fb) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fb; } };

async function main() {
  const today = process.env.TODAY || val('--today') || todayIn();
  const topics = (await readJson(TOPICS_FILE, { topics: [] })).topics || [];
  const topicIds = new Set(topics.map((t) => t.id));
  const eventIds = new Set(((await readJson(EVENTS_FILE, { events: [] })).events || []).map((e) => e.id));
  const saved = await readJson(NEWS_FILE, { generatedAt: null, items: [] });
  const incoming = {};
  const report = [];

  if (flag('--rebuild')) {
    console.log('Rebuilding the news from saved data…');
  } else {
    const file = val('--findings');
    if (!file) throw new Error('Give --findings <file.json> (or --rebuild).');
    const findings = JSON.parse(await readFile(path.resolve(file), 'utf8'));
    for (const [tid, list] of Object.entries(findings)) {
      if (!topicIds.has(tid)) { report.push(`▶ ${tid}: unknown category, skipped`); continue; }
      const accepted = [];
      const rejected = [];
      for (const raw of Array.isArray(list) ? list : []) {
        const r = cleanNewsItem(raw, tid, { today, eventIds });
        if (!r.item) { rejected.push(`${String(raw?.title || '?').slice(0, 50)} (${r.reason})`); continue; }
        if (!flag('--no-links')) {
          const c = await checkUrl(r.item.url);
          if (c.state === 'dead') { rejected.push(`${r.item.title.slice(0, 50)} (link is dead: ${c.status})`); continue; }
        }
        accepted.push(r.item);
      }
      incoming[tid] = accepted;
      report.push(`▶ ${topics.find((t) => t.id === tid).name}: received ${Array.isArray(list) ? list.length : 0} · accepted ${accepted.length}${rejected.length ? ` · rejected ${rejected.length}` : ''}`);
      for (const x of rejected) report.push(`     rejected: ${x}`);
    }
  }

  const items = mergeNews(saved.items || [], incoming, { today, topicIds });
  console.log(report.join('\n'));
  const perTopic = topics.map((t) => `${t.name} ${items.filter((i) => i.topicId === t.id).length}`).join(' · ');
  console.log(`\nNews on the site: ${(saved.items || []).length} before → ${items.length} after (max ${PER_TOPIC} per category, ${MAX_AGE_DAYS} days).\n${perTopic}`);
  if (flag('--dry-run')) { console.log('Dry run: nothing written.'); return; }
  const generatedAt = flag('--rebuild') ? saved.generatedAt : new Date().toISOString();
  await writeFile(NEWS_FILE, JSON.stringify({ generatedAt, items }, null, 2) + '\n');
  console.log('Wrote data/news.json.');
}

main().catch((e) => { console.error(`Error: ${e.message}`); process.exit(1); });
