/**
 * DashboardCustomizeMenu.tests.js — dashboard widget-visibility popover tests.
 *
 * Coverage (7 groups):
 *   1. Static source check — no ESM, window-global contract, persistence key.
 *   2. Opens popover listing widget slots in DOM (grid) order with sections.
 *   3. Toggling a widget persists td_widget_visibility + re-arranges dashboard.
 *   4. WidgetRegistry meta (label/icon) is resolved for display.
 *   5. Missing grids → returns false (caller falls back to Widgets panel).
 *   6. Escape dismisses the popover; footer opens the full Widgets gallery.
 *   7. Widgets whose owning plugin is disabled are hidden from the list
 *      even when their slot still carries innerHTML content (mountSlots
 *      re-populates disabled slots after the arrange loop empties them).
 *
 * Run:    node src/views/DashboardCustomizeMenu.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

const VIEW_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(VIEW_DIR, 'DashboardCustomizeMenu.mjs'), 'utf8');

// ── Minimal DOM mock (matches project test conventions) ───────────────
function _mkEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    className: '',
    id: '',
    style: {},
    parentNode: null,
    _children: [],
    _attrs: {},
    _html: '',
    _text: '',
    _listeners: {},
    appendChild(child) { child.parentNode = this; this._children.push(child); return child; },
    removeChild(child) {
      const i = this._children.indexOf(child);
      if (i >= 0) { this._children.splice(i, 1); child.parentNode = null; }
      return child;
    },
    insertBefore(child, refChild) {
      if (!child) return child;
      const i = this._children.indexOf(refChild);
      if (i === -1) { this.appendChild(child); return child; }
      // Remove if already present so a re-insert moves the node.
      const cur = this._children.indexOf(child);
      if (cur !== -1) this._children.splice(cur, 1);
      const j = this._children.indexOf(refChild);
      this._children.splice(j, 0, child);
      child.parentNode = this;
      return child;
    },
    focus() {},
    get nextSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode._children.indexOf(this);
      return (i >= 0 && i + 1 < this.parentNode._children.length) ? this.parentNode._children[i + 1] : null;
    },
    get previousSibling() {
      if (!this.parentNode) return null;
      const i = this.parentNode._children.indexOf(this);
      return i > 0 ? this.parentNode._children[i - 1] : null;
    },
    contains(node) {
      let n = node;
      while (n) { if (n === this) return true; n = n.parentNode; }
      return false;
    },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    },
    removeEventListener() {},
    querySelectorAll(sel) {
      // Real-DOM behavior for the briefing-merge wrapper: [data-widget]
      // walks live children (clones land there in the merge path).
      if (sel === '[data-widget]') {
        return this._children.filter(c =>
          typeof c.getAttribute === 'function' && c.getAttribute('data-widget'));
      }
      return [];
    },
    cloneNode(deep) {
      // Spec-accurate: innerHTML/content derives from child nodes, so a
      // shallow clone (deep=false) carries NO content — mirrors the real
      // DOM where cloneNode(false).innerHTML === ''. The customize merge
      // clones slots shallowly into a wrapper and the hasContent guard
      // reads innerHTML; this accuracy is what pins the deep-clone fix
      // (shallow clones would drop every secondary-grid widget).
      const el = _mkEl(this.tagName);
      el.className = this.className;
      el.id = this.id;
      el._attrs = Object.assign({}, this._attrs);
      el._listeners = {};
      if (deep) {
        el._html = String(this._html || '');
        el._text = String(this._text || '');
        this._children.forEach(c => el.appendChild(c.cloneNode(true)));
      }
      return el;
    },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v); },
    get offsetWidth() { return 240; },
    get offsetHeight() { return 320; },
    getBoundingClientRect() { return { left: 100, top: 100, bottom: 140, right: 320, width: 220, height: 40 }; },
  };
  return el;
}

function _mkSlot(id, name) {
  const el = _mkEl('div');
  el.id = id;
  el._attrs.id = id;
  el._attrs['data-widget'] = name;
  el._html = '<span>content</span>'; // hasContent guard needs non-empty innerHTML
  return el;
}

function _mkGrid(id, slots) {
  const el = _mkEl('div');
  el.id = id;
  el._slots = slots || [];
  el.querySelectorAll = function (sel) {
    if (sel === '[data-widget]') return this._slots.slice();
    return [];
  };
  return el;
}

function buildMockDom(opts) {
  opts = opts || {};
  const doc = {
    body: _mkEl('body'),
    _byId: {},
    _listeners: {},
    getElementById(id) { return this._byId[id] || null; },
    createElement(tag) { return _mkEl(tag); },
    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this._listeners[type] || [];
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
  };
  if (!opts.noGrids) {
    doc._byId['dw-focus-grid'] = _mkGrid('dw-focus-grid', [
      _mkSlot('slot-forecast', 'Forecast')
    ]);
    doc._byId['dw-secondary-grid'] = _mkGrid('dw-secondary-grid', [
      _mkSlot('slot-saved-routes', 'SavedRoutes'),
      _mkSlot('slot-skyline', 'Skyline')
    ]);
  }
  return doc;
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const arrangeCalls = { count: 0 };
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    innerWidth: 1280,
    innerHeight: 800,
    globalArrangeDashboardWidgets: function () { arrangeCalls.count++; },
    globalRightInspector: {
      mountPanel: function (panelId) { return panelId === 'widgets'; }
    },
    globalShowPanel: function () { return true; },
    globalT: function () { return undefined; },
    WidgetRegistry: {
      getMeta: function (name) {
        const meta = {
          'Forecast': { label: 'Forecast', icon: '⛅' },
          'SavedRoutes': { label: 'Saved Routes', icon: '🧭' },
          'Skyline': { label: 'Skyline & Sun Curve', icon: '🌅' }
        };
        return meta[name] || null;
      }
    }
  };
  const doc = buildMockDom(opts);
  const sb = {
    console: console,
    // _wireDismiss registers its document listeners via setTimeout(0).
    // Run it synchronously so the test can trigger Escape right after open.
    setTimeout: function (fn) { if (typeof fn === 'function') fn(); return 0; },
    clearTimeout: function () {},
    setInterval: function () { return 0; },
    clearInterval: function () {},
    document: doc,
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb, doc: doc, storage: storage, arrangeCalls: arrangeCalls };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('DashboardCustomizeMenu.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.globalOpenDashboardCustomize\s*=/.test(mjsSrc), 'window global attached');
    t.assert(/'td_widget_visibility'/.test(mjsSrc), 'uses td_widget_visibility persistence key (fallback)');
    t.assert(/WidgetPersistence\.(load|save)/.test(mjsSrc), 'routes persistence through canonical WidgetPersistence adapter (PR-R3.1)');
    t.assert(/rail-ctx-item/.test(mjsSrc), 'reuses .rail-ctx-* popover chrome');
    t.assert(/dw-focus-grid/.test(mjsSrc) && /dw-secondary-grid/.test(mjsSrc), 'reads both dashboard grids');
    t.assert(/globalArrangeDashboardWidgets/.test(mjsSrc), 're-arranges dashboard after toggle');
    t.assert(/td_widget_order/.test(mjsSrc), 'uses td_widget_order order persistence key (fallback)');
    t.assert(/WidgetPersistence\.(loadOrder|saveOrder)/.test(mjsSrc), 'routes order through canonical WidgetPersistence adapter');
    t.assert(/rail-ctx-grip/.test(mjsSrc), 'renders drag grip affordance (rail pattern)');
    t.assert(/data-dwc-section/.test(mjsSrc), 'section-constrained reorder attribute present');
    // TODO batch: canvas-tools reuse on the Active Trip — the popover falls
    // back to the ov-* grids and dispatches to the matching arrange fn.
    t.assert(/ov-focus-grid/.test(mjsSrc) && /ov-secondary-grid/.test(mjsSrc), 'resolves the Active Trip ov-* grids as a fallback');
    t.assert(/globalArrangeActiveTripWidgets/.test(mjsSrc), 're-arranges the active-trip grids after toggle when mounted');
    t.assert(/globalArrangeDashboardWidgets/.test(mjsSrc), 'still re-arranges the dashboard grids otherwise');
    t.assert(/kept\s*=\s*existing\.filter/.test(mjsSrc) && /_readOrder/.test(mjsSrc), 'order merge preserves the other views entries in the shared td_widget_order key');
  });

  await tester.group('opens popover with sections in DOM order', (t) => {
    const { sandbox, doc } = buildSandbox({});
    vm.runInContext(mjsSrc, sandbox);
    const opened = sandbox.window.globalOpenDashboardCustomize({ getBoundingClientRect: function () {
      return { left: 10, top: 10, bottom: 40, right: 60, width: 50, height: 30 };
    } });
    t.assert(opened === true, 'returns true when grids exist');
    const menu = doc.body._children[doc.body._children.length - 1];
    t.assert(menu && menu.className === 'rail-ctx-menu', 'menu appended to body with rail-ctx-menu class');
    // Section headers in grid order: Focus first, then Everything else.
    const texts = (menu ? menu._children : []).map(c => c.textContent);
    t.assert(texts.indexOf('🎯 Focus') !== -1, 'renders Focus section header');
    t.assert(texts.indexOf('📂 Everything else') !== -1, 'renders Everything-else section header');
    const items = (menu ? menu._children : []).filter(c => c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    t.assert(items.length === 3, 'lists all 3 widget slots (1 focus + 2 secondary)');
    t.assert(items[0] && items[0].getAttribute('data-slot') === 'slot-forecast', 'first item is first focus slot');
    t.assert(items[2] && items[2].getAttribute('data-slot') === 'slot-skyline', 'last item is last secondary slot');
  });

  await tester.group('title is context-aware: dashboard default vs Active Trip label', (t) => {
    const { sandbox, doc } = buildSandbox({});
    vm.runInContext(mjsSrc, sandbox);
    // Dashboard: no opts → the default "Customize dashboard" title.
    sandbox.window.globalOpenDashboardCustomize({ getBoundingClientRect: function () {
      return { left: 10, top: 10, bottom: 40, right: 60, width: 50, height: 30 };
    } });
    const menu1 = doc.body._children[doc.body._children.length - 1];
    const title1 = (menu1._children || []).filter(c => c.className === 'rail-ctx-title')[0];
    t.assert(title1 && title1.textContent === 'Customize dashboard',
      'dashboard open keeps the default \'Customize dashboard\' title (got: ' + (title1 && title1.textContent) + ')');
    // Active Trip: passes titleKey/titleFallback → popover is retitled.
    sandbox.window.globalOpenDashboardCustomize({ getBoundingClientRect: function () {
      return { left: 10, top: 10, bottom: 40, right: 60, width: 50, height: 30 };
    } }, { titleKey: 'activeTrip.customize.title', titleFallback: "Customize Trip's Widgets" });
    const menu2 = doc.body._children[doc.body._children.length - 1];
    const title2 = (menu2._children || []).filter(c => c.className === 'rail-ctx-title')[0];
    t.assert(title2 && title2.textContent === "Customize Trip's Widgets",
      'Active Trip open retitles the popover to \'Customize Trip\'s Widgets\' (got: ' + (title2 && title2.textContent) + ')');
    t.assert(title2 && title2.parentNode && title2.parentNode.getAttribute('aria-label') === "Customize Trip's Widgets",
      'menu aria-label follows the context title');
  });

  await tester.group('toggling a widget persists + re-arranges', (t) => {
    const { sandbox, doc, storage, arrangeCalls } = buildSandbox({});
    vm.runInContext(mjsSrc, sandbox);
    sandbox.window.globalOpenDashboardCustomize();
    const menu = doc.body._children[doc.body._children.length - 1];
    const items = menu._children.filter(c => c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    const first = items[0];
    t.assert(first.getAttribute('aria-checked') === 'true', 'widget starts visible (aria-checked true)');
    first._listeners.click[0]({ stopPropagation: function () {} });
    const vis = JSON.parse(storage['td_widget_visibility'] || '{}');
    t.assert(vis['slot-forecast'] === false, 'persists hidden=false for toggled slot');
    t.assert(first.getAttribute('aria-checked') === 'false', 'aria-checked flips to false');
    t.assert(arrangeCalls.count === 1, 'globalArrangeDashboardWidgets called once');
    // Toggle back on.
    first._listeners.click[0]({ stopPropagation: function () {} });
    const vis2 = JSON.parse(storage['td_widget_visibility'] || '{}');
    t.assert(vis2['slot-forecast'] === true, 'second toggle re-shows widget');
  });

  await tester.group('WidgetRegistry meta resolved for labels/icons', (t) => {
    const { sandbox, doc } = buildSandbox({});
    vm.runInContext(mjsSrc, sandbox);
    sandbox.window.globalOpenDashboardCustomize();
    const menu = doc.body._children[doc.body._children.length - 1];
    const items = menu._children.filter(c => c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    t.assert(items[0]._children.some(c => c.className === 'rail-ctx-label' && c.textContent === 'Forecast'), 'label from WidgetRegistry meta');
    t.assert(items[0]._children.some(c => c.className === 'rail-ctx-ico' && c.textContent === '⛅'), 'icon from WidgetRegistry meta');
  });

  await tester.group('missing grids → returns false (panel fallback)', (t) => {
    const { sandbox } = buildSandbox({ noGrids: true });
    vm.runInContext(mjsSrc, sandbox);
    const opened = sandbox.window.globalOpenDashboardCustomize();
    t.assert(opened === false, 'returns false when dashboard grids absent');
  });

  await tester.group('plugin-disabled widgets are hidden even with stale content', (t) => {
    const { sandbox, doc } = buildSandbox({});
    // Map slot-skyline → 'map' plugin and disable that plugin in storage.
    sandbox.window.pluginList = [{
      id: 'map',
      surfaces: { widget: [{ slot: 'slot-skyline', dataWidget: 'Skyline' }] }
    }];
    sandbox.window.localStorage.setItem('plugin_map', 'false');
    // Give the disabled slot innerHTML content — the exact case where the
    // old hasContent-only guard leaked it back into the menu.
    const secGrid = doc._byId['dw-secondary-grid'];
    const sky = secGrid._slots.find(s => s.id === 'slot-skyline');
    if (sky) sky._html = '<span>stale mounted content</span>';

    vm.runInContext(mjsSrc, sandbox);
    sandbox.window.globalOpenDashboardCustomize();
    const menu = doc.body._children[doc.body._children.length - 1];
    const items = (menu ? menu._children : [])
      .filter(c => c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    const slots = items.map(i => i.getAttribute('data-slot'));
    t.assert(slots.indexOf('slot-skyline') === -1,
      'disabled-plugin slot is excluded despite non-empty innerHTML');
    t.assert(slots.indexOf('slot-forecast') !== -1 && slots.indexOf('slot-saved-routes') !== -1,
      'plugin-enabled slots still listed');
  });

  await tester.group('Alt+Arrow reorder persists td_widget_order + re-arranges (section-constrained)', (t) => {
    // Give the menu a real querySelectorAll that mirrors the live-DOM row
    // query used by _commitReorder + the Alt+Arrow handler.
    function wireMenuRows(menu) {
      menu.querySelectorAll = function (sel) {
        const sectionMatch = /data-dwc-section="([^"]+)"/.exec(sel);
        return menu._children.filter(function (c) {
          if (c.className !== 'rail-ctx-item' || c.className.indexOf('dwc-footer') !== -1) return false;
          if (!c.getAttribute('data-slot')) return false;
          if (sectionMatch && c.getAttribute('data-dwc-section') !== sectionMatch[1]) return false;
          return true;
        });
      };
    }

    const { sandbox, doc, storage, arrangeCalls } = buildSandbox({});
    vm.runInContext(mjsSrc, sandbox);
    sandbox.window.globalOpenDashboardCustomize();
    const menu = doc.body._children[doc.body._children.length - 1];
    wireMenuRows(menu);
    const itemFor = function (slot) {
      return menu._children.find(c =>
        c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer') &&
        c.getAttribute('data-slot') === slot);
    };
    const forecast = itemFor('slot-forecast');
    const savedRoutes = itemFor('slot-saved-routes');
    const skyline = itemFor('slot-skyline');

    // Move the last secondary widget (skyline) UP within its section.
    skyline._listeners.keydown[0]({ altKey: true, key: 'ArrowUp', preventDefault: function () {} });
    t.assert((JSON.parse(storage['td_widget_order'] || '[]') || []).join(',') ===
      'slot-forecast,slot-skyline,slot-saved-routes',
      'order persisted: skyline moved above saved-routes in td_widget_order');
    t.assert(arrangeCalls.count === 1, 'globalArrangeDashboardWidgets called once after reorder');
    const after = menu._children.filter(c =>
      c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    t.assert(after.indexOf(skyline) < after.indexOf(savedRoutes), 'menu DOM row moved above its neighbor');

    // Section boundary: the first focus widget cannot move up out of focus.
    const arrangeBefore = arrangeCalls.count;
    forecast._listeners.keydown[0]({ altKey: true, key: 'ArrowUp', preventDefault: function () {} });
    t.assert(arrangeCalls.count === arrangeBefore, 'focus first row ArrowUp is a no-op (section boundary)');

    // Non-Alt arrows must not reorder.
    skyline._listeners.keydown[0]({ altKey: false, key: 'ArrowDown', preventDefault: function () {} });
    t.assert(arrangeCalls.count === arrangeBefore, 'plain ArrowDown (no Alt) does not reorder');
  });

  await tester.group('Customize popover hides sidebar options; Preferences footer stays', (t) => {
    const sidebarCalls = [];
    const prefCalls = [];
    const sb = buildSandbox({});
    sb.sandbox.window.globalIsSidebarEnabled = function () { return false; };
    sb.sandbox.window.globalSetSidebarEnabled = function (v) { sidebarCalls.push(v); };
    sb.sandbox.window.globalOpenPreferencesModal = function (section) { prefCalls.push(section); };
    vm.runInContext(mjsSrc, sb.sandbox);
    sb.sandbox.window.globalOpenDashboardCustomize();
    const menu = sb.doc.body._children[sb.doc.body._children.length - 1];

    // Sidebar options are intentionally absent from the ⚙️ Customize
    // popover: sidebar config lives in the rail ⋯ menu and Preferences →
    // Sidebar (reachable from the popover's Preferences footer).
    const settingRow = menu._children.filter(c => c.className === 'rail-ctx-item rail-ctx-item--setting')[0];
    t.assert(!settingRow, 'no sidebar settings row rendered in the customize popover');
    const titles = menu._children
      .filter(c => c.className === 'rail-ctx-title')
      .map(c => c.textContent);
    t.assert(titles.indexOf('Sidebar') === -1, 'no Sidebar section title in the customize popover');
    t.assert(sidebarCalls.length === 0, 'no sidebar toggle calls happen on open');

    // Preferences footer: second .dwc-footer item opens Preferences through
    // the canonical modal seam and dismisses the popover (no DOM leak).
    const footers = menu._children.filter(c => c.className === 'rail-ctx-item dwc-footer');
    t.assert(footers.length === 2, 'two footer items: Widgets gallery + Preferences');
    const prefFooter = footers[1];
    prefFooter._listeners.click[0]({ stopPropagation: function () {} });
    t.assert(prefCalls.length === 1 && prefCalls[0] === 'general',
      'Preferences footer calls globalOpenPreferencesModal(general)');
    t.assert(sb.doc.body._children.length === 0, 'Preferences footer dismisses the popover (no DOM leak)');
  });

  await tester.group('Escape dismisses; footer opens Widgets gallery', (t) => {
    const { sandbox, doc } = buildSandbox({});
    vm.runInContext(mjsSrc, sandbox);
    sandbox.window.globalOpenDashboardCustomize();
    t.assert(doc.body._children.length === 1, 'precondition: menu in body');
    // Dismiss handlers are wired via setTimeout(0) — flush and trigger Escape.
    const keydowns = doc._listeners['keydown'] || [];
    const menuBefore = doc.body._children[0];
    t.assert(menuBefore && menuBefore.className === 'rail-ctx-menu', 'menu present before Escape');
    // Trigger the last registered keydown (the one wired by _wireDismiss).
    if (keydowns.length) keydowns[keydowns.length - 1]({ key: 'Escape' });
    t.assert(doc.body._children.length === 0, 'Escape removes menu from body');

    // Footer click opens the Widgets panel.
    const mounted = [];
    const sb2 = buildSandbox({});
    sb2.sandbox.window.globalRightInspector.mountPanel = function (panelId) {
      mounted.push(panelId); return true;
    };
    vm.runInContext(mjsSrc, sb2.sandbox);
    sb2.sandbox.window.globalOpenDashboardCustomize();
    const menu2 = sb2.doc.body._children[sb2.doc.body._children.length - 1];
    const footer = menu2._children.filter(c => c.className === 'rail-ctx-item dwc-footer')[0];
    t.assert(!!footer, 'footer item rendered');
    footer._listeners.click[0]({ stopPropagation: function () {} });
    t.assert(mounted.indexOf('widgets') !== -1, 'footer mounts the widgets panel');
    t.assert(sb2.doc.body._children.length === 0, 'footer dismisses the popover (no DOM leak over the panel)');
  });

  await tester.group('opens + toggles for the Active Trip ov grids (canvas-tools reuse)', (t) => {
    const { sandbox, doc, storage } = buildSandbox({ noGrids: true });
    doc._byId['ov-focus-grid'] = _mkGrid('ov-focus-grid', [_mkSlot('slot-insights-at', 'Insights')]);
    doc._byId['ov-secondary-grid'] = _mkGrid('ov-secondary-grid', [_mkSlot('slot-weather-at', 'Weather')]);
    const atArrange = { count: 0 };
    sandbox.window.globalArrangeActiveTripWidgets = function () { atArrange.count++; };
    vm.runInContext(mjsSrc, sandbox);
    const opened = sandbox.window.globalOpenDashboardCustomize();
    t.assert(opened === true, 'popover opens when the ov grids are mounted (no dw grids)');
    const menu = doc.body._children[doc.body._children.length - 1];
    const items = menu._children.filter(c => c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    t.assert(items.length === 2, 'lists the AT focus + secondary slots');
    items[0]._listeners.click[0]({ stopPropagation: function () {} });
    t.assert(atArrange.count === 1, 'toggle calls globalArrangeActiveTripWidgets (not the dashboard arrange)');
    const vis = JSON.parse(storage['td_widget_visibility'] || '{}');
    t.assert(vis['slot-insights-at'] === false, 'persists the AT slot hide under its namespaced id');
  });

  await tester.group('Active Trip list includes the briefing strip (My Notes)', (t) => {
    // User request: My Notes mounts in #at-briefing-grid, outside the ov
    // focus/secondary grids — the trip customize menu must still list +
    // toggle it. The briefing slots are merged into the "Everything else"
    // section (merge landed after the original separate-Briefing version).
    const { sandbox, doc, storage } = buildSandbox({ noGrids: true });
    doc._byId['ov-focus-grid'] = _mkGrid('ov-focus-grid', [_mkSlot('slot-insights-at', 'Insights')]);
    doc._byId['ov-secondary-grid'] = _mkGrid('ov-secondary-grid', [_mkSlot('slot-weather-at', 'Weather')]);
    doc._byId['at-briefing-grid'] = _mkGrid('at-briefing-grid', [_mkSlot('slot-briefing-notes-at', 'Notes')]);
    const atArrange = { count: 0 };
    sandbox.window.globalArrangeActiveTripWidgets = function () { atArrange.count++; };
    const origMeta = sandbox.window.WidgetRegistry.getMeta;
    sandbox.window.WidgetRegistry.getMeta = function (name) {
      if (name === 'Notes') return { label: 'My Notes', icon: '📝' };
      return origMeta(name);
    };
    vm.runInContext(mjsSrc, sandbox);
    const opened = sandbox.window.globalOpenDashboardCustomize();
    t.assert(opened === true, 'popover opens with the briefing grid present');
    const menu = doc.body._children[doc.body._children.length - 1];
    const items = menu._children.filter(c => c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer'));
    const labels = items.map(c => c.getAttribute('data-widget'));
    t.assert(labels.indexOf('Notes') !== -1, 'My Notes row appears in the trip customize list (got: ' + labels.join(', ') + ')');
    // Regression (2026-08): the merge used shallow cloneNode(false), whose
    // innerHTML is '' in the real DOM — the hasContent guard then dropped
    // EVERY secondary-grid widget (only Focus rows appeared). The wrapper
    // must deep-clone so the secondary widgets list too.
    t.assert(labels.indexOf('Weather') !== -1,
      'secondary-grid widget (Weather) survives the briefing merge (got: ' + labels.join(', ') + ')');
    const notesRow = items.find(c => c.getAttribute('data-widget') === 'Notes');
    t.assert(notesRow.getAttribute('data-dwc-section') === 'secondary',
      'Notes row is merged into the Everything else section');
    t.assert(notesRow._children.some(c => c.className === 'rail-ctx-label' && c.textContent === 'My Notes'),
      'Notes row shows the My Notes label');
    // Toggling the briefing slot persists under its namespaced id.
    notesRow._listeners.click[0]({ stopPropagation: function () {} });
    const vis = JSON.parse(storage['td_widget_visibility'] || '{}');
    t.assert(vis['slot-briefing-notes-at'] === false,
      'briefing Notes toggle persists td_widget_visibility[slot-briefing-notes-at]');
    t.assert(atArrange.count === 1, 'toggle calls globalArrangeActiveTripWidgets');
  });

  await tester.group('reorder merge keeps other views order entries in shared td_widget_order', (t) => {
    // Same row-wiring trick as the Alt+Arrow group so _commitReorder can
    // read the menu rows; seeds the shared key with dashboard slot ids to
    // prove the Active Trip reorder does not wipe the dashboard's order.
    function wireMenuRows(menu) {
      menu.querySelectorAll = function (sel) {
        const sectionMatch = /data-dwc-section="([^"]+)"/.exec(sel);
        return menu._children.filter(function (c) {
          if (c.className !== 'rail-ctx-item' || c.className.indexOf('dwc-footer') !== -1) return false;
          if (!c.getAttribute('data-slot')) return false;
          if (sectionMatch && c.getAttribute('data-dwc-section') !== sectionMatch[1]) return false;
          return true;
        });
      };
    }
    const { sandbox, doc, storage, arrangeCalls } = buildSandbox({});
    storage['td_widget_order'] = JSON.stringify(['slot-conditions', 'slot-gear-closet']);
    vm.runInContext(mjsSrc, sandbox);
    sandbox.window.globalOpenDashboardCustomize();
    const menu = doc.body._children[doc.body._children.length - 1];
    wireMenuRows(menu);
    const skyline = menu._children.find(c =>
      c.className === 'rail-ctx-item' && !c.className.includes('dwc-footer') &&
      c.getAttribute('data-slot') === 'slot-skyline');
    skyline._listeners.keydown[0]({ altKey: true, key: 'ArrowUp', preventDefault: function () {} });
    const merged = JSON.parse(storage['td_widget_order'] || '[]');
    t.assert(merged.indexOf('slot-conditions') !== -1 && merged.indexOf('slot-gear-closet') !== -1,
      'dashboard entries preserved after reorder (merge, not replace)');
    t.assert(merged.indexOf('slot-skyline') < merged.indexOf('slot-saved-routes'),
      'current view slots appended in the new relative order');
    t.assert(arrangeCalls.count === 1, 'reorder still re-arranges the dashboard');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
