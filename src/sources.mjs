// The sources the news desk reads. A source is added here only after its robots.txt and terms were
// checked (see README "Sources"). Each one is read once per run, politely, and only facts are kept.

/**
 * @typedef {{
 *   id: string, name: string, type: 'rss' | 'links', urls: string[],
 *   keep?: RegExp, linkPattern?: RegExp, official?: boolean, home: string
 * }} Source
 */

/** @type {Source[]} */
export const SOURCES = [
  {
    // The official Pokémon news feed. robots.txt couldn't be read from outside GitHub on Dec 22, 2026,
    // so every run checks it first and skips the feed if robots.txt can't be read or says no.
    // Covers games and anime too, so only card stories are kept.
    id: 'pokemon-news',
    name: 'Pokémon',
    type: 'rss',
    urls: ['https://www.pokemon.com/us/pokemon-news/rss'],
    keep: /trading card|\btcg\b|\bcards?\b|expansion|prerelease|championship/i,
    official: true,
    home: 'https://www.pokemon.com',
  },
  {
    // robots.txt (checked Dec 22, 2026): news pages allowed, 10 seconds between requests. Its media
    // terms keep its own text and pictures to non-commercial use, so we take facts only. There is no
    // feed, so we read the links on its press release list.
    id: 'pokemon-press',
    name: 'Pokémon press',
    type: 'links',
    urls: ['https://press.pokemon.com/en/releases'],
    linkPattern: /^https:\/\/press\.pokemon\.com\/en\/(?:releases\/)?(?!releases$|News$)[A-Za-z0-9][A-Za-z0-9-]{8,}$/,
    official: true,
    home: 'https://press.pokemon.com',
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
  // PokéBeach is left out: its site turned the job away (HTTP 403) on its first run, Dec 22, 2026.
];
