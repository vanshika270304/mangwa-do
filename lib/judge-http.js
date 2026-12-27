// Shared by every judge route: JSON in, JSON out, and no private error text.
import { CallError } from './calls.js';
import { UserError } from './basket.js';

export const handler = (fn, { agent = false } = {}) => async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) return res.status(405).json({ error: 'Not allowed.' });
  try {
    const out = await fn(req.body ?? {});
    res.status(out === null ? 404 : 200).json(out ?? { error: 'Not found.' });
  } catch (e) {
    const known = e instanceof CallError || e instanceof UserError;
    console.error(e.name, e.message);
    // The voice agent always needs a normal answer, so it can tell her what happened.
    if (agent) return res.status(e.status ?? 200).json({ filled: false, failed: true });
    res.status(e.status ?? (known ? 400 : 500)).json({ error: known || e.status ? e.message : 'Something went wrong. Please try again.' });
  }
};
export const refuse = (status, message) => Object.assign(new Error(message), { status });
