#!/usr/bin/env node
// Manage topics (categories) in data/topics.json.
//
//   node scripts/topics.mjs list
//   node scripts/topics.mjs upsert --name "Cricket" --rules "…" [--ignore "…"] [--id cricket] [--color #0EA5A4] [--icon shuttlecock] [--enabled true|false]
//   node scripts/topics.mjs remove --id cricket
//   node scripts/topics.mjs rename --id nfl-nba --to sports      (internal id only; events follow)
//   --attend true: you attend these in person, so registration / ticket deadlines are always researched
//   --manual true: a personal topic that research never touches (events added with scripts/event.mjs)
//
// upsert adds a topic, or updates the one with the same --id (only the fields you give are changed).

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cleanTopics, slugify } from '../lib/topics.mjs';
import { ICON_NAMES } from '../lib/icons.mjs';
import { writeFeeds } from './lib/outputs.mjs';
import { sortEvents } from './lib/merge.mjs';

const ROOT = process.env.HORIZON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOPICS_FILE = path.join(ROOT, 'data/topics.json');
const EVENTS_FILE = path.join(ROOT, 'data/events.json');
const CHANGES_FILE = path.join(ROOT, 'data/changes.json');

const [cmd, ...rest] = process.argv.slice(2);
const val = (n) => { const i = rest.indexOf(n); return i === -1 ? undefined : rest[i + 1]; };
const readJson = async (f, fb) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fb; } };

async function save(topics) {
  const now = new Date().toISOString();
  await writeFile(TOPICS_FILE, JSON.stringify({ updatedAt: now, topics }, null, 2) + '\n');
}

async function main() {
  const doc = await readJson(TOPICS_FILE, { topics: [] });
  const topics = doc.topics || [];

  if (cmd === 'list') {
    console.log(`Icons available: ${ICON_NAMES.join(', ')}\n`);
    for (const t of topics) console.log(`${t.id}\t${t.enabled === false ? '(hidden) ' : ''}${t.attend ? '(attend: research registration deadlines) ' : ''}${t.name}  [icon: ${t.icon || 'calendar'}]\n   counts: ${t.rules}\n   ignore: ${t.ignore || '-'}`);
    return;
  }

  if (cmd === 'upsert') {
    const name = val('--name');
    const id = val('--id') || (name ? slugify(name) : undefined);
    const existing = topics.find((t) => t.id === id);
    if (!existing && !name) throw new Error('A new topic needs --name (and --rules).');
    if (val('--icon') !== undefined && !ICON_NAMES.includes(val('--icon'))) throw new Error(`Unknown icon "${val('--icon')}". Choose one of: ${ICON_NAMES.join(', ')}`);
    const merged = {
      ...(existing || {}),
      id,
      ...(name !== undefined ? { name } : {}),
      ...(val('--rules') !== undefined ? { rules: val('--rules') } : {}),
      ...(val('--ignore') !== undefined ? { ignore: val('--ignore') } : {}),
      ...(val('--color') !== undefined ? { color: val('--color') } : {}),
      ...(val('--icon') !== undefined ? { icon: val('--icon') } : {}),
      ...(val('--enabled') !== undefined ? { enabled: val('--enabled') !== 'false' } : {}),
      ...(val('--manual') !== undefined ? { manual: val('--manual') === 'true' } : {}),
      ...(val('--attend') !== undefined ? { attend: val('--attend') === 'true' } : {}),
    };
    const list = existing ? topics.map((t) => (t.id === id ? merged : t)) : [...topics, merged];
    const cleaned = cleanTopics(list, topics);
    const after = cleaned.find((t) => t.id === id);
    await save(cleaned);
    const changedRules = !existing || existing.rules !== after.rules || (existing.ignore || '') !== after.ignore;
    console.log(`${existing ? 'Updated' : 'Added'} topic "${after.name}" (id: ${after.id}).`);
    console.log(changedRules ? `NEEDS_RESEARCH: ${after.id} (rules are new or changed — research it, then ingest with --replace)` : 'Rules unchanged — no new research needed.');
    return;
  }

  if (cmd === 'remove') {
    const id = val('--id');
    const target = topics.find((t) => t.id === id);
    if (!target) throw new Error(`No topic with id "${id}". Use "list" to see ids.`);
    await save(topics.filter((t) => t.id !== id));
    const ev = await readJson(EVENTS_FILE, { events: [], topics: {} });
    const kept = (ev.events || []).filter((e) => e.topicId !== id);
    delete (ev.topics || {})[id];
    await writeFile(EVENTS_FILE, JSON.stringify({ ...ev, events: kept }, null, 2) + '\n');
    const left = topics.filter((t) => t.id !== id);
    await writeFeeds(ROOT, sortEvents(kept), left);
    console.log(`Removed topic "${target.name}" and its ${(ev.events || []).length - kept.length} event(s).`);
    return;
  }

  if (cmd === 'rename') { // change a topic's internal id (events and history follow)
    const from = val('--id');
    const to = val('--to');
    if (!topics.some((t) => t.id === from)) throw new Error(`No topic with id "${from}".`);
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(to || '') || topics.some((t) => t.id === to)) throw new Error(`"${to}" is not a free, valid id.`);
    await save(topics.map((t) => (t.id === from ? { ...t, id: to } : t)));
    const ev = await readJson(EVENTS_FILE, { events: [], topics: {} });
    const fix = (id) => id.replace(new RegExp(`^${from}--`), `${to}--`);
    ev.events = (ev.events || []).map((e) => (e.topicId === from ? { ...e, topicId: to, id: fix(e.id) } : e));
    if (ev.topics?.[from]) { ev.topics[to] = ev.topics[from]; delete ev.topics[from]; }
    await writeFile(EVENTS_FILE, JSON.stringify(ev, null, 2) + '\n');
    const ch = await readJson(CHANGES_FILE, null);
    if (ch) await writeFile(CHANGES_FILE, JSON.stringify({ ...ch, changes: ch.changes.map((c) => (c.topicId === from ? { ...c, topicId: to, eventId: c.eventId && fix(c.eventId) } : c)) }, null, 2) + '\n');
    await writeFeeds(ROOT, ev.events, topics.map((t) => (t.id === from ? { ...t, id: to } : t)));
    console.log(`Renamed topic id "${from}" to "${to}".`);
    return;
  }

  throw new Error('Usage: topics.mjs list | upsert --name … --rules … | remove --id … | rename --id old --to new');
}

main().catch((e) => { console.error(`Error: ${e.message}`); process.exitCode = 1; });
