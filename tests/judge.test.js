import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
process.env.JUDGE_KEY = 'right-key'; process.env.HALLOO_API_KEY = 'k';
const { keyOk, sessionFor, startCall, takeTurn, view } = await import('../lib/judge.js');

const memory = () => { const m = new Map(); return { m, read: async (p) => ({ data: m.get(p) ?? null }), update: async (p, f) => { const n = f(m.get(p) ?? null); if (n) m.set(p, n); return n ?? m.get(p); } }; };
const ok = async () => new Response(JSON.stringify({ workflow_run_id: 7 }), { status: 200 });

test('only the private link can start calls', () => {
  assert.ok(keyOk('right-key')); assert.ok(!keyOk('wrong')); assert.ok(!keyOk(undefined));
});
test('one call at a time, and a limit for each number', () => {
  let g = takeTurn(null, 's1', 'a', 0);
  assert.throws(() => takeTurn(g, 's2', 'b', 1000), /line is busy/);
  assert.throws(() => takeTurn(g, 's2', 'a', 1000), /just went out/);
  g = takeTurn(g, 's2', 'a', 60_000); g = takeTurn(g, 's3', 'a', 120_000);
  assert.throws(() => takeTurn(g, 's4', 'a', 1e9), /already used/);
  assert.throws(() => takeTurn({ total: 80, numbers: {}, active: null }, 's', 'z', 0), /used up/);
});
test('needs a yes, and never saves the phone number', async () => {
  const s = memory();
  await assert.rejects(startCall({ phone: '9876543210' }, s, ok), /tick the box/);
  const { sid } = await startCall({ phone: '9876543210', agreed: true }, s, ok);
  assert.ok(!JSON.stringify([...s.m]).includes('9876543210'));
  const { secret } = s.m.get(`judge/${sid}.json`);
  assert.ok(await sessionFor(`${sid}.${secret}`, s));
  assert.equal(await sessionFor(`${sid}.nope`, s), null);
});
test('a call that could not start frees the line', async () => {
  const s = memory();
  await assert.rejects(startCall({ phone: '9876543210', agreed: true }, s, async () => new Response('', { status: 500 })), /could not start/);
  assert.equal(s.m.get('judge/gate.json').active, null);
});
test('the browser never gets the address or a secret', () => {
  const out = JSON.stringify(view({ secret: 'S3', code: 'C0DE', run: 9, step: 'ready', at: 1, looked: [], list: { address: 'HOME', addressId: 'HOME', items: [{ name: 'x', address: 'HOME', storeProductId: 'q' }], why: [], bill: [], total: 1, missing: [] } }));
  assert.ok(!/S3|C0DE|HOME/.test(out));
});
test('no judge route can order or pay', () => {
  const files = [...readdirSync('api', { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `api/${f}`), 'lib/judge.js', 'lib/judge-http.js'];
  for (const f of files) assert.ok(!/create_\w*order|confirmOrder|\bpay\(|import \{[^}]*\bpay\b/.test(readFileSync(f, 'utf8')), f);
});
test('a weak version tag still allows saving', async () => {
  const { strong } = await import('../lib/judge-store.js');
  assert.equal(strong('W/"abc"'), '"abc"');
  assert.equal(strong('"abc"'), '"abc"');
});
test('the server keeps waiting for Start, even after a missed look', async () => {
  const { waitForStart } = await import('../lib/judge-telegram.js');
  let looks = 0;
  const find = async () => { looks += 1; if (looks === 1) throw new Error('busy'); return looks === 3 ? 42 : null; };
  assert.equal(await waitForStart('c', { find, gapMs: 1, forMs: 2000 }), 42);
  assert.equal(await waitForStart('c', { find: async () => null, gapMs: 1, forMs: 10 }), null);
});
