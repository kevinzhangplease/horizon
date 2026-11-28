import { todayIn, addDays, daysBetween, TIME_ZONE } from '/lib/dates.mjs';
import { iconSvg } from '/lib/icons.mjs';
import { buildICS, googleCalendarUrl, isExportable } from '/lib/ics.mjs';

// ---------------------------------------------------------------- state
const store = {
  get(k, d) { try { const v = localStorage.getItem(`horizon:${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`horizon:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};
const PREF_DEFAULTS = { theme: 'system', weekStart: 0, tz: 'pacific', startView: 'last', showTbd: true, reduceMotion: false };
let prefs = { ...PREF_DEFAULTS, ...store.get('prefs', {}) };
const tzOpt = () => (prefs.tz === 'local' ? {} : { timeZone: TIME_ZONE });
const tzLabel = () => (prefs.tz === 'local' ? 'your time zone' : 'Pacific time');
const wk = () => Number(prefs.weekStart) || 0;
const rotateDow = (arr) => arr.slice(wk()).concat(arr.slice(0, wk()));

const today = todayIn();
const state = {
  topics: [],
  events: [],
  meta: {},
  generatedAt: null,
  view: prefs.startView && prefs.startView !== 'last' ? prefs.startView : store.get('view', 'dashboard'),
  selected: new Set(store.get('topics', [])),
  query: '',
  sort: { key: 'date', dir: 1 },
  calMonth: today.slice(0, 7),
  calDay: null,
  hoverDay: null,
  yearMonth: today.slice(0, 7),
};

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
const ticon = (t) => `<span class="ticon" style="--c:${esc(t.color)}">${iconSvg(t.icon)}</span>`;
const topicOf = (e) => state.topics.find((t) => t.id === e.topicId) || { name: e.topicId, color: '#94A3B8' };

// ---------------------------------------------------------------- formatting
const parse = (d) => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd, 12)); };
const fmt = (d, opts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', ...opts }).format(parse(d));
const monthName = (ym, withYear = true) => fmt(`${ym}-01`, { month: 'long', ...(withYear ? { year: 'numeric' } : {}) });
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

function localTime(e) {
  if (!e.timeUtc || !e.start) return null;
  const d = new Date(`${e.start}T${e.timeUtc}:00Z`);
  const t = new Intl.DateTimeFormat('en-US', { ...tzOpt(), hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);
  const day = new Intl.DateTimeFormat('en-CA', { ...tzOpt(), weekday: 'short', month: 'short', day: 'numeric' }).format(d);
  return { time: t, day };
}

function relative(e) {
  if (!e.start) return null;
  const last = e.end || e.start;
  if (e.start <= today && last >= today) return { label: 'Happening now', n: null, unit: 'now' };
  const n = daysBetween(today, e.start);
  if (n === 0) return { label: 'Today', n: 0, unit: 'today' };
  if (n === 1) return { label: 'Tomorrow', n: 1, unit: 'day' };
  if (n < 60) return { label: `In ${n} days`, n, unit: n === 1 ? 'day' : 'days' };
  const m = Math.round(n / 30.4);
  return { label: `In ${m} months`, n: m, unit: 'months' };
}

function statusBadge(e) {
  if (e.status === 'tentative') return '<span class="badge badge-tentative">Tentative</span>';
  if (e.status === 'tbd') return '<span class="badge badge-tbd">TBD</span>';
  return '';
}

const ICON = {
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/></svg>',
};

// ---------------------------------------------------------------- data
async function loadData() {
  const get = (u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [t, e] = await Promise.all([get('/data/topics.json'), get('/data/events.json')]);
  state.topics = t?.topics || [];
  state.events = (e?.events || []).filter((ev) => (ev.start
    ? (ev.end || ev.start) >= today
    : !ev.expectedMonth || ev.expectedMonth >= today.slice(0, 7)));
  state.meta = e?.topics || {};
  state.generatedAt = e?.generatedAt || null;
  for (const id of [...state.selected]) if (!state.topics.some((tp) => tp.id === id)) state.selected.delete(id);
}

const enabledTopics = () => state.topics.filter((t) => t.enabled !== false);

function filtered({ ignoreTopicFilter = false } = {}) {
  const enabled = new Set(enabledTopics().map((t) => t.id));
  const q = state.query.trim().toLowerCase();
  return state.events.filter((e) => {
    if (!enabled.has(e.topicId)) return false;
    if (!prefs.showTbd && !e.start) return false;
    if (!ignoreTopicFilter && state.selected.size && !state.selected.has(e.topicId)) return false;
    if (!q) return true;
    return [e.title, e.location, topicOf(e).name, e.notes, e.windowLabel].some((v) => v && v.toLowerCase().includes(q));
  });
}

const sortKey = (e) => e.start || (e.expectedMonth ? `${e.expectedMonth}-32` : '9999-99-99');
const byDate = (a, b) => sortKey(a).localeCompare(sortKey(b)) || a.title.localeCompare(b.title);
const monthOf = (e) => (e.start ? e.start.slice(0, 7) : e.expectedMonth || 'later');

// ---------------------------------------------------------------- chrome
function renderChips() {
  const base = filtered({ ignoreTopicFilter: true });
  const count = (id) => base.filter((e) => e.topicId === id).length;
  const all = !state.selected.size;
  $('#chips').innerHTML = [
    `<button class="chip" data-topic="" aria-pressed="${all}">All <span class="count">${base.length}</span></button>`,
    ...enabledTopics().map((t) => `<button class="chip" data-topic="${esc(t.id)}" aria-pressed="${state.selected.has(t.id)}">
      ${ticon(t)}${esc(t.name)} <span class="count">${count(t.id)}</span></button>`),
  ].join('');
}

function renderTabs() {
  document.querySelectorAll('.segmented [data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === state.view)));
}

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
  document.body.classList.toggle('fit', state.view === 'calendar' || state.view === 'year'); // month and year views fit the screen
  renderTabs();
  renderChips();
  renderFooter();
  const list = filtered();
  const view = $('#view');
  if (!state.events.length) { view.innerHTML = emptyState(); return; }
  if (state.view === 'agenda') view.innerHTML = renderAgenda(list);
  else if (state.view === 'calendar') { view.innerHTML = renderCalendar(list); initCalendar(); }
  else if (state.view === 'year') { view.innerHTML = renderYear(list); initYear(); }
  else view.innerHTML = renderDashboard(list);
}

function emptyState(msg) {
  if (msg) return `<div class="empty"><h3>No matches</h3><p>${esc(msg)}</p></div>`;
  return `<div class="empty"><h3>No events yet</h3><p>Nothing has been researched yet. In Claude Code, run <strong>/horizon-update</strong> to fill this in.</p></div>`;
}

// ---------------------------------------------------------------- shared row
function row(e, { showRelative = true } = {}) {
  const t = topicOf(e);
  const rel = relative(e);
  let box;
  if (e.start) {
    const multi = e.end && e.end !== e.start;
    box = `<span class="mon">${fmt(e.start, { month: 'short' })}</span>
      <span class="day">${fmt(e.start, { day: 'numeric' })}</span>
      <span class="wd">${multi ? `to ${fmt(e.end, e.end.slice(0, 7) === e.start.slice(0, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}` : fmt(e.start, { weekday: 'short' })}</span>`;
  } else {
    box = `<span class="mon">${e.expectedMonth ? fmt(`${e.expectedMonth}-01`, { month: 'short' }) : 'Later'}</span><span class="day small">TBD</span>`;
  }
  const meta = [`${ticon(t)}${esc(t.name)}`];
  if (e.location) meta.push(esc(e.location));
  if (e.status !== 'confirmed' && e.windowLabel) meta.push(esc(e.windowLabel));
  const end = [statusBadge(e)];
  if (showRelative && rel && e.status !== 'tbd') end.push(rel.unit === 'now' ? '<span class="badge badge-live">Live</span>' : `<span class="hide-sm num">${esc(rel.label)}</span>`);
  return `<button class="row" data-event="${esc(e.id)}">
    <span class="datebox">${box}</span>
    <span class="row-main"><span class="row-title">${esc(e.title)}</span>
      <span class="row-meta">${meta.join('<span class="sep">·</span>')}</span></span>
    <span class="row-end">${end.join('')}${ICON.chev}</span>
  </button>`;
}

// ---------------------------------------------------------------- dashboard
function renderDashboard(list) {
  if (!list.length) return emptyState('Try clearing the search or picking a different topic.');
  const dated = list.filter((e) => e.start && (e.end || e.start) >= today).sort(byDate);
  const [hero, ...rest] = dated;
  let spot = '';
  if (hero) {
    const t = topicOf(hero);
    const rel = relative(hero);
    const lt = localTime(hero);
    const big = rel.unit === 'now' ? '<strong>Now</strong><span>happening</span>'
      : rel.unit === 'today' ? '<strong>Today</strong><span>&nbsp;</span>'
        : `<strong>${rel.n}</strong><span>${rel.unit === 'months' ? 'months away' : `${rel.unit} away`}</span>`;
    spot = `<section class="section" aria-labelledby="nextHead">
      <div class="section-head"><h2 class="eyebrow" id="nextHead">Coming up next</h2></div>
      <div class="spotlight">
        <button class="hero" data-event="${esc(hero.id)}" style="--c:${esc(t.color)}">
          <div>
            <div class="hero-topic">${ticon(t)}${esc(t.name)} ${statusBadge(hero)}</div>
            <h2>${esc(hero.title)}</h2>
            <div class="hero-meta">${esc(hero.location || '')}</div>
          </div>
          <div class="hero-foot">
            <div class="countdown">${big}</div>
            <div class="hero-date num">${esc(dateRange(hero, { long: true }))}${lt ? `<br><span class="muted">Starts ${esc(lt.time)}</span>` : ''}</div>
          </div>
        </button>
        <div class="next-list">${rest.slice(0, 4).map((e) => row(e)).join('') || '<div class="tray-empty">Nothing else dated yet.</div>'}</div>
      </div>
    </section>`;
  }

  const { key, dir } = state.sort;
  const sorted = [...list].sort((a, b) => {
    let c = 0;
    if (key === 'topic') c = topicOf(a).name.localeCompare(topicOf(b).name) || byDate(a, b);
    else if (key === 'title') c = a.title.localeCompare(b.title);
    else c = byDate(a, b);
    return c * dir;
  });
  const arrow = (k) => (key === k ? (dir === 1 ? ' ↑' : ' ↓') : '');
  let lastMonth = null;
  const rows = sorted.map((e) => {
    let divider = '';
    if (key === 'date') {
      const m = monthOf(e);
      if (m !== lastMonth) { lastMonth = m; divider = `<tr class="month-row"><td colspan="4">${m === 'later' ? 'Later · date not announced' : esc(monthName(m))}</td></tr>`; }
    }
    const t = topicOf(e);
    const lt = localTime(e);
    const sub = [e.location, e.status !== 'confirmed' ? e.windowLabel : null].filter(Boolean).join(' · ');
    return `${divider}<tr data-event="${esc(e.id)}" tabindex="0">
      <td class="c-date">${esc(dateRange(e))}${lt && !e.end ? `<span class="muted"> · ${esc(lt.time.replace(/ (PST|PDT)$/, ''))}</span>` : ''}</td>
      <td class="c-title">${esc(e.title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</td>
      <td class="c-topic"><span class="inline">${ticon(t)}${esc(t.name)}</span></td>
      <td class="c-status">${statusBadge(e)}</td>
    </tr>`;
  }).join('');

  return `${spot}
  <section class="section" aria-labelledby="allHead">
    <div class="section-head"><h2 class="eyebrow" id="allHead">All events · ${list.length}</h2></div>
    <div class="table-card"><table class="events">
      <thead><tr>
        <th scope="col"><button data-sort="date">Date${arrow('date')}</button></th>
        <th scope="col"><button data-sort="title">Event${arrow('title')}</button></th>
        <th scope="col"><button data-sort="topic">Topic${arrow('topic')}</button></th>
        <th scope="col" class="c-status"><span class="sr">Status</span></th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
  </section>`;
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
    const evs = eventsOnDay(list, d).sort(byDate);
    const cls = ['cal-cell', d === today ? 'today' : '', d < today ? 'past' : '', d === state.calDay ? 'selected' : ''].join(' ');
    const shown = evs.length > MAX_BLOCKS ? evs.slice(0, MAX_BLOCKS - 1) : evs;
    const blocks = shown.map((e) => `<span class="pill ${e.status}" role="button" data-event="${esc(e.id)}" style="--c:${esc(topicOf(e).color)}" title="${esc(e.title)}">${ticon(topicOf(e))}<span class="pt">${esc(e.title)}</span></span>`).join('');
    const more = evs.length > MAX_BLOCKS ? `<span class="more">+${evs.length - shown.length} more</span>` : '';
    const dots = evs.length ? `<span class="cal-dots">${evs.slice(0, 4).map((e) => ticon(topicOf(e))).join('')}</span>` : '';
    cells += `<div class="${cls}" data-day="${d}" role="button" tabindex="0" aria-label="${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}${evs.length ? `, ${evs.length} event${evs.length > 1 ? 's' : ''}` : ''}">
      <span class="cal-num">${Number(d.slice(8))}</span><span class="cal-evs" data-n="${shown.length}">${blocks}${more}</span>${dots}</div>`;
  }
  return `<section class="cal-page" data-ym="${ym}" aria-label="${esc(monthName(ym))}">
    <div class="cal-dows">${dows}</div><div class="cal-grid" style="--rows:${weeks}">${cells}</div></section>`;
}

function sidePane(list, ym) {
  const tbd = list.filter((e) => !e.start && e.expectedMonth === ym).sort(byDate);
  const tray = `<section>
      <div class="section-head"><h2 class="eyebrow">Expected in ${esc(monthName(ym, false))} · date TBD</h2></div>
      <div class="card-list">${tbd.map((e) => row(e, { showRelative: false })).join('') || '<div class="tray-empty">Nothing waiting on an announcement this month.</div>'}</div>
    </section>`;
  const day = state.calDay || state.hoverDay;
  const detail = day && day.slice(0, 7) === ym ? `<div class="daycard">${dayCardHtml(day, 'pane', Boolean(state.calDay))}</div>` : '';
  const monthEvs = list.filter((e) => e.start && e.start.slice(0, 7) <= ym && (e.end || e.start).slice(0, 7) >= ym).sort(byDate);
  const agenda = `<section>
      <div class="section-head"><h2 class="eyebrow">Agenda · ${esc(monthName(ym, false))} · ${monthEvs.length}</h2></div>
      <div class="card-list">${monthEvs.map((e) => row(e)).join('') || '<div class="tray-empty">No dated events this month.</div>'}</div>
    </section>`;
  const foot = `<div class="side-foot">${($('.footer')?.innerHTML || '').replace(' id="updatedLine"', '')}<p class="muted">Scroll the calendar to move between months. Hover a day to preview it; click to keep it open.</p></div>`;
  return detail + agenda + tray + foot;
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
        <button class="btn btn-sm" data-cal="0" style="height:36px">Today</button>
        <button class="btn icon-btn" data-cal="1" aria-label="Next month" ${i === months.length - 1 ? 'disabled' : ''}>${ICON.right}</button>
      </div>
    </div>
    <div class="cal-scroller" id="calScroller" tabindex="0" aria-label="Months, scroll to move between them">${months.map((ym) => monthPage(list, ym)).join('')}</div>
    </div>
    <aside class="cal-side" id="calSide" aria-label="Agenda and day details">${calSide(list)}</aside></div>`;
}

/** Give each event block as many title lines as fit, so long titles end with an ellipsis instead of being cut mid-line. */
function fitPills() {
  const MIN = 20; // smallest comfortable block height (one line of text)
  const GAP = 3;
  const MORE = 16;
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
    t.style.webkitLineClamp = String(Math.max(1, Math.floor((heights[i] - (tiny ? 4 : 10)) / 15)));
  });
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
    });
  }, { passive: true });
}

let hoverClear = null;
function updateSide() {
  const side = $('#calSide');
  if (side) side.innerHTML = state.view === 'year' ? yearSide(filtered()) : calSide(filtered());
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
      const evs = eventsOnDay(list, d);
      const cls = ['y-day', d === today ? 'today' : '', d < today ? 'past' : '', d === state.calDay ? 'selected' : ''].join(' ');
      if (!evs.length) { cells += `<span class="${cls}">${n}</span>`; continue; }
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
const syncPane = () => (state.view === 'year' ? syncYear() : syncCalendar());

// ---------------------------------------------------------------- drawer
let lastFocus = null;
function openEvent(id) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  lastFocus = document.activeElement;
  const t = topicOf(e);
  const lt = localTime(e);
  const rel = relative(e);
  const src = safeUrl(e.sourceUrl);
  let host = '';
  try { host = src ? new URL(src).hostname.replace(/^www\./, '') : ''; } catch { /* */ }

  let callout = '';
  if (e.status === 'tentative') callout = `<div class="callout tentative"><strong>Tentative date</strong>${esc(e.windowLabel || 'Reported, but not yet officially confirmed.')}</div>`;
  if (e.status === 'tbd') callout = `<div class="callout tbd"><strong>Date not announced yet</strong>${esc(e.windowLabel || (e.expectedMonth ? `Expected around ${monthName(e.expectedMonth)}.` : 'Expected within the next 12 months.'))}</div>`;

  const facts = [
    `<div class="fact">${ICON.cal}<div><div>${esc(dateRange(e, { long: true }))}</div>${rel ? `<div class="label">${esc(rel.label)}</div>` : ''}</div></div>`,
  ];
  if (lt) facts.push(`<div class="fact">${ICON.clock}<div><div>Starts ${esc(lt.time)}</div><div class="label">${esc(lt.day)} · ${esc(tzLabel())}</div></div></div>`);
  if (e.location) facts.push(`<div class="fact">${ICON.pin}<div>${esc(e.location)}</div></div>`);
  if (src) facts.push(`<div class="fact">${ICON.link}<div><a href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(e.sourceName || host)}</a><div class="label">${esc(host)}</div></div></div>`);
  if (e.previousStart) facts.push(`<div class="fact">${ICON.info}<div>Date changed — previously ${esc(fmt(e.previousStart, { month: 'short', day: 'numeric', year: 'numeric' }))}</div></div>`);

  const exportable = isExportable(e);
  const verified = e.verifiedAt ? `Double-checked ${new Intl.DateTimeFormat('en-CA', { ...tzOpt(), month: 'short', day: 'numeric' }).format(new Date(e.verifiedAt))}.` : '';

  const drawer = $('#drawer');
  drawer.innerHTML = `
    <div class="drawer-top">
      <span class="hero-topic">${ticon(t)}${esc(t.name)}</span>
      <button class="btn btn-ghost icon-btn" data-close aria-label="Close">${ICON.close}</button>
    </div>
    <h2 id="drawerTitle">${esc(e.title)}</h2>
    ${callout}
    <div class="facts">${facts.join('')}</div>
    <div class="drawer-actions">
      ${src ? `<a class="btn btn-primary btn-block" href="${esc(src)}" target="_blank" rel="noopener noreferrer">${ICON.link} View source</a>` : ''}
      ${exportable ? `<div class="two">
        <a class="btn" href="${esc(googleCalendarUrl(e, t.name))}" target="_blank" rel="noopener noreferrer">Google Calendar</a>
        <button class="btn" data-ics="${esc(e.id)}">${ICON.down} .ics file</button>
      </div>` : '<p class="fine" style="margin:0">Calendar export becomes available once a date is announced.</p>'}
    </div>
    ${e.notes ? `<p class="fine">${esc(e.notes)}</p>` : ''}
    ${verified ? `<p class="fine">${esc(verified)}</p>` : ''}`;
  drawer.hidden = false;
  $('#scrim').hidden = false;
  document.body.style.overflow = 'hidden';
  $('[data-close]', drawer).focus();
}

function closeDrawer() {
  if ($('#drawer').hidden) return;
  $('#drawer').hidden = true;
  $('#scrim').hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus?.();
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

function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, ms);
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
    <p class="fine" style="margin-top:4px">One-off download: <button class="btn btn-sm" data-download-filtered>${ICON.down} ${list.length} event${list.length === 1 ? '' : 's'} currently shown (.ics)</button></p>
  </div>
  <div class="modal-foot"><button class="btn" data-modal-close>Done</button></div>`);
}

// ---------------------------------------------------------------- day details
function dayCardHtml(d, mode = 'pop', pinned = false) {
  const evs = eventsOnDay(filtered(), d).sort(byDate);
  const pane = mode === 'pane';
  if (!evs.length && !pane) return null;
  const colors = [...new Set(evs.map((e) => topicOf(e).color))];
  const max = pane ? 12 : 6;
  const rows = evs.slice(0, max).map((e) => {
    const t = topicOf(e);
    const days = e.end && e.end !== e.start ? daysBetween(e.start, e.end) + 1 : 1;
    const dayOf = days > 1 ? `Day ${daysBetween(e.start, d) + 1} of ${days}` : null;
    const lt = days === 1 ? localTime(e) : null;
    const meta = [t.name, e.location, dayOf, lt ? `Starts ${lt.time}` : null].filter(Boolean).map(esc).join(' · ');
    const note = e.status !== 'confirmed' && e.windowLabel ? `<span class="dp-note">${esc(e.windowLabel)}</span>` : '';
    const attrs = pane ? ` data-event="${esc(e.id)}" role="button" tabindex="0"` : '';
    return `<div class="dp-row"${attrs} style="--c:${esc(t.color)}">
      <span class="dp-ic">${iconSvg(t.icon)}</span>
      <span class="dp-main"><span class="dp-title">${esc(e.title)}</span><span class="dp-meta">${meta}</span>${note}</span>
      ${statusBadge(e)}
    </div>`;
  }).join('');
  const more = evs.length > max ? `<div class="dp-more">+${evs.length - max} more</div>` : '';
  const bar = colors.length ? (colors.length === 1 ? esc(colors[0]) : `linear-gradient(90deg, ${colors.map(esc).join(', ')})`) : 'var(--border-strong)';
  const foot = !pane ? '<div class="dp-foot">Click for details</div>'
    : pinned ? '<div class="dp-foot dp-pinned"><span>Pinned. Click the day again, or press Esc, to release.</span><button type="button" class="btn btn-sm" data-unpin>Unpin</button></div>'
      : '<div class="dp-foot">Click the day to keep this open.</div>';
  return `<div class="dp-bar" style="background:${bar}"></div>
    <div class="dp-head"><strong>${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}</strong>
      <span>${evs.length ? `${evs.length} event${evs.length > 1 ? 's' : ''}` : 'No events'}</span></div>
    ${evs.length ? `<div class="dp-list">${rows}${more}</div>` : '<div class="dp-empty">Nothing scheduled this day.</div>'}
    ${foot}`;
}

// ---------------------------------------------------------------- events
function setView(v) {
  state.view = v;
  store.set('view', v);
  render();
}

document.addEventListener('click', async (ev) => {
  if (!optsPanel.hidden && !ev.target.closest('#optionsPanel') && !ev.target.closest('#optionsBtn')) { closeOptions(); return; } // an outside click only closes the panel
  const el = ev.target.closest('button, [data-event], [data-day], a, tr[data-event]');
  if (!el) return;
  if (el.id === 'optionsBtn') return optsPanel.hidden ? openOptions() : closeOptions();
  if (el.dataset.pref) return setPref(el.dataset.pref, el.dataset.val);
  if (el.dataset.prefReset !== undefined) { prefs = { ...PREF_DEFAULTS }; savePrefs(); renderOptions(); return render(); }

  if (el.dataset.view) return setView(el.dataset.view);
  if (el.dataset.topic !== undefined && el.classList.contains('chip')) {
    const id = el.dataset.topic;
    if (!id) state.selected.clear();
    else if (state.selected.has(id)) state.selected.delete(id);
    else state.selected.add(id);
    store.set('topics', [...state.selected]);
    return render();
  }
  if (el.dataset.sort) {
    const k = el.dataset.sort;
    state.sort = { key: k, dir: state.sort.key === k ? -state.sort.dir : 1 };
    return render();
  }
  if (el.dataset.cal !== undefined) {
    const n = Number(el.dataset.cal);
    const months = calMonths();
    const target = n === 0 ? months[0] : months[Math.max(0, Math.min(months.length - 1, months.indexOf(state.calMonth) + n))];
    if (n === 0) { state.calDay = today; syncCalendar(); }
    return scrollToMonth(target);
  }
  if (el.dataset.event) { ev.stopPropagation(); return openEvent(el.dataset.event); }
  if (el.dataset.yday) {
    const d = el.dataset.yday;
    state.calDay = state.calDay === d ? null : d;
    state.hoverDay = null;
    state.yearMonth = d.slice(0, 7);
    syncYear();
    if (state.calDay && !window.matchMedia('(min-width: 960px)').matches) $('#calSide')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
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
    syncCalendar();
    if (state.calDay && !window.matchMedia('(min-width: 960px)').matches) $('#calSide')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (el.dataset.unpin !== undefined) { state.calDay = null; return syncPane(); }
  if (el.dataset.close !== undefined) return closeDrawer();
  if (el.dataset.ics) {
    const e = state.events.find((x) => x.id === el.dataset.ics);
    return downloadICS([e], `${e.title.replace(/[^\w-]+/g, '-').toLowerCase()}.ics`);
  }
  if (el.dataset.modalClose !== undefined) return closeModal();
  if (el.dataset.copy !== undefined) {
    const v = $('#feedUrl').value;
    try { await navigator.clipboard.writeText(v); toast('Feed address copied.'); } catch { $('#feedUrl').select(); }
    return;
  }
  if (el.dataset.downloadFiltered !== undefined) return downloadICS(filtered().filter(isExportable), 'horizon-events.ics');
  if (el.id === 'subscribeBtn') return openSubscribe();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (!optsPanel.hidden) { closeOptions(); $('#optionsBtn')?.focus(); }
    else if (!$('#drawer').hidden) closeDrawer();
    else if ((state.view === 'calendar' || state.view === 'year') && state.calDay) { state.calDay = null; syncPane(); }
  }
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('tr[data-event], .cal-cell, .pill')) {
    ev.preventDefault();
    ev.target.click();
  }
  if (ev.key === '/' && !ev.target.matches('input, textarea')) { ev.preventDefault(); $('#search').focus(); }
});
$('#scrim').addEventListener('click', closeDrawer);
$('#search').addEventListener('input', (ev) => { state.query = ev.target.value; render(); });
$('#modal').addEventListener('click', (ev) => { if (ev.target.id === 'modal') closeModal(); });

// ---------------------------------------------------------------- options
const optsPanel = document.createElement('div');
optsPanel.className = 'opts';
optsPanel.id = 'optionsPanel';
optsPanel.setAttribute('role', 'dialog');
optsPanel.setAttribute('aria-label', 'Options');
optsPanel.hidden = true;
document.body.appendChild(optsPanel);

function applyPrefs() {
  const r = document.documentElement;
  if (prefs.theme === 'light' || prefs.theme === 'dark') r.setAttribute('data-theme', prefs.theme); else r.removeAttribute('data-theme');
  if (prefs.reduceMotion) r.setAttribute('data-motion', 'reduce'); else r.removeAttribute('data-motion');
}

function savePrefs() {
  store.set('prefs', prefs);
  applyPrefs();
}

function setPref(key, val) {
  prefs[key] = key === 'weekStart' ? Number(val) : val;
  savePrefs();
  renderOptions();
  if (['weekStart', 'tz', 'showTbd'].includes(key)) render(); // these change what the views show
}

function renderOptions() {
  const seg = (key, items) => `<div class="segmented" role="group">${items.map(([v, l]) =>
    `<button type="button" data-pref="${key}" data-val="${v}" aria-selected="${String(prefs[key]) === String(v)}">${l}</button>`).join('')}</div>`;
  const views = [['last', 'The view I used last'], ['dashboard', 'Dashboard'], ['agenda', 'Agenda'], ['calendar', 'Calendar month'], ['year', 'Calendar year']];
  optsPanel.innerHTML = `<h2>Options</h2>
    <div class="opt"><span class="opt-label">Appearance</span>${seg('theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']])}</div>
    <div class="opt"><span class="opt-label">Week starts on</span>${seg('weekStart', [[0, 'Sunday'], [1, 'Monday']])}</div>
    <div class="opt"><span class="opt-label">Times shown in</span>${seg('tz', [['pacific', 'Pacific (Vancouver)'], ['local', 'This device']])}</div>
    <div class="opt"><label for="optStart">Open on</label>
      <select id="optStart" class="input" data-pref-select="startView">${views.map(([v, l]) => `<option value="${v}" ${prefs.startView === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="opt">
      <div class="switch-row"><span>Show events with no date yet (TBD)</span><input type="checkbox" class="toggle" data-pref-toggle="showTbd" aria-label="Show events with no date yet" ${prefs.showTbd ? 'checked' : ''}></div>
      <div class="switch-row"><span>Reduce animations</span><input type="checkbox" class="toggle" data-pref-toggle="reduceMotion" aria-label="Reduce animations" ${prefs.reduceMotion ? 'checked' : ''}></div>
    </div>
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
}

function closeOptions() {
  if (optsPanel.hidden) return;
  optsPanel.hidden = true;
  $('#optionsBtn')?.setAttribute('aria-expanded', 'false');
}

document.addEventListener('change', (ev) => {
  const sel = ev.target.closest?.('[data-pref-select]');
  if (sel) return setPref(sel.dataset.prefSelect, sel.value);
  const tog = ev.target.closest?.('[data-pref-toggle]');
  if (tog) setPref(tog.dataset.prefToggle, tog.checked);
});

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.view === 'calendar') { fitPills(); scrollToMonth(state.calMonth, false); } }, 120);
});

// ---------------------------------------------------------------- boot
(async function boot() {
  applyPrefs();
  await loadData();
  render();
})();
