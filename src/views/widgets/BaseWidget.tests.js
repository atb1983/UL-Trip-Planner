/**
 * BaseWidget.tests.js — unit tests for the shared widget chrome helper.
 * =====================================================================
 *
 * Focus: the whole-header collapse/expand delegate (BaseWidget.installHeaderCollapse).
 * User request: tapping a widget header must collapse/expand the widget ONLY —
 * it must NOT also open the widget's Full variant in the right panel (compact
 * widgets wire whole-card taps to globalOpenWidgetFullPanel on the slot/grid in
 * the BUBBLE phase). The delegate therefore registers in the CAPTURE phase on
 * document and stops propagation for non-interactive header taps, so those
 * open-full bubble handlers never run; interactive header controls (buttons,
 * demo badges, switches) keep their own clicks.
 *
 * The widget suites run in DOM-less vm sandboxes, so this suite models the
 * capture → target → bubble path with a minimal fake DOM.
 *
 * Run with: node src/views/widgets/BaseWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ─── SimpleTester ─────────────────────────────────────────────

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push.apply(this.failures, t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(function (f) { console.log('  - ' + f); });
    return this.failed === 0;
  }
}

// ─── Source load ──────────────────────────────────────────────

const WIDGET_DIR = path.join(__dirname);
const baseWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'BaseWidget.mjs'), 'utf8')
  .replace(/^import\s+[^;]+;\s*$/gm, '')
  .replace(/^export\s+/gm, '');

// ─── Minimal fake DOM with capture/bubble path ────────────────

// Interactive selector used by BaseWidget._headerInteractive (keep in sync
// with BaseWidget.mjs if that list ever changes).
const INTERACTIVE_SEL = 'button, a, input, select, textarea, label, .wam-trigger, .wam-menu, [role="button"], [role="switch"], [role="menuitem"], .widget-collapse-toggle, [data-gp-action]';

function makeFakeEl(opts) {
  opts = opts || {};
  const el = {
    _classes: (opts.classes || []).slice(),
    _attrs: {},
    _parent: opts.parent || null,
    _isInteractive: !!opts.interactive,
    _isHeader: !!opts.header,
    style: {},
    hidden: false,
    className: (opts.classes || []).join(' '),
    classList: {
      contains: (c) => el._classes.indexOf(c) !== -1,
      add: () => {},
      remove: () => {},
    },
    _handlers: {},
    addEventListener(type, fn) {
      (el._handlers[type] = el._handlers[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      if (!el._handlers[type]) return;
      el._handlers[type] = el._handlers[type].filter((f) => f !== fn);
    },
    getAttribute(k) { return el._attrs[k] !== undefined ? el._attrs[k] : null; },
    setAttribute(k, v) { el._attrs[k] = String(v); },
    removeAttribute(k) { delete el._attrs[k]; },
    hasAttribute(k) { return el._attrs[k] !== undefined; },
    querySelector() { return null; }, // no chevron in these fixtures
    closest(sel) {
      // Walk up the parent chain matching the handful of selectors the
      // delegate uses. Never a full CSS engine — only the shapes below.
      let node = el;
      while (node) {
        const m = node._matchesSelector(sel);
        if (m) return m;
        node = node._parent;
      }
      return null;
    },
    _matchesSelector(sel) {
      if (sel.indexOf(',') !== -1) {
        return this._isInteractive ? this : null;
      }
      if (sel === '.widget .w-h') return this._isHeader ? this : null;
      if (sel === '.widget') return this._classes.indexOf('widget') !== -1 ? this : null;
      if (sel === '[data-widget]') return this._attrs['data-widget'] !== undefined ? this : null;
      return null;
    },
  };
  // Attr preload
  const attrs = opts.attrs || {};
  for (const k of Object.keys(attrs)) el._attrs[k] = attrs[k];
  return el;
}

function buildHarness(opts) {
  opts = opts || {};
  const calls = { openFull: 0, stateChanges: [] };
  let currentState = opts.initialState || 'expanded';
  // DOM tree: document > slot[data-widget] > .widget > .w-h > button
  // `slotInteractive` models the whole-card role="button" pattern the MapWidget
  // uses (the SLOT itself is the clickable card).
  const slot = makeFakeEl({ attrs: { 'data-widget': 'Score' }, interactive: !!opts.slotInteractive });
  const widget = makeFakeEl({ classes: ['widget'], parent: slot });
  const header = makeFakeEl({ classes: ['w-h'], parent: widget, header: true });
  const button = makeFakeEl({ classes: ['wam-trigger'], parent: header, interactive: true });
  // A body child (non-header): clicking it must still bubble to open-full.
  const body = makeFakeEl({ classes: ['widget-body'], parent: widget });

  // Widget slot open-full handler — bubble phase (the real compact widgets
  // bind exactly this on the [data-widget] slot).
  slot.addEventListener('click', function (ev) {
    // Mirror the real compact-widget handlers (Score/Insights/Forecast/…):
    // interactive targets keep their own tap; only card-background taps
    // open the Full panel (and stop propagation like the real handlers).
    // A whole-card role="button" slot is the CARD, not a control inside it —
    // the real handlers guard on `closest('a, button, .leaflet-container')`
    // and would never match their own slot, so the slot itself is excluded.
    const hit = ev && ev.target && ev.target.closest && ev.target.closest(INTERACTIVE_SEL);
    if (hit && hit !== slot) return;
    calls.openFull++;
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
  });

  // WidgetRegistry stub used by BaseWidget._toggleHeaderState.
  const registry = {
    getWidgetState: function () { return currentState; },
    setWidgetState: function (slotEl, state) { currentState = state; calls.stateChanges.push(state); },
  };
  const storage = {};
  const localStorage = {
    getItem: function (k) { return storage[k] || null; },
    setItem: function (k, v) { storage[k] = String(v); },
  };
  const docListeners = { capture: [], bubble: [] };
  const documentMock = {
    addEventListener(type, fn, useCapture) {
      (useCapture ? docListeners.capture : docListeners.bubble).push({ type, fn });
    },
  };

  // Event dispatch: capture phase (document capture listeners, registration
  // order) → target's own listeners → bubble up (slot's bubble listener).
  function dispatchClick(targetEl) {
    const ev = {
      target: targetEl,
      _stopped: false,
      stopPropagation() { this._stopped = true; },
      preventDefault() {},
    };
    for (const l of docListeners.capture) {
      if (l.type !== 'click') continue;
      l.fn(ev);
      if (ev._stopped) break;
    }
    if (ev._stopped) return { openFull: calls.openFull, stopped: true };
    // Target-own listeners (interactive controls).
    const own = targetEl._handlers.click || [];
    for (const fn of own.slice()) {
      fn(ev);
      if (ev._stopped) break;
    }
    // Bubble: run the slot's open-full handler (closest ancestor listener).
    const slotH = slot._handlers.click || [];
    for (const fn of slotH.slice()) {
      if (ev._stopped) break;
      fn(ev);
    }
    return { openFull: calls.openFull, stopped: ev._stopped };
  }

  function loadWidget() {
    const sandbox = {
      console: console,
      setTimeout, clearTimeout, setInterval, clearInterval,
      document: documentMock,
      localStorage,
      WidgetRegistry: registry,
      window: { WidgetRegistry: registry, localStorage: localStorage },
    };
    sandbox.window.window = sandbox.window;
    vm.createContext(sandbox);
    vm.runInContext(baseWidgetSrc, sandbox);
    return sandbox.window.BaseWidget;
  }

  return {
    calls, docListeners, dispatchClick, loadWidget,
    els: { slot, widget, header, button, body },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('header tap collapses WITHOUT opening the full panel (capture beats slot bubble)', async (t) => {
    const h = buildHarness();
    const BaseWidget = h.loadWidget();
    t.assert(typeof BaseWidget === 'object' && BaseWidget !== null, 'BaseWidget loaded');
    // The collapse delegate must be registered on document in the CAPTURE
    // phase so it runs BEFORE the widget slot's bubble-phase open-full tap.
    const cap = h.docListeners.capture.filter((l) => l.type === 'click');
    const bubble = h.docListeners.bubble.filter((l) => l.type === 'click');
    t.assert(cap.length === 1, 'header-collapse delegate registered on document capture');
    t.assert(bubble.length === 0, 'delegate is NOT registered in the bubble phase (would lose to the slot tap)');

    // Tap the header background (a non-interactive header child — the title).
    const title = makeFakeEl({ classes: ['w-title'], parent: h.els.header });
    const res = h.dispatchClick(title);
    t.assert(h.calls.stateChanges.length === 1 && h.calls.stateChanges[0] === 'mini',
      'header tap toggles the widget to mini via WidgetRegistry.setWidgetState');
    t.assert(h.calls.openFull === 0,
      'header tap does NOT open the full panel (propagation stopped before the slot bubble handler)');
    t.assert(res.stopped === true, 'header tap propagation was stopped');
  });

  await tester.group('header tap expands a collapsed widget', async (t) => {
    const h = buildHarness({ initialState: 'mini' });
    h.loadWidget();
    // The widget is already collapsed: registry reports mini, so the header
    // tap must request 'expanded'.
    h.dispatchClick(h.els.header);
    t.assert(h.calls.stateChanges.length === 1 && h.calls.stateChanges[0] === 'expanded',
      'header tap on a mini widget expands it (expanded state requested)');
    t.assert(h.calls.openFull === 0,
      'expanding via the header never opens the full panel');
  });

  await tester.group('interactive header controls keep their own click', async (t) => {
    const h = buildHarness();
    h.loadWidget();
    // ⋯ trigger / demo badge / switch inside the header must NOT collapse.
    const res = h.dispatchClick(h.els.button);
    t.assert(h.calls.stateChanges.length === 0, 'interactive header control does NOT toggle collapse');
    t.assert(h.calls.openFull === 0, 'slot open-full handler still skips the interactive control');
    t.assert(res.stopped === false, 'interactive control click is NOT swallowed (its own handler may act)');
  });

  await tester.group('⋯ action-menu popover clicks never collapse the widget', async (t) => {
    // Regression (2026-09): the ⋯ menu is positioned INSIDE .w-h (its
    // containing block), so clicking the popover's background/padding
    // between items used to match the header tap and toggle the widget —
    // "I clicked a menu option but the widget body reacted instead". The
    // whole popover must be treated as an interactive control: no collapse,
    // no open-full, and propagation must NOT be swallowed so the menu's own
    // handlers keep owning the click.
    const h = buildHarness();
    h.loadWidget();
    // The .wam-menu div itself (a click on the 4px padding / gutter).
    const menuBg = makeFakeEl({ classes: ['wam-menu'], parent: h.els.header, interactive: true });
    const resBg = h.dispatchClick(menuBg);
    t.assert(h.calls.stateChanges.length === 0,
      'menu popover background click does NOT toggle the widget collapse');
    t.assert(h.calls.openFull === 0,
      'menu popover background click does NOT open the full panel');
    t.assert(resBg.stopped === false,
      'menu popover click is NOT swallowed (the WAM menu handlers keep owning it)');

    // A menu ITEM (role=menuitem button) — already interactive — stays safe.
    const menuItem = makeFakeEl({ classes: ['wam-item'], parent: menuBg, interactive: true, attrs: { 'data-wam-action': 'toggle' } });
    h.calls.stateChanges.length = 0;
    const resItem = h.dispatchClick(menuItem);
    t.assert(h.calls.stateChanges.length === 0,
      'menu item click does NOT toggle the widget via the header delegate');
    t.assert(resItem.stopped === false,
      'menu item click is NOT swallowed (the WAM onMenuClick handler may act)');
  });

  await tester.group('whole-card role="button" widget: header tap still collapses (My Location regression)', async (t) => {
    // The MapWidget is the one widget whose SLOT carries role="button" (the
    // whole card opens the set-home panel on a tap) while still using the
    // shared BaseWidget chrome. Because the delegate's interactive selector
    // matches `[role="button"]`, `target.closest` reached that ancestor slot
    // from EVERY header tap, so the delegate bailed out and the header never
    // collapsed — "when tapping on the header it doesn't toggle the collapse
    // as we do with other widget's header" (user report).
    const h = buildHarness({ slotInteractive: true });
    h.loadWidget();

    const title = makeFakeEl({ classes: ['w-title'], parent: h.els.header });
    const res = h.dispatchClick(title);
    t.assert(h.calls.stateChanges.length === 1 && h.calls.stateChanges[0] === 'mini',
      'header tap on a whole-card role="button" widget collapses it');
    t.assert(h.calls.openFull === 0,
      'header tap does NOT open the Full panel');
    t.assert(res.stopped === true, 'header tap propagation was stopped');

    // A role="button" control INSIDE the header (Forecast/WeatherTimeline's
    // meta chips) still owns its own click — only the whole-card ancestor is
    // ignored by the containment rule.
    const meta = makeFakeEl({ classes: ['w-meta'], parent: h.els.header, interactive: true });
    h.calls.stateChanges.length = 0;
    const resMeta = h.dispatchClick(meta);
    t.assert(h.calls.stateChanges.length === 0,
      'in-header role="button" control does NOT collapse the widget');
    t.assert(resMeta.stopped === false,
      'in-header role="button" control click is NOT swallowed');

    // The card's own role="button" does not block body taps either.
    h.calls.stateChanges.length = 0;
    h.dispatchClick(h.els.body);
    t.assert(h.calls.openFull === 1, 'body tap on the whole-card widget still opens the Full panel');
    t.assert(h.calls.stateChanges.length === 0, 'body tap does not collapse the widget');
  });

  await tester.group('body taps still open the full panel (unchanged behavior)', async (t) => {
    const h = buildHarness();
    h.loadWidget();
    // Clicking the card body (not the header) must NOT collapse and must
    // still reach the slot's open-full handler — the delegate only ever
    // intercepts taps inside .w-h.
    const res = h.dispatchClick(h.els.body);
    t.assert(h.calls.openFull === 1, 'body tap still opens the full panel (unchanged behavior)');
    t.assert(h.calls.stateChanges.length === 0, 'body tap does not collapse the widget');
    t.assert(res.stopped === true, 'body tap stops propagation only AFTER the open-full handler ran');
  });

  await tester.group('header() keeps a data-i18n hook on the title (locale-flip reach)', async (t) => {
    // Regression (user report: trip history / forecast / today's tips stayed
    // English after a language switch). BaseWidget.header() resolves the
    // title from window.i18nDict at BUILD time; a widget that builds its
    // template once at module load therefore froze that title forever. The
    // title span now carries data-i18n so the shell's i18n walker (which
    // reads the canonical flat dict) can re-translate it on every pass.
    function loadHeader(dict, locale) {
      const win = {
        i18nDict: dict,
        localStorage: { getItem: function (k) { return k === 'td_locale' ? locale : null; } },
      };
      const sb = {
        console: console,
        setTimeout, clearTimeout, setInterval, clearInterval,
        document: { addEventListener: function () {} },
        window: win,
      };
      sb.window.window = win;
      vm.createContext(sb);
      vm.runInContext(baseWidgetSrc, sb);
      return win.BaseWidget;
    }
    const dict = {
      'widget.title.forecast': { en: 'Forecast', es: 'Pronóstico' },
      'widget.title.todaysTips': { en: "Today's Tips", es: 'Consejos de hoy' },
    };

    const en = loadHeader(dict, 'en').header('🌤️', 'Forecast', null, { i18nKey: 'widget.title.forecast', titleId: 'fc-title' });
    t.assert(en.indexOf('data-i18n="widget.title.forecast"') !== -1,
      'the title span carries the i18n key so the walker can re-translate it');
    t.assert(en.indexOf('id="fc-title"') !== -1, 'the titleId contract is unchanged');
    t.assert(en.indexOf('>Forecast<') !== -1, 'en resolves the English title');

    const es = loadHeader(dict, 'es').header('🌤️', 'Forecast', null, { i18nKey: 'widget.title.forecast' });
    t.assert(es.indexOf('>Pronóstico<') !== -1, 'es resolves the Spanish title at build time');
    t.assert(es.indexOf('data-i18n="widget.title.forecast"') !== -1, 'the hook is present in both locales');

    // No i18nKey → no hook (never invent an attribute for an unresolved key).
    const plain = loadHeader(dict, 'en').header('🌤️', 'Forecast', null, {});
    t.assert(plain.indexOf('data-i18n') === -1, 'no i18nKey ⇒ no data-i18n attribute');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
