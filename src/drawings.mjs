// Drawing alerts: open store drawings for Pokémon cards (one entry per person, people enter
// themselves on the store's own site). Two inputs, one output:
// - data/drawings-manual.json: drawings we add by hand.
// - data/drawings-found.json: drawings the news desk found in the stories it already reads.
// Output: docs/drawings.json, only drawings that haven't closed, at stores on the list below.
// Store sites are never read; they only appear as the address the app's Enter button opens.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { sameProduct } from './checks.mjs';

/** Stores whose drawings we list, with the page the Enter button opens when a drawing gives no better one. */
export const RETAILERS = {
  walmart: { name: 'Walmart', hosts: ['walmart.com'], entry: 'https://www.walmart.com/shop/collectibles/draw', words: ['walmart'] },
  gamestop: { name: 'GameStop', hosts: ['gamestop.com'], entry: 'https://www.gamestop.com/', words: ['gamestop', 'game stop'] },
  target: { name: 'Target', hosts: ['target.com'], entry: 'https://www.target.com/', words: ['target'] },
  bestbuy: { name: 'Best Buy', hosts: ['bestbuy.com'], entry: 'https://www.bestbuy.com/', words: ['best buy', 'bestbuy'] },
  pokemoncenter: { name: 'Pokémon Center', hosts: ['pokemoncenter.com'], entry: 'https://www.pokemoncenter.com/', words: ['pokemon center', 'pokémon center'] },
};

/** The store key for a name like "Walmart" or "Pokémon Center", or null when it isn't one we list. */
export function retailerOf(name) {
  const n = String(name ?? '').toLowerCase();
  for (const [key, r] of Object.entries(RETAILERS)) if (r.words.some((w) => n.includes(w))) return key;
  return null;
}

/** An address is used only when it's https on that store's own site. */
export function entryUrl(key, url) {
  const r = RETAILERS[key];
  if (!r) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (u.protocol === 'https:' && !u.username && !u.password && r.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return u.toString();
  } catch {}
  return r.entry;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const okTime = (t) => typeof t === 'string' && (DAY.test(t) || STAMP.test(t));

/** When a close time has passed. A bare date counts as open until the end of that day in New York (UTC-5). */
export function closedBy(closes, now) {
  const end = DAY.test(closes) ? Date.parse(`${closes}T23:59:00-05:00`) : Date.parse(closes);
  return !Number.isFinite(end) || end <= now;
}

const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/** Checks one drawing and puts it in the shape the app reads, or null. */
export function cleanDrawing(d, now) {
  const key = retailerOf(d?.retailer);
  const product = String(d?.product ?? '').replace(/["“”]/g, '').trim();
  if (!key || !product || product.length > 100 || !okTime(d.closes) || closedBy(d.closes, now)) return null;
  const opens = okTime(d.opens) ? d.opens : null;
  return {
    id: d.id && /^[a-z0-9-]{3,80}$/.test(d.id) ? d.id : `${key}-${slug(product)}`,
    retailer: RETAILERS[key].name,
    retailerKey: key,
    product,
    opens,
    closes: d.closes,
    url: entryUrl(key, d.url),
    region: 'US',
    story: d.story && /^https:\/\//.test(d.story.link ?? '') ? { name: String(d.story.name ?? ''), link: d.story.link } : null,
  };
}

/** Hand-added entries win over found ones for the same store and product. Sorted by closing time. */
export function mergeDrawings(manual, found, now) {
  const out = [];
  for (const d of [...manual, ...found]) {
    const c = cleanDrawing(d, now);
    if (!c || out.some((o) => o.retailerKey === c.retailerKey && sameProduct(o.product, c.product))) continue;
    out.push(c);
  }
  const end = (d) => (DAY.test(d.closes) ? `${d.closes}T23:59` : d.closes);
  return out.sort((a, b) => end(a).localeCompare(end(b)));
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export async function buildDrawings({ dir, now = Date.now(), log = console.log }) {
  const manual = await readJson(path.join(dir, 'data/drawings-manual.json'), []);
  const found = await readJson(path.join(dir, 'data/drawings-found.json'), []);
  const drawings = mergeDrawings(Array.isArray(manual) ? manual : [], Array.isArray(found) ? found : [], now);
  // Found drawings are kept 30 days past closing, so a story seen twice doesn't come back as new.
  const keep = (Array.isArray(found) ? found : []).filter((d) => okTime(d?.closes) && !closedBy(d.closes, now - 30 * 86400000));
  await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
  await fs.writeFile(path.join(dir, 'data/drawings-found.json'), JSON.stringify(keep, null, 2) + '\n');
  const out = { version: 1, updated: new Date(now).toISOString(), drawings };
  await fs.writeFile(path.join(dir, 'docs/drawings.json'), JSON.stringify(out, null, 2) + '\n');
  log(`Drawings: ${drawings.length} open (${manual.length ?? 0} added by hand, ${keep.length} found in the news).`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  await buildDrawings({ dir });
}
