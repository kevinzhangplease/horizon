# Horizon — Major Events Tracker

A personal page that lists the major events coming up in the next 12 months, for topics you choose. Dates are researched online twice a week. Every date links to its source, and dates that aren't announced yet are marked **TBD**, never guessed.

## How it works

| Part | What it does | Cost |
|---|---|---|
| **GitHub repo** (the filing cabinet) | Stores your topics (`data/topics.json`) and the researched events (`data/events.json`). Every change is saved in the history. | Free |
| **GitHub Action** (the researcher) | Every Monday and Thursday, or when you press **Update all**, it asks Google Gemini, which can search the web, for each topic's events. Fixed rules then check the answers (see below) and save the results. | Free |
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

You'll create three accounts or keys. None of them needs a credit card.

### Step 1: Get a free Gemini API key
1. Go to **https://aistudio.google.com** and sign in with any Google account. A separate account just for this is fine.
2. Click **Get API key**, then **Create API key**.
3. Copy the key (it starts with `AIza…`) and keep it somewhere safe for the next step.
4. ⚠️ Don't add billing or upgrade. Without billing, Google can't charge you.

### Step 2: Put the key into GitHub (as a secret)
1. Open your repo on GitHub: `github.com/<your-username>/horizon`.
2. Click **Settings** (top bar), then **Secrets and variables** → **Actions** (left menu).
3. Click **New repository secret**.
   - Name: `GEMINI_API_KEY`
   - Secret: paste the key
4. Click **Add secret**.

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
- **AI model problems** → the researcher asks Google which models your key can use and picks the newest free "flash" model automatically, so retired models fix themselves. To force a specific one: GitHub → Settings → Secrets and variables → Actions → **Variables** → add `GEMINI_MODEL`.
- **Token expired** → create a new one (Step 3) and replace `GITHUB_TOKEN` in Vercel.

## For developers
```bash
npm test                          # unit tests (rule checks, merge, calendar export, API)
node scripts/dev-server.mjs --sample   # preview at http://localhost:3000 with sample data (PIN 1234)
npm run update:dry                # run the researcher on saved sample answers, no network
```
