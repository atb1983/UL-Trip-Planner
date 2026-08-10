/**
 * TipsWidget.tests.js — dashboard "Today's Tips" widget tests.
 *
 * Coverage:
 *   1. Source check — ESM-safe, window-attached, interval cleanup.
 *   2. Mount renders ONE rotating tip card (card + dots + counter), not a
 *      static 3-card list.
 *   3. Mini (collapsed) preview shows the current tip.
 *   4. Contextual pool filtering — Basic user sees the Pro-upgrade tip and
 *      missing-key tip; Pro user does not see the upgrade tip; disabled
 *      celestial extension surfaces the sky tip.
 *   5. Locale — en vs es via the widget dict keys.
 *   6. Unmount clears slot + clears the rotation interval.
 *
 * Run:    node src/views/widgets/TipsWidget.tests.js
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
    if (cond) { this.passed++; }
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

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TipsWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-tips',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _hiddenByFingerprint: {},
    _htmlByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._hiddenByFingerprint = {}; this._htmlByFingerprint = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set hidden(v) { self._hiddenByFingerprint[fp] = !!v; },
        get hidden() { return !!self._hiddenByFingerprint[fp]; },
        set innerHTML(v) { self._htmlByFingerprint[fp] = String(v); },
        get innerHTML() { return self._htmlByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    BaseWidget: {
      header(emoji, title, meta, opts) {
        const key = opts && opts.i18nKey;
        const entry = key && i18n[key];
        const displayTitle = entry ? (entry[locale] || entry.en || title) : title;
        return '<div class="w-h" id="' + ((opts && opts.titleId) || '') + '">' +
          '<span class="w-emoji">' + emoji + '</span><span class="w-title">' + displayTitle + '</span>' +
          ((opts && opts.metaHtml) || '') + '</div>';
      },
      container(body, extraClass, opts) {
        return '<div class="widget' + (extraClass ? ' ' + extraClass : '') + '"' +
          (opts && opts.labelledBy ? ' aria-labelledby="' + opts.labelledBy + '"' : '') + '>' + body + '</div>';
      },
    },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
  };
  // Context seams (configurable per test)
  win.globalGetUserTier = opts.globalGetUserTier || function () { return 'basic'; };
  win.globalIsPluginEnabled = opts.globalIsPluginEnabled || function () { return true; };
  win.globalGetPluginCatalog = opts.globalGetPluginCatalog || function () { return []; };
  win.globalOpenPreferencesModal = opts.globalOpenPreferencesModal || function () {};
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

function tipsI18nDict() {
  return {
    'widget.title.todaysTips':         { en: "Today's Tips",              es: 'Consejos de Hoy' },
    'dashboard.widget.tips.count':     { en: '{n} tips',                  es: '{n} consejos' },
    'dashboard.widget.tips.upgradePro.title':   { en: 'Go Pro — unlock the full toolbox', es: 'Hazte Pro — desbloquea todas las herramientas' },
    'dashboard.widget.tips.upgradePro.action':  { en: 'Explore Pro',         es: 'Explorar Pro' },
    'dashboard.widget.tips.upgradePro.body':    { en: 'Pro unlocks celestial outlook, near events, the in-app map, notifications and more.', es: 'Pro desbloquea el outlook celestial, eventos cercanos, el mapa integrado, notificaciones y más.' },
    'dashboard.widget.tips.weatherKey.title':   { en: 'Live weather starts with a key', es: 'El tiempo en vivo empieza con una clave' },
    'dashboard.widget.tips.weatherKey.body':    { en: 'Add a free OpenWeather key in Preferences → API keys.', es: 'Añade una clave gratuita de OpenWeather en Preferencias → Claves API.' },
    'dashboard.widget.tips.celestial.title':    { en: 'Watch the sky', es: 'Mira el cielo' },
    'dashboard.widget.tips.celestial.body':     { en: 'The Celestial Outlook extension adds solar/lunar events.', es: 'La extensión Outlook Celestial añade eventos solares/lunares.' },
    'dashboard.widget.tips.shortcuts.title':    { en: 'Speed up with shortcuts', es: 'Acelera con atajos' },
    'dashboard.widget.tips.shortcuts.body':     { en: '⌘N starts a new trip, ⌘D opens the Trip Designer.', es: '⌘N inicia un nuevo viaje, ⌘D abre el Diseñador de Viajes.' },
    'dashboard.widget.tips.trailConditions.title': { en: 'Check Trail Conditions', es: 'Revisa las condiciones del sendero' },
    'dashboard.widget.tips.trailConditions.body':  { en: 'Verify trail status, snow levels, and recent reports before heading out.', es: 'Comprueba el estado del sendero, la nieve y los avisos recientes antes de salir.' },
    'dashboard.widget.tips.tenEssentials.title':  { en: 'Ten Essentials', es: 'Los diez esenciales' },
    'dashboard.widget.tips.tenEssentials.body':   { en: 'Navigation, headlamp, sun protection, insulation, repair kit, fire, first aid, shelter, food, water.', es: 'Navegación, frontal, protección solar, abrigo, reparación, fuego, primeros auxilios, refugio, comida y agua.' },
    'dashboard.widget.tips.leaveNoTrace.title':   { en: 'Leave No Trace', es: 'No dejes rastro' },
    'dashboard.widget.tips.leaveNoTrace.body':    { en: 'Pack out all trash, respect wildlife, and camp on durable surfaces.', es: 'Llévate toda la basura, respeta la fauna y acampa en superficies resistentes.' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TipsWidget.mjs: static source check (ESM-safe, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TipsWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TipsWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountTipsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountTipsWidget');
    t.assert(/window\.unmountTipsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTipsWidget');
    t.assert(/__tipsInterval/.test(mjsSrc) && /clearInterval\(slotEl\.__tipsInterval\)/.test(mjsSrc),
      'rotation interval is tracked on the slot and cleared on unmount');
    t.assert(/setInterval\(nextTip, 8000\)/.test(mjsSrc),
      'tips auto-rotate every 8s');
  });

  await tester.group('mount renders ONE rotating tip (card + dots + counter, no 3-card list)', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    t.assert(slot._innerHTML.includes('tips-widget'),
      'tips template mounted');
    t.assert(slot._innerHTML.includes("Today's Tips"),
      'widget title rendered');
    // Single rotating card — NOT the old static 3-card list.
    t.assert(slot._innerHTML.includes('tp-card'),
      'single rotating tip card present');
    t.assert((slot._innerHTML.match(/class="tp-card"/g) || []).length === 1,
      'exactly ONE tip card (single-tip-at-a-time contract)');
    t.assert(!slot._innerHTML.includes('tips-card-1'),
      'no second static tip card remains');
    // Dots + counter.
    const dotsEl = slot.querySelector('[data-bind="tp-dots"]');
    t.assert(dotsEl && dotsEl.innerHTML.includes('tp-dot'),
      'dot indicators rendered');
    const metaEl = slot.querySelector('[data-bind="tips-meta"]');
    t.assert(metaEl && /^\d+ tips$/.test(metaEl.textContent),
      'meta counter shows the pool size (got "' + (metaEl && metaEl.textContent) + '")');
  });

  await tester.group('mini (collapsed) preview shows the current tip', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    const miniTxtEl = slot.querySelector('[data-bind="tips-mini-txt"]');
    const miniNumEl = slot.querySelector('[data-bind="tips-mini-num"]');
    const titleEl = slot.querySelector('[data-bind="tp-title"]');
    t.assert(miniTxtEl && miniTxtEl.textContent.length > 0,
      'mini preview carries the current tip title');
    t.assert(miniTxtEl && titleEl && miniTxtEl.textContent === titleEl.textContent,
      'mini title matches the expanded card title');
    t.assert(miniNumEl && /^\d+\/\d+$/.test(miniNumEl.textContent),
      'mini counter shows position/total');
  });

  await tester.group('contextual pool: Basic user gets Pro + missing-key tips; Pro does not', (t) => {
    const i18n = tipsI18nDict();
    // Basic user, no weather key, no catalog → upgrade + weatherKey relevant.
    const sbBasic = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sbBasic.sandbox);
    const ctxBasic = sbBasic.sandbox.window._tipsResolveContext();
    const poolBasic = sbBasic.sandbox.window._tipsFilterPool(ctxBasic);
    t.assert(poolBasic.some((tip) => tip.key === 'upgradePro'),
      'Basic user pool includes the Pro-upgrade tip');
    t.assert(poolBasic.some((tip) => tip.key === 'weatherKey'),
      'no weather key → pool includes the API-key tip');
    t.assert(poolBasic.some((tip) => tip.key === 'shortcuts'),
      'evergreen tips always included');

    // Pro user with verified weather key.
    const sbPro = buildSandbox({
      overrides: { i18nDict: i18n },
      globalGetUserTier: function () { return 'pro'; },
      globalGetPluginCatalog: function () { return []; },
    });
    sbPro.sandbox.window.__apiKeyStatus = { openweather: { configured: true, masked: '****' } };
    vm.runInContext(stripEsm(mjsSrc), sbPro.sandbox);
    const ctxPro = sbPro.sandbox.window._tipsResolveContext();
    const poolPro = sbPro.sandbox.window._tipsFilterPool(ctxPro);
    t.assert(!poolPro.some((tip) => tip.key === 'upgradePro'),
      'Pro user pool EXCLUDES the upgrade tip');
    t.assert(!poolPro.some((tip) => tip.key === 'weatherKey'),
      'verified weather key EXCLUDES the API-key tip');
  });

  await tester.group('contextual pool: disabled celestial extension surfaces the sky tip', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({
      overrides: { i18nDict: i18n },
      globalIsPluginEnabled: function (id) { return id !== 'celestial'; },
      globalGetPluginCatalog: function () {
        return [{ id: 'celestial', isDeveloper: false }];
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const ctx = sb.sandbox.window._tipsResolveContext();
    t.assert(ctx.inactiveExtensions.length === 1 && ctx.inactiveExtensions[0].id === 'celestial',
      'disabled celestial counted as an inactive extension');
    const pool = sb.sandbox.window._tipsFilterPool(ctx);
    t.assert(pool.some((tip) => tip.key === 'celestial'),
      'disabled celestial → pool includes the sky tip');
  });

  await tester.group('locale="es" renders Spanish tip text without English leak', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Consejos de Hoy'),
      'locale=es: widget title renders Spanish');
    // The first shown tip is randomized — but the template chrome and the
    // resolved dict must resolve Spanish somewhere in the DOM.
    const titleEl = slot.querySelector('[data-bind="tp-title"]');
    const textEl = slot.querySelector('[data-bind="tp-text"]');
    t.assert(titleEl && titleEl.textContent.length > 0 && textEl && textEl.textContent.length > 0,
      'locale=es: a tip is rendered');
    t.assert(slot._innerHTML.indexOf("Today's Tips") === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('i18n resolution: every pool tip resolves en/es through the dict (incl. safety tips)', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const resolve = sb.sandbox.window._tipsResolveText;
    // Safety tips must resolve through their dict keys (card1/2/3 legacy keys
    // no longer match the pool keys trailConditions/tenEssentials/leaveNoTrace).
    const trail = resolve({ key: 'trailConditions', title: 'X', body: 'Y' }, 'en', i18n);
    t.assert(trail.title === 'Check Trail Conditions',
      'trailConditions resolves the EN dict title (got "' + trail.title + '")');
    const trailEs = resolve({ key: 'trailConditions', title: 'X', body: 'Y' }, 'es', i18n);
    t.assert(trailEs.title === 'Revisa las condiciones del sendero',
      'trailConditions resolves the ES dict title');
    const ten = resolve({ key: 'tenEssentials', title: 'X', body: 'Y' }, 'en', i18n);
    t.assert(ten.title === 'Ten Essentials', 'tenEssentials resolves the EN dict title');
    const lnt = resolve({ key: 'leaveNoTrace', title: 'X', body: 'Y' }, 'es', i18n);
    t.assert(lnt.body.indexOf('Llévate toda la basura') !== -1,
      'leaveNoTrace resolves the ES dict body');
    // Fallback: a tip with no dict entry keeps its pool English default.
    const missing = resolve({ key: 'noSuchTip', title: 'Pool fallback', body: 'Body' }, 'es', i18n);
    t.assert(missing.title === 'Pool fallback', 'missing dict entry falls back to pool text');
  });

  await tester.group('action labels + meta counter localize (no English leak in es)', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const resolve = sb.sandbox.window._tipsResolveText;
    // Action label resolves through the dict key (not the hardcoded pool text).
    const pro = resolve({ key: 'upgradePro', title: 'X', body: 'Y', actionLabel: 'Explore Pro' }, 'es', i18n);
    t.assert(pro.action === 'Explorar Pro',
      'es locale resolves the localized action label (got "' + pro.action + '")');
    // Meta counter uses the {n} dict entry.
    const count = sb.sandbox.window._tipsResolveCount('es', i18n, 12);
    t.assert(count === '12 consejos', 'es meta counter: "12 consejos" (got "' + count + '")');
    const countEn = sb.sandbox.window._tipsResolveCount('en', i18n, 12);
    t.assert(countEn === '12 tips', 'en meta counter: "12 tips"');
    // Mounting es: the meta counter (set on every tip) must be Spanish.
    // (The action-button text is covered deterministically via the seam above
    // because the first tip shown is randomized.)
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot, { locale: 'es' });
    const metaEl = slot.querySelector('[data-bind="tips-meta"]');
    t.assert(metaEl && /^\d+ consejos$/.test(metaEl.textContent),
      'es mount: meta counter in Spanish (got "' + (metaEl && metaEl.textContent) + '")');
  });

  await tester.group('unmountTipsWidget clears the slot and stops rotation', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    t.assert(slot.__tipsInterval, 'rotation interval stored on slot');
    sb.sandbox.window.unmountTipsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
    t.assert(slot.__tipsInterval === null, 'unmount: rotation interval cleared');
  });

  await tester.group('re-mount on the same slot clears the previous rotation interval', (t) => {
    const i18n = tipsI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTipsWidget(slot);
    const firstInterval = slot.__tipsInterval;
    t.assert(firstInterval, 'precondition: first mount tracked an interval');
    // Re-mount WITHOUT unmount (dashboard arrange/detach re-mounts slots).
    sb.sandbox.window.mountTipsWidget(slot);
    t.assert(slot.__tipsInterval !== firstInterval,
      're-mount replaces the interval (no leak of the first one)');
    sb.sandbox.window.unmountTipsWidget(slot);
    t.assert(slot.__tipsInterval === null, 'unmount after re-mount clears cleanly');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
