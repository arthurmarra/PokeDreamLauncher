'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AUTO_BUY_CATEGORIES,
  AUTO_BUY_ITEMS,
  AUTO_BUY_MAX_QTY,
  buildShopBuyScript,
  getAutoBuyItem,
  normalizeAutoBuySettings,
  pickAutoBuyTarget,
} = require('../auto-buy');

test('AUTO_BUY_ITEMS exposes all 11 shop items with valid categories and prices', () => {
  assert.equal(AUTO_BUY_ITEMS.length, 11);
  assert.deepEqual(AUTO_BUY_CATEGORIES.map((c) => c.id), ['ball', 'potion', 'revive']);
  const validCategories = new Set(['ball', 'potion', 'revive']);
  for (const item of AUTO_BUY_ITEMS) {
    assert.ok(validCategories.has(item.category), `invalid category for ${item.id}`);
    assert.ok(item.unitPrice > 0, `invalid price for ${item.id}`);
    assert.ok(Array.isArray(item.matchNames) && item.matchNames.length >= 1);
  }
  assert.equal(getAutoBuyItem('small_potion').unitPrice, 5);
  assert.equal(getAutoBuyItem('divine_potion').duoOnly, true);
  assert.equal(getAutoBuyItem('revive').unitPrice, 300);
  assert.deepEqual(getAutoBuyItem('duo_revive').matchNames, ['revive supreme', 'duo revive']);
});

test('normalizeAutoBuySettings returns 4 disabled slots with all 11 items and clamps values', () => {
  const defaults = normalizeAutoBuySettings(null);
  assert.deepEqual(Object.keys(defaults.slots).sort(), ['1', '2', '3', '4']);
  for (const slot of ['1', '2', '3', '4']) {
    for (const item of AUTO_BUY_ITEMS) {
      const rule = defaults.slots[slot][item.id];
      assert.equal(rule.enabled, false);
      assert.equal(rule.min, item.defaultMin);
      assert.equal(rule.qty, item.defaultQty);
    }
    assert.equal(defaults.slots[slot].revive.min, 5);
    assert.equal(defaults.slots[slot].revive.qty, 20);
    assert.equal(defaults.slots[slot].duo_revive.min, 5);
    assert.equal(defaults.slots[slot].duo_revive.qty, 20);
  }

  const custom = normalizeAutoBuySettings({
    slots: {
      1: {
        poke_ball: { enabled: true, min: 0, qty: 999999 },
        ultra_ball: { enabled: 'yes', min: 350.6, qty: 1500 },
        hyper_potion: { enabled: true, min: 300, qty: 2000 },
        revive: { enabled: true, min: 10, qty: 50 },
      },
      2: {
        ultra_ball: { enabled: true, min: 150, qty: 500 },
        duo_revive: { enabled: true, min: 3, qty: 15 },
      },
    },
  });
  assert.equal(custom.slots['1'].poke_ball.enabled, true);
  assert.equal(custom.slots['1'].poke_ball.min, 1);
  assert.equal(custom.slots['1'].poke_ball.qty, AUTO_BUY_MAX_QTY);
  assert.equal(custom.slots['1'].ultra_ball.enabled, false);
  assert.equal(custom.slots['1'].hyper_potion.enabled, true);
  assert.equal(custom.slots['1'].hyper_potion.min, 300);
  assert.equal(custom.slots['1'].hyper_potion.qty, 2000);
  assert.equal(custom.slots['1'].revive.enabled, true);
  assert.equal(custom.slots['1'].revive.qty, 50);
  assert.equal(custom.slots['2'].duo_revive.enabled, true);
  assert.equal(custom.slots['2'].duo_revive.qty, 15);
});

test('pickAutoBuyTarget handles balls, potions, revives, gold clamping, fallback, and cooldowns', () => {
  const settings = normalizeAutoBuySettings({
    slots: {
      1: {
        poke_ball: { enabled: true, min: 200, qty: 1000 },
        ultra_ball: { enabled: true, min: 200, qty: 1000 },
      },
    },
  }).slots['1'];

  // Stock above min -> null
  assert.equal(pickAutoBuyTarget({
    slotSettings: settings,
    bag: { poke_ball: 250, ultra_ball: 300 },
    money: 50000,
  }), null);

  // Triggers poke_ball and clamps qty to affordable gold (550 / 10 = 55)
  const clamped = pickAutoBuyTarget({
    slotSettings: settings,
    bag: { poke_ball: 50, ultra_ball: 500 },
    money: 550,
  });
  assert.equal(clamped.noGold, false);
  assert.equal(clamped.itemId, 'poke_ball');
  assert.equal(clamped.effectiveQty, 55);

  // Potions & revives
  const healSettings = normalizeAutoBuySettings({
    slots: {
      1: {
        hyper_potion: { enabled: true, min: 200, qty: 500 },
        ultimate_potion: { enabled: true, min: 100, qty: 200 },
        supreme_potion: { enabled: true, min: 50, qty: 100 },
        divine_potion: { enabled: true, min: 50, qty: 100 },
        revive: { enabled: true, min: 10, qty: 25 },
        duo_revive: { enabled: true, min: 5, qty: 15 },
      },
    },
  }).slots['1'];

  const hyper = pickAutoBuyTarget({
    slotSettings: healSettings,
    bag: { hyper_potion: 50, ultimate_potion: 200, supreme_potion: 100, divine_potion: 100, revive: 20, duo_revive: 10 },
    money: 1200,
  });
  assert.equal(hyper.itemId, 'hyper_potion');
  assert.equal(hyper.effectiveQty, 100); // 1200 / 12 = 100

  const revivePick = pickAutoBuyTarget({
    slotSettings: healSettings,
    bag: { hyper_potion: 500, ultimate_potion: 200, supreme_potion: 100, divine_potion: 100, revive: 2, duo_revive: 10 },
    money: 1500,
  });
  assert.equal(revivePick.itemId, 'revive');
  assert.equal(revivePick.effectiveQty, 5); // 1500 / 300 = 5

  // If revive (300 gold) cannot be afforded, still picks small_potion (5 gold) if low and affordable
  const skipToPotion = pickAutoBuyTarget({
    slotSettings: normalizeAutoBuySettings({
      slots: {
        1: {
          small_potion: { enabled: true, min: 50, qty: 100 },
          revive: { enabled: true, min: 10, qty: 20 },
        },
      },
    }).slots['1'],
    bag: { small_potion: 10, revive: 0 },
    money: 100,
  });
  assert.equal(skipToPotion.noGold, false);
  assert.equal(skipToPotion.itemId, 'small_potion');
  assert.equal(skipToPotion.effectiveQty, 20);

  // In-flight and cooldown block
  assert.equal(pickAutoBuyTarget({
    slotSettings: settings,
    bag: { poke_ball: 0, ultra_ball: 0 },
    money: 50000,
    runtime: { inFlight: true, cooldownUntil: 0 },
  }), null);
  assert.equal(pickAutoBuyTarget({
    slotSettings: settings,
    bag: { poke_ball: 0, ultra_ball: 0 },
    money: 50000,
    now: 1000,
    runtime: { inFlight: false, cooldownUntil: 5000 },
  }), null);
});

test('buildShopBuyScript produces valid JS with exact-name guards for revive and duo_revive', () => {
  const reviveScript = buildShopBuyScript({ matchName: 'revive', matchNames: ['revive'], qty: 20 });
  assert.doesNotThrow(() => new Function(`return (${reviveScript});`));
  assert.match(reviveScript, /"itemId":"revive"/);
  assert.match(reviveScript, /"matchNames":\["revive"\]/);
  assert.match(reviveScript, /\.mart-win/);
  assert.match(reviveScript, /data-item/);
  assert.match(reviveScript, /data-act="buy"/);
  assert.match(reviveScript, /\.mart-box\[data-layer="buy"\]/);
  assert.match(reviveScript, /data-act="yes"/);
  assert.match(reviveScript, /_valueTracker/);
  assert.match(reviveScript, /\.sellmon-scrim:not\(\.msf-scrim\)/);
  assert.match(reviveScript, /detName !== selectedName/);
  assert.match(reviveScript, /confirmTitle\.includes\('revive supreme'\)/);

  const duoReviveScript = buildShopBuyScript({
    matchName: 'revive supreme',
    matchNames: ['revive supreme', 'duo revive'],
    qty: 99999,
  });
  assert.doesNotThrow(() => new Function(`return (${duoReviveScript});`));
  assert.match(duoReviveScript, /"itemId":"duo_revive"/);
  assert.match(duoReviveScript, /"matchNames":\["revive supreme","duo revive"\]/);
  assert.match(duoReviveScript, /"qty":50000/);
  assert.match(duoReviveScript, /npcshop-tag/);
});
