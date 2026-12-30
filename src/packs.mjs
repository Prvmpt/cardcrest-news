// Pack recipes for Foilz's free pack rips: what comes in one booster pack of each real set, and how often
// each rarity shows up. The app reads docs/packs/index.json and docs/packs/<set>.json and opens packs
// on the phone. No money, no prizes: this only describes real packs so the simulation feels real.
//
// Card lists and rarities come free from TCGdex. Each set's cards are kept in data/pack-cards/<set>.json,
// so a run only asks TCGdex for new sets and sets released in the last 120 days.
//
// Odds are community estimates, never official (The Pokémon Company doesn't publish them):
// - Wizards era: 11 cards, holo rare about 1 in 3 packs (CardRake Base Set guide; Bulbapedia booster page).
// - Scarlet & Violet: TCGplayer tallies of 8,000+ packs reported by PokeBeach (Temporal Forces article):
//   double rare 1 in 6, ultra rare 1 in 15, illustration rare 1 in 13, special illustration rare 1 in 32
//   (1 in 86 from Temporal Forces on), hyper rare 1 in 54 (1 in 139 from Temporal Forces on), ACE SPEC 1 in 20.
//   Prismatic Evolutions (PokeBeach, 1,200 packs): ultra rare 1 in 13, SIR 1 in 45, hyper rare 1 in 180.
// - Mega Evolution: CardCodex (double rare 1 in 5, illustration rare 1 in 9, ultra rare 1 in 12,
//   SIR 1 in 101, mega hyper rare 1 in 1,260).
// - Other eras: rough box-based estimates, marked approx in the file.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TCGDEX = 'https://api.tcgdex.net/v2/en';
const UA = 'FoilzPackBuilder/1.0 (free pack-opening game in a collector app)';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'data', 'pack-cards');
const OUT = path.join(ROOT, 'docs', 'packs');

// Sets that never came in booster packs (promos, kits, energy, McDonald's), or that TCGdex has no
// pictures for. Subsets are folded into their main set below.
const SKIP_SERIES = new Set(['tcgp', 'misc', 'mc', 'tk', 'pop']);
export const SKIP_SETS = new Set([
  'basep', 'wp', 'jumbo', 'si1', 'sp', 'bog', 'np', 'ex5.5', 'exu', 'dpp', 'ru1', 'hgssp', 'bwp', 'rc', 'xyp', 'xy0', 'xya',
  'smp', 'swshp', 'fut2020', 'svp', 'mfb', 'sve', 'mee', 'mep', '30th-c', 'dv1',
  'sm3.5', 'sm7.5', // TCGdex has no card pictures for these two
]);
// Subsets that came inside the main set's packs. Only folded in when TCGdex has their pictures.
const SUBSETS = {
  sma: 'sm115',
  'swsh4.5sv': 'swsh4.5',
  swsh9tg: 'swsh9',
  swsh10tg: 'swsh10',
  swsh11tg: 'swsh11',
  swsh12tg: 'swsh12',
  'swsh12.5gg': 'swsh12.5',
  cel25cc: 'cel25',
};

const BASIC_ENERGY = /^(Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy$/;

// From Sun & Moon on, every pack also has one basic Energy card (Bulbapedia, booster pack page).
// TCGdex has pictures for Sun & Moon's energies (in its base set) but not for later eras', so those
// packs get plain energy cards the app draws itself. The code card for the online game is left out.
const ENERGY_TYPES = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal'];
const ERA_ENERGY = new Set(['sm', 'swsh', 'sv', 'me']);
export const plainEnergies = (era) =>
  ENERGY_TYPES.map((t) => ({ id: `energy-${era}-${t.toLowerCase()}`, localId: '', name: `Basic ${t} Energy`, image: null, rarity: 'Common', category: 'Energy', variants: { normal: true } }));

/** Which era's pack layout and odds a set uses. */
export function eraOf(set) {
  const s = set.serie;
  if (set.id === 'lc') return 'lc';
  if (['base', 'gym', 'neo'].includes(s)) return 'wotc';
  if (s === 'ecard') return 'ecard';
  if (s === 'ex') return 'ex';
  if (s === 'dp' || s === 'pl') return 'dp';
  if (s === 'hgss' || s === 'col') return 'hgss';
  if (s === 'bw') return 'bw';
  if (s === 'xy') return 'xy';
  if (s === 'sm') return 'sm';
  if (s === 'swsh') return 'swsh';
  if (s === 'sv') return 'sv';
  if (s === 'me') return 'me';
  return 'other';
}

/** True when a card is numbered past the set's official count, like Shining Charizard 107/105. */
export function isSecret(localId, official) {
  if (!official || /^[A-Za-z]/.test(localId)) return false;
  const n = Number(String(localId).replace(/\D/g, ''));
  return Number.isFinite(n) && n > official;
}

/** The pack bucket a card belongs to. Older sets call every rare "Rare", so holo and name decide. */
export function bucketOf(card, set, era) {
  const r = card.rarity ?? '';
  const v = card.variants ?? {};
  if (card.category === 'Energy' && r === 'Common' && BASIC_ENERGY.test(card.name)) return 'Energy';
  if (card.subset === 'tg' || card.subset === 'gg') return 'Gallery';
  if (r === 'Common') return 'Common';
  if (r === 'Uncommon') return 'Uncommon';
  if (!r || r === 'None' || r === 'Promo') return null;
  const official = set.cardCount?.official;
  if (['wotc', 'lc', 'ecard', 'ex', 'dp', 'hgss'].includes(era)) {
    if (r === 'Rare' || r === 'Holo Rare' || r === 'Rare Holo') {
      if (isSecret(card.localId, official) && !/^H\d/.test(card.localId)) return 'Secret Rare';
      if (era === 'ex' && / Star$|★/.test(card.name)) return 'Gold Star';
      if (era === 'ex' && / ex$/.test(card.name)) return 'Pokémon ex';
      if (r === 'Holo Rare' || r === 'Rare Holo') return 'Holo Rare';
      return v.holo && !v.normal ? 'Holo Rare' : 'Rare';
    }
  }
  if (['bw', 'xy', 'sm'].includes(era) && r === 'Rare') return v.holo && !v.normal ? 'Holo Rare' : 'Rare';
  if (era === 'swsh' && r === 'Rare') return 'Rare';
  return r;
}

const ONE_IN = (n) => 1 / n;

// Hits per pack by bucket, for the rare slot (rare) and the reverse slot that can turn into a hit (alt).
// A bucket a set doesn't have is skipped. Anything else in a set falls back on DEFAULT_HIT.
const ERA = {
  wotc: { size: 11, layout: 'wotc', holo: 1 / 3, rare: { 'Secret Rare': ONE_IN(60) }, approx: false },
  lc: { size: 11, layout: 'lc', holo: 1 / 3, rare: {}, approx: true },
  ecard: { size: 9, layout: 'ecard', holo: 1 / 3, rare: { 'Secret Rare': ONE_IN(50) }, approx: true },
  ex: { size: 9, layout: 'ex', holo: 1 / 3, rare: { 'Pokémon ex': ONE_IN(6), 'Gold Star': ONE_IN(72), 'Secret Rare': ONE_IN(72) }, approx: true },
  dp: { size: 10, layout: 'mid', holo: 1 / 3, rare: { 'Rare Holo LV.X': ONE_IN(14), 'Secret Rare': ONE_IN(72) }, approx: true },
  hgss: { size: 10, layout: 'mid', holo: 1 / 3, rare: { 'Rare PRIME': ONE_IN(9), LEGEND: ONE_IN(18), 'Ultra Rare': ONE_IN(72), 'Secret Rare': ONE_IN(72) }, approx: true },
  bw: { size: 10, layout: 'mid', holo: 1 / 3, rare: { 'Ultra Rare': ONE_IN(8), 'Secret Rare': ONE_IN(72) }, approx: true },
  xy: { size: 10, layout: 'mid', holo: 1 / 3, rare: { 'Ultra Rare': ONE_IN(5), 'Secret Rare': ONE_IN(72) }, approx: true },
  sm: { size: 10, layout: 'mid', holo: 1 / 3, rare: { 'Ultra Rare': ONE_IN(4.5), 'Secret Rare': ONE_IN(30), 'Shiny rare': 0 }, alt: { 'Shiny rare': ONE_IN(4) }, approx: true },
  swsh: {
    size: 10,
    layout: 'mid',
    holo: 1 / 3,
    rare: {
      'Holo Rare V': ONE_IN(7),
      'Holo Rare VMAX': ONE_IN(18),
      'Holo Rare VSTAR': ONE_IN(18),
      'Ultra Rare': ONE_IN(14),
      'Secret Rare': ONE_IN(30),
      'Amazing Rare': ONE_IN(14),
      'Radiant Rare': ONE_IN(20),
      'Shiny rare V': ONE_IN(40),
      'Shiny rare VMAX': ONE_IN(60),
      'Full Art Trainer': ONE_IN(40),
    },
    alt: { Gallery: ONE_IN(9), 'Shiny rare': ONE_IN(4) },
    approx: true,
  },
  sv: {
    size: 9,
    layout: 'sv',
    rare: { 'Double rare': ONE_IN(6), 'Ultra Rare': ONE_IN(15), 'Shiny Ultra Rare': ONE_IN(14), 'Black White Rare': ONE_IN(1000) },
    alt: { 'Illustration rare': ONE_IN(13), 'Special illustration rare': ONE_IN(32), 'Hyper rare': ONE_IN(54), 'Shiny rare': ONE_IN(4) },
    rev1: { 'ACE SPEC Rare': ONE_IN(20) },
    approx: false,
  },
  me: {
    size: 9,
    layout: 'sv',
    rare: { 'Double rare': ONE_IN(5), 'Ultra Rare': ONE_IN(12), 'Mega Hyper Rare': ONE_IN(1260), 'Mega Attack Rare': ONE_IN(20), 'RGB Rare': ONE_IN(400), 'Futuristic Rare': ONE_IN(400) },
    alt: { 'Illustration rare': ONE_IN(9), 'Special illustration rare': ONE_IN(101), 'Pikachu Rare': ONE_IN(6) },
    approx: false,
  },
};

// Per-set changes, from the sources at the top.
const SET_ODDS = {
  'sv08.5': { rare: { 'Ultra Rare': ONE_IN(13) }, alt: { 'Special illustration rare': ONE_IN(45), 'Hyper rare': ONE_IN(180) }, rev1: { 'ACE SPEC Rare': ONE_IN(21) } },
  'sv10.5b': { alt: { 'Illustration rare': ONE_IN(6) } },
  'sv10.5w': { alt: { 'Illustration rare': ONE_IN(6) } },
  '30th': { approx: true },
};
const SV_HARDER_FROM = '2024-03-22'; // Temporal Forces

/** Per-pack chance for a hit bucket that no table names, by how rare its name sounds. */
export function defaultHit(bucket) {
  const b = bucket.toLowerCase();
  if (/hyper|gold|rainbow|crystal/.test(b)) return ONE_IN(150);
  if (/special|secret|shiny ultra/.test(b)) return ONE_IN(60);
  if (/ultra|full art|illustration|prime|legend|lv\.x|vmax|vstar/.test(b)) return ONE_IN(15);
  return ONE_IN(10);
}

function oddsFor(set) {
  const era = eraOf(set);
  const base = ERA[era];
  if (!base) return null;
  const o = structuredClone(base);
  if (era === 'sv' && (set.releaseDate ?? '') >= SV_HARDER_FROM) {
    o.alt['Special illustration rare'] = ONE_IN(86);
    o.alt['Hyper rare'] = ONE_IN(139);
  }
  const extra = SET_ODDS[set.id];
  if (extra) {
    for (const k of ['rare', 'alt', 'rev1']) if (extra[k]) o[k] = { ...(o[k] ?? {}), ...extra[k] };
    if ('approx' in extra) o.approx = extra.approx;
  }
  return { era, ...o };
}

const BASE = new Set(['Energy', 'Common', 'Uncommon', 'Rare', 'Holo Rare']);

/**
 * Turns a set's cards into a pack recipe: buckets of card indexes, and slots in the order a real pack
 * is opened (commons first, the rare at the back). Each slot lists [bucket, chance] pairs adding to 1.
 */
export function buildRecipe(set, cards) {
  const odds = oddsFor(set);
  if (!odds) return null;
  const buckets = {};
  cards.forEach((c, i) => {
    const b = bucketOf(c, set, odds.era);
    if (!b) return;
    (buckets[b] ??= []).push(i);
  });
  const has = (b) => (buckets[b]?.length ?? 0) > 0;
  if (!has('Common') && !has('Rare') && !has('Holo Rare')) return null;
  // Special sets with no uncommons (Celebrations, Detective Pikachu, 30th Celebration) open as smaller packs.
  const small = !has('Uncommon');

  // Cards that can come out as a reverse holo: commons, uncommons and plain rares marked reverse.
  const revIdx = [];
  for (const b of ['Common', 'Uncommon', 'Rare', 'Holo Rare']) for (const i of buckets[b] ?? []) if (cards[i].variants?.reverse) revIdx.push(i);
  if (revIdx.length) buckets.Reverse = revIdx;
  else for (const b of ['Common', 'Uncommon', 'Rare']) (buckets.Reverse ??= []).push(...(buckets[b] ?? []));

  const hits = (table) =>
    Object.entries(table ?? {})
      .filter(([b, p]) => p > 0 && has(b))
      .map(([b, p]) => [b, p]);
  // Hit buckets no table names (rarities unique to one set) join the rare slot at a default chance.
  const named = new Set([...Object.keys(odds.rare ?? {}), ...Object.keys(odds.alt ?? {}), ...Object.keys(odds.rev1 ?? {})]);
  const unnamed = Object.keys(buckets).filter((b) => !BASE.has(b) && b !== 'Reverse' && !named.has(b) && b !== 'Gallery');
  const rareHits = [...hits(odds.rare), ...unnamed.map((b) => [b, defaultHit(b)])];

  const slotFrom = (hitList, rest) => {
    let used = hitList.reduce((s, [, p]) => s + p, 0);
    if (used > 0.9) {
      const k = 0.9 / used;
      hitList = hitList.map(([b, p]) => [b, p * k]);
      used = 0.9;
    }
    const left = 1 - used;
    const restAvail = rest.filter(([b]) => has(b));
    const restSum = restAvail.reduce((s, [, w]) => s + w, 0) || 1;
    return [...restAvail.map(([b, w]) => [b, (left * w) / restSum]), ...hitList].map(([b, p]) => [b, round(p)]);
  };

  // The ordinary rare: holo about a third of the time where the set has separate holo rares.
  const plainRare = has('Holo Rare') && has('Rare') ? [['Rare', 1 - (odds.holo ?? 1 / 3)], ['Holo Rare', odds.holo ?? 1 / 3]] : has('Rare') ? [['Rare', 1]] : [['Holo Rare', 1]];
  if (!has('Rare') && !has('Holo Rare')) return null;
  let rareSlot = { kind: 'rare', opts: slotFrom(rareHits, plainRare) };
  const reverse = (hitTable) => ({ kind: 'reverse', foil: 'reverse', opts: slotFrom(hits(hitTable), [['Reverse', 1]]) });

  const slots = [];
  const add = (kind, bucket, n) => {
    for (let k = 0; k < n; k++) slots.push({ kind, opts: [[bucket, 1]] });
  };
  const layout = small ? 'small' : odds.layout;
  if (layout === 'wotc') {
    // Only Base Set and Base Set 2 had a basic Energy sheet with 2 energies in every pack. In the other
    // Wizards sets the basic energies were printed among the commons, so they join the common pool.
    const energySheet = ['base1', 'base4'].includes(set.id);
    if (!energySheet && has('Energy')) {
      buckets.Common = [...buckets.Common, ...buckets.Energy];
      delete buckets.Energy;
    }
    const energy = energySheet && has('Energy') ? 2 : 0;
    add('energy', 'Energy', energy);
    add('common', 'Common', 7 - energy);
    add('uncommon', 'Uncommon', 3);
  } else if (layout === 'lc') {
    add('common', 'Common', 6);
    add('uncommon', 'Uncommon', 3);
    slots.push(reverse({}));
  } else if (layout === 'ecard' || layout === 'ex') {
    add('common', 'Common', 5);
    add('uncommon', 'Uncommon', 2);
    slots.push(reverse(odds.alt));
  } else if (layout === 'mid') {
    if (ERA_ENERGY.has(odds.era) && has('Energy')) add('energy', 'Energy', 1);
    add('common', 'Common', 5);
    add('uncommon', 'Uncommon', 3);
    slots.push(reverse(odds.alt));
  } else if (layout === 'small' && has('Pikachu Rare')) {
    // 30th Celebration: 5 foil cards, one of them a Pikachu card, plus a foil Energy (TCGplayer quick facts).
    if (has('Energy')) add('energy', 'Energy', 1);
    add('common', has('Common') ? 'Common' : 'Rare', 3);
    slots.push({ kind: 'rare', opts: [['Pikachu Rare', 1]] });
    const others = [...rareHits, ...hits(odds.alt)].filter(([b]) => b !== 'Pikachu Rare');
    rareSlot = { kind: 'rare', opts: slotFrom(others, plainRare) };
  } else if (layout === 'small') {
    const big = cards.length > 100;
    const fill = has('Common') ? 'Common' : has('Rare') ? 'Rare' : 'Holo Rare';
    add(fill === 'Common' ? 'common' : 'rare', fill, big ? 6 : 2);
    if (big) slots.push(reverse(odds.alt));
    else if (has('Holo Rare') || has('Rare')) slots.push({ kind: 'rare', opts: slotFrom(hits(odds.alt), plainRare) });
  } else if (layout === 'sv') {
    if (has('Energy')) add('energy', 'Energy', 1);
    add('common', 'Common', 4);
    add('uncommon', 'Uncommon', 3);
    slots.push(reverse(odds.rev1));
    slots.push(reverse(odds.alt));
  }
  slots.push(rareSlot);

  // Per pack: the chance of at least one card from each bucket worth calling out.
  const chance = {};
  for (const s of slots) {
    if (s.opts.length === 1) continue;
    for (const [b, p] of s.opts) if (b !== 'Reverse' && b !== 'Common' && b !== 'Uncommon' && b !== 'Rare') chance[b] = 1 - (1 - (chance[b] ?? 0)) * (1 - p);
  }
  const oddsList = Object.entries(chance)
    .filter(([, p]) => p > 0 && p < 0.999)
    .sort((a, b) => b[1] - a[1])
    .map(([b, p]) => ({ bucket: b, oneIn: Math.max(1, Math.round(1 / p)) }));

  return { era: odds.era, approx: !!odds.approx || small, buckets, slots, odds: oddsList, size: slots.length };
}

const round = (x) => Math.round(x * 1e9) / 1e9;

/** A rarity's tier, 0 (common) to 5 (the rarest), for how big a reveal the app plays. */
export function tierOf(bucket) {
  const b = bucket.toLowerCase();
  if (b === 'energy' || b === 'common' || b === 'uncommon' || b === 'reverse') return 0;
  if (b === 'rare') return 1;
  if (b === 'holo rare') return 2;
  if (/mega hyper|black white|hyper|gold star|futuristic|rgb/.test(b)) return 5;
  if (/special illustration|secret|shiny ultra|shiny rare vmax|crystal/.test(b)) return 4;
  if (/illustration|ultra|vmax|vstar|lv\.x|legend|gallery|full art|amazing|radiant|prime|ace spec|mega attack|pikachu rare|shiny rare v/.test(b)) return 3;
  return 3;
}

const LABEL = {
  Energy: 'Energy',
  Common: 'Common',
  Uncommon: 'Uncommon',
  Rare: 'Rare',
  'Holo Rare': 'Holo rare',
  Reverse: 'Reverse holo',
  Gallery: 'Gallery card',
  'Pokémon ex': 'ex card',
  'Gold Star': 'Gold Star',
  'Secret Rare': 'Secret rare',
  'Ultra Rare': 'Ultra rare',
  'Holo Rare V': 'Holo rare V',
  'Holo Rare VMAX': 'Holo rare VMAX',
  'Holo Rare VSTAR': 'Holo rare VSTAR',
  'Rare Holo LV.X': 'LV.X',
  'Rare PRIME': 'Prime',
  LEGEND: 'LEGEND',
  'ACE SPEC Rare': 'ACE SPEC',
  'Radiant Rare': 'Radiant rare',
  'Amazing Rare': 'Amazing rare',
  'Full Art Trainer': 'Full art trainer',
  'Shiny rare V': 'Shiny rare V',
  'Shiny rare VMAX': 'Shiny rare VMAX',
  'Shiny Ultra Rare': 'Shiny ultra rare',
  'Mega Hyper Rare': 'Mega hyper rare',
  'Mega Attack Rare': 'Mega attack rare',
  'Black White Rare': 'Black White rare',
  'RGB Rare': 'RGB rare',
  'Futuristic Rare': 'Futuristic rare',
  'Pikachu Rare': 'Pikachu rare',
};
export const labelOf = (bucket) => LABEL[bucket] ?? bucket.charAt(0).toUpperCase() + bucket.slice(1);

/** Picture for a card. A card TCGdex has no picture for borrows the same card's picture in the set. */
export function withPictures(cards) {
  const byName = new Map();
  for (const c of cards) if (c.image && !byName.has(c.name)) byName.set(c.name, c.image);
  return cards.map((c) => ({ ...c, image: c.image ?? byName.get(c.name) ?? null }));
}

/** The file the app reads for one set. Cards are [id, number, name, picture] to keep it small. */
export function packFile(set, cards, energyPool = null) {
  const era = eraOf(set);
  const ownEnergy = cards.some((c) => c.category === 'Energy' && c.rarity === 'Common' && BASIC_ENERGY.test(c.name));
  const extra = ERA_ENERGY.has(era) && !ownEnergy ? (era === 'sm' && energyPool?.length ? energyPool : plainEnergies(era)) : [];
  const pics = withPictures([...cards, ...extra]);
  const recipe = buildRecipe(set, pics);
  if (!recipe) return null;
  const firstEd = recipe.era === 'wotc' && !['base4'].includes(set.id) && cards.some((c) => c.variants?.firstEdition);
  return {
    id: set.id,
    name: set.name,
    series: set.serieName ?? set.serie,
    releaseDate: set.releaseDate ?? null,
    editions: firstEd ? ['1st Edition', 'Unlimited'] : null,
    approx: recipe.approx,
    size: recipe.size,
    cards: pics.map((c) => [c.id, c.localId, c.name, c.image]),
    buckets: recipe.buckets,
    labels: Object.fromEntries(Object.keys(recipe.buckets).map((b) => [b, labelOf(b)])),
    tiers: Object.fromEntries(Object.keys(recipe.buckets).map((b) => [b, tierOf(b)])),
    slots: recipe.slots,
    odds: recipe.odds.map((o) => ({ label: labelOf(o.bucket), tier: tierOf(o.bucket), oneIn: o.oneIn })),
  };
}

async function getJson(url) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA } });
      if (r.ok) return r.json();
      if (r.status === 404) return null;
    } catch {}
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw new Error(`TCGdex didn't answer: ${url}`);
}

const slim = (c) => ({ id: c.id, localId: c.localId, name: c.name, image: c.image ?? null, rarity: c.rarity ?? null, category: c.category ?? null, variants: c.variants ?? null });

async function readCache(id) {
  try {
    return JSON.parse(await fs.readFile(path.join(CACHE, `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

/** One set with every card's rarity, from the cache when it's there and the set isn't new. */
async function loadSetCards(brief, refreshDays) {
  const hit = await readCache(brief.id);
  const fresh = hit && (!hit.releaseDate || Date.now() - Date.parse(hit.releaseDate) > refreshDays * 86400e3);
  if (fresh) return hit;
  const s = await getJson(`${TCGDEX}/sets/${encodeURIComponent(brief.id)}`);
  if (!s) return null;
  const list = s.cards ?? [];
  const out = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const k = next++;
      const c = await getJson(`${TCGDEX}/cards/${encodeURIComponent(list[k].id)}`).catch(() => null);
      out[k] = slim(c ?? list[k]);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  const set = { id: s.id, name: s.name, serie: s.serie?.id, serieName: s.serie?.name, releaseDate: s.releaseDate, cardCount: s.cardCount, cards: out };
  await fs.mkdir(CACHE, { recursive: true });
  await fs.writeFile(path.join(CACHE, `${s.id}.json`), JSON.stringify(set));
  return set;
}

export async function run({ refreshDays = 120 } = {}) {
  const briefs = await getJson(`${TCGDEX}/sets`);
  const all = new Map();
  for (const b of briefs) {
    if (SKIP_SETS.has(b.id) || /^tk-|^20\d\d(bw|xy|sm|swsh|sv)$|^pop\d|^[A-Z]\d*[a-z]?$|^P-[A-Z]$/.test(b.id)) continue;
    const s = await loadSetCards(b, refreshDays);
    if (!s || SKIP_SERIES.has(s.serie)) continue;
    all.set(s.id, s);
  }
  // Fold subsets into their main set when every subset card has a picture.
  for (const [sub, main] of Object.entries(SUBSETS)) {
    const s = all.get(sub);
    const m = all.get(main);
    all.delete(sub);
    if (!s || !m || s.cards.some((c) => !c.image)) continue;
    const tag = /tg$/.test(sub) ? 'tg' : /gg$/.test(sub) ? 'gg' : null;
    m.cards = [...m.cards, ...s.cards.map((c) => ({ ...c, subset: tag }))];
  }
  // Sun & Moon packs' basic Energy: the base set's own energies, which TCGdex has pictures for.
  const smEnergy = (all.get('sm1')?.cards ?? []).filter((c) => c.category === 'Energy' && c.rarity === 'Common' && BASIC_ENERGY.test(c.name) && c.image);
  await fs.mkdir(OUT, { recursive: true });
  const index = [];
  const left = [];
  for (const s of [...all.values()].sort((a, b) => (a.releaseDate ?? '').localeCompare(b.releaseDate ?? ''))) {
    const f = packFile(s, s.cards, smEnergy);
    if (!f) {
      left.push(`${s.id} ${s.name}`);
      continue;
    }
    await fs.writeFile(path.join(OUT, `${s.id}.json`), JSON.stringify(f));
    index.push({ id: f.id, name: f.name, series: f.series, releaseDate: f.releaseDate, size: f.size, editions: f.editions, approx: f.approx, top: f.odds[f.odds.length - 1] ?? null });
  }
  index.reverse(); // newest first
  await fs.writeFile(path.join(OUT, 'index.json'), JSON.stringify({ updated: new Date().toISOString(), sets: index }));
  console.log(`Pack recipes: ${index.length} sets. Left out: ${left.join(', ') || 'none'}`);
  return { index, left };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await run({ refreshDays: Number(process.env.PACK_REFRESH_DAYS ?? 120) });
}
