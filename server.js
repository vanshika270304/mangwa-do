import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

// Node 20.11 has no loadEnvFile, so read the simple KEY=value lines here.
for (const envFile of ['.env.local', '.env.vercel'].map((f) => join(import.meta.dirname, f))) {
  if (!existsSync(envFile)) continue;
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) process.env[m[1]] ??= m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
}

const zepto = await import('./lib/zepto.js');
const telegram = await import('./lib/telegram.js');
const baskets = await import('./lib/basket.js');
const { childMessage, readBack, readChoices } = await import('./lib/speech.js');
const calls = await import('./lib/calls.js');
const { load, save } = await import('./lib/store.js');

const PORT = Number(process.env.PORT || 4320);
const REDIRECT = `http://localhost:${PORT}/callback`;
const PUBLIC = join(import.meta.dirname, 'public');
const LOCAL = join(import.meta.dirname, 'local');
const FAMILY = join(import.meta.dirname, 'family');

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const page = async (res, file, type = 'text/html', dir = LOCAL) => {
  const body = await readFile(join(dir, file));
  res.writeHead(200, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  res.end(body);
};

async function readBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new baskets.UserError('Send JSON.');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 20_000) throw new baskets.UserError('Too much data.');
  }
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new baskets.UserError('Send valid JSON.');
  }
}

// Setup screens open only on this laptop, never through a public link.
function onThisLaptop(req) {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const forwarded = Object.keys(req.headers).some((h) => h.startsWith('cf-') || h.startsWith('x-forwarded') || h === 'forwarded');
  const host = `localhost:${PORT}`;
  const origin = req.headers.origin;
  return local && !forwarded && req.headers.host === host && (!origin || origin === `http://${host}`);
}

// The temporary public address, written by the tunnel script.
const publicUrl = () => {
  try { return readFileSync(join(import.meta.dirname, 'data', 'public-url.txt'), 'utf8').trim(); } catch { return ''; }
};
const linkFor = (id) => `${(process.env.PUBLIC_URL?.trim() || publicUrl() || `http://localhost:${PORT}`).replace(/\/$/, '')}/b/${id}`;

async function confirmAndSend(id) {
  const basket = await baskets.momSaidYes(id);
  if (!telegram.hasBot() || !telegram.childChat()) return { sent: false, link: linkFor(id) };
  try {
    await telegram.sendToChild(childMessage(basket), linkFor(id));
    return { sent: true, link: linkFor(id) };
  } catch (e) {
    console.error(e.message);
    return { sent: false, link: linkFor(id) };
  }
}

const childView = (b) => ({
  status: b.status, items: b.cart.items, bill: b.cart.bill, total: b.cart.total, address: b.cart.address,
  why: b.why, missing: b.missing, createdAt: b.createdAt,
});

async function route(req, res) {
  const { pathname, searchParams } = new URL(req.url, 'http://x');
  const is = (method, path) => req.method === method && pathname === path;

  if (is('GET', '/style.css')) return page(res, 'style.css', 'text/css');

  const open = { '/look.css': ['look.css', 'text/css'], '/icon.svg': ['icon.svg', 'image/svg+xml'] }[pathname];
  if (open && req.method === 'GET') return page(res, ...open, PUBLIC);

  // The child's page. The long random id in the link is the key.
  const m = pathname.match(/^\/(api\/)?b\/([\w-]{22})(\/pay)?$/);
  if (m) {
    const basket = baskets.getBasket(m[2]);
    if (!m[1] && !m[3] && req.method === 'GET') return page(res, 'basket.html', 'text/html', FAMILY);
    if (!basket) return json(res, 404, { error: 'This list was not found.' });
    if (m[1] && !m[3] && req.method === 'GET') return json(res, 200, childView(basket));
    if (m[1] && m[3] && req.method === 'POST') {
      const { total } = await readBody(req);
      return json(res, 200, await baskets.pay(m[2], total));
    }
  }

  // Tools the voice agent uses during Mom's call. The pass ties each request to one live call.
  if (pathname.startsWith('/agent/') && req.method === 'POST') {
    const body = await readBody(req);
    const call = calls.callFor(String(body.call_pass ?? ''));
    if (!call) return json(res, 401, { error: 'Not allowed.' });
    if (pathname === '/agent/fill') {
      call.basketId = null;
      call.step = 'shopping';
      // Voice models sometimes send the list as text instead of a list.
      let items = body.items;
      if (typeof items === 'string') try { items = JSON.parse(items); } catch { items = null; }
      if (Array.isArray(items)) items = items.map((i) => (typeof i === 'string' ? { name: i, said: i } : i));
      // Filling replaces the whole cart, so one quick retry is safe.
      const result = await baskets.shop(items).catch((e) => {
        if (e instanceof baskets.UserError || e.code === 'login') throw e;
        return baskets.shop(items);
      });
      call.basketId = result.basket?.id ?? null;
      call.step = result.basket ? 'checking' : 'talking';
      return json(res, 200, { filled: Boolean(result.basket), say: readBack(result) });
    }
    if (pathname === '/agent/suggest') {
      return json(res, 200, { say: readChoices(await baskets.suggest(body.what)) });
    }
    if (pathname === '/agent/confirm') {
      if (!call.basketId) return json(res, 200, { done: false, say: 'अभी कार्ट में कुछ नहीं है। क्या मंगवाना है?' });
      const { sent, link } = await confirmAndSend(call.basketId);
      Object.assign(call, { step: 'ready', sent, link });
      return json(res, 200, { done: true, say: 'हो गया। अब बच्चे पैसे भर देंगे, फिर सामान आ जाएगा।' });
    }
  }

  if (!onThisLaptop(req)) return json(res, 404, { error: 'Not found.' });

  if (is('GET', '/')) {
    res.writeHead(302, { Location: '/setup' });
    return res.end();
  }
  if (is('GET', '/setup')) return page(res, 'setup.html');
  // Opens the judges' full link, so its code never has to be printed.
  if (is('GET', '/judge') && process.env.JUDGE_KEY) {
    res.writeHead(302, { Location: 'https://mangwa-do.vercel.app/#k=' + process.env.JUDGE_KEY, 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (is('GET', '/login/zepto')) {
    res.writeHead(302, { Location: await zepto.startLogin(REDIRECT) });
    return res.end();
  }
  if (is('GET', '/callback')) {
    await zepto.finishLogin(searchParams);
    // What Zepto lets an agent do. Tool descriptions only, nothing personal.
    if (zepto.isLoggedIn()) await zepto.listTools().then((t) => save('zepto-tools', t)).catch((e) => console.error('Zepto tools:', e.message));
    res.writeHead(302, { Location: '/setup' });
    return res.end();
  }
  if (is('GET', '/api/setup')) {
    return json(res, 200, {
      zepto: zepto.isLoggedIn(), zeptoTools: load('zepto-tools', []).length, 
      addressId: load('settings', {}).addressId ?? null,
      bot: telegram.hasBot(),
      child: Boolean(telegram.childChat()),
canCall: calls.canCall(), online: Boolean(publicUrl()),
    });
  }
  if (is('GET', '/api/addresses')) {
    const list = await baskets.listAddresses();
    return json(res, 200, list.map((a) => ({ id: a.id, tag: a.label || 'Address', line: a.addressLine })));
  }
  if (is('POST', '/api/address')) {
    const { id } = await readBody(req);
    if (!(await baskets.listAddresses()).some((a) => a.id === id)) throw new baskets.UserError('Choose a saved address.');
    save('settings', { ...load('settings', {}), addressId: id });
    return json(res, 200, { ok: true });
  }
  if (is('POST', '/api/child/link')) return json(res, 200, { url: await telegram.pairingLink() });
  if (is('POST', '/api/child/check')) return json(res, 200, { linked: await telegram.checkPairing() });
  if (is('POST', '/api/call')) {
    const settings = load('settings', {});
    if (!publicUrl()) throw new baskets.UserError('The public link is off, so the agent cannot reach the cart.');
    if (!settings.addressId) throw new baskets.UserError("Choose Mummy's address first.");
    // Never ring Mom when the cart cannot be filled.
    await baskets.listAddresses();
    await calls.callMom((await readBody(req)).phone);
    return json(res, 200, { ok: true });
  }
  if (is('GET', '/api/call')) {
    const c = calls.latestCall();
    return json(res, 200, c ? { step: c.step, sent: c.sent, link: c.link } : { step: null });
  }
  if (is('POST', '/api/shop')) {
    const started = Date.now();
    const result = await baskets.shop((await readBody(req)).items);
    return json(res, 200, { id: result.basket?.id ?? null, basket: result.basket && childView(result.basket), missing: result.missing, say: readBack(result), ms: Date.now() - started });
  }
  if (is('POST', '/api/confirm')) return json(res, 200, await confirmAndSend(String((await readBody(req)).id ?? '')));
  return json(res, 404, { error: 'Not found.' });
}

const server = createServer((req, res) => {
  route(req, res).catch((e) => {
    const known = e instanceof baskets.UserError || e instanceof zepto.ZeptoError || e instanceof calls.CallError;
    if (!known) console.error(e.message);
    if (res.headersSent) return res.end();
    const error = known ? e.message : 'Something went wrong. Please try again.';
    const agent = req.url.startsWith('/agent/');
    if (agent) console.error(`${req.url}: ${e.message}`);
    // The voice agent needs a line to say, so it always gets a normal answer.
    json(res, agent ? 200 : known ? 400 : 500, {
      error, needsLogin: e.code === 'login', ...(agent && { filled: false, failed: true }),
    });
  });
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mangwa Do is open at http://localhost:${PORT}`);
  baskets.resumeWatching();
});
