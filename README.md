# Horizon — Major Events Tracker

A personal page listing the **major upcoming events** (next 12 months) for the topics you choose. Every date links to its source. Dates that aren't announced yet show as **TBD**, never a guess.

The website is read-only. You update it by running a Claude Code skill; the change is saved to GitHub and Vercel publishes it automatically (about a minute).

## Updating it

Open this repository in **Claude Code** (on the web at claude.ai/code, or on your computer), then type:

| You type | What happens |
|---|---|
| `/horizon-update` | Re-researches every topic (or just ones you name, e.g. `/horizon-update sports`), verifies dates against official pages, saves, and deploys. |
| `/horizon-topic add Cricket: the ICC World Cup final only` | Adds a category with your definition of a "key event", researches it, and deploys. |
| `/horizon-topic edit Tech: also include Nvidia GTC` | Changes a definition (re-researches that topic) or a name/colour/icon/visibility, and deploys. |
| `/horizon-topic remove Elections` | Deletes a category and its events (asks you first), and deploys. |

To fix a single wrong event, just ask Claude in the same session ("move the Monaco GP to June 7th"); it follows the rules in `CLAUDE.md` and deploys.

Each run uses your Claude plan's usage, not a separate bill. A full `/horizon-update` is a long, search-heavy run, so do it when you want fresh data (for example once a week).

## What the site shows (beyond the dates)
- **What changed recently**: new, moved and removed events from the last three weeks, plus New / Moved badges.
- **Needs attention**: dates about to matter but still unannounced or unverified, broken source links, and categories that have not been re-checked in 14 days. A **Coverage & freshness** panel shows when each category was last checked.
- **Registration & deadlines**: for categories you attend in person (Planning, NS events, Metro Events), every update looks for registration, early-bird and ticket dates. Dated ones appear on the calendar, agenda and day pane as dashed "Deadline" blocks, on the event row, in calendar feeds, and in Needs attention when 3 weeks away.
- **Shareable links**: the address bar holds the view, filters, month, pinned day and open event, so any page can be bookmarked or sent to someone.
- **Starred events**, status filter, optional "past 7 days", per-category calendar feeds (Subscribe), density / text size / contrast options, and offline support (the last copy opens without a connection).
- **Going / Maybe / Not going** on every event (saved in your browser). The "Mine" filter shows your Going and Maybe events, Not-going events are hidden, deadlines for events you are going to jump to the top of Needs attention, and clashes between your events are flagged. Your answers can be downloaded as a calendar file from Subscribe.
- **School days off and holidays**: the school's own calendar feed is read live (through `api/school.js`, cached for an hour), so Pro-D days, breaks, early dismissals and conferences are always current. BC statutory holidays come from the saved file `data/calendar-layer.json`, which also acts as the fallback copy if the feed is down. They shade the month and year views, explain themselves in the day pane, and tag kids' events that fall on a day off.
- **Family details**: Kids badge, cost, ages, indoor/outdoor, and a "This weekend" filter for kids' events from Friday to Sunday.
- **Where to watch** and **results** (for events that finished in the last week) appear in the details panel when found.
- **Printable month**: the Print button on the month view makes a one-page fridge calendar.
- **Auto-roll**: when an annual event ends, a "date not announced" placeholder for next year is created automatically, with this year's dates as the evidence.
- **Exact times**: each event's start (and end) time sits next to its date on cards, rows and the details panel, shown in Pacific time or your device's time (Options), with the local time at the event underneath when it differs. Times are only recorded when the official page states them.
- Small tags: **derived** (the headline day was worked out from the official dates), and for TBD events the **basis** of the expected month.

- **Phone layout**: switches on by itself on small screens (bottom tab bar, one-row filters, tap a day for a bottom sheet, swipe sideways to change month). Options > Layout can force Phone or Desktop.

## Skills
`/horizon-update` (everything, `soon` for a quick check of the next 60 days, or named topics) · `/horizon-topic` · `/horizon-check` (source-link health, no research) · `/horizon-event` (your own dates).

## How "confirmed" works

An event is shown as confirmed only if it has a source link and Claude opened that official page and saw the date. Otherwise it shows as **Tentative** (date reported, not verified) or **TBD** (expected, date not announced). The checking is done by small scripts, not by AI judgement, so it is the same every time.

## What's where

- `data/topics.json` your topics, their colour and icon, and their "key event" definitions
- `data/events.json` and `calendar.ics` the researched events and the calendar feed
- `index.html`, `app.js`, `styles.css` the website
- `.claude/skills/` the two skills · `.claude/horizon/` their rules
- `scripts/` the checking and publishing tools · `tests/` automatic tests (`npm test`)

## Deploy

Vercel deploys the repository's default branch automatically on every push. Nothing to configure beyond the Vercel project that already exists; no keys, PINs or tokens are needed anymore.

## Same Going / Maybe / Not going answers on every device (optional)

Answers are saved in each browser. To share them between your computer and phone:

1. In Vercel, open the **horizon** project, then **Storage**, **Create Database**, choose **Blob**, pick **Private**, and **connect it to the horizon project** (this adds a `BLOB_READ_WRITE_TOKEN` setting by itself). Wait for the project to redeploy.
2. On your computer open the site, then **Options**, then **Turn on sync**. Copy the private link it shows.
3. Open that link on your phone (or paste it under "Join" in Options). From then on answers follow you, and the cards update by themselves when you come back to the page.

The link holds a long random code. Anyone who has it can see and change your answers, so keep it private. The answers live in your own Vercel Blob store; the free plan is plenty. Without step 1, Options says the server part is not set up and each device keeps its own answers.
