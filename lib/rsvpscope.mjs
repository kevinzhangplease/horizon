// Going / Maybe / Not going for one day of a long event, a whole event, or every event in a series.
// Answers are stored as { id: value } for a whole event and { "id#YYYY-MM-DD": value } for one day of it.
// A day answer wins over the event answer for that day.

export const dayKey = (id, day) => `${id}#${day}`;
const DAY_KEY = /#\d{4}-\d{2}-\d{2}$/;
export const isDayKey = (k) => DAY_KEY.test(k);
export const baseId = (k) => String(k).replace(DAY_KEY, '');

/** What applies to this event on this day (the day's own answer first, then the event's). */
export function effective(rsvp, id, day) {
  return (day && rsvp[dayKey(id, day)]) || rsvp[id] || null;
}

/** Every event in the same series as `e` (including `e`), or [] when it is not in a series. */
export function seriesMembers(events, e) {
  if (!e || !e.series) return [];
  const list = events.filter((x) => x.series === e.series && x.kind !== 'deadline');
  return list.length > 1 ? list : [];
}

/** Is this event spread over several days? */
export const isMultiDay = (e) => Boolean(e && e.start && e.end && e.end !== e.start);

/** Which choices does the person get? (none means: just apply it, there is nothing to choose) */
export function scopeChoices(events, e) {
  const out = [];
  if (isMultiDay(e)) out.push('day', 'event');
  const members = seriesMembers(events, e);
  if (members.length) { if (!out.length) out.push('event'); out.push('series'); }
  return out;
}

/**
 * Work out what to store. Returns a list of { key, value } (value null = remove).
 * Choosing the same answer again removes it.
 *   scope 'day':    only `day` of this event
 *   scope 'event':  the whole event (all of its days; any one-day answers are dropped)
 *   scope 'series': every event in the series (each for all of its days)
 */
export function planChange(rsvp, events, e, value, { scope, day }) {
  const ops = [];
  const dropOverrides = (id) => { for (const k of Object.keys(rsvp)) if (isDayKey(k) && baseId(k) === id) ops.push({ key: k, value: null }); };
  if (scope === 'day' && day) {
    const key = dayKey(e.id, day);
    ops.push({ key, value: rsvp[key] === value ? null : value });
    return ops;
  }
  const targets = scope === 'series' ? seriesMembers(events, e) : [e];
  const list = targets.length ? targets : [e];
  const clear = list.every((x) => rsvp[x.id] === value);
  for (const x of list) {
    ops.push({ key: x.id, value: clear ? null : value });
    dropOverrides(x.id);
  }
  return ops;
}

/** The ids that have any Going or Maybe answer (for the "Mine" filter and count). */
export function mineIds(rsvp) {
  const out = new Set();
  for (const [k, v] of Object.entries(rsvp)) if (v === 'going' || v === 'maybe') out.add(baseId(k));
  return out;
}
