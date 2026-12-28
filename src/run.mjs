// One run of the news desk: collect new stories, sort them into facts, match them to posts we
// already have, write new posts, and publish the feed. Run with `npm run desk`.
// Without ANTHROPIC_API_KEY it only collects and lists what it found, and spends nothing.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SOURCES } from './sources.mjs';
import { getText, robotsAllows, robotsFor } from './web.mjs';
import { parseFeed, parseLinks } from './feeds.mjs';
import { copiesSource, dateInText, plainSummary, sameProduct, whenText } from './checks.mjs';
import { sortStories, writeSummary } from './claude.mjs';
import { retailerOf } from './drawings.mjs';

const MAX_NEW_STORIES = 40; // per run, so one busy day can't run up a bill
const MAX_WRITES = 40;
const FIRST_RUN_DAYS = 7; // on a source's first run, older stories are only marked as seen

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

const slug = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

/** Reads every source once. Returns new stories plus notes on what happened at each source. */
export async function collect({ fetchImpl, seen, now, sleep, sources = SOURCES, log = console.log }) {
  const found = [];
  const report = [];
  for (const src of sources) {
    try {
      const robots = await robotsFor(fetchImpl, src.urls[0]);
      let stories = null;
      for (const url of src.urls) {
        if (!robotsAllows(robots, new URL(url).pathname)) {
          report.push(`${src.name}: robots.txt doesn't allow ${url}, skipped`);
          continue;
        }
        if (robots.delay) await sleep(Math.min(robots.delay, 15) * 1000);
        try {
          const text = await getText(fetchImpl, url, src.type === 'rss' ? 'application/rss+xml, application/atom+xml, text/xml' : 'text/html');
          stories = src.type === 'rss' ? parseFeed(text) : parseLinks(text, url, src.linkPattern);
          if (stories.length) break;
        } catch (e) {
          report.push(`${src.name}: ${e.message}`);
        }
      }
      if (!stories?.length) {
        report.push(`${src.name}: nothing read this run`);
        continue;
      }
      if (src.keep) stories = stories.filter((s) => src.keep.test(`${s.title} ${s.snippet}`));
      const firstRun = !Object.keys(seen).some((id) => seen[id].source === src.id);
      let fresh = stories.filter((s) => !seen[s.id]);
      if (firstRun) {
        const cutoff = now - FIRST_RUN_DAYS * 86400000;
        const keep = src.type === 'links' ? new Set(fresh.slice(0, 5).map((s) => s.id)) : null;
        for (const s of fresh) {
          const old = keep ? !keep.has(s.id) : !s.date || Date.parse(s.date) < cutoff;
          if (old) seen[s.id] = { at: new Date(now).toISOString(), source: src.id };
        }
        fresh = fresh.filter((s) => !seen[s.id]);
      }
      for (const s of fresh) found.push({ ...s, source: src.name, sourceId: src.id, official: !!src.official, firstSeen: new Date(now).toISOString() });
      report.push(`${src.name}: ${stories.length} read, ${fresh.length} new`);
    } catch (e) {
      report.push(`${src.name}: skipped (${e.message})`);
    }
  }
  found.sort((a, b) => (b.date ?? b.firstSeen).localeCompare(a.date ?? a.firstSeen));
  for (const r of report) log(r);
  return found;
}

/** Turns Claude's facts into clean facts, dropping anything the story's own text doesn't back up. */
export function cleanFacts(f, story) {
  if (!f.relevant) return null;
  const product = f.product?.replace(/["“”]/g, '').trim();
  if (!product || product.length > 80) return null;
  const text = `${story.title} ${story.snippet}`;
  const date = f.date && dateInText(f.date, text, story.date ?? story.firstSeen) ? f.date : null;
  if (f.kind === 'news' && !date) return null; // nothing specific to tell collectors
  return { kind: f.kind, product, date, region: f.region || null };
}

/**
 * A drawing from a story, kept only when the store is one we list and the story itself names the
 * closing date. The app builds its own words from these facts; the story's text is never kept.
 */
export function drawingFacts(f, story) {
  if (!f.relevant || f.region) return null;
  const product = f.product?.replace(/["“”]/g, '').trim();
  if (!product || product.length > 100 || !retailerOf(f.retailer)) return null;
  const text = `${story.title} ${story.snippet}`;
  const backed = (t) => t && dateInText(t.slice(0, 10), text, story.date ?? story.firstSeen);
  if (!backed(f.closes)) return null;
  return { retailer: f.retailer, product, opens: backed(f.opens) ? f.opens : null, closes: f.closes, story: { name: story.source, link: story.link } };
}

/** A post's summary must not copy the source or name a month other than its date's (or, for a change, its old date's). */
export function summaryOk(summary, post, sourceText, previousDate = null) {
  if (copiesSource(summary, sourceText)) return false;
  const s = summary.toLowerCase();
  const allowed = [post.date, previousDate].filter(Boolean).map((d) => MONTHS[Number(d.slice(5, 7)) - 1]);
  for (const m of MONTHS) {
    if (allowed.includes(m)) continue;
    // "may" is also an ordinary word, so it only counts as the month next to a date word or number.
    const re = m === 'may' ? /\b(in|on|by|until|from) may\b|\bmay \d/ : new RegExp(`\\b(${m}|${m.slice(0, 3)}\\.?)\\b`);
    if (re.test(s)) return false;
  }
  return true;
}

async function summarize(client, post, sourceText, previous = null) {
  const facts = {
    product: post.product,
    kind: post.kind,
    date: post.date ? whenText(post.date) : null,
    dateIs: post.date ? (post.date.length === 7 ? 'month only' : 'exact day') : null,
    region: post.region,
    ...(previous ? { changed: true, previousDate: whenText(previous) } : {}),
  };
  let s = await writeSummary(client, facts);
  if (s && !summaryOk(s, post, sourceText, previous)) s = await writeSummary(client, facts, undefined, 'Your last version repeated the source too closely or named the wrong date. Write it again in different words.');
  return s && summaryOk(s, post, sourceText, previous) ? s : plainSummary(post);
}

/**
 * One full run. Everything is passed in, so tests can run it with fake sources and a fake Claude.
 * @returns {Promise<{ stories: number, posts: number, written: number, dry: boolean }>}
 */
export async function runDesk({ dir, fetchImpl = fetch, client = null, now = Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sources, log = console.log }) {
  const seenFile = path.join(dir, 'data/seen.json');
  const postsFile = path.join(dir, 'data/posts.json');
  const seen = await readJson(seenFile, {});
  const posts = await readJson(postsFile, []);
  const iso = new Date(now).toISOString();

  let stories = await collect({ fetchImpl, seen, now, sleep, sources, log });
  if (!client) {
    log(`Dry run: no ANTHROPIC_API_KEY, so nothing was sent to Claude and nothing was saved. ${stories.length} new stories:`);
    for (const s of stories) log(`- [${s.source}] ${s.title}`);
    return { stories: stories.length, posts: posts.length, written: 0, dry: true };
  }
  stories = stories.slice(0, MAX_NEW_STORIES);

  const facts = stories.length ? await sortStories(client, stories) : [];
  const drawingsFile = path.join(dir, 'data/drawings-found.json');
  const drawings = await readJson(drawingsFile, []);
  let written = 0;
  for (const f of facts) {
    const story = stories[f.index];
    seen[story.id] = { at: iso, source: story.sourceId };
    if (f.kind === 'drawing') {
      const d = drawingFacts(f, story);
      if (d) drawings.push(d);
      continue;
    }
    const clean = cleanFacts(f, story);
    if (!clean) continue;
    const sourceText = `${story.title} ${story.snippet}`;
    const ref = { name: story.source, link: story.link, official: story.official };
    const group = (k) => (k === 'drop' ? 'drop' : k);
    const match = posts.find((p) => group(p.kind) === group(clean.kind) && sameProduct(p.product, clean.product));

    if (match) {
      if (!match.sources.some((s) => s.link === ref.link)) match.sources.push(ref);
      const officialNew = ref.official && !match.sources.some((s) => s.official && s.link !== ref.link);
      const better = clean.date && (!match.date || (match.date.length === 7 && clean.date.startsWith(match.date)) || (clean.date !== match.date && officialNew));
      if (better && written < MAX_WRITES) {
        const previous = match.date;
        match.date = clean.date;
        // A month firmed up to a day in that month isn't a change; anything else is.
        match.changed = !!previous && previous !== clean.date && !(previous.length === 7 && clean.date.startsWith(previous));
        match.datesDiffer = false;
        match.summary = await summarize(client, match, sourceText, match.changed ? previous : null);
        match.updated = iso;
        written++;
      } else if (clean.date && match.date && clean.date !== match.date && !match.date.startsWith(clean.date)) {
        match.datesDiffer = true;
        match.updated = iso;
      } else {
        match.updated = match.updated ?? iso;
      }
      continue;
    }
    if (written >= MAX_WRITES) continue;
    const post = { id: `${slug(clean.product)}-${clean.kind}`, ...clean, summary: '', sources: [ref], published: iso, updated: iso, changed: false, datesDiffer: false };
    post.summary = await summarize(client, post, sourceText);
    posts.push(post);
    written++;
  }

  // Keep 90 days of "seen" and the 400 newest posts.
  for (const [id, v] of Object.entries(seen)) if (now - Date.parse(v.at) > 90 * 86400000) delete seen[id];
  posts.sort((a, b) => b.updated.localeCompare(a.updated));
  posts.splice(400);

  await writeJson(drawingsFile, drawings);
  await writeJson(seenFile, seen);
  await writeJson(postsFile, posts);
  await writeJson(path.join(dir, 'docs/feed.json'), feedOf(posts, iso));
  await fs.writeFile(path.join(dir, 'REVIEW.md'), reviewOf(posts, iso));
  log(`Sorted ${facts.length} stories, wrote ${written} posts, ${posts.length} posts in all.`);
  return { stories: stories.length, posts: posts.length, written, dry: false };
}

/** What the app reads. Only our own words, facts and links. */
export function feedOf(posts, iso) {
  return {
    version: 1,
    updated: iso,
    posts: posts.slice(0, 150).map((p) => ({
      id: p.id,
      kind: p.kind,
      product: p.product,
      date: p.date,
      precision: p.date ? (p.date.length === 7 ? 'month' : 'day') : null,
      region: p.region,
      summary: p.summary,
      changed: p.changed,
      datesDiffer: p.datesDiffer,
      sources: p.sources.map((s) => ({ name: s.name, link: s.link })),
      published: p.published,
      updated: p.updated,
    })),
  };
}

/** A page you can read on GitHub to check the posts. */
export function reviewOf(posts, iso) {
  const lines = [`# Foilz news: latest posts`, '', `Updated ${iso.slice(0, 16).replace('T', ' ')} UTC. Newest first.`, ''];
  for (const p of posts.slice(0, 40)) {
    const when = p.date ? ` · ${whenText(p.date)}` : '';
    const flags = [p.changed ? 'date changed' : '', p.datesDiffer ? 'sources give different dates' : '', p.region ? p.region : ''].filter(Boolean).join(', ');
    lines.push(`- **${p.kind}${when}:** ${p.summary}${flags ? ` (${flags})` : ''} Sources: ${p.sources.map((s) => `[${s.name}](${s.link})`).join(', ')}`);
  }
  return lines.join('\n') + '\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  let client = null;
  if (process.env.ANTHROPIC_API_KEY) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    client = new Anthropic();
  }
  await runDesk({ dir, client });
}
