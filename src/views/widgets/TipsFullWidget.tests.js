/**
 * TipsFullWidget.tests.js — regression guard that the full "Today's Tips"
 * inspector panel shows the SAME contextual tip pool as the dashboard
 * widget (TipsWidget). Both consume tipsData.mjs; this test fails if they
 * ever diverge again.
 *
 * Run:    node src/views/widgets/TipsFullWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) this.passed++;
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = __dirname;
const fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TipsFullWidget.mjs'), 'utf8');
const tipsDataSrc = fs.readFileSync(path.join(WIDGET_DIR, 'tipsData.mjs'), 'utf8');
// Audit D14 (PR-SEP-10): the marker store's shared owner.
const factsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'trip-dialer-facts.mjs'), 'utf8');

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: opts.i18nDict || {},
    navigator: { language: 'en-XX' },
    addEventListener() {},
    console: console,
    globalOpenPreferencesModal: opts.globalOpenPreferencesModal || function () {},
  };
  win.globalGetUserTier = opts.globalGetUserTier || function () { return 'basic'; };
  win.globalIsPluginEnabled = opts.globalIsPluginEnabled || function () { return true; };
  win.globalGetPluginCatalog = opts.globalGetPluginCatalog || function () { return []; };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  // Expose tipsData.mjs exports as sandbox globals (mirrors the browser import).
  try {
    const dataNoExport = tipsDataSrc.replace(/^\s*export\s+/gm, '');
    vm.runInContext(
      dataNoExport +
      '\n; this.TIPS = TIPS;' +
      ' this.resolveTipsContext = resolveTipsContext;' +
      ' this.getRelevantTips = getRelevantTips;' +
      ' this.tipText = tipText;' +
      ' this.detectLocale = detectLocale;',
      sb
    );
  } catch (_) {}
  // Audit D14 (PR-SEP-10): the shared owner of the tip marker store. The
  // panel's `import` is stripped, so the module's real source is injected —
  // same as tipsData above. Without it the panel throws on the first
  // `markTipViewed` and every group in this file crashes.
  try {
    vm.runInContext(
      factsSrc.replace(/^\s*export\s+/gm, '') +
      '\n; this.markTipViewed = markTipViewed; this.readTipsViewed = readTipsViewed;',
      sb
    );
  } catch (_) {}
  return { sandbox: sb };
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    _buttons: [],
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  return slot;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TipsFullWidget consumes the shared tipsData pool (no divergent list)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(fullSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsFull(slot);

    t.assert(slot._innerHTML.includes('tips-full-wrap'), 'full panel template rendered');
    t.assert(slot._innerHTML.includes("Today's Tips"), 'full panel uses the shared title');

    // The relevant pool (same source the dashboard widget rotates through).
    const ctx = sb.sandbox.resolveTipsContext();
    const pool = sb.sandbox.getRelevantTips(ctx);
    t.assert(pool.length > 0, 'relevant pool is non-empty');

    // Every relevant tip must appear in the full panel.
    let allPresent = true;
    for (let i = 0; i < pool.length; i++) {
      const txt = sb.sandbox.tipText(pool[i], 'en', {});
      if (slot._innerHTML.indexOf(txt.title) === -1) {
        allPresent = false;
        console.log('   missing tip in full panel: ' + txt.title);
      }
    }
    t.assert(allPresent, 'every relevant tip from the shared pool is shown in the full panel');

    // The old, divergent static list must be gone.
    const removed = ['Share Itinerary', 'Weather Briefing', 'Battery Management', 'Pack Safety Gear'];
    let noneLeaked = true;
    for (let i = 0; i < removed.length; i++) {
      if (slot._innerHTML.indexOf(removed[i]) !== -1) {
        noneLeaked = false;
        console.log('   leaked old divergent tip: ' + removed[i]);
      }
    }
    t.assert(noneLeaked, 'old static full-panel tips no longer appear');
  });

  await tester.group('TipsFullWidget localizes its title, count, and tip content', (t) => {
    const sb = buildSandbox({
      i18nDict: {
        'dashboard.widget.tips.title': { en: "Today's Tips", es: 'Consejos de Hoy' },
        'dashboard.widget.tips.count': { en: '{n} tips', es: '{n} consejos' },
        'dashboard.widget.tips.upgradePro.title': { en: 'Go Pro — unlock the full toolbox', es: 'Hazte Pro — desbloquea todas las herramientas' },
        'dashboard.widget.tips.upgradePro.body': { en: 'Pro unlocks the full toolbox.', es: 'Desbloquea todas las herramientas.' },
      }
    });
    vm.runInContext(stripEsm(fullSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsFull(slot, { locale: 'es' });

    t.assert(slot._innerHTML.includes('Consejos de Hoy'), 'Spanish full-panel title is rendered');
    t.assert(slot._innerHTML.includes('consejos'), 'Spanish localized count label is rendered');
    t.assert(slot._innerHTML.indexOf("Today's Tips") === -1, 'English full-panel title is not leaked');
    t.assert(slot._innerHTML.indexOf('Hazte Pro — desbloquea todas las herramientas') !== -1,
      'Spanish tip title is rendered through the shared tip dictionary');
    t.assert(slot._innerHTML.indexOf('Desbloquea todas las herramientas.') !== -1,
      'Spanish tip body is rendered through the shared tip dictionary');
  });

  await tester.group('TipsFullWidget matches the dashboard widget pool for a Pro user', (t) => {
    const sb = buildSandbox({
      globalGetUserTier: function () { return 'pro'; },
      globalGetPluginCatalog: function () { return []; },
    });
    sb.sandbox.window.__apiKeyStatus = { openweather: { configured: true, masked: '****' } };
    vm.runInContext(stripEsm(fullSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsFull(slot);

    const ctx = sb.sandbox.resolveTipsContext();
    const pool = sb.sandbox.getRelevantTips(ctx);
    t.assert(!pool.some((tip) => tip.key === 'upgradePro'), 'Pro pool excludes the upgrade tip');
    t.assert(!pool.some((tip) => tip.key === 'weatherKey'), 'verified key pool excludes the API-key tip');
    t.assert(slot._innerHTML.indexOf('Go Pro') === -1, 'Pro user: Go Pro not shown in full panel');
    t.assert(slot._innerHTML.indexOf('Live weather starts with a key') === -1,
      'Pro user: weather-key tip not shown in full panel');
  });

  // Audit D14 (PR-SEP-10): the write half, for the FULL panel.
  //
  // The opposite rule from the dashboard widget, and deliberately so: this
  // panel mounts only when the user opens Tips, which is exactly the thing the
  // dialer's nudge asks about ("Haven't checked the travel tips yet?"). So here
  // the MOUNT is the engagement, and recording on render is the honest moment.
  // Asserting the store — not a returned value — is what makes this able to
  // fail; the four dialer tests that inject `td_tips_viewed` as fixture state
  // pin the reader, which was never the defect.
  await tester.group('opening the full panel records every tip it showed (audit D14)', (t) => {
    const store = {};
    const ls = {
      _store: store,
      getItem(k) { return k in this._store ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({});
    sb.sandbox.window.localStorage = ls;
    vm.runInContext(stripEsm(fullSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsFull(slot, { locale: 'en' });

    t.assert('td_tips_viewed' in store, 'opening the panel wrote the marker');
    const written = JSON.parse(store.td_tips_viewed);
    const pool = sb.sandbox.getRelevantTips(sb.sandbox.resolveTipsContext());
    t.assert(Array.isArray(written) && written.length > 0,
      'the marker holds the tips that were rendered: ' + JSON.stringify(written));
    t.assert(written.length === pool.length,
      'every rendered tip is recorded (' + written.length + ' of ' + pool.length + ')');
    // The identity is the tips pool's OWN key, so the two surfaces agree on
    // what a tip is called — the D8 shape this repo already gate-guards.
    for (const tip of pool) {
      t.assert(written.indexOf(tip.key) !== -1,
        'the pool key "' + tip.key + '" is recorded verbatim, not a re-derivation');
    }
    t.assert(sb.sandbox.readTipsViewed() === written.length,
      'the shared owner reads back exactly what the panel wrote');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
