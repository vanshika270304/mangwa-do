// The judge demo. A judge plays Mummy on a real call, then her child on the page.
// The cart is real. Judges can never place an order (the owner's own link can, see judge-pay.js), and the address is never saved or sent.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { CallError, cleanPhone } from './calls.js';

const PER_NUMBER = 3;
const IN_ALL = 80;
const CALL_MS = 5 * 60_000;
export const SID = /^[\w-]{22}$/;
const env = (k) => process.env[k]?.trim() || '';
const sha = (s) => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
export const keyOk = (key) => Boolean(env('JUDGE_KEY')) && same(key ?? '', env('JUDGE_KEY'));
export const fileOf = (sid) => `judge/${sid}.json`;
const GATE = 'judge/gate.json';

// One shared cart, so one call at a time. Numbers are kept only as a scrambled code, to count calls.
export function takeTurn(gate, sid, who, now = Date.now()) {
  const g = gate ?? { total: 0, numbers: {}, active: null };
  if (g.active && g.active.until > now && g.active.who !== who) throw new CallError('Our line is busy with another call. Please try again in a few minutes.');
  if (g.active && g.active.who === who && now - g.active.at < 45_000) throw new CallError('Your call just went out. Please give it a moment.');
  if ((g.numbers[who] ?? 0) >= PER_NUMBER) throw new CallError('This number has already used its 3 calls.');
  if (g.total >= IN_ALL) throw new CallError('All our test calls are used up for now.');
  return { total: g.total + 1, numbers: { ...g.numbers, [who]: (g.numbers[who] ?? 0) + 1 }, active: { sid, who, at: now, until: now + CALL_MS } };
}

export async function startCall({ phone: raw, agreed }, store, send = fetch) {
  const phone = cleanPhone(raw);
  if (agreed !== true) throw new CallError('Please tick the box so we may call you.');
  if (!env('HALLOO_API_KEY')) throw new CallError('Calls are not set up yet.');
  const sid = randomBytes(16).toString('base64url');
  const secret = randomBytes(18).toString('base64url');
  const who = createHmac('sha256', env('JUDGE_KEY')).update(phone).digest('base64url').slice(0, 20);
  await freeIfDone(store, who, send);
  await store.update(GATE, (g) => takeTurn(g, sid, who));
  await store.update(fileOf(sid), () => ({ secret, step: 'ringing', at: Date.now(), looked: [], list: null, code: randomBytes(12).toString('hex') }));
  let res;
  try {
    res = await send('https://converse.tryhalloo.in/api/v1/public/agent/mangwa-do-judge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': env('HALLOO_API_KEY') },
      body: JSON.stringify({ phone_number: `+91${phone}`, initial_context: { call_pass: `${sid}.${secret}` } }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { sid }; // It may still ring, so do not call twice.
  }
  if (!res.ok) {
    await endTurn(sid, store);
    throw new CallError(`The call could not start (${res.status}). Please try again.`);
  }
  const run = (await res.json().catch(() => ({}))).workflow_run_id;
  if (Number.isInteger(run)) await store.update(fileOf(sid), (s) => ({ ...s, run }));
  return { sid };
}

// Someone may have hung up and closed the page. Then the line is free, so do not say busy.
async function freeIfDone(store, who, send) {
  const active = (await store.read(GATE)).data?.active;
  if (!active || active.who === who || active.until <= Date.now()) return;
  const run = (await store.read(fileOf(active.sid))).data?.run;
  if (run && await callEnded(run, env('JUDGE_WORKFLOW'), send).catch(() => false)) await endTurn(active.sid, store);
}

export const endTurn = (sid, store) => store.update(GATE, (g) => (g?.active?.sid === sid ? { ...g, active: null } : null));

export async function sessionFor(pass, store) {
  const [sid, secret] = String(pass ?? '').split('.');
  if (!SID.test(sid ?? '') || !secret) return null;
  const { data } = await store.read(fileOf(sid));
  return data && same(secret, data.secret) && Date.now() - data.at < 15 * 60_000 ? { sid, ...data } : null;
}

export async function callEnded(run, workflow, send = fetch) {
  const res = await send(`https://converse.tryhalloo.in/api/v1/workflow/${workflow}/runs/${run}`, {
    headers: { 'X-API-Key': env('HALLOO_API_KEY') }, signal: AbortSignal.timeout(8000),
  });
  return res.ok && (await res.json()).is_completed === true;
}

// What the browser may see. Built field by field, so secrets and the address cannot slip through.
export const view = (s) => ({
  step: s.step, at: s.at, saidYesAt: s.saidYesAt ?? null, looked: s.looked, telegram: Boolean(s.telegram),
  list: s.list && {
    items: s.list.items.map(({ spinId, name, pack, quantity, price, image }) => ({ spinId, name, pack, quantity, price, image })),
    why: s.list.why, bill: s.list.bill, total: s.list.total, missing: s.list.missing,
  },
});
