// The rule that decides whether an event may be shown as "confirmed".
//
// An event is confirmed only if it has a source link AND the researcher opened that page and saw the
// date (sourceChecked: true). A link that merely loads proves nothing about the date, so it never
// confirms on its own. A link reported gone (404/410) downgrades it even then. Anything else is "tentative".

export function applyVerification(events, linkStates, runAt) {
  for (const e of events) {
    const checked = e.sourceChecked === true;
    delete e.sourceChecked;
    if (e.status !== 'confirmed') continue;
    const link = linkStates?.get(e.sourceUrl);
    if (link?.finalUrl) e.sourceUrl = link.finalUrl;
    if (link?.state === 'dead') {
      downgrade(e, 'The source link no longer opens, so this date is not shown as confirmed.');
    } else if (checked) {
      e.verifiedAt = runAt;
    } else {
      downgrade(e, 'The source page could not be opened to double-check this date.');
    }
  }
}

function downgrade(e, note) {
  e.status = 'tentative';
  e.windowLabel = e.windowLabel || 'Date reported, not yet verified against the source';
  e.notes = e.notes ? `${e.notes} ${note}` : note;
}
