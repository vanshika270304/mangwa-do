// Real payment, for the owner only. The pass is sent to one Telegram chat and works for one list.
// It opens Zepto's own UPI page. Money moves only if the owner then pays there.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { fill, readOrder, UserError } from './basket.js';
import { fileOf } from './judge.js';
import * as zepto from './zepto.js';

const sha = (s) => createHash('sha256').update(String(s)).digest();
const isOn = () => process.env.LIVE_PAY?.trim() === 'on';
// Not made from the judge key, because every judge has that one.
export const payPass = (sid) => (isOn() ? createHmac('sha256', process.env.TELEGRAM_BOT_TOKEN.trim()).update(`pay:${sid}`).digest('base64url') : '');
export const passOk = (sid, pass) => isOn() && timingSafeEqual(sha(pass ?? ''), sha(payPass(sid)));

const CHECK = 'We could not tell if Zepto took this order. Check your orders in the Zepto app first.';

export async function livePay({ sid, seenTotal, addressId }, store, shop = { fill, order: () => zepto.raw('create_online_payment_order', { confirmOrder: true, userAddressId: addressId }) }) {
  const path = fileOf(sid);
  let before, claimed = false;
  // Claimed before anything else, so two taps can never make two orders.
  await store.update(path, (s) => {
    before = s; claimed = false;
    if (s.live || Date.now() - s.at > 60 * 60_000) return null;
    claimed = true;
    return { ...s, live: { at: Date.now() } };
  });
  if (!claimed) {
    if (before.live?.url && Date.now() - before.live.at < 10 * 60_000) return { url: before.live.url };
    throw new UserError(before.live ? (before.live.url ? 'This payment page has expired. Please make a new call.' : CHECK) : 'This list is too old to pay. Please make a new call.');
  }
  const release = (change = {}) => store.update(path, ({ live, ...s }) => ({ ...s, ...change }));
  let cart;
  try {
    cart = await shop.fill(addressId, before.list.items.map(({ spinId, price, ...line }) => line));
  } catch (e) {
    await release();
    throw e;
  }
  if (cart.total !== seenTotal) {
    await release({ list: { ...before.list, items: cart.items, bill: cart.bill, total: cart.total } });
    return { changed: true };
  }
  // From here an order may exist, so the claim stays even if the answer is lost.
  const { url, orderId } = readOrder(await shop.order().catch(() => null));
  if (!url || !orderId) throw new UserError(CHECK);
  await store.update(path, (s) => ({ ...s, live: { at: Date.now(), url } }));
  return { url };
}
