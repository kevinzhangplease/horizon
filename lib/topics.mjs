// Topic list rules shared by the scripts (validation, ids, colours).

import { ICON_NAMES, DEFAULT_ICON } from './icons.mjs';

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const PALETTE = ['#0072B2', '#D55E00', '#009E73', '#CC79A7', '#E69F00', '#56B4E9', '#7B3FA0', '#8C6D1F', '#00A6A6', '#A0522D', '#666666', '#B30000']; // colour-blind safe (Okabe-Ito based); icons carry meaning too

export function slugify(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'topic';
}

/** Validate and tidy a full topic list. `previous` is used to stamp updatedAt only when rules change. */
export function cleanTopics(input, previous = [], now = new Date().toISOString()) {
  if (!Array.isArray(input)) throw new Error('topics must be a list');
  if (input.length > 30) throw new Error('Too many topics (max 30)');
  const prevById = new Map(previous.map((t) => [t.id, t]));
  const seen = new Set();
  return input.map((t, i) => {
    const name = String(t.name || '').trim().slice(0, 60);
    if (!name) throw new Error('Every topic needs a name');
    let id = String(t.id || '').trim().toLowerCase();
    if (!ID_RE.test(id)) id = slugify(name);
    let unique = id;
    for (let n = 2; seen.has(unique); n++) unique = `${id}-${n}`;
    seen.add(unique);
    const clean = {
      id: unique,
      name,
      color: COLOR_RE.test(t.color) ? t.color : (prevById.get(unique)?.color || PALETTE[i % PALETTE.length]),
      icon: ICON_NAMES.includes(t.icon) ? t.icon : (prevById.get(unique)?.icon || DEFAULT_ICON),
      enabled: t.enabled !== false,
      ...(t.manual === true ? { manual: true } : {}),
      ...(t.attend === true ? { attend: true } : {}), // you go to these in person: registration deadlines matter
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
