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
  // Left out after the first test runs on Dec 22, 2026:
  // - PokéBeach turned the job away (HTTP 403). Only with their permission.
  // - Pokémon's news feed (pokemon.com/us/pokemon-news/rss) and press list (press.pokemon.com/en/releases)
  //   both answered "not found" (HTTP 404) from GitHub. Add them back once a working address is known.
];
