# Horizon — Major Events Tracker

A personal page that lists the major events coming up in the next 12 months, for topics you choose. Dates are researched online twice a week. Every date links to its source, and dates that aren't announced yet are marked **TBD**, never guessed.

## How it works

| Part | What it does | Cost |
|---|---|---|
| **GitHub repo** (the filing cabinet) | Stores your topics (`data/topics.json`) and the researched events (`data/events.json`). Every change is saved in the history. | Free |
| **GitHub Action** (the researcher) | Every Monday and Thursday, or when you press **Update all**, it asks Claude (with web search), for each topic's events. Fixed rules then check the answers (see below) and save the results. | Free |
| **Vercel** (the notice board) | Hosts the website. It republishes automatically whenever the data changes. | Free |

**Checks run on every AI answer (fixed rules, no AI):**
- Dates must be real calendar dates inside the next 12 months.
- A date is shown as **confirmed** only if:
  - its source link actually opens, **and**
  - a second, independent AI search agrees with it.
- Anything else is shown as **Tentative**.
- If a topic's research fails, the previous results are kept. Nothing gets wiped.
- An event disappears only after two update runs in a row stop finding it.

---

## One-time setup (about 15 minutes)

You'll create three accounts or keys. Only the Anthropic one involves money, and only what you pre-load.

### Step 1: Get an Anthropic (Claude) API key — this pays for the research
The researcher uses Claude Sonnet 5.5 with its built-in web search. **This is the one part that costs money**, and only what you load onto the account.
1. Go to **https://platform.claude.com** and sign up or log in. This is separate from a Claude chat subscription.
2. **Billing**: buy a small amount of prepaid credit (for example US$10). Leave **auto-reload off**. When the credit runs out, updates simply stop; nothing is billed beyond what you loaded.
3. **API keys** → **Create key**. Name it `horizon` and copy it (starts with `sk-ant-…`).
4. Optional safety net: under Settings → Limits, set a monthly spend limit.

**Expected cost:** web search is $10 per 1,000 searches, plus Sonnet 5.5 at $2 / $10 per million tokens in/out. Each update run prints its estimated cost in the log, and stops itself at about $3 per run (change with the `MAX_SPEND_USD` variable). Your real monthly figure will be known after the first runs.

### Step 2: Put the key into GitHub (as a secret)
1. Open your repo on GitHub: `github.com/<your-username>/horizon`.
2. **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
   - Name: `ANTHROPIC_API_KEY`
   - Secret: paste the key
3. **Add secret**.

*(Gemini still works as a fallback if no Anthropic key is set, but Google's free tier no longer includes web search for new keys.)*

### Step 3: Create a GitHub token so the website can save edits
This lets the website's Edit and Update buttons talk to GitHub. It works only for this one repo.
1. Go to **https://github.com/settings/personal-access-tokens/new** (a "fine-grained token").
2. Fill in the form:
   - Token name: `horizon-website`
   - Expiration: pick the longest option (you'll need to renew it when it expires).
   - Repository access: **Only select repositories**, then choose `horizon`.
   - Permissions → Repository permissions:
     - **Contents**: Read and write
     - **Actions**: Read and write
3. Click **Generate token** and copy it. It starts with `github_pat_…`.

### Step 4: Publish the site on Vercel
1. Go to **https://vercel.com** and sign up with **Continue with GitHub** (Hobby plan, free).
2. Click **Add New…** → **Project**, then **Import** next to `horizon`.
3. Leave the framework setting as **Other**. Open **Environment Variables** and add these three:

   | Name | Value |
   |---|---|
   | `ADMIN_PIN` | A PIN you choose, e.g. 6+ digits |
   | `GITHUB_TOKEN` | The `github_pat_…` token from Step 3 |
   | `GITHUB_REPO` | `<your-username>/horizon` |

4. Click **Deploy**. After about a minute you get your web address (e.g. `horizon-xyz.vercel.app`).

### Step 5: Run the first update
1. Open your site, click **Edit**, and enter your PIN.
2. Click **Update all**. The first run takes about 5–10 minutes, because the free AI plan has to go slowly. The events then appear by themselves.

> Automatic updates run on the repo's default branch, which is already set up.

---

## Day-to-day use
- **Views:** Dashboard (next up + full list), Agenda (by month), and Calendar (month grid; events with no date yet appear under "Expected in …").
- **Filter:** tap topic chips or search. Press `/` to jump to the search box.
- **Event details:** tap any event to see the source, the date in your time zone, and the calendar buttons.
- **Calendar:**
  - **Subscribe** (top right) adds a live feed to Google, Apple, or Outlook calendar, so new or changed dates show up automatically.
  - You can also add single events from their details panel.
- **Edit topics:** click **Edit** → **Manage topics**. Write in plain English what counts and what to ignore, then press **Save & refresh this topic**.

## Troubleshooting
- **"Site not fully set up"** → one of the Step 4 variables is missing in Vercel (Project → Settings → Environment Variables). Redeploy after adding it.
- **Update failed** → the edit bar has a "See details" link to the GitHub log. Each topic's line shows what was accepted and rejected.
- **"no credit left" / "key rejected"** → check the Anthropic Console billing page, or replace the `ANTHROPIC_API_KEY` secret.
- **AI model problems (Gemini fallback only)** → the researcher asks Google which models your key can use and picks the newest free "flash" model automatically, so retired models fix themselves. To force a specific one: GitHub → Settings → Secrets and variables → Actions → **Variables** → add `GEMINI_MODEL`.
- **Token expired** → create a new one (Step 3) and replace `GITHUB_TOKEN` in Vercel.

## For developers
```bash
npm test                          # unit tests (rule checks, merge, calendar export, API)
node scripts/dev-server.mjs --sample   # preview at http://localhost:3000 with sample data (PIN 1234)
npm run update:dry                # run the researcher on saved sample answers, no network
```
