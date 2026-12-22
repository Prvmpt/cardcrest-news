// Code checks that run on everything Claude gives back, so a mistake can't reach the feed.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const words = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** True when `post` repeats a run of `n` or more words from `source` (the copy check). */
export function copiesSource(post, source, n = 8) {
  const s = words(source);
  if (s.length < n) return false;
  const grams = new Set();
  for (let i = 0; i + n <= s.length; i++) grams.add(s.slice(i, i + n).join(' '));
  const p = words(post);
  for (let i = 0; i + n <= p.length; i++) if (grams.has(p.slice(i, i + n).join(' '))) return true;
  return false;
}

/**
 * True when the story's text backs up the date: the month must be named, and for a full date the
 * day number must appear right next to it ("February 6", "Feb. 6th", "6 February"). "Today" counts for
 * the day the story was published.
 */
export function dateInText(date, text, published) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date ?? '');
  if (!m) return false;
  const t = text.toLowerCase();
  if (m[3] && published && published.slice(0, 10) === date && /\b(today|out now)\b/.test(t)) return true;
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return false;
  const mon = `(?:${month}|${month.slice(0, 3)}\\.?)`;
  if (!new RegExp(`\\b${mon}`).test(t)) return false;
  if (!m[3]) return true;
  const d = String(Number(m[3]));
  return new RegExp(`\\b${mon}\\s+${d}(?:st|nd|rd|th)?\\b|\\b${d}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${mon}`).test(t);
}

// Words many products share, so two different products don't look the same.
const GENERIC = new Set(['the', 'and', 'pokemon', 'tcg', 'trading', 'card', 'game', 'collection', 'mega', 'evolution', 'premium', 'tournament', 'box', 'elite', 'trainer', 'tin', 'tins', 'set', 'series', 'special', 'pack', 'packs', 'booster', 'bundle', 'deck', 'battle', 'league', 'stacking', 'mini', 'poster', 'binder', 'expansion', 'new']);

const nameWords = (s) => new Set(words(s).filter((w) => w.length > 2 && !GENERIC.has(w)));

/** True when two product names point at the same product (most of their telling words match). */
export function sameProduct(a, b) {
  const x = nameWords(a);
  const y = nameWords(b);
  if (!x.size || !y.size) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.min(x.size, y.size) >= 0.6;
}

/** "Feb 6" or "February" for a date we show. */
export function whenText(date) {
  const [y, mo, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d || 15));
  return d ? dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : dt.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' });
}

/** Our own plain sentence for a post, used when Claude's version doesn't pass the checks. */
export function plainSummary(p) {
  const name = p.product ?? 'A new product';
  if (p.kind === 'drop') {
    if (!p.date) return `Release news for ${name}.`;
    return p.date.length === 7 ? `${name} is coming in ${whenText(p.date)}.` : `${name} comes out ${whenText(p.date)}.`;
  }
  if (p.kind === 'reveal') return `New cards and details were shown for ${name}.`;
  if (p.kind === 'event') return `Event news: ${name}.`;
  return `News about ${name}.`;
}
