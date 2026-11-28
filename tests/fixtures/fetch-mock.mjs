// Simulates the Gemini API as seen in the first live run (Nov 2026):
// gemini-2.5-flash -> 429 with free-tier limit 0; 2.0 -> 404; 3.8-flash works.
const ok = (obj) => new Response(JSON.stringify(obj), { status: 200 });
const events = [
  { title: 'Super Bowl LXI', status: 'confirmed', start: '2027-02-14', sourceUrl: 'https://www.nfl.com/super-bowl', sourceName: 'NFL' },
  { title: 'NBA Finals', status: 'tbd', start: null, expectedMonth: '2027-06', expectedWindow: 'Early June' },
];
globalThis.__calls = [];
const msg = (content, stop_reason = 'end_turn', usage = {}) => new Response(JSON.stringify({
  id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content, stop_reason, stop_sequence: null,
  usage: { input_tokens: 40000, output_tokens: 2000, server_tool_use: { web_search_requests: 3 }, ...usage },
}), { status: 200, headers: { 'content-type': 'application/json' } });
let anthropicCalls = 0;
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  globalThis.__calls.push(url);
  if (url.startsWith('https://api.anthropic.com/v1/messages')) {
    anthropicCalls++;
    const body = JSON.parse(opts.body);
    if (process.env.MOCK_MODE === 'nocredit') {
      return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    const prompt = body.messages[0].content;
    const searchBlock = { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', url: 'https://www.nfl.com/super-bowl', title: 'NFL', encrypted_content: 'x', page_age: null }] };
    if (prompt.includes('independently check')) {
      const ids = [...prompt.matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);
      return msg([{ type: 'text', text: JSON.stringify(ids.map((id) => ({ id, verdict: 'agree' }))) }]);
    }
    if (body.messages.length === 1 && process.env.MOCK_MODE === 'pause') {
      return msg([{ type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: { query: 'super bowl' } }, searchBlock], 'pause_turn');
    }
    const answer = prompt.includes('NFL') ? events : [];
    return msg([searchBlock, { type: 'text', text: JSON.stringify(answer) }]);
  }
  if (url.includes('/v1beta/models?')) {
    return ok({ models: [
      { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-3.8-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/gemini-embedding-2', supportedGenerationMethods: ['embedContent'] },
    ] });
  }
  if (process.env.MOCK_MODE === 'noquota' && url.includes(':generateContent')) {
    const withSearch = Boolean(JSON.parse(opts.body).tools);
    if (!withSearch) return ok({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
    return new Response(JSON.stringify({ error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details.',
      details: [{ violations: [{ quotaMetric: 'generativelanguage.googleapis.com/search_grounding_free_tier_requests', quotaId: 'SearchGroundingFreeTier', quotaValue: '0' }] }] } }), { status: 429 });
  }
  if (url.includes('gemini-2.5-flash:generateContent')) {
    return new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 0' } }), { status: 429 });
  }
  if (url.includes('gemini-3.8-flash:generateContent')) {
    const prompt = JSON.parse(opts.body).contents[0].parts[0].text;
    const text = prompt.includes('independently check')
      ? JSON.stringify([...prompt.matchAll(/"id":"([^"]+)"/g)].map((m) => ({ id: m[1], verdict: 'agree' })))
      : JSON.stringify(prompt.includes('NFL') ? events : []);
    return ok({ candidates: [{ content: { parts: [{ text }] }, groundingMetadata: { groundingChunks: [{ web: { title: 'nfl.com' } }] } }] });
  }
  if (url.includes(':generateContent')) return new Response('{"error":{"code":404,"message":"no longer available"}}', { status: 404 });
  return new Response('', { status: 200 }); // source link checks
};
