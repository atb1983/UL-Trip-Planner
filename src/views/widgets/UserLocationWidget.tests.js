/**
 * UserLocationWidget.tests.js — dashboard user location widget tests.
 *
 * Coverage:
 *   1. Source check — no ESM, window-attached.
 *   2. Mount empty state — no location → "Set Location" CTA wired.
 *   3. Mount populated state — shows name + coords.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/UserLocationWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'UserLocationWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-user-location',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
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
      const attrMatch = /^\[data-bind="([^\"]+)"\]$/i.exec(selector);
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
  const homeLocation = (opts.overrides && opts.overrides.homeLocation) || null;
  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    globalLocationStore: {
      getHomeLocation: function () { return homeLocation; },
    },
    globalShowPanel: function () {},
    addEventListener() {},
    console: console,
    BaseWidget: {
      header: function (icon, title, meta, opts) {
        opts = opts || {};
        var metaHtml = opts.metaHtml ? opts.metaHtml : '';
        return '<div class="w-h"><span class="w-emoji" aria-hidden="true">' + icon + '</span>' +
          '<span class="w-title"' + (opts.titleId ? ' id="' + opts.titleId + '"' : '') + '>' + title + '</span>' + metaHtml + '</div>';
      },
      container: function (body, extra, opts) {
        opts = opts || {};
        var cls = 'widget' + (extra ? ' ' + extra : '');
        var attrs = ' role="region"';
        if (opts.labelledBy) attrs += ' aria-labelledby="' + opts.labelledBy + '"';
        return '<div class="' + cls + '"' + attrs + '>' + body + '</div>';
      },
    },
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
    'dashboard.widget.userLocation.empty': { en: 'No location set', es: 'Sin ubicación' },
    'dashboard.widget.userLocation.emptyDesc': { en: 'Set your home base for local forecasts and trailheads.', es: 'Configura tu base para pronósticos locales y senderos.' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('UserLocationWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'UserLocationWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'UserLocationWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountUserLocationWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountUserLocationWidget');
    t.assert(/window\.unmountUserLocationWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountUserLocationWidget');
  });

  await tester.group('mount empty state: no location → "Set Location" CTA wired', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n, homeLocation: null } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountUserLocationWidget(slot);
    t.assert(slot._innerHTML.includes('user-location-widget'),
      'template mounted');
    t.assert(slot._innerHTML.indexOf('No location set') !== -1,
      'empty state shows "No location set"');
    t.assert(slot.querySelector('#user-location-set-btn') !== null,
      'Set Location button present');
    t.assert(slot._clickHandlers.click && slot._clickHandlers.click.length > 0,
      'click handler registered on Set Location button');
  });

  await tester.group('mount populated state — shows name + coords', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({
      overrides: {
        i18nDict: i18n,
        homeLocation: { coords: { lat: 36.5785, lon: -118.2923 }, name: 'Mt Whitney, CA' }
      }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountUserLocationWidget(slot);
    t.assert(slot._innerHTML.includes('user-location-widget'),
      'template mounted');
    t.assert(slot.querySelector('[data-bind="ul-name"]').textContent === 'Mt Whitney, CA',
      'location name rendered');
    t.assert(slot.querySelector('[data-bind="ul-coords"]').textContent === '36.58, -118.29',
      'coordinates rendered rounded');
    t.assert(slot.querySelector('#user-location-change-btn') !== null,
      'Change Location button present');
  });

  await tester.group('locale="es" renders Spanish translations', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n, homeLocation: null } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountUserLocationWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Sin ubicación'),
      'locale=es: empty state renders Spanish');
    t.assert(slot._innerHTML.indexOf('No location set') === -1,
      'locale=es does NOT leak English');
  });

  await tester.group('unmountUserLocationWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n, homeLocation: null } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountUserLocationWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountUserLocationWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
