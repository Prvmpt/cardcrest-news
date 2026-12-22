// The sources the news desk reads. A source is added here only after its robots.txt and terms were
// checked (see README "Sources"). Each one is read once per run, politely, and only facts are kept.

/**
 * @typedef {{
 *   id: string, name: string, type: 'rss' | 'links', urls: string[],
 *   keep?: RegExp, linkPattern?: RegExp, official?: boolean, home: string
 * }} Source
 */

/** @type {Source[]} */
// Every run reads each site's robots.txt first and skips the site if it says no, if it asks AI tools
// not to use its pages (content signal ai-input=no), or if robots.txt can't be read.
const TCG = /trading card|\btcg\b|\bcards?\b|expansion|booster|elite trainer|premium collection|\bbox\b|\btins?\b|prerelease|championship|play! pok/i;

export const SOURCES = [
  {
    // robots.txt (checked Dec 22, 2026): all paths but /admin/ allowed; asks AI tools to use pages for
    // reference only, not for training. We send Claude the headline and the feed's short summary only,
    // keep facts, and link every post back. Covers every game, so only Pokémon stories are kept.
    id: 'icv2',
    name: 'ICv2',
    type: 'rss',
    urls: ['https://icv2.com/rss'],
    keep: /pok[eé]mon/i,
    home: 'https://icv2.com',
  },
  {
    // Pokémon news site with a public news feed. robots.txt (checked Dec 22, 2026) allows everything.
    // Its rules ask that its content isn't reposted, so only facts in our own words, with a link back.
    id: 'pocketmonsters',
    name: 'PocketMonsters.net',
    type: 'rss',
    urls: ['https://pocketmonsters.net/rss'],
    keep: TCG,
    home: 'https://pocketmonsters.net',
  },
  {
    // Pokémon TCG tag feed. robots.txt allows it (checked by each run); the site lists no terms of use.
    id: 'mynintendonews',
    name: 'My Nintendo News',
    type: 'rss',
    urls: ['https://mynintendonews.com/tag/pokemon-tcg/feed/'],
    home: 'https://mynintendonews.com',
  },
  {
    // Pokémon TCG tag feed. robots.txt allows it (checked by each run); its pages state no terms on
    // automated reading or reuse beyond copyright, so facts only, in our own words, with a link back.
    id: 'nintendo-insider',
    name: 'Nintendo Insider',
    type: 'rss',
    urls: ['https://www.nintendo-insider.com/tag/pokemon-trading-card-game/feed/'],
    home: 'https://www.nintendo-insider.com',
  },
  // Left out after test runs on Dec 22, 2026:
  // - PokéBeach turned the job away (HTTP 403). Only with their permission.
  // - Pokémon.com's news feed, press.pokemon.com's list and the Pokémon press room on GamesPress
  //   answered "not found" (HTTP 404) from GitHub.
  // - CGMagazine: its terms forbid automated reading without written permission.
  // - God is a Geek: its robots.txt doesn't allow its feed.
  // - Star City Games: its feed had no Pokémon stories.
  // - Store sites are never read.
];
