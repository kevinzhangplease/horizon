import { todayIn, addDays, daysBetween, TIME_ZONE } from '/lib/dates.mjs';
import { iconSvg } from '/lib/icons.mjs';
import { buildICS, googleCalendarUrl, isExportable } from '/lib/ics.mjs';
import { SKILLS } from '/lib/skills.mjs';
import { esc, safeUrl, parse, fmt, monthName, ICON, catLabel } from '/lib/format.mjs';
import { cleanItems, mergeItems, toItems, parseSyncCode } from '/lib/rsvpsync.mjs';
import { effective, seriesMembers, isMultiDay, scopeChoices, planChange, mineIds, isDayKey, baseId } from '/lib/rsvpscope.mjs';

// ---------------------------------------------------------------- state
const store = {
  get(k, d) { try { const v = localStorage.getItem(`horizon:${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`horizon:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};
const PREF_DEFAULTS = { theme: 'system', weekStart: 0, tz: 'pacific', startView: 'last', showTbd: true, reduceMotion: false, showPast: false, showDeadlines: true, showSchool: true, hideNo: false, layout: 'auto', density: 'comfortable', textSize: 'normal', contrast: 'normal' };
let prefs = { ...PREF_DEFAULTS, ...store.get('prefs', {}) };
const tzOpt = () => (prefs.tz === 'local' ? {} : { timeZone: TIME_ZONE });
const tzLabel = () => (prefs.tz === 'local' ? 'your time zone' : 'Pacific time');
const wk = () => Number(prefs.weekStart) || 0;
const rotateDow = (arr) => arr.slice(wk()).concat(arr.slice(0, wk()));

/** Your answers: id -> 'going' | 'maybe' | 'no'. Older "starred" events become 'maybe'. */
function loadRsvp() {
  const m = { ...store.get('rsvp', {}) };
  for (const id of store.get('starred', [])) if (!m[id]) m[id] = 'maybe';
  return m;
}
const today = todayIn();
const state = {
  topics: [],
  events: [],
  meta: {},
  generatedAt: null,
  view: prefs.startView && prefs.startView !== 'last' ? prefs.startView : store.get('view', 'dashboard'),
  selected: new Set(store.get('topics', [])),
  query: '',
  nowAll: false, // the Happening now line shows everything
  ongoingOpen: false, // the Ongoing list in the side pane is unfolded
  loading: true,
  loadFailed: false,
  calMonth: today.slice(0, 7),
  calDay: null,
  weekStart: null,
  topicOrder: store.get('topicOrder', []), // category priority: set by dragging the category buttons
  news: [],
  newsAt: null,
  hoverDay: null,
  yearMonth: today.slice(0, 7),
  changes: [],
  schedules: [],
  layer: [],
  layerLive: null,
  status: 'all', // all | confirmed | tentative | tbd
  rsvp: loadRsvp(),
  rsvpRev: 0, // bumped on every change to the answers (caches depend on it)
  drawerDay: null, // the day the person was looking at when they opened an event
  rsvpT: store.get('rsvpT', {}), // when each answer was given (so devices can agree on the newest)
  syncKey: store.get('syncKey', null), // the private code that links your devices
  syncInfo: { status: store.get('syncKey', null) ? 'idle' : 'off', at: null },
  onlyMine: false,
  familyWeekend: false,
  loadedAt: Date.now(),
};
const STALE_DAYS = 14; // a category not re-checked for this long is flagged

const $ = (s, el = document) => el.querySelector(s);
const ticon = (t) => `<span class="ticon" style="--c:${esc(t.color)}">${iconSvg(t.icon)}</span>`;
const topicOf = (e) => state.topics.find((t) => t.id === e.topicId) || { name: e.topicId, color: '#94A3B8' };

// ---------------------------------------------------------------- formatting
const thisYear = today.slice(0, 4);

function dateRange(e, { long = false } = {}) {
  if (!e.start) return e.expectedMonth ? `${fmt(`${e.expectedMonth}-01`, { month: long ? 'long' : 'short', year: 'numeric' })}` : 'Date TBD';
  const yr = e.start.slice(0, 4) !== thisYear || (e.end && e.end.slice(0, 4) !== thisYear);
  const wd = long ? { weekday: 'short' } : {};
  if (!e.end) return fmt(e.start, { ...wd, month: 'short', day: 'numeric', ...(yr || long ? { year: 'numeric' } : {}) });
  const sameMonth = e.start.slice(0, 7) === e.end.slice(0, 7);
  if (!long && sameMonth) return `${fmt(e.start, { month: 'short', day: 'numeric' })}–${fmt(e.end, { day: 'numeric' })}${yr ? `, ${e.end.slice(0, 4)}` : ''}`;
  return `${fmt(e.start, { ...wd, month: 'short', day: 'numeric' })} – ${fmt(e.end, { ...wd, month: 'short', day: 'numeric', ...(yr || long ? { year: 'numeric' } : {}) })}`;
}

/** The event's start (and end) time in the viewer's chosen time zone, plus the clock time at the event itself when that differs. */
function localTime(e) {
  const at = e.startsAt || (e.timeUtc && e.start ? `${e.start}T${e.timeUtc}:00Z` : null);
  if (!at || !e.start) return null;
  const d = new Date(at);
  const f = (date, zone, name) => new Intl.DateTimeFormat('en-US', { ...(zone ? { timeZone: zone } : tzOpt()), hour: 'numeric', minute: '2-digit', ...(name ? { timeZoneName: 'short' } : {}) }).format(date);
  const short = f(d);
  const end = e.endsAt ? new Date(e.endsAt) : null;
  const time = end ? `${short.replace(/ ?[AP]M$/, (m) => (f(end).endsWith(m.trim()) ? '' : m))} – ${f(end, null, true)}` : f(d, null, true);
  const day = new Intl.DateTimeFormat('en-CA', { ...tzOpt(), weekday: 'short', month: 'short', day: 'numeric' }).format(d);
  let atEvent = null;
  if (e.timeZone && f(d, e.timeZone) !== short) atEvent = `${f(d, e.timeZone, true)} at the event`;
  return { time, short, day, atEvent, sameDay: day === new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(parse(e.start)) };
}

function relative(e) {
  if (!e.start) return null;
  const last = e.end || e.start;
  if (e.start <= today && last >= today) return { label: 'Happening now', n: null, unit: 'now' };
  const n = daysBetween(today, e.start);
  if (last < today) { const ago = daysBetween(last, today); return { label: ago === 1 ? 'Yesterday' : `${ago} days ago`, n: ago, unit: 'ago' }; }
  if (n === 0) return { label: 'Today', n: 0, unit: 'today' };
  if (n === 1) return { label: 'Tomorrow', n: 1, unit: 'day' };
  if (n < 60) return { label: `In ${n} days`, n, unit: n === 1 ? 'day' : 'days' };
  const m = Math.round(n / 30.4);
  return { label: `In ${m} months`, n: m, unit: 'months' };
}

function statusBadge(e) {
  if (e.kind === 'deadline') return '<span class="badge badge-deadline">Deadline</span>';
  if (e.status === 'tentative') return '<span class="badge badge-tentative">Tentative</span>';
  if (e.status === 'tbd') return '<span class="badge badge-tbd">TBD</span>';
  return '';
}

// ---------------------------------------------------------------- data
/** The school's calendar, read live through our own endpoint (null when unavailable, e.g. the local preview). */
async function getLiveSchool() {
  try {
    const r = await fetch('/api/school', { cache: 'no-store' });
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j.days) && j.days.length ? j : null;
  } catch { return null; }
}

async function loadData() {
  const get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [t, e, c, sch, lay, live, nw] = await Promise.all([get('/data/topics.json'), get('/data/events.json'), get('/data/changes.json'), get('/data/schedules.json'), get('/data/calendar-layer.json'), getLiveSchool(), get('/data/news.json')]);
  state.news = (nw?.items || []).filter((x) => x && safeUrl(x.url));
  state.newsAt = nw?.generatedAt || null;
  state.schedules = sch?.tasks || [];
  // BC holidays come from the saved file; the school's own days off come live from the school calendar (saved copy if it is down)
  const saved = lay?.days || [];
  const holidays = saved.filter((x) => x.kind === 'holiday');
  const holidayDates = new Set(holidays.map((x) => x.start));
  const school = live ? live.days.filter((x) => x.kind !== 'holiday' || !holidayDates.has(x.start)) : saved.filter((x) => x.kind !== 'holiday');
  state.layer = [...holidays, ...school].filter((x) => (x.end || x.start) >= addDays(today, -7)).sort((a, b) => a.start.localeCompare(b.start));
  state.layerLive = live ? live.fetchedAt : null;
  state.topics = t?.topics || [];
  const keepFrom = addDays(today, -7); // the last week stays loaded so "Show the past 7 days" works
  state.events = (e?.events || []).filter((ev) => (ev.start
    ? (ev.end || ev.start) >= keepFrom
    : !ev.expectedMonth || ev.expectedMonth >= today.slice(0, 7)));
  state.changes = c?.changes || [];
  state.loading = false;
  state.loadFailed = !e; // the events file did not arrive at all (offline, server hiccup): not the same as "nothing researched yet"
  state.loadedAt = Date.now();
  state.meta = e?.topics || {};
  state.generatedAt = e?.generatedAt || null;
  for (const id of [...state.selected]) if (!state.topics.some((tp) => tp.id === id)) state.selected.delete(id);
}

/** Position of a category in the user's priority order (categories not placed yet follow in their usual order). */
const topicRank = (id) => {
  const i = state.topicOrder.indexOf(id);
  return i >= 0 ? i : 1000 + state.topics.findIndex((t) => t.id === id);
};
const enabledTopics = () => state.topics.filter((t) => t.enabled !== false).sort((a, b) => topicRank(a.id) - topicRank(b.id));

function filtered({ ignoreTopicFilter = false } = {}) {
  const enabled = new Set(enabledTopics().map((t) => t.id));
  const q = state.query.trim().toLowerCase();
  return state.events.filter((e) => {
    if (!enabled.has(e.topicId)) return false;
    if (!prefs.showTbd && !e.start) return false;
    if (!prefs.showPast && e.start && (e.end || e.start) < today) return false;
    if (state.status !== 'all' && e.status !== state.status) return false;
    if (state.onlyMine && !isMine(e.id)) return false;
    if (state.familyWeekend && !(e.kids && e.start && overlapsWeekend(e))) return false;
    if (prefs.hideNo && state.rsvp[e.id] === 'no' && !state.onlyMine) return false;
    if (!ignoreTopicFilter && state.selected.size && !state.selected.has(e.topicId)) return false;
    if (!q) return true;
    return [e.title, e.location, topicOf(e).name, e.sub, e.notes, e.windowLabel, e.sourceName, e.expectedBasis, ...(e.related || []).map((r) => r.label)].some((v) => v && v.toLowerCase().includes(q));
  });
}

const sortKey = (e) => e.start || (e.expectedMonth ? `${e.expectedMonth}-32` : '9999-99-99');
const isSeries = (e) => (e.end && e.end !== e.start && e.kind !== 'deadline' ? 1 : 0);
const byDate = (a, b) => sortKey(a).localeCompare(sortKey(b)) || isSeries(a) - isSeries(b) || topicRank(a.topicId) - topicRank(b.topicId) || a.title.localeCompare(b.title);
/** Events on one particular day: one-time events first, then runs of days; inside each, category priority (the order of the category buttons), then the usual order. */
const noRank = (e, day) => (e.kind !== 'deadline' && rsvpOf(e, day) === 'no' ? 1 : 0);
const byDayFor = (day) => (a, b) => noRank(a, day) - noRank(b, day) || isSeries(a) - isSeries(b) || topicRank(a.topicId) - topicRank(b.topicId) || byDate(a, b);
const byDay = (a, b) => noRank(a) - noRank(b) || isSeries(a) - isSeries(b) || topicRank(a.topicId) - topicRank(b.topicId) || byDate(a, b);
const monthOf = (e) => (e.start ? e.start.slice(0, 7) : e.expectedMonth || 'later');

// ---------------------------------------------------------------- trust helpers
const daysAgo = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 864e5));
const ago = (iso) => { const n = daysAgo(iso); return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`; };
const lastDayOf = (e) => e.end || e.start;
/** An event that runs longer than a week (holiday lights, markets). Shown on every day it would fill the calendars,
 *  so the grids show it only on its first and last day (and on any single day you answered Going or Maybe) and list it under "Ongoing". */
const LONG_DAYS = 7;
const isLong = (e) => Boolean(e.start && e.end && e.kind !== 'deadline' && daysBetween(e.start, e.end) >= LONG_DAYS);
const onGrid = (e, d) => !isLong(e) || d === e.start || d === e.end || ['going', 'maybe'].includes(state.rsvp[`${evId(e)}#${d}`]);
const gridEventsOnDay = (list, d) => eventsOnDay(list, d).filter((e) => onGrid(e, d));
/** "Starts" / "Ends" on the first and last day of a long event in the calendar grids. */
const longTag = (e, d) => (!isLong(e) ? '' : d === e.start ? 'Starts' : d === e.end ? 'Ends' : '');
const shortDay = (d) => fmt(d, { month: 'short', day: 'numeric' });
/** A change-log value in plain English: "2026-12-06 to 2026-12-13" becomes "Dec 6–13", "TBD (2027-11)" becomes "Nov 2027, date TBD". */
function changeVal(v) {
  if (!v) return '';
  const s = String(v);
  let m = s.match(/^(\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})$/);
  if (m) return dateRange({ start: m[1], end: m[2] });
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dateRange({ start: s });
  m = s.match(/^TBD \((\d{4}-\d{2})\)$/);
  if (m) return `${fmt(`${m[1]}-01`, { month: 'short', year: 'numeric' })}, date TBD`;
  return s;
}
/** 'today' for a short event happening today (long runs like a six-week market are only tagged Live), 'past' once it is over. */
/** A one-day event stands out; an event that runs over several days is one of a series of days and fades slightly. */
function runClass(e, day) {
  const rs = e.kind !== 'deadline' && rsvpOf(e, day) ? `is-${rsvpOf(e, day)}` : ''; // is-going, is-maybe, is-no
  if (e.kind === 'deadline' || !e.start) return rs;
  return `${e.end && e.end !== e.start ? 'is-series' : 'is-once'} ${rs}`;
}
function dayState(e) {
  if (!e.start) return '';
  const last = lastDayOf(e);
  if (last < today) return 'past'; // only once its final day has passed
  if (e.start <= today && last >= today && daysBetween(e.start, last) <= 3) return 'today';
  return ''; // started earlier but still running today: not a past event
}

/** Recent edits to the data (new, moved, removed, status), newest first. */
function recentChanges(days = 21) {
  return state.changes.filter((c) => daysAgo(c.at) <= days);
}
/** "New" or "Moved" badge for an event changed in the last 14 days. */
function changeBadge(e) {
  const c = state.changes.find((x) => x.eventId === e.id && daysAgo(x.at) <= 14 && (x.type === 'new' || x.type === 'moved'));
  if (!c) return '';
  return c.type === 'moved' ? '<span class="badge badge-moved" title="The date changed recently">Moved</span>' : '<span class="badge badge-new" title="Added recently">New</span>';
}
function freshness(t) {
  const m = state.meta[t.id];
  const at = m?.lastFull || m?.lastSuccess;
  if (!at) return { at: null, days: null, stale: !t.manual };
  const days = daysAgo(at);
  return { at, days, stale: days > STALE_DAYS && !t.manual };
}
const monthIndex = (ym) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7));

/** Things that need a human look: dates about to matter but still unannounced or unverified, broken links, stale categories. */
function attentionItems() {
  const items = [];
  const nowM = monthIndex(today.slice(0, 7));
  const enabled = new Set(enabledTopics().map((t) => t.id));
  for (const e of state.events) {
    if (!enabled.has(e.topicId) || e.personal) continue;
    if (e.status === 'tbd' && e.expectedMonth && monthIndex(e.expectedMonth) - nowM <= 1) items.push({ e, text: `Expected ${monthName(e.expectedMonth)} but no date announced yet`, rank: 2 });
    else if (e.status === 'tentative' && e.start && daysBetween(today, e.start) <= 90 && daysBetween(today, e.start) >= 0) items.push({ e, text: `Still unverified, ${daysBetween(today, e.start)} days away`, rank: 1 });
    if (e.linkState === 'dead') items.push({ e, text: 'Source link no longer opens', rank: 0 });
    for (const r of e.related || []) {
      if (state.rsvp[e.id] === 'no') break;
      if (r.date && r.date >= today && daysBetween(today, r.date) <= 21) {
        const going = state.rsvp[e.id] === 'going';
        items.push({ e, text: `${going ? "You're going: " : ''}${r.label} ${daysBetween(today, r.date) === 0 ? 'today' : `in ${daysBetween(today, r.date)} days`} (${fmt(r.date, { month: 'short', day: 'numeric' })})`, rank: going ? -2 : -1, mine: going });
      }
    }
    if (attendTopic(e.topicId) && !(e.related || []).length && e.status !== 'tbd' && e.start && daysBetween(today, e.start) >= 0 && daysBetween(today, e.start) <= 120) items.push({ e, text: 'You may need to register: no registration or ticket info found yet', rank: 3.5 });
    if (e.status === 'confirmed' && e.start && !e.startsAt && !e.timeUtc && e.start >= today && daysBetween(today, e.start) <= 14) items.push({ e, text: `Starts in ${daysBetween(today, e.start)} days, start time not listed`, rank: 4 });
  }
  // clashes: things you marked Going or Maybe that overlap, or a deadline that lands while you are at another event
  const mine = state.events.filter((x) => isMine(x.id) && x.start && lastDayOf(x) >= today && daysBetween(x.start, lastDayOf(x)) <= 7);
  for (let i = 0; i < mine.length; i++) {
    for (let j = i + 1; j < mine.length; j++) {
      const a = mine[i], b = mine[j];
      if (a.start <= lastDayOf(b) && b.start <= lastDayOf(a)) {
        const day = a.start > b.start ? a.start : b.start;
        items.push({ e: a, text: `Clashes with ${b.title} on ${fmt(day, { month: 'short', day: 'numeric' })}`, rank: -1.5, mine: true });
      }
    }
  }
  for (const x of state.events) {
    if (state.rsvp[x.id] === 'no') continue;
    for (const r of x.related || []) {
      if (!r.date || r.date < today || daysBetween(today, r.date) > 60) continue;
      const busy = mine.find((m) => m.id !== x.id && m.start <= r.date && lastDayOf(m) >= r.date && state.rsvp[m.id] === 'going');
      if (busy) items.push({ e: x, text: `${r.label} (${fmt(r.date, { month: 'short', day: 'numeric' })}) falls on a day you are at ${busy.title}`, rank: -1, mine: true });
    }
  }
  for (const t of enabledTopics()) {
    const f = freshness(t);
    if (f.stale) items.push({ topic: t, text: f.at ? `Not re-checked for ${f.days} days` : 'Never researched', rank: 3 });
  }
  return items.sort((a, b) => a.rank - b.rank);
}

/** Registration and other deadlines attached to events, soonest first. */
function upcomingDeadlines(list) {
  const out = [];
  for (const e of list) for (const r of e.related || []) if (r.date && r.date >= today) out.push({ e, r });
  return out.sort((a, b) => a.r.date.localeCompare(b.r.date));
}

/** School days off and statutory holidays that cover a date (empty when the layer is switched off). */
function layerOn(d) {
  if (!prefs.showSchool) return [];
  return state.layer.filter((x) => x.start <= d && (x.end || x.start) >= d);
}
const KIND_TEXT = { holiday: 'Holiday', break: 'School break', pd: 'No school (Pro-D)', note: 'School calendar' };
/** "No school" when a kids' event falls on a day off. */
const offSchool = (e) => e.start && e.kids && layerOn(e.start).find((x) => x.kind !== 'note');

/** The coming (or current) Friday-to-Sunday. */
function weekendRange() {
  const dow = parse(today).getUTCDay(); // 0 Sun .. 6 Sat
  const toFri = dow === 0 ? -2 : dow === 6 ? -1 : (5 - dow + 7) % 7;
  const start = addDays(today, toFri);
  return { start, end: addDays(start, 2) };
}
const overlapsWeekend = (e) => { const w = weekendRange(); return e.start <= w.end && lastDayOf(e) >= w.start; };
let mineCache = { rev: -1, set: new Set() };
const mineSet = () => { if (mineCache.rev !== state.rsvpRev) mineCache = { rev: state.rsvpRev, set: mineIds(state.rsvp) }; return mineCache.set; };
const isMine = (id) => mineSet().has(id); // Going or Maybe, for the whole event or for any day of it
const RSVP_MARK = { going: ['✓', 'Going'], maybe: ['?', 'Maybe'], no: ['✕', 'Not going'] };
const rsvpOf = (e, day) => effective(state.rsvp, e.parentId || e.id, day); // a day's own answer wins over the whole event's
const mineCount = () => mineSet().size;
const evId = (e) => e.parentId || e.id; // a deadline item opens its event
const attendTopic = (id) => state.topics.find((t) => t.id === id)?.attend === true;

/** Registration and ticket deadlines as their own dated items, so they appear on the calendar and in the agenda. */
function deadlineItems(list) {
  if (!prefs.showDeadlines || (state.status !== 'all')) return [];
  const out = [];
  for (const e of list) {
    if (e.kind === 'deadline') continue;
    (e.related || []).forEach((r, i) => {
      if (!r.date || (r.date < today && !prefs.showPast)) return;
      out.push({ id: `${e.id}#d${i}`, parentId: e.id, kind: 'deadline', topicId: e.topicId, title: `${r.label}: ${e.title}`, status: 'deadline', start: r.date, end: null, location: null, windowLabel: null, expectedMonth: r.date.slice(0, 7) });
    });
  }
  return out;
}
const withDeadlines = (list) => list.concat(deadlineItems(list));
/** The next dated deadline of an event (for "Register by …" on its row). */
const nextDeadline = (e) => (e.related || []).find((r) => r.date && r.date >= today) || null;

// ---------------------------------------------------------------- shareable links
// The address bar holds the view, filters, month, pinned day and open event, so any page can be bookmarked or shared.
function urlFromState() {
  const p = new URLSearchParams();
  if (state.view !== 'dashboard') p.set('v', state.view);
  if (state.selected.size) p.set('t', [...state.selected].join(','));
  if (state.query.trim()) p.set('q', state.query.trim());
  if (state.status !== 'all') p.set('s', state.status);
  if (state.onlyMine) p.set('mine', '1');
  if (state.familyWeekend) p.set('fw', '1');
  if (state.view === 'calendar' && state.calMonth !== today.slice(0, 7)) p.set('m', state.calMonth);
  if (state.view === 'week' && state.weekStart && state.weekStart !== weekStartOf(today)) p.set('w', state.weekStart);
  if ((state.view === 'calendar' || state.view === 'year' || state.view === 'week') && state.calDay) p.set('d', state.calDay);
  const open = !$('#drawer').hidden && $('#drawer').dataset.eventId;
  if (open) p.set('e', open);
  const str = p.toString();
  return str ? `#${str}` : location.pathname + location.search;
}
function syncUrl(push = false) {
  const url = urlFromState();
  if (url === (location.hash || location.pathname + location.search)) return;
  try { history[push ? 'pushState' : 'replaceState'](null, '', url); } catch { /* sandboxed frame */ }
}
function stateFromUrl() {
  const p = new URLSearchParams(location.hash.slice(1));
  const views = ['dashboard', 'agenda', 'week', 'calendar', 'year', 'news'];
  state.view = views.includes(p.get('v')) ? p.get('v') : (prefs.startView && prefs.startView !== 'last' ? prefs.startView : store.get('view', 'dashboard'));
  if (location.hash) state.view = views.includes(p.get('v')) ? p.get('v') : 'dashboard';
  state.selected = new Set((p.get('t') || '').split(',').filter((id) => state.topics.some((t) => t.id === id)));
  if (!location.hash) state.selected = new Set(store.get('topics', []).filter((id) => state.topics.some((t) => t.id === id)));
  state.query = p.get('q') || '';
  state.status = ['confirmed', 'tentative', 'tbd'].includes(p.get('s')) ? p.get('s') : 'all';
  state.onlyMine = p.get('mine') === '1' || p.get('star') === '1';
  state.familyWeekend = p.get('fw') === '1';
  state.calMonth = calMonths().includes(p.get('m')) ? p.get('m') : today.slice(0, 7);
  state.calDay = /^\d{4}-\d{2}-\d{2}$/.test(p.get('d') || '') ? p.get('d') : null;
  state.weekStart = /^\d{4}-\d{2}-\d{2}$/.test(p.get('w') || '') ? weekStartOf(p.get('w')) : (state.calDay && p.get('v') === 'week' ? weekStartOf(state.calDay) : null);
  if (state.calDay) { state.calMonth = state.calDay.slice(0, 7); state.yearMonth = state.calMonth; }
  const search = $('#search');
  if (search) search.value = state.query;
  return p.get('e');
}

// ---------------------------------------------------------------- chrome
function renderChips() {
  const news = state.view === 'news';
  const base = news ? state.news.filter(newsMatches) : filtered({ ignoreTopicFilter: true }); // on the News view the chips count headlines
  const count = (id) => base.filter((e) => e.topicId === id).length;
  const all = !state.selected.size;
  // "All" sits outside the scrolling strip, so on a phone it stays put while the other chips slide sideways
  $('#chips').innerHTML = [
    `<button class="chip" data-topic="" aria-pressed="${all}">All <span class="count">${base.length}</span></button>`,
    '<div class="chips-scroll">',
    ...enabledTopics().map((t) => {
      const f = freshness(t);
      const tip = `${f.at ? `Checked ${ago(f.at)}${f.stale ? ' — overdue for a re-check' : ''}` : (t.manual ? 'Your own dates' : 'Not researched yet')}. Drag to reorder: the order is the priority within a day.`;
      return `<button class="chip${f.stale ? ' stale' : ''}" data-topic="${esc(t.id)}" aria-pressed="${state.selected.has(t.id)}" title="${esc(tip)}">
      ${ticon(t)}${esc(t.name)} <span class="count">${count(t.id)}</span></button>`;
    }),
    news ? '' : '<span class="chip-sep" aria-hidden="true"></span>',
    // these filters only apply to events, so the News view leaves them out
    ...(news ? [] : [
      `<button class="chip" data-weekend-toggle aria-pressed="${state.familyWeekend}" title="Kids' and family events happening this Friday to Sunday"><span class="chip-ic">${ICON.family}</span>This weekend</button>`,
      `<button class="chip" data-mine-toggle aria-pressed="${state.onlyMine}" title="Show only events you marked Going or Maybe">✓ Mine <span class="count">${mineCount()}</span></button>`,
      `<label class="chip chip-select${state.status !== 'all' ? ' on' : ''}"><span class="sr">Filter by status</span><select id="statusFilter" data-status-select>${[['all', 'Any status'], ['confirmed', 'Confirmed only'], ['tentative', 'Tentative only'], ['tbd', 'TBD only']].map(([v, l]) =>
        `<option value="${v}"${state.status === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`,
    ]),
    '</div>',
  ].join('');
}

function renderTabs() {
  document.querySelectorAll('.segmented [data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === state.view)));
  placePill();
}

/** The highlight behind the selected view tab slides to the new tab instead of jumping. */
function placePill() {
  const bar = $('.segmented[aria-label="View"]');
  const pill = bar?.querySelector('.tab-pill');
  const sel = bar?.querySelector('[aria-selected="true"]');
  if (!pill || !sel || !sel.offsetWidth) return;
  const mode = isMobile() ? 'm' : 'd';
  const jump = !pill.dataset.placed || pill.dataset.mode !== mode || reduceMotion(); // first time, or the layout just changed
  if (jump) pill.style.transition = 'none';
  pill.style.width = `${sel.offsetWidth}px`;
  pill.style.height = `${sel.offsetHeight}px`;
  pill.style.transform = `translate(${sel.offsetLeft}px, ${sel.offsetTop}px)`;
  pill.dataset.placed = '1';
  pill.dataset.mode = mode;
  bar.classList.add('has-pill');
  if (jump) { void pill.offsetWidth; pill.style.transition = ''; }
}
const rePlacePill = () => { const p = $('.segmented[aria-label="View"] .tab-pill'); if (p) { delete p.dataset.placed; placePill(); } }; // put it back without sliding
window.addEventListener('resize', rePlacePill);
document.fonts?.ready?.then(rePlacePill);

function renderFooter() {
  const el = $('#updatedLine');
  if (!state.generatedAt) { el.textContent = 'Not updated yet.'; return; }
  const d = new Date(state.generatedAt);
  const when = new Intl.DateTimeFormat('en-CA', { ...tzOpt(), weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
  const failed = Object.entries(state.meta).filter(([, m]) => m.lastError).map(([id]) => state.topics.find((t) => t.id === id)?.name || id);
  el.textContent = `Last researched ${when} (${prefs.tz === 'local' ? 'your time' : 'Pacific'}).${failed.length ? ` Last check failed for: ${failed.join(', ')} — showing previous results.` : ''}`;
}

function render() {
  state.hoverDay = null;
  syncUrl();
  document.body.classList.toggle('fit', (state.view === 'calendar' || state.view === 'year' || (state.view === 'week' && weekWide())) && !isMobile()); // month and year views fit the screen (desktop only)
  renderTabs();
  renderChips();
  renderFooter();
  const list = filtered();
  const view = $('#view');
  document.body.classList.toggle('loading', state.loading);
  if (state.loading) return;
  if (state.loadFailed && !state.events.length) { view.innerHTML = loadErrorState(); return; }
  if (!state.events.length) { view.innerHTML = emptyState(); return; }
  if (state.view === 'agenda') view.innerHTML = renderAgenda(withDeadlines(list));
  else if (state.view === 'news') view.innerHTML = renderNews();
  else if (state.view === 'week') { if (weekWide()) { view.innerHTML = renderWeekWide(withDeadlines(list)); initWeek(); } else view.innerHTML = renderWeekStacked(withDeadlines(list)); }
  else if (state.view === 'calendar') { view.innerHTML = renderCalendar(withDeadlines(list)); initCalendar(); }
  else if (state.view === 'year') { view.innerHTML = renderYear(withDeadlines(list)); initYear(); }
  else view.innerHTML = renderDashboard(list);
}

function loadErrorState() {
  return `<div class="empty" role="alert"><h3>Couldn't load the events</h3><p>The page could not reach its data just now. Check your internet connection, then try again.</p><p><button type="button" class="btn" data-retry>Try again</button></p></div>`;
}

function emptyState(msg) {
  if (msg) return `<div class="empty"><h3>No matches</h3><p>${esc(msg)}</p></div>`;
  return `<div class="empty"><h3>No events yet</h3><p>Nothing has been researched yet. In Claude Code, run <strong>/horizon-update</strong> to fill this in.</p></div>`;
}

// ---------------------------------------------------------------- shared row
function row(e, { showRelative = true } = {}) {
  const t = topicOf(e);
  const rel = relative(e);
  const rowTime = e.start ? localTime(e) : null;
  let box;
  if (e.start) {
    const multi = e.end && e.end !== e.start;
    box = `<span class="mon">${fmt(e.start, { month: 'short' })}</span>
      <span class="day">${fmt(e.start, { day: 'numeric' })}</span>
      <span class="wd">${multi ? `to ${fmt(e.end, e.end.slice(0, 7) === e.start.slice(0, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}` : fmt(e.start, { weekday: 'short' })}</span>${rowTime ? `<span class="tm">${esc(rowTime.short)}</span>` : ''}`;
  } else {
    box = `<span class="mon">${e.expectedMonth ? fmt(`${e.expectedMonth}-01`, { month: 'short' }) : 'Later'}</span><span class="day small">TBD</span>`;
  }
  // second line: category and place. On a wide screen the extras (cost, reason, school day off, deadline) follow on the same line;
  // on a phone they move to the tags line so the second line stays short and the title keeps all the room.
  const off = offSchool(e);
  const dl = e.kind === 'deadline' ? null : nextDeadline(e);
  const extras = [];
  if (e.status !== 'confirmed' && e.windowLabel) extras.push({ cls: 'wl', html: esc(e.windowLabel), phone: false });
  if (e.cost) extras.push({ cls: 'cost-meta', html: esc(e.cost), phone: true });
  if (off) extras.push({ cls: 'off-meta', html: esc(off.kind === 'break' ? 'School break' : off.kind === 'pd' ? 'No school' : off.label), phone: true });
  if (dl) extras.push({ cls: 'dl-meta', html: `${esc(dl.label)} ${esc(fmt(dl.date, { month: 'short', day: 'numeric' }))}`, phone: true });
  const meta = [`<span class="cat" title="${esc(catLabel(t.name, e.sub))}">${ticon(t)}<span class="cat-text"><span class="cat-name">${esc(t.name)}${e.sub ? ' - ' : ''}</span>${e.sub ? `<span class="cat-sub">${esc(e.sub)}</span>` : ''}</span></span>`];
  meta.push(e.location ? `<span class="loc">${esc(e.location)}</span>` : '<span class="loc loc-tbd">Location TBD</span>');
  if (e.result && e.start && lastDayOf(e) < today) meta.unshift(`<span class="result-meta">Result: ${esc(e.result.text)}</span>`);
  for (const x of extras) meta.push(`<span class="${x.cls} desk-only">${x.html}</span>`);
  // the third line of a row: what matters first (live now, answer, certainty), then tags, then the countdown.
  // "TBD" is not repeated here because the date box already says it.
  const end = [];
  const priceX = extras.find((y) => y.cls === 'cost-meta');
  if (priceX) end.push(`<span class="${priceX.cls} mob-only">${priceX.html}</span>`); // price first on a phone
  const rs = rsvpOf(e);
  if (rs) end.push(`<span class="rsvp-mark sm rsvp-${rs}" title="${RSVP_MARK[rs][1]}" aria-label="${RSVP_MARK[rs][1]}">${RSVP_MARK[rs][0]}</span>`);
  // red "Live" only for short events (a festival weekend); a run of weeks just says how long it lasts
  const shortRun = e.start && daysBetween(e.start, lastDayOf(e)) <= 3;
  if (showRelative && rel && rel.unit === 'now' && e.status !== 'tbd' && shortRun) end.push('<span class="badge badge-live">Live</span>');
  if (e.status !== 'tbd') end.push(statusBadge(e));
  end.push(changeBadge(e));
  if (e.kids) end.push('<span class="badge badge-kids" title="Aimed at kids and families">Kids</span>');
  for (const x of extras.filter((y) => y.phone && y.cls !== 'cost-meta')) end.push(`<span class="${x.cls} mob-only">${x.html}</span>`);
  if (showRelative && rel && e.status !== 'tbd' && rel.unit !== 'now') end.push(`<span class="rel num">${esc(rel.label)}</span>`);
  else if (showRelative && rel && rel.unit === 'now' && e.status !== 'tbd' && !shortRun) end.push(`<span class="rel rel-on num">On now · until ${esc(shortDay(lastDayOf(e)))}</span>`);
  return `<button class="row ${dayState(e) ? `is-${dayState(e)}` : ''} ${runClass(e)}" style="--c:${esc(t.color)}" data-event="${esc(evId(e))}">
    <span class="datebox">${box}</span>
    <span class="row-main"><span class="row-title">${esc(e.title)}</span>
      <span class="row-meta">${meta.join('')}</span></span>
    <span class="row-end">${end.join('')}</span>${ICON.chev}
  </button>`;
}

// ---------------------------------------------------------------- dashboard
function renderDashboard(list) {
  if (!list.length) return emptyState('Try clearing the search or picking a different topic.');
  // "Coming up next" is the next thing that has not started yet; things already running sit in a slim "Happening now" line
  const upcoming = list.filter((e) => e.start && e.start >= today).sort(byDate);
  const running = list.filter((e) => e.start && e.start < today && lastDayOf(e) >= today)
    .sort((a, b) => lastDayOf(a).localeCompare(lastDayOf(b)) || byDate(a, b));
  const [hero, ...rest] = upcoming;
  let spot = '';
  if (hero) {
    const t = topicOf(hero);
    const rel = relative(hero);
    const lt = localTime(hero);
    const big = rel.unit === 'today' ? '<strong>Today</strong><span>&nbsp;</span>'
      : `<strong>${rel.n}</strong><span>${rel.unit === 'months' ? 'months away' : `${rel.unit} away`}</span>`;
    spot = `<div class="spotlight">
        <button class="hero" data-event="${esc(hero.id)}" style="--c:${esc(t.color)}">
          <div>
            <div class="hero-topic">${ticon(t)}${esc(catLabel(t.name, hero.sub))} ${statusBadge(hero)}</div>
            <h2>${esc(hero.title)}</h2>
            <div class="hero-meta">${esc(hero.location || '')}</div>
          </div>
          <div class="hero-foot">
            <div class="countdown">${big}</div>
            <div class="hero-date num">${esc(dateRange(hero, { long: true }))}${lt ? ` · <strong>${esc(lt.time)}</strong>` : ''}</div>
          </div>
        </button>
        <div class="next-list">${rest.slice(0, 4).map((e) => row(e)).join('') || '<div class="tray-empty">Nothing else dated yet.</div>'}</div>
      </div>`;
  }
  const NOW_MAX = 6;
  const nowItem = (e) => `<button type="button" class="now-item" data-event="${esc(e.id)}" style="--c:${esc(topicOf(e).color)}">${ticon(topicOf(e))}<span class="now-title">${esc(e.title)}</span><span class="now-until">until ${esc(shortDay(lastDayOf(e)))}</span></button>`;
  const nowStrip = running.length ? `<div class="now-strip" role="group" aria-label="Happening now"><span class="now-label">Happening now</span>${(state.nowAll ? running : running.slice(0, NOW_MAX)).map(nowItem).join('')}${running.length > NOW_MAX ? `<button type="button" class="now-more" data-now-all>${state.nowAll ? 'Show fewer' : `+${running.length - NOW_MAX} more`}</button>` : ''}</div>` : '';
  const next = (spot || nowStrip) ? `<section class="section" aria-labelledby="nextHead">
      <div class="section-head"><h2 class="eyebrow" id="nextHead">Coming up next</h2></div>${nowStrip}${spot}</section>` : '';

  const all = attentionItems();
  const mine = all.filter((i) => i.mine);
  const heads = mine.length ? renderAttentionList(mine, { id: 'headsHead', title: 'Heads up', note: false }) : '';
  const rest2 = all.filter((i) => !i.mine);
  const changes = recentChanges().filter((c) => state.topics.some((t) => t.id === c.topicId && t.enabled !== false));
  const bits = [changes.length ? `${Math.min(changes.length, 8)} recent change${changes.length === 1 ? '' : 's'}` : null, rest2.length ? `${rest2.length} to check` : null, 'freshness'].filter(Boolean).join(' · ');
  const behind = `<details class="behind section" data-behind${store.get('behindOpen', false) ? ' open' : ''}>
      <summary><span class="eyebrow">Behind the scenes</span><span class="behind-sum">${esc(bits)}</span></summary>
      <div class="behind-body">${renderChangesStrip()}${rest2.length ? renderAttentionList(rest2, { id: 'attHead', title: 'Needs attention', note: true }) : ''}${renderCoverage()}</div>
    </details>`;

  return `${next}${heads}${renderNextPerTopic(list)}${renderDeadlines(list)}${behind}`;
}

function renderChangesStrip() {
  const ch = recentChanges().filter((c) => state.topics.some((t) => t.id === c.topicId && t.enabled !== false)).slice(0, 8);
  if (!ch.length) return '';
  const line = (c) => {
    const t = state.topics.find((x) => x.id === c.topicId);
    const [from, to] = [changeVal(c.from), changeVal(c.to)];
    const what = { new: `New: ${c.title} — ${to}`, moved: `Moved: ${c.title} — ${from} → ${to}`, status: `${c.title}: ${from} → ${to}`, removed: `Removed: ${c.title} (was ${from})`, 'new-topic': `${t?.name || c.topicId}: ${c.title}` }[c.type] || c.title;
    const open = c.type !== 'removed' && state.events.some((x) => x.id === c.eventId);
    return `<${open ? `button class="chg-row" data-event="${esc(c.eventId)}"` : 'div class="chg-row"'}>${t ? ticon(t) : ''}<span class="chg-text">${esc(what)}</span><span class="muted chg-when">${esc(ago(c.at))}</span></${open ? 'button' : 'div'}>`;
  };
  return `<section class="section" aria-labelledby="chgHead">
    <div class="section-head"><h2 class="eyebrow" id="chgHead">What changed recently</h2></div>
    <div class="card-list">${ch.map(line).join('')}</div></section>`;
}

function renderNextPerTopic(list) {
  const cards = enabledTopics().map((t) => {
    const mineT = list.filter((e) => e.topicId === t.id && e.start && lastDayOf(e) >= today).sort(byDate);
    const next = mineT.find((e) => e.start >= today) || mineT[0]; // something still to come beats something that started weeks ago
    if (!next) return '';
    const rel = relative(next);
    return `<button class="np" data-event="${esc(next.id)}" style="--c:${esc(t.color)}">
      <span class="np-top">${ticon(t)}<span>${esc(catLabel(t.name, next.sub))}</span></span>
      <span class="np-title">${esc(next.title)}</span>
      <span class="np-meta num">${esc(dateRange(next))}${localTime(next) ? ` · ${esc(localTime(next).short)}` : ''}${rel ? ` · ${esc(rel.label)}` : ''}</span></button>`;
  }).join('');
  if (!cards) return '';
  return `<section class="section" aria-labelledby="npHead"><div class="section-head"><h2 class="eyebrow" id="npHead">Next up in each category</h2></div><div class="np-grid">${cards}</div></section>`;
}

function renderDeadlines(list) {
  const items = upcomingDeadlines(list).slice(0, 6);
  const waiting = list.flatMap((e) => (e.related || []).filter((r) => !r.date).map((r) => ({ e, r }))).slice(0, 4);
  if (!items.length && !waiting.length) return '';
  const rowOf = ({ e, r }) => `<button class="row" data-event="${esc(evId(e))}"><span class="datebox"><span class="mon">${r.date ? esc(fmt(r.date, { month: 'short' })) : 'Soon'}</span><span class="day small">${r.date ? esc(fmt(r.date, { day: 'numeric' })) : 'TBA'}</span></span>
    <span class="row-main"><span class="row-title">${esc(r.label)}</span><span class="row-meta">${esc(e.title)}${r.when ? `<span class="sep">·</span>${esc(r.when)}` : ''}</span></span>${ICON.chev}</button>`;
  return `<section class="section" aria-labelledby="dlHead"><div class="section-head"><h2 class="eyebrow" id="dlHead">Registration &amp; deadlines</h2></div><div class="card-list">${items.map(rowOf).join('')}${waiting.map(rowOf).join('')}</div></section>`;
}

function renderAttentionList(items, { id, title, note }) {
  if (!items.length) return '';
  const rows = items.slice(0, 8).map((i) => i.e
    ? `<button class="chg-row" data-event="${esc(i.e.id)}">${ticon(topicOf(i.e))}<span class="chg-text"><strong>${esc(i.e.title)}</strong> — ${esc(i.text)}</span></button>`
    : `<button class="chg-row" data-topic="${esc(i.topic.id)}">${ticon(i.topic)}<span class="chg-text"><strong>${esc(i.topic.name)}</strong> — ${esc(i.text)}</span></button>`).join('');
  return `<section class="section" aria-labelledby="${id}"><div class="section-head"><h2 class="eyebrow" id="${id}">${esc(title)} · ${items.length}</h2></div><div class="card-list">${rows}</div>
    ${note ? '<p class="fine">Run <strong>/horizon-update soon</strong> in Claude Code to refresh these.</p>' : ''}</section>`;
}

function renderCoverage() {
  const rows = enabledTopics().map((t) => {
    const f = freshness(t);
    const n = state.events.filter((e) => e.topicId === t.id && (!e.start || lastDayOf(e) >= today)).length;
    return `<div class="cov${f.stale ? ' stale' : ''}">${ticon(t)}<span class="cov-name">${esc(t.name)}</span><span class="muted">${n} event${n === 1 ? '' : 's'}</span><span class="cov-when">${f.at ? `Checked ${esc(ago(f.at))}` : (t.manual ? 'Personal' : 'Not researched')}${f.stale ? ' · overdue' : ''}</span></div>`;
  }).join('');
  return `<section class="section" aria-labelledby="covHead"><div class="section-head"><h2 class="eyebrow" id="covHead">Coverage &amp; freshness</h2></div><div class="cov-grid">${rows}</div></section>`;
}

// ---------------------------------------------------------------- agenda
function renderAgenda(list) {
  if (!list.length) return emptyState('Try clearing the search or picking a different topic.');
  const groups = new Map();
  for (const e of [...list].sort(byDate)) {
    const m = monthOf(e);
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push(e);
  }
  return [...groups.entries()].map(([m, evs]) => {
    const dated = evs.filter((e) => e.start);
    const tbd = evs.filter((e) => !e.start);
    const title = m === 'later' ? 'Later' : monthName(m);
    return `<section class="month-block">
      <div class="month-head"><h3>${esc(title)}</h3><span class="muted">${evs.length} event${evs.length === 1 ? '' : 's'}</span></div>
      <div class="card-list">
        ${dated.map((e) => row(e)).join('')}
        ${tbd.length ? `${dated.length ? '<div class="subhead">Expected this month · date not announced</div>' : '<div class="subhead">Date not announced yet</div>'}${tbd.map((e) => row(e)).join('')}` : ''}
      </div>
    </section>`;
  }).join('');
}

// ---------------------------------------------------------------- news
// A saved snapshot of the most relevant recent headlines per category (refreshed by /horizon-news), each linking to the article.
function newsAge(d) {
  const n = daysBetween(d, today);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`;
}

function newsMatches(x) {
  const q = state.query.trim().toLowerCase();
  return !q || [x.title, x.summary, x.source, x.sub].some((v) => v && String(v).toLowerCase().includes(q));
}

function renderNews() {
  const topics = enabledTopics().filter((t) => !state.selected.size || state.selected.has(t.id));
  const eventById = new Map(state.events.map((e) => [e.id, e]));
  const age = state.newsAt ? Math.floor((Date.now() - new Date(state.newsAt).getTime()) / 864e5) : null;
  const banner = !state.news.length
    ? '<p class="nw-note">No headlines yet. Type <strong>/horizon-news</strong> in Claude Code to gather them.</p>'
    : `<p class="nw-note${age !== null && age > 7 ? ' nw-stale' : ''}">Headlines saved ${age === null ? 'at an unknown time' : age <= 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`}${age !== null && age > 7 ? ' — getting old; type /horizon-news in Claude Code to refresh them' : ''}. They are a snapshot, not live. Each link opens the original article.</p>`;
  const cards = topics.map((t) => {
    const items = state.news.filter((x) => x.topicId === t.id && newsMatches(x))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    if (!items.length) return '';
    const list = items.map((x) => {
      const ev = x.eventId ? eventById.get(x.eventId) : null;
      return `<article class="nw-item">
        <a class="nw-title" href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>
        <div class="nw-meta">${esc(x.source)} · ${esc(newsAge(x.publishedAt))}${x.sub ? ` · ${esc(x.sub)}` : ''}</div>
        <p class="nw-sum">${esc(x.summary)}</p>
        ${ev ? `<button type="button" class="nw-ev" data-event="${esc(ev.id)}">${ICON.info} See event: ${esc(ev.title)}</button>` : ''}
      </article>`;
    }).join('');
    return `<section class="nw-card" style="--c:${esc(t.color)}"><h3 class="nw-head">${ticon(t)}${esc(t.name)} <span class="count">${items.length}</span></h3>${list}</section>`;
  }).join('');
  return `<div class="nw-page"><div class="section-head"><h2 id="newsHead" class="eyebrow">News · latest by category</h2></div>${banner}
    <div class="nw-grid">${cards || (state.news.length ? '<p class="muted">No headlines match your filters.</p>' : '')}</div></div>`;
}

// ---------------------------------------------------------------- week
const weekStartOf = (d) => addDays(d, -dowIndex(d));

function weekEventHtml(e, d, compact = false) {
  const t = topicOf(e);
  const days = e.end && e.end !== e.start ? daysBetween(e.start, e.end) + 1 : 1;
  const dayOf = isLong(e) ? (d === e.start ? `Starts · until ${shortDay(e.end)}` : d === e.end ? 'Last day' : `Until ${shortDay(e.end)}`)
    : days > 1 ? `Day ${daysBetween(e.start, d) + 1} of ${days}` : null;
  const lt = e.start === d ? localTime(e) : null; // a time applies to the first day
  const meta = (compact ? [lt ? lt.time : null, dayOf] : [lt ? lt.time : null, dayOf, catLabel(t.name, e.sub), e.location]).filter(Boolean).map(esc).join(' · ');
  const rs = e.kind !== 'deadline' ? rsvpOf(e, d) : null;
  const mark = rs ? `<span class="rsvp-mark sm rsvp-${rs}" title="${RSVP_MARK[rs][1]}" aria-label="${RSVP_MARK[rs][1]}">${RSVP_MARK[rs][0]}</span>` : '';
  const dl = e.kind === 'deadline' ? ' wk-deadline' : '';
  return `<button type="button" class="wk-ev${dl} ${dayState(e) ? `is-${dayState(e)}` : ''} ${runClass(e, d)}" data-event="${esc(evId(e))}" style="--c:${esc(t.color)}">
    <span class="wk-left"><span class="wk-ic">${iconSvg(t.icon)}</span>${mark}</span>
    <span class="wk-main"><span class="wk-title">${esc(e.title)}</span><span class="wk-meta">${meta}</span></span>
    <span class="wk-tags">${statusBadge(e)}</span></button>`;
}

function renderWeekStacked(list) {
  const base = weekStartOf(today);
  if (!state.weekStart) state.weekStart = base;
  const first = state.weekStart;
  const last = addDays(first, 6);
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let total = 0;
  const thisWeekNow = first === base;
  const cols = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(first, i);
    const all = eventsOnDay(list, d);
    const evs = all.filter((e) => onGrid(e, d)).sort(byDayFor(d)).sort((a, b) => (b.kind === 'deadline') - (a.kind === 'deadline'));
    const hiddenLong = all.length - evs.length;
    total += evs.length;
    const lay = layerOn(d);
    const lk = lay.find((x) => x.kind !== 'note')?.kind;
    const cls = ['wk-day', d === today ? 'today' : '', d < today ? 'past' : '', lk ? `wk-lay-${lk}` : ''].join(' ');
    const layHtml = lay.map((x) => `<span class="wk-lay lay-chip lay-${esc(x.kind)}">${esc(x.label)}</span>`).join('');
    return `<section class="${cls}" aria-label="${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}">
      <header class="wk-head"><span class="wk-dow">${esc(fmt(d, { weekday: 'short' }) || names[i])}</span><span class="wk-num">${esc(fmt(d, { day: 'numeric' }))}${Number(d.slice(8)) === 1 ? `<span class="wk-mon">${esc(fmt(d, { month: 'short' }))}</span>` : ''}</span></header>
      ${layHtml ? `<div class="wk-lays">${layHtml}</div>` : ''}
      <div class="wk-evs">${evs.length ? evs.map((e) => weekEventHtml(e, d)).join('') : `<div class="wk-empty">${hiddenLong ? 'No one-off events' : 'Nothing scheduled'}</div>`}${hiddenLong ? `<div class="wk-ongoing">+ ${hiddenLong} ongoing (see the list below)</div>` : ''}</div>
    </section>`;
  });
  // this week on a phone: the days already gone are folded away, so the page opens on today
  const pastN = thisWeekNow ? cols.filter((_, i) => addDays(first, i) < today).length : 0;
  const colsHtml = pastN ? `<details class="wk-past"><summary>Earlier this week · ${esc(fmt(first, { weekday: 'short' }))}${pastN > 1 ? `–${esc(fmt(addDays(first, pastN - 1), { weekday: 'short' }))}` : ''}</summary>${cols.slice(0, pastN).join('')}</details>${cols.slice(pastN).join('')}` : cols.join('');
  const longs = list.filter((e) => isLong(e) && e.start <= last && e.end >= first).sort((a, b) => a.end.localeCompare(b.end));
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  const title = `${fmt(first, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmt(last, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const thisWeek = first === base;
  return `<div class="wk-page"><div class="cal-head">
      <h3 id="wkTitle">${esc(title)}${thisWeek ? ' <span class="muted wk-now">This week</span>' : ''}</h3>
      <div class="cal-nav">
        <button class="btn icon-btn" data-week="-1" aria-label="Previous week" ${first <= addDays(base, -14) ? 'disabled' : ''}>${ICON.left}</button>
        <button class="btn btn-sm" data-week="0" ${thisWeek ? 'disabled' : ''}>Today</button>
        <button class="btn icon-btn" data-week="1" aria-label="Next week" ${first >= addDays(base, 7 * 52) ? 'disabled' : ''}>${ICON.right}</button>
      </div>
    </div>
    <div class="wk-grid">${colsHtml}</div>
    ${longs.length ? `<section class="wk-longs"><div class="section-head"><h2 class="eyebrow">Ongoing this week · ${longs.length}</h2></div><div class="card-list">${longs.map(ongoingRow).join('')}</div></section>` : ''}
    <p class="muted wk-foot">${total ? `${total} item${total === 1 ? '' : 's'} this week.` : 'Nothing dated this week.'} Events whose date is not announced yet are not shown here; see the Agenda for those.</p></div>`;
}


// Wide screens: like the month view — weeks stacked and scrolled vertically (one week fills the pane), side pane on the right.
const weekWide = () => !isMobile() && window.matchMedia('(min-width: 960px)').matches;
const weekList = () => { const b = weekStartOf(today); return Array.from({ length: 55 }, (_, i) => addDays(b, (i - 2) * 7)); };
const weekTitle = (ws) => {
  const we = addDays(ws, 6);
  const sameYear = ws.slice(0, 4) === we.slice(0, 4);
  return `${fmt(ws, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} – ${fmt(we, { month: 'short', day: 'numeric', year: 'numeric' })}`;
};
const weekLabelHtml = (ws) => `${esc(weekTitle(ws))}${ws === weekStartOf(today) ? ' <span class="muted wk-now">This week</span>' : ''}`;

function weekPageHtml(list, ws) {
  const cols = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(ws, i);
    const all = eventsOnDay(list, d);
    const evs = all.filter((e) => onGrid(e, d)).sort(byDayFor(d)).sort((a, b) => (b.kind === 'deadline') - (a.kind === 'deadline'));
    const hiddenLong = all.length - evs.length;
    const lay = layerOn(d);
    const lk = lay.find((x) => x.kind !== 'note')?.kind;
    const cls = ['wk-col', d === today ? 'today' : '', d < today ? 'past' : '', d === state.calDay ? 'selected' : '', lk ? `wk-lay-${lk}` : ''].join(' ');
    const layHtml = lay.map((x) => `<span class="wk-lay lay-chip lay-${esc(x.kind)}">${esc(x.label)}</span>`).join('');
    return `<div class="${cls}" data-day="${d}" role="button" tabindex="0" aria-label="${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}${all.length ? `, ${all.length} event${all.length > 1 ? 's' : ''}` : ''}">
      <div class="wk-head"><span class="wk-dow">${esc(fmt(d, { weekday: 'short' }))}</span><span class="wk-num">${esc(fmt(d, { day: 'numeric' }))}${Number(d.slice(8)) === 1 ? `<span class="wk-mon">${esc(fmt(d, { month: 'short' }))}</span>` : ''}</span></div>
      ${layHtml ? `<div class="wk-lays">${layHtml}</div>` : ''}
      <div class="wk-evs">${evs.length ? evs.map((e) => weekEventHtml(e, d, true)).join('') : `<div class="wk-empty">${hiddenLong ? 'No one-off events' : 'Nothing scheduled'}</div>`}${hiddenLong ? `<div class="wk-ongoing">+ ${hiddenLong} ongoing</div>` : ''}</div></div>`;
  }).join('');
  return `<section class="cal-page wk-wide" data-ws="${ws}" aria-label="Week of ${esc(weekTitle(ws))}"><div class="wk-wgrid">${cols}</div></section>`;
}

function weekSide(list) {
  const ws = state.weekStart;
  const we = addDays(ws, 6);
  const months = [...new Set([ws.slice(0, 7), we.slice(0, 7)])];
  const tbd = list.filter((e) => !e.start && months.includes(e.expectedMonth)).sort(byDate);
  const tray = `<section>
      <div class="section-head"><h2 class="eyebrow">Expected in ${esc(months.map((m) => monthName(m, false)).join(' / '))} · date TBD</h2></div>
      <div class="card-list">${tbd.map((e) => row(e, { showRelative: false })).join('') || '<div class="tray-empty">Nothing waiting on an announcement.</div>'}</div>
    </section>`;
  const day = state.calDay || state.hoverDay;
  const detail = day && day >= ws && day <= we ? `<div class="daycard">${dayCardHtml(day, 'pane', Boolean(state.calDay))}</div>` : '';
  const inWeek = list.filter((e) => e.start && e.start <= we && (e.end || e.start) >= ws);
  const evs = inWeek.filter((e) => !isLong(e)).sort(byDate);
  const ongoing = ongoingBlock(inWeek.filter(isLong), 'Ongoing this week');
  const agenda = `<section>
      <div class="section-head"><h2 class="eyebrow">This week · ${esc(weekTitle(ws))} · ${evs.length}</h2></div>
      <div class="card-list">${evs.map((e) => row(e)).join('') || '<div class="tray-empty">No dated events this week.</div>'}</div>
    </section>`;
  const foot = `<div class="side-foot">${($('.footer')?.innerHTML || '').replace(' id="updatedLine"', '')}<p class="legend-lay"><span class="lay-chip lay-holiday">Holiday</span> <span class="lay-chip lay-break">School break</span> <span class="lay-chip lay-pd">No school</span></p><p class="muted legend-src">${state.layerLive ? 'School days come live from the school calendar.' : 'School days from a saved copy of the school calendar.'}</p><p class="muted">Scroll to move between weeks. Hover a day to preview it; click to keep it open.</p></div>`;
  return detail + ongoing + agenda + tray + foot;
}

function renderWeekWide(list) {
  const weeks = weekList();
  if (!weeks.includes(state.weekStart)) state.weekStart = weekStartOf(today);
  const i = weeks.indexOf(state.weekStart);
  return `<div class="cal-layout"><div class="cal-main"><div class="cal-head">
      <h3 id="wkTitle">${weekLabelHtml(state.weekStart)}</h3>
      <div class="cal-nav">
        <button class="btn icon-btn" data-week="-1" aria-label="Previous week" ${i === 0 ? 'disabled' : ''}>${ICON.left}</button>
        <button class="btn btn-sm" data-week="0">Today</button>
        <button class="btn icon-btn" data-week="1" aria-label="Next week" ${i === weeks.length - 1 ? 'disabled' : ''}>${ICON.right}</button>
      </div>
    </div>
    <div class="cal-scroller" id="wkScroller" tabindex="0" aria-label="Weeks, scroll to move between them">${weeks.map((ws) => weekPageHtml(list, ws)).join('')}</div>
    </div>
    <aside class="cal-side" id="calSide" aria-label="Agenda and day details">${weekSide(list)}</aside></div>`;
}

function initWeek() {
  const sc = $('#wkScroller');
  if (!sc) return;
  const weeks = weekList();
  const place = () => { sc.scrollTop = weeks.indexOf(state.weekStart) * sc.clientHeight; };
  place();
  fitWeekCols();
  place();
  requestAnimationFrame(place); // after the browser has finished laying out (fonts, scrollbars)
  const colOf = (el) => el?.closest?.('.wk-col[data-day]');
  sc.addEventListener('mouseover', (ev) => { const c = colOf(ev.target); if (c) setHoverDay(c.dataset.day); });
  sc.addEventListener('mouseleave', clearHoverSoon);
  sc.addEventListener('focusin', (ev) => { const c = colOf(ev.target); if (c) setHoverDay(c.dataset.day); });
  sc.addEventListener('focusout', clearHoverSoon);
  const side = $('#calSide');
  side?.addEventListener('mouseenter', () => clearTimeout(hoverClear));
  side?.addEventListener('mouseleave', clearHoverSoon);
  let raf = 0;
  sc.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const idx = Math.max(0, Math.min(weeks.length - 1, Math.round(sc.scrollTop / sc.clientHeight)));
      if (weeks[idx] === state.weekStart) return;
      state.weekStart = weeks[idx];
      if (state.calDay && (state.calDay < state.weekStart || state.calDay > addDays(state.weekStart, 6))) state.calDay = null;
      syncWeek();
      syncUrl();
    });
  }, { passive: true });
}

/** A day column shows as many event cards as fit; the rest become "+N more" (click the day to see them all in the side pane), so scrolling always moves between weeks. */
function fitWeekCols() {
  document.querySelectorAll('.wk-col .wk-evs').forEach((box) => {
    box.querySelectorAll('.wk-ev').forEach((c) => { c.style.display = ''; });
    box.querySelectorAll('.wk-more').forEach((m) => m.remove());
    const col = box.closest('.wk-col');
    const cards = [...box.querySelectorAll('.wk-ev')];
    if (!cards.length || col.scrollHeight <= col.clientHeight + 1) return;
    const more = document.createElement('div');
    more.className = 'wk-more';
    box.appendChild(more);
    let hidden = 0;
    while (hidden < cards.length - 1 && col.scrollHeight > col.clientHeight + 1) {
      cards[cards.length - 1 - hidden].style.display = 'none';
      hidden++;
      more.textContent = `+${hidden} more`;
    }
    if (!hidden) more.remove();
    else more.textContent = `+${hidden} more`;
  });
}

/** Update the title, arrows, selected day and side pane without redrawing the weeks. */
function syncWeek() {
  const weeks = weekList();
  const i = weeks.indexOf(state.weekStart);
  const title = $('#wkTitle');
  if (title) {
    title.innerHTML = weekLabelHtml(state.weekStart);
    title.classList.remove('swap');
    void title.offsetWidth;
    title.classList.add('swap');
  }
  const prev = $('[data-week="-1"]');
  const next = $('[data-week="1"]');
  if (prev) prev.disabled = i === 0;
  if (next) next.disabled = i === weeks.length - 1;
  document.querySelectorAll('.wk-col.selected').forEach((c) => c.classList.remove('selected'));
  if (state.calDay) $(`.wk-col[data-day="${state.calDay}"]`)?.classList.add('selected');
  if (state.hoverDay && (state.hoverDay < state.weekStart || state.hoverDay > addDays(state.weekStart, 6))) state.hoverDay = null;
  updateSide();
}

function scrollToWeek(ws, smooth = true) {
  const sc = $('#wkScroller');
  if (!sc) return;
  const idx = weekList().indexOf(ws);
  if (idx < 0) return;
  sc.scrollTo({ top: idx * sc.clientHeight, behavior: smooth && !reduceMotion() ? 'smooth' : 'auto' });
}

// ---------------------------------------------------------------- calendar
const dowIndex = (d) => (parse(d).getUTCDay() - wk() + 7) % 7; // 0 = first day of the week

function monthShift(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function eventsOnDay(list, d) {
  return list.filter((e) => e.start && e.start <= d && (e.end || e.start) >= d);
}

// Months shown in the month view: this month through 12 months ahead, stacked and scrolled vertically.
const calMonths = () => Array.from({ length: 13 }, (_, i) => monthShift(today.slice(0, 7), i));
const MAX_BLOCKS = 4; // events that get their own block in a day cell before "+N more"

function monthPage(list, ym) {
  const first = `${ym}-01`;
  const startDow = dowIndex(first);
  const daysIn = Number(addDays(`${monthShift(ym, 1)}-01`, -1).slice(8));
  const weeks = Math.ceil((startDow + daysIn) / 7);
  const dows = rotateDow(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']).map((d) => `<div class="cal-dow">${d}</div>`).join('');
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(addDays(first, -startDow), i);
    if (d.slice(0, 7) !== ym) { cells += '<div class="cal-cell out" aria-hidden="true"></div>'; continue; }
    const all = eventsOnDay(list, d);
    const evs = all.filter((e) => onGrid(e, d)).sort(byDayFor(d)).sort((a, b) => (b.kind === 'deadline') - (a.kind === 'deadline')); // deadlines first: they need action, so they must not hide under "+N more"; long runs only on their first and last day
    const lay = layerOn(d);
    const lk = lay.find((x) => x.kind !== 'note')?.kind;
    const cls = ['cal-cell', d === today ? 'today' : '', d < today ? 'past' : '', d === state.calDay ? 'selected' : '', lk ? `lay-${lk}` : ''].join(' ');
    const shown = evs.length > MAX_BLOCKS ? evs.slice(0, MAX_BLOCKS - 1) : evs;
    const blocks = shown.map((e) => `<span class="pill ${e.status} ${runClass(e, d)}" role="button" data-event="${esc(evId(e))}" style="--c:${esc(topicOf(e).color)}" title="${esc(e.title)}">${ticon(topicOf(e))}${e.kind !== 'deadline' && rsvpOf(e, d) && rsvpOf(e, d) !== 'maybe' ? `<span class="rsvp-mark sm pill-mark rsvp-${rsvpOf(e, d)}" aria-label="${RSVP_MARK[rsvpOf(e, d)][1]}">${RSVP_MARK[rsvpOf(e, d)][0]}</span>` : ''}<span class="pt">${esc(e.title)}${longTag(e, d) ? `<span class="pt-tag"> · ${longTag(e, d).toLowerCase()}</span>` : ''}</span></span>`).join('');
    const more = evs.length > MAX_BLOCKS ? `<span class="more">+${evs.length - shown.length} more</span>` : '';
    const dots = evs.length ? `<span class="cal-dots">${evs.slice(0, 4).map((e) => ticon(topicOf(e))).join('')}</span>` : '';
    cells += `<div class="${cls}" data-day="${d}" role="button" tabindex="0" aria-label="${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}${all.length ? `, ${all.length} event${all.length > 1 ? 's' : ''}` : ''}">
      <span class="cal-num">${Number(d.slice(8))}</span>${lay.length ? `<span class="cal-lay" title="${esc(lay.map((x) => x.label).join(' · '))}">${esc(lay[0].label.replace(/: no school| \(Pro-D\)/, ''))}</span>` : ''}<span class="cal-evs" data-n="${shown.length}">${blocks}${more}</span>${dots}</div>`;
  }
  return `<section class="cal-page" data-ym="${ym}" aria-label="${esc(monthName(ym))}">
    <div class="cal-dows">${dows}</div><div class="cal-grid" style="--rows:${weeks}">${cells}</div></section>`;
}

/** One compact line for a long-running event: its icon, title and how long it runs. */
const ongoingRow = (e) => `<button class="chg-row ongoing-row" data-event="${esc(evId(e))}">${ticon(topicOf(e))}<span class="chg-text">${esc(e.title)}</span><span class="muted chg-when num">${e.start > today ? esc(dateRange(e)) : `until ${esc(shortDay(e.end))}`}</span></button>`;
/** The long-running events of a month or week, folded into one line until opened (they would otherwise fill the pane). */
function ongoingBlock(longs, title) {
  if (!longs.length) return '';
  const sorted = [...longs].sort((a, b) => a.end.localeCompare(b.end) || byDate(a, b));
  return `<details class="ongoing" data-ongoing${state.ongoingOpen ? ' open' : ''}><summary><span class="eyebrow">${esc(title)} · ${sorted.length}</span><span class="ongoing-hint">Events that run for more than a week</span></summary><div class="card-list">${sorted.map(ongoingRow).join('')}</div></details>`;
}

function sidePane(list, ym) {
  const tbd = list.filter((e) => !e.start && e.expectedMonth === ym).sort(byDate);
  const tray = `<section>
      <div class="section-head"><h2 class="eyebrow">Expected in ${esc(monthName(ym, false))} · date TBD</h2></div>
      <div class="card-list">${tbd.map((e) => row(e, { showRelative: false })).join('') || '<div class="tray-empty">Nothing waiting on an announcement this month.</div>'}</div>
    </section>`;
  const day = state.calDay || state.hoverDay;
  const detail = day && day.slice(0, 7) === ym ? `<div class="daycard">${dayCardHtml(day, 'pane', Boolean(state.calDay))}</div>` : '';
  const inMonth = list.filter((e) => e.start && e.start.slice(0, 7) <= ym && (e.end || e.start).slice(0, 7) >= ym);
  const monthEvs = inMonth.filter((e) => !isLong(e)).sort(byDate);
  const ongoing = ongoingBlock(inMonth.filter(isLong), `Ongoing in ${monthName(ym, false)}`);
  const agenda = `<section>
      <div class="section-head"><h2 class="eyebrow">Agenda · ${esc(monthName(ym, false))} · ${monthEvs.length}</h2></div>
      <div class="card-list">${monthEvs.map((e) => row(e)).join('') || '<div class="tray-empty">No dated events this month.</div>'}</div>
    </section>`;
  const foot = `<div class="side-foot">${($('.footer')?.innerHTML || '').replace(' id="updatedLine"', '')}<p class="legend-lay"><span class="lay-chip lay-holiday">Holiday</span> <span class="lay-chip lay-break">School break</span> <span class="lay-chip lay-pd">No school</span></p><p class="muted legend-src">${state.layerLive ? 'School days come live from the school calendar.' : 'School days from a saved copy of the school calendar.'}</p><p class="muted">Scroll the calendar to move between months. Hover a day to preview it; click to keep it open.</p></div>`;
  return detail + ongoing + agenda + tray + foot;
}

const calSide = (list) => sidePane(list, state.calMonth);
const yearSide = (list) => sidePane(list, (state.calDay || state.hoverDay)?.slice(0, 7) || state.yearMonth);

function renderCalendar(list) {
  const months = calMonths();
  if (!months.includes(state.calMonth)) state.calMonth = months[0];
  const i = months.indexOf(state.calMonth);
  return `<div class="cal-layout"><div class="cal-main"><div class="cal-head">
      <h3 id="calTitle">${esc(monthName(state.calMonth))}</h3>
      <div class="cal-nav">
        <button class="btn icon-btn" data-cal="-1" aria-label="Previous month" ${i === 0 ? 'disabled' : ''}>${ICON.left}</button>
        <button class="btn btn-sm" data-cal="0">Today</button>
        <button class="btn btn-sm print-btn" data-print title="Print this month on one page" aria-label="Print this month">${ICON.print}<span class="print-lbl">Print</span></button>
        <button class="btn icon-btn" data-cal="1" aria-label="Next month" ${i === months.length - 1 ? 'disabled' : ''}>${ICON.right}</button>
      </div>
    </div>
    <div class="cal-scroller" id="calScroller" tabindex="0" aria-label="Months, scroll to move between them">${months.map((ym) => monthPage(list, ym)).join('')}</div>
    </div>
    <aside class="cal-side" id="calSide" aria-label="Agenda and day details">${calSide(list)}</aside></div>`;
}

/** Give each event block as many title lines as fit, so long titles end with an ellipsis instead of being cut mid-line. */
function fitPills() {
  const compact = document.documentElement.dataset.density === 'compact'; // Compact packs more events into each day
  const MIN = compact ? 15 : 20; // smallest comfortable block height (one line of text)
  const GAP = compact ? 1 : 3;
  const MORE = compact ? 13 : 16;
  document.querySelectorAll('.cal-evs').forEach((box) => {
    // undo a previous fit (resize)
    box.querySelectorAll('.pill').forEach((p) => { p.style.display = ''; });
    box.querySelectorAll('.more.gen').forEach((m) => m.remove());
    const pills = [...box.querySelectorAll('.pill')];
    if (!pills.length) return;
    const existing = box.querySelector('.more');
    const extra = existing ? Number((existing.textContent.match(/\d+/) || [0])[0]) : 0;
    const H = box.clientHeight;
    const fitsAll = pills.length * MIN + (pills.length - 1) * GAP + (existing ? MORE + GAP : 0) <= H;
    if (!fitsAll) {
      const keep = Math.max(1, Math.floor((H - MORE) / (MIN + GAP)));
      const hidden = pills.length - keep;
      if (hidden > 0) {
        pills.slice(keep).forEach((p) => { p.style.display = 'none'; });
        if (existing) existing.remove();
        const m = document.createElement('span');
        m.className = 'more gen';
        m.textContent = `+${hidden + extra} more`;
        box.appendChild(m);
      }
    }
  });
  const pills = [...document.querySelectorAll('.cal-evs .pill')].filter((p) => p.style.display !== 'none');
  const heights = pills.map((p) => p.clientHeight); // read everything first, then write (one layout pass)
  pills.forEach((p, i) => {
    const t = p.querySelector('.pt');
    if (!t) return;
    const tiny = heights[i] < 28; // crowded cell: tighten the padding so one line still fits
    p.style.padding = tiny ? '2px 6px' : '';
    t.style.webkitLineClamp = String(Math.max(1, Math.floor((heights[i] - (tiny ? 4 : 10)) / (compact ? 13 : 15))));
  });
}

/** Phone layout: automatic below 720px wide, or forced from Options. */
const isMobile = () => document.documentElement.classList.contains('mobile');
function detectMobile() {
  const on = prefs.layout === 'phone' || (prefs.layout !== 'desktop' && window.matchMedia('(max-width: 720px)').matches);
  const was = isMobile();
  document.documentElement.classList.toggle('mobile', on);
  return on !== was;
}
const reduceMotion = () => prefs.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Called after the month view is drawn: jump to the current month and follow the scroll. */
function initCalendar() {
  const sc = $('#calScroller');
  if (!sc) return;
  const months = calMonths();
  sc.scrollTop = months.indexOf(state.calMonth) * sc.clientHeight;
  fitPills();
  const cellOf = (el) => el?.closest?.('.cal-cell[data-day]');
  sc.addEventListener('mouseover', (ev) => { const c = cellOf(ev.target); if (c) setHoverDay(c.dataset.day); });
  sc.addEventListener('mouseleave', clearHoverSoon);
  let t0 = null; // swipe left/right on a phone to change month
  sc.addEventListener('touchstart', (ev) => { t0 = ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
  sc.addEventListener('touchend', (ev) => {
    if (!t0) return;
    const dx = ev.changedTouches[0].clientX - t0.x;
    const dy = ev.changedTouches[0].clientY - t0.y;
    t0 = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const months = calMonths();
    scrollToMonth(months[Math.max(0, Math.min(months.length - 1, months.indexOf(state.calMonth) + (dx < 0 ? 1 : -1)))]);
  }, { passive: true });
  sc.addEventListener('focusin', (ev) => { const c = cellOf(ev.target); if (c) setHoverDay(c.dataset.day); });
  sc.addEventListener('focusout', clearHoverSoon);
  const side = $('#calSide');
  side?.addEventListener('mouseenter', () => clearTimeout(hoverClear)); // let the pointer travel into the pane
  side?.addEventListener('mouseleave', clearHoverSoon);
  let raf = 0;
  sc.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const idx = Math.max(0, Math.min(months.length - 1, Math.round(sc.scrollTop / sc.clientHeight)));
      if (months[idx] === state.calMonth) return;
      state.calMonth = months[idx];
      if (state.calDay && state.calDay.slice(0, 7) !== state.calMonth) state.calDay = null;
      syncCalendar();
      syncUrl();
    });
  }, { passive: true });
}

let hoverClear = null;
let lastPointerDay = null; // the day the mouse is over, so the preview returns after unpinning
document.addEventListener('mouseover', (ev) => { lastPointerDay = ev.target.closest?.('[data-day], [data-yday]')?.dataset.day || ev.target.closest?.('[data-yday]')?.dataset.yday || null; });
function updateSide() {
  const side = $('#calSide');
  if (side) side.innerHTML = state.view === 'year' ? yearSide(withDeadlines(filtered())) : state.view === 'week' ? weekSide(withDeadlines(filtered())) : calSide(withDeadlines(filtered()));
}
/** Hovering a day previews it in the side pane (unless a day is pinned). */
function setHoverDay(d) {
  clearTimeout(hoverClear);
  if (state.calDay || state.hoverDay === d) return;
  state.hoverDay = d;
  updateSide();
}
function clearHoverSoon() {
  clearTimeout(hoverClear);
  hoverClear = setTimeout(() => { if (state.hoverDay) { state.hoverDay = null; updateSide(); } }, 260);
}

/** Update the title, arrows, selected day and the side pane without redrawing the months. */
function syncCalendar() {
  const months = calMonths();
  const i = months.indexOf(state.calMonth);
  const title = $('#calTitle');
  if (title) {
    title.textContent = monthName(state.calMonth);
    title.classList.remove('swap');
    void title.offsetWidth; // restart the little slide-in
    title.classList.add('swap');
  }
  const prev = $('[data-cal="-1"]');
  const next = $('[data-cal="1"]');
  if (prev) prev.disabled = i === 0;
  if (next) next.disabled = i === months.length - 1;
  document.querySelectorAll('.cal-cell.selected').forEach((c) => c.classList.remove('selected'));
  if (state.calDay) $(`.cal-cell[data-day="${state.calDay}"]`)?.classList.add('selected');
  if (state.hoverDay && state.hoverDay.slice(0, 7) !== state.calMonth) state.hoverDay = null;
  updateSide();
}

function scrollToMonth(ym, smooth = true) {
  const sc = $('#calScroller');
  if (!sc) return;
  const idx = calMonths().indexOf(ym);
  if (idx < 0) return;
  sc.scrollTo({ top: idx * sc.clientHeight, behavior: smooth && !reduceMotion() ? 'smooth' : 'auto' });
}

// ---------------------------------------------------------------- year
// Twelve small months for the next 12 months on the left, the side pane on the right. A day with events is
// shaded in the topic colour; hover a day to preview it in the pane, click to pin it, click a month title to open it.
function renderYear(list) {
  const start = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => monthShift(start, i));
  const dows = rotateDow(['S', 'M', 'T', 'W', 'T', 'F', 'S']).map((d) => `<span class="y-dow" aria-hidden="true">${d}</span>`).join('');
  const cards = months.map((ym) => {
    const first = `${ym}-01`;
    const lead = dowIndex(first);
    const days = Number(addDays(`${monthShift(ym, 1)}-01`, -1).slice(8));
    let cells = '<span></span>'.repeat(lead);
    for (let n = 1; n <= days; n++) {
      const d = `${ym}-${String(n).padStart(2, '0')}`;
      const allY = eventsOnDay(list, d);
      const evs = allY.filter((e) => onGrid(e, d)); // long runs do not shade every day, so the days with one-off events stand out
      const ylay = layerOn(d);
      const ylk = ylay.find((x) => x.kind !== 'note')?.kind;
      const cls = ['y-day', d === today ? 'today' : '', d < today ? 'past' : '', d === state.calDay ? 'selected' : '', ylk ? `lay-${ylk}` : ''].join(' ');
      if (!evs.length && allY.length) { cells += `<button type="button" class="${cls} quiet" data-yday="${d}" aria-label="${esc(fmt(d, { month: 'long', day: 'numeric' }))}: ${allY.length} ongoing event${allY.length > 1 ? 's' : ''}">${n}</button>`; continue; }
      if (!evs.length) { cells += `<span class="${cls}"${ylay.length ? ` title="${esc(ylay.map((x) => x.label).join(' · '))}"` : ''}>${n}</span>`; continue; }
      const colors = [...new Set(evs.map((e) => topicOf(e).color))].slice(0, 3);
      const bg = colors.length === 1
        ? `background:color-mix(in srgb, ${esc(colors[0])} 24%, transparent);`
        : `background:linear-gradient(135deg, ${colors.map((c, i) => `color-mix(in srgb, ${esc(c)} 34%, transparent) ${Math.round((i / colors.length) * 100)}% ${Math.round(((i + 1) / colors.length) * 100)}%`).join(', ')});`;
      cells += `<button type="button" class="${cls} has" data-yday="${d}" style="${bg}--c:${esc(colors[0])}" aria-label="${esc(fmt(d, { month: 'long', day: 'numeric' }))}: ${evs.length} event${evs.length > 1 ? 's' : ''}">${n}</button>`;
    }
    const dated = list.filter((e) => e.start && e.start.slice(0, 7) <= ym && (e.end || e.start).slice(0, 7) >= ym).length;
    const tbd = list.filter((e) => !e.start && e.expectedMonth === ym).length;
    const label = ym.slice(0, 4) === today.slice(0, 4) ? monthName(ym, false) : monthName(ym);
    return `<section class="y-month" data-ym="${ym}">
      <button type="button" class="y-head" data-ymonth="${ym}"><strong>${esc(label)}</strong>
        <span class="muted">${dated ? `${dated}` : ''}${tbd ? `${dated ? ' · ' : ''}${tbd} TBD` : ''}</span></button>
      <div class="y-grid">${dows}${cells}</div>
    </section>`;
  }).join('');
  return `<div class="cal-layout"><div class="cal-main"><div class="y-wrap">${cards}</div></div>
    <aside class="cal-side" id="calSide" aria-label="Agenda and day details">${yearSide(list)}</aside></div>`;
}

function initYear() {
  const wrap = $('.y-wrap');
  if (!wrap) return;
  const dayOf = (el) => el?.closest?.('[data-yday]');
  const hover = (el) => {
    const d = dayOf(el);
    if (d) {
      state.yearMonth = d.dataset.yday.slice(0, 7);
      setHoverDay(d.dataset.yday);
      return;
    }
    const m = el?.closest?.('.y-month');
    if (m && !state.calDay && !state.hoverDay && state.yearMonth !== m.dataset.ym) { state.yearMonth = m.dataset.ym; updateSide(); }
  };
  wrap.addEventListener('mouseover', (ev) => hover(ev.target));
  wrap.addEventListener('focusin', (ev) => hover(ev.target));
  wrap.addEventListener('mouseleave', clearHoverSoon);
  wrap.addEventListener('focusout', clearHoverSoon);
  const side = $('#calSide');
  side?.addEventListener('mouseenter', () => clearTimeout(hoverClear));
  side?.addEventListener('mouseleave', clearHoverSoon);
}

/** Update the highlighted day and the side pane in the year view. */
function syncYear() {
  document.querySelectorAll('.y-day.selected').forEach((c) => c.classList.remove('selected'));
  if (state.calDay) $(`.y-day[data-yday="${state.calDay}"]`)?.classList.add('selected');
  updateSide();
}
const syncPane = () => (state.view === 'year' ? syncYear() : state.view === 'week' ? syncWeek() : syncCalendar());

// ---------------------------------------------------------------- drawer
let lastFocus = null;
function openEvent(id, { fromUrl = false } = {}) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  if (fromUrl) state.drawerDay = null;
  lastFocus = document.activeElement;
  const t = topicOf(e);
  const lt = localTime(e);
  const rel = relative(e);
  const src = safeUrl(e.sourceUrl);
  let host = '';
  try { host = src ? new URL(src).hostname.replace(/^www\./, '') : ''; } catch { /* */ }

  let callout = '';
  if (e.status === 'tentative') callout = `<div class="callout tentative"><strong>Tentative date</strong>${esc(e.windowLabel || 'Reported, but not yet officially confirmed.')}</div>`;
  if (e.status === 'tbd') callout = `<div class="callout tbd"><strong>Date not announced yet</strong>${esc(e.windowLabel || (e.expectedMonth ? `Expected around ${monthName(e.expectedMonth)}.` : 'Expected within the next 12 months.'))}${e.expectedBasis ? `<br><span class="muted">Basis: ${esc(e.expectedBasis)}. Not an official announcement.</span>` : '<br><span class="muted">Estimate from past editions, not an official announcement.</span>'}</div>`;
  if (e.linkState === 'dead') callout += '<div class="callout tentative"><strong>Source link is broken</strong>The page this date came from no longer opens.</div>';

  const facts = [];
  const fam = [e.cost, e.ages, e.setting === 'both' ? 'Indoor and outdoor' : e.setting === 'outdoor' ? 'Outdoors' : e.setting === 'indoor' ? 'Indoors' : null].filter(Boolean);
  if (e.kids || fam.length) facts.push(`<div class="fact">${ICON.info}<div>${e.kids ? '<span class="badge badge-kids">Kids &amp; family</span> ' : ''}${esc(fam.join(' · '))}</div></div>`);
  if (e.watch) facts.push(`<div class="fact">${ICON.clock}<div>Watch: ${safeUrl(e.watch.url) ? `<a href="${esc(safeUrl(e.watch.url))}" target="_blank" rel="noopener noreferrer">${esc(e.watch.text)}</a>` : esc(e.watch.text)}</div></div>`);
  if (e.result) facts.push(`<div class="fact">${ICON.check}<div><strong>Result:</strong> ${safeUrl(e.result.url) ? `<a href="${esc(safeUrl(e.result.url))}" target="_blank" rel="noopener noreferrer">${esc(e.result.text)}</a>` : esc(e.result.text)}</div></div>`);
  const offDay = offSchool(e);
  if (offDay) facts.push(`<div class="fact">${ICON.info}<div><span class="lay-chip lay-${esc(offDay.kind)}">${esc(KIND_TEXT[offDay.kind])}</span> ${esc(offDay.label)}: no school that day.</div></div>`);
  facts.push(`<div class="fact">${ICON.pin}<div>${e.location ? esc(e.location) : '<span class="muted">Location TBD</span>'}</div></div>`);
  if (src) facts.push(`<div class="fact">${ICON.link}<div><a href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(e.sourceName || host)}</a><div class="label">${esc(host)}</div></div></div>`);
  if (e.previousStart) facts.push(`<div class="fact">${ICON.info}<div>Date changed — previously ${esc(fmt(e.previousStart, { month: 'short', day: 'numeric', year: 'numeric' }))}</div></div>`);

  const exportable = isExportable(e);
  const verified = e.personal ? 'Added by you.' : (e.verifiedAt ? `Verified against the source ${ago(e.verifiedAt)}.` : '');
  if (e.derived) facts.push(`<div class="fact">${ICON.info}<div><span class="badge badge-derived">derived</span> The headline day was worked out from the official dates; the source states the full event span.</div></div>`);
  const deadlines = (e.related || []).map((r) => `<li><strong>${esc(r.label)}</strong> · ${r.date ? esc(fmt(r.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })) : esc(r.when)}${safeUrl(r.sourceUrl) ? ` · <a href="${esc(safeUrl(r.sourceUrl))}" target="_blank" rel="noopener noreferrer">source</a>` : ''}</li>`).join('');
  const history = state.changes.filter((c) => c.eventId === e.id && c.type !== 'new-topic').slice(0, 5)
    .map((c) => `<li>${esc(ago(c.at))}: ${esc({ new: `added (${changeVal(c.to)})`, moved: `moved ${changeVal(c.from)} → ${changeVal(c.to)}`, status: `${changeVal(c.from)} → ${changeVal(c.to)}`, removed: 'removed' }[c.type] || c.type)}</li>`).join('');
  const siblings = state.events.filter((x) => x.topicId === e.topicId && x.id !== e.id && x.start && lastDayOf(x) >= today).sort(byDate).slice(0, 3)
    .map((x) => `<button class="chg-row" data-event="${esc(x.id)}"><span class="chg-text">${esc(x.title)}</span><span class="muted chg-when">${esc(dateRange(x))}</span></button>`).join('');

  const drawer = $('#drawer');
  drawer.innerHTML = `
    <div class="drawer-top">
      <span class="hero-topic">${ticon(t)}${esc(catLabel(t.name, e.sub))}</span>
      <button class="btn btn-ghost icon-btn" data-close aria-label="Close">${ICON.close}</button>
    </div>
    <h2 id="drawerTitle">${esc(e.title)}</h2>
    <div class="when"><span class="when-date">${ICON.cal}${esc(dateRange(e, { long: true }))}</span>${lt ? `<span class="when-time">${ICON.clock}${esc(lt.time)}</span>` : ''}</div>
    <div class="when-sub">${[lt?.atEvent, rel?.label, e.start && !lt ? 'Start time not listed' : null].filter(Boolean).map(esc).join(' · ')}</div>
    ${callout}
    <div class="rsvp" role="group" aria-label="Are you going?">${['going', 'maybe', 'no'].map((k) => `<button type="button" class="rsvp-btn rsvp-${k}" data-rsvp="${k}" data-rsvp-id="${esc(e.id)}" aria-pressed="${state.rsvp[e.id] === k}">${RSVP_MARK[k][0]} ${RSVP_MARK[k][1]}</button>`).join('')}</div>
    ${rsvpDaysNote(e)}
    ${e.series && seriesMembers(state.events, e).length ? `<p class="fine">Part of “${esc(e.series)}” (${seriesMembers(state.events, e).length} events). Going or Not going can be applied to all of them.</p>` : ''}
    <div class="facts">${facts.join('')}</div>
    ${e.notes ? `<p class="dr-notes">${esc(e.notes)}</p>` : ''}
    <div class="drawer-actions">
      ${src ? `<a class="btn btn-primary btn-block" href="${esc(src)}" target="_blank" rel="noopener noreferrer">${ICON.link} View source</a>` : ''}
      <div class="three${exportable ? '' : ' one'}">
        ${exportable ? `<a class="btn" href="${esc(googleCalendarUrl(e, catLabel(t.name, e.sub)))}" target="_blank" rel="noopener noreferrer">${ICON.cal} Google</a>
        <button class="btn" data-ics="${esc(e.id)}">${ICON.down} .ics file</button>` : ''}
        <button class="btn" data-copy-link="${esc(e.id)}">${ICON.link} Copy link</button>
      </div>
      ${exportable ? '' : '<p class="fine" style="margin:0">Calendar export becomes available once a date is announced.</p>'}
    </div>
    ${deadlines ? `<h3 class="eyebrow dr-h">Registration &amp; deadlines</h3><ul class="dr-list">${deadlines}</ul>`
      : (attendTopic(e.topicId) ? '<h3 class="eyebrow dr-h">Registration &amp; deadlines</h3><p class="fine" style="margin:0">Nothing found yet. The next update looks for registration, early-bird and ticket dates.</p>' : '')}
    ${verified ? `<p class="fine">${esc(verified)}</p>` : ''}
    ${history ? `<h3 class="eyebrow dr-h">History</h3><ul class="dr-list">${history}</ul>` : ''}
    ${siblings ? `<h3 class="eyebrow dr-h">Next in ${esc(t.name)}</h3><div class="card-list">${siblings}</div>` : ''}`;
  drawer.dataset.eventId = e.id;
  drawer.hidden = false;
  $('#scrim').hidden = false;
  document.body.style.overflow = 'hidden';
  $('[data-close]', drawer).focus();
  if (!fromUrl) syncUrl(true);
}

function closeDrawer() {
  if ($('#drawer').hidden) return;
  delete $('#drawer').dataset.eventId;
  $('#drawer').hidden = true;
  $('#scrim').hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus?.();
  syncUrl();
}

function downloadICS(events, filename) {
  const byId = Object.fromEntries(state.topics.map((t) => [t.id, t]));
  const blob = new Blob([buildICS(events, byId)], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

// ---------------------------------------------------------------- modal helpers
function openModal(html, { wide = false } = {}) {
  const m = $('#modal');
  m.className = `modal${wide ? ' wide' : ''}`;
  m.innerHTML = html;
  if (!m.open) m.showModal();
  return m;
}
const closeModal = () => { const m = $('#modal'); if (m.open) m.close(); };

function toast(msg, ms = 3200, undo = null) {
  const t = $('#toast');
  t.textContent = msg;
  if (undo) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-undo';
    b.textContent = 'Undo';
    b.addEventListener('click', () => { clearTimeout(toast.timer); t.hidden = true; undo(); });
    t.append(' ', b);
  }
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
}

/** Confirm a copy right where the person clicked: the button turns into "✓ Copied", then goes back. */
function copiedOn(btn, msg = 'Copied') {
  const sr = $('#sr');
  if (sr) sr.textContent = msg;
  if (!btn || btn.dataset.copiedBusy) return;
  btn.dataset.copiedBusy = '1';
  const old = btn.innerHTML;
  btn.style.minWidth = `${btn.offsetWidth}px`; // keep the button from changing size
  btn.classList.add('is-copied');
  btn.innerHTML = `<span class="copied-ic" aria-hidden="true">${ICON.check}</span> Copied`;
  setTimeout(() => {
    btn.innerHTML = old;
    btn.classList.remove('is-copied');
    btn.style.minWidth = '';
    delete btn.dataset.copiedBusy;
  }, 1700);
}

// ---------------------------------------------------------------- subscribe
function openSubscribe() {
  const https = `${location.origin}/calendar.ics`;
  const webcal = https.replace(/^https?:/, 'webcal:');
  const google = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
  const list = filtered().filter(isExportable);
  openModal(`<div class="modal-inner">
    <h2>Add to your calendar</h2>
    <p>Subscribe once and new or changed dates appear automatically. Includes confirmed and tentative dates; events still waiting on an announcement are added once a date exists.</p>
    <div class="drawer-actions">
      <a class="btn btn-primary btn-block" href="${esc(google)}" target="_blank" rel="noopener noreferrer">Subscribe in Google Calendar</a>
      <a class="btn btn-block" href="${esc(webcal)}">Subscribe in Apple Calendar / Outlook</a>
    </div>
    <div class="field" style="margin-top:18px">
      <label for="feedUrl">Or copy the feed address <span class="hint">— paste into any calendar app's "subscribe by URL"</span></label>
      <div class="copy-row"><input class="input" id="feedUrl" readonly value="${esc(https)}"><button class="btn" data-copy>Copy</button></div>
    </div>
    <details class="feeds"><summary>Just some categories</summary>
      ${enabledTopics().filter((t) => !t.manual).map((t) => { const u = `${location.origin}/calendar-${t.id}.ics`; return `<div class="feed-row">${ticon(t)}<span>${esc(t.name)}</span><a class="btn btn-sm" href="${esc(`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(u.replace(/^https?:/, 'webcal:'))}`)}" target="_blank" rel="noopener noreferrer">Google</a><a class="btn btn-sm" href="${esc(u.replace(/^https?:/, 'webcal:'))}">Apple / Outlook</a><button class="btn btn-sm" data-copy-text="${esc(u)}">Copy</button></div>`; }).join('')}
    </details>
    <p class="fine" style="margin-top:4px">${mineCount() ? `<button class="btn btn-sm" data-download-mine>${ICON.down} My ${mineCount()} event${mineCount() === 1 ? '' : 's'} (.ics)</button> ` : ''}One-off download: <button class="btn btn-sm" data-download-filtered>${ICON.down} ${list.length} event${list.length === 1 ? '' : 's'} currently shown (.ics)</button></p>
  </div>
  <div class="modal-foot"><button class="btn" data-modal-close>Done</button></div>`);
}

// ---------------------------------------------------------------- print
/** One-page printable month (a fridge calendar): events, deadlines, school days off, what you marked Going. */
function printMonth(ym) {
  const list = withDeadlines(filtered());
  const first = `${ym}-01`;
  const startDow = dowIndex(first);
  const daysIn = Number(addDays(`${monthShift(ym, 1)}-01`, -1).slice(8));
  const weeks = Math.ceil((startDow + daysIn) / 7);
  const dows = rotateDow(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']).map((d) => `<div class="ps-dow">${d}</div>`).join('');
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(addDays(first, -startDow), i);
    if (d.slice(0, 7) !== ym) { cells += '<div class="ps-cell ps-out"></div>'; continue; }
    const lay = layerOn(d);
    const lk = lay.find((x) => x.kind !== 'note')?.kind;
    const evs = gridEventsOnDay(list, d).sort(byDayFor(d)); // long runs only on their first and last day, as on screen
    const items = evs.slice(0, 5).map((e) => {
      const t = e.start === d ? localTime(e) : null;
      const mark = rsvpOf(e) === 'going' ? '✓ ' : rsvpOf(e) === 'maybe' ? '? ' : '';
      return `<div class="ps-ev${e.kind === 'deadline' ? ' ps-dl' : ''}">${mark}${longTag(e, d) ? `${longTag(e, d)}: ` : ''}${t ? `<b>${esc(t.short)}</b> ` : ''}${esc(e.title)}</div>`;
    }).join('');
    cells += `<div class="ps-cell${lk ? ` ps-${lk}` : ''}"><div class="ps-num">${Number(d.slice(8))}</div>${lay.map((x) => `<div class="ps-lay">${esc(x.label)}</div>`).join('')}${items}${evs.length > 5 ? `<div class="ps-more">+${evs.length - 5} more</div>` : ''}</div>`;
  }
  const longsP = list.filter((e) => isLong(e) && e.start.slice(0, 7) <= ym && e.end.slice(0, 7) >= ym).sort((a, b) => a.end.localeCompare(b.end));
  let sheet = document.getElementById('printSheet');
  if (!sheet) { sheet = document.createElement('div'); sheet.id = 'printSheet'; document.body.appendChild(sheet); }
  sheet.innerHTML = `<div class="ps-head"><h1>${esc(monthName(ym))}</h1><span>Horizon · printed ${esc(fmt(today, { month: 'short', day: 'numeric', year: 'numeric' }))}</span></div>
    <div class="ps-grid">${dows}${cells}</div>
    <div class="ps-foot"><span class="ps-key ps-holiday">Holiday</span> <span class="ps-key ps-break">School break</span> <span class="ps-key ps-pd">No school</span> · ✓ going · ? maybe · dashed = registration deadline</div>
    ${longsP.length ? `<div class="ps-foot ps-long"><b>Running all month or longer:</b> ${longsP.map((e) => `${esc(e.title)} (${esc(dateRange(e))})`).join(' · ')}</div>` : ''}`;
  sheet.style.setProperty('--ps-rows', String(weeks));
  window.print();
}

// ---------------------------------------------------------------- categories & skills guide
function openCategories() {
  const topics = state.topics.map((t) => {
    const f = freshness(t);
    const n = state.events.filter((e) => e.topicId === t.id && (!e.start || lastDayOf(e) >= today)).length;
    const status = [t.enabled === false ? 'Hidden' : null, t.manual ? 'Personal (never researched)' : null, t.attend ? 'You attend: registration deadlines tracked' : null].filter(Boolean).join(' · ');
    return `<article class="guide-card" style="--c:${esc(t.color)}">
      <h3>${ticon(t)}${esc(t.name)}${status ? ` <span class="badge badge-tbd">${esc(status)}</span>` : ''}</h3>
      <p class="guide-meta">${n} event${n === 1 ? '' : 's'} · ${f.at ? `last checked ${esc(ago(f.at))}` : 'not checked yet'} · id <code>${esc(t.id)}</code></p>
      <p><strong>Counts as a key event:</strong> ${esc(t.rules)}</p>
      ${t.ignore ? `<p><strong>Ignored:</strong> ${esc(t.ignore)}</p>` : ''}
    </article>`;
  }).join('');
  openModal(`<div class="modal-inner guide">
    <h2>Categories · ${state.topics.length}</h2>
    <p class="fine">These are the exact definitions Claude uses when it searches. To change one, run <code>/horizon-topic edit &lt;name&gt;: …</code> in Claude Code.</p>
    ${topics}
  </div>
  <div class="modal-foot"><button class="btn" data-modal-close>Done</button></div>`, { wide: true });
}

function openSkills() {
  const skills = SKILLS.map((k) => `<article class="guide-card">
      <h3><code>${esc(k.command)}</code></h3>
      <p>${esc(k.summary)}</p>
      <p><strong>When to use it:</strong> ${esc(k.when)}</p>
      <p><strong>Examples:</strong></p><ul>${k.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
      <p><strong>What it does:</strong> ${esc(k.does)}</p>
    </article>`).join('');
  openModal(`<div class="modal-inner guide">
    <h2>Skills · what to run, and when</h2>
    <p class="fine">Every skill that changes data ends by publishing, so the site updates by itself a minute later. Type the command in Claude Code.</p>${skills}
    <h2 class="eyebrow dr-h">Scheduled Claude tasks</h2>
    ${state.schedules.length ? state.schedules.map((k) => `<article class="guide-card"><h3>${esc(k.name)} <span class="badge ${k.enabled ? 'badge-new' : 'badge-tbd'}">${k.enabled ? 'On' : 'Off'}</span></h3>
      <p><strong>Runs:</strong> ${esc(k.schedule)}</p>${k.command ? `<p><strong>Does:</strong> <code>${esc(k.command)}</code></p>` : ''}<p>${esc(k.what || '')}</p></article>`).join('')
      : '<p class="fine">None. Horizon only updates when you run a skill yourself; nothing runs on a timer. A weekly <code>/horizon-update soon</code> could be scheduled once you have seen how much of your plan one run uses.</p>'}
    <p class="fine">Rules every skill follows: only major events, headline days only, a date is Confirmed only after the official page was opened and read, unannounced dates stay TBD.</p>
  </div>
  <div class="modal-foot"><button class="btn" data-modal-close>Done</button></div>`, { wide: true });
}

// ---------------------------------------------------------------- day details
function dayCardHtml(d, mode = 'pop', pinned = false) {
  const evs = eventsOnDay(withDeadlines(filtered()), d).sort(byDayFor(d)).sort((a, b) => isLong(a) - isLong(b)); // long runs go last, under "Ongoing"
  const pane = mode === 'pane';
  const firstLong = evs.findIndex(isLong);
  if (!evs.length && !pane) return null;
  const colors = [...new Set(evs.map((e) => topicOf(e).color))];
  const max = pane ? 60 : 6; // the side pane lists a whole day (it scrolls), so Not going events at the bottom are still there
  const rows = evs.slice(0, max).map((e) => {
    const t = topicOf(e);
    const days = e.end && e.end !== e.start ? daysBetween(e.start, e.end) + 1 : 1;
    const dayOf = isLong(e) ? (d === e.start ? `First day · until ${shortDay(e.end)}` : d === e.end ? 'Last day' : `Until ${shortDay(e.end)}`)
      : days > 1 ? `Day ${daysBetween(e.start, d) + 1} of ${days}` : null;
    const lt = e.start === d ? localTime(e) : null; // a time applies to the first day
    const meta = [catLabel(t.name, e.sub), lt ? lt.time : null, e.location, dayOf].filter(Boolean).map(esc).join(' · ');
    const note = e.status !== 'confirmed' && e.windowLabel ? `<span class="dp-note">${esc(e.windowLabel)}</span>` : '';
    const attrs = pane ? ` data-event="${esc(evId(e))}" role="button" tabindex="0"` : '';
    const eff = e.kind !== 'deadline' ? rsvpOf(e, d) : null;
    const btn = (k) => `<button type="button" class="dp-rb dp-rb-${k}" data-day-rsvp="${k}" data-rsvp-id="${esc(e.id)}" data-rsvp-day="${d}" aria-pressed="${eff === k}" title="${RSVP_MARK[k][1]}" aria-label="${RSVP_MARK[k][1]}: ${esc(e.title)}"><span class="dp-rb-ic" aria-hidden="true">${RSVP_MARK[k][0]}</span><span class="dp-rb-lbl" aria-hidden="true">${RSVP_MARK[k][1]}</span></button>`;
    const left = pane && e.kind !== 'deadline' ? `<span class="dp-rsvp">${btn('going')}${btn('no')}</span>`
      : eff ? `<span class="rsvp-mark sm rsvp-${eff}" title="${RSVP_MARK[eff][1]}" aria-label="${RSVP_MARK[eff][1]}">${RSVP_MARK[eff][0]}</span>` : '';
    const sub = firstLong > 0 && e === evs[firstLong] ? '<div class="dp-sub">Ongoing · runs longer than a week</div>' : '';
    return `${sub}<div class="dp-row ${dayState(e) ? `is-${dayState(e)}` : ''} ${runClass(e, d)}"${attrs}${pane ? ` data-day-of="${d}"` : ''} style="--c:${esc(t.color)}">
      <span class="dp-left"><span class="dp-ic">${iconSvg(t.icon)}</span>${left}</span>
      <span class="dp-main"><span class="dp-title">${esc(e.title)}</span><span class="dp-meta">${meta}</span>${note}<span class="dp-tags">${statusBadge(e)}</span></span>
    </div>`;
  }).join('');
  const more = evs.length > max ? `<div class="dp-more">+${evs.length - max} more</div>` : '';
  const mineToday = evs.filter((x) => isMine(evId(x)) && x.kind !== 'deadline');
  const clashHtml = mineToday.length > 1 ? `<div class="dp-lay dp-clash">${ICON.warn}<span>Clash: you marked ${mineToday.map((x) => esc(x.title)).join(' and ')}</span></div>` : '';
  const dayLay = layerOn(d);
  const layHtml = dayLay.length ? `<div class="dp-lay">${dayLay.map((x) => `<span class="lay-chip lay-${esc(x.kind)}">${esc(KIND_TEXT[x.kind] || '')}</span> ${esc(x.label)}`).join('<br>')}</div>` : '';
  const bar = colors.length ? (colors.length === 1 ? esc(colors[0]) : `linear-gradient(90deg, ${colors.map(esc).join(', ')})`) : 'var(--border-strong)';
  const foot = !pane ? '<div class="dp-foot">Click for details</div>'
    : pinned ? `<div class="dp-foot dp-pinned"><span>${isMobile() ? 'Pinned. Tap the day again to release.' : 'Pinned. Click the day again, or press Esc, to release.'}</span><button type="button" class="btn btn-sm" data-unpin>Unpin</button></div>`
      : `<div class="dp-foot">${isMobile() ? 'Tap the day to keep this open.' : 'Click the day to keep this open.'}</div>`;
  return `<div class="dp-bar" style="background:${bar}"></div>
    <div class="dp-head"><strong>${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}</strong>
      <span>${evs.length ? `${evs.length} event${evs.length > 1 ? 's' : ''}` : 'No events'}</span></div>
    ${layHtml}${clashHtml}
    ${evs.length ? `<div class="dp-list">${rows}${more}</div>` : '<div class="dp-empty">Nothing scheduled this day.</div>'}
    ${foot}`;
}

// ---------------------------------------------------------------- events
function setView(v) {
  state.view = v;
  store.set('view', v);
  render();
  syncUrl(true);
}

/** Tell screen readers which day was pinned (the side pane updates silently). */
function announceDay() {
  const d = state.calDay;
  const n = d ? eventsOnDay(withDeadlines(filtered()), d).length : 0;
  const sr = $('#sr');
  if (sr) sr.textContent = d ? `${fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })} pinned: ${n} event${n === 1 ? '' : 's'}.` : 'Day released.';
}


// ---------------------------------------------------------------- reorder categories
// Drag a category button to a new place. Mouse: drag straight away. Touch: press and hold briefly, then drag.
// Keyboard: focus a category and press Alt + Left or Alt + Right.
function saveTopicOrder(visibleIds) {
  const rest = state.topics.map((t) => t.id).filter((id) => !visibleIds.includes(id)); // hidden categories keep their place after the shown ones
  state.topicOrder = [...visibleIds, ...rest];
  store.set('topicOrder', state.topicOrder);
}
(function initChipDrag() {
  const host = $('#chips');
  if (!host) return;
  let drag = null;
  let swallowClick = false;
  const chipsOnly = () => [...host.querySelectorAll('.chip[data-topic]')].filter((c) => c.dataset.topic);
  const begin = () => {
    if (!drag || drag.active) return;
    drag.active = true;
    drag.chip.classList.add('dragging');
    host.classList.add('reordering');
    try { host.setPointerCapture(drag.pid); } catch { /* the pointer is already gone */ }
    if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* not supported */ }
  };
  const finish = (commit) => {
    if (!drag) return;
    clearTimeout(drag.timer);
    const was = drag.active;
    if (was) {
      drag.chip.classList.remove('dragging');
      host.classList.remove('reordering');
      try { host.releasePointerCapture(drag.pid); } catch { /* ignore */ }
      if (commit) { saveTopicOrder(chipsOnly().map((c) => c.dataset.topic)); swallowClick = true; setTimeout(() => { swallowClick = false; }, 350); }
    }
    drag = null;
    if (was) render();
  };
  host.addEventListener('pointerdown', (ev) => {
    const chip = ev.target.closest('.chip[data-topic]');
    if (!chip || !chip.dataset.topic || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    drag = { chip, pid: ev.pointerId, x0: ev.clientX, y0: ev.clientY, active: false, touch: ev.pointerType !== 'mouse', timer: null };
    if (drag.touch) drag.timer = setTimeout(begin, 380);
  });
  host.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.pid) return;
    if (!drag.active) {
      const moved = Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0);
      if (drag.touch) { if (moved > 8) { clearTimeout(drag.timer); drag = null; } return; } // the person is scrolling, not dragging
      if (moved > 5) begin(); else return;
    }
    const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.chip[data-topic]');
    if (over && over !== drag.chip && over.dataset.topic) {
      const r = over.getBoundingClientRect();
      const before = ev.clientY < r.top || (ev.clientY <= r.bottom && ev.clientX < r.left + r.width / 2);
      const all = chipsOnly();
      const from = new Map(all.map((c) => [c, c.getBoundingClientRect()]));
      over.parentNode.insertBefore(drag.chip, before ? over : over.nextSibling);
      if (!reduceMotion()) { // the others slide out of the way instead of jumping
        for (const c of all) {
          const a = from.get(c); const b = c.getBoundingClientRect();
          const dx = a.left - b.left; const dy = a.top - b.top;
          if (dx || dy) c.animate({ translate: [`${dx}px ${dy}px`, '0 0'] }, { duration: 170, easing: 'cubic-bezier(.2,.7,.3,1)' });
        }
      }
    }
    const strip = host.querySelector('.chips-scroll');
    if (strip && strip.scrollWidth > strip.clientWidth) { // phone: keep the strip moving while the chip is near its edge
      const sr = strip.getBoundingClientRect();
      if (ev.clientX > sr.right - 36) strip.scrollLeft += 12; else if (ev.clientX < sr.left + 36) strip.scrollLeft -= 12;
    }
  });
  host.addEventListener('pointerup', (ev) => { if (drag && ev.pointerId === drag.pid) finish(true); });
  host.addEventListener('pointercancel', () => finish(false));
  host.addEventListener('touchmove', (ev) => { if (drag?.active) ev.preventDefault(); }, { passive: false });
  host.addEventListener('contextmenu', (ev) => { if (drag?.touch) ev.preventDefault(); }); // no menu after a long press
  host.addEventListener('dragstart', (ev) => ev.preventDefault());
  host.addEventListener('click', (ev) => { if (swallowClick) { ev.stopPropagation(); ev.preventDefault(); } }, true); // a drop is not a click
  host.addEventListener('keydown', (ev) => {
    const chip = ev.target.closest?.('.chip[data-topic]');
    if (!chip || !chip.dataset.topic || !ev.altKey || !['ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
    ev.preventDefault();
    const ids = chipsOnly().map((c) => c.dataset.topic);
    const i = ids.indexOf(chip.dataset.topic);
    const j = i + (ev.key === 'ArrowLeft' ? -1 : 1);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    saveTopicOrder(ids);
    render();
    host.querySelector(`.chip[data-topic="${chip.dataset.topic}"]`)?.focus();
  });
})();

document.addEventListener('click', async (ev) => {
  if (!optsPanel.hidden && !ev.target.closest('#optionsPanel') && !ev.target.closest('#optionsBtn')) { closeOptions(); return; } // an outside click only closes the panel
  const el = ev.target.closest('button, [data-event], [data-day], a, tr[data-event]');
  if (!el) return;
  if (el.id === 'optionsBtn') return optsPanel.hidden ? openOptions() : closeOptions();
  if (el.dataset.optsDone !== undefined) { closeOptions(); return $('#optionsBtn')?.focus(); }
  if (el.dataset.pref) return setPref(el.dataset.pref, el.dataset.val);
  if (el.dataset.prefReset !== undefined) {
    const before = { ...prefs };
    prefs = { ...PREF_DEFAULTS }; savePrefs(); renderOptions(); render();
    return toast('Settings reset to defaults.', 8000, () => {
      prefs = before; savePrefs();
      if (!optsPanel.hidden) renderOptions();
      render();
      toast('Settings restored.');
    });
  }

  if (el.dataset.openGuide !== undefined) { closeOptions(); return el.dataset.openGuide === 'skills' ? openSkills() : openCategories(); }
  if (el.dataset.resetOrder !== undefined) {
    const before = [...state.topicOrder];
    state.topicOrder = []; store.set('topicOrder', []); closeOptions(); render();
    return toast('Category order reset.', 8000, () => { state.topicOrder = before; store.set('topicOrder', before); render(); toast('Category order restored.'); });
  }
  if (el.dataset.syncOn !== undefined) return turnSyncOn(newSyncCode());
  if (el.dataset.syncJoin !== undefined) { const code = parseSyncCode($('#syncJoin')?.value); if (code) turnSyncOn(code); else { $('#syncJoin').value = ''; $('#syncJoin').placeholder = 'That is not a valid link or code'; } return; }
  if (el.dataset.syncOff !== undefined) { state.syncKey = null; store.set('syncKey', null); state.syncInfo = { status: 'off', at: null }; return renderOptions(); }
  if (el.dataset.syncCopy !== undefined) { try { await navigator.clipboard.writeText(`${location.origin}/#sync=${state.syncKey}`); copiedOn(el, 'Sync link copied.'); } catch { el.textContent = 'Select and copy'; } return; }
  if (el.dataset.view) return setView(el.dataset.view);
  if (el.dataset.week !== undefined) {
    const base = weekStartOf(today);
    const n = Number(el.dataset.week);
    if (weekWide()) {
      const weeks = weekList();
      const i = weeks.indexOf(state.weekStart);
      if (n === 0) { state.calDay = today; scrollToWeek(base); syncWeek(); syncUrl(); return; }
      return scrollToWeek(weeks[Math.max(0, Math.min(weeks.length - 1, i + n))]);
    }
    const next = n === 0 ? base : addDays(state.weekStart || base, n * 7);
    state.weekStart = next < addDays(base, -14) ? addDays(base, -14) : next > addDays(base, 7 * 52) ? addDays(base, 7 * 52) : next;
    render();
    return syncUrl(true);
  }
  if (el.dataset.topic && el.classList.contains('chg-row')) { state.selected = new Set([el.dataset.topic]); store.set('topics', [...state.selected]); state.view = 'dashboard'; return render(); }
  if (el.dataset.weekendToggle !== undefined) { state.familyWeekend = !state.familyWeekend; return render(); }
  if (el.dataset.print !== undefined) return printMonth(state.calMonth);
  if (el.dataset.mineToggle !== undefined) { state.onlyMine = !state.onlyMine; return render(); }
  if (el.dataset.rsvp) {
    const target = state.events.find((x) => x.id === el.dataset.rsvpId);
    if (target) await chooseRsvp(target, el.dataset.rsvp, state.drawerDay);
    return;
  }
  if (el.dataset.copyLink) {
    const url = `${location.origin}/#e=${encodeURIComponent(el.dataset.copyLink)}`;
    try { await navigator.clipboard.writeText(url); copiedOn(el, 'Link copied.'); } catch { toast(url, 6000); }
    return;
  }
  if (el.dataset.copyText) { try { await navigator.clipboard.writeText(el.dataset.copyText); copiedOn(el, 'Feed address copied.'); } catch { toast(el.dataset.copyText, 6000); } return; }
  if (el.dataset.downloadMine !== undefined) return downloadICS(state.events.filter((e) => isMine(e.id) && isExportable(e)), 'horizon-my-events.ics');
  if (el.dataset.topic !== undefined && el.classList.contains('chip')) {
    const id = el.dataset.topic;
    if (!id) state.selected.clear();
    else if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    store.set('topics', [...state.selected]);
    return render();
  }
  if (el.dataset.nowAll !== undefined) { state.nowAll = !state.nowAll; return render(); }
  if (el.dataset.retry !== undefined) return refreshData();
  if (el.dataset.cal !== undefined) {
    const n = Number(el.dataset.cal);
    const months = calMonths();
    const target = n === 0 ? months[0] : months[Math.max(0, Math.min(months.length - 1, months.indexOf(state.calMonth) + n))];
    if (n === 0) { state.calDay = today; syncCalendar(); }
    return scrollToMonth(target);
  }
  if (el.dataset.dayRsvp) { // the two buttons on a day panel card
    const target = state.events.find((x) => x.id === el.dataset.rsvpId);
    if (target) await chooseRsvp(target, el.dataset.dayRsvp, el.dataset.rsvpDay);
    return;
  }
  if (el.dataset.event) {
    ev.stopPropagation();
    state.drawerDay = el.closest('[data-day-of]')?.dataset.dayOf || el.closest('.cal-cell[data-day], .wk-col[data-day]')?.dataset.day || null; // the day it was opened from
    return openEvent(el.dataset.event);
  }
  if (el.dataset.yday) {
    const d = el.dataset.yday;
    state.calDay = state.calDay === d ? null : d;
    state.hoverDay = null;
    state.yearMonth = d.slice(0, 7);
    syncYear();
    syncUrl();
    announceDay();
    if (state.calDay && !isMobile() && !window.matchMedia('(min-width: 960px)').matches) $('#calSide')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (el.dataset.ymonth) {
    state.calMonth = el.dataset.ymonth;
    state.calDay = null;
    state.view = 'calendar';
    store.set('view', 'calendar');
    render();
    return window.scrollTo({ top: 0 });
  }
  if (el.dataset.day) {
    state.calDay = state.calDay === el.dataset.day ? null : el.dataset.day;
    state.hoverDay = null;
    syncPane();
    syncUrl();
    announceDay();
    if (state.calDay && !isMobile() && !window.matchMedia('(min-width: 960px)').matches) $('#calSide')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (el.dataset.unpin !== undefined) { state.calDay = null; syncUrl(); return syncPane(); }
  if (el.dataset.close !== undefined) return closeDrawer();
  if (el.dataset.ics) {
    const e = state.events.find((x) => x.id === el.dataset.ics);
    return downloadICS([e], `${e.title.replace(/[^\w-]+/g, '-').toLowerCase()}.ics`);
  }
  if (el.dataset.modalClose !== undefined) return closeModal();
  if (el.dataset.copy !== undefined) {
    const v = $('#feedUrl').value;
    try { await navigator.clipboard.writeText(v); copiedOn(el, 'Feed address copied.'); } catch { $('#feedUrl').select(); }
    return;
  }
  if (el.dataset.downloadFiltered !== undefined) return downloadICS(filtered().filter(isExportable), 'horizon-events.ics');
  if (el.id === 'subscribeBtn') return openSubscribe();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (!optsPanel.hidden) { closeOptions(); $('#optionsBtn')?.focus(); }
    else if (!$('#drawer').hidden) closeDrawer();
    else if ((state.view === 'calendar' || state.view === 'year' || state.view === 'week') && state.calDay) { state.calDay = null; state.hoverDay = lastPointerDay; syncPane(); syncUrl(); }
  }
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('tr[data-event], .cal-cell, .wk-col, .pill')) {
    ev.preventDefault();
    ev.target.click();
  }
  if (ev.key === 'Tab' && !$('#drawer').hidden) { // keep keyboard focus inside the open details panel
    const f = [...$('#drawer').querySelectorAll('a[href], button:not([disabled])')];
    if (f.length) {
      const first = f[0], last = f[f.length - 1];
      if (!$('#drawer').contains(document.activeElement)) { ev.preventDefault(); first.focus(); }
      else if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  }
  const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
  if (arrow && ev.target.matches?.('.cal-cell[data-day], .wk-col[data-day]')) { // move between days with the arrow keys
    ev.preventDefault();
    const next = $(`.cal-cell[data-day="${addDays(ev.target.dataset.day, arrow)}"], .wk-col[data-day="${addDays(ev.target.dataset.day, arrow)}"]`);
    if (next) next.focus();
  }
  if (ev.key === '/' && !ev.target.matches('input, textarea')) { ev.preventDefault(); $('#search').focus(); }
});
$('#scrim').addEventListener('click', closeDrawer);
// search waits until you pause typing for a moment: redrawing the month and week grids on every letter made typing stutter
let searchTimer = null;
$('#search').addEventListener('input', (ev) => { clearTimeout(searchTimer); const v = ev.target.value; searchTimer = setTimeout(() => { state.query = v; render(); }, 160); });
$('#modal').addEventListener('click', (ev) => { if (ev.target.id === 'modal') closeModal(); });
// remember whether the folded sections are open (the toggle event does not bubble, so listen while it travels down)
document.addEventListener('toggle', (ev) => {
  if (ev.target.matches?.('[data-behind]')) store.set('behindOpen', ev.target.open);
  if (ev.target.matches?.('[data-ongoing]')) state.ongoingOpen = ev.target.open;
}, true);


// ---------------------------------------------------------------- sync answers between devices
/** Store a set of answers { key, value } (value null clears), and tell your other devices. A key is an event id, or "id#YYYY-MM-DD" for one day. */
function applyRsvpOps(ops) {
  const t = Date.now();
  for (const { key, value } of ops) {
    if (value) state.rsvp[key] = value; else delete state.rsvp[key];
    state.rsvpT[key] = t;
  }
  state.rsvpRev++;
  store.set('rsvp', state.rsvp);
  store.set('rsvpT', state.rsvpT);
  queueSync();
}
const dayLabel = (d) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
/** "Just this day / all days / the whole series?" Resolves to { scope, day } or null when cancelled. */
function askScope(e, value, choices, day) {
  return new Promise((resolve) => {
    const label = RSVP_MARK[value][1];
    const last = lastDayOf(e);
    const members = seriesMembers(state.events, e);
    const known = day && day >= e.start && day <= last ? day : null;
    const pickDay = known || (today >= e.start && today <= last ? today : e.start);
    const already = effective(state.rsvp, e.id, known) === value;
    const span = e.end && e.end !== e.start ? `${fmt(e.start, { month: 'short', day: 'numeric' })} – ${fmt(e.end, { month: 'short', day: 'numeric' })}` : '';
    const opts = [];
    if (choices.includes('day')) {
      opts.push(`<div class="scope-opt"><button type="button" class="btn scope-btn" data-scope="day">Just ${known ? esc(dayLabel(known)) : 'one day'}</button>${known ? '' : `<input type="date" id="scopeDay" class="input" min="${e.start}" max="${last}" value="${pickDay}" aria-label="Which day">`}</div>`);
      opts.push(`<button type="button" class="btn scope-btn" data-scope="event">All days of this event <span class="muted">(${esc(span)})</span></button>`);
    } else if (choices.includes('event')) {
      opts.push(`<button type="button" class="btn scope-btn" data-scope="event">Just this one <span class="muted">(${esc(e.title)})</span></button>`);
    }
    if (choices.includes('series')) opts.push(`<button type="button" class="btn scope-btn" data-scope="series">All ${members.length} events in “${esc(e.series)}”${choices.includes('day') ? ' <span class="muted">(every day of each)</span>' : ''}</button>`);
    const m = openModal(`<div class="scope-pop"><h2>${already ? `Remove “${esc(label)}”?` : `Mark as “${esc(label)}”`}</h2>
      <p class="muted">${esc(e.title)}</p>
      <div class="scope-list">${opts.join('')}</div>
      <button type="button" class="btn btn-ghost" data-scope-cancel>Cancel</button></div>`);
    let done = false;
    const finish = (r) => { if (done) return; done = true; m.removeEventListener('click', onClick); m.removeEventListener('close', onClose); if (m.open) m.close(); resolve(r); };
    const onClose = () => finish(null);
    const onClick = (ev) => {
      const b = ev.target.closest('[data-scope], [data-scope-cancel]');
      if (!b) return;
      if (b.dataset.scopeCancel !== undefined) return finish(null);
      let d = known;
      if (b.dataset.scope === 'day' && !known) {
        d = $('#scopeDay')?.value || pickDay;
        if (d < e.start || d > last) { $('#scopeDay')?.focus(); return; }
      }
      finish({ scope: b.dataset.scope, day: d });
    };
    m.addEventListener('click', onClick);
    m.addEventListener('close', onClose);
  });
}
/** The one place an answer is given: ask what it applies to (when there is a choice), store it, redraw. */
async function chooseRsvp(e, value, day) {
  let scope = 'event';
  let pickDay = day || null;
  const choices = scopeChoices(state.events, e);
  if (choices.length) {
    const pick = await askScope(e, value, choices, day);
    if (!pick) return;
    scope = pick.scope;
    pickDay = pick.day;
  }
  applyRsvpOps(planChange(state.rsvp, state.events, e, value, { scope, day: pickDay }));
  render();
  document.querySelectorAll('#drawer .rsvp-btn').forEach((b) => { if (b.dataset.rsvpId === e.id) b.setAttribute('aria-pressed', String(state.rsvp[e.id] === b.dataset.rsvp)); });
  const note = $('#drawer .rsvp-days');
  if (note && $('#drawer').dataset.eventId === e.id) note.outerHTML = rsvpDaysNote(e);
}
/** A short line listing days whose answer differs from the event's. */
function rsvpDaysNote(e) {
  const days = Object.entries(state.rsvp).filter(([k]) => isDayKey(k) && baseId(k) === e.id).map(([k, v]) => [k.slice(-10), v]).sort();
  if (!days.length) return '<p class="fine rsvp-days" hidden></p>';
  return `<p class="fine rsvp-days">Different on some days: ${days.slice(0, 8).map(([d, v]) => `${esc(dayLabel(d))}: ${esc(RSVP_MARK[v][1])}`).join(' · ')}${days.length > 8 ? ` · +${days.length - 8} more` : ''}</p>`;
}
let syncTimer = null;
let syncBusy = false;
const queueSync = () => { if (!state.syncKey) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, 600); };
async function syncNow() {
  if (!state.syncKey || syncBusy) return;
  syncBusy = true;
  try {
    const local = toItems(state.rsvp, state.rsvpT);
    const r = await fetch('/api/rsvp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: JSON.stringify({ k: state.syncKey, items: local }) });
    if (r.status === 501) { state.syncInfo = { status: 'notconfigured', at: null }; return; }
    if (!r.ok) throw new Error(`sync answered ${r.status}`);
    const remote = cleanItems((await r.json()).items);
    const { merged, changed } = mergeItems(local, remote);
    if (changed) { // another device answered more recently: take its answers
      const rsvp = {};
      const times = {};
      for (const [id, it] of Object.entries(merged)) { times[id] = it.t; if (it.v) rsvp[id] = it.v; }
      state.rsvp = rsvp;
      state.rsvpT = times;
      state.rsvpRev++;
      store.set('rsvp', rsvp);
      store.set('rsvpT', times);
      render();
    }
    state.syncInfo = { status: 'ok', at: Date.now() };
  } catch {
    state.syncInfo = { status: 'error', at: state.syncInfo.at };
  } finally {
    syncBusy = false;
    if (!optsPanel.hidden) renderOptions();
  }
}
function turnSyncOn(code) {
  state.syncKey = code;
  store.set('syncKey', code);
  state.syncInfo = { status: 'idle', at: null };
  syncNow();
}
const newSyncCode = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** A link with #sync=CODE (from your other device) turns sync on here; the code is then removed from the address bar. */
function adoptSyncFromHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const code = parseSyncCode(p.get('sync'));
  if (!p.has('sync')) return;
  p.delete('sync');
  try { history.replaceState(null, '', p.toString() ? `#${p}` : location.pathname + location.search); } catch { /* sandboxed frame */ }
  if (code && code !== state.syncKey) { state.syncKey = code; store.set('syncKey', code); state.syncInfo = { status: 'idle', at: null }; }
}
const syncAgo = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m === 1 ? '1 minute ago' : `${m} minutes ago`; };
function syncBlockHtml() {
  const info = state.syncInfo;
  if (!state.syncKey) {
    return `<div class="sync-box"><strong>Same answers on every device</strong>
      <p class="muted">Your Going / Maybe / Not going answers can follow you between your computer and phone. They are saved in your own Vercel account under a private random code.</p>
      <button type="button" class="btn btn-sm" data-sync-on>Turn on sync</button>
      <p class="muted sync-or">Already on another device? Paste its link or code:</p>
      <div class="sync-join"><input id="syncJoin" class="input" placeholder="Paste link or code" autocomplete="off" spellcheck="false"><button type="button" class="btn btn-sm" data-sync-join>Join</button></div></div>`;
  }
  const status = info.status === 'ok' ? `On · synced ${esc(syncAgo(info.at))}` : info.status === 'error' ? 'On · could not reach the server just now; will retry' : info.status === 'notconfigured' ? 'The server part is not set up yet (see below)' : 'On · syncing…';
  const link = `${location.origin}/#sync=${state.syncKey}`;
  return `<div class="sync-box"><strong>Same answers on every device</strong>
    <p class="${info.status === 'notconfigured' || info.status === 'error' ? 'sync-warn' : 'muted'}">${status}</p>
    ${info.status === 'notconfigured' ? '<p class="muted">In Vercel: your project, Storage, Create Database, Blob (private), and connect it to the Horizon project. Then reload this page.</p>' : ''}
    <p class="muted">To use it on another device, open this link there (or paste it under “Join”). Keep it private: anyone with it can see and change your answers.</p>
    <div class="sync-join"><input class="input" readonly value="${esc(link)}" aria-label="Your private sync link" onfocus="this.select()"><button type="button" class="btn btn-sm" data-sync-copy>Copy</button></div>
    <button type="button" class="btn btn-sm btn-ghost" data-sync-off>Turn off on this device</button></div>`;
}

// ---------------------------------------------------------------- options
const optsPanel = document.createElement('div');
optsPanel.className = 'opts';
optsPanel.id = 'optionsPanel';
optsPanel.setAttribute('role', 'dialog');
optsPanel.setAttribute('aria-labelledby', 'optsTitle');
optsPanel.hidden = true;
document.body.appendChild(optsPanel);
const optsScrim = document.createElement('div'); // dims the page behind the panel on a phone
optsScrim.className = 'opts-scrim';
optsScrim.hidden = true;
document.body.appendChild(optsScrim);

function applyPrefs() {
  detectMobile();
  const r = document.documentElement;
  if (prefs.theme === 'light' || prefs.theme === 'dark') r.setAttribute('data-theme', prefs.theme); else r.removeAttribute('data-theme');
  if (prefs.reduceMotion) r.setAttribute('data-motion', 'reduce'); else r.removeAttribute('data-motion');
  for (const [k, attr, normal] of [['density', 'data-density', 'comfortable'], ['textSize', 'data-text', 'normal'], ['contrast', 'data-contrast', 'normal']]) {
    if (prefs[k] && prefs[k] !== normal) r.setAttribute(attr, prefs[k]); else r.removeAttribute(attr);
  }
}

function savePrefs() {
  store.set('prefs', prefs);
  applyPrefs();
}

function setPref(key, val) {
  prefs[key] = key === 'weekStart' ? Number(val) : val;
  savePrefs();
  renderOptions();
  if (['weekStart', 'tz', 'showTbd', 'showPast', 'showDeadlines', 'showSchool', 'hideNo', 'density', 'textSize', 'layout'].includes(key)) render(); // these change what the views show
}

function renderOptions() {
  const seg = (key, items) => `<div class="segmented" role="group">${items.map(([v, l]) =>
    `<button type="button" data-pref="${key}" data-val="${v}" aria-selected="${String(prefs[key]) === String(v)}">${l}</button>`).join('')}</div>`;
  const views = [['last', 'The view I used last'], ['dashboard', 'Dashboard'], ['agenda', 'Agenda'], ['week', 'Week'], ['calendar', 'Calendar month'], ['year', 'Calendar year'], ['news', 'News']];
  optsPanel.innerHTML = `<div class="opts-head"><h2 id="optsTitle" tabindex="-1">Options</h2><button type="button" class="btn btn-sm" data-opts-done>Done</button></div>
    <div class="opt"><span class="opt-label">Appearance</span>${seg('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']])}</div>
    <div class="opt"><span class="opt-label">Week starts on</span>${seg('weekStart', [[0, 'Sunday'], [1, 'Monday']])}</div>
    <div class="opt"><span class="opt-label">Times shown in</span>${seg('tz', [['pacific', 'Pacific (Vancouver)'], ['local', 'This device']])}</div>
    <div class="opt"><label for="optStart">Open on</label>
      <select id="optStart" class="input" data-pref-select="startView">${views.map(([v, l]) => `<option value="${v}" ${prefs.startView === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="opt"><span class="opt-label">Layout</span>${seg('layout', [['auto', 'Auto'], ['phone', 'Phone'], ['desktop', 'Desktop']])}</div>
    <div class="opt"><span class="opt-label">Spacing</span>${seg('density', [['comfortable', 'Comfortable'], ['compact', 'Compact']])}</div>
    <div class="opt"><span class="opt-label">Text size</span>${seg('textSize', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large'], ['xlarge', 'Larger']])}</div>
    <div class="opt"><span class="opt-label">Contrast</span>${seg('contrast', [['normal', 'Standard'], ['high', 'High']])}</div>
    <div class="opt">
      <div class="switch-row"><span>Also show the past 7 days</span><input type="checkbox" class="toggle" data-pref-toggle="showPast" aria-label="Also show the past 7 days" ${prefs.showPast ? 'checked' : ''}></div>
      <div class="switch-row"><span>Hide events I marked Not going</span><input type="checkbox" class="toggle" data-pref-toggle="hideNo" aria-label="Hide events I marked Not going" ${prefs.hideNo ? 'checked' : ''}></div>
      <div class="switch-row"><span>Shade school days off and holidays</span><input type="checkbox" class="toggle" data-pref-toggle="showSchool" aria-label="Shade school days off and holidays" ${prefs.showSchool ? 'checked' : ''}></div>
      <div class="switch-row"><span>Show registration deadlines on the calendar</span><input type="checkbox" class="toggle" data-pref-toggle="showDeadlines" aria-label="Show registration deadlines on the calendar" ${prefs.showDeadlines ? 'checked' : ''}></div>
      <div class="switch-row"><span>Show events with no date yet (TBD)</span><input type="checkbox" class="toggle" data-pref-toggle="showTbd" aria-label="Show events with no date yet" ${prefs.showTbd ? 'checked' : ''}></div>
      <div class="switch-row"><span>Reduce animations</span><input type="checkbox" class="toggle" data-pref-toggle="reduceMotion" aria-label="Reduce animations" ${prefs.reduceMotion ? 'checked' : ''}></div>
    </div>
    <div class="opt opt-pair"><button type="button" class="btn" data-open-guide="categories">Categories</button><button type="button" class="btn" data-open-guide="skills">Skills</button></div>
    <div class="opt"><span class="opt-label">Category order</span><button type="button" class="btn btn-sm" data-reset-order>Reset order</button></div>
    <p class="muted opt-note">Drag the category buttons to put your priorities first. Events on the same day are listed in that order.</p>
    ${syncBlockHtml()}
    <div class="opt"><button type="button" class="btn btn-sm reset" data-pref-reset>Reset to defaults</button></div>`;
}

function openOptions() {
  renderOptions();
  optsPanel.hidden = false;
  const btn = $('#optionsBtn');
  btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect();
  const w = optsPanel.offsetWidth;
  optsPanel.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`;
  optsPanel.style.top = `${r.bottom + 8}px`;
  // grow out of the gear: the panel scales from the gear's centre point
  const left = parseFloat(optsPanel.style.left);
  optsPanel.style.transformOrigin = `${Math.round(r.left + r.width / 2 - left)}px ${Math.round(r.top + r.height / 2 - (r.bottom + 8))}px`;
  optsScrim.hidden = !isMobile();
  $('#optsTitle')?.focus({ preventScroll: true }); // keyboard and screen-reader users land in the panel
}

function closeOptions() {
  if (optsPanel.hidden) return;
  optsPanel.hidden = true;
  optsScrim.hidden = true;
  $('#optionsBtn')?.setAttribute('aria-expanded', 'false');
}

document.addEventListener('change', (ev) => {
  if (ev.target.matches?.('[data-status-select]')) { state.status = ev.target.value; return render(); }
  const sel = ev.target.closest?.('[data-pref-select]');
  if (sel) return setPref(sel.dataset.prefSelect, sel.value);
  const tog = ev.target.closest?.('[data-pref-toggle]');
  if (tog) setPref(tog.dataset.prefToggle, tog.checked);
});

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (detectMobile()) render(); // crossed the phone/desktop line (rotation, window resize)
    else if (state.view === 'week') render();
    else if (state.view === 'calendar') { fitPills(); scrollToMonth(state.calMonth, false); }
  }, 120);
});

// ---------------------------------------------------------------- boot
async function refreshData() {
  if (todayIn() !== today) return location.reload(); // the day rolled over while the tab was open
  await loadData();
  render();
}
document.addEventListener('visibilitychange', () => { // coming back to an old tab: pick up new data
  if (document.visibilityState === 'visible' && Date.now() - state.loadedAt > 5 * 60 * 1000) refreshData();
});
window.addEventListener('popstate', () => { // the Back button restores the earlier view / event
  const open = stateFromUrl();
  render();
  if (open && state.events.some((e) => e.id === open)) { if ($('#drawer').dataset.eventId !== open) openEvent(open, { fromUrl: true }); }
  else if (!$('#drawer').hidden) closeDrawer();
});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
window.addEventListener('online', syncNow);
setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 90000);

(async function boot() {
  applyPrefs();
  adoptSyncFromHash();
  await loadData();
  const open = stateFromUrl();
  render();
  if (open && state.events.some((e) => e.id === open)) openEvent(open, { fromUrl: true });
  syncNow();
})();
