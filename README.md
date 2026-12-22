# CardCrest news desk

CardCrest's own card news. Every 2 hours a GitHub job reads a few approved public sources, Claude
sorts the new stories into facts and writes a short post in CardCrest's own words, and the job
publishes one feed file that the app reads: `docs/feed.json`, served by GitHub Pages.

Plan and costs: the Claude Doc "CardCrest: our own news".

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
| Pokémon | official news RSS feed, card stories only | robots.txt couldn't be read from outside GitHub, so each run checks it and skips the feed unless it allows us. |
| Pokémon press site | links on its press release list | robots.txt allows news pages, asks for 10 seconds between requests. Its media terms keep its text and pictures to non-commercial use, so we keep facts only. |
| ICv2 | RSS feed, Pokémon stories only | robots.txt allows all but `/admin/`; asks AI tools to use pages for reference only, not training. We send Claude the headline and feed summary only and link back. |

PokéBeach is not used: its site turned the job away on the first run. No store pages are ever read.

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
