// Chooses one product for each thing Mom asked for: right pack, in stock, well rated, then cheapest.

const UNITS = {
  kg: ['g', 1000], kgs: ['g', 1000], kilo: ['g', 1000], kilogram: ['g', 1000], g: ['g', 1], gm: ['g', 1], gms: ['g', 1], gram: ['g', 1], grams: ['g', 1],
  l: ['ml', 1000], ltr: ['ml', 1000], litre: ['ml', 1000], litres: ['ml', 1000], liter: ['ml', 1000], ml: ['ml', 1],
  pc: ['pc', 1], pcs: ['pc', 1], piece: ['pc', 1], pieces: ['pc', 1], unit: ['pc', 1], units: ['pc', 1], pack: ['pc', 1],
};

export function parseSize(text) {
  const s = String(text ?? '').toLowerCase().replace(/,/g, '');
  // Loose vegetables are sold as "900 g - 1 kg". Everyone calls that a kilo.
  const range = s.match(/\d+(?:\.\d+)?\s*[a-z]*\s*[-–]\s*(\d+(?:\.\d+)?\s*[a-z]+)/);
  if (range && parseSize(range[1])) return parseSize(range[1]);
  const m = s.match(/(\d+(?:\.\d+)?)\s*(?:x|×)\s*(\d+(?:\.\d+)?)\s*([a-z]+)/);
  if (m && UNITS[m[3]]) return { unit: UNITS[m[3]][0], amount: m[1] * m[2] * UNITS[m[3]][1] };
  const found = [...s.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/g)].filter(([, , u]) => UNITS[u]);
  // "1 pack (500 g)" is 500 g, so weight and volume win over a plain count
  const hit = found.find(([, , u]) => UNITS[u][0] !== "pc") ?? found[0];
  if (!hit) return null;
  const times = s.match(/\b(?:x|×)\s*(\d+)\b/);
  return { unit: UNITS[hit[2]][0], amount: hit[1] * UNITS[hit[2]][1] * (times ? Number(times[1]) : 1) };
}

export const sameSize = (a, b) => Boolean(a && b && a.unit === b.unit && Math.abs(a.amount - b.amount) <= b.amount * 0.1);

export function parseCount(text) {
  const m = String(text ?? '').toLowerCase().replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k|l|lakh)?/);
  return m ? m[1] * ({ k: 1e3, l: 1e5, lakh: 1e5 }[m[2]] ?? 1) : 0;
}

const words = (s) => String(s ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? [];

const squash = (s) => words(s).join('');

// What to read out when she asks what there is. A brand she named comes first, whatever its fame.
// "also" holds the other real results, so the voice agent can spot a brand it misheard.
export function choices(products, asked) {
  const seen = new Set();
  const all = flatten(products).filter((c) => !seen.has(c.name) && seen.add(c.name));
  const named = all.filter((c) => squash(c.brand).length > 2 && squash(asked).includes(squash(c.brand))).sort((a, b) => a.rank - b.rank);
  const liked = all.filter((c) => c.rating >= 4 && !named.includes(c)).sort((a, b) => b.ratingCount - a.ratingCount);
  const top = (named.length ? named : liked).slice(0, 3);
  return { top, also: all.filter((c) => !top.includes(c)).sort((a, b) => a.rank - b.rank).slice(0, 6) };
}

export function flatten(products = []) {
  return products.flatMap((p, rank) =>
    (p.variations ?? [])
      .filter((v) => v.isInStockAndAvailable && v.price?.offerPrice > 0 && v.spinId)
      .map((v) => ({
        rank,
        spinId: v.spinId,
        skuId: v.skuId,
        name: v.displayName || p.displayName,
        brand: v.brandName || p.brand || '',
        pack: v.quantityDescription ?? '',
        size: parseSize(v.quantityDescription),
        price: v.price.offerPrice,
        mrp: v.price.mrp ?? v.price.offerPrice,
        rating: Number.parseFloat(v.rating?.value) || null,
        ratingCount: parseCount(v.rating?.count),
        image: v.imageUrl ?? null,
        max: v.maxQuantity ?? null,
      })),
  );
}

export function pick(products, want) {
  let pool = flatten(products);
  if (!pool.length) return { choice: null, reason: 'not_available', others: [] };
  const notes = [];

  if (want.brand) {
    const b = words(want.brand).join('');
    const branded = pool.filter((c) => words(`${c.brand} ${c.name}`).join('').includes(b));
    if (branded.length) pool = branded;
    else notes.push('brand_missing');
  }

  // Keep results that really carry the asked name, so "milk" does not become a snack.
  const need = words(want.name);
  const named = pool.filter((c) => {
    const have = words(`${c.brand} ${c.name}`);
    return need.every((w) => have.some((h) => h === w || h === `${w}s` || `${h}s` === w)) || have.join('').includes(need.join(''));
  });
  // A home name like "blue lays" is in no product name. The shop's search knows it, so trust its first result.
  const first = Math.min(...pool.map((c) => c.rank));
  pool = named.length ? named : pool.filter((c) => c.rank === first);
  // "Toned milk" must not become "double toned milk" unless she said double.
  const asked = words(`${want.brand ?? ''} ${want.name}`);
  const plain = pool.filter((c) => !['double', 'flavoured', 'flavored', 'skimmed', 'instant', 'diet'].some((w) => words(c.name).includes(w) && !asked.includes(w)));
  if (plain.length) pool = plain;
  const best = Math.min(...pool.map((c) => c.rank));
  pool = pool.filter((c) => c.rank <= best + 7);

  // No size given: use the size of the most relevant result, so prices compare fairly.
  // Shops often list "5 kg x 2" before "5 kg", so start from a single pack.
  const top = pool.filter((c) => c.rank === best);
  const target = parseSize(want.size) ?? (top.find((c) => !/[x×]\s*\d/i.test(c.pack)) ?? top[0]).size;
  const sized = pool.filter((c) => sameSize(c.size, target));
  if (sized.length) pool = sized;
  else if (target) {
    notes.push('size_missing');
    const near = pool.filter((c) => c.size?.unit === target.unit);
    // Packs that add up to what she asked beat one odd bigger bag. Fewest packs first.
    const count = (c) => [2, 3, 4].find((n) => sameSize({ ...c.size, amount: c.size.amount * n }, target));
    const fits = near.filter(count);
    if (fits.length) {
      const least = Math.min(...fits.map(count));
      pool = fits.filter((c) => count(c) === least);
    } else if (near.length) {
      const gap = (c) => Math.abs(Math.log(c.size.amount / target.amount));
      const min = Math.min(...near.map(gap));
      pool = near.filter((c) => gap(c) <= min + 0.01);
    }
  }

  const trusted = pool.filter((c) => c.rating >= 4);
  const fair = pool.filter((c) => c.rating >= 3.5);
  const compared = pool.length;
  const ranked = (trusted.length ? trusted : fair.length ? fair : pool).sort(
    (a, b) => a.price - b.price || (b.rating ?? 0) - (a.rating ?? 0) || a.rank - b.rank,
  );
  if (!ranked[0].rating) notes.push('no_rating');
  // Asked for 1 kg, sold as 500 g: take two packs instead of quietly giving half.
  const choice = ranked[0];
  const times = notes.includes('size_missing') && choice.size?.unit === target.unit ? Math.round(target.amount / choice.size.amount) : 1;
  const joins = times >= 2 && times * (want.quantity ?? 1) <= (choice.max ?? 12);
  // 3 x 100 g for 250 g is close, not equal, so the note stays and she is told.
  const exact = joins && sameSize({ ...choice.size, amount: choice.size.amount * times }, target);
  return { choice, packs: joins ? times : 1, notes: exact ? notes.filter((n) => n !== 'size_missing') : notes, compared, others: ranked.slice(1, 3) };
}
