// Pure helpers for choosing a Gemini model and reading its error replies.
// Google retires model names often, so we ask the API which models this key
// can use instead of hard-coding names.

const SKIP = /(lite|image|tts|audio|live|embed|vision|robotics|computer-use|-exp|learnlm|aqa|8b)/i;

function versionOf(name) {
  const m = name.match(/gemini-(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : 0;
}

/**
 * From the API's model list, return usable "flash" model ids, best first:
 * newest version first; stable before preview; "-latest" aliases last.
 */
export function rankModels(list) {
  const out = [];
  for (const m of list || []) {
    const id = String(m.name || '').replace(/^models\//, '');
    const methods = m.supportedGenerationMethods || m.supportedActions || [];
    if (!/flash/i.test(id) || SKIP.test(id)) continue;
    if (methods.length && !methods.includes('generateContent')) continue;
    out.push(id);
  }
  const score = (id) => [
    /latest/.test(id) ? 1 : 0, // aliases last
    -versionOf(id), // newest first
    /preview/.test(id) ? 1 : 0, // stable before preview
    id.length, // shortest (plain) name first
  ];
  return [...new Set(out)].sort((a, b) => {
    const sa = score(a); const sb = score(b);
    for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return a.localeCompare(b);
  });
}

/**
 * Decide what a failed reply means.
 *  - 'next-model': this model can't be used with this key (retired, no free quota) → try another
 *  - 'retry': temporary; wait `waitMs` then try the same model again
 *  - 'fatal': bad key or request → stop
 */
export function classifyError(status, body) {
  const text = String(body || '');
  if (status === 404) return { action: 'next-model' };
  if (status === 400 && /model|not supported|not found|unsupported/i.test(text)) return { action: 'next-model' };
  if (status === 401 || status === 403 || (status === 400 && /api key/i.test(text))) return { action: 'fatal' };
  if (status === 429) {
    // Short per-minute limits recover by waiting; anything else (no free allowance,
    // daily cap, "check your plan and billing") will not recover within this run.
    const perMinute = /PerMinute|per minute/i.test(text);
    if (/limit:\s*0\b/i.test(text) || /PerDay|per day|daily/i.test(text)
      || (!perMinute && /exceeded your current quota|plan and billing/i.test(text))) {
      return { action: 'next-model', noQuota: true };
    }
    const delay = text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
    const waitMs = delay ? Math.ceil(Number(delay[1]) * 1000) + 1000 : 20000;
    if (waitMs > 65000) return { action: 'next-model' };
    return { action: 'retry', waitMs };
  }
  if ([0, 500, 502, 503, 504].includes(status)) return { action: 'retry', waitMs: 15000 };
  return { action: 'fatal' };
}

/** Which quota(s) Google says were hit, e.g. "generate_content_free_tier_requests (limit 0)". */
export function quotaDetails(body) {
  try {
    const j = JSON.parse(body);
    const out = [];
    for (const d of j.error?.details || []) {
      for (const v of d.violations || []) {
        const metric = String(v.quotaMetric || v.subject || '').split('/').pop();
        const id = v.quotaId ? ` [${v.quotaId}]` : '';
        const limit = v.quotaValue !== undefined ? ` limit ${v.quotaValue}` : '';
        if (metric || id) out.push(`${metric}${id}${limit}`);
      }
    }
    return out.join('; ') || null;
  } catch {
    return null;
  }
}

/** First readable line of an API error, for the log (never includes the key). */
export function errorSummary(body) {
  try {
    const j = JSON.parse(body);
    return String(j.error?.message || body).split('\n')[0].slice(0, 220);
  } catch {
    return String(body || '').split('\n')[0].slice(0, 220);
  }
}
