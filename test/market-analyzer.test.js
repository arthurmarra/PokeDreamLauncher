'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createMatchupIndex } = require('../pokemon-effectiveness');
const { parsePokemonCombatSnapshot } = require('../community');
const combatSnapshot = require('../assets/pokemon-combat.json');
const marketCatalog = require('../assets/market-catalog.json');
const {
  analyzeMarketItems,
  buildBagSellOpportunities,
  buildGoToAnyHuntScript,
  buildListItemOnMarketScript,
  buildSearchItemInGameMarketScript,
  estimateListingAgeHours,
  matchMarketItemText,
  parseMedalItemId,
  rankMoneyHunts,
  resolveMarketSearchSpec,
  titleFromItemId,
} = require('../market-analyzer');

const combat = parsePokemonCombatSnapshot(combatSnapshot).combat;
const matchupIndex = createMatchupIndex(combat.matchups);

test('assets/market-catalog.json carrega íntegro com itens e drops de Kanto e Johto', () => {
  assert.ok(Object.keys(marketCatalog.items).length >= 500);
  assert.ok(Object.keys(marketCatalog.speciesDrops).length >= 160);
  for (const sp of ['Bulbasaur', 'Caterpie', 'Geodude', 'Pineco', 'Yanma']) {
    assert.ok(Array.isArray(marketCatalog.speciesDrops[sp]) && marketCatalog.speciesDrops[sp].length > 0, `drops ausentes para ${sp}`);
  }
});

test('estimateListingAgeHours suporta createdAt, endsAt+durationHours e inferência', () => {
  const now = Date.UTC(2026, 11, 28, 12, 0, 0);
  assert.equal(estimateListingAgeHours({ createdAt: now - 5 * 3600000 }, now), 5);
  assert.equal(estimateListingAgeHours({ endsAt: now + 18 * 3600000, durationHours: 24 }, now), 6);
  assert.equal(estimateListingAgeHours({ endsAt: now + 20 * 3600000 }, now), 4);
  assert.equal(estimateListingAgeHours({ endsAt: now + 40 * 3600000 }, now), 8);
  assert.equal(estimateListingAgeHours({}, now), null);
});

test('analyzeMarketItems distingue item hot, healthy e stagnant e protege preço sugerido', () => {
  const now = Date.UTC(2026, 11, 28, 12, 0, 0);
  const catalog = {
    items: {
      hot_item: { id: 'hot_item', name: 'Hot Item', kind: 'loot', sell: 10 },
      healthy_item: { id: 'healthy_item', name: 'Healthy Item', kind: 'loot', sell: 20 },
      stuck_item: { id: 'stuck_item', name: 'Stuck Item', kind: 'loot', sell: 15 },
    },
    speciesDrops: {
      Charmander: [{ itemId: 'hot_item', chance: 20, maxCount: 1, source: 'dex' }],
      Squirtle: [{ itemId: 'stuck_item', chance: 20, maxCount: 1, source: 'dex' }],
    },
  };

  const result = analyzeMarketItems({
    now,
    catalog,
    auctions: [
      { kind: 'ITEM', currency: 'GOLD', itemId: 'hot_item', unitPrice: 1000, amountLeft: 10, createdAt: now - 2 * 3600000 },
      { kind: 'ITEM', currency: 'GOLD', itemId: 'healthy_item', unitPrice: 500, amountLeft: 50, createdAt: now - 6 * 3600000 },
      { kind: 'ITEM', currency: 'GOLD', itemId: 'stuck_item', unitPrice: 9000, amountLeft: 500, createdAt: now - 30 * 3600000 },
    ],
    sales: [
      { kind: 'ITEM', currency: 'GOLD', itemId: 'hot_item', priceEach: 980, amount: 40, at: now - 3 * 3600000 },
      { kind: 'ITEM', currency: 'GOLD', itemId: 'healthy_item', priceEach: 490, amount: 25, at: now - 4 * 3600000 },
    ],
    buyOrders: [
      { currency: 'GOLD', itemId: 'hot_item', priceEach: 950, amountLeft: 20 },
    ],
    statsByItem: {
      stuck_item: { gold: { volume24h: 0, count24h: 0, volume: 0, count: 0, median: 1000 } },
    },
  });

  const hot = result.byItemId.hot_item;
  const healthy = result.byItemId.healthy_item;
  const stuck = result.byItemId.stuck_item;

  assert.equal(hot.liquidity, 'hot');
  assert.equal(healthy.liquidity, 'healthy');
  assert.equal(stuck.liquidity, 'stagnant');
  assert.ok(hot.opportunityScore > healthy.opportunityScore);
  assert.ok(healthy.opportunityScore > stuck.opportunityScore);
  assert.ok(stuck.suggestedSellPrice <= 1250, 'preço sugerido não deve copiar anúncio encalhado absurdo');
  assert.deepEqual(hot.sources, ['Charmander']);
});

test('rankMoneyHunts prioriza drops líquidos e usa mobsPerHour local + efetividade', () => {
  const catalog = {
    items: {
      fast_gem: { id: 'fast_gem', name: 'Fast Gem', kind: 'loot', sell: 50 },
      dead_gem: { id: 'dead_gem', name: 'Dead Gem', kind: 'loot', sell: 50 },
    },
    speciesDrops: {
      Growlithe: [{ itemId: 'fast_gem', chance: 50, maxCount: 1, source: 'dex' }],
      Weepinbell: [{ itemId: 'dead_gem', chance: 50, maxCount: 1, source: 'dex' }],
    },
  };

  const analyzed = analyzeMarketItems({
    catalog,
    auctions: [
      { kind: 'ITEM', currency: 'GOLD', itemId: 'fast_gem', unitPrice: 1000, amountLeft: 10, createdAt: Date.now() - 3600000 },
      { kind: 'ITEM', currency: 'GOLD', itemId: 'dead_gem', unitPrice: 1200, amountLeft: 800, createdAt: Date.now() - 40 * 3600000 },
    ],
    sales: [
      { kind: 'ITEM', currency: 'GOLD', itemId: 'fast_gem', priceEach: 1000, amount: 50, at: Date.now() - 3600000 },
    ],
  });

  const hunts = rankMoneyHunts({
    itemAnalysisById: analyzed.byItemId,
    catalog,
    activePokemon: { species: 'Wartortle', level: 35 },
    combat,
    matchupIndex,
    huntPerformance: {
      data: {
        Growlithe: { mobsPerHour: { mobsPerHour: 600 } },
      },
    },
    taskLevelsBySpecies: { Growlithe: 30, Weepinbell: 30 },
    currentHunt: 'growlithe',
  });

  assert.equal(hunts[0].species, 'Growlithe');
  assert.equal(hunts[0].mobsPerHourSource, 'local');
  assert.equal(hunts[0].mobsPerHour, 600);
  assert.equal(hunts[0].isCurrentHunt, true);
  assert.ok(hunts[0].huntProfitScore > hunts[1].huntProfitScore);
});

test('buildBagSellOpportunities cruza bolsa com mercado, trava e maestria', () => {
  const catalog = {
    items: {
      water_stone: { id: 'water_stone', name: 'Water Stone', kind: 'stone', sell: 500 },
      poke_ball: { id: 'poke_ball', name: 'Poke Ball', kind: 'ball', sell: 5 },
      pineco_shell: { id: 'pineco_shell', name: 'Pineco Shell', kind: 'loot', sell: 72 },
    },
    speciesDrops: {},
  };

  const rows = buildBagSellOpportunities({
    bag: { water_stone: 3, poke_ball: 500, pineco_shell: 10 },
    bagLocks: new Set(['pineco_shell']),
    catalog,
    itemAnalysisById: {
      water_stone: {
        name: 'Water Stone', kind: 'stone', suggestedSellPrice: 12000,
        minAsk: 12001, bestBid: 11000, medianSoldPrice: 11800,
        liquidity: 'hot', liquidityLabel: '🔥 Alta demanda', sold24h: 25, supplyUnits: 8, supplyDays: 0.3, avgAgeHours: 2,
      },
    },
    masteryForItemFn: (id) => (id === 'pineco_shell' ? { remaining: 500 } : null),
  });

  assert.equal(rows.length, 2, 'poke_ball sem dados de mercado deve ser ignorada');
  assert.equal(rows[0].itemId, 'water_stone');
  assert.equal(rows[0].totalEstimatedGold, 36000);
  assert.equal(rows[0].locked, false);
  assert.equal(rows[1].itemId, 'pineco_shell');
  assert.equal(rows[1].locked, true);
  assert.equal(rows[1].masteryRemaining, 500);
});

test('buildGoToAnyHuntScript e buildListItemOnMarketScript geram JS sintaticamente válido', () => {
  const huntScript = buildGoToAnyHuntScript({ huntId: 'growlithe', species: 'Growlithe', displayName: 'Growlithe' });
  assert.doesNotThrow(() => new Function(`return (${huntScript});`));
  assert.match(huntScript, /hunt-win/);

  const sellScript = buildListItemOnMarketScript({ itemId: 'water_stone', itemName: 'Water Stone', quantity: 2, priceEach: 15000 });
  assert.doesNotThrow(() => new Function(`return (${sellScript});`));
  assert.match(sellScript, /mkt-modal/);
  assert.match(sellScript, /mkt-sellp-submit/);

  const searchScript = buildSearchItemInGameMarketScript({ itemId: 'rubber_ball', itemName: 'Rubber Ball' });
  assert.doesNotThrow(() => new Function(`return (${searchScript});`));
  assert.match(searchScript, /mkt-modal/);
  assert.match(searchScript, /data-tab="buy"/);
  assert.match(searchScript, /mkt-vitrine-suggestions/);
});

test('offerStatus diferencia listed, none e unknown com auctionsComplete e itemChecks', () => {
  const catalog = {
    items: {
      item_a: { id: 'item_a', name: 'Item A', kind: 'loot', sell: 10 },
      item_b: { id: 'item_b', name: 'Item B', kind: 'loot', sell: 20 },
      item_c: { id: 'item_c', name: 'Item C', kind: 'loot', sell: 30 },
    },
    speciesDrops: {},
  };
  const analyzedPartial = analyzeMarketItems({
    catalog,
    auctions: [{ kind: 'ITEM', currency: 'GOLD', itemId: 'item_a', unitPrice: 100, amountLeft: 5 }],
    itemChecks: { item_b: { checkedAt: 123456, listingCount: 0 } },
    auctionsComplete: false,
  });
  assert.equal(analyzedPartial.byItemId.item_a.offerStatus, 'listed');
  assert.equal(analyzedPartial.byItemId.item_b.offerStatus, 'none');

  const bagPartial = buildBagSellOpportunities({
    bag: { item_a: 1, item_b: 2, item_c: 3 },
    itemAnalysisById: analyzedPartial.byItemId,
    itemChecks: { item_b: { checkedAt: 123456, listingCount: 0 } },
    auctionsComplete: false,
    catalog,
  });
  assert.equal(bagPartial.find((x) => x.itemId === 'item_a').offerStatus, 'listed');
  assert.equal(bagPartial.find((x) => x.itemId === 'item_b').offerStatus, 'none');
  assert.equal(bagPartial.find((x) => x.itemId === 'item_c').offerStatus, 'unknown');

  const bagComplete = buildBagSellOpportunities({
    bag: { item_a: 1, item_c: 3 },
    itemAnalysisById: analyzedPartial.byItemId,
    auctionsComplete: true,
    catalog,
  });
  assert.equal(bagComplete.find((x) => x.itemId === 'item_c').offerStatus, 'none');
});

test('stats.sellers histórico não infla listingCount quando não há anúncios ativos', () => {
  const catalog = {
    items: {
      venom_stone: { id: 'venom_stone', name: 'Venom Stone', kind: 'stone', sell: 250 },
    },
    speciesDrops: {},
  };
  const analyzed = analyzeMarketItems({
    catalog,
    auctions: [],
    statsByItem: {
      venom_stone: { gold: { sellers: 131, volume24h: 52741, count24h: 131, median: 800 } },
    },
    itemChecks: {
      venom_stone: { checkedAt: Date.now(), listingCount: 0 },
    },
  });
  const vs = analyzed.byItemId.venom_stone;
  assert.equal(vs.listingCount, 0);
  assert.equal(vs.offerStatus, 'none');

  const bag = buildBagSellOpportunities({
    bag: { venom_stone: 404 },
    itemAnalysisById: analyzed.byItemId,
    itemChecks: { venom_stone: { checkedAt: Date.now(), listingCount: 0 } },
    catalog,
  });
  assert.equal(bag[0].listingCount, 0);
  assert.equal(bag[0].offerStatus, 'none');

  const searchScript = buildSearchItemInGameMarketScript({ itemId: 'venom_stone', itemName: 'Venom Stone' });
  assert.doesNotThrow(() => new Function(`return (${searchScript});`));
  assert.match(searchScript, /\.mkt-iview/);
  assert.match(searchScript, /\.mkt-ihead-back/);
  assert.match(searchScript, /_valueTracker/);
});

test('parseMedalItemId e titleFromItemId tratam medalhas normais, shinys e espécies especiais', () => {
  const quilava = parseMedalItemId('medal_quilava_silver');
  assert.ok(quilava);
  assert.equal(quilava.speciesName, 'Quilava');
  assert.equal(quilava.shiny, false);
  assert.equal(quilava.tier, 'silver');
  assert.equal(quilava.ptName, 'Medalha de Prata do Quilava');
  assert.equal(quilava.enName, 'Quilava Silver Medal');
  assert.equal(titleFromItemId('medal_quilava_silver'), 'Medalha de Prata do Quilava');

  const shinyEevee = parseMedalItemId('medal_eevee_shiny_bronze');
  assert.ok(shinyEevee);
  assert.equal(shinyEevee.speciesName, 'Eevee');
  assert.equal(shinyEevee.shiny, true);
  assert.equal(shinyEevee.tier, 'bronze');
  assert.equal(shinyEevee.ptName, 'Medalha de Bronze do Shiny Eevee');
  assert.equal(shinyEevee.enName, 'Shiny Eevee Bronze Medal');
  assert.equal(titleFromItemId('medal_eevee_shiny_bronze'), 'Medalha de Bronze do Shiny Eevee');

  assert.equal(parseMedalItemId('medal_nidoranf_gold').speciesName, 'Nidoran♀');
  assert.equal(parseMedalItemId('medal_nidoranm_gold').speciesName, 'Nidoran♂');
  assert.equal(parseMedalItemId('medal_mrmime_diamond').speciesName, 'Mr. Mime');
  assert.equal(parseMedalItemId('medal_farfetchd_bronze').speciesName, "Farfetch'd");
  assert.equal(parseMedalItemId('medal_porygon2_silver').speciesName, 'Porygon2');
  assert.equal(parseMedalItemId('venom_stone'), null);
  assert.equal(titleFromItemId('venom_stone'), 'Venom Stone');
});

test('resolveMarketSearchSpec e matchMarketItemText casam PT-BR e EN com guarda shiny e contorno de espécie', () => {
  const qSpec = resolveMarketSearchSpec('medal_quilava_silver', 'Medal Quilava Silver');
  assert.equal(qSpec.searchQueries[0], 'Quilava');
  assert.ok(qSpec.candidates.includes('Medalha de Prata do Quilava'));
  assert.ok(qSpec.candidates.includes('Quilava Silver Medal'));
  assert.equal(matchMarketItemText('Quilava Silver Medal', qSpec), true);
  assert.equal(matchMarketItemText('Medalha de Prata do Quilava', qSpec), true);
  assert.equal(matchMarketItemText('Quilava Silver Medal 2x', qSpec), true);
  assert.equal(matchMarketItemText('Quilava Bronze Medal', qSpec), false);
  assert.equal(matchMarketItemText('Quilava Gold Medal', qSpec), false);
  assert.equal(matchMarketItemText('Shiny Quilava Silver Medal', qSpec), false);
  assert.equal(matchMarketItemText('Quilava Fur', qSpec), false);

  const eSpec = resolveMarketSearchSpec('medal_eevee_shiny_bronze', 'Medal Eevee Shiny Bronze');
  assert.equal(eSpec.searchQueries[0], 'Shiny Eevee');
  assert.equal(matchMarketItemText('Shiny Eevee Bronze Medal', eSpec), true);
  assert.equal(matchMarketItemText('Medalha de Bronze do Shiny Eevee', eSpec), true);
  assert.equal(matchMarketItemText('Eevee Bronze Medal', eSpec), false);
  assert.equal(matchMarketItemText('Medalha de Bronze do Eevee', eSpec), false);

  const pSpec = resolveMarketSearchSpec('medal_porygon_bronze');
  assert.equal(matchMarketItemText('Porygon Bronze Medal', pSpec), true);
  assert.equal(matchMarketItemText('Porygon2 Bronze Medal', pSpec), false);

  const nfSpec = resolveMarketSearchSpec('medal_nidoranf_gold');
  assert.equal(matchMarketItemText('Nidoran♀ Gold Medal', nfSpec), true);
  assert.equal(matchMarketItemText('Nidoran♂ Gold Medal', nfSpec), false);
});

test('scripts de busca e anúncio de medalhas são válidos e trazem queries e candidatos bilíngues', () => {
  for (const sample of [
    { itemId: 'medal_quilava_silver', itemName: 'Medal Quilava Silver', query: '"Quilava"', en: 'Quilava Silver Medal', pt: 'Medalha de Prata do Quilava' },
    { itemId: 'medal_eevee_shiny_bronze', itemName: 'Medal Eevee Shiny Bronze', query: '"Shiny Eevee"', en: 'Shiny Eevee Bronze Medal', pt: 'Medalha de Bronze do Shiny Eevee' },
  ]) {
    const searchScript = buildSearchItemInGameMarketScript({ itemId: sample.itemId, itemName: sample.itemName });
    assert.doesNotThrow(() => new Function(`return (${searchScript});`));
    assert.match(searchScript, /_valueTracker/);
    assert.ok(searchScript.includes(sample.query));
    assert.ok(searchScript.includes(sample.en));
    assert.ok(searchScript.includes(sample.pt));

    const sellScript = buildListItemOnMarketScript({ itemId: sample.itemId, itemName: sample.itemName, quantity: 2, priceEach: 200000 });
    assert.doesNotThrow(() => new Function(`return (${sellScript});`));
    assert.match(sellScript, /_valueTracker/);
    assert.ok(sellScript.includes(sample.query));
    assert.ok(sellScript.includes(sample.en));
    assert.ok(sellScript.includes(sample.pt));
  }
});

test('analyzeMarketItems e buildBagSellOpportunities exibem medalhas formatadas em PT-BR', () => {
  const catalog = { items: {}, speciesDrops: {} };
  const analyzed = analyzeMarketItems({
    catalog,
    auctions: [{ kind: 'ITEM', currency: 'GOLD', itemId: 'medal_quilava_silver', unitPrice: 200000, amountLeft: 2 }],
    sales: [{ kind: 'ITEM', currency: 'GOLD', itemId: 'medal_quilava_silver', priceEach: 200000, amount: 13, at: Date.now() - 3600000 }],
  });
  assert.equal(analyzed.byItemId.medal_quilava_silver.name, 'Medalha de Prata do Quilava');

  const bag = buildBagSellOpportunities({
    bag: { medal_quilava_silver: 2 },
    itemAnalysisById: analyzed.byItemId,
    catalog,
  });
  assert.equal(bag[0].name, 'Medalha de Prata do Quilava');
});
