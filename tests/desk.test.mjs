// Tests run with fake sources and a fake Claude, so they never touch the network or spend money.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { parseRobots, robotsAllows } from '../src/web.mjs';
import { parseFeed, parseLinks } from '../src/feeds.mjs';
import { copiesSource, dateInText, sameProduct, plainSummary } from '../src/checks.mjs';
import { cleanFacts, runDesk, summaryOk } from '../src/run.mjs';

const NOW = Date.parse('2026-12-22T12:00:00Z');

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel>
<item><title><![CDATA[&#8220;Prize Pack Series Ten&#8221; to Release in January, Full Set List Revealed!]]></title><link>https://www.pokebeach.com/2026/12/prize-pack-series-ten</link><pubDate>Mon, 21 Dec 2026 15:00:00 +0000</pubDate><description><![CDATA[<p>The next Prize Pack arrives at stores next month.</p>]]></description></item>
<item><title>Mega Lucario Z ex Premium Collection Revealed for March!</title><link>https://www.pokebeach.com/2026/12/lucario</link><pubDate>Sun, 20 Dec 2026 12:00:00 +0000</pubDate></item>
<item><title>This Crazy Deck Only Plays One Basic Pokemon!</title><link>https://www.pokebeach.com/2026/12/crazy-deck</link><pubDate>Mon, 21 Dec 2026 10:00:00 +0000</pubDate></item>
<item><title>Old story from last month</title><link>https://www.pokebeach.com/2026/11/old</link><pubDate>Mon, 02 Nov 2026 10:00:00 +0000</pubDate></item>
<item><title>Bad link</title><link>http://example.com/x</link><pubDate>Mon, 21 Dec 2026 18:00:00 +0000</pubDate></item>
</channel></rss>`;

const ICV2 = `<rss><channel>
<item><title>Magic: The Gathering Set Coming in March</title><link>https://icv2.com/articles/news/view/1/mtg</link><pubDate>Mon, 21 Dec 2026 10:00:00 +0000</pubDate></item>
<item><title>'Pokemon TCG' Prize Pack Series Ten Arrives January 22</title><link>https://icv2.com/articles/news/view/2/pps10</link><pubDate>Mon, 21 Dec 2026 11:00:00 +0000</pubDate></item>
</channel></rss>`;

const PRESS = `<html><body><a href="/en/News">Press Releases</a>
<a href="/en/MEDIA-ALERT-Pokemon-Prize-Pack-Series-Ten-Arrives-January-29">Pokémon TCG Prize Pack Series Ten Arrives January 29</a>
<a href="https://example.com/elsewhere">Elsewhere link that is long enough</a></body></html>`;

const SOURCES = [
  { id: 'pokebeach', name: 'PokéBeach', type: 'rss', urls: ['https://www.pokebeach.com/feed'], home: '' },
  { id: 'icv2', name: 'ICv2', type: 'rss', urls: ['https://icv2.com/rss'], keep: /pok[eé]mon/i, home: '' },
  { id: 'pokemon-press', name: 'Pokémon', type: 'links', urls: ['https://press.pokemon.com/en/News'], linkPattern: /^https:\/\/press\.pokemon\.com\/en\/(?!News\b)[A-Za-z0-9][A-Za-z0-9-]{8,}$/, official: true, home: '' },
];

function fakeFetch(pages) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, ua: opts?.headers?.['User-Agent'] });
    const body = pages[url];
    if (body === undefined) return new Response('nope', { status: 404 });
    if (typeof body === 'number') return new Response('err', { status: body });
    return new Response(body, { status: 200 });
  };
  f.calls = calls;
  return f;
}

/** A fake Claude: sorting reads headlines with simple rules; writing returns a set sentence. */
function fakeClaude({ copy = false } = {}) {
  const calls = { sort: 0, write: 0 };
  return {
    calls,
    messages: {
      async parse(params) {
        const text = params.messages[0].content;
        if (params.system.startsWith('You sort')) {
          calls.sort++;
          const stories = [...text.matchAll(/\[(\d+)\] Source: (.*)\nPublished: (.*)\nHeadline: (.*)/g)].map(([, i, , , h]) => {
            const index = Number(i);
            if (/Prize Pack/.test(h)) {
              const d = h.match(/January (\d+)/);
              return { index, relevant: true, kind: 'drop', product: 'Prize Pack Series Ten', date: d ? `2027-01-${d[1].padStart(2, '0')}` : '2027-01', region: null };
            }
            if (/Lucario/.test(h)) return { index, relevant: true, kind: 'drop', product: 'Mega Lucario Z ex Premium Collection', date: '2027-03-14', region: null };
            return { index, relevant: false, kind: 'news', product: null, date: null, region: null };
          });
          return { stop_reason: 'end_turn', parsed_output: { stories } };
        }
        calls.write++;
        const facts = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
        const summary = copy ? 'Prize Pack Series Ten to Release in January, Full Set List Revealed' : `${facts.product} is due ${facts.date ?? 'soon'}${facts.changed ? `, moved from ${facts.previousDate}` : ''}.`;
        return { stop_reason: 'end_turn', parsed_output: { summary } };
      },
    },
  };
}

const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'desk-'));
const noSleep = async () => {};
const quiet = () => {};

test('robots rules: our group, then *, longest match wins', () => {
  const r = parseRobots('User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/\nDisallow: /Files/\nCrawl-delay: 10\nAllow: /Files/public\n');
  assert.equal(r.delay, 10);
  assert.ok(robotsAllows(r, '/en/News'));
  assert.ok(!robotsAllows(r, '/admin/x'));
  assert.ok(robotsAllows(r, '/Files/public/a'));
  const ours = parseRobots('User-agent: *\nDisallow:\n\nUser-agent: CardCrestNewsDesk\nDisallow: /');
  assert.ok(!robotsAllows(ours, '/feed'));
  assert.ok(robotsAllows(parseRobots(''), '/anything'));
});

test('feeds and link lists', () => {
  const items = parseFeed(RSS);
  assert.equal(items.length, 4);
  assert.equal(items[0].title, '"Prize Pack Series Ten" to Release in January, Full Set List Revealed!');
  assert.equal(items[0].snippet, 'The next Prize Pack arrives at stores next month.');
  const links = parseLinks(PRESS, 'https://press.pokemon.com/en/News', SOURCES[2].linkPattern);
  assert.equal(links.length, 1);
  assert.equal(links[0].link, 'https://press.pokemon.com/en/MEDIA-ALERT-Pokemon-Prize-Pack-Series-Ten-Arrives-January-29');
});

test('checks: copying, dates, same product', () => {
  assert.ok(copiesSource('Big news: Prize Pack Series Ten to Release in January, Full Set List', '"Prize Pack Series Ten" to Release in January, Full Set List Revealed!'));
  assert.ok(!copiesSource('Prize Pack Series Ten reaches stores in January.', '"Prize Pack Series Ten" to Release in January, Full Set List Revealed!'));
  assert.ok(dateInText('2027-01', 'to Release in January', '2026-12-21'));
  assert.ok(dateInText('2027-02-06', 'Elite Trainer Box Releasing February 6th', null));
  assert.ok(dateInText('2027-02-06', 'out on Feb. 6', null));
  assert.ok(!dateInText('2027-02-07', 'out on Feb. 6', null));
  assert.ok(!dateInText('2027-03-14', 'Revealed for March!', null), 'a day the story never gives is dropped');
  assert.ok(sameProduct('Prize Pack Series Ten', 'Pokémon TCG Prize Pack Series Ten'));
  assert.ok(!sameProduct('Mega Lucario Z ex Premium Collection', 'Mega Rayquaza ex Premium Tournament Collection'));
  assert.equal(plainSummary({ kind: 'drop', product: 'X Box', date: '2027-03' }), 'X Box is coming in March.');
});

test('cleanFacts drops guesses and empty stories', () => {
  const story = { title: 'Mega Lucario Z ex Premium Collection Revealed for March!', snippet: '', date: '2026-12-20T12:00:00Z' };
  assert.deepEqual(cleanFacts({ relevant: true, kind: 'drop', product: 'Mega Lucario Z ex Premium Collection', date: '2027-03-14', region: null }, story), { kind: 'drop', product: 'Mega Lucario Z ex Premium Collection', date: null, region: null });
  assert.equal(cleanFacts({ relevant: false, kind: 'news', product: 'x', date: null, region: null }, story), null);
  assert.equal(cleanFacts({ relevant: true, kind: 'news', product: 'Some deck', date: null, region: null }, story), null);
});

test('summaryOk rejects copies and wrong months', () => {
  const post = { date: '2027-01' };
  assert.ok(summaryOk('Prize Pack Series Ten reaches stores in January.', post, 'x'));
  assert.ok(!summaryOk('Prize Pack Series Ten reaches stores in March.', post, 'x'));
  assert.ok(summaryOk('Collectors may want to note it lands in January.', post, 'x'), '"may" as a word is fine');
  assert.ok(summaryOk('It moved from March to January.', post, 'x', '2027-03'));
});

test('dry run without a key: reads sources politely, sends and saves nothing', async () => {
  const dir = await tmp();
  const f = fakeFetch({ 'https://www.pokebeach.com/feed': RSS, 'https://icv2.com/rss': ICV2, 'https://press.pokemon.com/en/News': PRESS });
  const lines = [];
  const r = await runDesk({ dir, fetchImpl: f, client: null, now: NOW, sleep: noSleep, sources: SOURCES, log: (l) => lines.push(l) });
  assert.equal(r.dry, true);
  assert.ok(r.stories >= 4);
  assert.ok(f.calls.every((c) => c.ua.startsWith('CardCrestNewsDesk/')));
  assert.ok(lines.some((l) => /Old story/.test(l)) === false, 'first run skips stories older than a week');
  await assert.rejects(fs.readFile(path.join(dir, 'docs/feed.json')));
});

test('full run: one post per product, official date wins, own words only, second run adds nothing', async () => {
  const dir = await tmp();
  const pages = { 'https://www.pokebeach.com/feed': RSS, 'https://icv2.com/rss': ICV2, 'https://press.pokemon.com/en/News': PRESS };
  const claude = fakeClaude();
  const r = await runDesk({ dir, fetchImpl: fakeFetch(pages), client: claude, now: NOW, sleep: noSleep, sources: SOURCES, log: quiet });
  assert.equal(r.dry, false);
  const feed = JSON.parse(await fs.readFile(path.join(dir, 'docs/feed.json'), 'utf8'));
  const pps = feed.posts.filter((p) => p.product.includes('Prize Pack'));
  assert.equal(pps.length, 1, 'three sources, one post');
  assert.equal(pps[0].sources.length, 3);
  assert.equal(pps[0].date, '2027-01-29', 'the Pokémon date wins');
  const lucario = feed.posts.find((p) => p.product.includes('Lucario'));
  assert.equal(lucario.date, null, 'a day the story never gave is not published');
  assert.ok(!feed.posts.some((p) => /Crazy Deck|Magic/.test(p.product)));
  const text = JSON.stringify(feed);
  assert.ok(!text.includes('Full Set List Revealed'), 'no headline wording in the feed');
  assert.ok(!text.includes('pokebeach.com/2026/12/crazy'), 'irrelevant stories leave no trace');
  assert.ok((await fs.readFile(path.join(dir, 'REVIEW.md'), 'utf8')).includes('Prize Pack Series Ten'));

  const before = claude.calls.write;
  const r2 = await runDesk({ dir, fetchImpl: fakeFetch(pages), client: claude, now: NOW + 7200000, sleep: noSleep, sources: SOURCES, log: quiet });
  assert.equal(r2.stories, 0);
  assert.equal(claude.calls.write, before, 'nothing new means no Claude calls');
});

test('a post that copies the source falls back to our plain sentence', async () => {
  const dir = await tmp();
  const pages = { 'https://www.pokebeach.com/feed': RSS };
  await runDesk({ dir, fetchImpl: fakeFetch(pages), client: fakeClaude({ copy: true }), now: NOW, sleep: noSleep, sources: [SOURCES[0]], log: quiet });
  const feed = JSON.parse(await fs.readFile(path.join(dir, 'docs/feed.json'), 'utf8'));
  const pps = feed.posts.find((p) => p.product.includes('Prize Pack'));
  assert.equal(pps.summary, 'Prize Pack Series Ten is coming in January.');
});

test('a source whose robots.txt says no is skipped, and an error page skips only that source', async () => {
  const dir = await tmp();
  const pages = {
    'https://www.pokebeach.com/robots.txt': 'User-agent: *\nDisallow: /feed',
    'https://icv2.com/robots.txt': 500,
    'https://press.pokemon.com/en/News': PRESS,
  };
  const f = fakeFetch(pages);
  const lines = [];
  const r = await runDesk({ dir, fetchImpl: f, client: null, now: NOW, sleep: noSleep, sources: SOURCES, log: (l) => lines.push(l) });
  assert.ok(!f.calls.some((c) => c.url === 'https://www.pokebeach.com/feed'));
  assert.ok(!f.calls.some((c) => c.url === 'https://icv2.com/rss'));
  assert.ok(lines.some((l) => /PokéBeach: robots.txt doesn't allow/.test(l)));
  assert.equal(r.stories, 1);
});

test('a later date change updates the post and marks it changed', async () => {
  const dir = await tmp();
  const claude = fakeClaude();
  const one = `<rss><channel><item><title>Prize Pack Series Ten Arrives January 22</title><link>https://www.pokebeach.com/a</link><pubDate>Mon, 21 Dec 2026 10:00:00 +0000</pubDate></item></channel></rss>`;
  await runDesk({ dir, fetchImpl: fakeFetch({ 'https://www.pokebeach.com/feed': one }), client: claude, now: NOW, sleep: noSleep, sources: [SOURCES[0]], log: quiet });
  const press = { 'https://press.pokemon.com/en/News': PRESS, 'https://www.pokebeach.com/feed': one };
  await runDesk({ dir, fetchImpl: fakeFetch(press), client: claude, now: NOW + 7200000, sleep: noSleep, sources: [SOURCES[0], SOURCES[2]], log: quiet });
  const feed = JSON.parse(await fs.readFile(path.join(dir, 'docs/feed.json'), 'utf8'));
  const p = feed.posts.find((x) => x.product.includes('Prize Pack'));
  assert.equal(p.date, '2027-01-29');
  assert.equal(p.changed, true);
  assert.match(p.summary, /moved from Jan 22/);
});

test('a site that asks AI tools not to use its pages is skipped', () => {
  const r = parseRobots('User-agent: *\nContent-Signal: search=yes, ai-input=no, ai-train=no\nAllow: /\n');
  assert.ok(!robotsAllows(r, '/feed'));
  const ok = parseRobots('User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\n');
  assert.ok(robotsAllows(ok, '/feed'));
});
