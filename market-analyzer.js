'use strict';

const { effectivenessFor } = require('./pokemon-effectiveness');
const { canonicalCombatSpecies, computeDefenseMultiplier } = require('./task-runner');

const MARKET_CACHE_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const LIQUIDITY_WEIGHT = Object.freeze({
  hot: 1.15,
  healthy: 1.0,
  slow: 0.65,
  stagnant: 0.25,
});

const LIQUIDITY_SCORE_MULT = Object.freeze({
  hot: 1.3,
  healthy: 1.0,
  slow: 0.55,
  stagnant: 0.15,
});

const LIQUIDITY_LABELS = Object.freeze({
  hot: '🔥 Alta demanda',
  healthy: '✓ Escoa bem',
  slow: '⏳ Lento',
  stagnant: '🧊 Parado',
});

const LIQUIDITY_RANK = Object.freeze({
  hot: 4,
  healthy: 3,
  slow: 2,
  stagnant: 1,
});

const SELLABLE_KINDS = new Set(['loot', 'stone', 'tm', 'scroll', 'boost', 'held']);

const MEDAL_ITEM_RE = /^medal_([a-z0-9]+?)(_shiny)?_(bronze|silver|gold|diamond)$/i;

const MEDAL_SPECIES_OVERRIDES = Object.freeze({
  nidoranf: 'Nidoran♀',
  nidoranm: 'Nidoran♂',
  farfetchd: "Farfetch'd",
  mrmime: 'Mr. Mime',
  porygon2: 'Porygon2',
  hooh: 'Ho-Oh',
});

const MEDAL_TIERS = Object.freeze({
  bronze: Object.freeze({ pt: 'Bronze', en: 'Bronze' }),
  silver: Object.freeze({ pt: 'Prata', en: 'Silver' }),
  gold: Object.freeze({ pt: 'Ouro', en: 'Gold' }),
  diamond: Object.freeze({ pt: 'Diamante', en: 'Diamond' }),
});

function canonicalSpeciesName(name) {
  return canonicalCombatSpecies(name);
}

function normMarketText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function escapeMarketRegex(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseMedalItemId(itemId) {
  if (typeof itemId !== 'string') return null;
  const cleanId = itemId.trim();
  const m = MEDAL_ITEM_RE.exec(cleanId);
  if (!m) return null;
  const speciesSlug = m[1].toLowerCase();
  const shiny = m[2] !== undefined;
  const tier = m[3].toLowerCase();
  const tierInfo = MEDAL_TIERS[tier];
  if (!tierInfo) return null;
  const speciesName = MEDAL_SPECIES_OVERRIDES[speciesSlug]
    || (speciesSlug.charAt(0).toUpperCase() + speciesSlug.slice(1));
  const shinyPrefix = shiny ? 'Shiny ' : '';
  const ptName = `Medalha de ${tierInfo.pt} do ${shinyPrefix}${speciesName}`;
  const enName = `${shinyPrefix}${speciesName} ${tierInfo.en} Medal`;
  return {
    itemId: cleanId,
    speciesSlug,
    speciesName,
    shiny,
    tier,
    tierPt: tierInfo.pt,
    tierEn: tierInfo.en,
    ptName,
    enName,
  };
}

function titleFromItemId(itemId) {
  const medal = parseMedalItemId(itemId);
  if (medal) return medal.ptName;
  return String(itemId || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function uniqueStrings(list) {
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

function resolveMarketSearchSpec(itemId, itemName) {
  const cleanId = String(itemId || '').trim();
  const medal = parseMedalItemId(cleanId);
  if (medal) {
    const shinyPrefix = medal.shiny ? 'Shiny ' : '';
    const speciesQuery = `${shinyPrefix}${medal.speciesName}`;
    const queries = [speciesQuery, medal.enName, medal.ptName];
    const hasSpecialChars = /[^a-zA-Z0-9\s]/.test(medal.speciesName);
    if (hasSpecialChars) {
      const stripped = medal.speciesName.replace(/[^a-zA-Z0-9\s]+/g, '').replace(/\s+/g, ' ').trim();
      if (stripped) queries.push(`${shinyPrefix}${stripped}`);
    }
    const candidates = [
      medal.ptName,
      medal.enName,
      `Medalha de ${medal.tierPt} de ${shinyPrefix}${medal.speciesName}`,
    ];
    return {
      itemId: cleanId,
      displayName: medal.ptName,
      searchQueries: uniqueStrings(queries),
      candidates: uniqueStrings(candidates),
      medalMatch: {
        speciesName: medal.speciesName,
        tierPt: medal.tierPt,
        tierEn: medal.tierEn,
        shiny: medal.shiny,
      },
    };
  }

  const fallbackTitle = titleFromItemId(cleanId);
  const cleanName = String(itemName || '').trim() || fallbackTitle;
  const idSpaces = cleanId.replace(/_/g, ' ').trim();
  return {
    itemId: cleanId,
    displayName: cleanName,
    searchQueries: uniqueStrings([cleanName, fallbackTitle]),
    candidates: uniqueStrings([cleanName, fallbackTitle, idSpaces]),
    medalMatch: null,
  };
}

function scoreMarketItemText(rawText, spec) {
  if (!spec) return 0;
  const txt = normMarketText(rawText);
  if (!txt) return 0;
  const candidates = Array.isArray(spec.candidates)
    ? spec.candidates.map(normMarketText).filter(Boolean)
    : [];
  const mm = spec.medalMatch || null;

  if (mm) {
    const hasShiny = /\bshiny\b/.test(txt);
    if (hasShiny !== !!mm.shiny) return 0;
  }

  for (const c of candidates) {
    if (txt === c) return 3;
  }
  for (const c of candidates) {
    if (txt.startsWith(c) && /^[\s×x+0-9(]/.test(txt.slice(c.length))) return 2;
  }

  if (mm) {
    const hasMedalWord = /\bmedalhas?\b|\bmedals?\b/.test(txt);
    if (!hasMedalWord) return 0;
    const tierPtNorm = normMarketText(mm.tierPt);
    const tierEnNorm = normMarketText(mm.tierEn);
    const tierRe = new RegExp(`(?:^|[^a-z0-9♀♂])(?:${escapeMarketRegex(tierPtNorm)}|${escapeMarketRegex(tierEnNorm)})(?:$|[^a-z0-9♀♂])`);
    if (!tierRe.test(txt)) return 0;
    const spNorm = normMarketText(mm.speciesName);
    const spRe = new RegExp(`(?:^|[^a-z0-9♀♂])${escapeMarketRegex(spNorm)}(?:$|[^a-z0-9♀♂])`);
    return spRe.test(txt) ? 1 : 0;
  }

  for (const c of candidates) {
    if (txt.startsWith(c)) return 2;
  }
  for (const c of candidates) {
    if (c.length >= 4 && txt.includes(c)) return 1;
  }
  return 0;
}

function matchMarketItemText(rawText, spec) {
  return scoreMarketItemText(rawText, spec) > 0;
}

function parseTimestampMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? value : (value > 1e9 ? value * 1000 : null);
  }
  if (typeof value === 'string' && value.trim()) {
    const num = Number(value);
    if (Number.isFinite(num) && num > 1e9) return num > 1e12 ? num : num * 1000;
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function estimateListingAgeHours(listing, now = Date.now()) {
  if (!listing || typeof listing !== 'object') return null;
  const createdTs = parseTimestampMs(listing.createdAt);
  if (createdTs != null) {
    return Math.max(0, Math.round(((now - createdTs) / HOUR_MS) * 100) / 100);
  }
  const endsTs = parseTimestampMs(listing.endsAt ?? listing.expiresAt);
  if (endsTs != null) {
    const hoursLeft = Math.max(0, (endsTs - now) / HOUR_MS);
    const dur = Number(listing.durationHours);
    const windowHours = Number.isFinite(dur) && dur > 0
      ? dur
      : (hoursLeft <= 24 ? 24 : (hoursLeft <= 48 ? 48 : 72));
    return Math.max(0, Math.round((windowHours - hoursLeft) * 100) / 100);
  }
  return null;
}

function median(numbers) {
  if (!Array.isArray(numbers) || !numbers.length) return null;
  const sorted = numbers
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function getCatalogItem(catalog, itemId) {
  if (!catalog || !catalog.items || !itemId) return null;
  return catalog.items[itemId] || null;
}

function buildDropSourcesByItem(catalog, itemDropSources) {
  const byItem = new Map();
  const addSource = (itemId, species) => {
    if (!itemId || !species) return;
    const sp = canonicalSpeciesName(species);
    let set = byItem.get(itemId);
    if (!set) { set = new Set(); byItem.set(itemId, set); }
    set.add(sp);
  };
  const speciesDrops = catalog && catalog.speciesDrops && typeof catalog.speciesDrops === 'object'
    ? catalog.speciesDrops
    : {};
  for (const [species, drops] of Object.entries(speciesDrops)) {
    for (const drop of Array.isArray(drops) ? drops : []) {
      if (drop && drop.itemId) addSource(drop.itemId, species);
    }
  }
  if (itemDropSources && typeof itemDropSources === 'object') {
    for (const [itemId, speciesList] of Object.entries(itemDropSources)) {
      for (const species of Array.isArray(speciesList) ? speciesList : []) {
        addSource(itemId, species);
      }
    }
  }
  return byItem;
}

function analyzeMarketItems({
  auctions = [],
  sales = [],
  buyOrders = [],
  statsByItem = {},
  itemChecks = null,
  auctionsComplete = false,
  catalog = null,
  itemDropSources = null,
  now = Date.now(),
} = {}) {
  const auctionBuckets = new Map();
  const salesBuckets = new Map();
  const orderBuckets = new Map();
  const allItemIds = new Set();
  const checksMap = itemChecks && typeof itemChecks === 'object' ? itemChecks : {};
  const dropSourcesByItem = buildDropSourcesByItem(catalog, itemDropSources);

  // 1. Auctions (ITEM, GOLD)
  for (const a of Array.isArray(auctions) ? auctions : []) {
    if (!a || typeof a !== 'object') continue;
    const kind = a.kind ? String(a.kind).toUpperCase() : 'ITEM';
    const currency = a.currency ? String(a.currency).toUpperCase() : 'GOLD';
    if (kind !== 'ITEM' || currency !== 'GOLD') continue;
    const itemId = typeof a.itemId === 'string' && a.itemId.trim() ? a.itemId.trim() : null;
    if (!itemId) continue;
    const price = Number(a.unitPrice ?? a.priceEach ?? a.startPrice);
    if (!Number.isFinite(price) || price <= 0) continue;
    const qty = Math.max(1, Math.floor(Number(a.amountLeft ?? a.amount) || 1));
    const ageHours = estimateListingAgeHours(a, now);

    allItemIds.add(itemId);
    let b = auctionBuckets.get(itemId);
    if (!b) {
      b = { count: 0, units: 0, prices: [], ages: [], stuckCount: 0, agedCount: 0 };
      auctionBuckets.set(itemId, b);
    }
    b.count += 1;
    b.units += qty;
    b.prices.push(price);
    if (ageHours != null) {
      b.ages.push(ageHours);
      b.agedCount += 1;
      if (ageHours >= 12) b.stuckCount += 1;
    }
  }

  // 2. Sales (ITEM, GOLD)
  for (const s of Array.isArray(sales) ? sales : []) {
    if (!s || typeof s !== 'object') continue;
    const kind = s.kind ? String(s.kind).toUpperCase() : 'ITEM';
    const currency = s.currency ? String(s.currency).toUpperCase() : 'GOLD';
    if (kind !== 'ITEM' || currency !== 'GOLD') continue;
    const itemId = typeof s.itemId === 'string' && s.itemId.trim() ? s.itemId.trim() : null;
    if (!itemId) continue;
    const price = Number(s.priceEach ?? s.unitPrice);
    if (!Number.isFinite(price) || price <= 0) continue;
    const qty = Math.max(1, Math.floor(Number(s.amount) || 1));
    const atTs = parseTimestampMs(s.at ?? s.createdAt);
    const in24h = atTs != null ? (now - atTs <= DAY_MS) : false;

    allItemIds.add(itemId);
    let b = salesBuckets.get(itemId);
    if (!b) {
      b = { units24h: 0, count24h: 0, unitsAll: 0, countAll: 0, prices: [], prices24h: [] };
      salesBuckets.set(itemId, b);
    }
    b.unitsAll += qty;
    b.countAll += 1;
    b.prices.push(price);
    if (in24h) {
      b.units24h += qty;
      b.count24h += 1;
      b.prices24h.push(price);
    }
  }

  // 3. Buy orders (GOLD)
  for (const o of Array.isArray(buyOrders) ? buyOrders : []) {
    if (!o || typeof o !== 'object') continue;
    const currency = o.currency ? String(o.currency).toUpperCase() : 'GOLD';
    if (currency !== 'GOLD') continue;
    const itemId = typeof o.itemId === 'string' && o.itemId.trim() ? o.itemId.trim() : null;
    if (!itemId) continue;
    const price = Number(o.priceEach ?? o.unitPrice);
    const qty = Math.max(1, Math.floor(Number(o.amountLeft ?? o.amount) || 1));

    allItemIds.add(itemId);
    let b = orderBuckets.get(itemId);
    if (!b) { b = { units: 0, count: 0, bestBid: null }; orderBuckets.set(itemId, b); }
    b.units += qty;
    b.count += 1;
    if (Number.isFinite(price) && price > 0) {
      if (b.bestBid == null || price > b.bestBid) b.bestBid = price;
    }
  }

  // 4. Stats & item check entries
  const statsMap = statsByItem && typeof statsByItem === 'object' ? statsByItem : {};
  for (const itemId of Object.keys(statsMap)) {
    if (itemId) allItemIds.add(itemId);
  }
  for (const itemId of Object.keys(checksMap)) {
    if (itemId) allItemIds.add(itemId);
  }

  const items = [];
  const byItemId = {};

  for (const itemId of allItemIds) {
    const ab = auctionBuckets.get(itemId);
    const sb = salesBuckets.get(itemId);
    const ob = orderBuckets.get(itemId);
    const st = statsMap[itemId] && statsMap[itemId].gold ? statsMap[itemId].gold : {};
    const cat = getCatalogItem(catalog, itemId);

    const listingCount = ab ? ab.count : 0;
    const checkEntry = checksMap[itemId] || null;
    const checkedAt = checkEntry && Number.isFinite(Number(checkEntry.checkedAt)) ? Number(checkEntry.checkedAt) : null;
    const offerStatus = listingCount > 0
      ? 'listed'
      : ((checkEntry || auctionsComplete === true) ? 'none' : 'unknown');
    const supplyUnits = ab ? ab.units : 0;
    const minAsk = ab && ab.prices.length ? Math.min(...ab.prices) : null;
    const medianAsk = ab && ab.prices.length ? Math.round(median(ab.prices)) : null;
    const avgAgeHours = ab && ab.ages.length
      ? Math.round((ab.ages.reduce((acc, v) => acc + v, 0) / ab.ages.length) * 10) / 10
      : null;
    const oldestAgeHours = ab && ab.ages.length
      ? Math.round(Math.max(...ab.ages) * 10) / 10
      : null;
    const stuckListingRatio = ab && ab.agedCount > 0
      ? Math.round((ab.stuckCount / ab.agedCount) * 100) / 100
      : 0;

    const sold24h = Math.max(Number(st.volume24h) || 0, sb ? sb.units24h : 0);
    const trades24h = Math.max(Number(st.count24h) || 0, sb ? sb.count24h : 0);
    const sold7d = Math.max(Number(st.volume) || 0, sb ? sb.unitsAll : 0);
    const trades7d = Math.max(Number(st.count) || 0, sb ? sb.countAll : 0);

    const medianSold24h = Number(st.median24h) > 0 ? Number(st.median24h) : (sb && sb.prices24h.length ? median(sb.prices24h) : null);
    const medianSoldAll = Number(st.median) > 0 ? Number(st.median) : (sb && sb.prices.length ? median(sb.prices) : null);
    const medianSoldPrice = medianSold24h != null
      ? Math.round(medianSold24h)
      : (medianSoldAll != null ? Math.round(medianSoldAll) : null);
    const avgSoldPrice = Number(st.avg24h) > 0
      ? Math.round(Number(st.avg24h))
      : (Number(st.avg) > 0 ? Math.round(Number(st.avg)) : null);

    const buyOrderUnits = ob ? ob.units : 0;
    const buyOrderCount = ob ? ob.count : 0;
    const bestBid = ob ? ob.bestBid : null;

    const dailyDemand = Math.max(sold24h, sold7d / 7, buyOrderUnits * 0.5);
    const supplyDays = dailyDemand > 0
      ? Math.round((supplyUnits / dailyDemand) * 100) / 100
      : (supplyUnits > 0 ? null : 0);

    let liquidity = 'stagnant';
    if (
      (buyOrderUnits > 0 && (supplyUnits === 0 || (supplyDays != null && supplyDays <= 1.2)))
      || (sold24h > 0 && supplyDays != null && supplyDays <= 1.2 && stuckListingRatio < 0.45)
    ) {
      liquidity = 'hot';
    } else if (dailyDemand > 0 && supplyDays != null && supplyDays <= 4 && stuckListingRatio < 0.65) {
      liquidity = 'healthy';
    } else if (dailyDemand > 0 && ((supplyDays != null && supplyDays <= 12) || stuckListingRatio < 0.85)) {
      liquidity = 'slow';
    }

    const npcSell = cat && Number(cat.sell) > 0 ? Math.round(Number(cat.sell)) : 0;
    let marketPrice = 0;
    if (minAsk != null && medianSoldPrice != null) {
      marketPrice = Math.min(minAsk, Math.round(medianSoldPrice * 1.15));
    } else {
      marketPrice = bestBid || medianSoldPrice || minAsk || npcSell || 0;
    }
    marketPrice = Math.max(0, Math.round(marketPrice));

    let suggestedSellPrice = 0;
    if (minAsk != null && minAsk > 0) {
      let candidate = Math.max(npcSell + 1, Math.round(minAsk - 1));
      if (medianSoldPrice != null && medianSoldPrice > 0 && minAsk > medianSoldPrice * 1.8) {
        candidate = Math.min(candidate, Math.round(medianSoldPrice * 1.25));
      }
      suggestedSellPrice = Math.max(1, candidate);
    } else if (bestBid != null && bestBid > 0) {
      suggestedSellPrice = Math.round(bestBid);
    } else if (medianSoldPrice != null && medianSoldPrice > 0) {
      suggestedSellPrice = Math.round(medianSoldPrice);
    } else {
      suggestedSellPrice = Math.max(1, npcSell);
    }

    const effectiveUnitValue = Math.max(npcSell, Math.round(marketPrice * LIQUIDITY_WEIGHT[liquidity]));
    const dailyGoldVolume = Math.round(dailyDemand * marketPrice);

    const baseScore = Math.log10(1 + dailyGoldVolume) * 18
      + Math.log10(1 + marketPrice) * 6
      + (bestBid != null && bestBid > 0 ? 12 : 0);
    const agePenalty = avgAgeHours != null && avgAgeHours > 12
      ? Math.min(20, (avgAgeHours - 12) * 0.6)
      : 0;
    const opportunityScore = Math.max(
      0,
      Math.round((baseScore * LIQUIDITY_SCORE_MULT[liquidity] - agePenalty) * 10) / 10
    );

    const sources = dropSourcesByItem.has(itemId)
      ? Array.from(dropSourcesByItem.get(itemId)).slice(0, 6)
      : [];

    const record = {
      itemId,
      name: cat && cat.name ? cat.name : titleFromItemId(itemId),
      kind: cat && cat.kind ? cat.kind : 'loot',
      npcSell,
      listingCount,
      offerStatus,
      checkedAt,
      supplyUnits,
      minAsk,
      medianAsk,
      avgAgeHours,
      oldestAgeHours,
      stuckListingRatio,
      sold24h,
      trades24h,
      sold7d,
      trades7d,
      medianSoldPrice,
      avgSoldPrice,
      buyOrderUnits,
      buyOrderCount,
      bestBid,
      dailyDemand: Math.round(dailyDemand * 10) / 10,
      supplyDays,
      liquidity,
      liquidityLabel: LIQUIDITY_LABELS[liquidity],
      marketPrice,
      suggestedSellPrice,
      effectiveUnitValue,
      dailyGoldVolume,
      opportunityScore,
      sources,
    };

    items.push(record);
    byItemId[itemId] = record;
  }

  items.sort((a, b) => {
    if (b.opportunityScore !== a.opportunityScore) return b.opportunityScore - a.opportunityScore;
    if (b.dailyGoldVolume !== a.dailyGoldVolume) return b.dailyGoldVolume - a.dailyGoldVolume;
    return b.marketPrice - a.marketPrice;
  });

  return { items, byItemId };
}

function estimatedMobsPerHourFor(offenseMultiplier) {
  if (offenseMultiplier >= 1.75) return 560;
  if (offenseMultiplier >= 1.5) return 500;
  if (offenseMultiplier >= 1.0) return 390;
  if (offenseMultiplier >= 0.75) return 290;
  if (offenseMultiplier >= 0.5) return 200;
  return 120;
}

function rankMoneyHunts({
  itemAnalysisById = {},
  catalog = null,
  itemDropSources = null,
  activePokemon = null,
  combat = null,
  matchupIndex = null,
  huntPerformance = null,
  taskLevelsBySpecies = null,
  huntOverrides = null,
  currentHunt = null,
} = {}) {
  const mergedDrops = new Map();
  const speciesDrops = catalog && catalog.speciesDrops && typeof catalog.speciesDrops === 'object'
    ? catalog.speciesDrops
    : {};

  for (const [species, drops] of Object.entries(speciesDrops)) {
    const key = canonicalSpeciesName(species);
    const list = mergedDrops.get(key) || [];
    for (const d of Array.isArray(drops) ? drops : []) {
      if (!d || !d.itemId || list.some((x) => x.itemId === d.itemId)) continue;
      list.push({
        itemId: d.itemId,
        chance: Number(d.chance) || 0,
        maxCount: Math.max(1, Number(d.maxCount) || 1),
        source: d.source || 'dex',
      });
    }
    if (list.length) mergedDrops.set(key, list);
  }

  if (itemDropSources && typeof itemDropSources === 'object') {
    for (const [itemId, speciesList] of Object.entries(itemDropSources)) {
      for (const species of Array.isArray(speciesList) ? speciesList : []) {
        const key = canonicalSpeciesName(species);
        const list = mergedDrops.get(key) || [];
        if (!list.some((x) => x.itemId === itemId)) {
          list.push({ itemId, chance: 5, maxCount: 1, source: 'observed' });
          mergedDrops.set(key, list);
        }
      }
    }
  }

  const attackerCombat = activePokemon && activePokemon.species && combat && combat.pokemon
    ? (combat.pokemon[canonicalSpeciesName(activePokemon.species)] || null)
    : null;
  const activeLevel = activePokemon && Number.isFinite(Number(activePokemon.level))
    ? Math.max(1, Number(activePokemon.level))
    : null;
  const currentHuntNorm = currentHunt == null ? '' : String(currentHunt).toLowerCase();
  const perfData = huntPerformance && huntPerformance.data && typeof huntPerformance.data === 'object'
    ? huntPerformance.data
    : null;

  const hunts = [];

  for (const [species, drops] of mergedDrops.entries()) {
    let expectedGoldPerKill = 0;
    let marketGoldPerKill = 0;
    let npcGoldPerKill = 0;
    let weightedLiqSum = 0;
    let weightedLiqWeight = 0;
    const scoredDrops = [];

    for (const d of drops) {
      const chanceFrac = Math.max(0, Number(d.chance) || 0) / 100;
      if (chanceFrac <= 0) continue;
      const avgCount = (1 + Math.max(1, Number(d.maxCount) || 1)) / 2;
      const cat = getCatalogItem(catalog, d.itemId);
      const analysis = itemAnalysisById && itemAnalysisById[d.itemId] ? itemAnalysisById[d.itemId] : null;
      const npcSell = cat && Number(cat.sell) > 0 ? Math.round(Number(cat.sell)) : 0;
      const liquidity = analysis ? analysis.liquidity : 'stagnant';
      const marketPrice = analysis && analysis.marketPrice > 0 ? analysis.marketPrice : npcSell;
      const effectivePrice = analysis ? analysis.effectiveUnitValue : npcSell;

      const expDrop = chanceFrac * avgCount * effectivePrice;
      const mktDrop = chanceFrac * avgCount * marketPrice;
      const npcDrop = chanceFrac * avgCount * npcSell;

      expectedGoldPerKill += expDrop;
      marketGoldPerKill += mktDrop;
      npcGoldPerKill += npcDrop;
      if (expDrop > 0) {
        weightedLiqSum += (LIQUIDITY_WEIGHT[liquidity] || 0.25) * expDrop;
        weightedLiqWeight += expDrop;
      }

      if (effectivePrice > 0 || analysis) {
        scoredDrops.push({
          itemId: d.itemId,
          name: (analysis && analysis.name) || (cat && cat.name) || titleFromItemId(d.itemId),
          chance: Math.round(Number(d.chance) * 1000) / 1000,
          maxCount: Math.max(1, Number(d.maxCount) || 1),
          unitPrice: effectivePrice,
          marketPrice,
          npcSell,
          liquidity,
          liquidityLabel: analysis ? analysis.liquidityLabel : LIQUIDITY_LABELS.stagnant,
          goldPerKill: Math.round(expDrop * 100) / 100,
          sold24h: analysis ? analysis.sold24h : 0,
          source: d.source,
        });
      }
    }

    if (expectedGoldPerKill <= 0 && !scoredDrops.length) continue;

    scoredDrops.sort((a, b) => b.goldPerKill - a.goldPerKill);
    const topDrops = scoredDrops.slice(0, 4);
    const avgLiquidityWeight = weightedLiqWeight > 0 ? weightedLiqSum / weightedLiqWeight : 0.25;
    let bestDropLiquidity = 'stagnant';
    if (topDrops.some((d) => d.liquidity === 'hot' && d.goldPerKill >= expectedGoldPerKill * 0.2)) {
      bestDropLiquidity = 'hot';
    } else if (topDrops.some((d) => d.liquidity === 'healthy' && d.goldPerKill >= expectedGoldPerKill * 0.2)) {
      bestDropLiquidity = 'healthy';
    } else if (topDrops.some((d) => d.liquidity === 'slow')) {
      bestDropLiquidity = 'slow';
    }

    const reqLevel = taskLevelsBySpecies && (taskLevelsBySpecies[species] != null)
      ? Number(taskLevelsBySpecies[species])
      : null;
    const meetsLevel = activeLevel == null || reqLevel == null || activeLevel >= reqLevel;
    const levelDelta = activeLevel != null && reqLevel != null ? activeLevel - reqLevel : null;

    let offenseMultiplier = 1;
    let defenseMultiplier = 1;
    const defenderCombat = combat && combat.pokemon ? (combat.pokemon[species] || null) : null;
    if (attackerCombat && defenderCombat && matchupIndex && typeof effectivenessFor === 'function') {
      const eff = effectivenessFor(attackerCombat.attackType, defenderCombat.types, matchupIndex);
      if (eff && Number.isFinite(Number(eff.multiplier))) offenseMultiplier = Number(eff.multiplier);
      defenseMultiplier = computeDefenseMultiplier(defenderCombat, attackerCombat, matchupIndex);
    }

    let safety = 'unknown';
    if (activePokemon && attackerCombat && defenderCombat) {
      if (!meetsLevel) safety = 'locked';
      else if (defenseMultiplier > 1 || (levelDelta != null && levelDelta < 3 && defenseMultiplier >= 1 && offenseMultiplier < 1)) safety = 'risky';
      else if (defenseMultiplier < 1 && offenseMultiplier >= 1.5) safety = 'very_safe';
      else if (defenseMultiplier <= 1 && offenseMultiplier >= 1) safety = 'safe';
      else safety = 'slow';
    }

    const localPerf = perfData && perfData[species] && perfData[species].mobsPerHour
      ? Number(perfData[species].mobsPerHour.mobsPerHour)
      : 0;
    const mobsPerHour = localPerf > 0
      ? Math.round(localPerf)
      : (activePokemon && attackerCombat && defenderCombat ? estimatedMobsPerHourFor(offenseMultiplier) : 420);
    const mobsPerHourSource = localPerf > 0 ? 'local' : 'estimated';

    const estimatedGoldPerHour = Math.round(expectedGoldPerKill * mobsPerHour);

    let safetyFactor = 1;
    if (safety === 'very_safe') safetyFactor = 1.08;
    else if (safety === 'risky') safetyFactor = 0.65;
    else if (safety === 'locked') safetyFactor = 0.35;
    else if (safety === 'slow') safetyFactor = 0.85;

    const huntProfitScore = Math.round(estimatedGoldPerHour * (0.55 + avgLiquidityWeight * 0.45) * safetyFactor);
    const huntId = (huntOverrides && (huntOverrides[species] || huntOverrides[canonicalSpeciesName(species)]))
      || species.toLowerCase().replace(/[^a-z0-9]/g, '');
    const isCurrentHunt = currentHuntNorm !== '' && huntId.toLowerCase() === currentHuntNorm;

    hunts.push({
      species,
      huntId,
      requiredLevel: reqLevel,
      levelDelta,
      meetsLevel,
      offenseMultiplier,
      defenseMultiplier,
      safety,
      mobsPerHour,
      mobsPerHourSource,
      expectedGoldPerKill: Math.round(expectedGoldPerKill * 100) / 100,
      marketGoldPerKill: Math.round(marketGoldPerKill * 100) / 100,
      npcGoldPerKill: Math.round(npcGoldPerKill * 100) / 100,
      estimatedGoldPerHour,
      huntProfitScore,
      bestDropLiquidity,
      bestDropLiquidityLabel: LIQUIDITY_LABELS[bestDropLiquidity],
      isCurrentHunt,
      topDrops,
    });
  }

  hunts.sort((a, b) => {
    if (b.huntProfitScore !== a.huntProfitScore) return b.huntProfitScore - a.huntProfitScore;
    if (b.estimatedGoldPerHour !== a.estimatedGoldPerHour) return b.estimatedGoldPerHour - a.estimatedGoldPerHour;
    return b.expectedGoldPerKill - a.expectedGoldPerKill;
  });

  return hunts;
}

function buildBagSellOpportunities({
  bag = null,
  bagLocks = null,
  itemAnalysisById = {},
  itemChecks = null,
  auctionsComplete = false,
  catalog = null,
  masteryForItemFn = null,
  masteryState = null,
} = {}) {
  const bagMap = bag && typeof bag === 'object' ? bag : {};
  const checksMap = itemChecks && typeof itemChecks === 'object' ? itemChecks : {};
  const lockSet = bagLocks instanceof Set
    ? bagLocks
    : new Set(Array.isArray(bagLocks) ? bagLocks : []);
  const rows = [];

  for (const [itemId, rawCount] of Object.entries(bagMap)) {
    const count = Math.floor(Number(rawCount) || 0);
    if (count <= 0) continue;
    const cat = getCatalogItem(catalog, itemId);
    const analysis = itemAnalysisById && itemAnalysisById[itemId] ? itemAnalysisById[itemId] : null;
    const kind = (cat && cat.kind) || (analysis && analysis.kind) || 'loot';
    if (!analysis && !SELLABLE_KINDS.has(kind)) continue;

    const npcSell = cat && Number(cat.sell) > 0 ? Math.round(Number(cat.sell)) : 0;
    const suggestedSellPrice = analysis ? analysis.suggestedSellPrice : Math.max(1, npcSell);
    const totalEstimatedGold = count * suggestedSellPrice;
    const npcTotalGold = count * npcSell;
    const profitOverNpc = totalEstimatedGold - npcTotalGold;
    const mastery = typeof masteryForItemFn === 'function' ? masteryForItemFn(itemId, masteryState) : null;
    const masteryRemaining = mastery && mastery.remaining != null ? Number(mastery.remaining) : null;
    const listingCount = analysis ? (Number(analysis.listingCount) || 0) : 0;
    const checkEntry = checksMap[itemId] || null;
    const checkedAt = (checkEntry && Number.isFinite(Number(checkEntry.checkedAt)))
      ? Number(checkEntry.checkedAt)
      : (analysis && analysis.checkedAt ? analysis.checkedAt : null);
    const offerStatus = listingCount > 0
      ? 'listed'
      : ((checkEntry || auctionsComplete === true) ? 'none' : 'unknown');

    rows.push({
      itemId,
      name: (analysis && analysis.name) || (cat && cat.name) || titleFromItemId(itemId),
      kind,
      count,
      locked: lockSet.has(itemId),
      masteryRemaining,
      npcSell,
      npcTotalGold,
      listingCount,
      offerStatus,
      checkedAt,
      minAsk: analysis ? analysis.minAsk : null,
      bestBid: analysis ? analysis.bestBid : null,
      medianSoldPrice: analysis ? analysis.medianSoldPrice : null,
      suggestedSellPrice,
      totalEstimatedGold,
      profitOverNpc,
      liquidity: analysis ? analysis.liquidity : 'stagnant',
      liquidityLabel: analysis ? analysis.liquidityLabel : LIQUIDITY_LABELS.stagnant,
      sold24h: analysis ? analysis.sold24h : 0,
      supplyUnits: analysis ? analysis.supplyUnits : 0,
      supplyDays: analysis ? analysis.supplyDays : null,
      avgAgeHours: analysis ? analysis.avgAgeHours : null,
      hasMarketData: !!analysis,
    });
  }

  rows.sort((a, b) => {
    const lrDiff = (LIQUIDITY_RANK[b.liquidity] || 0) - (LIQUIDITY_RANK[a.liquidity] || 0);
    if (lrDiff !== 0) return lrDiff;
    if (b.totalEstimatedGold !== a.totalEstimatedGold) return b.totalEstimatedGold - a.totalEstimatedGold;
    return b.count - a.count;
  });

  return rows;
}

function buildGoToAnyHuntScript({ huntId, species, displayName } = {}) {
  const cfg = {
    huntId: String(huntId || ''),
    species: String(species || ''),
    displayName: String(displayName || species || ''),
  };

  return `(async () => {
    const cfg = ${JSON.stringify(cfg)};
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const normName = (s) => norm(s).replace(/\\(f\\)/g, '♀').replace(/\\(m\\)/g, '♂').replace(/[^a-z0-9♀♂]/g, '');
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn, timeoutMs, stepMs = 55) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = fn();
        if (value) return value;
        await sleep(stepMs);
      }
      return null;
    };
    const isVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const setInputVal = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, String(val));
      else el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    if (!document.querySelector('.toolbar') && !document.querySelector('.hunt-win')) {
      return { ok: false, reason: 'not_in_game' };
    }

    const wasOpen = !!document.querySelector('.hunt-win');
    let menuOpenedByUs = false;
    try {
      if (!wasOpen) {
        const directBtn = Array.from(document.querySelectorAll('button[data-tool-id="hunt"]')).find(isVisible);
        if (directBtn) {
          directBtn.click();
        } else {
          const menuBtn = Array.from(document.querySelectorAll('button[data-menu-id="hunts"], button[data-tour-members~="hunt"]')).find(isVisible);
          if (!menuBtn) return { ok: false, reason: 'hunts_menu_not_found' };
          menuBtn.click();
          menuOpenedByUs = true;
          const item = await waitFor(
            () => Array.from(document.querySelectorAll('.toolbar-menu-item[data-tool-id="hunt"], button[data-tool-id="hunt"]')).find(isVisible),
            1500
          );
          if (!item) return { ok: false, reason: 'hunt_item_not_found' };
          item.click();
          menuOpenedByUs = false;
        }
        const win = await waitFor(() => document.querySelector('.hunt-win'), 2500);
        if (!win) return { ok: false, reason: 'hunt_win_timeout' };
      }

      const huntWin = document.querySelector('.hunt-win');
      const findTarget = () => {
        if (cfg.huntId) {
          const byId = huntWin.querySelector('[data-hunt-id="' + CSS.escape(cfg.huntId) + '"]');
          if (byId) return byId;
        }
        const targets = [normName(cfg.displayName), normName(cfg.species), normName(cfg.huntId)].filter(Boolean);
        const candidates = Array.from(huntWin.querySelectorAll('[data-hunt-id], .hunt-tile, .hunt-row'));
        return candidates.find((el) => {
          const nm = normName(el.getAttribute('data-hunt-id') || '');
          const txt = normName(el.textContent || '');
          const tip = normName(el.getAttribute('data-tip') || '');
          return targets.some((t) => nm === t || tip === t || (t.length >= 4 && (txt.includes(t) || tip.includes(t))));
        }) || null;
      };

      let target = findTarget();
      if (!target) {
        const search = huntWin.querySelector('input.hunt-search-input');
        if (search) {
          setInputVal(search, cfg.displayName || cfg.species || cfg.huntId);
          await sleep(160);
          target = await waitFor(findTarget, 1200);
        }
      }
      if (!target) return { ok: false, reason: 'hunt_not_found' };
      if (target.classList.contains('locked')) {
        return { ok: false, reason: 'hunt_locked', message: String(target.getAttribute('data-tip') || target.textContent || '').trim().slice(0, 120) };
      }
      if (target.classList.contains('active')) {
        return { ok: true, alreadyThere: true };
      }

      target.click();
      await sleep(250);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try {
        if (menuOpenedByUs) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
      try {
        if (!wasOpen && document.querySelector('.hunt-win')) {
          await sleep(80);
          const closeBtn = document.querySelector('.hunt-win .float-close, .hunt-win .modal-close');
          if (closeBtn) closeBtn.click();
        }
      } catch {}
    }
  })()`;
}

function buildListItemOnMarketScript({ itemId, itemName, quantity, priceEach } = {}) {
  const spec = resolveMarketSearchSpec(itemId, itemName);
  const cfg = {
    itemId: spec.itemId,
    itemName: spec.displayName,
    searchQueries: spec.searchQueries,
    candidates: spec.candidates,
    medalMatch: spec.medalMatch,
    quantity: Math.floor(Number(quantity) || 0),
    priceEach: Math.floor(Number(priceEach) || 0),
  };

  return `(async () => {
    const cfg = ${JSON.stringify(cfg)};
    if (!(cfg.quantity >= 1)) return { ok: false, reason: 'invalid_quantity' };
    if (!(cfg.priceEach >= 1)) return { ok: false, reason: 'invalid_price' };

    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const escRe = (s) => String(s || '').replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
    const cands = (Array.isArray(cfg.candidates) ? cfg.candidates : []).map(norm).filter(Boolean);
    const mm = cfg.medalMatch || null;
    const scoreText = (raw) => {
      const txt = norm(raw);
      if (!txt) return 0;
      if (mm) {
        const hasShiny = /\\bshiny\\b/.test(txt);
        if (hasShiny !== !!mm.shiny) return 0;
      }
      for (const c of cands) {
        if (txt === c) return 3;
      }
      for (const c of cands) {
        if (txt.startsWith(c) && /^[\\s×x+0-9(]/.test(txt.slice(c.length))) return 2;
      }
      if (mm) {
        if (!/\\bmedalhas?\\b|\\bmedals?\\b/.test(txt)) return 0;
        const tRe = new RegExp('(?:^|[^a-z0-9♀♂])(?:' + escRe(norm(mm.tierPt)) + '|' + escRe(norm(mm.tierEn)) + ')(?:$|[^a-z0-9♀♂])');
        if (!tRe.test(txt)) return 0;
        const sRe = new RegExp('(?:^|[^a-z0-9♀♂])' + escRe(norm(mm.speciesName)) + '(?:$|[^a-z0-9♀♂])');
        return sRe.test(txt) ? 1 : 0;
      }
      for (const c of cands) {
        if (txt.startsWith(c)) return 2;
      }
      for (const c of cands) {
        if (c.length >= 4 && txt.includes(c)) return 1;
      }
      return 0;
    };
    const pickBestRow = (rows) => {
      let best = null;
      let bestScore = 0;
      let bestBase = false;
      for (const el of rows) {
        const raw = el.textContent || '';
        const sc = scoreText(raw);
        if (!sc) continue;
        const isBase = !/\\+\\s*[1-9]\\d*/.test(norm(raw));
        if (sc > bestScore || (sc === bestScore && isBase && !bestBase)) {
          best = el;
          bestScore = sc;
          bestBase = isBase;
        }
      }
      return best;
    };
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn, timeoutMs, stepMs = 60) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = fn();
        if (value) return value;
        await sleep(stepMs);
      }
      return null;
    };
    const isVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const setInputVal = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, String(val));
      else el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    if (!document.querySelector('.toolbar') && !document.querySelector('.mkt-modal')) {
      return { ok: false, reason: 'not_in_game' };
    }

    const wasOpen = !!document.querySelector('.mkt-modal');
    let menuOpenedByUs = false;
    try {
      if (!wasOpen) {
        const directBtn = Array.from(document.querySelectorAll('button[data-tool-id="market"]')).find(isVisible);
        if (directBtn) {
          directBtn.click();
        } else {
          const menuBtn = Array.from(document.querySelectorAll('button[data-menu-id="comercio"], button[data-tour-members~="market"]')).find(isVisible);
          if (!menuBtn) return { ok: false, reason: 'market_menu_not_found' };
          menuBtn.click();
          menuOpenedByUs = true;
          const item = await waitFor(
            () => Array.from(document.querySelectorAll('.toolbar-menu-item[data-tool-id="market"], button[data-tool-id="market"]')).find(isVisible),
            1500
          );
          if (!item) return { ok: false, reason: 'market_item_not_found' };
          item.click();
          menuOpenedByUs = false;
        }
        const modal = await waitFor(() => document.querySelector('.mkt-modal'), 2800);
        if (!modal) return { ok: false, reason: 'market_open_timeout' };
      }

      const modal = document.querySelector('.mkt-modal');
      if (modal.querySelector('.mkt-closed-banner')) {
        return { ok: false, reason: 'market_closed', message: 'O mercado está fechado no momento.' };
      }

      const sellTab = await waitFor(() => modal.querySelector('.mkt-toptabs [data-tab="sell"]'), 1500);
      if (!sellTab) return { ok: false, reason: 'sell_tab_not_found' };
      if (!sellTab.classList.contains('on')) {
        sellTab.click();
        await sleep(160);
      }

      const lockedBox = modal.querySelector('.mkt-empty-box');
      if (lockedBox && !modal.querySelector('.mkt-sellshop')) {
        return { ok: false, reason: 'market_locked', message: String(lockedBox.textContent || '').trim().slice(0, 140) };
      }

      const sellShop = await waitFor(() => modal.querySelector('.mkt-sellshop'), 2200);
      if (!sellShop) return { ok: false, reason: 'sell_shop_timeout' };

      if (sellShop.getAttribute('data-kind') === 'mons') {
        const itemsBtn = sellShop.querySelector('.mkt-kind button');
        if (itemsBtn) { itemsBtn.click(); await sleep(140); }
      }

      const searchInput = sellShop.querySelector('.mkt-sell-toolbar input.mkt-search');
      const queries = (Array.isArray(cfg.searchQueries) && cfg.searchQueries.length) ? cfg.searchQueries : [cfg.itemName];
      const findSellRow = () => pickBestRow(Array.from(sellShop.querySelectorAll('.mkt-sell-vlist button, .mkt-sell-vlist .mkt-item-row, .mkt-sell-vlist [role="button"]')));

      let row = null;
      if (searchInput) {
        for (let i = 0; i < queries.length; i++) {
          searchInput.focus();
          if (searchInput._valueTracker) {
            searchInput._valueTracker.setValue('__mkt_reset__' + i);
          }
          setInputVal(searchInput, queries[i]);
          await sleep(220);
          row = await waitFor(findSellRow, i === 0 ? 1200 : 800);
          if (row) break;
        }
      } else {
        row = await waitFor(findSellRow, 1600);
      }
      if (!row) return { ok: false, reason: 'item_not_found_in_sell_list', message: 'Item não encontrado ou bloqueado para venda.' };
      row.click();

      const body = await waitFor(() => modal.querySelector('.mkt-sellp-body'), 1800);
      if (!body) return { ok: false, reason: 'sell_panel_timeout' };

      const numInputs = Array.from(body.querySelectorAll('.mkt-sellp-field input[inputmode="numeric"]'));
      if (numInputs.length < 2) return { ok: false, reason: 'sell_inputs_not_found' };

      setInputVal(numInputs[0], cfg.quantity);
      await sleep(90);
      setInputVal(numInputs[1], cfg.priceEach);
      await sleep(220);

      const errHint = body.querySelector('.mkt-sellp-hint.is-err');
      if (errHint && String(errHint.textContent || '').trim()) {
        return { ok: false, reason: 'validation_error', message: String(errHint.textContent || '').trim().slice(0, 160) };
      }

      const ack = body.querySelector('.mkt-sellp-ack input[type="checkbox"]');
      if (ack && !ack.checked) {
        ack.click();
        await sleep(90);
      }

      const submitBtn = body.querySelector('.mkt-sellp-submit');
      if (!submitBtn) return { ok: false, reason: 'submit_not_found' };
      if (submitBtn.disabled) {
        const hint = body.querySelector('.mkt-sellp-hint');
        return { ok: false, reason: 'submit_disabled', message: hint ? String(hint.textContent || '').trim().slice(0, 140) : 'Botão anunciar desabilitado.' };
      }

      submitBtn.click();
      await sleep(350);
      await waitFor(() => {
        const curErr = modal.querySelector('.mkt-sellp-hint.is-err');
        const notice = modal.querySelector('.mkt-inline-notice');
        if (curErr && String(curErr.textContent || '').trim()) return true;
        if (notice && String(notice.textContent || '').trim()) return true;
        return !submitBtn.disabled && !modal.querySelector('.mkt-sellp-body');
      }, 3000, 100);

      const finalErr = modal.querySelector('.mkt-sellp-hint.is-err');
      if (finalErr && String(finalErr.textContent || '').trim()) {
        return { ok: false, reason: 'market_rejected', message: String(finalErr.textContent || '').trim().slice(0, 160) };
      }
      const noticeEl = modal.querySelector('.mkt-inline-notice');
      const noticeText = noticeEl ? String(noticeEl.textContent || '').trim().slice(0, 160) : '';
      return { ok: true, message: noticeText || null };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try {
        if (menuOpenedByUs) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
      try {
        if (!wasOpen && document.querySelector('.mkt-modal')) {
          await sleep(120);
          const closeBtn = document.querySelector('.mkt-modal .modal-close, .mkt-modal .float-close');
          if (closeBtn) closeBtn.click();
        }
      } catch {}
    }
  })()`;
}

function buildSearchItemInGameMarketScript({ itemId, itemName } = {}) {
  const spec = resolveMarketSearchSpec(itemId, itemName);
  const cfg = {
    itemId: spec.itemId,
    itemName: spec.displayName,
    searchQueries: spec.searchQueries,
    candidates: spec.candidates,
    medalMatch: spec.medalMatch,
  };

  return `(async () => {
    const cfg = ${JSON.stringify(cfg)};
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').replace(/\\s+/g, ' ').trim().toLowerCase();
    const escRe = (s) => String(s || '').replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
    const cands = (Array.isArray(cfg.candidates) ? cfg.candidates : []).map(norm).filter(Boolean);
    const mm = cfg.medalMatch || null;
    const scoreText = (raw) => {
      const txt = norm(raw);
      if (!txt) return 0;
      if (mm) {
        const hasShiny = /\\bshiny\\b/.test(txt);
        if (hasShiny !== !!mm.shiny) return 0;
      }
      for (const c of cands) {
        if (txt === c) return 3;
      }
      for (const c of cands) {
        if (txt.startsWith(c) && /^[\\s×x+0-9(]/.test(txt.slice(c.length))) return 2;
      }
      if (mm) {
        if (!/\\bmedalhas?\\b|\\bmedals?\\b/.test(txt)) return 0;
        const tRe = new RegExp('(?:^|[^a-z0-9♀♂])(?:' + escRe(norm(mm.tierPt)) + '|' + escRe(norm(mm.tierEn)) + ')(?:$|[^a-z0-9♀♂])');
        if (!tRe.test(txt)) return 0;
        const sRe = new RegExp('(?:^|[^a-z0-9♀♂])' + escRe(norm(mm.speciesName)) + '(?:$|[^a-z0-9♀♂])');
        return sRe.test(txt) ? 1 : 0;
      }
      for (const c of cands) {
        if (txt.startsWith(c)) return 2;
      }
      for (const c of cands) {
        if (c.length >= 4 && txt.includes(c)) return 1;
      }
      return 0;
    };
    const pickBestRow = (rows) => {
      let best = null;
      let bestScore = 0;
      let bestBase = false;
      for (const el of rows) {
        const raw = el.textContent || '';
        const sc = scoreText(raw);
        if (!sc) continue;
        const isBase = !/\\+\\s*[1-9]\\d*/.test(norm(raw));
        if (sc > bestScore || (sc === bestScore && isBase && !bestBase)) {
          best = el;
          bestScore = sc;
          bestBase = isBase;
        }
      }
      return best;
    };
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const waitFor = async (fn, timeoutMs, stepMs = 60) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const value = fn();
        if (value) return value;
        await sleep(stepMs);
      }
      return null;
    };
    const isVisible = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const setInputVal = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, String(val));
      else el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    if (!document.querySelector('.toolbar') && !document.querySelector('.mkt-modal')) {
      return { ok: false, reason: 'not_in_game' };
    }

    let menuOpenedByUs = false;
    try {
      if (!document.querySelector('.mkt-modal')) {
        const directBtn = Array.from(document.querySelectorAll('button[data-tool-id="market"]')).find(isVisible);
        if (directBtn) {
          directBtn.click();
        } else {
          const menuBtn = Array.from(document.querySelectorAll('button[data-menu-id="comercio"], button[data-tour-members~="market"]')).find(isVisible);
          if (!menuBtn) return { ok: false, reason: 'market_menu_not_found' };
          menuBtn.click();
          menuOpenedByUs = true;
          const item = await waitFor(
            () => Array.from(document.querySelectorAll('.toolbar-menu-item[data-tool-id="market"], button[data-tool-id="market"]')).find(isVisible),
            1500
          );
          if (!item) return { ok: false, reason: 'market_item_not_found' };
          item.click();
          menuOpenedByUs = false;
        }
        const opened = await waitFor(() => document.querySelector('.mkt-modal'), 2800);
        if (!opened) return { ok: false, reason: 'market_open_timeout' };
      }

      const modal = document.querySelector('.mkt-modal');
      if (modal.querySelector('.mkt-closed-banner')) {
        return { ok: false, reason: 'market_closed', message: 'O mercado está fechado no momento.' };
      }

      const buyTab = await waitFor(() => modal.querySelector('.mkt-toptabs [data-tab="buy"]'), 1500);
      if (buyTab && !buyTab.classList.contains('on')) {
        buyTab.click();
        await sleep(160);
      }

      // Garante categoria "Todas" (saindo do modo Pokémon se estiver selecionado)
      const firstCat = modal.querySelector('.mkt-catcol .mkt-catbtn');
      if (firstCat && !firstCat.classList.contains('on')) {
        firstCat.click();
        await sleep(160);
      }

      // Sai da tela de detalhe do item anterior (.mkt-iview) clicando no botão voltar oficial (.mkt-ihead-back)
      if (modal.querySelector('.mkt-iview') || modal.querySelector('.mkt-ihead')) {
        const backSpan = modal.querySelector('.mkt-ihead .mkt-ihead-back');
        const backBtn = (backSpan && backSpan.closest('button')) || modal.querySelector('.mkt-ihead button');
        if (backBtn) {
          backBtn.click();
          await waitFor(() => !modal.querySelector('.mkt-iview'), 1500);
          await sleep(100);
        }
      }

      // Se houver filtro de espécie (Pokémon), limpa também
      const clearBtn = modal.querySelector('.mkt-clear-filter');
      if (clearBtn && isVisible(clearBtn)) {
        clearBtn.click();
        await sleep(140);
      }

      const searchInput = await waitFor(
        () => modal.querySelector('.mkt-shop .mkt-vitrine-search-slot input.mkt-search'),
        1800
      );
      if (!searchInput) return { ok: false, reason: 'search_input_not_found', message: 'Barra de busca do Mercado não apareceu.' };

      const queries = (Array.isArray(cfg.searchQueries) && cfg.searchQueries.length) ? cfg.searchQueries : [cfg.itemName];
      const findSuggestion = () => pickBestRow(Array.from(modal.querySelectorAll('.mkt-vitrine-suggestions .mkt-item-row')));

      let row = null;
      for (let i = 0; i < queries.length; i++) {
        searchInput.focus();
        if (searchInput._valueTracker) {
          searchInput._valueTracker.setValue('__mkt_reset__' + i);
        }
        setInputVal(searchInput, queries[i]);
        await sleep(250);
        row = await waitFor(findSuggestion, i === 0 ? 1400 : 900);
        if (row) break;
      }

      if (!row) {
        return { ok: false, reason: 'item_not_found_in_market', message: 'Item não encontrado na busca do Mercado.' };
      }

      row.click();
      const confirmed = await waitFor(() => {
        const h3 = modal.querySelector('.mkt-iview .mkt-ihead h3');
        if (!h3) return null;
        return scoreText(h3.textContent || '') > 0 ? h3 : null;
      }, 1500);
      if (!confirmed) {
        return { ok: false, reason: 'item_not_found_in_market', message: 'O item não abriu corretamente no Mercado.' };
      }
      return { ok: true, selected: true };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try {
        if (menuOpenedByUs) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
    }
  })()`;
}

module.exports = {
  LIQUIDITY_LABELS,
  LIQUIDITY_RANK,
  LIQUIDITY_WEIGHT,
  MARKET_CACHE_VERSION,
  analyzeMarketItems,
  buildBagSellOpportunities,
  buildDropSourcesByItem,
  buildGoToAnyHuntScript,
  buildListItemOnMarketScript,
  buildSearchItemInGameMarketScript,
  canonicalSpeciesName,
  estimateListingAgeHours,
  matchMarketItemText,
  parseMedalItemId,
  rankMoneyHunts,
  resolveMarketSearchSpec,
  scoreMarketItemText,
  titleFromItemId,
};
