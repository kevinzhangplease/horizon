// POST /api/refresh — starts the researcher (all topics, or { topic: "id" }). PIN required.
import { guard, send, github, readBody, targetBranch, WORKFLOW_FILE } from './_lib.js';

export default async function handler(req, res) {
  if (!(await guard(req, res))) return;
  try {
    const body = await readBody(req);
    const topic = typeof body.topic === 'string' && /^[a-z0-9-]{1,40}$/.test(body.topic) ? body.topic : '';
    const branch = await targetBranch();
    // Don't start a second update while one is queued or running.
    const runs = await github(`/actions/workflows/${WORKFLOW_FILE}/runs?per_page=5`);
    const busy = runs.ok && (runs.data.workflow_runs || []).some((x) => x.status !== 'completed');
    if (busy) return send(res, 409, { error: 'An update is already running — please wait for it to finish.' });
    const r = await github(`/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: 'POST',
      body: { ref: branch, inputs: { topic } },
    });
    if (!r.ok) return send(res, 502, { error: `GitHub could not start the update (${r.status})` });
    send(res, 202, { ok: true, startedAt: new Date().toISOString() });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
}
