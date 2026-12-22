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
    // The official Pokémon press room on GamesPress. robots.txt (checked Dec 22, 2026) allows press
    // pages and asks for 10 seconds between requests. Its media terms keep the press text and pictures
    // to non-commercial use, so we take facts only and link back. There is no feed, so we read the
    // links on its press release list.
    id: 'pokemon-press',
    name: 'Pokémon press room',
    type: 'links',
    urls: ['https://pokemon.gamespress.com/News'],
    linkPattern: /^https:\/\/pokemon\.gamespress\.com\/(?!News$|Media-Usage-Guidelines|Files|User|Login|Register|Search|Contact)[-A-Za-z0-9]{12,}$/,
    keep: TCG,
    official: true,
    home: 'https://pokemon.gamespress.com',
  },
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
  // Game news sites with a Pokémon TCG tag feed. Being tried on Dec 22, 2026; kept only if they work.
  { id: 'mynintendonews', name: 'My Nintendo News', type: 'rss', urls: ['https://mynintendonews.com/tag/pokemon-tcg/feed/'], home: 'https://mynintendonews.com' },
  { id: 'nintendo-insider', name: 'Nintendo Insider', type: 'rss', urls: ['https://www.nintendo-insider.com/tag/pokemon-trading-card-game/feed/'], home: 'https://www.nintendo-insider.com' },
  { id: 'cgmagazine', name: 'CGMagazine', type: 'rss', urls: ['https://www.cgmagonline.com/tag/pokemon-tcg/feed/'], home: 'https://www.cgmagonline.com' },
  { id: 'godisageek', name: 'God is a Geek', type: 'rss', urls: ['https://godisageek.com/tag/pokemon-tcg/feed/'], home: 'https://godisageek.com' },
  { id: 'starcitygames', name: 'Star City Games', type: 'rss', urls: ['https://articles.starcitygames.com/feed/'], keep: /pok[eé]mon/i, home: 'https://articles.starcitygames.com' },
  // Left out after test runs on Dec 22, 2026:
  // - PokéBeach turned the job away (HTTP 403). Only with their permission.
  // - Pokémon.com's news feed and press.pokemon.com's list answered "not found" (HTTP 404) from GitHub.
  // - Store sites are never read.
];
