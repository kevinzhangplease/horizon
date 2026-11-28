// Turns the school's published calendar feed (.ics) into the day list the site shades on its calendar.
// Pure code with no dependencies, used by the live endpoint (api/school.js) and by scripts/school.mjs.

// The feed the user gave (a webcal:// link is the same address over https).
export const SCHOOL_FEED_URL = 'https://lynnvalley.sd44.ca/about-our-school/events-calendar/download.php?search=all&past=1&paginate=999999';

const unescapeText = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').replace(/\s+/g, ' ').trim();
const ymd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const addDay = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const prop = (block, name) => (block.match(new RegExp(`^${name}(?:;[^:\\n]*)?:(.*)$`, 'mi')) || [])[1]?.trim() || '';

function clock(raw) {
  const m = raw.match(/T(\d{2})(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

const SKIP = /vacation period|schools (reopen|close)|first day back|equinox|solstice|^world |diwali|halloween|canadian school library|audiology|longhouse|digital media|learning updates|outdoor school|awareness|day of the (girl|child)/i;
const PRIORITY_PD = [
  [/curriculum implementation/i, 'Curriculum Implementation Day: no school'],
  [/school.?based/i, 'School-based Pro-D day: no school'],
  [/nvta|district.?wide|pro-?d/i, 'District Pro-D day: no school'],
  [/non-instructional|administrative/i, 'Non-instructional day: no school'],
];
const HOLIDAY = /labour day|thanksgiving|remembrance|christmas day|new year|family day|good friday|easter monday|victoria day|canada day|b\.?c\.? day|truth and reconciliation/i;

/** @returns {Array<{start:string,end?:string,kind:'holiday'|'break'|'pd'|'note',label:string,time?:string}>} sorted by date */
export function parseSchoolICS(text) {
  const unfolded = String(text || '').replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const blocks = unfolded.split('BEGIN:VEVENT').slice(1).map((b) => b.split('END:VEVENT')[0]);
  const best = new Map(); // "date|kind" -> entry (the most specific label wins)
  for (const b of blocks) {
    const rawStart = prop(b, 'DTSTART');
    if (!/^\d{8}/.test(rawStart)) continue;
    const summary = unescapeText(prop(b, 'SUMMARY')).replace(/^[^:]{3,60}:\s+/, ''); // drop the "<School>: " prefix
    if (!summary || SKIP.test(summary)) continue;
    const start = ymd(rawStart);
    const rawEnd = prop(b, 'DTEND');
    const allDay = /^\d{8}$/.test(rawStart);
    let end = null;
    if (allDay && /^\d{8}$/.test(rawEnd)) end = addDay(ymd(rawEnd), -1); // an all-day feed end is exclusive
    else if (!allDay && /^\d{8}/.test(rawEnd)) end = ymd(rawEnd); // a timed range (like parent conferences) ends on its last day
    if (end && end <= start) end = null;
    let kind = null;
    let label = summary;
    let rank = 9;
    if (/^(winter|spring) break$/i.test(summary)) { kind = 'break'; label = summary.replace(/^./, (c) => c.toUpperCase()); }
    else if (PRIORITY_PD.some(([re]) => re.test(summary))) {
      kind = 'pd';
      const i = PRIORITY_PD.findIndex(([re]) => re.test(summary));
      label = PRIORITY_PD[i][1];
      rank = i;
    } else if (HOLIDAY.test(summary)) { kind = 'holiday'; label = summary.replace(/^BC /i, 'B.C. ').replace(/^b\.c\. day$/i, 'B.C. Day'); }
    else if (/early dismissal|staff collaboration/i.test(summary)) {
      kind = 'note';
      const t = clock(rawStart);
      label = /early dismissal/i.test(summary) ? `Early dismissal${t ? ` ${t.replace(':00 ', ' ')}` : ''}` : 'Staff collaboration day';
      rank = /early dismissal/i.test(summary) ? 0 : 1;
    } else if (/conferences|first day of school|last day of (classes|school)|photo (day|retake)/i.test(summary)) {
      kind = 'note';
      label = /last day.*before (winter|spring) break/i.test(summary) ? `Last day before ${/winter/i.test(summary) ? 'winter' : 'spring'} break` : /last day/i.test(summary) ? 'Last day of school' : /first day/i.test(summary) ? 'First day of school' : summary;
    }
    if (!kind) continue;
    const key = `${start}|${kind}`;
    const prev = best.get(key);
    if (!prev || rank < prev.rank) best.set(key, { start, ...(end ? { end } : {}), kind, label, rank });
  }
  return [...best.values()].sort((a, b) => a.start.localeCompare(b.start) || a.kind.localeCompare(b.kind)).map(({ rank, ...e }) => e);
}
