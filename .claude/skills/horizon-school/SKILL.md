---
name: horizon-school
description: Refresh the school days off and BC statutory holidays shown as shading on the Horizon calendar (data/calendar-layer.json), then deploy. Use once a year when the new school calendar is approved, and again if the district changes it.
argument-hint: "[school year, e.g. 2027-28] (optional; default = the next school year not yet in the file)"
disable-model-invocation: true
---

Update the school and holiday layer and deploy.

1. Open the official North Vancouver School District calendar page (https://www.sd44.ca/district/calendar/; read it with `node scripts/readpage.mjs <url> "Pro-?D|Spring|Winter|Break|first day|last day|Curriculum" 40`). Record: the three district-wide Pro-D days, any curriculum implementation day, winter break and spring break (first and last day, inclusive), and the first and last day of school. The district approves the next calendar around February; if the next year is not published yet, say so and change nothing.
2. Open the BC government statutory holidays page (https://www2.gov.bc.ca/gov/content/employment-business/employment-standards-advice/employment-standards/statutory-holidays) and record the holidays for the years the file covers. Only list what the page states.
3. Edit `data/calendar-layer.json`: one entry per day or range with `start`, optional `end` (inclusive), `kind` (`holiday`, `break`, `pd`, or `note`), a short `label`, and `source` (0 = school district, 1 = BC government). Keep entries in date order, drop ones that are over, set `updatedAt`.
4. Each school also picks two school-based Pro-D days, published by the end of May on the school's own site. If the user names their school, look for those too and add them with the school named in the label; otherwise mention they are not included.
5. Run `npm test` (the file is validated), then publish by following `.claude/horizon/publish.md`.
6. Report in plain English what days were added or changed and the live link.

Never guess a date. If a page cannot be opened, leave the file as it is and say which page failed.
