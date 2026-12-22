// One-off check of the data shapes the market lists need. Spends nothing (no keys used).
const UA = { 'User-Agent': 'CardCrestNewsDesk/1.0 (collector app; probe)' };
async function j(url) {
  const r = await fetch(url, { headers: UA });
  const t = await r.text();
  console.log(`\n=== ${r.status} ${url}`);
  return { status: r.status, text: t, json: (() => { try { return JSON.parse(t); } catch { return null; } })() };
}
const sets = await j('https://api.tcgdex.net/v2/en/sets');
const list = sets.json ?? [];
console.log('sets:', list.length, 'last 20:', list.slice(-20).map((s) => `${s.id}:${s.name}:${s.cardCount?.total ?? ''}`).join(' | '));
const recent = list.slice(-20);
const rarities = new Map();
for (const s of recent.slice(-6)) {
  const d = await j(`https://api.tcgdex.net/v2/en/sets/${s.id}`);
  console.log('set fields:', Object.keys(d.json ?? {}).join(','), 'releaseDate:', d.json?.releaseDate, 'serie:', d.json?.serie?.id);
}
const one = await j('https://api.tcgdex.net/v2/en/cards/sv03.5-199');
console.log('card keys:', Object.keys(one.json ?? {}).join(','));
console.log('rarity:', one.json?.rarity, 'pricing:', JSON.stringify(one.json?.pricing).slice(0, 900));
const flt = await j('https://api.tcgdex.net/v2/en/cards?rarity=Special&set.id=eq:sv03.5');
console.log('filter result count:', Array.isArray(flt.json) ? flt.json.length : flt.text.slice(0, 200), JSON.stringify(flt.json?.[0] ?? null));
const lastSet = recent.at(-1)?.id;
if (lastSet) {
  const d = await j(`https://api.tcgdex.net/v2/en/sets/${lastSet}`);
  const ids = (d.json?.cards ?? []).slice(-4).map((c) => c.id);
  for (const id of ids) {
    const c = await j(`https://api.tcgdex.net/v2/en/cards/${id}`);
    rarities.set(id, c.json?.rarity);
    console.log(id, c.json?.rarity, 'tcgplayer keys:', Object.keys(c.json?.pricing?.tcgplayer ?? {}).join(','));
  }
}
const pop = await j('https://www.pokeinvest.io/api/population/base1-4');
console.log(pop.text.slice(0, 1200));
const hist = await j('https://www.pokeinvest.io/api/price-history/base1-4');
const h = hist.json;
console.log('history keys:', Object.keys(h ?? {}).join(','));
console.log(hist.text.slice(0, 1500));
const api = await j('https://www.pokeinvest.io/openapi.json');
const spec = api.json;
if (spec) {
  console.log('security:', JSON.stringify(spec.components?.securitySchemes ?? spec.securityDefinitions ?? null));
  console.log('paths:', Object.keys(spec.paths ?? {}).join(' '));
}
