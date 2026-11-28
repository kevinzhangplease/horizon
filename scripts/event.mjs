#!/usr/bin/env node
// Personal events: your own dates (a deadline, a trip) shown alongside the researched ones.
// Research never touches them.
//
//   node scripts/event.mjs add --topic <id> --title "…" --start YYYY-MM-DD [--end YYYY-MM-DD] [--location "…"] [--notes "…"] [--url https://…]
//   node scripts/event.mjs list
//   node scripts/event.mjs remove --id <event id>

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { isISODate, isValidZone, zonedToUtcMs } from '../lib/dates.mjs';
import { makeId, isHttpUrl } from './lib/validate.mjs';
import { sortEvents } from './lib/merge.mjs';
import { writeFeeds } from './lib/outputs.mjs';

const ROOT = process.env.HORIZON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EVENTS_FILE = path.join(ROOT, 'data/events.json');
const [cmd, ...rest] = process.argv.slice(2);
const val = (n) => { const i = rest.indexOf(n); return i === -1 ? undefined : rest[i + 1]; };
const readJson = async (f, fb) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return fb; } };

async function main() {
  const topics = (await readJson(path.join(ROOT, 'data/topics.json'), { topics: [] })).topics || [];
  const doc = await readJson(EVENTS_FILE, { events: [], topics: {} });
  const save = async () => {
    doc.events = sortEvents(doc.events);
    await writeFile(EVENTS_FILE, JSON.stringify(doc, null, 2) + '\n');
    await writeFeeds(ROOT, doc.events, topics);
  };

  if (cmd === 'list') {
    for (const e of doc.events.filter((x) => x.personal)) console.log(`${e.id}\t${e.start}${e.end ? `–${e.end}` : ''}\t${e.title}`);
    return;
  }
  if (cmd === 'add') {
    const topicId = val('--topic'), title = val('--title'), start = val('--start'), end = val('--end');
    if (!topics.some((t) => t.id === topicId)) throw new Error(`Unknown topic "${topicId}". Use: node scripts/topics.mjs list`);
    if (!title || !isISODate(start)) throw new Error('Need --title and --start YYYY-MM-DD.');
    if (end && (!isISODate(end) || end < start)) throw new Error('--end must be a date on or after --start.');
    const url = val('--url');
    const tm = val('--time');
    const etm = val('--end-time');
    const zone = val('--tz') || 'America/Vancouver';
    if (tm && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(tm) || !isValidZone(zone))) throw new Error('--time must be HH:MM (24-hour) and --tz a real time zone name.');
    const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
    let startsAt = null, endsAt = null;
    if (tm) {
      const ms = zonedToUtcMs(start, tm, zone);
      startsAt = iso(ms);
      if (etm && /^([01]\d|2[0-3]):[0-5]\d$/.test(etm) && !end) { let em = zonedToUtcMs(start, etm, zone); if (em <= ms) em += 86400000; endsAt = iso(em); }
    }
    const now = new Date().toISOString();
    const event = {
      id: makeId(topicId, title, start.slice(0, 4)), topicId, title: title.slice(0, 140), status: 'confirmed', personal: true,
      start, end: end && end !== start ? end : null, timeUtc: null, expectedMonth: start.slice(0, 7), windowLabel: null,
      location: val('--location') || null, sourceUrl: isHttpUrl(url) ? url : null, sourceName: isHttpUrl(url) ? 'Your link' : 'Added by you',
      ...(startsAt ? { startsAt, timeUtc: startsAt.slice(11, 16), startTime: tm, timeZone: zone, ...(endsAt ? { endsAt, endTime: etm } : {}) } : {}),
      notes: val('--notes') || null, verifiedAt: now, firstSeen: now, lastSeen: now, missedRuns: 0,
    };
    if (doc.events.some((e) => e.id === event.id)) throw new Error(`An event with id ${event.id} already exists.`);
    doc.events.push(event);
    await save();
    console.log(`Added "${event.title}" (${event.id}).`);
    return;
  }
  if (cmd === 'remove') {
    const target = doc.events.find((e) => e.id === val('--id'));
    if (!target) throw new Error('No event with that id (see: node scripts/event.mjs list).');
    if (!target.personal) throw new Error('Only personal events can be removed here; researched events are managed by updates.');
    doc.events = doc.events.filter((e) => e !== target);
    await save();
    console.log(`Removed "${target.title}".`);
    return;
  }
  throw new Error('Usage: event.mjs add --topic … --title … --start … | list | remove --id …');
}
main().catch((e) => { console.error(`Error: ${e.message}`); process.exitCode = 1; });
