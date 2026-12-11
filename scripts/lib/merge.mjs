// Deterministic merge of a fresh research run with the previously saved events.

import { slugTokens, makeId } from './validate.mjs';
import { daysBetween } from '../../lib/dates.mjs';

const RANK = { confirmed: 3, tentative: 2, tbd: 1 };
export const MAX_MISSED_RUNS = 2; // drop an event the AI stops reporting after this many runs

// Words that say what KIND of event it is, not WHICH one ("China Open (Super 1000)" vs "Denmark Open (Super 1000)").
const GENERIC = new Set(['open', 'super', 'finals', 'final', 'cup', 'film', 'festival', 'international', 'awards', 'award', 'fair', 'market']);

function distinctive(title) {
  return slugTokens(title).filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t));
}

function overlap(A, B) {
  if (!A.length || !B.length) return 0;
  const bs = new Set(B);
  const inter = new Set(A.filter((t) => bs.has(t))).size;
  return inter / (new Set([...A, ...B]).size);
}

/** Title similarity 0..1, judged on the distinctive words (falls back to all words if one title has none). */
function jaccard(a, b) {
  const da = distinctive(a);
  const db = distinctive(b);
  if (da.length && db.length) return overlap(da, db);
  return overlap(slugTokens(a), slugTokens(b));
}

function datesCompatible(a, b) {
  if (a.start && b.start) return Math.abs(daysBetween(a.start, b.start)) <= 45;
  if (a.expectedMonth && b.expectedMonth) return a.expectedMonth === b.expectedMonth
    || Math.abs(daysBetween(`${a.expectedMonth}-01`, `${b.expectedMonth}-01`)) <= 62;
  return true;
}

// words that make two similar titles different events: months (monthly series) and men's / women's versions
const MONTHS = new Set(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'men', 'women', 'mens', 'womens']);
const monthWords = (title) => new Set(String(title || '').toLowerCase().split(/[^a-z]+/).filter((w) => MONTHS.has(w)));

/** Same real-world event? (titles drift between runs, e.g. "Monaco GP" vs "Monaco Grand Prix 2027") */
export function sameEvent(a, b) {
  if (a.topicId !== b.topicId) return false;
  if (a.id === b.id) return true;
  // a series with one entry per month ("… — March" vs "— April") or separate men's and women's races is never the same event
  const ma = monthWords(a.title);
  const mb = monthWords(b.title);
  if (ma.size && mb.size && [...ma].some((m) => !mb.has(m))) return false;
  return jaccard(a.title, b.title) >= 0.6 && datesCompatible(a, b);
}

export function isPast(e, today) {
  const last = e.end || e.start;
  if (last) return last < today;
  if (e.expectedMonth) return e.expectedMonth < today.slice(0, 7);
  return false;
}

/** Collapse duplicates inside one AI answer, keeping the most certain version. */
export function dedupe(events) {
  const out = [];
  for (const e of events) {
    const i = out.findIndex((o) => sameEvent(o, e));
    if (i === -1) out.push(e);
    else if ((RANK[e.status] || 0) > (RANK[out[i].status] || 0)) out[i] = e;
  }
  return out;
}

/**
 * Merge one topic's fresh results with what was saved before.
 * Returns { events, changed: [...events whose confirmed date is new or moved], stats }.
 */
export function mergeTopic(oldEvents, freshEvents, { today, runAt, partial = false }) {
  const fresh = dedupe(freshEvents);
  const unmatchedOld = [...oldEvents];
  const merged = [];
  const changed = [];

  for (const e of fresh) {
    const i = unmatchedOld.findIndex((o) => sameEvent(o, e));
    const prev = i === -1 ? null : unmatchedOld.splice(i, 1)[0];
    const next = {
      ...e,
      id: prev ? prev.id : e.id,
      ...(prev?.series && !e.series ? { series: prev.series } : {}),
      firstSeen: prev?.firstSeen || runAt,
      lastSeen: runAt,
      missedRuns: 0,
      verifiedAt: prev?.verifiedAt || null,
    };
    const dateMoved = !prev || prev.start !== next.start || prev.end !== next.end;
    if (next.status === 'confirmed' && (dateMoved || prev.status !== 'confirmed')) {
      next.verifiedAt = null;
      changed.push(next);
    } else if (next.status === 'confirmed') {
      next.verifiedAt = prev.verifiedAt || runAt;
    }
    if (prev && dateMoved && prev.start && next.start) {
      next.previousStart = prev.start;
    }
    merged.push(next);
  }

  let kept = 0;
  let dropped = 0;
  for (const o of unmatchedOld) {
    if (o.personal) { if (!isPast(o, today)) merged.push(o); continue; }
    if (partial) { if (!isPast(o, today)) merged.push(o); continue; } // a partial run says nothing about events it did not look at
    const missed = (o.missedRuns || 0) + 1;
    if (isPast(o, today) || missed >= MAX_MISSED_RUNS) { dropped++; continue; }
    merged.push({ ...o, missedRuns: missed });
    kept++;
  }

  return {
    events: merged.filter((e) => !isPast(e, today)),
    changed,
    stats: { fresh: fresh.length, keptFromBefore: kept, droppedMissing: dropped },
  };
}

/** Apply the second-opinion check. Anything not clearly agreed is shown as tentative. */
export function applyVerdicts(changedEvents, verdicts, runAt) {
  const byId = new Map((verdicts || []).map((v) => [v.id, v]));
  for (const e of changedEvents) {
    const v = byId.get(e.id);
    if (v && v.verdict === 'agree') {
      e.verifiedAt = runAt;
    } else {
      e.status = 'tentative';
      e.windowLabel = e.windowLabel || 'Date reported, not yet double-checked';
      const why = v?.verdict === 'disagree'
        ? `Second check disagreed${v.note ? `: ${String(v.note).slice(0, 200)}` : ''}.`
        : 'Could not double-check this date yet.';
      e.notes = e.notes ? `${e.notes} ${why}` : why;
    }
  }
}

/** Downgrade confirmed events whose source link is dead. linkResults: Map url -> {ok, finalUrl} */
export function applyLinkResults(events, linkResults) {
  for (const e of events) {
    if (!e.sourceUrl) continue;
    const r = linkResults.get(e.sourceUrl);
    if (!r) continue;
    if (r.finalUrl) e.sourceUrl = r.finalUrl;
    if (!r.ok && e.status === 'confirmed') {
      e.status = 'tentative';
      e.windowLabel = e.windowLabel || 'Source link could not be opened';
      e.notes = `${e.notes ? `${e.notes} ` : ''}Source link did not load, so not shown as confirmed.`;
    }
  }
}

export function sortEvents(events) {
  const key = (e) => e.start || (e.expectedMonth ? `${e.expectedMonth}-32` : '9999-99-99');
  return [...events].sort((a, b) => key(a).localeCompare(key(b)) || a.title.localeCompare(b.title));
}

/** What changed between the old and new list of one topic? Used for the "what changed" feed. */
export function diffTopic(oldEvents, newEvents, at) {
  const out = [];
  const left = [...oldEvents];
  const span = (e) => (e.start ? (e.end ? `${e.start} to ${e.end}` : e.start) : (e.expectedMonth ? `TBD (${e.expectedMonth})` : 'TBD'));
  for (const n of newEvents) {
    const i = left.findIndex((o) => o.id === n.id || sameEvent(o, n));
    if (i === -1) { out.push({ at, topicId: n.topicId, eventId: n.id, title: n.title, type: 'new', to: span(n) }); continue; }
    const o = left.splice(i, 1)[0];
    if (span(o) !== span(n)) out.push({ at, topicId: n.topicId, eventId: n.id, title: n.title, type: 'moved', from: span(o), to: span(n) });
    else if (o.status !== n.status) out.push({ at, topicId: n.topicId, eventId: n.id, title: n.title, type: 'status', from: o.status, to: n.status });
  }
  for (const o of left) if (!isPast(o, at.slice(0, 10))) out.push({ at, topicId: o.topicId, eventId: o.id, title: o.title, type: 'removed', from: span(o) });
  return out;
}

/**
 * Next year's placeholder for annual events that have just ended.
 * ended: events being dropped as past. existing: all current events (to avoid duplicates).
 * Returns new "date not announced" events whose expected month falls inside the window.
 */
export function rollForward(ended, existing, { today, windowEnd, runAt }) {
  const out = [];
  const nowM = today.slice(0, 7);
  const endM = windowEnd.slice(0, 7);
  const span = (e) => (e.start ? (e.end ? `${e.start} to ${e.end}` : e.start) : e.expectedMonth);
  for (const e of ended) {
    if (!e.annual || e.personal || !(e.start || e.expectedMonth)) continue;
    const base = e.start ? e.start.slice(0, 7) : e.expectedMonth;
    // aim for the same month next year; if that is already past (an older event), keep adding years
    let year = Number(base.slice(0, 4)) + 1;
    let month = `${year}-${base.slice(5, 7)}`;
    while (month < nowM) { year++; month = `${year}-${base.slice(5, 7)}`; }
    if (month > endM) continue; // outside the 12-month window: a later update picks it up
    const title = /\b(19|20)\d{2}\b/.test(e.title) ? e.title.replace(/\b(19|20)\d{2}\b/g, (y) => String(Number(y) + (year - Number(base.slice(0, 4))))) : e.title;
    const next = {
      id: makeId(e.topicId, title, String(year)), topicId: e.topicId, title, status: 'tbd', start: null, end: null, timeUtc: null,
      expectedMonth: month, windowLabel: 'Date not announced', location: e.location || null, sourceUrl: null, sourceName: null,
      notes: null, expectedBasis: `${base.slice(0, 4)} edition: ${span(e)}`, annual: true, autoRolled: true,
      ...(e.sub ? { sub: e.sub } : {}), ...(e.series ? { series: e.series } : {}), ...(e.kids ? { kids: true } : {}), ...(e.setting ? { setting: e.setting } : {}),
      firstSeen: runAt, lastSeen: runAt, missedRuns: 0, verifiedAt: null,
    };
    const dup = [...existing, ...out].some((x) => x.topicId === next.topicId && (x.id === next.id || (sameEvent(x, next) && Math.abs(monthIdx(x.start ? x.start.slice(0, 7) : x.expectedMonth) - monthIdx(month)) <= 2)));
    if (!dup) out.push(next);
  }
  return out;
}
const monthIdx = (ym) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));
