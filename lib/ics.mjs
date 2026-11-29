// Calendar export helpers shared by the website (per-event) and the updater (feed).
// Works in both the browser and Node (no dependencies).

import { addDays } from './dates.mjs';
import { catLabel } from './format.mjs';

const compact = (d) => d.replace(/-/g, '');

function escapeText(s) {
  return String(s || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/** Fold lines longer than 75 bytes per RFC 5545. */
function fold(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts = [];
  let cur = '';
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = ch;
    } else cur += ch;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

export function isExportable(e) {
  return Boolean(e.start) && (e.status === 'confirmed' || e.status === 'tentative');
}

function summaryFor(e, topicName) {
  const prefix = e.status === 'tentative' ? '(Tentative) ' : '';
  return `${prefix}${e.title}${topicName ? ` · ${topicName}` : ''}`;
}

function describe(e) {
  const lines = [];
  if (e.status === 'tentative') lines.push(`Tentative: ${e.windowLabel || 'date not yet confirmed'}.`);
  if (e.notes) lines.push(e.notes);
  if (e.sourceUrl) lines.push(`Source: ${e.sourceUrl}`);
  return lines.join('\n');
}

/** Time-specific single-day events get a 2-hour block; everything else is all-day. */
function timing(e) {
  const at = e.startsAt || (e.timeUtc ? `${e.start}T${e.timeUtc}:00Z` : null);
  if (at && !e.end) {
    const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const startMs = Date.parse(at);
    const endMs = e.endsAt ? Date.parse(e.endsAt) : startMs + 2 * 3600 * 1000; // no end time known: 2-hour block
    return { allDay: false, start: stamp(startMs), end: stamp(endMs) };
  }
  return { allDay: true, start: compact(e.start), end: compact(addDays(e.end || e.start, 1)) };
}

function veventLines(e, topicName, stamp) {
  const t = timing(e);
  const lines = [
    'BEGIN:VEVENT',
    `UID:${e.id}@horizon`,
    `DTSTAMP:${stamp}`,
    t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART:${t.start}`,
    t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND:${t.end}`,
    `SUMMARY:${escapeText(summaryFor(e, topicName))}`,
  ];
  if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
  const desc = describe(e);
  if (desc) lines.push(`DESCRIPTION:${escapeText(desc)}`);
  if (e.sourceUrl) lines.push(`URL:${e.sourceUrl}`);
  if (e.status === 'tentative') lines.push('STATUS:TENTATIVE');
  else lines.push('STATUS:CONFIRMED');
  lines.push('TRANSP:TRANSPARENT', 'END:VEVENT');
  return lines;
}

/** Build a full .ics calendar. topicsById: { id: {name} } */
export function buildICS(events, topicsById = {}, { name = 'Horizon — Major Events', now = new Date(), deadlines = true } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Horizon//Major Events//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT12H',
    'X-PUBLISHED-TTL:PT12H',
  ];
  for (const e of events) {
    if (!isExportable(e)) continue;
    lines.push(...veventLines(e, catLabel(topicsById[e.topicId]?.name, e.sub) || undefined, stamp));
  }
  if (deadlines) {
    for (const e of events) {
      (e.related || []).forEach((r, i) => {
        if (!r.date) return;
        lines.push('BEGIN:VEVENT', `UID:${e.id}--deadline-${i}@horizon`, `DTSTAMP:${stamp}`,
          `DTSTART;VALUE=DATE:${compact(r.date)}`, `DTEND;VALUE=DATE:${compact(addDays(r.date, 1))}`,
          `SUMMARY:${escapeText(`${r.label} · ${e.title}`)}`,
          ...(r.sourceUrl ? [`URL:${r.sourceUrl}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT');
      });
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** "Add to Google Calendar" link for a single event. */
export function googleCalendarUrl(e, topicName) {
  const t = timing(e);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: summaryFor(e, topicName),
    dates: `${t.start}/${t.end}`,
    details: describe(e),
  });
  if (e.location) params.set('location', e.location);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
