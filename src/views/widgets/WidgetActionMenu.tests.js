/**
 * WidgetActionMenu.tests.js — unit tests for the ⋯ widget menu.
 * =============================================================
 *
 * Tests attach/detach, menu open/close, toggle state, hide action,
 * settings action, outside-click close, and keyboard navigation.
 *
 * Run with: node src/views/widgets/WidgetActionMenu.tests.js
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

// ─── Source ───────────────────────────────────────────────────

var MENU_SRC = fs.readFileSync(
  path.join(__dirname, 'WidgetActionMenu.mjs'),
  'utf8'
).replace(/^export\s+/gm, '');

// ─── Sandbox helpers ──────────────────────────────────────────

function makeMockElement(tagName, attrs) {
  attrs = attrs || {};
  var children = [];
  var _attrs = {};
  for (var k in attrs) {
    if (attrs.hasOwnProperty(k)) _attrs[k] = attrs[k];
  }
  var el = {
    tagName: tagName || 'div',
    _attrs: _attrs,
    _children: children,
    _innerHTML: '',
    style: {},
    classList: {
      _classes: [],
      add: function (c) { if (this._classes.indexOf(c) === -1) this._classes.push(c); },
      remove: function (c) { var i = this._classes.indexOf(c); if (i !== -1) this._classes.splice(i, 1); },
      contains: function (c) { return this._classes.indexOf(c) !== -1; },
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._children = []; },
    getAttribute: function (a) { return this._attrs[a] || null; },
    setAttribute: function (a, v) { this._attrs[a] = String(v); },
    removeAttribute: function (a) { delete this._attrs[a]; },
    hasAttribute: function (a) { return a in this._attrs; },
    contains: function (child) { return this._children.indexOf(child) !== -1 || child === this; },
    appendChild: function (node) { this._children.push(node); return node; },
    removeChild: function (node) {
      var idx = this._children.indexOf(node);
      if (idx !== -1) this._children.splice(idx, 1);
      return node;
    },
    insertAdjacentHTML: function (pos, html) {
      // Simple stub: append to innerHTML for tests
      this._innerHTML += html;
      // Also store HTML in a parallel array for querySelector
      if (!this._inserted) this._inserted = [];
      this._inserted.push(html);
    },
    querySelector: function (sel) {
      // Simplified stub: check cached _inserted HTML fragments
      var html = this._innerHTML || '';
      if (sel === '.widget') {
        // Widget wrapper mock — hosts a .w-h header that shares the slot's
        // innerHTML buffer (attach() now injects the ⋯ into .w-h).
        return {
          _children: [],
          querySelector: function (s2) {
            if (s2 === '.w-h') {
              return {
                _innerHTML: '',
                insertAdjacentHTML: function (pos, h) {
                  el._innerHTML += h;
                  if (!el._inserted) el._inserted = [];
                  el._inserted.push(h);
                },
              };
            }
            return null;
          },
        };
      }
      if (sel === '.wam-expand') {
        // Same node shape as the trigger: a native <button> the suite can
        // click and read listeners from. Memoized for the same reason the
        // menu node is — a fresh object per lookup would report an empty
        // _listeners and read as "attach never wired it".
        if (html.indexOf('wam-expand') !== -1) {
          if (el.__wamExpand) return el.__wamExpand;
          return (el.__wamExpand = {
            tagName: 'BUTTON',
            _attrs: {},
            _listeners: {},
            style: {},
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            getAttribute: function (a) { return this._attrs[a] || null; },
            setAttribute: function (a, v) { this._attrs[a] = String(v); },
            removeAttribute: function (a) { delete this._attrs[a]; },
            addEventListener: function (t, fn) {
              if (!this._listeners[t]) this._listeners[t] = [];
              this._listeners[t].push(fn);
            },
            removeEventListener: function (t, fn) {
              if (!this._listeners[t]) return;
              this._listeners[t] = this._listeners[t].filter(function (f) { return f !== fn; });
            },
            focus: function () {},
            parentNode: el,
          });
        }
      }
      if (sel === '.wam-trigger') {
        if (html.indexOf('wam-trigger') !== -1) {
          return {
            tagName: 'BUTTON',
            _attrs: {},
            _listeners: {},
            style: {},
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            getAttribute: function (a) {
              if (a === 'aria-expanded') return this._attrs['aria-expanded'] || 'false';
              if (a === 'disabled') return this._attrs['disabled'] || null;
              return this._attrs[a] || null;
            },
            setAttribute: function (a, v) { this._attrs[a] = String(v); },
            removeAttribute: function (a) { delete this._attrs[a]; },
            addEventListener: function (t, fn) {
              if (!this._listeners[t]) this._listeners[t] = [];
              this._listeners[t].push(fn);
            },
            removeEventListener: function (t, fn) {
              if (!this._listeners[t]) return;
              this._listeners[t] = this._listeners[t].filter(function (f) { return f !== fn; });
            },
            focus: function () {},
            parentNode: el,
          };
        }
      }
      if (sel === '.wam-menu') {
        if (html.indexOf('wam-menu') !== -1) {
          // MEMOIZED: a real querySelector returns the SAME node every time, and
          // the suite needs that — attach() looks the menu up, binds its click
          // listener to that instance, and a test that looks it up again has to
          // get the node holding those listeners. A fresh object per call silently
          // produced an empty `_listeners.click`, which reads as "attach never
          // wired a handler" rather than as a broken mock.
          if (el.__wamMenu) return el.__wamMenu;
          return (el.__wamMenu = {
            tagName: 'DIV',
            _attrs: { role: 'menu' },
            _listeners: {},
            style: {},
            classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
            get hidden() { return this._hidden; },
            set hidden(v) { this._hidden = v; },
            _hidden: true,
            getAttribute: function (a) { return this._attrs[a] || null; },
            setAttribute: function (a, v) { this._attrs[a] = String(v); },
            addEventListener: function (t, fn) {
              if (!this._listeners[t]) this._listeners[t] = [];
              this._listeners[t].push(fn);
            },
            removeEventListener: function (t, fn) {
              if (!this._listeners[t]) return;
              this._listeners[t] = this._listeners[t].filter(function (f) { return f !== fn; });
            },
            querySelectorAll: function (sel) {
              if (sel === '[role="menuitem"]:not([disabled])') {
                return [{
                  tagName: 'BUTTON',
                  _attrs: {},
                  style: {},
                  focus: function () {},
                  getAttribute: function () { return null; },
                }];
              }
              return [];
            },
            querySelector: function (sel) {
              if (sel === '[data-wam-lbl="toggle"]') {
                // Wire the label write-through so a label update (Collapse
                // ↔ Expand) patches the slot's HTML buffer — matches the
                // shell test mock idiom and lets tests assert on markup.
                return {
                  get textContent() { return ''; },
                  set textContent(v) {
                    el._innerHTML = el._innerHTML.replace(
                      />Collapse<\/span>|>Contraer<\/span>|>Expand<\/span>|>Expandir<\/span>/,
                      '>' + v + '</span>'
                    );
                  },
                };
              }
              if (sel === '[data-wam-action]') return null;
              return null;
            },
            parentNode: el,
          });
        }
      }
      if (sel === '[data-wam-lbl="toggle"]' || sel.indexOf('data-wam-lbl') !== -1) {
        if (html.indexOf('data-wam-lbl') !== -1) {
          // Same write-through: label mutations patch the slot buffer.
          return {
            get textContent() { return ''; },
            set textContent(v) {
              el._innerHTML = el._innerHTML.replace(
                />Collapse<\/span>|>Contraer<\/span>|>Expand<\/span>|>Expandir<\/span>/,
                '>' + v + '</span>'
              );
            },
          };
        }
      }
      return null;
    },
    ownerDocument: null,
    isConnected: false,
    // For __wamCleanup
    __wamCleanup: null,
    __wamObserver: null,
  };
  return el;
}

function buildSandbox(windowExtras) {
  var mockDoc = {
    addEventListener: function () {},
    removeEventListener: function () {},
    createElement: function () { return {}; },
    body: { appendChild: function () {} },
  };
  var sandbox = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    setInterval: setInterval,
    clearInterval: clearInterval,
    document: mockDoc,
    window: Object.assign({
      localStorage: {
        _store: {},
        getItem: function (k) { return this._store[k] !== undefined ? this._store[k] : null; },
        setItem: function (k, v) { this._store[k] = String(v); },
        removeItem: function (k) { delete this._store[k]; },
      },
      location: { search: '' },
      console: console,
      setTimeout: setTimeout,
      clearTimeout: clearTimeout,
      setInterval: setInterval,
      clearInterval: clearInterval,
      document: mockDoc,
    }, windowExtras || {}),
  };
  sandbox.window.document = mockDoc;
  vm.createContext(sandbox);
  return sandbox;
}

// ─── Tests ────────────────────────────────────────────────────

async function runTests() {
  var tester = new SimpleTester();

  // ─── 1. attach creates trigger + menu elements ──────────────
  await tester.group('WidgetActionMenu: attach creates trigger + menu in slot', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';

    var attached = sb.window.widgetActionMenu.attach(slot, 'Conditions', 'weather');
    t.assert(attached === true, 'attach returns true');
    t.assert(slot.getAttribute('data-wam-wired') === 'true', 'slot marked as wired');
    t.assert(typeof slot.__wamCleanup === 'function', 'cleanup function stored');
    t.assert(slot._innerHTML.indexOf('wam-trigger') !== -1, 'trigger HTML injected');
    t.assert(slot._innerHTML.indexOf('wam-menu') !== -1, 'menu HTML injected');
    t.assert(slot._innerHTML.indexOf('Hide widget') !== -1, 'English "Hide widget" text present');
  });

  // ─── 2. attach prevents double-wiring ──────────────────────
  await tester.group('WidgetActionMenu: attach prevents double-wiring', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';

    var first = sb.window.widgetActionMenu.attach(slot, 'Conditions');
    var second = sb.window.widgetActionMenu.attach(slot, 'Conditions');
    t.assert(first === true, 'first attach succeeds');
    t.assert(second === false, 'second attach returns false (no-op)');
  });

  // ─── 1b. Expand-to-full button, only for widgets that HAVE one ──
  // The ⋯ already owns the header's right edge. The new button sits
  // immediately LEFT of it and appears only when the widget has a Full
  // variant — the same question `globalOpenWidgetFullPanel` resolves, asked
  // of the one predicate in DashboardView.mjs.
  await tester.group('WidgetActionMenu: expand button renders left of ⋯ only for Full variants', function (t) {
    var opened = [];
    function sandboxWith(hasFull) {
      return buildSandbox({
        globalHasWidgetFullPanel: function (name) { return hasFull.indexOf(name) !== -1; },
        globalOpenWidgetFullPanel: function (name) { opened.push(name); return true; },
      });
    }

    // (a) A widget WITH a Full variant gets the button, positioned before
    //     the ⋯ in the header markup.
    var sbA = sandboxWith(['Conditions']);
    vm.runInContext(MENU_SRC, sbA);
    var slotA = makeMockElement('div');
    slotA._attrs['data-widget'] = 'Conditions';
    t.assert(sbA.window.widgetActionMenu.attach(slotA, 'Conditions', 'weather') === true, 'attach returns true');
    var htmlA = slotA._innerHTML;
    t.assert(htmlA.indexOf('wam-expand') !== -1, 'expand button is injected for a Full-capable widget');
    t.assert(htmlA.indexOf('wam-expand') < htmlA.indexOf('wam-trigger'),
      'the expand button comes BEFORE the ⋯ in the header (so it renders on its left)');
    t.assert(htmlA.indexOf('data-wam-expand="Conditions"') !== -1, 'the button carries the widget it expands');
    t.assert(htmlA.indexOf('Open full view') !== -1, 'the button has an English accessible name');

    // (b) Clicking it opens that widget's Full panel, exactly once, and does
    //     NOT fall through to a card-level handler.
    var expandA = slotA.__wamExpand;
    t.assert(expandA && (expandA._listeners.click || []).length === 1, 'the expand button has exactly one click listener');
    var stopped = false;
    expandA._listeners.click[0]({ stopPropagation: function () { stopped = true; } });
    t.assert(stopped, 'the click stops propagation (a card-level open must not also fire)');
    t.assert(opened.length === 1 && opened[0] === 'Conditions', 'it opens exactly this widget\'s Full panel (opened: ' + opened.join(', ') + ')');

    // (c) A widget WITHOUT a Full variant gets NO button — never a dead
    //     affordance promising a view that does not exist.
    var sbC = sandboxWith([]);
    vm.runInContext(MENU_SRC, sbC);
    var slotC = makeMockElement('div');
    slotC._attrs['data-widget'] = 'Map';
    sbC.window.widgetActionMenu.attach(slotC, 'Map', 'map');
    t.assert(slotC._innerHTML.indexOf('wam-expand') === -1, 'no expand button for a widget with no Full variant');
    t.assert(slotC._innerHTML.indexOf('wam-trigger') !== -1, 'the ⋯ trigger still renders');

    // (d) Spanish copy comes from the same key, both locales shipped.
    var sbEs = buildSandbox({
      navigator: { language: 'es-ES' },
      globalHasWidgetFullPanel: function () { return true; },
      globalOpenWidgetFullPanel: function () { return true; },
      i18nDict: { 'widget.options.openFullPanel': { en: 'Open full view', es: 'Abrir vista completa' } },
    });
    vm.runInContext(MENU_SRC, sbEs);
    var slotEs = makeMockElement('div');
    slotEs._attrs['data-widget'] = 'Conditions';
    sbEs.window.widgetActionMenu.attach(slotEs, 'Conditions', 'weather');
    t.assert(slotEs._innerHTML.indexOf('Abrir vista completa') !== -1, 'the Spanish locale gets the Spanish accessible name');

    // (e) Teardown removes the button with the trigger — a leaked expand
    //     button would keep opening a panel for an unmounted widget.
    var removed = [];
    var realRemove = slotA.removeChild.bind(slotA);
    slotA.removeChild = function (node) { removed.push(node); return realRemove(node); };
    slotA.__wamCleanup();
    t.assert(removed.indexOf(slotA.__wamExpand) !== -1,
      'cleanup removes the expand button alongside the trigger');
    t.assert(removed.length === 3,
      'cleanup removes the trigger, the expand button and the menu — nothing extra (removed: ' + removed.length + ')');
  });

  // ─── 2b. Stripped guard + existing trigger never double-injects ──
  // User report 2026-09: two ⋯ buttons. Callers strip the data-wam-wired
  // guard (removeAttribute) to force re-injection after a re-render, but
  // when the self-heal observer already re-injected a trigger, the next
  // guardless attach must NOT add a second pair.
  await tester.group('WidgetActionMenu: stripped guard + existing trigger never double-injects', function (t) {
    function MutationObserver(cb) { this._cb = cb; }
    MutationObserver.prototype.observe = function () {};
    MutationObserver.prototype.disconnect = function () {};

    var sb = buildSandbox();
    sb.MutationObserver = MutationObserver;
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'CelestialOutlook';
    slot.isConnected = true;
    var attached = sb.window.widgetActionMenu.attach(slot, 'CelestialOutlook', 'celestial');
    t.assert(attached === true, 'first attach succeeds');
    var triggerCount1 = (slot._innerHTML.match(/wam-trigger/g) || []).length;
    t.assert(triggerCount1 === 1, 'one trigger after first attach (got ' + triggerCount1 + ')');

    // The re-render wipes innerHTML → heal observer re-injects ONE pair.
    slot._innerHTML = '';
    slot._inserted = [];
    if (slot.__wamObserver && typeof slot.__wamObserver._cb === 'function') {
      slot.__wamObserver._cb([], slot.__wamObserver);
    }
    var triggerCount2 = (slot._innerHTML.match(/wam-trigger/g) || []).length;
    t.assert(triggerCount2 === 1, 'heal re-injects exactly one trigger (got ' + triggerCount2 + ')');

    // Now the buggy caller: strips the guard and attaches AGAIN while the
    // healed trigger is still in the DOM → must be a no-op (no second pair).
    slot.removeAttribute('data-wam-wired');
    var re = sb.window.widgetActionMenu.attach(slot, 'CelestialOutlook', 'celestial');
    t.assert(re === false, 'guardless attach with trigger present returns false');
    var triggerCount3 = (slot._innerHTML.match(/wam-trigger/g) || []).length;
    t.assert(triggerCount3 === 1, 'still exactly ONE trigger after guardless re-attach (got ' + triggerCount3 + ')');
    var menuCount3 = (slot._innerHTML.match(/wam-menu/g) || []).length;
    t.assert(menuCount3 === 1, 'still exactly ONE menu after guardless re-attach (got ' + menuCount3 + ')');
  });

  // ─── 3. detach cleans up ─────────────────────────────────
  await tester.group('WidgetActionMenu: detach removes wiring', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';

    sb.window.widgetActionMenu.attach(slot, 'Conditions');
    t.assert(slot.getAttribute('data-wam-wired') === 'true', 'precondition: wired');

    sb.window.widgetActionMenu.detach(slot);
    t.assert(slot.getAttribute('data-wam-wired') !== 'true', 'wiring flag removed');
    t.assert(slot.__wamCleanup === null, 'cleanup function nulled');
  });

  // ─── 4. Spanish locale ───────────────────────────────────
  await tester.group('WidgetActionMenu: Spanish locale menu text', function (t) {
    var sb = buildSandbox({ navigator: { language: 'es-ES' } });
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';

    sb.window.widgetActionMenu.attach(slot, 'Conditions');
    t.assert(slot._innerHTML.indexOf('Ocultar widget') !== -1, 'Spanish "Ocultar widget" text');
    t.assert(slot._innerHTML.indexOf('Configuración') !== -1, 'Spanish "Configuración" text');
    t.assert(slot._innerHTML.indexOf('Contraer') !== -1, 'Spanish "Contraer" text');
  });

  // ─── 5. Settings disabled when no pluginId ──────────────
  await tester.group('WidgetActionMenu: Settings disabled when no pluginId', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'SystemWidget';

    sb.window.widgetActionMenu.attach(slot, 'SystemWidget');
    t.assert(slot._innerHTML.indexOf('aria-disabled') !== -1, 'settings item has aria-disabled');
    t.assert(slot._innerHTML.indexOf('disabled') !== -1, 'settings item has disabled attr');
  });

  await tester.group('WidgetActionMenu: Settings routes to the inspector config panel first', function (t) {
    // User request: the ⋯ Settings action must point at the SAME action as
    // the widget's in-card settings gear — the plugin's right-inspector
    // config panel when one exists (inspiration → 'inspiration-config'),
    // falling back to the Preferences panel section.
    t.assert(/var CONFIG_PANEL_BY_PLUGIN = \{[\s\S]*?inspiration: 'inspiration-config'/.test(MENU_SRC),
      'pluginId → config panel map includes inspiration-config');
    // The Inspiration dashboard widget is a Discovery-plugin surface
    // (slot-inspiration under discovery), so the ⋯ Settings action must
    // open the inspiration-config right panel (user request).
    t.assert(/var CONFIG_PANEL_BY_PLUGIN = \{[\s\S]*?discovery: 'inspiration-config'/.test(MENU_SRC),
      'pluginId → config panel map includes discovery → inspiration-config');
    // The Celestial Outlook widget is a Celestial-plugin surface.
    t.assert(/var CONFIG_PANEL_BY_PLUGIN = \{[\s\S]*?celestial: 'celestial-outlook-config'/.test(MENU_SRC),
      'pluginId → config panel map includes celestial → celestial-outlook-config');
    t.assert(/window\.globalRightInspector\.mountPanel\(panelId\)[\s\S]*?globalShowPanel\('preferences'/.test(MENU_SRC),
      'settings prefers the inspector config panel, falls back to Preferences');
    t.assert(!/globalShowPanel\('preferences', \{ section: pluginId \}\);[\s\S]*?globalRightInspector/.test(MENU_SRC)
      && /if \(panelId && window\.globalRightInspector/.test(MENU_SRC),
      'the inspector path is tried BEFORE the Preferences fallback');

    // User request: the ⚙️ Settings item was indented differently from the
    // other menu items — its emoji was inline text while every other item
    // wraps the icon in the fixed-width .wam-item-ico span (18px), so the
    // label column did not align. Every settings variant (enabled/disabled)
    // must wrap the emoji in the same .wam-item-ico span. The menu is now
    // built by a single locale-aware builder (_wamT keys), so we assert on
    // both source variants and runtime EN/ES output.
    // THE ICON IS THE SHELL GLYPH, not an emoji (the menu draws `svgSettings`
    // from UL_ICONS so it matches the ⋯ and the other items). What the rule
    // pins is the WRAPPER: every settings variant puts its icon inside the
    // fixed-width .wam-item-ico span, so the label column lines up.
    var settingsVariants = (MENU_SRC.match(/wam-item-settings[\s\S]*?wam-item-ico[\s\S]*?<\/span>[\s\S]*?<\/button>/g) || []);
    t.assert(settingsVariants.length >= 2,
      'settings variants wrap their icon in .wam-item-ico — got ' + settingsVariants.length);
    t.assert((MENU_SRC.match(/_wamIco\('svgSettings'/g) || []).length >= 2,
      'both settings variants draw the shell\u2019s settings glyph');
    var bareSettings = (MENU_SRC.match(/wam-item-settings[\s\S]*?role="menuitem"[^>]*>(?:⚙️|Settings|Configuración)\s*<\/button>/g) || []).length;
    t.assert(bareSettings === 0,
      'no settings variant leaves its icon or label as bare inline text');
    var enSb = buildSandbox();
    vm.runInContext(MENU_SRC, enSb);
    var enSlot = makeMockElement('div');
    enSb.window.widgetActionMenu.attach(enSlot, 'Test', 'testPlugin');
    t.assert(/wam-item-settings[\s\S]*?<span class="wam-item-ico">[\s\S]*?<\/span>[\s\S]*?Settings/.test(enSlot._innerHTML),
      'EN runtime settings item wraps its icon in .wam-item-ico');
    var esSb = buildSandbox({ navigator: { language: 'es-ES' } });
    vm.runInContext(MENU_SRC, esSb);
    var esSlot = makeMockElement('div');
    esSb.window.widgetActionMenu.attach(esSlot, 'Test', 'testPlugin');
    t.assert(/wam-item-settings[\s\S]*?<span class="wam-item-ico">[\s\S]*?<\/span>[\s\S]*?Configuración/.test(esSlot._innerHTML),
      'ES runtime settings item wraps its icon in .wam-item-ico');
  });

  // ─── 5b. No per-surface margin neutralizer needed ─────────
  // The unscoped `button { margin-top: 25px }` rule in _forms.css is now scoped
  // to the permanently hidden #setup-view container, and _preamble.css carries
  // the global form-control reset (`button, input, select, textarea, label,
  // form { margin: 0 }`). The defensive `margin: 0` the shared .wam-item
  // primitive used to carry was measured dead in Chromium against real markup
  // and retired; src/styles/styles.tests.js rule 6 now pins the global reset it
  // depended on. The widget's own injected WAM_CSS keeps its copy, because that
  // sheet is self-contained and must not depend on the app reset's load order.
  await tester.group('WidgetActionMenu: .wam-item needs no legacy margin neutralizer', function (t) {
    t.assert(/\.wam-item\{display:flex;align-items:center;gap:8px;width:100%;margin:0;/.test(MENU_SRC),
      'injected WAM_CSS .wam-item keeps its own margin:0 (self-contained sheet)');
    var widgetsCss = fs.readFileSync(
      path.join(__dirname, '../../styles/styles/_widgets.css'),
      'utf8'
    );
    var block = (widgetsCss.match(/\.wam-item \{[\s\S]*?\}/) || [''])[0];
    t.assert(block.length > 0 && !/margin/.test(block),
      '_widgets.css .wam-item declares no margin (retired: the leak is scoped to #setup-view)');
  });

  // ─── 6. Persisted state restored on attach ──────────────
  await tester.group('WidgetActionMenu: persisted state restored on attach', function (t) {
    var sb = buildSandbox({
      localStorage: {
        _store: {
          'td_widget_state': '{\"Conditions\":\"mini\"}',
        },
        getItem: function (k) { return this._store[k] !== undefined ? this._store[k] : null; },
        setItem: function (k, v) { this._store[k] = String(v); },
        removeItem: function (k) { delete this._store[k]; },
      },
      WidgetRegistry: {
        setWidgetState: function (slot, state) {
          slot.setAttribute('data-widget-state', state);
        },
      },
    });
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';

    sb.window.widgetActionMenu.attach(slot, 'Conditions');
    t.assert(slot.getAttribute('data-widget-state') === 'mini', 'persisted mini state restored');
  });

  // ─── 7. closeMenu helper ─────────────────────────────────
  // ─── 8. Persisted mini state restored on attach (Phase 131 — collapse button removed) ──
  await tester.group('WidgetActionMenu: persisted mini state restored on attach', function (t) {
    var sb = buildSandbox({
      localStorage: {
        _store: {
          'td_widget_state': '{\"Conditions\":\"mini\"}',
        },
        getItem: function (k) { return this._store[k] !== undefined ? this._store[k] : null; },
        setItem: function (k, v) { this._store[k] = String(v); },
        removeItem: function (k) { delete this._store[k]; },
      },
      WidgetRegistry: {
        setWidgetState: function (slot, state) {
          slot.setAttribute('data-widget-state', state);
        },
      },
    });
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';

    sb.window.widgetActionMenu.attach(slot, 'Conditions');
    t.assert(slot.getAttribute('data-widget-state') === 'mini',
      'persisted mini state restored on slot');
  });

  // ─── 8b. Collapsed-by-default label: a slot ALREADY in mini state
  // (product default / deferred re-apply) with NO td_widget_state entry
  // must offer "Expand" — the restart label regression.
  await tester.group('WidgetActionMenu: label matches live mini state on attach (no persisted entry)', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'CelestialOutlook';
    slot._attrs['data-widget-state'] = 'mini'; // dashboard product default

    sb.window.widgetActionMenu.attach(slot, 'CelestialOutlook');
    t.assert(slot.getAttribute('data-widget-state') === 'mini',
      'slot stays mini');
    t.assert(slot._innerHTML.indexOf('>Expand<') !== -1,
      'toggle label reads Expand for a mini card (was stuck on Collapse)');
  });

  // ─── 8c. Expanded card keeps the "Collapse" label (no regression).
  await tester.group('WidgetActionMenu: expanded slot keeps Collapse label', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Forecast';
    slot._attrs['data-widget-state'] = 'expanded';

    sb.window.widgetActionMenu.attach(slot, 'Forecast');
    t.assert(slot._innerHTML.indexOf('>Collapse<') !== -1,
      'expanded card still offers Collapse');
  });

  // ─── 9. Self-heal: re-render wipe re-injects the trigger ──
  await tester.group('WidgetActionMenu: trigger self-heals after re-render wipe', function (t) {
    // MutationObserver stub so attach() wires the self-heal observer.
    function MutationObserver(cb) { this._cb = cb; }
    MutationObserver.prototype.observe = function () {};
    MutationObserver.prototype.disconnect = function () {};

    var sb = buildSandbox();
    sb.MutationObserver = MutationObserver;
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Conditions';
    slot.isConnected = true;

    var attached = sb.window.widgetActionMenu.attach(slot, 'Conditions', 'weather');
    t.assert(attached === true, 'attach succeeds');
    t.assert(slot._innerHTML.indexOf('wam-trigger') !== -1, 'trigger injected into header');
    t.assert(slot.__wamObserver && typeof slot.__wamObserver._cb === 'function',
      'self-heal observer wired on slot');

    // Simulate a widget re-render that wipes the slot innerHTML (the exact
    // path that previously left widgets without a ⋯ until DashboardView's
    // timer re-attach ran).
    slot._innerHTML = '';
    slot._inserted = [];
    var obs = slot.__wamObserver;
    obs._cb([], obs);

    t.assert(slot._innerHTML.indexOf('wam-trigger') !== -1,
      'trigger re-injected after innerHTML wipe');
    t.assert(slot._innerHTML.indexOf('wam-menu') !== -1,
      'menu re-injected after innerHTML wipe');
    t.assert(slot.getAttribute('data-wam-wired') === 'true',
      'wired flag re-set after re-attach');
  });

  // ─── 10. Open lifts the slot above sibling cards (stacking fix) ──
  await tester.group('WidgetActionMenu: openMenu lifts the slot above siblings, close restores', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    // Real DOM shape: slot[data-widget] > .widget > .w-h > (.wam-trigger, .wam-menu).
    // The menu needs a closest('[data-widget]') that resolves to the slot.
    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Forecast';
    var menu = {
      _hidden: true,
      classList: { _classes: [], add: function (c) { if (this._classes.indexOf(c) === -1) this._classes.push(c); }, remove: function (c) { var i = this._classes.indexOf(c); if (i !== -1) this._classes.splice(i, 1); } },
      closest: function (sel) { return sel === '[data-widget]' ? slot : null; },
      querySelector: function () { return null; },
      setAttribute: function () {},
      getAttribute: function () { return null; },
      addEventListener: function () {},
    };
    Object.defineProperty(menu, 'hidden', {
      get: function () { return this._hidden; },
      set: function (v) { this._hidden = v; },
    });
    var trigger = {
      _attrs: { 'aria-expanded': 'false' },
      setAttribute: function (a, v) { this._attrs[a] = String(v); },
      getAttribute: function (a) { return this._attrs[a] || null; },
      focus: function () {},
    };

    sb.window.widgetActionMenu._openMenu(trigger, menu);
    t.assert(menu._hidden === false, 'menu revealed');
    t.assert(trigger._attrs['aria-expanded'] === 'true', 'trigger marked expanded');
    t.assert(slot.classList.contains('wam-open'),
      'openMenu adds wam-open to the slot (z-index lift above sibling cards)');

    sb.window.widgetActionMenu._closeMenu(trigger, menu);
    t.assert(menu._hidden === true, 'menu hidden after close');
    t.assert(!slot.classList.contains('wam-open'),
      'closeMenu removes wam-open from the slot (stacking lift restored)');
  });

  // ─── 11. Teardown while open must drop the stacking lift ──
  await tester.group('WidgetActionMenu: cleanup removes wam-open even when menu open', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Forecast';

    // Attach, then simulate an open menu by adding the class exactly as
    // openMenu does, then tear down WITHOUT closeMenu (self-heal path: a
    // re-render wipes innerHTML and __wamCleanup re-attaches).
    sb.window.widgetActionMenu.attach(slot, 'Forecast', 'weather');
    slot.classList.add('wam-open');
    t.assert(slot.classList.contains('wam-open'), 'precondition: menu open (class set)');

    sb.window.widgetActionMenu.detach(slot);
    t.assert(!slot.classList.contains('wam-open'),
      'detach/cleanup strips wam-open (no stale z-index:100 lift)');
  });

  await tester.group('WidgetActionMenu: closeMenu sets aria-expanded false + hides', function (t) {
    var sb = buildSandbox();
    vm.runInContext(MENU_SRC, sb);

    var trigger = {
      _attrs: { 'aria-expanded': 'true' },
      setAttribute: function (a, v) { this._attrs[a] = String(v); },
      getAttribute: function (a) { return this._attrs[a] || null; },
      focus: function () {},
    };
    var menu = { _hidden: false };
    Object.defineProperty(menu, 'hidden', {
      get: function () { return this._hidden; },
      set: function (v) { this._hidden = v; },
    });

    sb.window.widgetActionMenu._closeMenu(trigger, menu);
    t.assert(trigger._attrs['aria-expanded'] === 'false', 'aria-expanded set to false');
    t.assert(menu._hidden === true, 'menu hidden after close');
  });

  await tester.group('WidgetActionMenu: menu-background clicks never leak to card open handlers', function (t) {
    // User request (2026-09): clicking the ⋯ menu (item OR the gutter between
    // items) opened the widget's full panel instead of acting on the menu.
    // The menu must stop propagation for EVERY click on its own surface —
    // including clicks that miss a [data-wam-action] item (menu padding),
    // so card-level delegated "tap to open full panel" handlers never fire.
    t.assert(/if \(!item\) \{[^}]*e\.stopPropagation\(\);[^}]*return;/.test(MENU_SRC),
      'onMenuClick stops propagation even when the click misses a menu item');
    t.assert(/var onMenuClick = function \(e\) \{[\s\S]*?e\.stopPropagation\(\);/.test(MENU_SRC),
      'onMenuClick stops propagation on every menu click');
  });

  // ── The Refresh item is the REAL caller of window.refresh{Name}Widget ──
  //
  // Audit D24 recorded `refreshAchievementsWidget` as dead: "defined, exported and
  // described in its file header, and has no caller". That is true of a STATIC grep
  // and false of the code: WidgetActionMenu builds the hook name by CONSTRUCTION
  // (`window['refresh' + widgetName + 'Widget']`), so no static name search can find
  // the caller and the ⋯ → Refresh item on the Achievements card is exactly it.
  //
  // This matters in both directions, which is why the hook must be pinned rather than
  // deleted on the strength of a grep:
  //   - DELETING the export would remove a working user affordance, because the item
  //     is gated on the hook existing.
  //   - And calling it from the trip-completion unlock path would be pointless: the
  //     unlock runs while the Active Trip owns #shell-canvas (the dashboard DOM is
  //     destroyed), there is no Achievements slot in hand, and getAll() already reads
  //     the freshly archived trip synchronously. Returning to the dashboard re-mounts.
  await tester.group('WidgetActionMenu: the Refresh item is gated on, and calls, the refresh hook', function (t) {
    // 1. With the hook present the item is rendered.
    var sb = buildSandbox();
    var called = [];
    sb.window.refreshAchievementsWidget = function (slotEl) { called.push(slotEl); };
    vm.runInContext(MENU_SRC, sb);
    var slot = makeMockElement('div');
    slot._attrs['data-widget'] = 'Achievements';
    sb.window.widgetActionMenu.attach(slot, 'Achievements', 'achievements');
    t.assert(slot._innerHTML.indexOf('wam-item-refresh') !== -1,
      'the Refresh item is offered when window.refreshAchievementsWidget exists');
    t.assert(slot._innerHTML.indexOf('data-wam-action="refresh"') !== -1,
      'and it is a real menu action, not a label');

    // 2. Clicking it calls the hook with the slot. This is the assertion the audit's
    //    "no caller" claim fails — the ⋯ item IS the caller. Driven through the real
    //    listener the attach registered on the menu element, not a re-implemented
    //    dispatch, so it exercises the switch arm rather than restating it.
    var menuEl = slot.querySelector('.wam-menu');
    t.assert(!!menuEl && !!(menuEl._listeners && menuEl._listeners.click && menuEl._listeners.click.length),
      'attach wires a click listener on the menu it injected');
    var refreshItem = {
      getAttribute: function (a) { return a === 'data-wam-action' ? 'refresh' : null; },
    };
    var evt = {
      target: { closest: function (sel) { return sel === '[data-wam-action]' ? refreshItem : null; } },
      stopPropagation: function () {},
    };
    menuEl._listeners.click[0](evt);
    t.assert(called.length === 1 && called[0] === slot,
      'clicking ⋯ → Refresh calls window.refreshAchievementsWidget(slot) — the hook is NOT dead');
    t.assert(slot.getAttribute('hidden') !== 'false',
      'and the menu closes itself rather than staying open over the refreshed card');

    // 3. Without the hook the item is absent — the gate is what makes the hook
    //    load-bearing, so a widget with no refresh handler gets no dead item.
    var sb2 = buildSandbox();
    vm.runInContext(MENU_SRC, sb2);
    var slot2 = makeMockElement('div');
    slot2._attrs['data-widget'] = 'ReadOnlyThing';
    sb2.window.widgetActionMenu.attach(slot2, 'ReadOnlyThing', 'system');
    t.assert(slot2._innerHTML.indexOf('wam-item-refresh') === -1,
      'a widget with no refresh hook gets no Refresh item (opt-in, so no dead affordance)');

    // 4. The convention is name-CONSTRUCTED, which is exactly why a grep for the
    //    identifier cannot find the caller. Asserted so nobody "simplifies" it into
    //    a literal and breaks the hook for every other widget.
    var constructed = (MENU_SRC.match(/'refresh'\s*\+\s*widgetName\s*\+\s*'Widget'/g) || []).length;
    t.assert(constructed >= 2,
      'BOTH the gate and the dispatcher build the hook name by concatenation ('
      + constructed + ' sites) — that construction is why the caller is invisible to grep');
    t.assert(!/window\.refresh[A-Z][A-Za-z]*Widget\s*===/.test(MENU_SRC),
      'neither site hard-codes a widget name (a literal gate would break every widget but one)');

    // 5. And the achievement widget still PUBLISHES the hook.
    var achSrc = fs.readFileSync(
      path.join(__dirname, 'AchievementsWidget.mjs'), 'utf8');
    t.assert(/window\.refreshAchievementsWidget\s*=\s*refreshAchievementsWidget\s*;/.test(achSrc),
      'AchievementsWidget still publishes its own refresh function (assigning undefined would be the same defect)');
    t.assert(/function\s+refreshAchievementsWidget\s*\(/.test(achSrc),
      'the function it publishes still exists (D24 proposed deleting both)');
    t.assert(/export\s*\{[^}]*refreshAchievementsWidget/.test(achSrc),
      'and still exports it, so the ES mirror keeps the same surface');
  });

  // ── Final report ──────────────────────────────────────────
  var passed = tester.report();
  if (!passed) process.exit(1);
}

runTests().catch(function (err) {
  console.error('Test runner crashed:', err && err.message || err);
  process.exit(1);
});
