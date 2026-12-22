// The Discover lists for the app: cards that cooled off, cards that are good to grade, and hidden gems.
// Card list and rarity come free from TCGdex; prices, PSA 10 prices and PSA counts come from PokeInvest
// (key in POKEINVEST_KEY; "Prices by PokeInvest" must show wherever these numbers appear).
// Runs twice a month: about 200 cards x 2 PokeInvest calls fits the free key's 1,000 calls a month.
// Without a key it only builds the card list from TCGdex and saves nothing.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'CardCrestNewsDesk/1.0 (collector news app; facts only, links back to sources)';
const TCGDEX = 'https://api.tcgdex.net/v2/en';
const PI = 'https://www.pokeinvest.io/api';

export const SETTINGS = {
  years: 3, // sets released in the last 3 years
  bigCards: 100, // the most valuable rare cards (for Cooled off and Good to grade)
  gemCards: 100, // rare cards within their Hidden gems price limit
  gemMaxGraded: 300, // at most this many PSA-graded copies
  // Rarity words that count as rare. Matches TCGdex names such as "Special illustration rare",
  // "Illustration rare", "Mega Hyper Rare", "Hyper rare" and "Secret Rare".
  rareWords: ['illustration', 'hyper', 'secret'],
};

/**
 * Hidden gems' price limit rises with how rare the card is: illustration rares up to $50, special
 * illustration rares up to $200, and the rarest (hyper, secret and gold) up to $300.
 */
export function gemCap(rarity) {
  const r = (rarity ?? '').toLowerCase();
  if (/hyper|secret|gold/.test(r)) return 300;
  if (/special illustration/.test(r)) return 200;
  if (/illustration/.test(r)) return 50;
  return 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(fetchImpl, url, headers = {}) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) {
    const e = new Error(`HTTP ${res.status} for ${url}`);
    e.status = res.status;
    throw e;
  }
  return res.json();
}

/** Real printed sets from the last few years. TCG Pocket's digital sets (ids like A3b, B1) are left out. */
export function recentSets(sets, details, now, years = SETTINGS.years) {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
  return sets
    .filter((s) => !/^[A-Z]\d/.test(s.id))
    .map((s) => ({ ...s, releaseDate: details[s.id]?.releaseDate }))
    .filter((s) => s.releaseDate && s.releaseDate >= cutoff.toISOString().slice(0, 10))
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
}

/** The TCGplayer product id and market price for a TCGdex card, from its main printing. */
export function tcgplayerOf(card) {
  const tp = card.pricing?.tcgplayer ?? {};
  let best = null;
  for (const [k, v] of Object.entries(tp)) {
    if (!v || typeof v !== 'object' || !v.productId) continue;
    const price = v.marketPrice ?? v.midPrice ?? null;
    if (!best || (k === 'holofoil' || k === 'normal')) best = { productId: v.productId, price };
  }
  return best;
}

/** Picks the cards to check: the most valuable rare cards, plus affordable rare ones for Hidden gems. */
export function choosePool(cards, s = SETTINGS) {
  const priced = cards.filter((c) => c.productId && c.price != null);
  const big = [...priced].filter((c) => c.price >= 15).sort((a, b) => b.price - a.price).slice(0, s.bigCards);
  const taken = new Set(big.map((c) => c.id));
  // Older sets first: their supply has settled, so a low graded count means more there.
  const gems = priced
    .filter((c) => !taken.has(c.id) && c.price >= 3 && c.price <= gemCap(c.rarity))
    .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || b.price - a.price)
    .slice(0, s.gemCards);
  return [...big, ...gems];
}

/** Builds the TCGdex card list: rare cards from recent sets, with rarity, picture and TCGplayer price. */
export async function buildCatalog({ fetchImpl, now, log, pause = 150 }) {
  const sets = await getJson(fetchImpl, `${TCGDEX}/sets`);
  const details = {};
  const tryDetails = sets.filter((s) => !/^[A-Z]\d/.test(s.id)).slice(-45);
  for (const s of tryDetails) {
    try {
      details[s.id] = await getJson(fetchImpl, `${TCGDEX}/sets/${encodeURIComponent(s.id)}`);
    } catch (e) {
      log(`set ${s.id}: ${e.message}`);
    }
    await sleep(pause);
  }
  const chosen = recentSets(tryDetails, details, now);
  const cards = [];
  for (const s of chosen) {
    const ids = new Set();
    for (const word of SETTINGS.rareWords) {
      try {
        const list = await getJson(fetchImpl, `${TCGDEX}/cards?set.id=eq:${encodeURIComponent(s.id)}&rarity=${encodeURIComponent(word)}`);
        for (const c of list) ids.add(c.id);
      } catch (e) {
        log(`rare cards in ${s.id}: ${e.message}`);
      }
      await sleep(pause);
    }
    for (const id of ids) {
      try {
        const c = await getJson(fetchImpl, `${TCGDEX}/cards/${encodeURIComponent(id)}`);
        const tp = tcgplayerOf(c);
        cards.push({ id: c.id, name: c.name, number: c.localId, set: s.name, setId: s.id, releaseDate: s.releaseDate, rarity: c.rarity, image: c.image ?? null, productId: tp?.productId ?? null, price: tp?.price ?? null });
      } catch (e) {
        log(`card ${id}: ${e.message}`);
      }
      await sleep(pause);
    }
  }
  log(`TCGdex: ${chosen.length} sets from the last ${SETTINGS.years} years, ${cards.length} rare cards.`);
  return cards;
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
const round = (n) => (n == null ? null : Math.round(n * 100) / 100);

/** Turns PokeInvest's answers for one card into the numbers the lists use. */
export function summarizeCard(card, prices, history, now) {
  const raw = prices?.ungraded?.median_usd ?? card.price ?? null;
  const psa10 = (prices?.graded ?? []).find((g) => g.grader === 'PSA' && String(g.grade) === '10')?.median_usd ?? null;
  const pop = prices?.population ?? {};
  const psa10Pop = pop.psa_10 ?? null;
  const psaTotal = pop.psa_total ?? null;
  // Highest raw price in the last 2 years, only from points backed by at least 3 sales.
  const cutoff = new Date(now - 2 * 365 * 86400000).toISOString().slice(0, 10);
  const series = (history?.grades?.RAW ?? history?.grades?.Raw ?? []).filter((p) => p.date >= cutoff && (p.sales ?? 0) >= 3 && p.price_usd > 0);
  let peak = null;
  for (const p of series) if (!peak || p.price_usd > peak.price_usd) peak = p;
  return {
    id: card.id,
    name: card.name,
    number: card.number,
    set: card.set,
    rarity: card.rarity,
    image: card.image,
    raw: round(raw),
    psa10: round(psa10),
    psa10Pop,
    psaTotal,
    gemRate: psa10Pop != null && psaTotal ? Math.round((psa10Pop / psaTotal) * 100) : null,
    peak: peak ? round(peak.price_usd) : null,
    peakDate: peak ? peak.date.slice(0, 10) : null,
    link: prices?.page_url && /^https:\/\/www\.pokeinvest\.io\//.test(prices.page_url) ? prices.page_url : null,
    sales: prices?.ungraded?.sales ?? null,
  };
}

export const GRADING_FEE = 25; // a rough PSA fee per card for lower-value cards, shown as an estimate

/** The three lists, best first, 25 cards each at most. */
export function buildLists(cards) {
  const cooled = cards
    .filter((c) => c.peak >= 50 && c.raw != null && c.raw <= c.peak * 0.5)
    .map((c) => ({ ...c, downPct: Math.round((1 - c.raw / c.peak) * 100) }))
    .sort((a, b) => b.downPct - a.downPct)
    .slice(0, 25);
  const grade = cards
    .filter((c) => c.raw != null && c.raw <= 60 && c.psa10 != null && c.psa10Pop != null && c.psa10Pop < 500 && (c.gemRate ?? 0) >= 20 && c.psa10 >= c.raw * 2 + GRADING_FEE)
    .map((c) => ({ ...c, gap: round(c.psa10 - c.raw - GRADING_FEE) }))
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 25);
  const gems = cards
    .filter((c) => c.raw != null && c.raw >= 3 && c.raw <= gemCap(c.rarity) && c.psaTotal != null && c.psaTotal <= SETTINGS.gemMaxGraded)
    .map((c) => ({ ...c, cap: gemCap(c.rarity) }))
    .sort((a, b) => a.psaTotal - b.psaTotal || a.raw - b.raw)
    .slice(0, 25);
  return { cooled, grade, gems };
}

/** One full run. Returns the counts; saves docs/market.json only when PokeInvest answered. */
export async function runMarket({ dir, fetchImpl = fetch, key = process.env.POKEINVEST_KEY, now = Date.now(), log = console.log, pause = 150, catalog }) {
  const cards = catalog ?? (await buildCatalog({ fetchImpl, now, log, pause }));
  const pool = choosePool(cards);
  log(`Checking ${pool.length} cards (${pool.length * 2} PokeInvest calls).`);
  if (!key) {
    log('Dry run: no POKEINVEST_KEY, so PokeInvest was not called and nothing was saved.');
    return { pool: pool.length, checked: 0, dry: true };
  }
  const headers = { 'X-API-Key': key };
  const out = [];
  for (const card of pool) {
    try {
      const prices = await getJson(fetchImpl, `${PI}/prices/${card.productId}`, headers);
      const history = await getJson(fetchImpl, `${PI}/price-history/${card.productId}?grade=RAW`, headers);
      out.push(summarizeCard(card, prices, history, now));
    } catch (e) {
      if (e.status === 429) {
        log('PokeInvest call limit reached; using what was read so far.');
        break;
      }
      if (e.status === 401) throw new Error('PokeInvest key not accepted (401). Check the POKEINVEST_KEY secret.');
      if (e.status !== 404) log(`${card.id}: ${e.message}`);
    }
    await sleep(pause);
  }
  if (out.length < 20) {
    log(`Only ${out.length} cards read; keeping the last saved lists.`);
    return { pool: pool.length, checked: out.length, dry: false, saved: false };
  }
  const lists = buildLists(out);
  const market = { version: 1, updated: new Date(now).toISOString(), credit: { name: 'PokeInvest', url: 'https://www.pokeinvest.io' }, gradingFee: GRADING_FEE, lists };
  await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/market.json'), JSON.stringify(market, null, 2) + '\n');
  log(`Saved: ${lists.cooled.length} cooled off, ${lists.grade.length} good to grade, ${lists.gems.length} hidden gems.`);
  return { pool: pool.length, checked: out.length, dry: false, saved: true };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  await runMarket({ dir });
}
