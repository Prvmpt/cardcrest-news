// Tests for the Discover lists, with fake TCGdex and PokeInvest answers (no network, no key used).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { SETTINGS, buildLists, candidates, gemCap, planChecks, recentSets, runMarket, summarizeCard, tcgplayerOf } from '../src/market.mjs';

const NOW = Date.parse('2026-12-22T12:00:00Z');

test('recent printed sets only, newest first', () => {
  const sets = [{ id: 'swsh1' }, { id: 'sv01' }, { id: 'A3b' }, { id: 'me06' }];
  const details = { swsh1: { releaseDate: '2020-02-07' }, sv01: { releaseDate: '2024-03-22' }, A3b: { releaseDate: '2026-01-01' }, me06: { releaseDate: '2026-11-06' } };
  assert.deepEqual(recentSets(sets, details, NOW).map((s) => s.id), ['me06', 'sv01']);
});

test('TCGplayer id and price from the main printing', () => {
  assert.deepEqual(tcgplayerOf({ pricing: { tcgplayer: { unit: 'USD', holofoil: { productId: 517045, marketPrice: 299.39 } } } }), { productId: 517045, price: 299.39 });
  assert.equal(tcgplayerOf({}), null);
});

const poolCards = [
  ...Array.from({ length: 5 }, (_, i) => ({ id: `big${i}`, productId: i + 1, price: 100 + i, releaseDate: '2025-01-01', rarity: 'Special illustration rare' })),
  { id: 'gemOld', productId: 50, price: 10, releaseDate: '2024-01-01', rarity: 'Illustration rare' },
  { id: 'gemNew', productId: 51, price: 12, releaseDate: '2026-06-01', rarity: 'Illustration rare' },
  { id: 'tooCheap', productId: 52, price: 1, releaseDate: '2024-01-01', rarity: 'Illustration rare' },
  { id: 'noId', productId: null, price: 80, releaseDate: '2024-01-01', rarity: 'Hyper rare' },
];

test('candidates: valuable rare cards plus gem candidates, older sets first', () => {
  const { big, gems } = candidates(poolCards);
  assert.deepEqual(big.map((c) => c.id), ['big4', 'big3', 'big2', 'big1', 'big0']);
  assert.deepEqual(gems.map((c) => c.id), ['gemOld', 'gemNew']);
});

test('planChecks: listed cards first at one call, then new cards, never past the budget', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const saved = { forms: { Raw: { price: 1 } }, peaks: {} };
  const state = { listed: ['gemNew', 'big0', 'big1'], cards: { big0: { ...saved, checked: '2026-12-15T00:00:00Z', historyChecked: true }, gemNew: { ...saved, checked: '2026-12-15T00:00:00Z' }, big1: { checked: '2026-12-15T00:00:00Z', peak: 90 }, big4: { ...saved, checked: '2026-12-20T00:00:00Z' } } };
  const { plan, calls } = planChecks(poolCards, state, now);
  assert.deepEqual(plan.slice(0, 3).map((p) => [p.card.id, p.history]), [['gemNew', false], ['big0', false], ['big1', true]], 'a listed card saved before graded highs gets its history once');
  assert.ok(!plan.some((p) => p.card.id === 'big4'), 'a card checked last week waits its turn');
  assert.ok(plan.some((p) => p.card.id === 'big3' && p.history));
  assert.equal(calls, plan.reduce((n, p) => n + (p.history ? 2 : 1), 0));
  const many = Array.from({ length: 400 }, (_, i) => ({ id: `c${i}`, productId: i + 1, price: 20 + i, releaseDate: '2025-01-01', rarity: 'Special illustration rare' }));
  const big = planChecks(many, { listed: [], cards: {} }, now);
  assert.ok(big.calls <= SETTINGS.callsPerRun);
  assert.ok(5 * SETTINGS.callsPerRun <= 1000, 'five Mondays fit the free key');
});

const card = { id: 'sv03.5-199', name: 'Charizard ex', number: '199', set: '151', rarity: 'Special illustration rare', image: 'https://assets.tcgdex.net/en/sv/sv03.5/199', price: 300 };
const prices = {
  page_url: 'https://www.pokeinvest.io/card/pi_1',
  ungraded: { median_usd: 120, sales: 40 },
  graded: [{ grader: 'PSA', grade: '10', median_usd: 900 }, { grader: 'PSA', grade: '9', median_usd: 300 }],
  population: { psa_10: 300, psa_total: 1000 },
};
const history = { grades: { RAW: [{ date: '2025-03-01', price_usd: 400, sales: 12 }, { date: '2025-06-01', price_usd: 900, sales: 1 }, { date: '2026-12-01', price_usd: 120, sales: 30 }, { date: '2023-01-01', price_usd: 2000, sales: 9 }] } };

test('summarizeCard: peak from well-sold points in the last 2 years only', () => {
  const s = summarizeCard(card, prices, history, NOW);
  assert.equal(s.raw, 120);
  assert.equal(s.psa10, 900);
  assert.equal(s.gemRate, 30);
  assert.equal(s.peak, 400, 'a single sale and a point older than 2 years are ignored');
  assert.equal(s.peakDate, '2025-03-01');
  assert.equal(s.link, 'https://www.pokeinvest.io/card/pi_1');
});

test('the three lists', () => {
  const base = { name: 'x', set: 's', number: '1', rarity: 'Illustration rare', image: null, link: null, sales: 10 };
  const cards = [
    { ...base, id: 'cooled', raw: 120, peak: 400, psa10: null, psa10Pop: null, psaTotal: null, gemRate: null },
    { ...base, id: 'notCooled', raw: 300, peak: 400, psa10: null, psa10Pop: null, psaTotal: null, gemRate: null },
    { ...base, id: 'grade', raw: 20, psa10: 150, psa10Pop: 120, psaTotal: 300, gemRate: 40, peak: null },
    { ...base, id: 'hardTen', raw: 20, psa10: 300, psa10Pop: 10, psaTotal: 400, gemRate: 3, peak: null },
    { ...base, id: 'gem', raw: 9, psa10: null, psa10Pop: 5, psaTotal: 40, gemRate: 13, peak: null },
  ];
  const l = buildLists(cards);
  assert.deepEqual(l.cooled.map((c) => c.id), ['cooled']);
  assert.equal(l.cooled[0].downPct, 70);
  assert.deepEqual(l.grade.map((c) => c.id), ['grade'], 'a card that rarely gets a 10 is left out');
  assert.equal(l.grade[0].gap, 105);
  assert.deepEqual(l.gems.map((c) => c.id), ['gem', 'grade', 'hardTen']);
  assert.ok(l.gems.every((c) => c.form === 'Raw' && c.key === `${c.id}|Raw`));
  const pricey = buildLists([
    { ...base, id: 'sir180', rarity: 'Special illustration rare', raw: 180, psaTotal: 90, psa10: null, psa10Pop: 20, gemRate: 22, peak: null },
    { ...base, id: 'ir80', rarity: 'Illustration rare', raw: 80, psaTotal: 50, psa10: null, psa10Pop: 10, gemRate: 20, peak: null },
    { ...base, id: 'hyper290', rarity: 'Mega Hyper Rare', raw: 290, psaTotal: 120, psa10: null, psa10Pop: 30, gemRate: 25, peak: null },
    { ...base, id: 'hyper350', rarity: 'Hyper rare', raw: 350, psaTotal: 10, psa10: null, psa10Pop: 2, gemRate: 20, peak: null },
  ]);
  assert.deepEqual(pricey.gems.map((c) => c.id), ['sir180', 'hyper290'], 'the price limit rises with rarity');
});

test('gem price limits by rarity', () => {
  assert.equal(gemCap('Illustration rare'), 50);
  assert.equal(gemCap('Special illustration rare'), 200);
  assert.equal(gemCap('Mega Hyper Rare'), 300);
  assert.equal(gemCap('Secret Rare'), 300);
  assert.equal(gemCap('Double rare'), 0);
});

function fakeFetch() {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, key: opts?.headers?.['X-API-Key'] });
    if (url.includes('pokeinvest')) {
      if (url.includes('/prices/')) return Response.json({ ...prices, page_url: 'https://www.pokeinvest.io/card/x' });
      return Response.json(history);
    }
    return new Response('no', { status: 404 });
  };
  f.calls = calls;
  return f;
}

test('without a key: builds the list, calls nothing paid, saves nothing', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mk-'));
  const f = fakeFetch();
  const r = await runMarket({ dir, fetchImpl: f, key: '', now: NOW, log: () => {}, pause: 0, catalog: [{ ...card, productId: 1, releaseDate: '2023-09-22' }] });
  assert.equal(r.dry, true);
  assert.equal(f.calls.length, 0);
  await assert.rejects(fs.readFile(path.join(dir, 'docs/market.json')));
});

test('with a key: reads PokeInvest with the key header and saves the lists with the credit', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mk-'));
  const f = fakeFetch();
  const catalog = Array.from({ length: 25 }, (_, i) => ({ ...card, id: `c${i}`, productId: 1000 + i, price: 50 + i, releaseDate: '2024-01-01' }));
  const r = await runMarket({ dir, fetchImpl: f, key: 'test-key', now: NOW, log: () => {}, pause: 0, catalog });
  assert.equal(r.saved, true);
  assert.ok(f.calls.every((c) => c.key === 'test-key'));
  const m = JSON.parse(await fs.readFile(path.join(dir, 'docs/market.json'), 'utf8'));
  assert.equal(m.credit.name, 'PokeInvest');
  assert.equal(m.lists.cooled.length, 25);
  assert.ok(!JSON.stringify(m).includes('test-key'));
  assert.ok(!('checked' in m.lists.cooled[0]));
});

test('next week: listed cards are checked again with one call each, stay while they fit, and leave when they stop', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'mk-'));
  const catalog = Array.from({ length: 25 }, (_, i) => ({ ...card, id: `c${i}`, productId: 1000 + i, price: 50 + i, releaseDate: '2024-01-01' }));
  await runMarket({ dir, fetchImpl: fakeFetch(), key: 'k', now: NOW, log: () => {}, pause: 0, catalog });
  // A week later c0 has recovered to $390, so it no longer counts as cooled off.
  const calls = [];
  const f = async (url) => {
    calls.push(url);
    if (url.includes('/prices/1000')) return Response.json({ ...prices, ungraded: { median_usd: 390, sales: 40 } });
    if (url.includes('/prices/')) return Response.json(prices);
    return Response.json(history);
  };
  await runMarket({ dir, fetchImpl: f, key: 'k', now: NOW + 7 * 86400000, log: () => {}, pause: 0, catalog });
  assert.ok(!calls.some((u) => u.includes('price-history')), 'saved price history is reused for listed cards');
  const m = JSON.parse(await fs.readFile(path.join(dir, 'docs/market.json'), 'utf8'));
  const ids = m.lists.cooled.map((c) => c.id);
  assert.ok(!ids.includes('c0'));
  assert.equal(ids.length, 24, 'the other cards still fit and stay');
});

test('graded copies: summarized per grade, with each grade\'s own high', () => {
  const p = { ...prices, graded: [{ grader: 'PSA', grade: '10', median_usd: 900, sales: 20 }, { grader: 'CGC', grade: 9.5, median_usd: 140, sales: 3 }] };
  const h = { grades: { RAW: history.grades.RAW, 'PSA 10': [{ date: '2025-05-01', price_usd: 2400, sales: 4 }, { date: '2026-12-01', price_usd: 900, sales: 20 }] } };
  const s = summarizeCard(card, p, h, NOW);
  assert.deepEqual(Object.keys(s.forms), ['Raw', 'PSA 10', 'CGC 9.5']);
  assert.equal(s.forms['CGC 9.5'].price, 140);
  assert.deepEqual(s.peaks['PSA 10'], { price: 2400, date: '2025-05-01' });
  assert.equal(s.peak, 400);
  // A one-call recheck keeps last time's highs.
  const again = summarizeCard(card, p, null, NOW, s);
  assert.deepEqual(again.peaks, s.peaks);
});

test('graded copies show up on every list', () => {
  const base = { name: 'x', set: 's', number: '1', image: null, link: null, sales: 10 };
  const cards = [
    // Raw held up, but PSA 10s fell from $2,400 to $900.
    { ...base, id: 'tenFell', rarity: 'Special illustration rare', raw: 380, psa10: 900, psa10Pop: 3000, psaTotal: 9000, gemRate: 33, forms: { Raw: { price: 380 }, 'PSA 10': { price: 900 } }, peaks: { Raw: { price: 400, date: '2025-03-01' }, 'PSA 10': { price: 2400, date: '2025-05-01' } } },
    // Few PSA 10s exist and one costs $45: a graded gem. A CGC 10 that rarely sells is one too.
    { ...base, id: 'tenGem', rarity: 'Illustration rare', raw: 60, psa10: 45, psa10Pop: 30, psaTotal: 200, gemRate: 15, forms: { Raw: { price: 60 }, 'PSA 10': { price: 45 }, 'CGC 10': { price: 40, sales: 2 } }, peaks: {} },
    { ...base, id: 'toGrade', rarity: 'Illustration rare', raw: 30, psa10: 120, psa10Pop: 400, psaTotal: 1200, gemRate: 33, forms: { Raw: { price: 30 }, 'PSA 10': { price: 120 } }, peaks: {} },
  ];
  const l = buildLists(cards);
  assert.deepEqual(l.cooled.map((c) => [c.id, c.form, c.downPct]), [['tenFell', 'PSA 10', 63]]);
  assert.deepEqual(l.gems.map((c) => [c.id, c.form]), [['tenGem', 'PSA 10'], ['tenGem', 'CGC 10']]);
  assert.deepEqual(l.grade.map((c) => [c.id, c.form, c.gap]), [['toGrade', 'Raw', 65]]);
  assert.ok(!('forms' in l.cooled[0]) && !('peaks' in l.cooled[0]));
});
