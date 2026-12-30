import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { SKIP_SETS, bucketOf, buildRecipe, isSecret, packFile } from '../src/packs.mjs';

const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data', 'pack-cards');
const load = (id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));

test('secret rares are numbered past the official count', () => {
  assert.equal(isSecret('107', 105), true);
  assert.equal(isSecret('105', 105), false);
  assert.equal(isSecret('TG01', 172), false);
});

test('Jungle: 7 commons, 3 uncommons, a rare that is holo about 1 in 3', () => {
  const set = load('base2');
  const r = buildRecipe(set, set.cards);
  assert.equal(r.size, 11);
  assert.equal(r.slots.filter((s) => s.kind === 'common').length, 7);
  assert.equal(r.slots.filter((s) => s.kind === 'uncommon').length, 3);
  const rare = r.slots.at(-1);
  const holo = rare.opts.find(([b]) => b === 'Holo Rare')[1];
  assert.ok(Math.abs(holo - 1 / 3) < 0.01);
  assert.equal(r.buckets['Holo Rare'].length, 16);
});

test('Base Set has two energy cards', () => {
  const set = load('base1');
  const r = buildRecipe(set, set.cards);
  assert.equal(r.slots.filter((s) => s.kind === 'energy').length, 2);
  assert.equal(r.slots.filter((s) => s.kind === 'common').length, 5);
});

test('Scarlet & Violet sets put special illustration rares in the second reverse slot', () => {
  const set = load('sv08');
  const r = buildRecipe(set, set.cards);
  assert.equal(r.size, 10);
  const alt = r.slots.at(-2);
  const sir = alt.opts.find(([b]) => b === 'Special illustration rare')[1];
  assert.ok(Math.abs(sir - 1 / 86) < 1e-6);
});

test('every slot adds up to 1 and only names buckets that have cards', () => {
  for (const f of fs.readdirSync(dir)) {
    const set = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (SKIP_SETS.has(set.id)) continue;
    const pf = packFile(set, set.cards);
    if (!pf) continue;
    for (const s of pf.slots) {
      const sum = s.opts.reduce((a, [, p]) => a + p, 0);
      assert.ok(Math.abs(sum - 1) < 1e-6, `${set.id} slot sums to ${sum}`);
      for (const [b] of s.opts) assert.ok(pf.buckets[b]?.length > 0, `${set.id} slot names empty bucket ${b}`);
    }
  }
});

test('ex cards and gold stars get their own buckets in the EX era', () => {
  const set = { id: 'ex13', serie: 'ex', cardCount: { official: 110 } };
  assert.equal(bucketOf({ name: 'Mewtwo Star', rarity: 'Rare', localId: '103', variants: { holo: true } }, set, 'ex'), 'Gold Star');
  assert.equal(bucketOf({ name: 'Mew', rarity: 'Rare', localId: '111', variants: { holo: true } }, set, 'ex'), 'Secret Rare');
  assert.equal(bucketOf({ name: 'Gyarados ex', rarity: 'Rare', localId: '98', variants: { holo: true } }, set, 'ex'), 'Pokémon ex');
});

test('pack sizes match the real product, code cards aside', () => {
  const size = (id) => packFile(load(id), load(id).cards, load('sm1').cards.filter((c) => c.category === 'Energy' && c.rarity === 'Common' && c.image)).size;
  assert.equal(size('base1'), 11); // 2 energy, 5 commons, 3 uncommons, 1 rare
  assert.equal(size('base2'), 11);
  assert.equal(size('neo1'), 11);
  assert.equal(size('ecard1'), 9);
  assert.equal(size('ex1'), 9);
  assert.equal(size('dp1'), 10);
  assert.equal(size('xy1'), 10);
  assert.equal(size('sm1'), 11); // 10 cards plus a basic Energy
  assert.equal(size('swsh7'), 11);
  assert.equal(size('sv03.5'), 11);
  assert.equal(size('me01'), 11);
  assert.equal(size('cel25'), 4);
  assert.equal(size('30th'), 6); // 5 foil cards (one Pikachu) plus a foil Energy
  const p30 = packFile(load('30th'), load('30th').cards);
  assert.ok(p30.slots.some((s) => s.opts.length === 1 && s.opts[0][0] === 'Pikachu Rare'));
  const sv = packFile(load('sv08'), load('sv08').cards);
  assert.equal(sv.slots[0].kind, 'energy');
});

test('only Base Set and Base Set 2 have 2 energy slots; other Wizards sets mix energies into the commons', () => {
  const gym = buildRecipe(load('gym1'), load('gym1').cards);
  assert.equal(gym.slots.filter((s) => s.kind === 'energy').length, 0);
  assert.equal(gym.slots.filter((s) => s.kind === 'common').length, 7);
  assert.equal(gym.size, 11);
  const neo = buildRecipe(load('neo1'), load('neo1').cards);
  assert.equal(neo.slots.filter((s) => s.kind === 'energy').length, 0);
  const b2 = buildRecipe(load('base4'), load('base4').cards);
  assert.equal(b2.slots.filter((s) => s.kind === 'energy').length, 2);
});
