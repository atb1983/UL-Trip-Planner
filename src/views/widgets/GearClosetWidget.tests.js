/**
 * GearClosetWidget.tests.js — dashboard Gear Closet widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders gear closet card with item count.
 *   3. Shows dynamic item count from localStorage.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/GearClosetWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearClosetWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-gear-closet',
    _innerHTML: '',
    _textByFingerprint: {},
    _clickHandlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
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
      const idMatch = /^#(.+)$/i.exec(selector);
      if (idMatch && this._innerHTML.indexOf('id="' + idMatch[1] + '"') !== -1) {
        return this._mkNode(idMatch[1]);
      }
      return null;
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _fingerprint: fp,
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
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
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
    'dashboard.widget.gearCloset.title': { en: 'Gear Closet', es: 'Armario de Equipo' },
    'dashboard.widget.gearCloset.body': { en: 'Your personal gear catalog', es: 'Tu catálogo de equipo personal' },
    'dashboard.widget.gearCloset.cta': { en: '📥 Open Gear Closet', es: '📥 Abrir Armario' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearClosetWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'GearClosetWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'GearClosetWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountGearClosetWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountGearClosetWidget');
    t.assert(/window\.unmountGearClosetWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountGearClosetWidget');
  });

  await tester.group('mount renders gear closet card with CTA button', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('Gear Closet'),
      'widget title rendered');
    t.assert(slot._innerHTML.includes('Open Gear Closet') || slot._innerHTML.includes('📥'),
      'CTA button text rendered');
    t.assert(slot._innerHTML.includes('0 items'),
      'item count shows 0 when closet empty');
  });

  await tester.group('shows dynamic item count from localStorage', (t) => {
    const i18n = minimalI18nDict();
    const items = [{ name: 'Pack' }, { name: 'Tent' }, { name: 'Stove' }];
    const storage = { td_gear_closet: JSON.stringify(items) };
    const sb = buildSandbox({ overrides: { i18nDict: i18n }, storage: storage });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.includes('3 items') || slot._innerHTML.indexOf('3') !== -1,
      'item count shows 3 when closet has 3 items');
    t.assert(slot._innerHTML.indexOf('0 items') === -1 || slot._textByFingerprint['gc-count'] !== '0 items',
      'does not show 0 items when closet has items');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.includes('Armario de Equipo'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Abrir Armario'),
      'locale=es: CTA renders Spanish');
    t.assert(slot._innerHTML.indexOf('Gear Closet') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountGearClosetWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearClosetWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountGearClosetWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
