// Research via Claude (Anthropic API) with the built-in web search tool.
// Used when ANTHROPIC_API_KEY is set; otherwise the researcher falls back to Gemini.

import Anthropic from '@anthropic-ai/sdk';

export const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';

// Published prices (USD): Sonnet 5.5 tokens per million, web search per request.
export const PRICE = { inPerM: 2, outPerM: 10, cacheReadPerM: 0.1, perSearch: 0.01 };

export function emptyUsage() {
  return { input: 0, output: 0, cacheRead: 0, searches: 0, calls: 0 };
}

export function addUsage(total, u) {
  total.calls += 1;
  total.input += u?.input_tokens || 0;
  total.output += u?.output_tokens || 0;
  total.cacheRead += u?.cache_read_input_tokens || 0;
  total.searches += u?.server_tool_use?.web_search_requests || 0;
}

export function costOf(t) {
  return (t.input * PRICE.inPerM + t.output * PRICE.outPerM + t.cacheRead * PRICE.cacheReadPerM) / 1e6
    + t.searches * PRICE.perSearch;
}

/** Plain text of a reply (ignores search blocks; keeps only the model's own text). */
export function textFromContent(content) {
  return (content || []).filter((b) => b.type === 'text').map((b) => b.text || '').join('');
}

/** Hostnames of every page the web search returned (used to trust a source link if the check can't reach it). */
export function hostsFromContent(content) {
  const hosts = new Set();
  const add = (u) => { try { hosts.add(new URL(u).hostname.toLowerCase().replace(/^www\./, '')); } catch { /* skip */ } };
  for (const b of content || []) {
    if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      for (const r of b.content) if (r?.url) add(r.url);
    }
    if (b.type === 'text') for (const c of b.citations || []) if (c?.url) add(c.url);
  }
  return hosts;
}

/** Search-level errors come back inside a normal reply; report them so the log explains thin results. */
export function searchErrors(content) {
  const codes = [];
  for (const b of content || []) {
    if (b.type === 'web_search_tool_result' && b.content && !Array.isArray(b.content)) {
      codes.push(b.content.error_code || 'unknown');
    }
  }
  return codes;
}

/** Turn an SDK error into { fatal, message } with a plain-English reason. */
export function describeError(e) {
  const status = e?.status;
  const msg = String(e?.message || e);
  if (status === 401) return { fatal: true, message: 'Anthropic rejected the API key (401). Check the ANTHROPIC_API_KEY secret.' };
  if (status === 403) return { fatal: true, message: 'Anthropic refused this key (403): it may lack permission for this workspace.' };
  if (status === 400 && /credit balance|billing|purchase credits/i.test(msg)) {
    return { fatal: true, message: 'Anthropic says the account has no credit left. Add credit in the Anthropic Console (Settings → Billing), then run again.' };
  }
  if (status === 400 && /web search/i.test(msg) && /not enabled|disabled/i.test(msg)) {
    return { fatal: true, message: 'Web search is switched off for this Anthropic organization. An admin can enable it in the Console (Settings → Capabilities).' };
  }
  if (status === 400 || status === 404) return { fatal: true, message: `Anthropic rejected the request (${status}): ${msg.slice(0, 200)}` };
  return { fatal: false, message: `Anthropic ${status || 'network'} error: ${msg.slice(0, 200)}` };
}

let client = null;
function getClient() {
  // Created lazily so tests can install a fake fetch first.
  if (!client) client = new Anthropic({ maxRetries: 4 }); // reads ANTHROPIC_API_KEY; retries 429/5xx itself
  return client;
}

/**
 * Ask Claude a question with web search.
 * @returns {{ text: string, groundedHosts: Set<string> }}
 */
export async function askClaude(prompt, { maxSearches = 8, usage } = {}) {
  const messages = [{ role: 'user', content: prompt }];
  const hosts = new Set();
  let text = '';
  try {
    for (let turn = 0; turn < 5; turn++) {
      const response = await getClient().messages.create({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        output_config: { effort: 'medium' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxSearches }],
        messages,
      });
      if (usage) addUsage(usage, response.usage);
      for (const h of hostsFromContent(response.content)) hosts.add(h);
      for (const code of searchErrors(response.content)) console.log(`   … web search error: ${code}`);

      if (response.stop_reason === 'refusal') {
        throw Object.assign(new Error('Claude declined this request (refusal).'), { status: 0, refusal: true });
      }
      text = textFromContent(response.content) || text;
      if (response.stop_reason === 'pause_turn') {
        // Long search turn: send the paused reply back unchanged to continue.
        messages.push({ role: 'assistant', content: response.content });
        continue;
      }
      if (response.stop_reason === 'max_tokens') console.log('   … answer hit the length limit; using what was returned');
      break;
    }
  } catch (e) {
    if (e.refusal) throw e;
    const { fatal, message } = describeError(e);
    throw Object.assign(new Error(message), { fatal });
  }
  return { text, groundedHosts: hosts };
}
