// Small, dependency-free date helpers. All "dates" are plain YYYY-MM-DD strings.

export const TIME_ZONE = 'America/Vancouver';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_MONTH = /^\d{4}-\d{2}$/;

/** Today's date (YYYY-MM-DD) in the given time zone. */
export function todayIn(tz = TIME_ZONE, now = new Date()) {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** True only for real calendar dates like 2027-02-28 (rejects 2027-02-30). */
export function isISODate(s) {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isISOMonth(s) {
  if (typeof s !== 'string' || !ISO_MONTH.test(s)) return false;
  const m = Number(s.slice(5, 7));
  return m >= 1 && m <= 12;
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** Add calendar months, clamping the day (Jan 31 + 1 month -> Feb 28/29). */
export function addMonths(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

export function daysBetween(a, b) {
  const toMs = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((toMs(b) - toMs(a)) / 86400000);
}

/** The rolling window: from today through today + 12 months. */
export function windowFor(today) {
  return { start: today, end: addMonths(today, 12) };
}

/** Is this a real IANA time zone name (e.g. "Europe/Madrid")? */
export function isValidZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 60) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

function zoneOffsetMinutes(tz, utcMs) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000) / 60000;
}

/** A wall-clock time in a time zone ("2027-03-14", "15:00", "Australia/Melbourne") as a UTC instant in milliseconds. */
export function zonedToUtcMs(date, hhmm, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ms = guess - zoneOffsetMinutes(tz, guess) * 60000;
  ms = guess - zoneOffsetMinutes(tz, ms) * 60000; // second pass settles daylight-saving edges
  return ms;
}
