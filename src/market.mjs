// The Discover lists for the app: cards that cooled off, cards that are good to grade, and hidden gems.
// Card list and rarity come free from TCGdex; prices, PSA 10 prices and PSA counts come from PokeInvest
// (key in POKEINVEST_KEY; "Prices by PokeInvest" must show wherever these numbers appear).
// Runs every Monday. Each run spends at most 195 PokeInvest calls, so even a five-Monday month stays
// inside the free key's 1,000 calls. Cards already on a list are checked again every week and stay
// while they still fit; the rest of the budget checks new cards in rotation, and every card's last
// numbers are kept in data/market-cards.json, so the lists draw on a month of checks, not one run.
// Without a key it only builds the card list from TCGdex and saves nothing.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'CardCrestNewsDesk/1.0 (collector news app; facts only, links back to sources)';
const TCGDEX = 'https://api.tcgdex.net/v2/en';
const PI = 'https://www.pokeinvest.io/api';

export const SETTINGS = {
  years: 3, // sets released in the last 3 years
  callsPerRun: 195, // 5 Mondays x 195 = 975, under the free key's 1,000 a month
  bigCards: 150, // the most valuable rare cards, checked in rotation (2 calls: prices + history)
  gemCards: 300, // rare cards within their Hidden gems price limit, in rotation (1 call: prices)
  recheckDays: 28, // a card not on a list is checked again after 4 weeks
  keepDays: 35, // numbers older than 5 weeks don't count toward the lists
  gemMaxGraded: 500, // raw gems: at most this many PSA-graded copies of the card exist
  gemMaxPsa10: 150, // PSA 10 gems: at most this many PSA 10s exist
  gemMaxSales: 10, // other graded gems (CGC, BGS, TAG...): at most this many recent sales at that grade
  cooledDrop: 0.4, // Cooled off: down at least 40% from its high
  cooledMinPeak: 30, // ...from a high of at least $30
  peakMinSales: 2, // a high counts only when at least 2 sales back it
  gradeMaxRaw: 100, // Good to grade: raw copies up to $100
  gradeMaxPop: 1000, // ...with fewer than 1,000 PSA 10s
  gradeMinRate: 15, // ...where at least 15% of graded copies got a 10
  listSize: 30,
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

/** Cards worth checking: the most valuable rare cards, and rare cards within their gem price limit. */
export function candidates(cards, s = SETTINGS) {
  const priced = cards.filter((c) => c.productId && c.price != null);
  const big = priced.filter((c) => c.price >= 15).sort((a, b) => b.price - a.price).slice(0, s.bigCards);
  const taken = new Set(big.map((c) => c.id));
  // Older sets first: their supply has settled, so a low graded count means more there.
  const gems = priced
    .filter((c) => !taken.has(c.id) && c.price >= 3 && c.price <= gemCap(c.rarity))
    .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || b.price - a.price)
    .slice(0, s.gemCards);
  return { big, gems };
}

/**
 * This run's checks, within the call budget: every card on a list again (1 call), then new or
 * stale cards in rotation, valuable ones first (2 calls, for their price history) and then gem
 * candidates (1 call). Returns [{ card, history: boolean }].
 */
export function planChecks(cards, state, now, s = SETTINGS) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const { big, gems } = candidates(cards, s);
  const plan = [];
  let calls = 0;
  const done = new Set();
  const fresh = (id) => {
    const at = state.cards[id]?.checked;
    // Cards saved before graded copies were tracked count as stale, so they get checked again.
    return at && state.cards[id]?.forms && now - Date.parse(at) < s.recheckDays * 86400000;
  };
  for (const id of state.listed) {
    const card = byId.get(id);
    // A listed card keeps its saved highs, so one call refreshes it; one saved before graded
    // highs were kept gets its history once more (2 calls).
    if (!card?.productId || done.has(id)) continue;
    const history = !state.cards[id]?.peaks;
    const cost = history ? 2 : 1;
    if (calls + cost > s.callsPerRun) continue;
    plan.push({ card, history });
    calls += cost;
    done.add(id);
  }
  const bigShare = Math.floor((s.callsPerRun - calls) * 0.6);
  let bigCalls = 0;
  for (const card of big) {
    if (done.has(card.id) || fresh(card.id)) continue;
    if (bigCalls + 2 > bigShare || calls + 2 > s.callsPerRun) break;
    plan.push({ card, history: true });
    calls += 2;
    bigCalls += 2;
    done.add(card.id);
  }
  for (const card of gems) {
    if (done.has(card.id) || fresh(card.id)) continue;
    if (calls + 1 > s.callsPerRun) break;
    plan.push({ card, history: false });
    calls += 1;
    done.add(card.id);
  }
  return { plan, calls };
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

const gradeName = (grader, grade) => `${String(grader).trim()} ${String(grade).trim()}`;
const historyName = (k) => (/^raw$/i.test(k) ? 'Raw' : k);

/**
 * Turns PokeInvest's answers for one card into the numbers the lists use: today's price for raw
 * copies and every grade with sales ("forms", e.g. Raw, PSA 10, CGC 9.5), and each one's high over
 * the last 2 years ("peaks", only from points backed by enough sales).
 */
export function summarizeCard(card, prices, history, now, previous = null) {
  const forms = {};
  const rawPrice = prices?.ungraded?.median_usd ?? null;
  if (rawPrice > 0) forms.Raw = { price: round(rawPrice), sales: prices?.ungraded?.sales ?? null };
  for (const g of prices?.graded ?? []) {
    if (!g?.grader || g.grade == null || !(g.median_usd > 0)) continue;
    forms[gradeName(g.grader, g.grade)] = { price: round(g.median_usd), sales: g.sales ?? g.sales_count ?? null };
  }
  const raw = rawPrice ?? card.price ?? null;
  const pop = prices?.population ?? {};
  const psa10Pop = pop.psa_10 ?? null;
  const psaTotal = pop.psa_total ?? null;
  const cutoff = new Date(now - 2 * 365 * 86400000).toISOString().slice(0, 10);
  let peaks = {};
  if (history?.grades) {
    for (const [k, pts] of Object.entries(history.grades)) {
      let best = null;
      for (const p of Array.isArray(pts) ? pts : []) {
        if (!p?.date || p.date < cutoff || !(p.price_usd > 0) || (p.sales ?? 0) < SETTINGS.peakMinSales) continue;
        if (!best || p.price_usd > best.price_usd) best = p;
      }
      if (best) peaks[historyName(k)] = { price: round(best.price_usd), date: best.date.slice(0, 10) };
    }
  } else if (previous?.peaks) {
    for (const [k, v] of Object.entries(previous.peaks)) if (v.date >= cutoff) peaks[k] = v;
  } else if (previous?.peak != null && previous.peakDate >= cutoff) {
    peaks = { Raw: { price: previous.peak, date: previous.peakDate } };
  }
  const peakRaw = peaks.Raw ?? null;
  return {
    id: card.id,
    name: card.name,
    number: card.number,
    set: card.set,
    rarity: card.rarity,
    image: card.image,
    raw: round(raw),
    psa10: forms['PSA 10']?.price ?? null,
    psa10Pop,
    psaTotal,
    gemRate: psa10Pop != null && psaTotal ? Math.round((psa10Pop / psaTotal) * 100) : null,
    peak: peakRaw?.price ?? null,
    peakDate: peakRaw?.date ?? null,
    forms,
    peaks: history || previous?.peaks ? peaks : undefined,
    link: prices?.page_url && /^https:\/\/www\.pokeinvest\.io\//.test(prices.page_url) ? prices.page_url : null,
    sales: prices?.ungraded?.sales ?? null,
  };
}

export const GRADING_FEE = 25; // a rough PSA fee per card for lower-value cards, shown as an estimate

/** A saved card's prices by form; cards saved before graded copies were tracked only have Raw and PSA 10. */
function formsOf(c) {
  if (c.forms) return c.forms;
  const f = {};
  if (c.raw != null) f.Raw = { price: c.raw, sales: c.sales ?? null };
  if (c.psa10 != null) f['PSA 10'] = { price: c.psa10, sales: null };
  return f;
}
function peaksOf(c) {
  if (c.peaks) return c.peaks;
  return c.peak != null ? { Raw: { price: c.peak, date: c.peakDate } } : {};
}

/** One list entry: the card, which copy it's about (Raw or a grade like PSA 10), and that copy's price. */
const entry = (c, form, price, extra = {}) => {
  const { forms: _f, peaks: _p, ...card } = c;
  return { ...card, key: `${c.id}|${form}`, form, price, ...extra };
};

/**
 * The three lists, best first, 30 entries each at most. Each entry is one copy of a card, raw or
 * graded, so a raw card and a PSA 10 of it can both show.
 */
export function buildLists(cards, s = SETTINGS) {
  // Cooled off: any copy (raw or a grade) down at least 40% from its 2-year high; the biggest drop per card.
  const cooled = [];
  for (const c of cards) {
    const forms = formsOf(c);
    const peaks = peaksOf(c);
    let best = null;
    for (const [form, p] of Object.entries(peaks)) {
      const now = forms[form]?.price;
      if (now == null || p.price < s.cooledMinPeak || now > p.price * (1 - s.cooledDrop)) continue;
      if (form !== 'Raw' && now < 10) continue;
      const downPct = Math.round((1 - now / p.price) * 100);
      if (!best || downPct > best.downPct) best = entry(c, form, now, { peak: p.price, peakDate: p.date, downPct });
    }
    if (best) cooled.push(best);
  }
  cooled.sort((a, b) => b.downPct - a.downPct);

  // Good to grade: raw copies that often come back a 10, where a PSA 10 sells well above raw plus the fee.
  const grade = cards
    .filter((c) => c.raw != null && c.raw <= s.gradeMaxRaw && c.psa10 != null && c.psa10Pop != null && c.psa10Pop < s.gradeMaxPop && (c.gemRate ?? 0) >= s.gradeMinRate && c.psa10 >= c.raw * 1.5 + GRADING_FEE)
    .map((c) => entry(c, 'Raw', c.raw, { gap: round(c.psa10 - c.raw - GRADING_FEE) }))
    .sort((a, b) => b.gap - a.gap);

  // Hidden gems: rare cards few people own graded, raw or graded, within their price limit.
  const gems = [];
  for (const c of cards) {
    const cap = gemCap(c.rarity);
    if (!cap) continue;
    const forms = formsOf(c);
    const raw = forms.Raw?.price ?? c.raw;
    if (raw != null && raw >= 3 && raw <= cap && c.psaTotal != null && c.psaTotal <= s.gemMaxGraded) gems.push(entry(c, 'Raw', raw, { cap, rank: c.psaTotal }));
    const ten = forms['PSA 10']?.price;
    if (ten != null && ten >= 10 && ten <= cap && c.psa10Pop != null && c.psa10Pop <= s.gemMaxPsa10) gems.push(entry(c, 'PSA 10', ten, { cap, rank: c.psa10Pop }));
    // Other graders don't publish counts here, so a grade counts as overlooked when few copies of
    // the card are graded at all and that grade rarely sells.
    let other = null;
    for (const [form, f] of Object.entries(forms)) {
      if (form === 'Raw' || form.startsWith('PSA ') || !/ (10|9\.5)$/.test(form)) continue;
      if (f.price < 10 || f.price > cap || c.psaTotal == null || c.psaTotal > s.gemMaxGraded || (f.sales ?? 99) > s.gemMaxSales) continue;
      if (!other || f.price < other.price) other = entry(c, form, f.price, { cap, rank: c.psaTotal });
    }
    if (other) gems.push(other);
  }
  gems.sort((a, b) => a.rank - b.rank || a.price - b.price);
  for (const g of gems) delete g.rank;

  return { cooled: cooled.slice(0, s.listSize), grade: grade.slice(0, s.listSize), gems: gems.slice(0, s.listSize) };
}

/** One weekly run. Returns the counts; saves docs/market.json only when PokeInvest answered. */
export async function runMarket({ dir, fetchImpl = fetch, key = process.env.POKEINVEST_KEY, now = Date.now(), log = console.log, pause = 150, catalog }) {
  const cards = catalog ?? (await buildCatalog({ fetchImpl, now, log, pause }));
  const stateFile = path.join(dir, 'data/market-cards.json');
  let state = { cards: {}, listed: [] };
  try {
    state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
  } catch {}
  // MARKET_CALLS can lower this run's budget, e.g. 0 to rebuild the lists from saved numbers only.
  const budget = Math.min(SETTINGS.callsPerRun, Math.max(0, Number(process.env.MARKET_CALLS ?? SETTINGS.callsPerRun) || 0));
  const { plan, calls } = planChecks(cards, state, now, { ...SETTINGS, callsPerRun: budget });
  log(`Checking ${plan.length} cards this run (${calls} PokeInvest calls; ${state.listed.length} already on a list).`);
  if (!key) {
    log('Dry run: no POKEINVEST_KEY, so PokeInvest was not called and nothing was saved.');
    return { checked: 0, planned: plan.length, calls, dry: true };
  }
  key = String(key).replace(/^["'\s]+|["'\s]+$/g, '');
  log(`Key loaded (${key.length} characters, ${key.startsWith('pk_live_') ? 'starts with pk_live_ as expected' : 'does NOT start with pk_live_'}).`);
  const headers = { 'X-API-Key': key };
  const iso = new Date(now).toISOString();
  let checked = 0;
  for (const { card, history } of plan) {
    try {
      const prices = await getJson(fetchImpl, `${PI}/prices/${card.productId}`, headers);
      // With no grade named, PokeInvest sends every grade's history (raw, PSA, CGC, BGS...) in one call.
      const hist = history ? await getJson(fetchImpl, `${PI}/price-history/${card.productId}`, headers) : null;
      const prev = state.cards[card.id];
      state.cards[card.id] = { ...summarizeCard(card, prices, hist, now, prev), checked: iso, historyChecked: history || !!prev?.historyChecked };
      checked++;
    } catch (e) {
      if (e.status === 429) {
        log('PokeInvest call limit reached; using what was read so far.');
        break;
      }
      if (e.status === 401) throw new Error('PokeInvest key not accepted (401). Check the POKEINVEST_KEY secret.');
      if (e.status === 404) state.cards[card.id] = { ...(state.cards[card.id] ?? {}), id: card.id, checked: iso, missing: true };
      else log(`${card.id}: ${e.message}`);
    }
    await sleep(pause);
  }
  // Lists come from every card checked in the last 5 weeks, not only this run.
  const recent = Object.values(state.cards).filter((c) => !c.missing && c.name && now - Date.parse(c.checked) < SETTINGS.keepDays * 86400000);
  if (recent.length < 20) {
    log(`Only ${recent.length} cards have recent numbers; keeping the last saved lists.`);
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await fs.writeFile(stateFile, JSON.stringify(state, null, 1) + '\n');
    return { checked, planned: plan.length, calls, dry: false, saved: false };
  }
  const lists = buildLists(recent);
  state.listed = [...new Set([...lists.cooled, ...lists.grade, ...lists.gems].map((c) => c.id))];
  // Forget cards not checked for 3 months, so the file stays small.
  for (const [id, c] of Object.entries(state.cards)) if (now - Date.parse(c.checked) > 90 * 86400000) delete state.cards[id];
  const strip = (c) => {
    const { checked: _c, historyChecked: _h, missing: _m, forms: _f, peaks: _p, ...rest } = c;
    return rest;
  };
  const market = {
    version: 2,
    updated: iso,
    credit: { name: 'PokeInvest', url: 'https://www.pokeinvest.io' },
    gradingFee: GRADING_FEE,
    lists: { cooled: lists.cooled.map(strip), grade: lists.grade.map(strip), gems: lists.gems.map(strip) },
  };
  await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
  await fs.mkdir(path.dirname(stateFile), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/market.json'), JSON.stringify(market, null, 2) + '\n');
  await fs.writeFile(stateFile, JSON.stringify(state, null, 1) + '\n');
  log(`Saved: ${lists.cooled.length} cooled off, ${lists.grade.length} good to grade, ${lists.gems.length} hidden gems (${recent.length} cards with recent numbers).`);
  return { checked, planned: plan.length, calls, dry: false, saved: true };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  await runMarket({ dir });
}
