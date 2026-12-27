// A stand-in Zepto checks our safety rules. It is used only by this test, never by the app.
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'mangwa-'));
const { save } = await import('../lib/store.js');
const { getBasket, momSaidYes, pay, readOrder, readPayment, shop, suggest } = await import('../lib/basket.js');

let cart, calls, checkout, payment, extra, dropItem;
const goods = { milk: 30, atta: 250 };
const bill = () => ({ isPreview: true, deliverable: true, items: cart.slice(dropItem ? 1 : 0).map((i) => ({ productVariantId: i.productVariantId, quantity: i.quantity, price: goods[i.productVariantId] * 100 })), toPayAmount: cart.reduce((n, i) => n + goods[i.productVariantId] * i.quantity, extra) * 100, deliveryFee: 0, packagingFee: 0 });
const tools = {
  select_saved_address: () => ({ ok: 1 }),
  search_products: ({ query }) => ({ products: goods[query] ? [{ productVariantId: query, storeProductId: `s-${query}`, name: query, packSize: '1 kg', price: goods[query] * 100, mrp: 30000, availableQuantity: 20 }] : [] }),
  get_product_details: () => ({ brand: 'B', averageRating: 4.5, totalRatings: 100, isInStock: true }),
  update_cart: ({ cartItems }) => ((cart = cartItems), { items: cartItems }),
  create_online_payment_order: ({ confirmOrder }) => (confirmOrder ? checkout() : bill()),
  check_payment_status: () => payment,
};
globalThis.fetch = async (url, { body }) => {
  const { id, method, params } = JSON.parse(body);
  const reply = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'content-type': 'application/json' } });
  if (method === 'initialize') return reply({ protocolVersion: '2025-06-18' });
  if (method !== 'tools/call') return new Response(null, { status: 202 });
  calls.push(params);
  const data = tools[params.name](params.arguments);
  if (data === 'lost') throw new TypeError('network');
  return data.error ? reply({ isError: true, content: [{ type: 'text', text: data.error }] }) : reply({ structuredContent: { success: true, data } });
};
const orders = () => calls.filter((c) => c.arguments.confirmOrder === true).length;
const cash = () => calls.filter((c) => /create_order|wallet|reserve/.test(c.name)).length;
const orderOk = () => ({ paymentLink: 'https://pay.example/x', orderId: 'order-1' });

beforeEach(() => {
  cart = []; calls = []; extra = 0; dropItem = false; checkout = orderOk;
  payment = { paymentStatus: 'SUCCESS' };
  save('zepto', { access_token: 't', expires_at: Date.now() + 1e9 });
  save('settings', { addressId: 'a1' });
  save('baskets', {});
});
const list = [{ name: 'milk', quantity: 2 }, { name: 'atta' }, { name: 'unicorn' }];
const ready = async () => (await momSaidYes((await shop(list)).basket.id)).id;

test('fills the cart, reports the missing item and never orders by itself', async () => {
  const { basket, missing } = await shop(list);
  assert.equal(basket.cart.total, 310);
  assert.deepEqual(missing, ['unicorn']);
  await momSaidYes(basket.id);
  assert.equal(orders(), 0);
});
test('cannot pay before Mom says yes', async () => {
  const { basket } = await shop(list);
  await assert.rejects(pay(basket.id, 310), /cannot be paid/);
  assert.equal(orders(), 0);
});
test('paying uses the online link, never cash, and two taps make one order', async () => {
  payment = { paymentStatus: 'PENDING' };
  const id = await ready();
  const [a, b] = await Promise.all([pay(id, 310), pay(id, 310)]);
  assert.equal(a.url, 'https://pay.example/x');
  assert.equal(b.url, a.url);
  assert.equal(orders(), 1);
  assert.equal(cash(), 0);
  payment = { paymentStatus: 'SUCCESS' };
});
test('shows a new total instead of charging it', async () => {
  const id = await ready();
  extra = 25;
  assert.deepEqual(await pay(id, 310), { changed: true });
  assert.equal(orders(), 0);
  assert.equal(getBasket(id).cart.total, 335);
});
test('puts back her exact list if the cart was changed', async () => {
  const id = await ready();
  cart = [{ productVariantId: 'milk', quantity: 9 }];
  await pay(id, 310);
  assert.deepEqual(cart.map((i) => i.quantity), [2, 1]);
});
test('stops when Zepto drops an item', async () => {
  const id = await ready();
  dropItem = true;
  await assert.rejects(pay(id, 310), /could not keep every item/);
  assert.equal(orders(), 0);
});
test('a lost answer never leads to a second order', async () => {
  const id = await ready();
  checkout = () => 'lost';
  await assert.rejects(pay(id, 310), /Check your orders/);
  await assert.rejects(pay(id, 310), /cannot be paid/);
  assert.equal(orders(), 1);
});
test('reads Zepto order and payment answers, and never guesses success', () => {
  assert.deepEqual(readOrder({ content: [{ type: 'text', text: 'Order ID: abc-123456\nPay: https://pay.example/y' }] }), { url: 'https://pay.example/y', orderId: 'abc-123456' });
  assert.equal(readPayment({ content: [{ type: 'text', text: 'We will tell you when payment is a success' }] }), 'waiting');
  assert.equal(readPayment({ structuredContent: { status: 'success', paymentStatus: 'PENDING' } }), 'waiting');
});
test('a newer call replaces the older list', async () => {
  const id = await ready();
  await shop([{ name: 'milk' }]);
  assert.equal(getBasket(id).status, 'replaced');
  await assert.rejects(pay(id, 310), /cannot be paid/);
});

test('an unpaid earlier list never blocks Mom, and does not come back', async () => {
  payment = { paymentStatus: 'PENDING' };
  const id = await ready();
  await pay(id, 310);
  const { basket } = await shop([{ name: 'milk' }]);
  assert.equal(basket.cart.total, 30);
  assert.equal(getBasket(id).status, 'paying');
  payment = { paymentStatus: 'FAILED' };
  for (let i = 0; i < 80 && getBasket(id).status === 'paying'; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(getBasket(id).status, 'replaced');
});
test('suggests only things that are really there', async () => {
  assert.deepEqual((await suggest('milk')).map((c) => c.name), ['milk']);
  assert.deepEqual(await suggest('unicorn'), []);
});
