// Simulates the Gemini API as seen in the first live run (Nov 2026):
// gemini-2.5-flash -> 429 with free-tier limit 0; 2.0 -> 404; 3.8-flash works.
const ok = (obj) => new Response(JSON.stringify(obj), { status: 200 });
const events = [
  { title: 'Super Bowl LXI', status: 'confirmed', start: '2027-02-14', sourceUrl: 'https://www.nfl.com/super-bowl', sourceName: 'NFL' },
  { title: 'NBA Finals', status: 'tbd', start: null, expectedMonth: '2027-06', expectedWindow: 'Early June' },
];
globalThis.__calls = [];
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  globalThis.__calls.push(url);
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
