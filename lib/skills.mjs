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
      '/horizon-update F1 Tech — re-check just the categories you name.',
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
      '/horizon-topic edit f1: rename to "Formula 1" — name, colour and icon changes need no research.',
      '/horizon-topic remove sc2 — asks you to confirm first, then deletes the category and its events.',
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
    summary: 'Refreshes the school days off and BC statutory holidays that shade the calendar.',
    when: 'Once a year when the school district approves the next school calendar (usually around February), and any time the district changes it. Also worth running in May to pick up your school’s own Pro-D days.',
    how: ['/horizon-school — reads the North Vancouver School District calendar and the BC government holiday list, updates the shading, and deploys.', '/horizon-school 2027-28 — update for a named school year.'],
    does: 'Reads the official pages, updates the Pro-D days, winter and spring breaks and holidays, checks the file, and deploys.',
  },
];
