# Horizon — Major Events Tracker

A personal page listing the **major upcoming events** (next 12 months) for the topics you choose. Every date links to its source. Dates that aren't announced yet show as **TBD**, never a guess.

The website is read-only. You update it by running a Claude Code skill; the change is saved to GitHub and Vercel publishes it automatically (about a minute).

## Updating it

Open this repository in **Claude Code** (on the web at claude.ai/code, or on your computer), then type:

| You type | What happens |
|---|---|
| `/horizon-update` | Re-researches every topic (or just ones you name, e.g. `/horizon-update formula 1`), verifies dates against official pages, saves, and deploys. |
| `/horizon-topic add Cricket: the ICC World Cup final only` | Adds a category with your definition of a "key event", researches it, and deploys. |
| `/horizon-topic edit Tech: also include Nvidia GTC` | Changes a definition (re-researches that topic) or a name/colour/icon/visibility, and deploys. |
| `/horizon-topic remove Elections` | Deletes a category and its events (asks you first), and deploys. |

To fix a single wrong event, just ask Claude in the same session ("move the Monaco GP to June 7th"); it follows the rules in `CLAUDE.md` and deploys.

Each run uses your Claude plan's usage, not a separate bill. A full `/horizon-update` is a long, search-heavy run, so do it when you want fresh data (for example once a week).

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
