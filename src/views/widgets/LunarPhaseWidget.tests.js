/**
 * LunarPhaseWidget.tests.js — dashboard Lunar Phase widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders moon phase with emoji and illumination.
 *   3. Override data renders custom phase.
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/LunarPhaseWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'LunarPhaseWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-lunar-phase',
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
      return null;
    },
    querySelectorAll(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (!attrMatch) return [];
      const fp = 'data-bind="' + attrMatch[1] + '"';
      const count = (this._innerHTML.split(fp).length - 1);
      const nodes = [];
      for (let i = 0; i < count; i++) nodes.push(this._mkNode(fp));
      return nodes;
    },
    _mkNode(fp) {
      const self = this;
      const attrs = {};
      const node = {
        _text: self._textByFingerprint[fp] || '',
        _attrs: attrs,
        _fingerprint: fp,
        style: {},
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute(k) { return attrs[k] != null ? attrs[k] : null; },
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
    localStorage: { getItem(k) { return k === 'td_locale' ? locale : null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    // Match the dashboard widget runtime contract used by sibling widget
    // tests. LunarPhaseWidget builds its templates at module evaluation time.
    BaseWidget: {
      header: function (emoji, title, meta, opts) {
        opts = opts || {};
        var displayTitle = title;
        if (opts.i18nKey && win.i18nDict && win.i18nDict[opts.i18nKey]) {
          var entry = win.i18nDict[opts.i18nKey];
          displayTitle = entry[locale] || entry.en || title;
        }
        var titleId = opts.titleId ? ' id="' + opts.titleId + '"' : '';
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title"' + titleId + '>' + displayTitle + '</span>' + (meta || '') + '</div>';
      },
      container: function (body, extraClass) {
        return '<div class="widget ' + (extraClass || '') + '">' + body + '</div>';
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
    'widget.title.lunarPhase': { en: 'Lunar Phase', es: 'Fase Lunar' },
    'dashboard.widget.lunar.unavailable': { en: 'Lunar data unavailable', es: 'Datos lunares no disponibles' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('LunarPhaseWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'LunarPhaseWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'LunarPhaseWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountLunarPhaseWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountLunarPhaseWidget');
    t.assert(/window\.unmountLunarPhaseWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountLunarPhaseWidget');
  });

  await tester.group('mount renders moon phase with emoji and illumination', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const mockData = { phase: 'full moon', illumination: 98, nextPhase: 'waning gibbous', nextDate: 'Waning gibbous · Jan 25' };
    sb.sandbox.window.mountLunarPhaseWidget(slot, { data: mockData });
    t.assert(slot._innerHTML.includes('Full Moon'),
      'phase name rendered');
    t.assert(slot._innerHTML.includes('🌕'),
      'full moon emoji rendered');
  });

  await tester.group('override data renders custom phase', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const mockData = { phase: 'new moon', illumination: 2, nextPhase: 'waxing crescent', nextDate: 'Waxing crescent · Feb 2' };
    sb.sandbox.window.mountLunarPhaseWidget(slot, { data: mockData });
    var phaseNode = slot.querySelector('[data-bind="lunar-phase"]');
    t.assert(phaseNode && phaseNode.textContent === 'New Moon',
      'new moon phase rendered via textContent');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const mockData = { phase: 'full moon', illumination: 75, nextPhase: 'waning gibbous', nextDate: 'Gibosa menguante · Mar 5' };
    sb.sandbox.window.mountLunarPhaseWidget(slot, { locale: 'es', data: mockData });
    t.assert(slot._innerHTML.includes('Fase Lunar'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.indexOf('Lunar Phase') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('every data-bind="lunar-illumination" target gets filled (no "--%" placeholder left)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const mockData = { phase: 'full moon', illumination: 98, nextPhase: 'waning gibbous', nextDate: 'Waning gibbous · Jan 25' };
    sb.sandbox.window.mountLunarPhaseWidget(slot, { data: mockData });
    const nodes = slot.querySelectorAll('[data-bind="lunar-illumination"]');
    // One figure per STATE, not four at once: mini preview (collapsed) and the
    // hero copy (expanded). The header meta and the floating badge on the ring
    // restated the same number and are gone.
    t.assert(nodes.length === 2,
      'template has 2 illumination targets (mini preview, hero copy) — got ' + nodes.length);
    const allSet = nodes.every((n) => n.textContent === '98%');
    t.assert(allSet, 'every illumination target is set to the value (no "--%" placeholder survives)');
    t.assert(slot._innerHTML.indexOf('lunar-orb-pct') === -1,
      'the ring no longer repeats the percentage in a floating badge');
    t.assert((mjsSrc.match(/BaseWidget\.header\('🌙', 'Lunar Phase', null/g) || []).length === 2,
      'neither header template repeats the illumination beside the title');
  });

  await tester.group('unmountLunarPhaseWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const mockData = { phase: 'full moon', illumination: 50, nextPhase: '', nextDate: '' };
    sb.sandbox.window.mountLunarPhaseWidget(slot, { data: mockData });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountLunarPhaseWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
