#!/usr/bin/env node
// Commit the site data and get it onto the production branch, which Vercel deploys automatically.
//
//   node scripts/publish.mjs "Update events"
//
// Prints one of:
//   PUBLISHED <branch>          pushed to the production branch; Vercel deploys within ~1 minute
//   NOTHING_TO_PUBLISH          no data changes
//   NEEDS_MERGE head=… base=…   work is pushed to a side branch (the usual case in Claude Code on the web);
//                               merge it into the base branch (pull request + merge) to deploy
// Exit codes: 0 done · 3 NEEDS_MERGE · 1 error

import { spawnSync } from 'node:child_process';

const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });
const git = (...a) => sh('git', a);
const out = (r) => (r.stdout || '').trim();
const fail = (m) => { console.error(`Error: ${m}`); process.exit(1); };

const message = process.argv.slice(2).join(' ').trim() || 'Update events';

// 1. Never publish data that fails the project's own tests.
const t = sh('npm', ['test', '--silent']);
if (t.status !== 0) { console.error(t.stdout, t.stderr); fail('Tests failed — nothing was published.'); }

// 2. Work out the production branch (the repo's default branch; Vercel deploys it).
const head = out(git('rev-parse', '--abbrev-ref', 'HEAD'));
const sym = out(git('ls-remote', '--symref', 'origin', 'HEAD'));
const base = (sym.match(/ref: refs\/heads\/(\S+)\s+HEAD/) || [])[1];
if (!base) fail('Could not find the repository default branch (is the network available?).');

// 3. Commit data changes. If there are none, still publish any earlier commits the production branch lacks.
git('add', 'data', 'calendar.ics', 'calendar-*.ics');
if (git('diff', '--cached', '--quiet').status === 0) {
  git('fetch', 'origin', base);
  const ahead = Number(out(git('rev-list', '--count', `origin/${base}..HEAD`)) || 0);
  if (ahead === 0) { console.log('NOTHING_TO_PUBLISH'); process.exit(0); }
} else {
  const c = git('commit', '-m', message);
  if (c.status !== 0) fail(`commit failed: ${c.stderr || c.stdout}`);
}

function pushWithRetry(args) {
  for (let i = 0; i < 4; i++) {
    const r = git(...args);
    if (r.status === 0) return { ok: true };
    if (/rejected|non-fast-forward|protected|denied|403/i.test(r.stderr)) return { ok: false, reason: r.stderr };
    sh('sleep', [String(2 ** (i + 1))]);
  }
  return { ok: false, reason: 'network' };
}

// Keep `main` in step with the production branch (fast-forward only), so that switching production to `main` later changes nothing.
function mirrorMain() {
  if (base === 'main') return;
  if (!out(git('ls-remote', '--heads', 'origin', 'main'))) return;
  const m = pushWithRetry(['push', 'origin', 'HEAD:refs/heads/main']);
  console.log(m.ok ? 'MIRRORED main' : `NOTE: could not update main (${(m.reason || '').split('\n')[0]})`);
}

if (head === base) {
  const p = pushWithRetry(['push', 'origin', head]);
  if (!p.ok) fail(`push to ${base} failed: ${p.reason}`);
  mirrorMain();
  console.log(`PUBLISHED ${base}`);
  process.exit(0);
}

// On a side branch: try to update the production branch directly (works on a normal computer).
git('fetch', 'origin', base);
const direct = pushWithRetry(['push', 'origin', `HEAD:${base}`]);
if (direct.ok) { mirrorMain(); console.log(`PUBLISHED ${base}`); process.exit(0); }

// Otherwise push the side branch and ask for a merge.
const side = pushWithRetry(['push', '-u', 'origin', head]);
if (!side.ok) fail(`could not push ${head}: ${side.reason}`);
console.log(`NEEDS_MERGE head=${head} base=${base}`);
process.exit(3);
