/**
 * LastAdventureWidget.tests.js — P2.1 PR-N — tests for the dashboard
 * Last Adventure widget (most recent trip card + empty state).
 *
 * Coverage (5 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount populated state — trip data populates name/meta/km/elev/weight.
 *   3. Mount empty state — no trip → "Plan Trip" CTA wired (gated on __tripDesignerReady).
 *   4. Locale folding — en vs es.
 *   5. Unmount clears slot.
 *
 * Run:    node src/views/widgets/LastAdventureWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'LastAdventureWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'slot-last-adventure',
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
  const shellMode = (opts.overrides && opts.overrides.shellMode) || { set() {} };

  const win = {
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    globalShellMode: shellMode,
    TripLogsRepository: { getRecentLogs() { return []; } },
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
    'dashboard.widget.lastAdventure.title':      { en: 'Last Adventure',         es: 'Última Aventura' },
    'dashboard.widget.lastAdventure.empty':      { en: 'Your first adventure awaits.', es: 'Tu primera aventura te espera.' },
    'dashboard.widget.lastAdventure.emptyCta':   { en: '🚀 Plan Trip →',         es: '🚀 Planear Viaje →' },
    'dashboard.widget.lastAdventure.km':         { en: 'km',                     es: 'km' },
    'dashboard.widget.lastAdventure.elev':       { en: '↑',                      es: '↑' },
    'dashboard.widget.lastAdventure.weight':     { en: 'base',                   es: 'base' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('LastAdventureWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'LastAdventureWidget.mjs has NO `import ...;` statements');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'LastAdventureWidget.mjs has NO `export ...` statements');
    t.assert(/window\.mountLastAdventureWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountLastAdventureWidget');
    t.assert(/window\.unmountLastAdventureWidget\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountLastAdventureWidget');
    t.assert(/window\.refreshLastAdventureWidget\s*=/.test(mjsSrc),
      'refresh function attached to window.refreshLastAdventureWidget');
  });

  await tester.group('mount populated state: trip data populates name/meta/km/elev/weight', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, {
      trip: {
        name: 'Half Dome Day Hike',
        locationName: 'Yosemite NP',
        date: 1753603200, // Jul 27 2025
        km: 18,
        elevationGain: 1460,
        baseWeight: 5.2,
      },
    });
    t.assert(slot._innerHTML.includes('last-adventure-title'),
      'populated template mounted');
    t.assert(slot._innerHTML.includes('Last Adventure'),
      'widget title rendered');
    t.assert(slot.querySelector('[data-bind="last-adventure-name"]').textContent === 'Half Dome Day Hike',
      'trip name rendered');
    t.assert(slot.querySelector('[data-bind="last-adventure-km"]').textContent === '18 km',
      'km rendered as 18 km');
    t.assert(slot.querySelector('[data-bind="last-adventure-elev"]').textContent === '1,460 m',
      'elevation rendered as 1,460 m');
    t.assert(slot.querySelector('[data-bind="last-adventure-weight"]').textContent === '5.2 kg',
      'base weight rendered as 5.2 kg');
  });

  await tester.group('mount empty state: no trip → "Plan Trip" CTA wired + gated on __tripDesignerReady', (t) => {
    const i18n = minimalI18nDict();
    const calls = [];
    const overrides = {
      i18nDict: i18n,
      shellMode: { set: function (m) { calls.push({ kind: 'shellMode.set', arg: m }); } },
    };

    // Case A: P3.1 NOT ready → click is a no-op.
    const sbA = buildSandbox({ overrides: overrides });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    sbA.sandbox.window.__tripDesignerReady = false;
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountLastAdventureWidget(slotA, { trip: null });
    const handlersA = slotA._clickHandlers.click || [];
    for (const fn of handlersA) { fn({ type: 'click' }); }
    t.assert(calls.length === 0,
      'case A (P3.1 not ready): shellMode.set was NOT called (got ' + calls.length + ' calls)');

    // Case B: P3.1 ready → click flips mode.
    const sbB = buildSandbox({ overrides: overrides });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.__tripDesignerReady = true;
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountLastAdventureWidget(slotB, { trip: null });
    const handlersB = slotB._clickHandlers.click || [];
    for (const fn of handlersB) { fn({ type: 'click' }); }
    t.assert(calls.some(function (c) { return c.kind === 'shellMode.set' && c.arg === 'designing'; }),
      'case B (P3.1 ready): shellMode.set(`designing`) was called');
  });

  await tester.group('locale="es" renders Spanish translations in empty state', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, { locale: 'es', trip: null });
    t.assert(slot._innerHTML.includes('Última Aventura'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.includes('Tu primera aventura te espera'),
      'locale=es: empty copy renders Spanish');
    t.assert(slot._innerHTML.indexOf('Last Adventure') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('unmountLastAdventureWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, {
      trip: { name: 'Test', km: 10 },
    });
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountLastAdventureWidget(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });