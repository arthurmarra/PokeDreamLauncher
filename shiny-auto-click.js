'use strict';

const SHINY_CLICK_MIN_DELAY_MS = 180;
const SHINY_CLICK_MAX_DELAY_MS = 350;
const SHINY_CLICK_SCAN_INTERVAL_MS = 250;
const SHINY_CLICK_RETRY_MS = 600;

function normalizeShinyAutoClickSettings(raw) {
  return {
    enabled: raw && typeof raw === 'object' ? raw.enabled !== false : true,
  };
}

function clampMs(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : fallback;
}

function buildShinyAutoClickScript(options = {}) {
  const minDelayMs = clampMs(options.minDelayMs, SHINY_CLICK_MIN_DELAY_MS);
  const maxDelayMs = Math.max(minDelayMs, clampMs(options.maxDelayMs, SHINY_CLICK_MAX_DELAY_MS));
  const cfg = {
    enabled: options.enabled !== false,
    minDelayMs,
    maxDelayMs,
    scanIntervalMs: Math.max(50, clampMs(options.scanIntervalMs, SHINY_CLICK_SCAN_INTERVAL_MS)),
    retryMs: Math.max(50, clampMs(options.retryMs, SHINY_CLICK_RETRY_MS)),
  };

  return `(() => {
    const cfg = ${JSON.stringify(cfg)};
    const key = '__pokeLauncherShinyAutoClick';
    let state = window[key];
    if (!state || typeof state !== 'object') {
      state = {
        enabled: false,
        minDelayMs: cfg.minDelayMs,
        maxDelayMs: cfg.maxDelayMs,
        scanIntervalMs: cfg.scanIntervalMs,
        retryMs: cfg.retryMs,
        observer: null,
        intervalId: null,
        timers: new Set(),
        handled: new WeakSet(),
      };
      window[key] = state;
    }

    const isVisible = (el) => {
      if (!el || !el.isConnected || el.disabled) return false;
      const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      return !!(r && r.width > 0 && r.height > 0);
    };

    const findTargetButton = () => {
      const primary = document.querySelector('.shiny-corpse-modal button.shiny-corpse-modal-body');
      if (primary) return primary;
      return document.querySelector('.shiny-corpse-modal button[type="button"], .shiny-corpse-modal button');
    };

    const trackTimeout = (fn, delay) => {
      const id = setTimeout(() => {
        state.timers.delete(id);
        fn();
      }, delay);
      state.timers.add(id);
      return id;
    };

    const scheduleClick = (btn) => {
      if (!state.enabled || !btn || state.handled.has(btn) || !isVisible(btn)) return;
      state.handled.add(btn);
      const span = Math.max(1, state.maxDelayMs - state.minDelayMs + 1);
      const delay = state.minDelayMs + Math.floor(Math.random() * span);
      trackTimeout(() => {
        if (!state.enabled || !isVisible(btn)) return;
        try { btn.click(); } catch {}
        try {
          if (window.pokeLauncherHud && typeof window.pokeLauncherHud.notifyShinyCorpseClick === 'function') {
            window.pokeLauncherHud.notifyShinyCorpseClick();
          }
        } catch {}
        trackTimeout(() => {
          if (!state.enabled || !isVisible(btn)) return;
          try { btn.click(); } catch {}
        }, state.retryMs);
      }, delay);
    };

    const scan = () => {
      scheduleClick(findTargetButton());
    };

    const stop = () => {
      state.enabled = false;
      if (state.observer) {
        try { state.observer.disconnect(); } catch {}
        state.observer = null;
      }
      if (state.intervalId != null) {
        clearInterval(state.intervalId);
        state.intervalId = null;
      }
      for (const id of state.timers) {
        clearTimeout(id);
      }
      state.timers.clear();
    };

    const start = () => {
      const root = document.body || document.documentElement;
      if (!state.observer && typeof MutationObserver === 'function' && root) {
        state.observer = new MutationObserver(() => scan());
        state.observer.observe(root, { childList: true, subtree: true });
      }
      if (state.intervalId == null) {
        state.intervalId = setInterval(() => scan(), state.scanIntervalMs);
      }
      scan();
    };

    state.minDelayMs = cfg.minDelayMs;
    state.maxDelayMs = cfg.maxDelayMs;
    state.scanIntervalMs = cfg.scanIntervalMs;
    state.retryMs = cfg.retryMs;

    if (cfg.enabled) {
      state.enabled = true;
      start();
      return true;
    }

    stop();
    return false;
  })()`;
}

module.exports = {
  SHINY_CLICK_MAX_DELAY_MS,
  SHINY_CLICK_MIN_DELAY_MS,
  SHINY_CLICK_RETRY_MS,
  SHINY_CLICK_SCAN_INTERVAL_MS,
  buildShinyAutoClickScript,
  normalizeShinyAutoClickSettings,
};
