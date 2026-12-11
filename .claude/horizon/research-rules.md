# Horizon research rules (read before researching any topic)

Goal: a short list of **major** upcoming events per topic, for the next 12 months from today.
Every date must be traceable to a source. Never guess a date.

## What to research
- Use the topic's `rules` (what counts) and `ignore` (what to skip) exactly as written. When in doubt, leave it out; a short list is the goal.
- Window: from **today** to **today + 12 months**. Include events already under way today. Skip anything outside the window.
- First look at the events already saved for the topic (`data/events.json`) and re-check them: dates move, events get cancelled.
- **Then read the topic's standing sources in `.claude/horizon/sources.md`** (organiser calendars, municipal and recreation-commission pages, community sites) and add any event listed there that matches the definition. Searching only for events already on the list misses most local events. Add useful new sources you find to that file.

## Which days to show (keep the list uncluttered)
List only the **headline day(s)** of an event, not its whole span, whenever the topic's definition says which they are:
- **Any tournament or competition, in any category** (sports, chess, esports, racing, contests such as Eurovision): list only the **finals day(s)**, never the whole event. For a match or tournament that has no "finals weekend", use the final scheduled game or round day (and any tiebreak day). Put the full span in `notes`.
- Tournaments: the **finals weekend** (normally Saturday and Sunday), e.g. badminton. Put the full tournament dates in `notes` ("Finals weekend (Sat–Sun). Full event runs 4–14 March 2027.").
- Race weekends: the **race day only** as a single date (normally Sunday; if the official weekend ends on another day, such as Saturday, use the day the race is held and say so in `notes`). No practice, qualifying or sprint days.
- Conferences/festivals and other multi-day events: use the full official dates **unless** the topic's definition names a key day (keynote day, opening night). Do not guess a key day that no official page states.
- The topic definition is the authority. If it does not say, show the full official span.
Derive the headline day from the official dates (for example a tournament that ends on Sunday has its finals on the last Saturday and Sunday) and check the weekday of every date you write.

## How to find and verify
1. **WebSearch** to find the event and its organiser/governing body. Prefer official sources: the organiser's own site, governing bodies (e.g. BWF, FIA/Formula 1, NFL/NBA, election authorities, space agencies, company newsrooms). News articles and Wikipedia are fine for leads, not for confirmation.
2. **Open the official page and read the date on it** before calling an event `confirmed`; only then set `"sourceChecked": true`. Use the WebFetch tool if you have it. If it is missing or blocked for that site, use `node scripts/readpage.mjs <url> "<regex>"` (prints the page's text, works for PDFs too; official calendars are often a linked PDF). Many sites show dates only in a graphic or a downloadable calendar: look for the PDF/calendar link on the page.
3. If you could not open the source page, or it does not clearly state the date, the event is **not** confirmed. If many official sites cannot be opened at all (the session says the host is not allowed), tell the user their Claude Code environment needs Network access set to allow the web (environment settings), and do not mark anything confirmed meanwhile.
4. Beware of dates that differ between sites (for example a rescheduled election): the official source wins, and say so in `notes`.

## Status (be strict)
- `confirmed`: an official source states the exact date AND you opened that page and saw it. Needs `sourceUrl` (the specific page, not a homepage) and `sourceChecked: true`.
- `tentative`: a date exists but is provisional, unofficial, or you could not verify it. Give `start` and say why in `expectedWindow` (for example "Provisional calendar, final date pending").
- `tbd`: expected within the window but no date announced. `start` = null. Give `expectedMonth` (YYYY-MM, from past editions) and `expectedWindow` (for example "Usually early June; date not announced").

## Event fields (JSON)
`title` (short, specific, with the edition or year if that is how it is known, e.g. "Monaco Grand Prix", "Super Bowl LXI"), `status`, `start` (YYYY-MM-DD or null), `end` (YYYY-MM-DD or null; last day for multi-day events), `startTime`, `endTime`, `timeZone` (see Times above), `expectedMonth`, `expectedWindow`, `location`, `sourceUrl`, `sourceName` (e.g. "Formula 1"), `sourceChecked` (true only if you opened the page), `notes` (one short sentence or null).

## Registration and ticket deadlines (always, for events the user attends)
Categories marked **attend** in `node scripts/topics.mjs list` are ones the user goes to in person (currently Planning, NS events, Metro Events, Entertainment). For **every** event in those categories, look for the dates the user must act on and record them in `related`:
- registration opens, early-bird / discounted rate ends, registration closes, call for speakers or abstracts closes;
- for ticketed events: tickets on sale (public and member pre-sale), season or flex packs, timed-entry booking, reservations opening (e.g. Dine Out);
- hotel-block or room-booking deadlines for conferences out of town.
Only record a date you read on an official page. If the page only says "spring" or "on sale now", use `when` instead of `date` (see below). If you looked and found nothing, leave `related` empty; the site then shows "nothing found yet" and flags it as the event approaches. For other categories, record a registration deadline only when the user would plausibly need one (most sports finals, elections and launches have none).

## Family details, where to watch, results (optional fields)
- For events in the attend categories (and anything clearly aimed at children), set `kids: true` when it is aimed at kids and families, `cost` ("Free", "From $29" — only what the page states), `ages` ("All ages", "Ages 3 to 10") and `setting` (`indoor`, `outdoor` or `both`). The site uses `kids` for the "This weekend" filter and the Kids badge.
- For sports (including Formula 1), badminton and awards shows, record `watch: { "text": "Sportsnet (Canada)", "url": "…" }` when an official or broadcaster page says where to watch in Canada.
- When an update runs, for each event that **finished in the last 7 days**, record `result: { "text": "Winner: …", "url": "…" }` with the headline outcome from an official source. Leave it out if you cannot find one.
- Mark `annual: true` on events that repeat every year. When such an event ends, the tools automatically create next year's "date not announced" placeholder with this year's dates as the evidence.

## Times (find the exact time whenever you can)
The site shows each event's time next to its date, so look for the start time (and end time) on the official page every time you open it, for every event that has one.
- Give `startTime` (24-hour "HH:MM", the clock time as printed on the official page, in that place's own time), `endTime` if the page gives one, and `timeZone` (an IANA name such as `America/Vancouver`, `America/Los_Angeles`, `Europe/Madrid`, `Asia/Tokyo`, or `UTC`). A time without a time zone is ignored. The site converts it to the viewer's time zone and also shows the local time at the event.
- Use the time of the **headline day** you are listing (kickoff, race start, keynote start, ceremony). For a multi-day event give the opening time of the first day.
- Only record a time the page actually states for that date. If the page lists no time yet, leave the time out; do not estimate. A race's start time normally appears once the official session timetable is published.
- When you re-check an event, send all of its fields again (times, `derived`, `related`, `expectedBasis`), because what you send replaces what was saved.
- Old style `startTimeUtc` still works but prefer `startTime` + `timeZone`.

## Extra fields (optional, fill when they apply)
- `series` (optional, up to 60 characters): a shared name for separate events that belong together, such as every race of one championship ("Formula 1 Grand Prix"), every rate decision of one bank, or every instalment of one tax. It lets the user answer Going or Not going for the whole group at once. Reuse an existing series name exactly (see `data/events.json`); leave it out for one-off events. The days of a single multi-day event do not need it.
- `sub`: the event's sub-category, one or two words, shown after the category ("Sports - Tennis", "Tech - Trade shows"). Reuse a sub-category already used in that category (see `data/events.json`) before inventing a new one; leave it out when the category has no natural sub-types (Formula 1, Elections).
- `derived: true` when the headline day (for example the finals weekend, or a Saturday race) was worked out from the official dates rather than stated on the page. The site shows a small "derived" tag.
- `expectedBasis` for `tbd` events: the evidence for the expected month, in a few words ("2025 edition: 20–21 May"). Only facts you checked; never a hunch.
- `related`: registration and deadline dates for the event, as a list of `{ "label": "Early-bird registration closes", "date": "YYYY-MM-DD", "sourceUrl": "…", "sourceChecked": true }`. Only include a deadline whose date you read on an official page. If the page says registration opens "in spring" with no date, use `{ "label": "Registration opens", "when": "Spring 2027 (date not announced)", "sourceUrl": "…", "sourceChecked": true }` and no `date`. Track these especially for the Planning topic (PIBC, LGMA, UBCM, CIP) and other conferences: registration opening, early-bird deadline, call for speakers or abstracts.

## Findings file
Write one JSON file outside the repo, `/tmp/horizon-findings.json`:
```json
{ "sports": [ { "title": "…", "status": "confirmed", "start": "2027-03-14", "end": null, "sourceUrl": "https://…", "sourceName": "Formula 1", "sourceChecked": true } ],
  "tech": [ … ] }
```
Keys are topic ids from `node scripts/topics.mjs list`. List **every** event you want shown for that topic (the tool merges with what is saved).

## Save it
`node scripts/ingest.mjs --findings /tmp/horizon-findings.json`
- Add `--partial` when you only re-checked some events (a quick "soon" update).
- Add `--replace` for a topic whose rules were just created or changed (drops its old events first).
- Read the output. "rejected" lines mean the tool refused an item (past, out of window, bad date); fix or accept them. Lines starting with ⚠ mean an event was downgraded because its source could not be confirmed; try to fix by opening the source, otherwise leave it tentative.
- Never edit `data/events.json` by hand to make an event look more certain. To correct a single event, change it in the findings (or edit the file) and run `node scripts/ingest.mjs --rebuild`.

## Then report to the user (plain English, short)
New events, events whose date changed (`previousStart`), events removed, and counts of confirmed / tentative / TBD per topic. Mention anything you could not verify.
