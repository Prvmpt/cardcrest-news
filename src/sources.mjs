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
    // robots.txt (checked Dec 22, 2026): all paths allowed; asks AI tools to use its pages for
    // reference only and not for training. We send Claude the headline and the feed's short
    // summary only, keep facts, and link every post back to the story.
    id: 'pokebeach',
    name: 'PokéBeach',
    type: 'rss',
    urls: ['https://www.pokebeach.com/feed', 'https://www.pokebeach.com/rss'],
    home: 'https://www.pokebeach.com',
  },
  {
    // robots.txt (checked Dec 22, 2026): all paths but /admin/ allowed; same reference-only signal.
    // Covers every game, so only stories that name Pokémon are kept.
    id: 'icv2',
    name: 'ICv2',
    type: 'rss',
    urls: ['https://icv2.com/rss'],
    keep: /pok[eé]mon/i,
    home: 'https://icv2.com',
  },
  {
    // robots.txt (checked Dec 22, 2026): news pages allowed, 10 seconds between requests. Its media
    // terms keep its own text and pictures to non-commercial use, so we take facts only. There is no
    // feed, so we read the links on its press release list.
    id: 'pokemon-press',
    name: 'Pokémon',
    type: 'links',
    urls: ['https://press.pokemon.com/en/News'],
    linkPattern: /^https:\/\/press\.pokemon\.com\/en\/(?!News\b)[A-Za-z0-9][A-Za-z0-9-]{8,}$/,
    official: true,
    home: 'https://press.pokemon.com',
  },
  // Pokémon.com news is left out: its robots.txt couldn't be read on Dec 22, 2026.
];
