// Keeping the Going / Maybe / Not going answers the same on every device.
// An answer is { v: 'going' | 'maybe' | 'no' | null, t: milliseconds }. null means "cleared" and is kept so a clear spreads too.
// Two copies of the same event are merged by the newest t. Shared by the page and by api/rsvp.js.

export const SYNC_KEY_RE = /^[a-f0-9]{32}$/;
export const VALUES = ['going', 'maybe', 'no'];
const ID_RE = /^[\w.#:-]{1,160}$/;
const MAX_ITEMS = 3000;

/** Check what arrived: a map id -> { v, t }. Anything malformed is dropped. */
export function cleanItems(obj, now = Date.now()) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  let n = 0;
  for (const [id, it] of Object.entries(obj)) {
    if (n >= MAX_ITEMS) break;
    if (!ID_RE.test(id) || !it || typeof it !== 'object') continue;
    const v = it.v === null || VALUES.includes(it.v) ? it.v : undefined;
    const t = Number(it.t);
    if (v === undefined || !Number.isFinite(t) || t <= 0 || t > now + 864e5) continue;
    out[id] = { v, t: Math.round(t) };
    n++;
  }
  return out;
}

/** Newest answer wins for each event. Returns the merged map and whether `base` changed. */
export function mergeItems(base, incoming) {
  const merged = { ...base };
  let changed = false;
  for (const [id, it] of Object.entries(incoming)) {
    const cur = merged[id];
    if (!cur || it.t > cur.t || (it.t === cur.t && it.v !== cur.v && it.v !== null)) { merged[id] = it; changed = true; }
  }
  return { merged, changed };
}

/** What a device sends: its answers plus the times they were given (and cleared ones). */
export function toItems(rsvp, times) {
  const items = {};
  for (const [id, t] of Object.entries(times || {})) items[id] = { v: rsvp[id] || null, t };
  for (const [id, v] of Object.entries(rsvp || {})) if (!items[id]) items[id] = { v, t: 1 }; // answers from before sync existed: oldest possible
  return items;
}

/** Pull the 32-character code out of a pasted link or code. */
export function parseSyncCode(text) {
  const m = String(text || '').toLowerCase().match(/[a-f0-9]{32}/);
  return m ? m[0] : null;
}

/**
 * The server side. `store` has read(key) and write(key, items) (both async). Returns { status, body }.
 * The code (key) never appears in a URL or a log: it travels in the request body.
 */
export async function handleRsvp(body, store, now = Date.now()) {
  if (!store) return { status: 501, body: { error: 'not_configured' } };
  const key = body && typeof body.k === 'string' ? body.k : '';
  if (!SYNC_KEY_RE.test(key)) return { status: 400, body: { error: 'bad_code' } };
  const incoming = cleanItems(body.items, now);
  let current = {};
  try { current = cleanItems(await store.read(key), now + 864e5 * 400); } catch (e) { return { status: 502, body: { error: 'read_failed' } }; }
  const { merged, changed } = mergeItems(current, incoming);
  if (changed) { try { await store.write(key, merged); } catch (e) { return { status: 502, body: { error: 'write_failed' } }; } }
  return { status: 200, body: { items: merged } };
}
