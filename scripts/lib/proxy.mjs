// Some sandboxes (like Claude Code on the web) reach the internet only through a proxy that Node's
// built-in fetch ignores by default. If a proxy is configured, re-run this script once with Node's
// environment-proxy option switched on. Import this module FIRST in any script that fetches pages.
import { spawnSync } from 'node:child_process';

const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
if (proxy && !process.env.NODE_USE_ENV_PROXY) {
  const r = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' },
  });
  process.exit(r.status ?? 1);
}
