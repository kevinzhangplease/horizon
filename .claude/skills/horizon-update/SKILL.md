---
name: horizon-update
description: Re-research all Horizon topics (or just the ones named) for upcoming major events over the next 12 months, verify dates against official sources, save them, and deploy the site. Use when the user asks to update Horizon / refresh the events.
argument-hint: "[soon | topic id or name …] (optional; default = all enabled topics, full check)"
disable-model-invocation: true
---

Update the Horizon events and deploy.

1. Read `.claude/horizon/research-rules.md` and follow it exactly. Today's date comes from the system; the window is today to +12 months.
2. List topics: `node scripts/topics.mjs list`. Research **all enabled topics** except ones marked manual (personal topics), or only those the user named in `$ARGUMENTS`.
   - **`soon` (quick update, uses far less of the plan):** do not re-research everything. Only re-check (a) events starting in the next 60 days, (b) TBD events whose expected month is this month or next, and (c) tentative events, (d) dated events in that window that still show no start time, (e) events that finished in the last 7 days (record their `result`), and (f) every registration or ticket deadline in the next 60 days plus every event in an **attend** category starting within 120 days that has no deadlines recorded yet. Save with `node scripts/ingest.mjs --findings … --partial` so events you did not look at are left alone. A full update is still worth doing about once a month.
3. For each topic: look at its currently saved events, then research and verify per the rules (WebSearch to find, WebFetch to open official pages). Topics are independent, so you may research several in parallel with subagents, one per topic, each told to follow the rules file and return the topic's events as JSON; you then combine them into the findings file.
4. For each event also fill, when they apply (see the rules file): the exact start time (`startTime`, `endTime`, `timeZone`), `derived`, `expectedBasis`, `annual`, family details (`kids`, `cost`, `ages`, `setting`), `watch`, `result` for events that just finished, and `related` (registration, early-bird and ticket deadlines; **always** look for these in categories marked attend). Look for the time every time you open an official page. Write `/tmp/horizon-findings.json` and save with `node scripts/ingest.mjs --findings /tmp/horizon-findings.json`. Read the output and fix problems it reports.
5. Publish by following `.claude/horizon/publish.md` (tests, commit, merge to the default branch, confirm the Vercel deployment).
6. Report in plain English: new / moved / removed events, counts per topic by status, anything unverified, and the live link.

Do not ask the user questions during a routine update; make reasonable calls and report them. Do not spend effort on minor events that the topic rules exclude.
