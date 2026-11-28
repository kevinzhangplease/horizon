---
name: horizon-topic
description: Add, edit, or remove a Horizon topic (category) and its definition of "key event", research it, and deploy the site. Use when the user wants a new category, wants to change what counts as a key event, rename/recolour/hide a topic, or delete one.
argument-hint: "add <title>: <what counts> | edit <topic>: <change> | remove <topic>"
disable-model-invocation: true
---

Manage Horizon topics and deploy. Request: `$ARGUMENTS`

First run `node scripts/topics.mjs list` to see the existing topics and ids.

**Add** (a title and a definition of what counts):
1. If the title or the definition is missing, ask for it in one short question. Otherwise do not ask.
2. Turn the user's words into a clear `rules` text (what counts, with concrete examples) and an `ignore` text (what to skip), keeping their intent. Do not widen it.
3. Pick the icon that best matches the topic from the list `node scripts/topics.mjs list` prints (for example shuttlecock, race-car, football, basketball, trophy, chip, ballot, rocket, soccer, tennis, music, film, globe, flag, atom, chart, star; use `star` or `globe` if nothing fits), then run `node scripts/topics.mjs upsert --name "<title>" --rules "<rules>" --ignore "<ignore>" --icon <icon>`
4. Research the new topic following `.claude/horizon/research-rules.md`, write `/tmp/horizon-findings.json`, and save with `node scripts/ingest.mjs --findings /tmp/horizon-findings.json --replace`.

**Edit** (change a definition, name, colour, icon, or hide/show):
1. `node scripts/topics.mjs upsert --id <id> [--name …] [--rules …] [--ignore …] [--color #RRGGBB] [--icon <icon>] [--enabled true|false]` (only the fields that change).
2. If the tool prints `NEEDS_RESEARCH`, the definition changed: research that topic per the rules file and save with `--replace`. If only the name, colour, icon, or visibility changed, no research is needed; run `node scripts/ingest.mjs --rebuild`.

**Remove**: confirm with the user first (this deletes the topic's events), then `node scripts/topics.mjs remove --id <id>`.

For a correction to a single event (a wrong date, a typo), no topic change is needed: fix it per `CLAUDE.md`.

Finish every change by following `.claude/horizon/publish.md` (tests, commit, merge to the default branch, confirm the Vercel deployment), then report in plain English what changed and give the live link.
