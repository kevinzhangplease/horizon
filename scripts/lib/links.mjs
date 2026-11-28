// Source-link check. Three outcomes, because a sandbox may not be able to reach every site:
//   ok      - the page opens (or the site blocks bots but clearly exists)
//   dead    - the site says the page is gone (404 / 410)
//   unknown - could not tell (network blocked, timeout, server error)

export async function checkUrl(url, { timeoutMs = 12000 } = {}) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HorizonEventsTracker/1.0)', Accept: 'text/html,*/*' },
    });
    clearTimeout(timer);
    res.body?.cancel?.();
    const finalUrl = res.url || url;
    if (res.status === 404 || res.status === 410) return { state: 'dead', finalUrl, status: res.status };
    if (res.status < 400 || [401, 403, 405, 429, 451, 999].includes(res.status)) return { state: 'ok', finalUrl, status: res.status };
    return { state: 'unknown', finalUrl, status: res.status };
  } catch {
    return { state: 'unknown', finalUrl: url, status: 0 };
  }
}
