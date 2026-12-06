# Horizon — project guide

A personal, read-only website of **major upcoming events** (next 12 months) by topic. Hosted on Vercel from this GitHub repo; data is updated by hand through Claude Code skills.

- Data: `data/topics.json` (topics + plain-English definition of a "key event"), `data/events.json` (researched events), `calendar.ics` (generated feed). The site (`index.html`, `app.js`, `styles.css`) just reads these.
- Skills: `/horizon-update` (re-research everything, `soon` for a quick check, or named topics), `/horizon-topic` (add / edit / remove a topic), `/horizon-check` (link health), `/horizon-event` (personal events), `/horizon-school` (refresh the saved school-calendar copy and BC holidays, about yearly; the live site follows the school feed by itself), `/horizon-news` (refresh the News view: a saved snapshot of the most relevant headlines per category, `data/news.json`, weekly). Both finish by publishing, which must reach the repo's default branch so Vercel deploys.
- Rules for researching and for what "confirmed" means: `.claude/horizon/research-rules.md`; standing sources to read every update: `.claude/horizon/sources.md`. Publishing steps: `.claude/horizon/publish.md`.
- Tools (do the checking; do not hand-edit data to bypass them): `scripts/ingest.mjs`, `scripts/topics.mjs`, `scripts/publish.mjs`; `scripts/check.mjs` checks every source link; `scripts/event.mjs` handles personal events; `scripts/readpage.mjs` opens an official page or PDF to read a date. Tests: `npm test`. Local preview: `npm run preview`.

## Correcting one event
Edit that event in `data/events.json` (fix `start`/`end`/`sourceUrl`/etc.), run `node scripts/ingest.mjs --rebuild`, then publish per `.claude/horizon/publish.md`. A date may only stay `confirmed` if you opened the official source and saw it; otherwise set `status` to `tentative`.

## Principles
Registration and ticket deadlines are always researched for categories marked attend (Planning, NS events, Metro Events, Entertainment) and shown on the calendar. Never guess a date: unannounced dates are `tbd` with an expected month. Keep the list short: only events matching the topic definition, and only their headline days (finals weekend, race day), with the full span in `notes` — see `.claude/horizon/research-rules.md`. Every event shows its source link. The user is not a programmer: explain in plain English.
