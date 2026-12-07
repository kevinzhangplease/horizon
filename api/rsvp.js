// Syncs your Going / Maybe / Not going answers between your devices.
// Answers are saved in a Vercel Blob store (free), in a file named after a hash of your private sync code,
// so nobody can find your file without the code. The code travels in the request body, never in a URL.
// A PRIVATE Blob store is best (only this function can read it); a public one also works because the file name is unguessable.
// Until a Blob store is connected to the project, this answers 501 and the page keeps answers on each device only.
import { createHash } from 'node:crypto';
import { handleRsvp } from '../lib/rsvpsync.mjs';

const pathFor = (key) => `rsvp/${createHash('sha256').update(key).digest('hex')}.json`;

async function makeStore() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  const { put, get } = await import('@vercel/blob');
  let access = process.env.RSVP_BLOB_ACCESS === 'public' ? 'public' : 'private';
  // the store decides whether it is private or public: if our first guess is refused, use the other one
  const withAccess = async (fn) => {
    try { return await fn(access); } catch (e) {
      if (process.env.RSVP_BLOB_ACCESS || !/access|private|public/i.test(String(e && e.message))) throw e;
      access = access === 'private' ? 'public' : 'private';
      return fn(access);
    }
  };
  return {
    async read(key) {
      const hit = await withAccess((a) => get(pathFor(key), { access: a, useCache: false }));
      if (!hit) return {};
      return JSON.parse(await new Response(hit.stream).text());
    },
    async write(key, items) {
      await withAccess((a) => put(pathFor(key), JSON.stringify(items), { access: a, contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true }));
    },
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('Allow', 'POST'); return res.end(JSON.stringify({ error: 'use_post' })); }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  if (!body || typeof body !== 'object') { res.statusCode = 400; return res.end(JSON.stringify({ error: 'bad_request' })); }
  if (JSON.stringify(body).length > 400000) { res.statusCode = 413; return res.end(JSON.stringify({ error: 'too_big' })); }
  let store = null;
  try { store = await makeStore(); } catch { store = null; }
  const out = await handleRsvp(body, store);
  res.statusCode = out.status;
  res.end(JSON.stringify(out.body));
}
