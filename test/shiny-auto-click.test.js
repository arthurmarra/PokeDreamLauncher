'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {
  SHINY_CLICK_MAX_DELAY_MS,
  SHINY_CLICK_MIN_DELAY_MS,
  SHINY_CLICK_RETRY_MS,
  SHINY_CLICK_SCAN_INTERVAL_MS,
  buildShinyAutoClickScript,
  normalizeShinyAutoClickSettings,
} = require('../shiny-auto-click');

function createDomSandbox() {
  let targetButton = null;
  let observerCallback = null;
  let observerDisconnected = false;
  let notifyCount = 0;
  let nextTimerId = 1;
  const timeouts = new Map();
  const intervals = new Map();

  class FakeMutationObserver {
    constructor(cb) {
      observerCallback = cb;
      observerDisconnected = false;
    }
    observe() {}
    disconnect() {
      observerDisconnected = true;
      observerCallback = null;
    }
  }

  const document = {
    body: { nodeType: 1 },
    documentElement: { nodeType: 1 },
    querySelector(selector) {
      if (selector === '.shiny-corpse-modal button.shiny-corpse-modal-body') {
        return targetButton && targetButton.isPrimary !== false ? targetButton : null;
      }
      if (selector === '.shiny-corpse-modal button[type="button"], .shiny-corpse-modal button') {
        return targetButton;
      }
      return null;
    },
  };

  const sandbox = {
    document,
    MutationObserver: FakeMutationObserver,
    Math: Object.create(Math),
    pokeLauncherHud: {
      notifyShinyCorpseClick() { notifyCount += 1; },
    },
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timeouts.set(id, { fn, delay });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    setInterval(fn, delay) {
      const id = nextTimerId++;
      intervals.set(id, { fn, delay });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
  };
  sandbox.window = sandbox;
  sandbox.Math.random = () => 0;

  const context = vm.createContext(sandbox);

  function flushTimeouts() {
    const batch = Array.from(timeouts.entries());
    timeouts.clear();
    for (const [, entry] of batch) entry.fn();
  }

  function makeButton({ connected = true, disabled = false, width = 64, height = 64, isPrimary = true, removeOnClick = false } = {}) {
    const btn = {
      isConnected: connected,
      disabled,
      isPrimary,
      clicks: 0,
      getBoundingClientRect() { return { width, height }; },
      click() {
        btn.clicks += 1;
        if (removeOnClick) btn.isConnected = false;
      },
    };
    return btn;
  }

  return {
    context,
    sandbox,
    timeouts,
    intervals,
    flushTimeouts,
    makeButton,
    setTarget(btn) { targetButton = btn; },
    triggerMutation() { if (observerCallback) observerCallback([]); },
    isObserverDisconnected() { return observerDisconnected; },
    getNotifyCount() { return notifyCount; },
  };
}

test('normalizeShinyAutoClickSettings defaults to enabled and respects explicit false', () => {
  assert.deepEqual(normalizeShinyAutoClickSettings(undefined), { enabled: true });
  assert.deepEqual(normalizeShinyAutoClickSettings(null), { enabled: true });
  assert.deepEqual(normalizeShinyAutoClickSettings({}), { enabled: true });
  assert.deepEqual(normalizeShinyAutoClickSettings({ enabled: true }), { enabled: true });
  assert.deepEqual(normalizeShinyAutoClickSettings({ enabled: 'yes' }), { enabled: true });
  assert.deepEqual(normalizeShinyAutoClickSettings({ enabled: false }), { enabled: false });
});

test('buildShinyAutoClickScript generates syntactically valid JS for enabled and disabled', () => {
  assert.equal(SHINY_CLICK_MIN_DELAY_MS, 180);
  assert.equal(SHINY_CLICK_MAX_DELAY_MS, 350);
  assert.equal(SHINY_CLICK_SCAN_INTERVAL_MS, 250);
  assert.equal(SHINY_CLICK_RETRY_MS, 600);

  const enabledScript = buildShinyAutoClickScript({ enabled: true });
  const disabledScript = buildShinyAutoClickScript({ enabled: false });
  assert.doesNotThrow(() => new Function(`return (${enabledScript});`));
  assert.doesNotThrow(() => new Function(`return (${disabledScript});`));
});

test('auto-clicks existing and newly mounted shiny corpse buttons without double-clicking handled button', () => {
  const dom = createDomSandbox();
  const btn1 = dom.makeButton({ removeOnClick: true });
  dom.setTarget(btn1);

  const result = vm.runInContext(buildShinyAutoClickScript({ enabled: true, minDelayMs: 100, maxDelayMs: 100, retryMs: 200 }), dom.context);
  assert.equal(result, true);
  assert.equal(btn1.clicks, 0);
  assert.equal(dom.timeouts.size, 1);

  // First timeout clicks once and notifies main process
  dom.flushTimeouts();
  assert.equal(btn1.clicks, 1);
  assert.equal(dom.getNotifyCount(), 1);

  // Retry timeout sees button detached -> does not click again
  dom.flushTimeouts();
  assert.equal(btn1.clicks, 1);

  // Re-injecting and triggering mutation on the same handled button does not click again
  btn1.isConnected = true;
  vm.runInContext(buildShinyAutoClickScript({ enabled: true, minDelayMs: 100, maxDelayMs: 100, retryMs: 200 }), dom.context);
  dom.triggerMutation();
  dom.flushTimeouts();
  assert.equal(btn1.clicks, 1);
  assert.equal(dom.getNotifyCount(), 1);

  // Newly mounted button triggers click and single retry if still visible
  const btn2 = dom.makeButton({ removeOnClick: false, isPrimary: false });
  dom.setTarget(btn2);
  dom.triggerMutation();
  dom.flushTimeouts();
  assert.equal(btn2.clicks, 1);
  assert.equal(dom.getNotifyCount(), 2);
  dom.flushTimeouts();
  assert.equal(btn2.clicks, 2);
});

test('disabling stops observer, clears timers, and prevents future clicks', () => {
  const dom = createDomSandbox();
  const btn1 = dom.makeButton();
  dom.setTarget(btn1);

  vm.runInContext(buildShinyAutoClickScript({ enabled: true }), dom.context);
  assert.equal(dom.timeouts.size, 1);
  assert.equal(dom.intervals.size, 1);

  const result = vm.runInContext(buildShinyAutoClickScript({ enabled: false }), dom.context);
  assert.equal(result, false);
  assert.equal(dom.isObserverDisconnected(), true);
  assert.equal(dom.timeouts.size, 0);
  assert.equal(dom.intervals.size, 0);
  assert.equal(btn1.clicks, 0);

  const btn2 = dom.makeButton();
  dom.setTarget(btn2);
  dom.triggerMutation();
  dom.flushTimeouts();
  assert.equal(btn2.clicks, 0);
  assert.equal(dom.getNotifyCount(), 0);
});
