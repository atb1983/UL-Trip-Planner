/**
 * LastAdventureWidget.tests.js — D.11 PR-N — tests for the dashboard
 * Last Adventure widget (most recent trip card + empty state CTA).
 *
 * Coverage (6 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount populated state — trip data populates name/meta/stats.
 *   3. Mount empty state — no items → "Plan trip" CTA wired.
 *   4. Locale folding — en vs es.
 *   5. Populated card click → shared trip-detail subpanel (single source
 *      of truth shared with the Trip History panel).
 *   6. Unmount clears slot.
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
    _attrsByFingerprint: {},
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
      const classMatch = /^\.([a-z0-9-]+)$/i.exec(selector);
      if (classMatch) {
        const fp = 'class="widget ' + classMatch[1] + '"';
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
        _attrs: self._attrsByFingerprint[fp] || (self._attrsByFingerprint[fp] = {}),
        setAttribute(name, value) { this._attrs[name] = String(value); },
        getAttribute(name) { return this._attrs[name]; },
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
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
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    globalShellMode: opts.overrides && opts.overrides.shellMode ? opts.overrides.shellMode : { set() {} },
    // Minimal BaseWidget stub — mirrors src/views/widgets/BaseWidget.mjs
    // header()/container() output (incl. i18nDict title translation) so
    // the widget templates build and translate in the sandbox (the real
    // module is not loaded here).
    BaseWidget: {
      header: function (emoji, title, meta, opts) {
        var o = opts || {};
        var displayTitle = title;
        if (o.i18nKey && win.i18nDict && win.i18nDict[o.i18nKey]) {
          var entry = win.i18nDict[o.i18nKey];
          var lang = String(win.navigator && win.navigator.language || 'en').slice(0, 2);
          if (entry && (entry[lang] || entry.en)) displayTitle = entry[lang] || entry.en;
        }
        return '<div class="w-h"><span class="w-emoji" aria-hidden="true">' + emoji + '</span>' +
          '<span class="w-title"' + (o.titleId ? ' id="' + o.titleId + '"' : '') + '>' + displayTitle + '</span>' +
          '<span class="w-meta">' + (meta != null ? meta : '') + '</span></div>';
      },
      container: function (body, extraClass, opts) {
        var cls = 'widget' + (extraClass ? ' ' + extraClass : '');
        return '<div class="' + cls + '">' + body + '</div>';
      },
    },
    // Shared trip-detail right-panel view (single source of truth shared
    // with the Trip History panel). Stubbed so tests can capture the trip.
    _sharedPanel: (opts.overrides && opts.overrides.sharedPanel)
      ? opts.overrides.sharedPanel
      : { openTripDetail() {} },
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
    'widget.title.lastAdventure': { en: 'Last Adventure',       es: 'Última Aventura' },
    'dashboard.widget.lastAdventure.empty':  { en: 'Your first adventure awaits.', es: 'Tu primera aventura te espera.' },
    'dashboard.widget.lastAdventure.emptyCta': { en: '🚀 Plan Trip →',             es: '🚀 Planear Viaje →' },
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

  await tester.group('mount populated state: trip data populates name/meta/stats', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, {
      items: [{
        activity: 'Hiking',
        locationName: 'Mt. Whitney, CA',
        distance: 35,
        elevation: 6200,
        baseWeight: 6.2,
        completedAt: Date.now() - 2 * 86400000,
      }],
    });
    t.assert(slot._innerHTML.includes('last-adventure-widget'),
      'populated template mounted (class contains last-adventure-widget)');
    t.assert(slot._innerHTML.includes('Last Adventure'),
      'widget title rendered');
    t.assert(slot.querySelector('[data-bind="last-adventure-name"]').textContent === 'Hiking',
      'name rendered as Hiking');
    t.assert(slot.querySelector('[data-bind="last-adventure-stats"]').innerHTML.includes('35 km'),
      'stats rendered with 35 km');
  });

  await tester.group('mount empty state: no items → "Plan Trip" CTA wired', (t) => {
    const i18n = minimalI18nDict();
    const calls = [];
    const sb = buildSandbox({
      overrides: {
        i18nDict: i18n,
        shellMode: { set: function (m) { calls.push({ arg: m }); } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, { items: [] });
    t.assert(slot._innerHTML.includes('last-adventure-widget empty'),
      'empty-state template mounted');
    t.assert(slot._innerHTML.includes('Your first adventure awaits.'),
      'empty-state copy rendered');
    const ctaBtn = slot.querySelector('#last-adventure-empty-cta');
    t.assert(ctaBtn, 'CTA button present in slot');
    const handlers = slot._clickHandlers.click || [];
    t.assert(handlers.length > 0, 'CTA has a click handler attached');
    if (handlers.length > 0) handlers[0]({ type: 'click' });
    t.assert(calls.some(function (c) { return c.arg === 'designing'; }),
      'click calls shellMode.set(designing)');
  });

  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, {
      locale: 'es',
      items: [{ activity: 'Senderismo', locationName: 'Madrid', distance: 12, elevation: 800, baseWeight: 4.0, completedAt: Date.now() - 86400000 }],
    });
    t.assert(slot._innerHTML.includes('Última Aventura'),
      'locale=es: widget.title renders Spanish');
    t.assert(slot._innerHTML.indexOf('Last Adventure') === -1,
      'locale=es does NOT leak English title');
  });

  await tester.group('populated card click opens the SHARED trip-detail subpanel', (t) => {
    const i18n = minimalI18nDict();
    const opened = [];
    const sb = buildSandbox({
      overrides: {
        i18nDict: i18n,
        sharedPanel: { openTripDetail: function (trip) { opened.push(trip); } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const trip = { activity: 'Hiking', locationName: 'Mt. Whitney', distance: 35, elevation: 6200, completedAt: Date.now() };
    sb.sandbox.window.mountLastAdventureWidget(slot, { items: [trip] });
    const card = slot.querySelector('.last-adventure-widget');
    t.assert(card !== null, 'populated widget container is found');
    t.assert(card.getAttribute('tabindex') === '0', 'card is a keyboard focus target');
    const clickHandlers = slot._clickHandlers.click || [];
    t.assert(clickHandlers.length > 0, 'card has a click handler (opens trip details)');
    if (clickHandlers.length > 0) clickHandlers[clickHandlers.length - 1]({ type: 'click' });
    t.assert(opened.length === 1 && opened[0] === trip,
      'click calls the SHARED _sharedPanel.openTripDetail with the trip object');
    const keyHandlers = slot._clickHandlers.keydown || [];
    t.assert(keyHandlers.length > 0, 'card has a keydown handler (Enter/Space activation)');
  });

  await tester.group('unmountLastAdventureWidget clears the slot', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountLastAdventureWidget(slot, {
      items: [{ activity: 'Test', completedAt: Date.now() }],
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
