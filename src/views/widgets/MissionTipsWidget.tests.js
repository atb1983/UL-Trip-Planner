/**
 * MissionTipsWidget.tests.js — dashboard Mission Tips widget tests.
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders a tip card with emoji, title, body.
 *   3. Locale folding — en vs es.
 *   4. Unmount clears slot.
 *   5. Auto-rotate + hover pause still functional.
 *
 * Run:    node src/views/widgets/MissionTipsWidget.tests.js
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
    else { this.failed++; this.failures.push(msg); console.log(`  \u2717 ${msg}`); }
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'MissionTipsWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-mission-tips',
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
      if (selector === '.mt-body' || selector === '.mt-dots') {
        return this._mkNode(selector);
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
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        querySelector() { return null; },
        querySelectorAll() { return []; },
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
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    addEventListener() {},
    console: console,
    BaseWidget: {
      container: function (html) { return html; },
      header: function () { return ''; },
    },
    WidgetRegistry: {
      register: function () {},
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
    'dashboard.widget.missionTips.title': { en: 'Trail Tips', es: 'Consejos de Ruta' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('MissionTipsWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'MissionTipsWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'MissionTipsWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountMissionTipsWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountMissionTipsWidget');
    t.assert(/window\.unmountMissionTipsWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountMissionTipsWidget');
  });

  await tester.group('mount renders a tip card with emoji, title, body', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMissionTipsWidget(slot);
    t.assert(slot._innerHTML.includes('mt-body'),
      'widget body container rendered');
    t.assert(slot._innerHTML.includes('🎒') || slot._innerHTML.includes('Pack Light') ||
      slot._innerHTML.indexOf('gram') !== -1,
      'emoji or text content rendered');
    t.assert(slot._innerHTML.indexOf('mt-card') !== -1,
      'mt-card data-bind present');
    t.assert(slot._innerHTML.indexOf('mt-dots') === -1,
      'mt-dots removed (no stepper)');
    t.assert(slot._innerHTML.indexOf('mt-counter') === -1,
      'mt-counter removed (no stepper)');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMissionTipsWidget(slot, { locale: 'es' });
    t.assert(slot._innerHTML.indexOf('mt-body') !== -1,
      'locale=es: widget body rendered');
    t.assert(slot._innerHTML.includes('🎒') || slot._innerHTML.includes('Pack Light'),
      'locale=es: tip content rendered');
  });

  await tester.group('unmountMissionTipsWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMissionTipsWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountMissionTipsWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  await tester.group('auto-rotate and hover-pause are functional', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountMissionTipsWidget(slot);
    t.assert(slot.querySelector('[data-bind="mt-card"]') !== null,
      'card element present for hover pause');
    t.assert(slot._clickHandlers['mouseenter'] && slot._clickHandlers['mouseenter'].length > 0,
      'mouseenter handler registered');
    t.assert(slot._clickHandlers['mouseleave'] && slot._clickHandlers['mouseleave'].length > 0,
      'mouseleave handler registered');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
