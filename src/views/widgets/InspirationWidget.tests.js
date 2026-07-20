/**
 * InspirationWidget.tests.js — P2.2 PR-N — tests for the dashboard
 * Inspiration widget (featured gradient hero with tag + title + sub + CTA).
 *
 * Coverage (8 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount fills slot with featured gradient hero markup + locale-resolved strings.
 *   3. locale="es" renders Spanish translations without English leak.
 *   4. Data prop override populates title/sub from the override object.
 *   5. Unmount clears the slot.
 *   6. Favourite places from appDataStore.getFavourites() power the card.
 *   7. Legacy localStorage fallback (td_favourite_places) works.
 *   8. Empty/no-places state falls back to curated destinations.
 *   9. image background is set via inline style on insp-hero when available.
 *
 * Run:    node src/views/widgets/InspirationWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'InspirationWidget.mjs'), 'utf8');

// ─── Mock DOM slot (extended: supports style.setProperty for bg-image) ───
function buildMockSlot() {
  const slot = {
    id: 'slot-inspiration',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _styleProperties: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; this._styleProperties = {}; },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fp = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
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
        _styleProperties: self._styleProperties,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        style: {
          setProperty: function (prop, value) {
            self._styleProperties[prop] = value;
          },
          getPropertyValue: function (prop) {
            return self._styleProperties[prop] || '';
          },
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
  const appDataStore = (opts.overrides && opts.overrides.appDataStore) || null;
  const localStorageMock = (opts.overrides && opts.overrides.localStorageMock) || { getItem() { return null; }, setItem() {}, removeItem() {} };

  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    appDataStore: appDataStore,
    addEventListener() {},
    console: console,
  };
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

function minimalI18nDict() {
  return {
    'dashboard.widget.inspiration.title': { en: 'Inspiration',                 es: 'Inspiración' },
    'dashboard.widget.inspiration.meta':  { en: 'Curated for you · PRO',       es: 'Curado para ti · PRO' },
    'dashboard.widget.inspiration.cta':   { en: 'View Trip Inspiration →',     es: 'Ver Inspiración de Viaje →' },
  };
}

// The 3 inline curated fallback names. The day-based pick uses
// (today's YYYYMMDD) % 3, so we check that ANY curated name appears.
var CURATED_NAMES = ['Chamonix', 'Yosemite', 'Dolomites'];

function assertCuratedTitle(t, title) {
  for (var i = 0; i < CURATED_NAMES.length; i++) {
    if (title.indexOf(CURATED_NAMES[i]) !== -1) return true;
  }
  return false;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('InspirationWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'InspirationWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'InspirationWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountInspirationWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountInspirationWidget');
    t.assert(/window\.unmountInspirationWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountInspirationWidget');
    t.assert(/window\.refreshInspirationWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshInspirationWidget');
  });

  await tester.group('mount fills slot with featured gradient hero markup + locale-resolved strings (curated fallback)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot);
    t.assert(slot._innerHTML.includes('insp-widget'),
      'slot innerHTML contains insp-widget class');
    t.assert(slot._innerHTML.includes('Inspiration'),
      'locale=en: widget.title rendered');
    t.assert(slot._innerHTML.includes('Curated for you'),
      'locale=en: widget.meta rendered');
    t.assert(slot._innerHTML.includes('View Trip Inspiration'),
      'locale=en: widget.cta rendered');
    // The curated fallback shows one of 3 destinations (Chamonix, Yosemite, Dolomites).
    var title = slot.querySelector('[data-bind="insp-title"]').textContent;
    t.assert(assertCuratedTitle(t, title),
      'curated title is one of [' + CURATED_NAMES.join(', ') + '] (got: ' + title + ')');
    // Tag should start with "✨"
    var tag = slot.querySelector('[data-bind="insp-tag"]').textContent;
    t.assert(tag.indexOf('✨') === 0,
      'curated tag starts with star emoji (got: ' + tag + ')');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Inspiración'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Curado para ti'),
      'locale=es: widget.meta renders Spanish');
    t.assert(slot._innerHTML.includes('Ver Inspiración de Viaje'),
      'locale=es: widget.cta renders Spanish');
    t.assert(slot._innerHTML.indexOf('Curated for you') === -1,
      'locale=es does NOT leak English meta');
  });

  await tester.group('Data prop override populates title/sub from the override object', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot, {
      data: {
        tag: 'Featured · Enchantments',
        title: 'The Enchantments Thru-Hike',
        sub: 'A 30km alpine traverse with golden larches and snow-melt lakes.',
        location: 'Alpine Lakes Wilderness, WA',
      },
    });
    t.assert(slot.querySelector('[data-bind="insp-title"]').textContent === 'The Enchantments Thru-Hike',
      'override data.title rendered');
    t.assert(slot.querySelector('[data-bind="insp-tag"]').textContent === 'Featured · Enchantments',
      'override data.tag rendered');
    t.assert(slot.querySelector('[data-bind="insp-sub"]').textContent === 'A 30km alpine traverse with golden larches and snow-melt lakes.',
      'override data.sub rendered');
  });

  await tester.group('unmountInspirationWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountInspirationWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  await tester.group('Favourite places from appDataStore.getFavourites() power the card', (t) => {
    const i18n = minimalI18nDict();
    // Seed favourites with a test place.
    var favData = [{
      name: 'Test Peak',
      region: 'Test Range',
      excerpt: 'A beautiful test destination for verifying logic.',
      image: 'https://example.com/test.jpg',
      tags: ['Test Tag'],
    }];
    const appDataStore = {
      getFavourites: function () { return favData; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, appDataStore: appDataStore } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot);

    // The favourite place should be used instead of the curated fallback.
    var title = slot.querySelector('[data-bind="insp-title"]').textContent;
    t.assert(title.indexOf('Test Peak') !== -1,
      'favourite place title rendered (got: ' + title + ')');
    var tag = slot.querySelector('[data-bind="insp-tag"]').textContent;
    t.assert(tag.indexOf('Test Tag') !== -1,
      'first tag from favourite rendered in tag (got: ' + tag + ')');
    var sub = slot.querySelector('[data-bind="insp-sub"]').textContent;
    t.assert(sub.indexOf('test destination') !== -1,
      'favourite excerpt rendered as sub (got: ' + sub + ')');
  });

  await tester.group('Legacy localStorage fallback (td_favourite_places) works without appDataStore', (t) => {
    const i18n = minimalI18nDict();
    var lsData = JSON.stringify([{
      name: 'Legacy Peak',
      region: 'Old Range',
      excerpt: 'From the old storage key.',
    }]);
    const localStorageMock = {
      getItem: function (key) {
        if (key === 'td_favourite_places') return lsData;
        return null;
      },
      setItem: function () {},
      removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorageMock: localStorageMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot);

    var title = slot.querySelector('[data-bind="insp-title"]').textContent;
    t.assert(title.indexOf('Legacy Peak') !== -1,
      'legacy localStorage place rendered (got: ' + title + ')');
  });

  await tester.group('Empty/no-places state falls back to curated destinations', (t) => {
    const i18n = minimalI18nDict();
    // No appDataStore, no localStorage — should fall back to inline CURATED_FALLBACKS.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot);

    var title = slot.querySelector('[data-bind="insp-title"]').textContent;
    t.assert(assertCuratedTitle(t, title),
      'curated fallback title is one of [' + CURATED_NAMES.join(', ') + '] (got: ' + title + ')');
    // Background image should be set (the curated fallbacks have img URLs).
    var heroEl = slot.querySelector('#insp-hero-root');
    t.assert(heroEl && heroEl._styleProperties && heroEl._styleProperties['background-image'],
      'hero background-image is set from curated img URL');
  });

  await tester.group('Image background is set via inline style on insp-hero when available', (t) => {
    const i18n = minimalI18nDict();
    var favData = [{
      name: 'Image Peak',
      region: 'Photo Range',
      excerpt: 'Has an image.',
      image: 'https://example.com/hero.jpg',
    }];
    const appDataStore = {
      getFavourites: function () { return favData; },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n, appDataStore: appDataStore } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountInspirationWidget(slot);

    var heroEl = slot.querySelector('#insp-hero-root');
    t.assert(heroEl !== null, 'insp-hero element exists');
    t.assert(heroEl._styleProperties['background-image'] !== undefined,
      'background-image inline style is set');
    var bgImage = heroEl._styleProperties['background-image'] || '';
    t.assert(bgImage.indexOf('example.com/hero.jpg') !== -1,
      'background-image contains the place image URL (got: ' + bgImage.substring(0, 80) + '...)');
    t.assert(bgImage.indexOf('linear-gradient') !== -1,
      'background-image also includes the gradient fallback layer');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
