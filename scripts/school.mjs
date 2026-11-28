#!/usr/bin/env node
// Refreshes the SAVED copy of the school's days off (data/calendar-layer.json) from the school's live calendar feed.
// The website reads the feed live; this saved copy is only the fallback for when the feed is down.
// BC statutory holidays (source 1) are kept as they are; they come from the BC government page.
//
//   node scripts/school.mjs [--dry-run]

import './lib/proxy.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseSchoolICS, SCHOOL_FEED_URL } from '../lib/schoolcal.mjs';
import { todayIn, addDays, addMonths } from '../lib/dates.mjs';

const ROOT = process.env.HORIZON_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'data/calendar-layer.json');

async function main() {
  const res = await fetch(SCHOOL_FEED_URL, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HorizonCalendar/1.0)' } });
  if (!res.ok) throw new Error(`The school calendar answered ${res.status}.`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('The school calendar address did not return a calendar.');
  const feed = parseSchoolICS(text);
  const today = process.env.TODAY || todayIn();
  const from = addDays(today, -7);
  const to = addMonths(today, 13);
  const doc = JSON.parse(await readFile(FILE, 'utf8'));
  const holidays = doc.days.filter((d) => d.kind === 'holiday' && d.source === 1);
  const hDates = new Set(holidays.map((d) => d.start));
  const school = feed
    .filter((d) => (d.end || d.start) >= from && d.start <= to && (d.kind !== 'holiday' || !hDates.has(d.start)))
    .map((d) => ({ start: d.start, ...(d.end ? { end: d.end } : {}), kind: d.kind, label: d.label, source: 0 }));
  const days = [...holidays.filter((d) => (d.end || d.start) >= from), ...school].sort((a, b) => a.start.localeCompare(b.start) || a.kind.localeCompare(b.kind));
  const next = { ...doc, updatedAt: today, days };
  next.sources[0] = { name: 'School calendar feed (North Vancouver School District)', url: 'https://www.sd44.ca/district/calendar/' };
  const changed = JSON.stringify(doc.days) !== JSON.stringify(days);
  console.log(`School calendar feed: ${feed.length} entries read, ${school.length} kept in the window; BC holidays kept: ${holidays.length}.`);
  console.log(changed ? 'The saved copy changed.' : 'The saved copy is already up to date.');
  if (process.argv.includes('--dry-run')) return console.log('(dry run: nothing written)');
  await writeFile(FILE, JSON.stringify(next, null, 2) + '\n');
}
main().catch((e) => { console.error(`Error: ${e.message}`); process.exitCode = 1; });
