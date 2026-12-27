import { parseSize } from './pick.js';

// What the voice agent reads out. Devanagari, because the voice reads Hindi best that way.
// "Amul Taaza Milk | Pouch" is read as "Amul Taaza Milk".
export const spoken = (name) => String(name).split('|')[0].replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();

// Prices go to the voice as words, because it misread 95 on a real call.
const ONES = 'शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरेपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरेसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे'.split(' ');
export function inWords(n) {
  n = Math.round(n);
  if (!(n >= 0 && n < 100000)) return String(n);
  if (n < 100) return ONES[n];
  const parts = [[Math.floor(n / 1000), 'हज़ार'], [Math.floor((n % 1000) / 100), 'सौ']].filter(([x]) => x).map(([x, w]) => `${ONES[x]} ${w}`);
  if (n % 100) parts.push(ONES[n % 100]);
  return parts.join(' ');
}

const UNIT = { kg: 'किलो', g: 'ग्राम', gm: 'ग्राम', ml: 'मिलीलीटर', l: 'लीटर', ltr: 'लीटर' };
// "5 kg" is worth saying. "52.9 g or 58 g" is not.
export function spokenPack(pack) {
  const m = String(pack ?? '').trim().toLowerCase().match(/^(?:1 pack \()?(\d+) ?(kg|gm|g|ml|ltr|l)\)?$/);
  return m ? `${inWords(Number(m[1]))} ${UNIT[m[2]]}` : '';
}

// "एक किलो पाँच सौ ग्राम". Odd sizes like 52.9 g are not worth saying.
function amount({ unit, amount: n }) {
  if (unit === 'pc' || !Number.isInteger(n)) return '';
  const [big, small] = unit === 'g' ? ['किलो', 'ग्राम'] : ['लीटर', 'मिलीलीटर'];
  return [n >= 1000 && `${inWords(Math.floor(n / 1000))} ${big}`, n % 1000 && `${inWords(n % 1000)} ${small}`].filter(Boolean).join(' ');
}
// Pack, how many, and what that adds up to, so a wrong amount is easy to hear.
export function spokenAmount(pack, quantity) {
  const size = parseSize(pack);
  const one = size ? amount(size) : '';
  if (!(quantity > 1)) return one;
  const all = one && amount({ ...size, amount: size.amount * quantity });
  return [one, `${inWords(quantity)} पीस`, all && `कुल ${all}`].filter(Boolean).join(', ');
}

export function readChoices(list) {
  if (!list.length) return 'इसमें अभी कुछ अच्छा नहीं मिला। कुछ और देखूँ?';
  return `${list.map((c) => `${spoken(c.name)}, ${inWords(c.price)} रुपये`).join('। ')}। कौन सा रखूँ?`;
}

export function readBack({ basket, missing }) {
  const gone = missing.length ? `${missing.join(', ')} अभी नहीं मिला। ` : '';
  if (!basket) return `${gone}कुछ और मंगवाना है?`;
  const lines = basket.cart.items.map((i) => [spoken(i.name), spokenAmount(i.pack, i.quantity)].filter(Boolean).join(', '));
  const sizeOff = basket.why.some((w) => w.notes.includes('size_missing')) ? 'जो साइज़ आपने बोला वो नहीं था, सबसे पास वाला रखा है। ' : '';
  const brandOff = basket.why.some((w) => w.notes.includes('brand_missing')) ? 'एक ब्रांड नहीं मिला, दूसरा अच्छा वाला रखा है। ' : '';
  return `${lines.join('। ')}। ${gone}${sizeOff}${brandOff}सब मिलाकर ${inWords(basket.cart.total)} रुपये। ठीक है?`;
}

export function childMessage(basket) {
  const lines = basket.cart.items.map((i) => `• ${i.name} (${i.pack}) x ${i.quantity}`);
  return `Mummy's list is ready\n\n${lines.join('\n')}\n\nTotal: ₹${basket.cart.total}`;
}
