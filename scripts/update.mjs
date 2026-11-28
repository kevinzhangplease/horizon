#!/usr/bin/env node
// The "researcher": asks Gemini (with Google Search) for each topic's key events,
// then runs deterministic checks, merges with saved data and writes the files.
//
// Usage:
//   node scripts/update.mjs                 # all enabled topics
//   node scripts/update.mjs --topic f1      # one topic
//   node scripts/update.mjs --dry-run --fixture tests/fixtures/gemini-sample.json [--out file]
//
// Env: GEMINI_API_KEY (required unless --fixture), GEMINI_MODEL (optional)

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { todayIn, windowFor } from '../lib/dates.mjs';
import { buildICS } from '../lib/ics.mjs';
import { normalizeEvent, extractJsonArray } from './lib/validate.mjs';
import { mergeTopic, applyVerdicts, applyLinkResults, sortEvents, isPast } from './lib/merge.mjs';
import { rankModels, classifyError, errorSummary, quotaDetails } from './lib/gemini.mjs';
import { askClaude, emptyUsage, costOf, CLAUDE_MODEL } from './lib/claude.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOPICS_FILE = path.join(ROOT, 'data/topics.json');
const EVENTS_FILE = path.join(ROOT, 'data/events.json');
const ICS_FILE = path.join(ROOT, 'calendar.ics');

// Only used if Google's model list can't be read. The real choice is made by asking the API.
const FALLBACK_MODELS = ['gemini-flash-latest'];
const PROVIDER = process.env.LLM_PROVIDER || (process.env.ANTHROPIC_API_KEY ? 'claude' : 'gemini');
const PAUSE_MS = Number(process.env.GEMINI_PAUSE_MS || (PROVIDER === 'claude' ? 3000 : 7000)); // gentle on rate limits
const MAX_SPEND_USD = Number(process.env.MAX_SPEND_USD || 3); // Claude only: stop starting new topics past this estimate
const spend = emptyUsage();
const VERIFY_BATCH = 12;
const TIME_BUDGET_MS = Number(process.env.TIME_BUDGET_MIN || 22) * 60000; // stop starting new topics after this

// ---------- args ----------
const args = process.argv.slice(2);
const argVal = (name) => { const i = args.indexOf(name); return i === -1 ? null : args[i + 1]; };
const DRY_RUN = args.includes('--dry-run');
const ONLY_TOPIC = (argVal('--topic') || process.env.TOPIC || '').trim() || null;
const FIXTURE = argVal('--fixture');
const OUT = argVal('--out');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// ---------- Gemini ----------
let fixture = null;
let workingModel = null;

// One entry point for the researcher: Claude (if a key is set) or Gemini.
async function askModel(prompt, fixtureKey, kind = 'research') {
  if (fixture || PROVIDER !== 'claude') return askGemini(prompt, fixtureKey);
  return askClaude(prompt, { maxSearches: kind === 'verify' ? 4 : 8, usage: spend });
}

async function askGemini(prompt, fixtureKey) {
  if (fixture) {
    let text = fixture[fixtureKey];
    if (text === '*agree-all*') { // test helper: agree with every id in the prompt
      text = JSON.stringify([...prompt.matchAll(/"id":"([^"]+)"/g)].map((m) => ({ id: m[1], verdict: 'agree' })));
    }
    if (text === undefined) throw new Error(`fixture has no entry for "${fixtureKey}"`);
    return { text: typeof text === 'string' ? text : JSON.stringify(text), groundedHosts: new Set() };
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const models = await candidateModels(key);
  if (!models.length) throw new Error('No usable Gemini model is available for this API key');

  let lastErr;
  let quotaRefusals = 0;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await callGemini(key, model, prompt, true);
      if (res.ok) {
        if (workingModel !== model) log(`   (using model ${model})`);
        workingModel = model;
        const data = await res.json();
        const cand = data.candidates?.[0];
        const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
        const groundedHosts = new Set();
        for (const ch of cand?.groundingMetadata?.groundingChunks || []) {
          const t = ch.web?.title || '';
          if (t) groundedHosts.add(t.toLowerCase().replace(/^www\./, ''));
        }
        return { text, groundedHosts };
      }
      const body = await res.text();
      const summary = errorSummary(body);
      lastErr = new Error(`Gemini ${model} HTTP ${res.status}: ${summary}`);
      const { action, waitMs, noQuota } = classifyError(res.status, body);
      if (action === 'fatal') { lastErr.fatal = true; throw lastErr; }
      if (action === 'next-model') {
        if (noQuota) { quotaRefusals++; await diagnoseQuota(key, model, body); }
        log(`   … ${model} unavailable (${res.status}: ${summary.slice(0, 120)}) — trying another model`);
        break;
      }
      if (attempt === 2) break;
      log(`   … Gemini busy (${res.status}), retrying in ${Math.round(waitMs / 1000)}s`);
      await sleep(waitMs);
    }
    unusable.add(model); // don't try this model again for the rest of the run
    if (workingModel === model) workingModel = null;
  }
  if (quotaRefusals && unusable.size >= modelList.length) {
    lastErr = new Error('Google refused every model for this API key: no free allowance left (or none available). '
      + 'See "Diagnosis" lines above. Nothing was changed on the site.');
    lastErr.fatal = true;
  }
  throw lastErr || new Error('Gemini request failed');
}

function callGemini(key, model, prompt, withSearch) {
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
      generationConfig: { temperature: 0.1 },
    }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
}

// The first time a model says "no quota", explain exactly which limit, and whether
// it's the web-search feature or the key itself (by trying once without web search).
let diagnosed = false;
async function diagnoseQuota(key, model, body) {
  if (diagnosed) return;
  diagnosed = true;
  log(`   Diagnosis: quota hit → ${quotaDetails(body) || 'Google gave no details'}`);
  const plain = await callGemini(key, model, 'Reply with the single word OK.', false);
  if (plain.ok) {
    log('   Diagnosis: the same model WORKS without web search → the free tier does not include "Grounding with Google Search" for this key.');
  } else {
    const b = await plain.text();
    log(`   Diagnosis: the model is refused even without web search (HTTP ${plain.status}: ${errorSummary(b).slice(0, 140)}) → this key/project has no free allowance.`);
  }
}

// Ask Google which models this key can use (once per run), best first.
const unusable = new Set();
let modelList = null;
async function candidateModels(key) {
  if (modelList === null) {
    modelList = [];
    if (process.env.GEMINI_MODEL) modelList.push(process.env.GEMINI_MODEL.trim());
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
        headers: { 'x-goog-api-key': key },
      });
      if (res.ok) {
        const ranked = rankModels((await res.json()).models);
        modelList.push(...ranked);
        log(`Models available to this key (best first): ${ranked.slice(0, 5).join(', ') || 'none found'}`);
      } else {
        log(`Could not list models (HTTP ${res.status}: ${errorSummary(await res.text())})`);
      }
    } catch (e) {
      log(`Could not list models: ${e.message}`);
    }
    modelList.push(...FALLBACK_MODELS);
    modelList = [...new Set(modelList)];
  }
  const usable = modelList.filter((m) => !unusable.has(m));
  return workingModel && !unusable.has(workingModel)
    ? [workingModel, ...usable.filter((m) => m !== workingModel)]
    : usable;
}

function researchPrompt(topic, today, windowEnd) {
  return `You are a meticulous research assistant building a personal calendar of MAJOR upcoming events.
Today is ${today}. Find every event for the topic below that starts between ${today} and ${windowEnd} (inclusive), or is already under way today.
Use Google Search and prefer OFFICIAL sources (governing bodies, organisers, election authorities, space agencies, company newsrooms).

TOPIC: ${topic.name}
WHAT COUNTS AS A KEY EVENT: ${topic.rules}
WHAT TO IGNORE: ${topic.ignore || '(nothing specified)'}

Status rules — follow strictly, never guess:
- "confirmed": the exact date is officially published. "sourceUrl" must be the specific page that states the date.
- "tentative": a date is reported or provisional but not officially final. Give "start" and explain in "expectedWindow".
- "tbd": the event is expected in the window but no date has been announced. Set "start" to null and give "expectedMonth" (YYYY-MM, your best estimate from past editions) and "expectedWindow" (e.g. "Expected early June 2027 — date not announced").
Do NOT invent dates. If unsure, use "tbd".

Return ONLY a JSON array (no prose), each item exactly:
{"title": string, "status": "confirmed"|"tentative"|"tbd", "start": "YYYY-MM-DD"|null, "end": "YYYY-MM-DD"|null,
 "startTimeUtc": "HH:MM"|null, "expectedMonth": "YYYY-MM"|null, "expectedWindow": string|null,
 "location": string|null, "sourceUrl": string|null, "sourceName": string|null, "notes": string|null}
Keep titles short and specific (e.g. "Monaco Grand Prix", "Super Bowl LXII", "Apple WWDC 2027"). "notes" is one short sentence or null.`;
}

function verifyPrompt(items, today) {
  return `Today is ${today}. Using Google Search, independently check each event date below against an official or highly reputable source.
For each item answer "agree" only if you find the same start date (and end date, if given). Answer "disagree" if a source gives a different date, otherwise "unsure".
${JSON.stringify(items, null, 0)}
Return ONLY a JSON array of {"id": string, "verdict": "agree"|"disagree"|"unsure", "note": string|null}.`;
}

// ---------- link checks ----------
async function checkUrl(url, groundedHosts) {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  const grounded = [...groundedHosts].some((h) => host === h || host.endsWith(`.${h}`));
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HorizonEventsTracker/1.0)', Accept: 'text/html,*/*' },
    });
    clearTimeout(timer);
    res.body?.cancel?.();
    const blockedButExists = [401, 403, 405, 429, 451, 999].includes(res.status);
    return { ok: res.status < 400 || blockedButExists, finalUrl: res.url || url, status: res.status };
  } catch (e) {
    // Network hiccup: trust it only if Google Search actually cited that site.
    return { ok: grounded, finalUrl: url, status: 0 };
  }
}

// ---------- main ----------
async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}

async function main() {
  if (process.env.FETCH_MOCK) await import(path.resolve(process.env.FETCH_MOCK)); // tests only
  if (FIXTURE) fixture = JSON.parse(await readFile(path.resolve(FIXTURE), 'utf8'));
  const runAt = new Date().toISOString();
  const today = process.env.TODAY || todayIn();
  const window = windowFor(today);

  const topicsDoc = await readJson(TOPICS_FILE, { topics: [] });
  const saved = await readJson(EVENTS_FILE, { events: [], topics: {} });
  const topics = topicsDoc.topics || [];
  const topicIds = new Set(topics.map((t) => t.id));
  const meta = { ...(saved.topics || {}) };

  const targets = topics.filter((t) => t.enabled !== false && (!ONLY_TOPIC || t.id === ONLY_TOPIC));
  if (ONLY_TOPIC && !targets.length) throw new Error(`No enabled topic with id "${ONLY_TOPIC}"`);

  // Start from saved events, minus deleted topics and anything already over.
  let all = (saved.events || []).filter((e) => topicIds.has(e.topicId) && !isPast(e, today));
  const before = all.length;
  log(`Horizon update · today ${today} · window to ${window.end} · ${targets.length} topic(s) · AI: ${fixture ? 'sample data' : PROVIDER === 'claude' ? CLAUDE_MODEL : 'Gemini'}`);

  const topicsById = Object.fromEntries(topics.map((t) => [t.id, t]));
  const eventsOut = OUT ? path.resolve(OUT) : EVENTS_FILE;
  let successes = 0;
  // Save after every topic, so a slow or interrupted run never loses finished work.
  async function save() {
    for (const id of Object.keys(meta)) if (!topicIds.has(id)) delete meta[id];
    const sorted = sortEvents(all);
    const doc = { generatedAt: successes ? runAt : (saved.generatedAt || null), window, topics: meta, events: sorted };
    if (DRY_RUN && !OUT) return sorted;
    await writeFile(eventsOut, JSON.stringify(doc, null, 2) + '\n');
    if (!DRY_RUN) await writeFile(ICS_FILE, buildICS(sorted, topicsById));
    return sorted;
  }

  const started = Date.now();
  let failures = 0;
  let skipped = 0;
  for (const [idx, topic] of targets.entries()) {
    if (!fixture && Date.now() - started > TIME_BUDGET_MS) {
      skipped = targets.length - idx;
      log(`\n⏱ Time budget reached — skipping ${skipped} topic(s) this run (their previous events are kept).`);
      break;
    }
    if (PROVIDER === 'claude' && !fixture && costOf(spend) > MAX_SPEND_USD) {
      skipped = targets.length - idx;
      log(`\n💲 Spending cap reached (~$${costOf(spend).toFixed(2)} of $${MAX_SPEND_USD}) — skipping ${skipped} topic(s); their previous events are kept.`);
      break;
    }
    if (idx > 0) await sleep(fixture ? 0 : PAUSE_MS);
    log(`\n▶ ${topic.name}`);
    const prevMeta = meta[topic.id] || {};
    meta[topic.id] = { ...prevMeta, lastAttempt: runAt };
    try {
      const { text, groundedHosts } = await askModel(researchPrompt(topic, today, window.end), topic.id, 'research');
      const rawItems = extractJsonArray(text);
      if (!rawItems) throw new Error('Could not read a JSON list from the AI answer');

      const fresh = [];
      const rejected = {};
      for (const raw of rawItems) {
        const { event, reason } = normalizeEvent(raw, topic.id, { today, windowEnd: window.end });
        if (event) fresh.push(event); else rejected[reason] = (rejected[reason] || 0) + 1;
      }

      // Link checks (confirmed events only matter, but cheap enough to check all).
      if (!fixture) {
        const urls = [...new Set(fresh.map((e) => e.sourceUrl).filter(Boolean))];
        const results = new Map();
        await Promise.all(urls.map(async (u) => results.set(u, await checkUrl(u, groundedHosts))));
        applyLinkResults(fresh, results);
      }

      // If the rules were edited since the last good run, don't carry over old leftovers.
      const rulesChanged = topic.updatedAt && prevMeta.lastSuccess && topic.updatedAt > prevMeta.lastSuccess;
      const oldForTopic = rulesChanged ? [] : all.filter((e) => e.topicId === topic.id);
      const { events, changed, stats } = mergeTopic(oldForTopic, fresh, { today, runAt });

      // Second opinion for new or moved confirmed dates.
      for (let i = 0; i < changed.length; i += VERIFY_BATCH) {
        const batch = changed.slice(i, i + VERIFY_BATCH);
        await sleep(fixture ? 0 : PAUSE_MS);
        try {
          const items = batch.map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end }));
          const { text: vText } = await askModel(verifyPrompt(items, today), 'verify', 'verify');
          applyVerdicts(batch, extractJsonArray(vText) || [], runAt);
        } catch (e) {
          log(`   ! second check failed: ${e.message}`);
          applyVerdicts(batch, [], runAt);
        }
      }

      all = all.filter((e) => e.topicId !== topic.id).concat(events);
      const counts = events.reduce((m, e) => ({ ...m, [e.status]: (m[e.status] || 0) + 1 }), {});
      meta[topic.id] = { ...meta[topic.id], lastSuccess: runAt, lastError: null, count: events.length };
      log(`   AI items: ${rawItems.length} · accepted: ${fresh.length} · rejected: ${JSON.stringify(rejected)}`);
      log(`   kept from before: ${stats.keptFromBefore} · dropped (no longer reported): ${stats.droppedMissing}`);
      log(`   double-checked: ${changed.length} · result: ${JSON.stringify(counts)}`);
      if (PROVIDER === 'claude' && !fixture) log(`   spend so far: ~$${costOf(spend).toFixed(2)} (${spend.searches} searches, ${spend.input + spend.cacheRead} tokens in, ${spend.output} out)`);
      successes++;
      await save();
    } catch (e) {
      failures++;
      meta[topic.id] = { ...meta[topic.id], lastError: e.message.slice(0, 300) };
      log(`   ✗ failed, keeping previous events for this topic: ${e.message}`);
      if (e.fatal) { log('Stopping this run early (see the reason above).'); skipped = targets.length - idx - 1; break; }
    }
  }

  const sorted = await save();
  if (PROVIDER === 'claude' && !fixture) log(`\nEstimated cost of this run: ~$${costOf(spend).toFixed(2)} (${spend.searches} web searches, ${spend.calls} requests).`);
  log(`\nTotal events: ${before} before → ${sorted.length} after · ${successes} topic(s) updated, ${failures} failed, ${skipped} skipped.`);
  if (DRY_RUN && !OUT) log('(dry run — nothing written)');
  else log(`Wrote ${path.relative(ROOT, eventsOut)}${DRY_RUN ? '' : ' and calendar.ics'}`);
  return successes === 0 && targets.length > 0;
}

main()
  .then((allFailed) => { process.exitCode = allFailed ? 1 : 0; })
  .catch((e) => { console.error(e); process.exitCode = 1; });
