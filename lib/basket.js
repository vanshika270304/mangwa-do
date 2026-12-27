// One basket = one call from Mom. States: draft -> ready -> paying -> paid (or problem).
import { randomBytes } from 'node:crypto';
import * as zepto from './zepto.js';
import { parseSize, pick, choices } from './pick.js';
import { load, save } from './store.js';

const all = () => load('baskets', {});
export const getBasket = (id) => (Object.hasOwn(all(), id) ? all()[id] : null);
function put(basket) {
  save('baskets', { ...all(), [basket.id]: { ...basket, updatedAt: Date.now() } });
  return getBasket(basket.id);
}

// Every step touches the same Zepto cart, so steps run one after another.
let queue = Promise.resolve();
function inLine(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export class UserError extends Error {}

// "2 kg" for two packs of 1 kg, shown to the child next to the pack.
function inAll(pack, quantity) {
  const s = parseSize(pack);
  if (!s || s.unit === 'pc' || quantity < 2 || !Number.isInteger(s.amount)) return '';
  const n = s.amount * quantity;
  return n >= 1000 ? `${n / 1000} ${s.unit === 'g' ? 'kg' : 'L'}` : `${n} ${s.unit}`;
}

export function cleanItems(items) {
  if (!Array.isArray(items) || !items.length) throw new UserError('Tell me at least one item.');
  if (items.length > 10) throw new UserError('Please keep the list to 10 items.');
  return items.map((i) => {
    const name = String(i?.name ?? '').trim().slice(0, 80);
    if (!name) throw new UserError('One item has no name.');
    let quantity = Math.round(Number(i.quantity ?? 1));
    if (!(quantity >= 1 && quantity <= 12)) throw new UserError(`Please check the quantity of ${name}.`);
    // "2 kilo aloo" once came as 2 packs of 2 kg. The same number in both places is one amount said twice.
    const size = parseSize(i.size);
    if (quantity > 1 && size && size.unit !== 'pc' && size.amount === quantity * 1000) quantity = 1;
    return { name, said: String(i.said ?? '').trim().slice(0, 60), quantity, size: String(i.size ?? '').slice(0, 30), brand: String(i.brand ?? '').slice(0, 40) };
  });
}

const DEVICE = 'mangwa-do';
const rs = (paisa) => Math.round(Number(paisa) || 0) / 100;

export const listAddresses = async () => (await zepto.call('list_saved_addresses')).addresses ?? [];

// The picker reads one common shape, so put Zepto's products into it, with ratings from the product page.
async function withRatings(products, howMany) {
  const list = (products ?? []).filter((p) => p.productVariantId && p.storeProductId && p.price > 0 && p.availableQuantity > 0).slice(0, howMany);
  return Promise.all(list.map(async (p) => {
    const d = await zepto.call('get_product_details', { product_variant_id: p.productVariantId }).catch(() => ({}));
    return {
      displayName: p.name,
      variations: [{
        spinId: p.productVariantId, skuId: p.storeProductId, displayName: p.name, brandName: d.brand, quantityDescription: p.packSize,
        price: { offerPrice: rs(p.price), mrp: rs(p.mrp ?? p.price) }, isInStockAndAvailable: d.isInStock !== false,
        rating: d.averageRating ? { value: d.averageRating, count: d.totalRatings } : null, imageUrl: p.imageUrl,
        maxQuantity: Math.min(p.availableQuantity, d.maxAllowedQuantity || 12, 12),
      }],
    };
  }));
}

// Zepto's own bill for this cart. This only previews: confirmOrder stays false.
async function preview(addressId, lines) {
  const p = await zepto.call('create_online_payment_order', { confirmOrder: false, userAddressId: addressId });
  if (!p.isPreview || !(p.toPayAmount > 0)) throw new UserError('Zepto did not send a bill for this list. Please try again.');
  if (p.deliverable === false) throw new UserError('Zepto cannot deliver to this address right now.');
  const key = (list) => list.map((i) => `${i.productVariantId}:${i.quantity}`).sort().join('|');
  if (key(p.items) !== key(lines)) throw new UserError('Zepto could not keep every item in the cart. Please make the list again.');
  const items = lines.map((l) => {
    const now = p.items.find((i) => i.productVariantId === l.productVariantId);
    return { ...l, spinId: l.productVariantId, price: rs(now.price) * l.quantity };
  });
  const total = rs(p.toPayAmount);
  const parts = [['Items', items.reduce((n, i) => n + i.price, 0)], ['Delivery', rs(p.deliveryFee)], ['Packaging', rs(p.packagingFee)]];
  const rest = Math.round((total - parts.reduce((n, [, v]) => n + v, 0)) * 100) / 100;
  if (rest) parts.push([rest > 0 ? 'Other charges' : 'Savings', rest]);
  return {
    items, total, bill: parts.map(([label, v]) => ({ label, value: v ? `${v < 0 ? '-' : ''}₹${Math.abs(v)}` : 'Free' })),
    address: [p.deliveryAddress?.label, p.deliveryAddress?.addressLine].filter(Boolean).join(', '),
  };
}

export async function fill(addressId, lines) {
  await zepto.call('select_saved_address', { addressId });
  await zepto.call('update_cart', {
    deviceId: DEVICE, replaceCart: true,
    cartItems: lines.map(({ productVariantId, storeProductId, quantity, name, unit, mrp, pack, image }) => ({
      productVariantId, storeProductId, quantity, name, price: Math.round(unit * 100), mrp: Math.round(mrp * 100), packSize: pack, imageUrl: image,
    })),
  });
  return preview(addressId, lines);
}

// "What chocolates are there?" Real things in stock near her. See choices() for the order.
export function look(what, addressId = load('settings', {}).addressId) {
  const query = String(what ?? '').trim().slice(0, 80);
  if (!query) throw new UserError('Say what to look for.');
  return inLine(async () => {
    if (!addressId) throw new UserError("Choose Mom's address first.");
    await zepto.call('select_saved_address', { addressId });
    const { products } = await zepto.call('search_products', { query });
    return choices(await withRatings(products, 10), query);
  });
}
export const suggest = async (what, addressId) => (await look(what, addressId)).top;

// Finds the products and fills the real cart. The family app and the judge demo both use this.
export async function fillCart(rawItems, addressId) {
  const wants = cleanItems(rawItems);
  await zepto.call('select_saved_address', { addressId: addressId });
  const each = Math.max(3, Math.min(8, Math.floor(40 / wants.length)));
  const found = await Promise.all(
    wants.map(async (want) => {
      const res = await zepto.call('search_products', { query: [want.brand, want.name, want.size].filter(Boolean).join(' ') });
      return { want, ...pick(await withRatings(res.products, each), want) };
    }),
  );
  const got = found.filter((f) => f.choice);
  const missing = found.filter((f) => !f.choice).map((f) => f.want.name);
  if (!got.length) return { cart: null, why: [], missing };

  const lines = new Map();
  for (const { choice: c, want, packs } of got) {
    const line = lines.get(c.spinId) ?? { productVariantId: c.spinId, storeProductId: c.skuId, name: c.name, pack: c.pack, unit: c.price, mrp: c.mrp, image: c.image, quantity: 0 };
    line.quantity = Math.min(line.quantity + want.quantity * packs, c.max || 12);
    lines.set(c.spinId, line);
  }
  const cart = await fill(addressId, [...lines.values()]);
  const why = got.map(({ want, choice, notes, compared }) => ({
    asked: want.name, said: want.said, size: want.size, inAll: inAll(choice.pack, lines.get(choice.spinId).quantity), spinId: choice.spinId, rating: choice.rating, ratingCount: choice.ratingCount, mrp: choice.mrp, notes, compared,
  }));
  return { cart, why, missing };
}

export function shop(rawItems) {
  return inLine(async () => {
    const { addressId } = load('settings', {});
    if (!addressId) throw new UserError("Choose Mom's address first.");
    const store = all();
    const { cart, why, missing } = await fillCart(rawItems, addressId);
    if (!cart) return { basket: null, missing };

    const drafts = Object.values(store).filter((b) => b.status === 'draft' || b.status === 'ready');
    for (const b of drafts) put({ ...b, status: 'replaced' });
    const basket = put({
      id: randomBytes(16).toString('base64url'),
      status: 'draft',
      createdAt: Date.now(),
      addressId,
      cart,
      why,
      missing,
    });
    return { basket, missing };
  });
}

export function momSaidYes(id) {
  return inLine(async () => {
    const b = getBasket(id);
    if (!b || !['draft', 'ready'].includes(b.status)) throw new UserError('That list is no longer active.');
    return put({ ...b, status: 'ready' });
  });
}

// Runs only when the child taps Pay. `seenTotal` is the amount on the child's screen.
export function pay(id, seenTotal) {
  return inLine(async () => {
    const b = getBasket(id);
    if (!b) throw new UserError('This list was not found.');
    if (b.status === 'paying' && b.payment.expiresAt > Date.now()) return { url: b.payment.url };
    if (b.status !== 'ready') throw new UserError('This list cannot be paid for now.');

    // Put Mom's exact list back in the cart and ask Zepto for today's bill.
    const cart = await fill(b.addressId, b.cart.items.map(({ spinId, price, ...line }) => line));
    if (cart.total !== seenTotal) {
      put({ ...b, cart });
      return { changed: true };
    }

    // Saved before ordering: if the answer gets lost we must never order twice.
    put({ ...b, cart, status: 'unknown' });
    let answer;
    try {
      answer = await zepto.raw('create_online_payment_order', { confirmOrder: true, userAddressId: b.addressId });
    } catch (e) {
      if (e.code === 'login') {
        put({ ...b, cart });
        throw e;
      }
      throw new UserError(CHECK);
    }
    const { url, orderId } = readOrder(answer);
    if (!url || !orderId) throw new UserError(CHECK);
    put({ ...b, cart, status: 'paying', payment: { url, orderId, every: 5000, expiresAt: Date.now() + 10 * 60_000 } });
    watch(id);
    return { url };
  });
}

const CHECK = 'We could not tell if Zepto took this order. Check your orders in the Zepto app before trying again.';

// Walks an answer and returns every [key, value] pair, however deep.
function pairs(v, key = '') {
  if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => pairs(x, Array.isArray(v) ? key : k));
  return [[key, v]];
}
const textOf = (r) => (r?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

export function readOrder(answer) {
  if (answer?.isError) return {};
  const all = pairs(answer?.structuredContent ?? {});
  const text = textOf(answer);
  const https = (v) => typeof v === 'string' && v.startsWith('https://');
  const url = all.find(([k, v]) => /pay/i.test(k) && https(v))?.[1]
    ?? all.find(([k, v]) => /(link|url)$/i.test(k) && !/image/i.test(k) && https(v))?.[1]
    ?? text.match(/https:\/\/[^\s)"'<>\]*]+/)?.[0];
  const orderId = all.find(([k, v]) => /^order_?id$/i.test(k) && v)?.[1] ?? text.match(/order\s*id["*`\s:]+([\w-]{6,})/i)?.[1];
  return { url, orderId: orderId && String(orderId) };
}

export function readPayment(answer) {
  if (answer?.isError) return 'waiting';
  const all = pairs(answer?.structuredContent ?? {});
  const word = String(all.find(([k]) => /^payment_?status$/i.test(k))?.[1] ?? textOf(answer).match(/payment\s*status["*`\s:]+([a-z_]+)/i)?.[1] ?? '');
  if (/^(success|succeeded|paid|completed|captured)$/i.test(word)) return 'paid';
  if (/^(failed|failure|cancelled|canceled|expired)$/i.test(word)) return 'failed';
  return 'waiting';
}

const watching = new Set();
async function watch(id) {
  if (watching.has(id)) return;
  watching.add(id);
  const { orderId, every, expiresAt } = getBasket(id).payment;
  const newer = () => Object.values(all()).some((b) => b.createdAt > getBasket(id).createdAt);
  // If Mom made a newer list meanwhile, an unpaid old one must not come back.
  const finish = (status) => put({ ...getBasket(id), status: status === 'ready' && newer() ? 'replaced' : status });
  try {
    while (Date.now() < expiresAt) {
      try {
        const s = readPayment(await zepto.raw('check_payment_status', { orderId }));
        if (s === 'paid') return finish('paid');
        if (s === 'failed') return finish('ready');
      } catch (e) {
        if (e.code === 'login') return finish('unknown');
      }
      await new Promise((r) => setTimeout(r, every));
    }
    finish('unknown');
  } catch {
    finish('unknown');
  } finally {
    watching.delete(id);
  }
}

export function resumeWatching() {
  for (const b of Object.values(all())) if (b.status === 'paying') watch(b.id);
}
