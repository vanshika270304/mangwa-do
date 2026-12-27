// Tools the voice agent uses on a judge's call. The pass ties each request to one call.
import { fillCart, look, UserError } from '../../lib/basket.js';
import { handler, refuse } from '../../lib/judge-http.js';
import { endTurn, fileOf, sessionFor } from '../../lib/judge.js';
import { sendCopy } from '../../lib/judge-telegram.js';
import { payPass } from '../../lib/judge-pay.js';
import * as store from '../../lib/judge-store.js';
import { readBack, readChoices, spoken } from '../../lib/speech.js';

const address = () => process.env.ZEPTO_ADDRESS_ID?.trim();

export default (req, res) => handler(async (body) => {
  const s = await sessionFor(body.call_pass, store);
  if (!s) throw refuse(401, 'Not allowed.');
  const save = (change) => store.update(fileOf(s.sid), (x) => ({ ...x, ...change(x) }));

  if (req.query.action === 'suggest') {
    const { top: found, also } = await look(body.what, address());
    const looked = { what: String(body.what).slice(0, 60), found: found.map((c) => ({ name: spoken(c.name), price: c.price, rating: c.rating, image: c.image })) };
    await save((x) => ({ looked: [...x.looked, looked].slice(-6) }));
    return { say: readChoices(found), also: also.map((c) => `${spoken(c.name)}, ₹${c.price}`) };
  }
  if (req.query.action === 'fill') {
    let items = body.items;
    if (typeof items === 'string') try { items = JSON.parse(items); } catch { items = null; }
    if (Array.isArray(items)) items = items.map((i) => (typeof i === 'string' ? { name: i, said: i } : i));
    const marked = save(() => ({ step: 'shopping' }));
    try {
      // Filling replaces the whole cart, so one quick retry is safe.
      const { cart, why, missing } = await fillCart(items, address()).catch((e) => {
        if (e instanceof UserError || e.code === 'login') throw e;
        return fillCart(items, address());
      });
      await marked;
      const list = cart && { items: cart.items, bill: cart.bill, total: cart.total, why, missing };
      await save(() => ({ step: cart ? 'checking' : 'ringing', list }));
      return { filled: Boolean(cart), say: readBack({ basket: cart && { cart, why }, missing }) };
    } catch (e) {
      await marked.catch(() => {});
      await save(() => ({ step: 'ringing' }));
      throw e;
    }
  }
  if (req.query.action === 'confirm') {
    if (!s.list) return { done: false, say: 'अभी कार्ट में कुछ नहीं है। क्या मंगवाना है?' };
    await save(() => ({ step: 'ready', saidYesAt: Date.now() }));
    // v=1 opens a copy, so tapping Pay there does not change the caller's own page.
    const link = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? req.headers.host}/#s=${s.sid}&v=1${payPass(s.sid) && `&p=${payPass(s.sid)}`}`;
    await Promise.all([
      endTurn(s.sid, store),
      // Once per call, and a Telegram hitch must never spoil the call itself.
      process.env.OWNER_CHAT && s.step !== 'ready' && sendCopy(s.list, link).catch((e) => console.error('copy', e.message)),
    ]);
    return { done: true, say: 'हो गया। लिस्ट आपके बच्चे के पास पहुँच गई है।' };
  }
  return null;
}, { agent: true })(req, res);
