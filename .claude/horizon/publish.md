# Publishing (every skill that changes data must finish with this)

The website is deployed by Vercel from the repository's **default branch** (currently shown in the Vercel project as Production). Changing data is only "live" once it is on that branch.

1. `node scripts/publish.mjs "<short commit message>"` — runs the tests, commits `data/` and `calendar.ics`, and publishes (it also keeps the `main` branch in step with the production branch).
2. Read its last line:
   - `PUBLISHED <branch>`: done; Vercel starts deploying automatically.
   - `NOTHING_TO_PUBLISH`: no changes; tell the user and stop.
   - `NEEDS_MERGE head=<h> base=<b>`: the work is on a side branch (normal in Claude Code on the web). The user has asked for every update to go live, so create a pull request from `<h>` into `<b>` with the GitHub tools (title = the commit message, short plain description) and **merge it** (squash). Do not leave it open.
   - Any error: report it plainly; do not retry destructive git commands.
3. Confirm the deployment if the Vercel tools are available: find the `horizon` project, list the latest deployment, and check it is `READY` for the commit you just published (state `BUILDING` just means wait a moment and check again, up to about two minutes). If Vercel tools are not available, say it deploys within about a minute.
4. Finish with: what changed, and the live link: https://horizon-henna-two.vercel.app
