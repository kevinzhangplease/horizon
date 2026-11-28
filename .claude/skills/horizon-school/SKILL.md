---
name: horizon-school
description: Refresh the SAVED copy of the school days off, and the BC statutory holidays, that shade the Horizon calendar, then deploy. The site reads the school's live calendar feed by itself; this keeps the fallback copy and the holidays current. Use about once a year, or if the live shading looks wrong.
argument-hint: "(no arguments)"
disable-model-invocation: true
---

How it works: the website reads the school's calendar feed live through `api/school.js` (cached for an hour), so Pro-D days, breaks, early dismissals and the school's own days always match the school's calendar with no action from anyone. A saved copy in `data/calendar-layer.json` is used only when the live feed is down, and it also holds the BC statutory holidays.

1. Refresh the saved copy from the live feed: `node scripts/school.mjs`. Read its output (entries read, kept, whether the copy changed). If it reports an error, say so; the live site is unaffected.
2. BC statutory holidays (entries with `"source": 1`): open https://www2.gov.bc.ca/gov/content/employment-business/employment-standards-advice/employment-standards/statutory-holidays (`node scripts/readpage.mjs <url> "Monday|Friday|Thursday|Wednesday|Tuesday|statutory holidays" 80`). If a year that is now inside the next 13 months is missing from the file, add its holidays (`kind: "holiday"`, `source: 1`, dates exactly as the page states). Do not guess.
3. Run `npm test` (the file is validated), then publish by following `.claude/horizon/publish.md`.
4. Report in plain English what changed and the live link. Mention that the live site updates itself from the school feed.

If the feed address ever changes, edit `SCHOOL_FEED_URL` in `lib/schoolcal.mjs`.
