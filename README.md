# Foilz news desk

Three jobs live here: the news desk (every 2 hours), the Discover lists (every Monday) and the pack recipes for free pack rips (every Tuesday, `src/packs.mjs`, files in `docs/packs/`).

Foilz's own card news. Every 2 hours a GitHub job reads a few approved public sources, Claude
sorts the new stories into facts and writes a short post in Foilz's own words, and the job
publishes one feed file that the app reads: `docs/feed.json`, served by GitHub Pages.

Plan and costs: the Claude Doc "Foilz: our own news".

## How a run works

1. **Collect** (`src/run.mjs`, `src/feeds.mjs`): reads each source once, with an honest name and
   robots.txt respected (`src/web.mjs`). On a source's first run, stories older than 7 days are only
   marked as seen.
2. **Sort** (`src/claude.mjs`): Claude gets the headline and short snippet and returns facts:
   kind, product name, date, country. At most 40 new stories per run.
3. **Check** (`src/checks.mjs`): a date is kept only when the story's own text states it.
4. **Match**: the same product from several sources becomes one post with every link. A Pokémon
   date wins over others; a later date change updates the post and marks it changed.
5. **Write**: Claude writes one or two sentences from the facts only (it never sees the source's
   wording). Code rejects a post that repeats 8 or more words in a row from the source or names
   the wrong month, asks once more, then falls back to a plain sentence made by code.
6. **Publish**: `data/posts.json` (all posts), `docs/feed.json` (what the app reads), `REVIEW.md`
   (the latest 40 posts, readable on GitHub).

Without `ANTHROPIC_API_KEY` a run only lists what it found. It sends nothing to Claude and
saves nothing.

## Sources

| Source | Read from | Checked Dec 22, 2026 |
| --- | --- | --- |
| ICv2 | RSS feed, Pokémon stories only | robots.txt allows it; asks AI tools to use pages for reference only, not training. Its terms bar republishing its articles, so we keep facts only, in our own words, and link back. |
| PocketMonsters.net | news RSS feed, card stories only | robots.txt allows everything. Its rules bar reposting its content, so facts only, in our own words, with a link back. |
| My Nintendo News | Pokémon TCG tag feed | robots.txt allows it; no terms of use listed. |
| Nintendo Insider | Pokémon TCG tag feed | robots.txt allows it; no terms on automated reading or reuse. |

Every run reads each site's robots.txt first and skips the site if it says no, if it asks AI tools not to use its pages (`ai-input=no`), or if robots.txt can't be read.

Tried and left out: PokéBeach (turned the job away), Pokémon.com news, press.pokemon.com and the Pokémon press room on GamesPress ("not found" from GitHub), CGMagazine (terms forbid automated reading), God is a Geek (robots.txt says no), Star City Games (no Pokémon stories). No store pages are ever read.

## Settings

- Secret `ANTHROPIC_API_KEY`: the Anthropic API key. Never put it in code or chat.
- Optional variables `SORT_MODEL` and `WRITE_MODEL` (Settings > Secrets and variables > Actions >
  Variables). Both default to `claude-haiku-5-5`. `claude-sonnet-5-6` writes richer posts for about
  $4 a month instead of about $0.35.

## Run it on a computer

```
npm ci
npm test          # fake sources and a fake Claude, no network, no cost
npm run desk      # real sources; spends only if ANTHROPIC_API_KEY is set
```

## Discover lists

`src/market.mjs`, run by `.github/workflows/market.yml` every Monday, writes `docs/market.json` with
three lists for the app's Discover tab:

- **Cooled off:** cards whose raw price peaked at $50 or more in the last 2 years and now sell for
  half that or less.
- **Good to grade:** cards up to $60 raw with fewer than 500 PSA 10s, a PSA 10 rate of at least 20%,
  and a PSA 10 price of at least twice raw plus about $25 for grading.
- **Hidden gems:** rare cards with 300 or fewer PSA-graded copies, priced from $3 up to a limit that
  rises with rarity: $50 for illustration rares, $200 for special illustration rares, $300 for hyper,
  secret and gold cards.

Cards: rare cards (illustration, hyper and secret rarities) from printed sets of the last 3 years,
from TCGdex. Each Monday uses at most 195 PokeInvest calls, so five Mondays fit the free key's 1,000
a month:

1. Every card already on a list is checked again (1 call; its saved high price is reused). It stays
   while it still fits and leaves when it doesn't.
2. The rest of the budget checks cards not checked in the last 4 weeks: the most valuable first (2
   calls, with price history), then Hidden gems candidates (1 call).
3. Every card's last numbers are kept in `data/market-cards.json`, and the lists use all cards
   checked in the last 5 weeks.

Prices and PSA counts come from PokeInvest and need the `POKEINVEST_KEY` secret. The app must show
"Prices by PokeInvest" with a link wherever these numbers appear.

## Drawing alerts

`npm run drawings` (part of the news job) writes `docs/drawings.json`: open store drawings for Pokémon cards, from two lists.

- `data/drawings-manual.json`: drawings added by hand. Each entry: `retailer` (Walmart, GameStop, Target, Best Buy or Pokémon Center), `product`, `closes` (`YYYY-MM-DD`, or a time like `2027-01-03T18:00-08:00`), and optionally `opens` and `url` (only an https address on that store's own site is used).
- `data/drawings-found.json`: drawings the news desk found in its stories, kept only when the story itself names the store and the closing date.

Store sites are never read. Foilz never enters a drawing for anyone; the app's Enter button opens the store's own page.
