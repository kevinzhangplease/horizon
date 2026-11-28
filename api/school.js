// Live school calendar: fetches the school's published feed and returns the days off as JSON.
// The school's server does not allow browsers to read it directly, so the site asks this endpoint instead.
// Cached for an hour at Vercel's edge, so the school's server is not hit on every page view.
import { parseSchoolICS, SCHOOL_FEED_URL } from '../lib/schoolcal.mjs';

export default async function handler(req, res) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const r = await fetch(SCHOOL_FEED_URL, { signal: ctrl.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; HorizonCalendar/1.0)', Accept: 'text/calendar,*/*' } });
    clearTimeout(timer);
    if (!r.ok) throw new Error(`feed answered ${r.status}`);
    const text = await r.text();
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('not a calendar');
    const days = parseSchoolICS(text);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).json({ fetchedAt: new Date().toISOString(), days });
  } catch (e) {
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    res.status(502).json({ error: 'The school calendar could not be read right now.' });
  }
}
