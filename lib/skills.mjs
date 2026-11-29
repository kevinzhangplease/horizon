// Plain-English guide to the Claude Code skills that maintain Horizon (shown in Options → Categories & skills).
// tests/features.test.mjs checks that every skill folder in .claude/skills is described here.

export const SKILLS = [
  {
    id: 'horizon-update',
    command: '/horizon-update',
    summary: 'Re-researches events, checks every date against its official page, saves the results and publishes the site.',
    when: 'Roughly once a month for a full check, whenever you suspect dates have moved, or after a big announcement (a schedule release, a rescheduled election).',
    how: [
      '/horizon-update — full re-check of every category (the most thorough, uses the most of your plan).',
      '/horizon-update soon — quick check of only what is close: events in the next 60 days, TBD events expected this or next month, tentative ones, and registration deadlines coming up. Good weekly.',
      '/horizon-update Sports Tech — re-check just the categories you name.',
    ],
    does: 'Searches the web, opens official pages, marks a date Confirmed only after reading it there, picks up each event’s exact start time when the page states it, finds registration, early-bird and ticket deadlines for the categories you attend, adds family details (cost, ages, indoor or outdoor), where to watch and recent results, creates next year’s placeholder when an annual event ends, records what changed, and deploys.',
  },
  {
    id: 'horizon-topic',
    command: '/horizon-topic',
    summary: 'Adds, edits or removes a category, including its definition of what counts as a key event.',
    when: 'When you want a new category, want to change what an existing one includes (like adding soccer finals to Sports), rename it, change its icon or colour, hide it, or delete it.',
    how: [
      '/horizon-topic add Film: "Major film festivals and awards…" — creates it and researches it straight away.',
      '/horizon-topic edit sports: add the UEFA Champions League final — changes the definition and re-researches that category.',
      '/horizon-topic edit economy: rename to "Economy & Rates" — name, colour and icon changes need no research.',
      '/horizon-topic remove cars — asks you to confirm first, then deletes the category and its events.',
    ],
    does: 'Updates the category list and its definition, researches the category if the definition changed, and deploys.',
  },
  {
    id: 'horizon-check',
    command: '/horizon-check',
    summary: 'Quick health check of every source link. No research, so it is cheap to run.',
    when: 'Every few weeks, or when a source link on the site seems broken. Also a good habit before an important trip or purchase based on a date.',
    how: ['/horizon-check — opens every source link, flags dead ones, and drops any Confirmed event whose source page is gone to Tentative until it is re-verified.'],
    does: 'Finds broken links, tries to find the organiser’s new page, and deploys.',
  },
  {
    id: 'horizon-event',
    command: '/horizon-event',
    summary: 'Adds, lists or removes your own personal dates so they appear next to the researched events.',
    when: 'For dates that are yours alone: a deadline, a trip, a family event, a talk you are giving. Research never overwrites them.',
    how: [
      '/horizon-event add Film "TIFF with Alison" 2027-09-10 at 7pm — adds a personal event, with a time if you give one.',
      '/horizon-event list — shows your personal events.',
      '/horizon-event remove <name> — removes one.',
    ],
    does: 'Saves the event (shown as "Added by you"), includes it in calendar feeds, and deploys.',
  },
  {
    id: 'horizon-school',
    command: '/horizon-school',
    summary: 'Keeps the saved copy of the school calendar and the BC holidays current. The live shading already follows the school’s own calendar by itself.',
    when: 'About once a year (or if the shading ever looks wrong). Day to day you do not need it: Pro-D days, breaks and early dismissals come live from the school calendar.',
    how: ['/horizon-school — refreshes the saved fallback copy from the school feed, adds any new BC holidays from the government page, and deploys.'],
    does: 'Reads the school feed and the BC government page, updates the saved copy, checks the file, and deploys.',
  },
  {
    id: 'horizon-news',
    command: '/horizon-news',
    summary: 'Refreshes the News view: the few most relevant recent headlines for each category, with a link to the original article.',
    when: 'About once a week, or before you open the News view. Headlines are a saved snapshot, not live, so the view shows how old they are.',
    how: [
      '/horizon-news — every category (about 3 to 5 headlines each).',
      '/horizon-news Sports Tech — only the categories you name.',
    ],
    does: 'Searches for the last 3 weeks of news per category, opens each article to confirm the headline and date, writes a one-sentence summary in its own words, links stories to the matching event where there is one, and deploys.',
  },
];
