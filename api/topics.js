// POST /api/topics — saves the topic list (PIN required) by committing data/topics.json.
import { guard, send, github, readBody, targetBranch } from './_lib.js';

const FILE = 'data/topics.json';
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function cleanTopics(input, previous = [], now = new Date().toISOString()) {
  if (!Array.isArray(input)) throw new Error('topics must be a list');
  if (input.length > 30) throw new Error('Too many topics (max 30)');
  const prevById = new Map(previous.map((t) => [t.id, t]));
  const seen = new Set();
  return input.map((t) => {
    const name = String(t.name || '').trim().slice(0, 60);
    if (!name) throw new Error('Every topic needs a name');
    let id = String(t.id || '').trim().toLowerCase();
    if (!ID_RE.test(id)) {
      id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'topic';
    }
    let unique = id;
    for (let n = 2; seen.has(unique); n++) unique = `${id}-${n}`;
    seen.add(unique);
    const clean = {
      id: unique,
      name,
      color: COLOR_RE.test(t.color) ? t.color : '#64748B',
      enabled: t.enabled !== false,
      rules: String(t.rules || '').trim().slice(0, 1500),
      ignore: String(t.ignore || '').trim().slice(0, 1000),
    };
    if (!clean.rules) throw new Error(`"${name}" needs a description of what counts as a key event`);
    const prev = prevById.get(unique);
    const rulesChanged = !prev || prev.rules !== clean.rules || prev.ignore !== clean.ignore;
    clean.updatedAt = rulesChanged ? now : (prev.updatedAt || now);
    return clean;
  });
}

export default async function handler(req, res) {
  if (!(await guard(req, res))) return;
  try {
    const body = await readBody(req);
    const branch = await targetBranch();
    const current = await github(`/contents/${FILE}?ref=${encodeURIComponent(branch)}`);
    if (!current.ok) return send(res, 502, { error: `Could not read topics from GitHub (${current.status})` });
    const previous = JSON.parse(Buffer.from(current.data.content, 'base64').toString('utf8'));
    const now = new Date().toISOString();
    const topics = cleanTopics(body.topics, previous.topics || [], now);
    const doc = { updatedAt: now, topics };
    const put = await github(`/contents/${FILE}`, {
      method: 'PUT',
      body: {
        message: 'Update topics from website',
        content: Buffer.from(JSON.stringify(doc, null, 2) + '\n').toString('base64'),
        sha: current.data.sha,
        branch,
      },
    });
    if (!put.ok) return send(res, 502, { error: `GitHub refused the save (${put.status})` });
    send(res, 200, { ok: true, topics });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
}
