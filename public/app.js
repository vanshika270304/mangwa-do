// The judge's journey: Mummy on the phone, then her child on this page.
const stage = document.getElementById('stage');
const hash = new URLSearchParams(location.hash.slice(1));
const keep = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* private mode */ } return v; };
if (hash.get('k')) keep('key', hash.get('k'));
const key = hash.get('k') || keep('key');
const fromMessage = hash.get('s'), isCopy = hash.get('v') === '1', livePass = hash.get('p');
let sid = fromMessage || keep('sid');
let state = null, opened = Boolean(fromMessage), drawn = '', wantsTelegram = false;

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null && k !== false)); return e; };
const short = (name) => name.split('|')[0].trim();
const head = (title, lead) => el('div', {}, el('h1', { textContent: title, tabIndex: -1 }), lead && el('p', { className: 'lead', textContent: lead }));
async function api(action, body) {
  let r;
  try { r = await fetch('/api/judge/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('No internet. Please check and try again.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Please try again.'), { status: r.status });
  return j;
}
function show(name, kids, sheet = false) {
  if (drawn === name) return;
  const first = !drawn, moved = drawn.split(':')[0] !== name.split(':')[0];
  drawn = name; stage.className = 'stage' + (sheet ? ' sheet' : ''); stage.replaceChildren(...kids.filter(Boolean));
  if (!first && moved) { scrollTo(0, 0); stage.querySelector('h1')?.focus({ preventScroll: true }); }
}
const wave = () => el('div', { className: 'wave', ariaHidden: 'true' }, ...Array.from({ length: 5 }, () => el('i')));

// The story lives in index.html. Mummy needs things for the kitchen, and this is how they reach her.
function story() {
  if (drawn === 'story') return;
  show('story', [document.getElementById('story').content.cloneNode(true)]);
  stage.className = 'story';
  for (const spot of stage.querySelectorAll('[data-try]')) spot.replaceWith(key ? tryButton() : el('p', { className: 'locked', textContent: 'To get a call, open the full link we shared with you.' }), filmLink());
  playCall();
}

// Not everyone wants to type a number, so a real call can be watched too. Hidden until the film is there.
function filmLink() {
  const box = el('div', { className: 'film', hidden: true });
  const open = el('button', { type: 'button', textContent: 'Watch a real call', onclick: () => { const v = el('video', { src: '/demo.mp4', controls: true, playsInline: true, autoplay: true }); box.replaceChildren(v); v.focus(); } });
  box.append(open);
  fetch('/demo.mp4', { method: 'HEAD' }).then((r) => { box.hidden = !(r.ok && r.headers.get('content-type')?.startsWith('video')); }).catch(() => {});
  return box;
}

function tryButton() {
  const b = el('button', { className: 'btn try', onclick: () => intro() });
  // Fixed markup, no user text.
  b.innerHTML = '<svg class="ring" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6.6 3h2.9l1.4 4-2.1 1.7a13 13 0 0 0 5.5 5.5L16 12.1l4 1.400v2.900A2.600 2.600 0 0 1 17.400 19 14.400 14.400 0 0 1 4 5.600 2.600 2.600 0 0 1 6.600 3Z"/></svg><span>Try it as Mummy</span><svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round" d="M5 12h14M13 6l6 6-6 6"/></svg>';
  return b;
}

// The call on the page: who is speaking, the clock, and one line at a time.
const CALL = [
  ['her', 'Kitchen ka saman mangwana hai.', 'I need things for the kitchen.', 3], ['us', 'Achha ji! Kya kya chahiye?', 'What do you need?', 6],
  ['her', 'Tel, cheeni aur chai patti.', 'Oil, sugar and tea.', 10], ['us', 'Tel aur cheeni kitni?', 'How much oil and sugar?', 14],
  ['her', 'Ek litre tel, ek kilo cheeni.', 'One litre and one kilo.', 19], ['us', 'Sab mil gaya. Teen sau saat rupaye.', 'Found it all. ₹307.', 30],
  ['us', 'Bachche ko bhej doon?', 'Shall I send it to your child?', 35], ['her', 'Haan, bhej do.', 'Yes, send it.', 38],
];
let callTimer;
function playCall() {
  clearInterval(callTimer);
  const box = stage.querySelector('#call'), [clock, who, line, means, face] = ['#clock', '#who', '#line', '#means', '#face'].map((q) => box.querySelector(q));
  let n = 0, seen = false;
  const turn = () => {
    const [by, text, english, at] = CALL[n];
    face.className = 'face ' + by; who.textContent = by === 'her' ? 'Mummy is speaking' : 'Mangwa Do is speaking';
    line.textContent = text; means.textContent = english; line.classList.remove('in'); void line.offsetWidth; line.classList.add('in');
    clock.textContent = '0:' + String(at).padStart(2, '0'); n = (n + 1) % CALL.length;
  };
  turn();
  new IntersectionObserver(([x]) => { seen = x.isIntersecting; }, { threshold: 0.3 }).observe(box);
  callTimer = setInterval(() => { if (!box.isConnected) return clearInterval(callTimer); if (seen && !document.hidden) turn(); }, 2600);
}

function intro(message = '') {
  if (!key) return story();
  const note = el('p', { className: 'note', role: 'alert', textContent: message });
  const phone = el('input', { type: 'tel', inputMode: 'numeric', autocomplete: 'tel-national', placeholder: 'Your mobile number', ariaLabel: 'Your 10-digit mobile number', maxLength: 16, required: true });
  const agree = el('input', { type: 'checkbox', required: true });
  const go = el('button', { className: 'btn', textContent: 'Call me' });
  const form = el('form', { className: 'stack', noValidate: true }, el('label', { className: 'tel' }, el('span', { textContent: '+91' }), phone),
    el('label', { className: 'tick' }, agree, el('span', { textContent: 'This is my number. I agree to one call from an AI assistant. The call is recorded, and our team gets a copy of the list.' })), go, note);
  form.onsubmit = async (e) => {
    e.preventDefault(); note.textContent = '';
    const digits = phone.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    if (!/^[6-9]\d{9}$/.test(digits)) { note.textContent = 'Enter a 10-digit Indian mobile number.'; return phone.focus(); }
    if (!agree.checked) { note.textContent = 'Please tick the box so we may call you.'; return agree.focus(); }
    go.disabled = true; go.textContent = 'Calling…';
    try { sid = (await api('start', { key, phone: digits, agreed: true })).sid; keep('sid', sid); opened = false; wantsTelegram = false; state = null; calling(); poll(); }
    catch (err) { note.textContent = err.message; go.disabled = false; go.textContent = 'Call me'; }
  };
  show('intro', [head('We’ll call you now.', 'You are Mummy. Tell the agent what your home needs, just as she would.'), form]);
}

function calling() {
  const tries = [['Ek litre tel aur ek kilo cheeni chahiye', 'I need one litre of oil and one kilo of sugar'], ['Biscuit mein kya hai?', 'What biscuits do you have?'], ['Bas, itna hi', 'That’s all']];
  const seen = (state?.looked ?? []).at(-1);
  show('call:' + (state?.looked?.length ?? 0), [el('div', {}, wave()), head('Pick up. It’s for you.', 'Speak Hindi, Hinglish or English. You can say:'),
    seen?.found.length ? el('div', {}, el('h2', { textContent: 'She just looked up ' + seen.what }), el('ul', { className: 'items' }, ...seen.found.map((f) => row(f)))) :
      el('ul', { className: 'say' }, ...tries.map(([hi, en]) => el('li', {}, hi, el('span', { textContent: en }))))]);
}
function row(i, her) {
  const pic = i.image?.startsWith('https://') ? el('img', { src: i.image, alt: '', loading: 'lazy' }) : el('span', { className: 'no' });
  const meta = [i.pack, i.quantity > 1 && '× ' + i.quantity + (i.inAll ? ' = ' + i.inAll : ''), i.askedSize && 'she asked for ' + i.askedSize, i.rating && '★ ' + i.rating, i.compared > 1 && `best of ${i.compared}`].filter(Boolean).join('  ·  ');
  return el('li', {}, her && el('span', { className: 'her', textContent: her }), pic, el('div', {}, el('b', { textContent: short(i.name) }), el('small', { textContent: meta })), el('span', { className: 'cost', textContent: inr(i.price) }));
}
const rows = (list) => el('ul', { className: 'items' }, ...list.items.map((i) => { const why = list.why.find((w) => w.spinId === i.spinId) ?? {}; return row({ ...i, inAll: why.inAll, askedSize: why.notes?.includes('size_missing') && why.size, rating: why.rating, compared: why.compared }, why.asked && why.asked[0].toUpperCase() + why.asked.slice(1)); }));
function bill(list) {
  const line = (a, b, c = '') => el('div', { className: c }, el('span', { textContent: a }), el('span', { textContent: b }));
  return el('div', { className: 'bill' }, ...list.bill.map((l) => line(l.label, l.value)), line('Total', inr(list.total), 'sum'));
}

// Telegram lets a bot write only to someone who pressed Start, so the judge presses it once.
let tg = null, waiting = false, rounds = 0;
async function waitForTelegram() {
  if (waiting || rounds >= 4) return;
  waiting = true; rounds += 1;
  try { await fetch('/api/judge/telegram', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sid, wait: true }) }); } catch { /* the next round tries again */ }
  waiting = false;
}
async function getTelegram() {
  const mine = sid;
  tg = { sid: mine };
  try { tg = { sid: mine, ...(await api('telegram', { sid: mine })) }; } catch { tg = { sid: mine, failed: true }; }
  if (mine === sid && state?.step === 'ready' && !opened) child();
}
function child() {
  if (tg?.sid !== sid) { rounds = 0; getTelegram(); }
  const n = state.list.items.length;
  const push = el('button', { className: 'push', onclick: open }, el('img', { src: '/icon.svg', alt: '' }), el('div', {}, el('b', { textContent: 'Mummy’s list is ready' }), el('span', { textContent: `${n} ${n === 1 ? 'item' : 'items'}, ${inr(state.list.total)}. Tap to check and pay.` })), el('time', { textContent: 'now' }));
  const here = el('div', { className: 'stack' }, el('p', { className: 'or', textContent: state.telegram || tg.failed ? 'Or open it here' : 'No Telegram? Open the same message here' }), push);
  const title = head('Now you’re her child.', 'Mummy said yes. Her list goes to your Telegram.');
  if (state.telegram) return show('child:sent', [head('Check your Telegram.', 'Mummy’s list is there. Open it and tap Check and pay.'), here]);
  if (tg.failed) return show('child:here', [head('Now you’re her child.', 'Mummy said yes. Her list just came to your phone.'), push]);
  if (!tg.url) return show('child:wait', [title, here]);
  const laptop = matchMedia('(hover:hover) and (pointer:fine)').matches;
  const start = () => { wantsTelegram = true; rounds = 0; waitForTelegram(); };
  const go = el('a', { className: 'btn' + (laptop ? ' quiet' : ''), href: tg.url, target: '_blank', rel: 'noopener', textContent: laptop ? 'Use this computer' : 'Get it on Telegram', onclick: start });
  const steps = el('ol', { className: 'how' }, ...(laptop ? ['Scan this with your phone’s camera', 'Press Start in Telegram', 'Mummy’s list comes there'] : ['Telegram opens', 'Press Start there', 'Mummy’s list comes to you']).map((t) => el('li', { textContent: t })));
  show('child:ask', [title, laptop ? el('div', { className: 'scan' }, el('img', { src: tg.qr, alt: 'QR code that opens the Mangwa Do bot in Telegram', width: 220, height: 220 }), el('div', { className: 'stack' }, steps, go)) : el('div', { className: 'stack' }, go, steps),
    el('p', { className: 'fine', textContent: 'You press Start only the first time. In real use, every list after that comes by itself.' }), here]);
  if (laptop) start();
}
function open() { opened = true; draw(); }

// The owner's own link opens Zepto's real UPI page. Everyone else sees the honest stop.
async function openUpi(pay) {
  pay.textContent = 'Opening UPI…';
  const r = await api('live', { sid, pass: livePass, total: state.list.total });
  if (r.changed) { state = await api('state', { sid }); drawn = ''; draw(); throw new Error('The bill changed. Please check it.'); }
  if (!/^https:\/\//.test(r.url)) throw new Error('Something went wrong. Please try again.');
  location.href = r.url;
}
addEventListener('pageshow', (e) => { if (e.persisted && livePass && state) { drawn = ''; draw(); } });

function list() {
  const pay = el('button', { className: 'btn', textContent: 'Pay ' + inr(state.list.total) });
  pay.onclick = async () => { pay.disabled = true; try { if (livePass) return await openUpi(pay); state = isCopy ? { ...state, step: 'tapped' } : await api('pay', { sid }); draw(); } catch (e) { pay.disabled = false; pay.textContent = e.message; setTimeout(() => (pay.textContent = 'Pay ' + inr(state.list.total)), 2500); } };
  show('list', [head('Mummy’s list', 'She heard it back and said yes.'), el('div', {}, rows(state.list), bill(state.list)),
    state.list.missing.length ? el('p', { className: 'fine', textContent: 'Not available right now: ' + state.list.missing.join(', ') }) : null,
    el('p', { className: 'fine', textContent: 'Real Zepto products and prices. The delivery address is hidden in this demo.' }), el('div', { className: 'pay' }, pay)], true);
}

function ending() {
  const secs = Math.max(1, Math.round(((state.saidYesAt ?? state.at) - state.at) / 1000));
  const time = secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${secs % 60}s`;
  const looked = state.list.why.reduce((n, w) => n + (w.compared || 0), 0);
  const fact = (b, t) => el('div', {}, el('b', { textContent: b }), el('span', { textContent: t }));
  const film = el('div', { hidden: true });
  const again = el('button', { className: 'btn quiet', textContent: 'Start again', onclick: () => { keep('sid', null); sid = null; state = null; opened = false; history.replaceState(null, '', location.pathname); story(); } });
  show('end', [head('Zepto’s UPI page opens here.', 'We stop now so you aren’t charged. In real use, the child pays and it goes to Mummy’s door.'), film,
    el('div', { className: 'facts' }, fact(time, 'from ringing to her yes'), fact(String(state.list.items.length), state.list.items.length === 1 ? 'product in a real cart' : 'products in a real cart'), fact(String(looked), 'products compared'), fact('0', 'apps opened by Mummy')), key && again]);
  // The film of our own real order appears once the file is there.
  fetch('/order.mp4', { method: 'HEAD' }).then((r) => { if (r.ok && r.headers.get('content-type')?.startsWith('video')) { film.append(el('h2', { textContent: 'Watch a real one arrive' }), el('video', { src: '/order.mp4', controls: true, playsInline: true, preload: 'metadata', style: 'margin-top:16px' })); film.hidden = false; } }).catch(() => {});
}

function draw() {
  const { step } = state;
  if (step === 'dropped') { keep('sid', null); sid = null; return intro('The call ended before the list was ready. Please try again.'); }
  if (step === 'tapped') return ending();
  if (step === 'ready') return opened ? list() : child();
  if (step === 'shopping') return show('shop', [el('div', {}, wave()), head('Filling the cart.', 'Checking ratings, sizes and today’s prices.')]);
  if (step === 'checking' && state.list) return show('check:' + state.list.total + state.list.items.length, [el('div', {}, wave()), head('Listen, then say yes.', 'She’s reading your cart back. Want a change? Just tell her.'), el('div', {}, rows(state.list), bill(state.list))]);
  calling();
}
let timer;
async function poll() {
  clearTimeout(timer);
  if (!sid || (isCopy && state)) return;
  const mine = sid;
  try {
    if (!document.hidden || !state) {
      const next = await api('state', { sid });
      if (mine !== sid) return;
      state = next; draw();
      if (wantsTelegram && !state.telegram && state.step === 'ready') waitForTelegram();
    }
  } catch (e) { if (e.status === 404) { keep('sid', null); sid = null; return story(); } }
  if (sid && state?.step !== 'tapped') timer = setTimeout(poll, state?.step === 'ready' ? 3000 : 1800);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
if (sid) poll(); else story();
