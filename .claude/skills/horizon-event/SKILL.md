---
name: horizon-event
description: Add, list or remove a personal event (your own date, such as a deadline or a trip) that shows on Horizon next to the researched events, then deploy.
argument-hint: "add <topic> <title> <start> [end] | remove <title> | list"
disable-model-invocation: true
---

Manage personal events and deploy.

- Personal events live in a normal topic. If the user wants them in their own category, first create one with `/horizon-topic` using `--manual true` so research never touches it (`node scripts/topics.mjs upsert --name "My dates" --rules "Personal dates added by hand" --manual true`).
- Add: `node scripts/event.mjs add --topic <id> --title "…" --start YYYY-MM-DD [--end YYYY-MM-DD] [--location "…"] [--notes "…"] [--url https://…]`. Work out the topic id from `node scripts/topics.mjs list` and turn the user's words ("next Friday") into a real date (check the weekday).
- List: `node scripts/event.mjs list`. Remove: `node scripts/event.mjs remove --id <id>`.
- Publish by following `.claude/horizon/publish.md`, then tell the user in plain English what changed and give the live link.
