import { handler, refuse } from '../../lib/judge-http.js';
import { callEnded, endTurn, fileOf, keyOk, SID, startCall, view } from '../../lib/judge.js';
import { livePay, passOk } from '../../lib/judge-pay.js';
import * as store from '../../lib/judge-store.js';
import QRCode from 'qrcode';
import { botName, sendList, waitForStart } from '../../lib/judge-telegram.js';

export const config = { maxDuration: 300 };

const site = (req) => `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? req.headers.host}`;
const checked = new Map();

export default (req, res) => handler(async (body) => {
  const { action } = req.query;
  if (action === 'start') {
    if (!keyOk(body.key)) throw refuse(403, 'Please open the full link we shared to get a call.');
    return startCall(body, store);
  }
  if (!SID.test(String(body.sid ?? ''))) return null;
  const { sid } = body;
  let { data: s } = await store.read(fileOf(sid));
  if (!s) return null;

  if (action === 'state') {
    const going = ['ringing', 'shopping', 'checking'].includes(s.step);
    if (going && s.run && Date.now() - (checked.get(sid) ?? s.at) > 5000) {
      checked.set(sid, Date.now());
      if (await callEnded(s.run, process.env.JUDGE_WORKFLOW).catch(() => false)) {
        s = await store.update(fileOf(sid), (x) => (['ringing', 'shopping', 'checking'].includes(x.step) ? { ...x, step: 'dropped' } : null));
        await endTurn(sid, store);
      }
    } else if (going && Date.now() - s.at > 6 * 60_000) s = { ...s, step: 'dropped' };
    return view(s);
  }
  if (action === 'telegram') {
    if (s.step !== 'ready' && s.step !== 'tapped') throw refuse(400, 'The list is not ready yet.');
    if (body.wait !== true) {
      const url = `https://t.me/${await botName()}?start=${s.code}`;
      return { url, qr: await QRCode.toDataURL(url, { margin: 1, width: 440 }) };
    }
    if (s.telegram) return { sent: true };
    const chat = await waitForStart(s.code);
    if (!chat) return { sent: false };
    let mine = false;
    await store.update(fileOf(sid), (x) => ((mine = !x.telegram) ? { ...x, telegram: true } : null));
    if (mine) {
      try {
        await sendList(chat, s.list, `${site(req)}/#s=${sid}`);
      } catch (e) {
        await store.update(fileOf(sid), (x) => ({ ...x, telegram: false })); // So the next try can send it.
        throw e;
      }
    }
    return { sent: true };
  }
  // Only a link from the owner's own Telegram carries a valid pass. See lib/judge-pay.js.
  if (action === 'live') {
    if (!passOk(sid, body.pass)) throw refuse(403, 'Not allowed.');
    if (s.step !== 'ready') throw refuse(400, 'The list is not ready yet.');
    return livePay({ sid, seenTotal: body.total, addressId: process.env.ZEPTO_ADDRESS_ID?.trim() }, store);
  }
  // For everyone else the demo stops here, on purpose.
  if (action === 'pay') {
    if (s.step !== 'ready' && s.step !== 'tapped') throw refuse(400, 'The list is not ready yet.');
    return view(await store.update(fileOf(sid), (x) => ({ ...x, step: 'tapped' })));
  }
  return null;
})(req, res);
