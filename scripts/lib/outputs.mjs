// Writes the generated files: the all-events calendar feed plus one feed per topic.
import { writeFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { buildICS } from '../../lib/ics.mjs';

export async function writeFeeds(root, events, topics) {
  const byId = Object.fromEntries(topics.map((t) => [t.id, t]));
  await writeFile(path.join(root, 'calendar.ics'), buildICS(events, byId));
  const keep = new Set();
  for (const t of topics) {
    const mine = events.filter((e) => e.topicId === t.id);
    const file = `calendar-${t.id}.ics`;
    keep.add(file);
    await writeFile(path.join(root, file), buildICS(mine, byId, { name: `Horizon — ${t.name}` }));
  }
  for (const f of await readdir(root)) if (/^calendar-.+\.ics$/.test(f) && !keep.has(f)) await unlink(path.join(root, f));
}
