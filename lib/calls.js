// Starts the call to Mom. Each call gets its own one-time pass, and only that pass can use the cart tools.
import { randomBytes } from 'node:crypto';

const BASE = 'https://converse.tryhalloo.in';
const PASS_MS = 15 * 60_000;
const calls = new Map();

export class CallError extends Error {}

export const canCall = () => Boolean(process.env.HALLOO_API_KEY?.trim());

export function cleanPhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const phone = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(phone)) throw new CallError('Enter a 10-digit Indian mobile number.');
  return phone;
}

const live = (c) => c && c.expiresAt > Date.now();
export const callFor = (pass) => (live(calls.get(pass)) ? calls.get(pass) : null);
export const latestCall = () => [...calls.values()].at(-1) ?? null;

export async function callMom(rawPhone, send = fetch) {
  const phone = cleanPhone(rawPhone);
  if (!canCall()) throw new CallError('Add HALLOO_API_KEY to .env.local first.');
  const last = latestCall();
  if (last && Date.now() - last.startedAt < 60_000) throw new CallError('A call just went out. Wait a minute before trying again.');

  const pass = randomBytes(24).toString('base64url');
  const call = { startedAt: Date.now(), expiresAt: Date.now() + PASS_MS, basketId: null, step: 'ringing', link: null, sent: false };
  calls.set(pass, call);
  let res;
  try {
    res = await send(`${BASE}/api/v1/public/agent/mangwa-do`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.HALLOO_API_KEY.trim() },
      body: JSON.stringify({ phone_number: `+91${phone}`, initial_context: { call_pass: pass } }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // The phone may still ring, so keep the pass and do not retry.
    throw new CallError('Halloo did not answer. The phone may still ring, so wait a minute before trying again.');
  }
  if (!res.ok) {
    calls.delete(pass);
    throw new CallError(res.status === 401 || res.status === 403 ? 'Halloo did not accept the API key.' : `Halloo could not start the call (${res.status}).`);
  }
  return call;
}
