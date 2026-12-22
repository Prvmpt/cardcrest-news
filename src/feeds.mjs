// Turns a source's feed or news list into stories: link, headline, a short plain-text snippet and
// a date. These stay inside the job; only facts and links ever reach the published feed.

const decode = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');

export const plain = (html) => decode(decode(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

const tag = (block, name) => {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]).trim() : null;
};
const attr = (block, name, a) => {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${a}=["']([^"']+)["']`, 'i'));
  return m ? decode(m[1]) : null;
};

/**
 * @typedef {{ id: string, link: string, title: string, snippet: string, date: string | null }} Story
 */

/** RSS 2.0 or Atom. Broken items (no https link or no title) are skipped. @returns {Story[]} */
export function parseFeed(xml, max = 40) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const out = [];
  for (const b of blocks.slice(0, max)) {
    const title = plain(tag(b, 'title') ?? '');
    const link = (tag(b, 'link') || attr(b, 'link', 'href') || tag(b, 'guid') || '').trim();
    if (!title || !/^https:\/\//.test(link)) continue;
    const raw = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
    const t = raw ? Date.parse(raw) : NaN;
    const snippet = plain(tag(b, 'description') || tag(b, 'summary') || '').slice(0, 400);
    out.push({ id: link, link, title, snippet, date: Number.isNaN(t) ? null : new Date(t).toISOString() });
  }
  return out;
}

/** Links on a news list page whose address matches `pattern`, with their link text as the headline. @returns {Story[]} */
export function parseLinks(html, pageUrl, pattern, max = 30) {
  const out = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let link;
    try {
      link = new URL(decode(m[1]), pageUrl).toString().replace(/\/$/, '');
    } catch {
      continue;
    }
    if (!pattern.test(link) || seen.has(link)) continue;
    const title = plain(m[2]);
    if (title.length < 12) continue;
    seen.add(link);
    out.push({ id: link, link, title, snippet: '', date: null });
    if (out.length >= max) break;
  }
  return out;
}
