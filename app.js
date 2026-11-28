import { todayIn, addDays, daysBetween, TIME_ZONE } from '/lib/dates.mjs';
import { buildICS, googleCalendarUrl, isExportable } from '/lib/ics.mjs';

// ---------------------------------------------------------------- state
const store = {
  get(k, d) { try { const v = localStorage.getItem(`horizon:${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`horizon:${k}`, JSON.stringify(v)); } catch { /* private mode */ } },
};
const session = {
  get(k) { try { return sessionStorage.getItem(`horizon:${k}`); } catch { return null; } },
  set(k, v) { try { if (v === null) sessionStorage.removeItem(`horizon:${k}`); else sessionStorage.setItem(`horizon:${k}`, v); } catch { /* */ } },
};

const today = todayIn();
const state = {
  topics: [],
  events: [],
  meta: {},
  generatedAt: null,
  view: store.get('view', 'dashboard'),
  selected: new Set(store.get('topics', [])),
  query: '',
  sort: { key: 'date', dir: 1 },
  calMonth: today.slice(0, 7),
  calDay: null,
  pin: session.get('pin'),
  run: null,
};

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };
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
  const t = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric' }).format(d);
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
      <span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)} <span class="count">${count(t.id)}</span></button>`),
  ].join('');
}

function renderTabs() {
  document.querySelectorAll('.segmented [data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === state.view)));
}

function renderFooter() {
  const el = $('#updatedLine');
  if (!state.generatedAt) { el.textContent = 'Not updated yet.'; return; }
  const d = new Date(state.generatedAt);
  const when = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
  const failed = Object.entries(state.meta).filter(([, m]) => m.lastError).map(([id]) => state.topics.find((t) => t.id === id)?.name || id);
  el.textContent = `Last checked ${when} (Pacific). Updates automatically every Monday and Thursday.${failed.length ? ` Last check failed for: ${failed.join(', ')} — showing previous results.` : ''}`;
  $('#subtitle').textContent = `Major events · next 12 months · updated ${new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, month: 'short', day: 'numeric' }).format(d)}`;
}

function render() {
  renderTabs();
  renderChips();
  renderFooter();
  renderAdminBar();
  const list = filtered();
  const view = $('#view');
  if (!state.events.length) { view.innerHTML = emptyState(); return; }
  if (state.view === 'agenda') view.innerHTML = renderAgenda(list);
  else if (state.view === 'calendar') view.innerHTML = renderCalendar(list);
  else view.innerHTML = renderDashboard(list);
}

function emptyState(msg) {
  if (msg) return `<div class="empty"><h3>No matches</h3><p>${esc(msg)}</p></div>`;
  return `<div class="empty"><h3>No events yet</h3><p>The first research run hasn't happened yet. Unlock editing and press <strong>Update all</strong>, or wait for the next automatic check (Mondays and Thursdays).</p></div>`;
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
  const meta = [`<span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)}`];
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
            <div class="hero-topic"><span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)} ${statusBadge(hero)}</div>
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
      <td class="c-topic"><span class="inline"><span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)}</span></td>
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
function monthShift(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function eventsOnDay(list, d) {
  return list.filter((e) => e.start && e.start <= d && (e.end || e.start) >= d);
}

function renderCalendar(list) {
  const ym = state.calMonth;
  const first = `${ym}-01`;
  const startDow = parse(first).getUTCDay();
  const gridStart = addDays(first, -startDow);
  const lastOfMonth = addDays(`${monthShift(ym, 1)}-01`, -1);
  const weeks = Math.ceil((startDow + Number(lastOfMonth.slice(8))) / 7);
  const minMonth = today.slice(0, 7);
  const maxMonth = monthShift(minMonth, 12);

  const dows = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-dow">${d}</div>`).join('');
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(gridStart, i);
    const evs = eventsOnDay(list, d).sort(byDate);
    const cls = ['cal-cell', d.slice(0, 7) !== ym ? 'out' : '', d === today ? 'today' : '', d === state.calDay ? 'selected' : ''].join(' ');
    const pills = evs.slice(0, 3).map((e) => `<span class="pill ${e.status}" role="button" data-event="${esc(e.id)}" style="--c:${esc(topicOf(e).color)}" title="${esc(e.title)}"><span class="dot"></span><span>${esc(e.title)}</span></span>`).join('');
    const more = evs.length > 3 ? `<span class="more">+${evs.length - 3} more</span>` : '';
    const dots = evs.length ? `<span class="cal-dots">${evs.slice(0, 4).map((e) => `<span class="dot" style="--c:${esc(topicOf(e).color)}"></span>`).join('')}</span>` : '';
    cells += `<div class="${cls}" data-day="${d}" role="button" tabindex="0" aria-label="${esc(fmt(d, { weekday: 'long', month: 'long', day: 'numeric' }))}${evs.length ? `, ${evs.length} event${evs.length > 1 ? 's' : ''}` : ''}"><span class="cal-num">${Number(d.slice(8))}</span>${pills}${more}${dots}</div>`;
  }

  const tbd = list.filter((e) => !e.start && e.expectedMonth === ym).sort(byDate);
  const tray = `<section>
      <div class="section-head"><h2 class="eyebrow">Expected in ${esc(monthName(ym, false))} · date TBD</h2></div>
      <div class="card-list">${tbd.map((e) => row(e, { showRelative: false })).join('') || '<div class="tray-empty">Nothing waiting on an announcement this month.</div>'}</div>
    </section>`;

  let dayPanel;
  if (state.calDay && state.calDay.slice(0, 7) === ym) {
    const evs = eventsOnDay(list, state.calDay).sort(byDate);
    dayPanel = `<section>
      <div class="section-head"><h2 class="eyebrow">${esc(fmt(state.calDay, { weekday: 'long', month: 'long', day: 'numeric' }))}</h2></div>
      <div class="card-list">${evs.map((e) => row(e)).join('') || '<div class="tray-empty">No events this day.</div>'}</div>
    </section>`;
  } else {
    const monthEvs = list.filter((e) => e.start && e.start.slice(0, 7) <= ym && (e.end || e.start).slice(0, 7) >= ym).sort(byDate);
    dayPanel = `<section>
      <div class="section-head"><h2 class="eyebrow">In ${esc(monthName(ym, false))} · ${monthEvs.length}</h2></div>
      <div class="card-list">${monthEvs.map((e) => row(e)).join('') || '<div class="tray-empty">No dated events this month.</div>'}</div>
    </section>`;
  }

  return `<div class="cal-head">
      <h3>${esc(monthName(ym))}</h3>
      <div class="cal-nav">
        <button class="btn icon-btn" data-cal="-1" aria-label="Previous month" ${ym <= minMonth ? 'disabled' : ''}>${ICON.left}</button>
        <button class="btn btn-sm" data-cal="0" style="height:36px">Today</button>
        <button class="btn icon-btn" data-cal="1" aria-label="Next month" ${ym >= maxMonth ? 'disabled' : ''}>${ICON.right}</button>
      </div>
    </div>
    <div class="cal"><div class="cal-grid">${dows}${cells}</div></div>
    <div class="cal-below">${dayPanel}${tray}</div>`;
}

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
  if (lt) facts.push(`<div class="fact">${ICON.clock}<div><div>Starts ${esc(lt.time)}</div><div class="label">${esc(lt.day)} · your time</div></div></div>`);
  if (e.location) facts.push(`<div class="fact">${ICON.pin}<div>${esc(e.location)}</div></div>`);
  if (src) facts.push(`<div class="fact">${ICON.link}<div><a href="${esc(src)}" target="_blank" rel="noopener noreferrer">${esc(e.sourceName || host)}</a><div class="label">${esc(host)}</div></div></div>`);
  if (e.previousStart) facts.push(`<div class="fact">${ICON.info}<div>Date changed — previously ${esc(fmt(e.previousStart, { month: 'short', day: 'numeric', year: 'numeric' }))}</div></div>`);

  const exportable = isExportable(e);
  const verified = e.verifiedAt ? `Double-checked ${new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, month: 'short', day: 'numeric' }).format(new Date(e.verifiedAt))}.` : '';

  const drawer = $('#drawer');
  drawer.innerHTML = `
    <div class="drawer-top">
      <span class="hero-topic"><span class="dot" style="--c:${esc(t.color)}"></span>${esc(t.name)}</span>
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

// ---------------------------------------------------------------- admin
async function api(path, body, method = 'POST') {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': state.pin || '' },
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  let data = {};
  try { data = await res.json(); } catch { /* */ }
  if (res.status === 401) { lock(); throw new Error('Wrong PIN'); }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function openPin() {
  openModal(`<form class="modal-inner" id="pinForm" style="max-width:360px;margin:0 auto">
    <h2>Unlock editing</h2>
    <p>Enter your PIN to edit topics or run an update.</p>
    <input class="input pin-input" id="pinInput" type="password" inputmode="numeric" autocomplete="current-password" required aria-label="PIN">
    <div class="error" id="pinError"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-modal-close>Cancel</button><button class="btn btn-primary" type="submit">Unlock</button></div>
  </form>`);
  $('#pinInput').focus();
}

function lock() {
  state.pin = null;
  session.set('pin', null);
  render();
}

function renderAdminBar() {
  const bar = $('#adminBar');
  const unlocked = Boolean(state.pin);
  $('#editLabel').textContent = unlocked ? 'Editing' : 'Edit';
  if (!unlocked) { bar.hidden = true; return; }
  bar.hidden = false;
  const r = state.run;
  let status = 'Editing unlocked.';
  if (r?.status && r.status !== 'completed') status = '<span class="spinner"></span> Update in progress — this takes a few minutes…';
  else if (r?.conclusion === 'failure') status = `Last update failed. <a href="${esc(safeUrl(r.url) || '#')}" target="_blank" rel="noopener">See details</a>`;
  else if (state.waitingForData) status = '<span class="spinner"></span> Update finished — publishing new data…';
  bar.innerHTML = `<div class="status">${status}</div>
    <div class="actions">
      <button class="btn btn-sm" data-admin="topics">Manage topics</button>
      <button class="btn btn-sm btn-primary" data-admin="update" ${(r?.status && r.status !== 'completed') || state.waitingForData ? 'disabled' : ''}>Update all</button>
      <button class="btn btn-sm btn-ghost" data-admin="lock">Lock</button>
    </div>`;
}

let pollTimer = null;
async function pollStatus(startedAt) {
  clearTimeout(pollTimer);
  let latest = state.run;
  try {
    const s = await fetch('/api/status', { cache: 'no-store' }).then((r) => r.json());
    latest = s.run || null;
  } catch { /* offline */ }
  // Right after starting, GitHub may still list the previous run; keep showing "queued" until the new one appears.
  const stale = startedAt && (!latest || new Date(latest.createdAt) < new Date(startedAt) - 60000);
  state.run = stale ? { status: 'queued' } : latest;
  const running = state.run && state.run.status !== 'completed';
  if (running || stale) {
    renderAdminBar();
    pollTimer = setTimeout(() => pollStatus(stale ? startedAt : null), 10000);
    return;
  }
  if (startedAt || state.waitingForData) {
    if (state.run?.conclusion === 'success') waitForNewData(state.generatedAt, Date.now());
  }
  renderAdminBar();
}

async function waitForNewData(prevGenerated, since) {
  state.waitingForData = true;
  renderAdminBar();
  await loadData();
  if (state.generatedAt !== prevGenerated || Date.now() - since > 4 * 60000) {
    state.waitingForData = false;
    render();
    toast(state.generatedAt !== prevGenerated ? 'Events updated.' : 'No changes found this time.');
    return;
  }
  pollTimer = setTimeout(() => waitForNewData(prevGenerated, since), 15000);
}

let starting = false;
async function startUpdate(topic) {
  if (starting) return;
  starting = true;
  state.run = { status: 'queued' };
  renderAdminBar();
  try {
    const { startedAt } = await api('/api/refresh', topic ? { topic } : {});
    toast(topic ? 'Refreshing this topic — a few minutes.' : 'Update started — a few minutes.');
    pollStatus(startedAt);
  } catch (e) {
    toast(e.message, 5000);
    pollStatus();
  } finally { starting = false; }
}

// Topic editor
let draft = [];
function openTopics() {
  draft = state.topics.map((t) => ({ ...t }));
  renderTopicEditor();
}

const PALETTE = ['#0EA5A4', '#E11D48', '#F59E0B', '#6366F1', '#2563EB', '#8B5CF6', '#16A34A', '#DB2777', '#EA580C', '#0891B2'];

function renderTopicEditor(openId) {
  const cards = draft.map((t, i) => {
    const m = state.meta[t.id];
    const metaText = m?.lastError ? 'Last check failed' : (m?.count !== undefined ? `${m.count} event${m.count === 1 ? '' : 's'}` : 'Not researched yet');
    return `<details class="topic-card" data-i="${i}" ${openId === t.id || (!t.id && i === draft.length - 1) ? 'open' : ''}>
      <summary><span class="dot" style="--c:${esc(t.color)}"></span><span class="name">${esc(t.name || 'New topic')}</span><span class="meta">${t.enabled === false ? 'Hidden · ' : ''}${esc(metaText)}</span>${ICON.chev}</summary>
      <div class="topic-grid">
        <div class="field"><label>Name</label><input class="input" data-f="name" value="${esc(t.name)}" maxlength="60"></div>
        <div class="field"><label>Colour</label><input class="input" type="color" data-f="color" value="${esc(t.color || '#64748B')}"></div>
      </div>
      <div class="field"><label>What counts as a key event <span class="hint">— plain English; be specific</span></label>
        <textarea class="input" data-f="rules" maxlength="1500" style="min-height:120px">${esc(t.rules)}</textarea></div>
      <div class="field"><label>What to ignore</label>
        <textarea class="input" data-f="ignore" maxlength="1000" style="min-height:64px">${esc(t.ignore)}</textarea></div>
      <div class="topic-tools">
        <label class="switch"><input type="checkbox" data-f="enabled" ${t.enabled !== false ? 'checked' : ''}> Show and track this topic</label>
        <span style="display:flex;gap:6px">
          <button type="button" class="btn btn-sm btn-ghost btn-danger" data-remove="${i}">Remove</button>
          ${t.id ? `<button type="button" class="btn btn-sm" data-save-refresh="${esc(t.id)}">Save &amp; refresh this topic</button>` : ''}
        </span>
      </div>
    </details>`;
  }).join('');
  openModal(`<div class="modal-inner">
      <h2>Topics</h2>
      <p>Describe each topic in plain English. After changing the rules, use "Save &amp; refresh" so the researcher re-checks that topic with the new rules.</p>
      <div id="topicCards">${cards}</div>
      <button type="button" class="btn btn-block" data-add-topic>+ Add topic</button>
      <div class="error" id="topicError" style="margin-top:10px"></div>
    </div>
    <div class="modal-foot"><button class="btn" data-modal-close>Cancel</button><button class="btn btn-primary" data-save-topics>Save changes</button></div>`, { wide: true });
}

function readTopicForm() {
  document.querySelectorAll('#topicCards .topic-card').forEach((card) => {
    const t = draft[Number(card.dataset.i)];
    card.querySelectorAll('[data-f]').forEach((inp) => {
      t[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value;
    });
  });
}

async function saveTopics(refreshId) {
  readTopicForm();
  const err = $('#topicError');
  err.textContent = '';
  const btns = document.querySelectorAll('[data-save-topics],[data-save-refresh]');
  btns.forEach((b) => { b.disabled = true; });
  try {
    const { topics } = await api('/api/topics', { topics: draft });
    state.topics = topics;
    closeModal();
    render();
    if (refreshId) await startUpdate(refreshId);
    else toast('Topics saved. Use "Update all" or a topic\'s refresh to research the changes.', 5000);
  } catch (e) {
    err.textContent = e.message;
  } finally {
    btns.forEach((b) => { b.disabled = false; });
  }
}

// ---------------------------------------------------------------- events
function setView(v) {
  state.view = v;
  store.set('view', v);
  render();
}

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('button, [data-event], [data-day], a, tr[data-event]');
  if (!el) return;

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
    state.calMonth = n === 0 ? today.slice(0, 7) : monthShift(state.calMonth, n);
    state.calDay = n === 0 ? today : null;
    return render();
  }
  if (el.dataset.event) { ev.stopPropagation(); return openEvent(el.dataset.event); }
  if (el.dataset.day) {
    state.calDay = state.calDay === el.dataset.day ? null : el.dataset.day;
    if (el.dataset.day.slice(0, 7) !== state.calMonth) state.calMonth = el.dataset.day.slice(0, 7);
    return render();
  }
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
  if (el.id === 'editBtn') return state.pin ? openTopics() : openPin();
  if (el.dataset.admin === 'topics') return openTopics();
  if (el.dataset.admin === 'update') return startUpdate();
  if (el.dataset.admin === 'lock') return lock();
  if (el.dataset.addTopic !== undefined) {
    readTopicForm();
    draft.push({ id: '', name: '', color: PALETTE[draft.length % PALETTE.length], enabled: true, rules: '', ignore: '' });
    renderTopicEditor();
    $('#topicCards .topic-card:last-child [data-f="name"]')?.focus();
    return;
  }
  if (el.dataset.remove !== undefined) {
    readTopicForm();
    const t = draft[Number(el.dataset.remove)];
    if (!confirm(`Remove "${t.name || 'this topic'}"? Its events will disappear after the next save and update.`)) return;
    draft.splice(Number(el.dataset.remove), 1);
    return renderTopicEditor();
  }
  if (el.dataset.saveTopics !== undefined) return saveTopics();
  if (el.dataset.saveRefresh) return saveTopics(el.dataset.saveRefresh);
});

document.addEventListener('submit', async (ev) => {
  if (ev.target.id !== 'pinForm') return;
  ev.preventDefault();
  const pin = $('#pinInput').value.trim();
  const btn = ev.target.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    state.pin = pin;
    await api('/api/auth');
    session.set('pin', pin);
    closeModal();
    render();
    pollStatus();
    toast('Editing unlocked.');
  } catch (e) {
    state.pin = null;
    $('#pinError').textContent = e.message === 'Wrong PIN' ? 'That PIN didn\'t match.' : e.message;
  } finally { btn.disabled = false; }
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') closeDrawer();
  if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches('tr[data-event], .cal-cell, .pill')) {
    ev.preventDefault();
    ev.target.click();
  }
  if (ev.key === '/' && !ev.target.matches('input, textarea')) { ev.preventDefault(); $('#search').focus(); }
});
$('#scrim').addEventListener('click', closeDrawer);
$('#search').addEventListener('input', (ev) => { state.query = ev.target.value; render(); });
$('#modal').addEventListener('click', (ev) => { if (ev.target.id === 'modal') closeModal(); });

// ---------------------------------------------------------------- boot
(async function boot() {
  await loadData();
  render();
  if (state.pin) pollStatus();
})();
