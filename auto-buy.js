'use strict';

const AUTO_BUY_MAX_QTY = 50000;
const AUTO_BUY_MAX_MIN = 1000000;
const AUTO_BUY_COOLDOWN_MS = 15000;
const AUTO_BUY_RETRY_MS = 30000;
const AUTO_BUY_NO_GOLD_COOLDOWN_MS = 60000;
const AUTO_BUY_SLOTS = Object.freeze([1, 2, 3, 4]);

const AUTO_BUY_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'ball', label: 'Pokébolas' }),
  Object.freeze({ id: 'potion', label: 'Poções' }),
  Object.freeze({ id: 'revive', label: 'Revives' }),
]);

const AUTO_BUY_ITEMS = Object.freeze([
  Object.freeze({
    id: 'poke_ball',
    category: 'ball',
    label: 'Poké Ball',
    matchName: 'poke ball',
    matchNames: Object.freeze(['poke ball']),
    unitPrice: 10,
    detail: 'captura ×1',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'ultra_ball',
    category: 'ball',
    label: 'Ultra Ball',
    matchName: 'ultra ball',
    matchNames: Object.freeze(['ultra ball']),
    unitPrice: 130,
    detail: 'captura ×4',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'small_potion',
    category: 'potion',
    label: 'Small Potion',
    matchName: 'small potion',
    matchNames: Object.freeze(['small potion']),
    unitPrice: 5,
    detail: 'cura 100 HP',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'hyper_potion',
    category: 'potion',
    label: 'Hyper Potion',
    matchName: 'hyper potion',
    matchNames: Object.freeze(['hyper potion']),
    unitPrice: 12,
    detail: 'cura 250 HP',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'great_potion',
    category: 'potion',
    label: 'Great Potion',
    matchName: 'great potion',
    matchNames: Object.freeze(['great potion']),
    unitPrice: 24,
    detail: 'cura 500 HP',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'ultra_potion',
    category: 'potion',
    label: 'Ultra Potion',
    matchName: 'ultra potion',
    matchNames: Object.freeze(['ultra potion']),
    unitPrice: 42,
    detail: 'cura 1.000 HP',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'ultimate_potion',
    category: 'potion',
    label: 'Ultimate Potion',
    matchName: 'ultimate potion',
    matchNames: Object.freeze(['ultimate potion']),
    unitPrice: 75,
    detail: 'cura 2.000 HP',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'supreme_potion',
    category: 'potion',
    label: 'Supreme Potion',
    matchName: 'supreme potion',
    matchNames: Object.freeze(['supreme potion']),
    unitPrice: 140,
    detail: 'cura 4.000 HP · Secret Place',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: true,
  }),
  Object.freeze({
    id: 'divine_potion',
    category: 'potion',
    label: 'Divine Potion',
    matchName: 'divine potion',
    matchNames: Object.freeze(['divine potion']),
    unitPrice: 200,
    detail: 'cura 6.000 HP · Secret Place',
    defaultMin: 200,
    defaultQty: 1000,
    duoOnly: true,
  }),
  Object.freeze({
    id: 'revive',
    category: 'revive',
    label: 'Revive',
    matchName: 'revive',
    matchNames: Object.freeze(['revive']),
    unitPrice: 300,
    detail: 'revive desmaiado',
    defaultMin: 5,
    defaultQty: 20,
    duoOnly: false,
  }),
  Object.freeze({
    id: 'duo_revive',
    category: 'revive',
    label: 'Revive Supreme',
    matchName: 'revive supreme',
    matchNames: Object.freeze(['revive supreme', 'duo revive']),
    unitPrice: 300,
    detail: 'revive · Secret Place',
    defaultMin: 5,
    defaultQty: 20,
    duoOnly: true,
  }),
]);

function getAutoBuyItem(itemId) {
  return AUTO_BUY_ITEMS.find((item) => item.id === itemId) || null;
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeMatchName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

function normalizeAutoBuySettings(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawSlots = source.slots && typeof source.slots === 'object' && !Array.isArray(source.slots) ? source.slots : {};
  const slots = {};

  for (const slot of AUTO_BUY_SLOTS) {
    const slotKey = String(slot);
    const rawSlot = rawSlots[slotKey] && typeof rawSlots[slotKey] === 'object' && !Array.isArray(rawSlots[slotKey])
      ? rawSlots[slotKey]
      : {};
    const entry = {};
    for (const item of AUTO_BUY_ITEMS) {
      const rule = rawSlot[item.id] && typeof rawSlot[item.id] === 'object' && !Array.isArray(rawSlot[item.id])
        ? rawSlot[item.id]
        : {};
      entry[item.id] = {
        enabled: rule.enabled === true,
        min: clampInt(rule.min, 1, AUTO_BUY_MAX_MIN, item.defaultMin),
        qty: clampInt(rule.qty, 1, AUTO_BUY_MAX_QTY, item.defaultQty),
      };
    }
    slots[slotKey] = entry;
  }

  return { slots };
}

function pickAutoBuyTarget({ slotSettings, bag, money, now = Date.now(), runtime = null } = {}) {
  if (!slotSettings || typeof slotSettings !== 'object') return null;
  if (!bag || typeof bag !== 'object' || money == null || !Number.isFinite(Number(money))) return null;
  if (runtime && (runtime.inFlight || (runtime.cooldownUntil && Number(now) < Number(runtime.cooldownUntil)))) {
    return null;
  }

  const availableGold = Math.max(0, Number(money) || 0);
  let noGoldCandidate = null;

  for (const item of AUTO_BUY_ITEMS) {
    const rule = slotSettings[item.id];
    if (!rule || rule.enabled !== true) continue;

    const current = Math.max(0, Math.floor(Number(bag[item.id]) || 0));
    const min = clampInt(rule.min, 1, AUTO_BUY_MAX_MIN, item.defaultMin);
    const qty = clampInt(rule.qty, 1, AUTO_BUY_MAX_QTY, item.defaultQty);

    if (current >= min) continue;

    const maxAffordable = Math.min(AUTO_BUY_MAX_QTY, Math.floor(availableGold / item.unitPrice));
    if (maxAffordable < 1) {
      if (!noGoldCandidate) {
        noGoldCandidate = {
          noGold: true,
          itemId: item.id,
          label: item.label,
          current,
          min,
          unitPrice: item.unitPrice,
        };
      }
      continue;
    }

    return {
      noGold: false,
      itemId: item.id,
      label: item.label,
      matchName: item.matchName,
      matchNames: item.matchNames,
      requestedQty: qty,
      effectiveQty: Math.min(qty, maxAffordable),
      current,
      min,
      unitPrice: item.unitPrice,
    };
  }

  return noGoldCandidate;
}

function buildShopBuyScript({ itemId, matchName, matchNames, qty }) {
  const candidates = Array.isArray(matchNames) && matchNames.length ? matchNames : [matchName];
  const normalizedNames = [...new Set(candidates.map(normalizeMatchName).filter(Boolean))];
  let resolvedItemId = typeof itemId === 'string' && itemId.trim() ? itemId.trim() : '';
  if (!resolvedItemId && normalizedNames.length) {
    const matched = AUTO_BUY_ITEMS.find((item) => item.matchNames.some((n) => normalizedNames.includes(normalizeMatchName(n))));
    if (matched) resolvedItemId = matched.id;
  }
  const target = {
    itemId: resolvedItemId,
    matchNames: normalizedNames,
    qty: clampInt(qty, 1, AUTO_BUY_MAX_QTY, 1),
    maxQty: AUTO_BUY_MAX_QTY,
  };

  return `(async () => {
    const cfg = ${JSON.stringify(target)};
    const norm = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').trim().toLowerCase();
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
    const getBaseText = (el) => {
      if (!el) return '';
      const clone = el.cloneNode(true);
      clone.querySelectorAll('.npcshop-tag').forEach((tag) => tag.remove());
      return norm(clone.textContent);
    };
    const setInputVal = (el, val) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, String(val));
      else el.value = String(val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    if (!document.querySelector('.toolbar') && !document.querySelector('.mart-win, .npcshop-win')) {
      return { ok: false, reason: 'not_in_game' };
    }
    if (document.querySelector('.sellmon-scrim:not(.msf-scrim), .confirm-dialog-card')) {
      return { ok: false, reason: 'busy_dialog' };
    }

    const wasShopOpen = !!document.querySelector('.mart-win, .npcshop-win');
    let menuOpenedByUs = false;

    try {
      if (!wasShopOpen) {
        const directBtn = Array.from(document.querySelectorAll('.toolbar button[data-tool-id="shop"]')).find(isVisible);
        if (directBtn) {
          directBtn.click();
        } else {
          const menuBtn = Array.from(document.querySelectorAll('button[data-menu-id="comercio"], button[data-tour-members~="shop"]')).find(isVisible);
          if (!menuBtn) return { ok: false, reason: 'shop_button_not_found' };
          menuBtn.click();
          menuOpenedByUs = true;
          const shopItem = await waitFor(
            () => Array.from(document.querySelectorAll('.toolbar-menu-item[data-tool-id="shop"], .toolbar-mainmenu-item[data-tool-id="shop"], button[data-tool-id="shop"]')).find(isVisible),
            1500
          );
          if (!shopItem) return { ok: false, reason: 'shop_menu_item_not_found' };
          shopItem.click();
          menuOpenedByUs = false;
        }

        const opened = await waitFor(() => document.querySelector('.mart-win, .npcshop-win'), 2500);
        if (!opened) return { ok: false, reason: 'shop_open_timeout' };
      }

      const martWin = document.querySelector('.mart-win');
      if (martWin) {
        const staleCancel = martWin.querySelector('.mart-box[data-layer="buy"] button[data-act="no"]');
        if (staleCancel) {
          staleCancel.click();
          await sleep(100);
        }

        const buyTab = await waitFor(
          () => martWin.querySelector('.msf-tab[data-tab="buy"], [data-tour="shop-tab-buy"]'),
          1200
        );
        if (buyTab && buyTab.getAttribute('aria-selected') !== 'true') {
          buyTab.click();
          await waitFor(() => martWin.querySelector('.msf-body[data-view="buy"]'), 1000);
          await sleep(100);
        }

        const findCard = () => {
          const cards = Array.from(martWin.querySelectorAll('.msf-body[data-view="buy"] button.mart-card, button.mart-card'));
          if (cfg.itemId) {
            const byId = cards.find((el) => el.getAttribute('data-item') === cfg.itemId);
            if (byId) return byId;
          }
          return cards.find((el) => {
            const nameEl = el.querySelector('b');
            return cfg.matchNames.includes(norm(nameEl && nameEl.textContent));
          }) || null;
        };

        const card = await waitFor(findCard, 1500);
        if (!card) return { ok: false, reason: 'item_not_found' };

        const selectedName = norm((card.querySelector('b') || {}).textContent);
        if (card.getAttribute('aria-pressed') !== 'true') {
          card.click();
          await waitFor(() => card.getAttribute('aria-pressed') === 'true', 1000);
          await sleep(60);
        }

        const detail = await waitFor(() => martWin.querySelector('.mart-pn.mart-buy'), 1200);
        if (!detail) return { ok: false, reason: 'detail_not_ready' };

        const input = await waitFor(() => {
          const detName = norm((detail.querySelector('.mart-he .mart-name') || {}).textContent);
          if (selectedName && detName && detName !== selectedName && !cfg.matchNames.includes(detName)) return null;
          return detail.querySelector('.mart-step input[inputmode="numeric"]');
        }, 1200);
        if (!input) return { ok: false, reason: 'detail_not_ready' };

        if (input.disabled || detail.querySelector('.mart-hint.bad')) {
          return { ok: false, reason: 'no_gold' };
        }

        const readQty = () => {
          const digits = String(input.value || '').replace(/\\D+/g, '');
          return digits ? parseInt(digits, 10) : NaN;
        };

        input.focus();
        if (input._valueTracker) input._valueTracker.setValue('__shop_reset__');
        setInputVal(input, String(cfg.qty));
        await sleep(150);
        let actualQty = readQty();
        if (!Number.isFinite(actualQty) || actualQty < 1 || actualQty > cfg.qty) {
          if (input._valueTracker) input._valueTracker.setValue('__shop_reset_2__');
          setInputVal(input, String(cfg.qty));
          await sleep(150);
          actualQty = readQty();
        }
        if (!Number.isFinite(actualQty) || actualQty < 1 || actualQty > cfg.qty) {
          return { ok: false, reason: 'qty_set_failed', actualQty: input.value };
        }

        const buyBtn = await waitFor(() => {
          const btn = detail.querySelector('button[data-act="buy"]');
          return btn && !btn.disabled ? btn : null;
        }, 1000);
        if (!buyBtn) return { ok: false, reason: 'buy_button_disabled' };
        buyBtn.click();

        const confirmBox = await waitFor(() => martWin.querySelector('.mart-box[data-layer="buy"]'), 2200);
        if (!confirmBox) return { ok: false, reason: 'confirm_dialog_timeout' };

        const confirmNameEl = confirmBox.querySelector('.mart-confirm .mart-name');
        const confirmTitle = norm(confirmNameEl && confirmNameEl.textContent);
        const detNameNorm = norm((detail.querySelector('.mart-he .mart-name') || {}).textContent);
        const expectedNames = Array.from(new Set([...cfg.matchNames, selectedName, detNameNorm].filter(Boolean)));
        const isPlainRevive = cfg.itemId === 'revive' || (selectedName === 'revive' && cfg.itemId !== 'duo_revive');
        const matchesConfirm = expectedNames.some((nm) => confirmTitle.includes(nm))
          && (!isPlainRevive || (!confirmTitle.includes('revive supreme') && !confirmTitle.includes('duo revive')));
        if (!matchesConfirm) {
          const cancelBtn = confirmBox.querySelector('button[data-act="no"]');
          if (cancelBtn) cancelBtn.click();
          return { ok: false, reason: 'confirm_item_mismatch', title: confirmNameEl ? confirmNameEl.textContent : '' };
        }

        const confirmBtn = confirmBox.querySelector('button[data-act="yes"]');
        if (!confirmBtn) return { ok: false, reason: 'confirm_button_not_found' };
        await sleep(80);
        confirmBtn.click();

        const closedConfirm = await waitFor(() => !martWin.querySelector('.mart-box[data-layer="buy"]'), 2500);
        if (!closedConfirm) return { ok: false, reason: 'confirm_close_timeout' };

        await sleep(250);
        const toastEl = martWin.querySelector('.mart-toast');
        const flashText = toastEl ? String(toastEl.textContent || '').trim() : '';
        return {
          ok: true,
          qty: actualQty,
          flashText,
          reason: null,
        };
      }

      const buyTab = await waitFor(() => document.querySelector('.npcshop-win [data-tour="shop-tab-buy"]'), 1200);
      if (buyTab && buyTab.getAttribute('aria-selected') !== 'true') {
        buyTab.click();
        await sleep(120);
      }

      const searchInput = document.querySelector('.npcshop-win .npcshop-search');
      if (searchInput && searchInput.value) {
        setInputVal(searchInput, '');
        await sleep(80);
      }

      const firstChip = document.querySelector('.npcshop-win .npcshop-chip');
      if (firstChip && !firstChip.classList.contains('on')) {
        firstChip.click();
        await sleep(100);
      }

      const findRow = () => Array.from(document.querySelectorAll('.npcshop-win .npcshop-list .npcshop-row')).find((row) => {
        const nameEl = row.querySelector('.npcshop-row-name');
        return cfg.matchNames.includes(norm(nameEl && nameEl.textContent));
      });
      const row = await waitFor(findRow, 1200);
      if (!row) return { ok: false, reason: 'item_not_found' };

      const selectedName = norm((row.querySelector('.npcshop-row-name') || {}).textContent);
      if (!row.classList.contains('on')) {
        row.click();
      }

      const input = await waitFor(() => {
        const nameEl = document.querySelector('.npcshop-win .npcshop-det .npcshop-det-name');
        const detName = getBaseText(nameEl);
        if (detName !== selectedName) return null;
        return document.querySelector('.npcshop-win .npcshop-det .npcshop-step input[inputmode="numeric"]');
      }, 1200);
      if (!input) return { ok: false, reason: 'detail_not_ready' };

      const factValues = document.querySelectorAll('.npcshop-win .npcshop-det .npcshop-facts .npcshop-fact b');
      const canBuyRaw = factValues.length >= 3 ? String(factValues[2].textContent || '').replace(/\\D+/g, '') : '';
      const canBuy = canBuyRaw ? parseInt(canBuyRaw, 10) : NaN;
      const effectiveQty = Math.min(cfg.qty, Number.isFinite(canBuy) ? canBuy : cfg.qty, cfg.maxQty);
      if (!Number.isFinite(effectiveQty) || effectiveQty < 1) {
        return { ok: false, reason: 'no_gold' };
      }

      setInputVal(input, String(effectiveQty));
      await sleep(150);
      if (Number(input.value) !== effectiveQty) {
        setInputVal(input, String(effectiveQty));
        await sleep(120);
      }
      if (Number(input.value) !== effectiveQty) {
        return { ok: false, reason: 'qty_set_failed', actualQty: input.value };
      }

      const buyBtn = await waitFor(() => {
        const btn = document.querySelector('.npcshop-win .npcshop-det .shop-buy-btn');
        return btn && !btn.disabled ? btn : null;
      }, 800);
      if (!buyBtn) return { ok: false, reason: 'buy_button_disabled' };
      buyBtn.click();

      const confirmBtn = await waitFor(
        () => document.querySelector('.npcshop-confirm-dialog .shop-buy-btn'),
        2200
      );
      if (!confirmBtn) return { ok: false, reason: 'confirm_dialog_timeout' };

      const titleEl = document.querySelector('.npcshop-confirm-dialog .confirm-dialog-title');
      const bolds = titleEl ? Array.from(titleEl.querySelectorAll('b')).map((el) => norm(el.textContent)) : [];
      const confirmTitle = norm(titleEl && titleEl.textContent);
      const exactBoldMatch = bolds.includes(selectedName);
      const fallbackMatch = !bolds.length
        && confirmTitle.includes(selectedName)
        && (selectedName !== 'revive' || (!confirmTitle.includes('revive supreme') && !confirmTitle.includes('duo revive')));
      if (!exactBoldMatch && !fallbackMatch) {
        const cancelBtn = document.querySelector('.npcshop-confirm-dialog .shop-sell-alt');
        if (cancelBtn) cancelBtn.click();
        return { ok: false, reason: 'confirm_item_mismatch', title: titleEl ? titleEl.textContent : '' };
      }

      await sleep(80);
      confirmBtn.click();

      const closedConfirm = await waitFor(() => !document.querySelector('.npcshop-confirm-dialog'), 2500);
      if (!closedConfirm) return { ok: false, reason: 'confirm_close_timeout' };

      await sleep(250);
      const flashEl = document.querySelector('.npcshop-win .npcshop-flash');
      const flashText = flashEl ? String(flashEl.textContent || '').trim() : '';
      const flashIsErr = !!(flashEl && flashEl.classList.contains('err'));

      return {
        ok: !flashIsErr,
        qty: effectiveQty,
        flashText,
        reason: flashIsErr ? 'shop_error' : null,
      };
    } catch (err) {
      return { ok: false, reason: 'script_error', error: err && err.message ? err.message : String(err) };
    } finally {
      try {
        const strayMartCancel = document.querySelector('.mart-box[data-layer="buy"] button[data-act="no"]');
        if (strayMartCancel) strayMartCancel.click();
      } catch {}
      try {
        const strayCancel = document.querySelector('.npcshop-confirm-dialog .shop-sell-alt');
        if (strayCancel) strayCancel.click();
      } catch {}
      try {
        if (menuOpenedByUs && document.querySelector('.toolbar-menu')) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } catch {}
      try {
        if (!wasShopOpen) {
          await sleep(120);
          const closeBtn = document.querySelector('.mart-win > .msf-head > button[data-act="close"], .mart-win .msf-head .msf-x:last-of-type, .npcshop-win .modal-close');
          if (closeBtn) closeBtn.click();
        }
      } catch {}
    }
  })()`;
}

module.exports = {
  AUTO_BUY_CATEGORIES,
  AUTO_BUY_COOLDOWN_MS,
  AUTO_BUY_ITEMS,
  AUTO_BUY_MAX_MIN,
  AUTO_BUY_MAX_QTY,
  AUTO_BUY_NO_GOLD_COOLDOWN_MS,
  AUTO_BUY_RETRY_MS,
  AUTO_BUY_SLOTS,
  buildShopBuyScript,
  getAutoBuyItem,
  normalizeAutoBuySettings,
  pickAutoBuyTarget,
};
