// Tests for drawing alerts: which drawings are listed, and what the app is allowed to link to.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { buildDrawings, cleanDrawing, closedBy, entryUrl, mergeDrawings, retailerOf } from '../src/drawings.mjs';
import { drawingFacts } from '../src/run.mjs';

const NOW = Date.parse('2026-12-28T21:00:00Z');

test('only stores on the list, and Enter only opens that store’s own site', () => {
  assert.equal(retailerOf('Walmart'), 'walmart');
  assert.equal(retailerOf('Pokémon Center'), 'pokemoncenter');
  assert.equal(retailerOf('Some Card Shop'), null);
  assert.equal(entryUrl('walmart', 'https://www.walmart.com/shop/collectibles/draw?x=1'), 'https://www.walmart.com/shop/collectibles/draw?x=1');
  assert.equal(entryUrl('walmart', 'https://walmart.com.evil.example/draw'), 'https://www.walmart.com/shop/collectibles/draw');
  assert.equal(entryUrl('walmart', 'http://www.walmart.com/draw'), 'https://www.walmart.com/shop/collectibles/draw');
  assert.equal(entryUrl('gamestop', undefined), 'https://www.gamestop.com/');
});

test('a drawing shows until it closes', () => {
  assert.equal(closedBy('2026-12-28', NOW), false, 'a bare date stays open through that day in New York');
  assert.equal(closedBy('2026-12-27', NOW), true);
  assert.equal(closedBy('2026-12-28T15:00-05:00', NOW), true);
  assert.equal(cleanDrawing({ retailer: 'Walmart', product: 'Ascended Heroes ETB', closes: '2026-12-20' }, NOW), null);
  const d = cleanDrawing({ retailer: 'Walmart', product: '"Ascended Heroes" ETB', opens: '2026-12-28T18:00-08:00', closes: '2026-12-30T18:00-08:00' }, NOW);
  assert.deepEqual([d.retailer, d.product, d.url, d.region], ['Walmart', 'Ascended Heroes ETB', 'https://www.walmart.com/shop/collectibles/draw', 'US']);
  assert.equal(cleanDrawing({ retailer: 'Walmart', product: 'X', closes: 'next week' }, NOW), null, 'no made-up dates');
});

test('hand-added drawings win, the rest merge, soonest to close first', () => {
  const list = mergeDrawings(
    [{ retailer: 'GameStop', product: 'Mega Evolution Power Pack sweepstakes', closes: '2027-01-10', url: 'https://www.gamestop.com/powerpack2026' }],
    [
      { retailer: 'Walmart', product: 'Prismatic Evolutions Elite Trainer Box', closes: '2027-01-02' },
      { retailer: 'Walmart', product: 'Prismatic Evolutions Elite Trainer Box drawing', closes: '2027-01-03' },
      { retailer: 'GameStop', product: 'Mega Evolution Power Pack', closes: '2027-01-12' },
    ],
    NOW,
  );
  assert.deepEqual(list.map((d) => [d.retailer, d.closes]), [['Walmart', '2027-01-02'], ['GameStop', '2027-01-10']]);
  assert.equal(list[1].url, 'https://www.gamestop.com/powerpack2026');
});

test('drawings found in the news need the store and the closing date from the story itself', () => {
  const story = { source: 'ICv2', link: 'https://icv2.com/x', title: 'Walmart opens Pokémon drawing', snippet: 'Entries close January 3 for the Ascended Heroes Elite Trainer Box.', date: '2026-12-28T12:00:00Z' };
  const f = { relevant: true, kind: 'drawing', product: 'Ascended Heroes Elite Trainer Box', retailer: 'Walmart', opens: null, closes: '2027-01-03', region: null };
  assert.deepEqual(drawingFacts(f, story), { retailer: 'Walmart', product: 'Ascended Heroes Elite Trainer Box', opens: null, closes: '2027-01-03', story: { name: 'ICv2', link: 'https://icv2.com/x' } });
  assert.equal(drawingFacts({ ...f, closes: '2027-01-09' }, story), null, 'a date the story never gives');
  assert.equal(drawingFacts({ ...f, retailer: 'A local shop' }, story), null);
  assert.equal(drawingFacts({ ...f, region: 'Japan' }, story), null);
});

test('builds docs/drawings.json from both lists', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dr-'));
  await fs.mkdir(path.join(dir, 'data'));
  await fs.writeFile(path.join(dir, 'data/drawings-manual.json'), JSON.stringify([{ retailer: 'Walmart', product: 'Test ETB', closes: '2027-01-05' }]));
  await fs.writeFile(path.join(dir, 'data/drawings-found.json'), JSON.stringify([{ retailer: 'Target', product: 'Old', closes: '2026-10-01' }]));
  const out = await buildDrawings({ dir, now: NOW, log: () => {} });
  assert.equal(out.drawings.length, 1);
  const saved = JSON.parse(await fs.readFile(path.join(dir, 'docs/drawings.json'), 'utf8'));
  assert.equal(saved.version, 1);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir, 'data/drawings-found.json'), 'utf8')), [], 'found drawings long closed are forgotten');
});
