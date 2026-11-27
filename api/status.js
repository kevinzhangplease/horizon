// GET /api/status — state of the most recent update run (public, read-only).
import { send, github, missingConfig, WORKFLOW_FILE } from './_lib.js';

export default async function handler(req, res) {
  if (missingConfig().length) return send(res, 200, { configured: false });
  const r = await github(`/actions/workflows/${WORKFLOW_FILE}/runs?per_page=1`);
  if (!r.ok) return send(res, 200, { configured: true, error: `GitHub ${r.status}` });
  const run = r.data.workflow_runs?.[0];
  send(res, 200, {
    configured: true,
    run: run ? {
      status: run.status, // queued | in_progress | completed
      conclusion: run.conclusion, // success | failure | null
      createdAt: run.created_at,
      updatedAt: run.updated_at,
      url: run.html_url,
    } : null,
  });
}
