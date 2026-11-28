---
name: horizon-check
description: Quick health check of every Horizon source link (no research). Flags dead links, moves affected confirmed events to tentative, and deploys. Cheap to run.
disable-model-invocation: true
---

Check the source links and deploy.

1. Run `node scripts/check.mjs`. It opens every source link; no searching and no judgement needed.
2. If it reports dead links, look at each one: search for the organiser's new page for that event. If you find one and the official page states the date, fix the event's `sourceUrl` in `data/events.json`, set it back to `confirmed` only if you opened the page and saw the date (see `CLAUDE.md`), then run `node scripts/ingest.mjs --rebuild`. Otherwise leave it tentative.
3. Publish by following `.claude/horizon/publish.md`.
4. Report in plain English: how many links are fine, which are dead, what you fixed, and the live link.
