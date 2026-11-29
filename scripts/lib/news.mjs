// Pure rules for the news feed: what a headline must look like, how old it may be, how many each category keeps.
import { createHash } from 'node:crypto';
import { isHttpUrl } from './validate.mjs';
import { isISODate, addDays } from '../../lib/dates.mjs';

export const MAX_AGE_DAYS = 21; // older headlines are dropped
export const PER_TOPIC = 5; // most relevant headlines kept per category

const clean = (v, max) => {
  if (v === undefined || v === null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};

/** The same article reached by two links (tracking tags, #fragments, trailing slash) counts once. */
export function urlKey(u) {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|cmp$)/i.test(k)) x.searchParams.delete(k);
    x.hash = '';
    return `${x.hostname.replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${x.search}`.toLowerCase();
  } catch { return String(u).toLowerCase(); }
}

export const newsId = (topicId, url) => `${topicId}--${createHash('sha1').update(urlKey(url)).digest('hex').slice(0, 10)}`;

/** Check one headline. Returns { item } or { reason }. */
export function cleanNewsItem(raw, topicId, { today, eventIds = null }) {
  if (!raw || typeof raw !== 'object') return { reason: 'not an object' };
  const title = clean(raw.title, 160);
  if (!title || title.length < 8) return { reason: 'missing or too short title' };
  if (!isHttpUrl(raw.url) || !/^https:\/\//i.test(String(raw.url).trim())) return { reason: 'needs a https link to the article' };
  const url = String(raw.url).trim();
  const publishedAt = String(raw.publishedAt || '').slice(0, 10);
  if (!isISODate(publishedAt)) return { reason: 'missing or invalid publishedAt (YYYY-MM-DD)' };
  if (publishedAt > addDays(today, 1)) return { reason: 'dated in the future' };
  if (publishedAt < addDays(today, -MAX_AGE_DAYS)) return { reason: `older than ${MAX_AGE_DAYS} days` };
  const source = clean(raw.source, 60);
  if (!source) return { reason: 'missing source (publisher name)' };
  const summary = clean(raw.summary, 240);
  if (!summary || summary.length < 20) return { reason: 'missing summary (one plain sentence, in your own words)' };
  const item = { id: newsId(topicId, url), topicId, title, source, url, publishedAt, summary };
  const sub = clean(raw.sub, 40);
  if (sub) item.sub = sub;
  const eventId = clean(raw.eventId, 160);
  if (eventId && (!eventIds || eventIds.has(eventId))) item.eventId = eventId; // links the story to an event on the site
  return { item };
}

/**
 * Merge a fresh set into the saved news.
 * A topic named in `incoming` is replaced by its new valid headlines (kept as-is if none are valid);
 * everything else is kept until it is too old. Newest first, at most PER_TOPIC per category.
 */
export function mergeNews(existing, incomingByTopic, { today, topicIds }) {
  const byTopic = new Map();
  for (const it of existing) if (topicIds.has(it.topicId)) (byTopic.get(it.topicId) || byTopic.set(it.topicId, []).get(it.topicId)).push(it);
  for (const [tid, items] of Object.entries(incomingByTopic)) if (items.length) byTopic.set(tid, items);
  const out = [];
  const seenUrl = new Set();
  const seenTitle = new Set();
  for (const [, items] of byTopic) {
    const fresh = items
      .filter((it) => it.publishedAt >= addDays(today, -MAX_AGE_DAYS))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title));
    let kept = 0;
    for (const it of fresh) {
      const uk = urlKey(it.url);
      const tk = it.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (seenUrl.has(uk) || seenTitle.has(tk)) continue;
      if (kept >= PER_TOPIC) break;
      seenUrl.add(uk); seenTitle.add(tk); kept++;
      out.push(it);
    }
  }
  return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.topicId.localeCompare(b.topicId));
}
