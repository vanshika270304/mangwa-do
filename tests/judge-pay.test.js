import test from 'node:test';
import assert from 'node:assert/strict';
import { livePay, passOk, payPass } from '../lib/judge-pay.js';

const sid = 'a'.repeat(22);
const setup = (total = 190, at = Date.now()) => {
  let s = { at, step: 'ready', list: { items: [{ spinId: 'x', price: 54, productVariantId: 'x', quantity: 2 }], bill: [], total: 190 } };
  let orders = 0;
  return {
    store: { update: async (p, f) => { const n = f(s); if (n) s = n; return s; } },
    shop: { fill: async () => ({ items: [], bill: [], total }), order: async () => { orders += 1; return { structuredContent: { paymentLink: 'https://pay.example/1', orderId: 'order-123' } }; } },
    orders: () => orders, now: () => s,
  };
};
test('the pass works for one list only, and only while live pay is on', () => {
  process.env.TELEGRAM_BOT_TOKEN = 'test'; process.env.LIVE_PAY = 'on';
  assert.ok(passOk(sid, payPass(sid)));
  assert.ok(!passOk('b'.repeat(22), payPass(sid)));
  assert.ok(!passOk(sid, '')); assert.ok(!passOk(sid, undefined));
  const pass = payPass(sid);
  process.env.LIVE_PAY = '';
  assert.ok(!passOk(sid, pass)); assert.ok(!passOk(sid, '')); assert.equal(payPass(sid), '');
});
test('two taps make one order and give the same page', async () => {
  const t = setup();
  const a = await livePay({ sid, seenTotal: 190 }, t.store, t.shop);
  const b = await livePay({ sid, seenTotal: 190 }, t.store, t.shop);
  assert.deepEqual([a, b], [{ url: 'https://pay.example/1' }, { url: 'https://pay.example/1' }]);
  assert.equal(t.orders(), 1);
});
test('a changed bill never orders, and can be tapped again', async () => {
  const t = setup(200);
  assert.deepEqual(await livePay({ sid, seenTotal: 190 }, t.store, t.shop), { changed: true });
  assert.equal(t.orders(), 0); assert.equal(t.now().list.total, 200); assert.equal(t.now().live, undefined);
});
test('a lost answer or an old list never orders again', async () => {
  const t = setup(); let n = 0;
  t.shop.order = async () => { n += 1; throw new Error('lost'); };
  await assert.rejects(livePay({ sid, seenTotal: 190 }, t.store, t.shop), /Check your orders/);
  await assert.rejects(livePay({ sid, seenTotal: 190 }, t.store, t.shop), /Check your orders/);
  assert.equal(n, 1);
  const old = setup(190, Date.now() - 2 * 60 * 60_000);
  await assert.rejects(livePay({ sid, seenTotal: 190 }, old.store, old.shop), /too old/);
  assert.equal(old.orders(), 0);
});
