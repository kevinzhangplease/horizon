// Deterministic checks applied to every event the AI proposes.
// The AI suggests; these rules decide what is allowed onto the page.

import { isISODate, isISOMonth, daysBetween, isValidZone, zonedToUtcMs } from '../../lib/dates.mjs';

export const STATUSES = ['confirmed', 'tentative', 'tbd'];
const MAX_EVENT_DAYS = 140; // long seasonal runs (a 4-month lights walk) are real; anything longer is suspicious
const STOPWORDS = new Set([
  'the', 'of', 'and', 'a', 'an', 'in', 'at', 'for', 'to', 'on',
  'formula', '1', 'f1', 'grand', 'prix', 'gp', 'bwf', 'event', 'edition', 'annual',
]);

export function slugTokens(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t && !STOPWORDS.has(t));
}

export function makeId(topicId, title, yearHint) {
  const slug = slugTokens(title).join('-').slice(0, 60) || 'event';
  return `${topicId}--${slug}${yearHint ? `--${yearHint}` : ''}`;
}

function cleanText(v, max) {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
}

export function isHttpUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Turn one raw AI item into a clean event, or reject it.
 * @returns {{event: object|null, reason?: string}}
 */
export function normalizeEvent(raw, topicId, { today, windowEnd }) {
  if (!raw || typeof raw !== 'object') return { event: null, reason: 'not an object' };
  const title = cleanText(raw.title, 140);
  if (!title) return { event: null, reason: 'missing title' };

  let status = String(raw.status || '').toLowerCase().trim();
  if (!STATUSES.includes(status)) status = 'tbd';

  const notes = [];
  const add = cleanText(raw.notes, 300);
  if (add) notes.push(add);

  let start = isISODate(raw.start) ? raw.start : null;
  let end = isISODate(raw.end) ? raw.end : null;
  let expectedMonth = isISOMonth(raw.expectedMonth) ? raw.expectedMonth : null;
  const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
  let timeUtc = typeof raw.startTimeUtc === 'string' && HHMM.test(raw.startTimeUtc) ? raw.startTimeUtc : null;
  // Preferred way to give a time: the clock time printed by the official source plus its time zone.
  const zone = isValidZone(raw.timeZone) ? raw.timeZone : null;
  const startTime = typeof raw.startTime === 'string' && HHMM.test(raw.startTime) && zone ? raw.startTime : null;
  const endTime = startTime && typeof raw.endTime === 'string' && HHMM.test(raw.endTime) ? raw.endTime : null;
  let startsAt = null;
  let endsAt = null;

  if (start) {
    if (end && (end < start || daysBetween(start, end) > MAX_EVENT_DAYS)) end = null;
    if (end === start) end = null;
    const lastDay = end || start;
    if (lastDay < today) return { event: null, reason: 'already over' };
    if (start > windowEnd) return { event: null, reason: 'beyond 12-month window' };
    if (status === 'tbd') status = 'tentative';
    expectedMonth = start.slice(0, 7);
    if (startTime) {
      const ms = zonedToUtcMs(start, startTime, zone);
      startsAt = new Date(ms).toISOString().replace('.000Z', 'Z');
      timeUtc = startsAt.slice(11, 16);
      if (endTime && !end) {
        let em = zonedToUtcMs(start, endTime, zone);
        if (em <= ms) em += 86400000; // ends after midnight
        if (em - ms <= 16 * 3600 * 1000) endsAt = new Date(em).toISOString().replace('.000Z', 'Z');
      }
    } else if (timeUtc) startsAt = `${start}T${timeUtc}:00Z`;
  } else {
    status = 'tbd';
    end = null;
    if (expectedMonth) {
      if (expectedMonth < today.slice(0, 7)) return { event: null, reason: 'expected month already past' };
      if (expectedMonth > windowEnd.slice(0, 7)) return { event: null, reason: 'beyond 12-month window' };
    }
  }

  let sourceUrl = isHttpUrl(raw.sourceUrl) ? String(raw.sourceUrl).trim() : null;
  if (status === 'confirmed' && !sourceUrl) {
    status = 'tentative';
    notes.push('No source link provided, so not shown as confirmed.');
  }

  const yearHint = (start || expectedMonth || '').slice(0, 4) || null;
  const event = {
    id: makeId(topicId, title, yearHint),
    topicId,
    title,
    status,
    start,
    end,
    timeUtc: start && startsAt ? timeUtc : null,
    ...(start && startsAt ? { startsAt } : {}),
    ...(endsAt ? { endsAt } : {}),
    ...(start && startTime ? { startTime, timeZone: zone, ...(endTime ? { endTime } : {}) } : {}),
    expectedMonth,
    windowLabel: status === 'confirmed' ? null : cleanText(raw.expectedWindow, 60),
    location: cleanText(raw.location, 100),
    sourceUrl,
    sourceName: cleanText(raw.sourceName, 80),
    notes: notes.length ? notes.join(' ') : null,
    sourceChecked: raw.sourceChecked === true,
  };
  const subCat = cleanText(raw.sub, 40);
  if (subCat) event.sub = subCat; // sub-category shown after the category, e.g. "Sports - Football"
  const series = cleanText(raw.series, 60);
  if (series) event.series = series; // events that belong together (every Grand Prix, every rate decision): the site can mark them all at once
  if (raw.kids === true) event.kids = true; // aimed at children and families
  if (raw.annual === true) event.annual = true; // happens every year: a next-year placeholder is created when it ends
  const cost = cleanText(raw.cost, 40);
  if (cost) event.cost = cost; // "Free", "From $29"
  const ages = cleanText(raw.ages, 30);
  if (ages) event.ages = ages; // "All ages", "Ages 3 to 10"
  if (['indoor', 'outdoor', 'both'].includes(raw.setting)) event.setting = raw.setting;
  const watch = raw.watch && typeof raw.watch === 'object' ? { text: cleanText(raw.watch.text, 90), url: isHttpUrl(raw.watch.url) ? String(raw.watch.url).trim() : null } : null;
  if (watch?.text) event.watch = watch; // where to watch: broadcaster or stream
  const result = raw.result && typeof raw.result === 'object' ? { text: cleanText(raw.result.text, 140), url: isHttpUrl(raw.result.url) ? String(raw.result.url).trim() : null } : null;
  if (result?.text) event.result = result; // outcome, recorded for events that finished in the last week
  if (raw.derived === true) event.derived = true; // headline day worked out from the official dates, not stated by the source
  const basis = cleanText(raw.expectedBasis, 160);
  if (basis && !start) event.expectedBasis = basis; // why we expect this month (e.g. "2026 edition: 28-29 Oct")
  const related = cleanRelated(raw.related, today, windowEnd);
  if (related.length) event.related = related;
  return { event };
}

/** Registration / early-bird / call-for-papers dates attached to an event. */
export function cleanRelated(list, today, windowEnd) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list.slice(0, 6)) {
    const label = cleanText(r?.label, 80);
    const date = isISODate(r?.date) ? r.date : null;
    const when = date ? null : cleanText(r?.when, 100); // "Spring 2027, date not announced"
    if (!label || (!date && !when)) continue;
    if (date && (date < today || date > windowEnd)) continue;
    const url = isHttpUrl(r.sourceUrl) ? String(r.sourceUrl).trim() : null;
    out.push({ label, date, ...(when ? { when } : {}), sourceUrl: url, checked: r.sourceChecked === true && Boolean(url) });
  }
  return out.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
}

/** Pull a JSON array out of model text (tolerates ```json fences and chatter). */
export function extractJsonArray(text) {
  if (typeof text !== 'string') return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [];
  if (fenced) candidates.push(fenced[1]);
  const first = text.indexOf('[');
  const last = text.lastIndexOf(']');
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));
  const objFirst = text.indexOf('{');
  const objLast = text.lastIndexOf('}');
  if (objFirst !== -1 && objLast > objFirst) candidates.push(text.slice(objFirst, objLast + 1));
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c.trim());
      if (Array.isArray(parsed)) return parsed;
      if (parsed && Array.isArray(parsed.events)) return parsed.events;
      if (parsed && Array.isArray(parsed.results)) return parsed.results;
    } catch { /* try next */ }
  }
  return null;
}
