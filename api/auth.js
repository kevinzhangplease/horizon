// POST /api/auth — checks the PIN so the page can unlock edit mode.
import { guard, send } from './_lib.js';

export default async function handler(req, res) {
  if (!(await guard(req, res))) return;
  send(res, 200, { ok: true });
}
