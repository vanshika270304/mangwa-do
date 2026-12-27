import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCount, parseSize, pick } from '../lib/pick.js';
import { inWords, spoken, spokenAmount, spokenPack } from '../lib/speech.js';
import { cleanItems } from '../lib/basket.js';
import { parseRpc } from '../lib/zepto.js';

const product = (displayName, brand, ...v) => ({
  displayName, brand,
  variations: v.map(([pack, price, rating, stock = true], i) => ({
    spinId: `${displayName}-${i}`, displayName, brandName: brand, quantityDescription: pack,
    price: { mrp: price + 10, offerPrice: price }, isInStockAndAvailable: stock, rating: rating && { value: String(rating), count: '1.2k' },
  })),
});

test('reads pack sizes', () => {
  assert.deepEqual(parseSize('5 kg'), { unit: 'g', amount: 5000 });
  assert.deepEqual(parseSize('1 pack (500 g)'), { unit: 'g', amount: 500 });
  assert.deepEqual(parseSize('2 x 500 ml'), { unit: 'ml', amount: 1000 });
  assert.deepEqual(parseSize('1 L'), { unit: 'ml', amount: 1000 });
  assert.equal(parseSize('large'), null);
  assert.equal(parseCount('1.2k'), 1200);
});
test('takes the cheapest well-rated pack of the asked size', () => {
  const r = pick([product('Atta', 'A', ['5 kg', 260, 4.5], ['1 kg', 60, 4.5]), product('Atta', 'B', ['5 kg', 240, 4.2]), product('Atta', 'C', ['5 kg', 200, 2.9])], { name: 'atta', size: '5 kg' });
  assert.equal(r.choice.brand, 'B');
});
test('skips anything out of stock and says when nothing is left', () => {
  assert.equal(pick([product('Milk', 'A', ['500 ml', 30, 4.5, false])], { name: 'milk' }).choice, null);
  assert.equal(pick(undefined, { name: 'milk' }).choice, null);
});
test('keeps the brand, and says so when the brand is missing', () => {
  const list = [product('Salt', 'Tata', ['1 kg', 30, 4.6]), product('Salt', 'Other', ['1 kg', 20, 4.6])];
  assert.equal(pick(list, { name: 'salt', brand: 'Tata' }).choice.brand, 'Tata');
  assert.ok(pick(list, { name: 'salt', brand: 'Nope' }).notes.includes('brand_missing'));
});
test('takes the nearest size and says so', () => {
  const r = pick([product('Atta', 'A', ['1 kg', 60, 4.5], ['10 kg', 480, 4.5])], { name: 'atta', size: '5 kg' });
  assert.equal(r.choice.pack, '10 kg');
  assert.ok(r.notes.includes('size_missing'));
});
test('a cheap snack does not win when Mom asks for milk', () => {
  const r = pick([product('Toned Milk', 'Amul', ['500 ml', 30, 4.5]), product('Chocolate Bar', 'X', ['500 ml', 10, 4.9])], { name: 'milk' });
  assert.equal(r.choice.name, 'Toned Milk');
});
test('reads streamed answers from Zepto', () => {
  const text = 'event: message\r\ndata: {"jsonrpc":"2.0","method":"ping"}\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","id":7,"result":{"ok":1}}\r\n\r\n';
  assert.deepEqual(parseRpc(text, 'text/event-stream', 7).result, { ok: 1 });
});
test('with no size asked, starts from a single pack and not a double pack', () => {
  const r = pick([product('Atta', 'A', ['5 kg x 2', 468, 4.5], ['5 kg', 237, 4.5]), product('Atta', 'A', ['10 kg', 466, 4.5])], { name: 'atta' });
  assert.equal(r.choice.pack, '5 kg');
});

test('toned milk is not double toned milk, unless she asks for it', () => {
  const milks = [product('Double Toned Milk', 'A', ['500 ml', 27, 4.5]), product('Toned Milk', 'A', ['500 ml', 31, 4.5])];
  assert.equal(pick(milks, { name: 'toned milk', size: '500 ml' }).choice.name, 'Toned Milk');
  assert.equal(pick(milks, { name: 'double toned milk', size: '500 ml' }).choice.name, 'Double Toned Milk');
});
test('says a clean product name', () => {
  assert.equal(spoken('Amul Taaza Milk (Tetra Pack) | Pouch'), 'Amul Taaza Milk');
});

test('a home name trusts the first result, not the cheapest one', () => {
  const chips = [product("Lay's Magic Masala", "Lay's", ['58 g', 25, 4.6]), product("Lay's Cream & Onion", "Lay's", ['58 g', 20, 4.6])];
  assert.equal(pick(chips, { name: 'blue lays' }).choice.name, "Lay's Magic Masala");
});
test('kit kat and kitkat are the same', () => {
  const bars = [product('Munch', 'Nestle', ['20 g', 10, 4.6]), product('Nestle KitKat', 'Nestle', ['20 g', 20, 4.6])];
  assert.equal(pick(bars, { name: 'kit kat' }).choice.name, 'Nestle KitKat');
});
test('says only pack sizes that sound natural', () => {
  assert.equal(spokenPack('5 kg'), 'पाँच किलो');
  assert.equal(spokenPack('52.9 g or 58 g'), '');
});

test('says prices as Hindi words', () => {
  assert.deepEqual([95, 100, 268, 1050, 12345].map(inWords), ['पचानवे', 'एक सौ', 'दो सौ अड़सठ', 'एक हज़ार पचास', 'बारह हज़ार तीन सौ पैंतालीस']);
  assert.ok([...Array(100).keys()].every((n) => inWords(n)));
  assert.equal(new Set([...Array(100).keys()].map(inWords)).size, 100);
});

const shelf = (name, brand, pack, price, rating, count, max = 6) => ({ displayName: name, variations: [{ spinId: name + pack, skuId: 's', displayName: name, brandName: brand, quantityDescription: pack, price: { offerPrice: price }, isInStockAndAvailable: true, rating: { value: rating, count }, maxQuantity: max }] });
test('a brand she names comes first, even when another is more popular', async () => {
  const { choices } = await import('../lib/pick.js');
  const list = [shelf('Crax Curls', 'Crax', '56 g', 19, 4.9, 119094), shelf("Let's try Masala Puffs", "Let's try", '57 g', 31, 4.4, 900), shelf('Taali Protein Puffs', 'Taali', '60 g', 42, 4.3, 50)];
  const got = choices(list, 'Lets Try masala puffs');
  assert.deepEqual(got.top.map((c) => c.brand), ["Let's try"]);
  assert.ok(got.also.some((c) => c.brand === 'Taali'));
  assert.equal(choices(list, 'puffs').top[0].brand, 'Crax');
});
test('1 kg sold as 500 g becomes two packs', () => {
  const list = [shelf('Tomato Local', '', '500 g', 20, 4.5, 10)];
  const got = pick(list, { name: 'tomato', size: '1 kg', quantity: 1 });
  assert.equal(got.packs, 2); assert.ok(!got.notes.includes('size_missing'));
  const few = pick([shelf('Tomato Local', '', '500 g', 20, 4.5, 10, 1)], { name: 'tomato', size: '1 kg', quantity: 1 });
  assert.equal(few.packs, 1); assert.ok(few.notes.includes('size_missing'));
});

test('loose vegetables: "900 g - 1 kg" is a kilo, and two make two kilos', () => {
  assert.deepEqual(parseSize('900 g - 1 kg'), { unit: 'g', amount: 1000 });
  assert.deepEqual(parseSize('450 g - 500 g'), { unit: 'g', amount: 500 });
  const r = pick([product('Potato', 'A', ['900 g - 1 kg', 27, 4.5], ['2.8 kg - 3 kg', 81, 4.5])], { name: 'potato', size: '2 kg', quantity: 1 });
  assert.equal(r.choice.pack, '900 g - 1 kg');
  assert.equal(r.packs, 2);
});
test('250 g sold as 100 g gives enough packs, and she is told', () => {
  const r = pick([product('Coriander Leaves', 'A', ['100 g', 30, 4.5])], { name: 'coriander leaves', size: '250 g', quantity: 1 });
  assert.equal(r.packs, 3);
  assert.ok(r.notes.includes('size_missing'));
});
test('reads out the pack, the count and the total', () => {
  assert.equal(spokenAmount('900 g - 1 kg', 2), 'एक किलो, दो पीस, कुल दो किलो');
  assert.equal(spokenAmount('500 g', 3), 'पाँच सौ ग्राम, तीन पीस, कुल एक किलो पाँच सौ ग्राम');
  assert.equal(spokenAmount('52.9 g or 58 g', 2), 'दो पीस');
  assert.equal(spokenAmount('5 kg', 1), 'पाँच किलो');
});

test('"2 kilo" sent as 2 packs of 2 kg is still 2 kilos', () => {
  assert.equal(cleanItems([{ name: 'potato', size: '2 kg', quantity: 2 }])[0].quantity, 1);
  assert.equal(cleanItems([{ name: 'milk', size: '500 ml', quantity: 2 }])[0].quantity, 2);
  assert.equal(cleanItems([{ name: 'sugar', size: '1 kg', quantity: 3 }])[0].quantity, 3);
});
