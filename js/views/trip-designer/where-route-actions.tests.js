// The designer's route ⋯ menu is portaled to <body> while it is open.
//
// User report 2026-11-28: "the popover shows behind other elements of the
// screen". The menu used to be `position: absolute` inside the WHERE section's
// own stacking context, so raising the bar's z-index could never beat the map
// canvas / section cards painted beside it — it kept rendering underneath them.
// `tdInitRouteMoreMenu` now moves the panel to <body> on open and places it
// with `position: fixed` in viewport coordinates (the same fix the designer's
// preset popover documents), then puts it back when it closes so the buttons
// keep their ids, handlers and place in the row.
//
// These checks drive the real disclosure with a fake DOM: the opener only needs
// addEventListener, getBoundingClientRect, style, hidden and a parent/child
// relationship, so the placement and the restore are measured, not asserted
// from source text.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The module is ESM (one import of the shared trip-point owner); the test runs
// it in a vm context, so the import line is dropped — nothing else top-level
// needs a module scope.
const src = fs.readFileSync(path.join(__dirname, 'where-route-actions.mjs'), 'utf8')
  .replace(/^import\s[^\n]*\n/m, '');

let passed = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    passed++;
    process.stdout.write('  \u2713 ' + name + '\n');
  } catch (e) {
    failures.push(name + ' \u2014 ' + e.message);
    process.stdout.write('  \u2717 ' + name + '\n');
  }
}

/**
 * Build the fake page. `rect` is the ⋯ button's box; the menu measures
 * 214x180, so the numbers below are arithmetic, not magic.
 */
function buildPage(rect) {
  const doc = {
    body: null,
    _listeners: {},
    addEventListener(type, fn) { this._listeners[type] = fn; },
    querySelectorAll() { return []; },
  };
  const body = {
    _children: [],
    appendChild(node) { node.parentNode = this; this._children.push(node); return node; },
  };
  body.parentNode = doc;
  doc.body = body;

  const bar = {
    _children: [],
    insertBefore(node, ref) {
      node.parentNode = this;
      this._children.push(node);
      return node;
    },
  };

  const attrs = {};
  const btnHandlers = {};
  const btn = {
    hidden: false,
    _tdMoreWired: false,
    parentNode: bar,
    getBoundingClientRect: () => rect,
    setAttribute: (k, v) => { attrs[k] = String(v); },
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    focus() { attrs._focused = 'true'; },
    addEventListener(type, fn) { btnHandlers[type] = fn; },
    contains: () => false,
  };

  const menuHandlers = {};
  const menu = {
    hidden: true,
    parentNode: bar,
    nextSibling: null,
    style: {},
    offsetWidth: 214,
    offsetHeight: 180,
    _children: [],
    addEventListener(type, fn) { menuHandlers[type] = fn; },
    querySelectorAll() { return []; },
    contains: () => false,
  };
  bar._children.push(menu);

  const canvasEl = { querySelector: (sel) => (sel === '#td-route-more-btn' ? btn : (sel === '#td-route-more-menu' ? menu : null)) };

  const sandbox = {
    document: doc,
    window: { innerWidth: 1200, innerHeight: 800, addEventListener() {} },
    console,
  };
  vm.runInNewContext(src, sandbox);
  return { sandbox, doc, body, bar, btn, menu, canvasEl, attrs, btnHandlers, menuHandlers };
}

const clickEvent = () => ({ stopPropagation() {}, preventDefault() {} });

await check('opening the menu portals it to <body> and anchors it fixed under ⋯', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());

  assert.equal(p.menu.hidden, false, 'the panel is shown');
  assert.equal(p.menu.parentNode, p.body, 'the panel left the bar (a z-index inside that context could never win)');
  assert.equal(p.menu.style.position, 'fixed', 'and is positioned against the viewport');
  assert.equal(p.menu.style.zIndex, '100200', 'above the sheet chrome, like the preset popover');
  assert.equal(p.menu.style.left, '686px', 'right-aligned to ⋯ (900 - 214)');
  assert.equal(p.menu.style.top, '306px', 'just below it (300 + 6)');
  assert.equal(p.attrs['aria-expanded'], 'true', 'the disclosure says it is open');
});

await check('closing returns it to the bar and clears the viewport anchoring', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  p.btnHandlers.click(clickEvent());

  assert.equal(p.menu.hidden, true, 'the panel is hidden again');
  assert.equal(p.menu.parentNode, p.bar, 'and lives in the bar again, where the next render expects it');
  assert.equal(p.menu.style.position, '', 'no stale fixed positioning is left behind');
  assert.equal(p.menu.style.left, '' , 'nor its coordinates');
  assert.equal(p.attrs['aria-expanded'], 'false', 'the disclosure says it is closed');
});

await check('a menu near the bottom edge flips above the opener instead of off screen', async () => {
  const p = buildPage({ left: 864, right: 900, top: 744, bottom: 780, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  // 780 + 6 + 180 = 966 > 792 available → flip above: 744 - 180 - 6.
  assert.equal(p.menu.style.top, '558px', 'placed above ⋯ (got ' + p.menu.style.top + ')');
});

await check('a press inside the portaled menu is not treated as an outside click', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  // The document listener is the transient-surface dismisser. A press on
  // something the menu does NOT contain closes it…
  const outside = p.doc._listeners.click;
  assert.equal(typeof outside, 'function', 'an outside press is watched for');
  outside({ target: { id: 'somewhere-else' } });
  assert.equal(p.menu.hidden, true, 'a press outside dismisses the transient panel');

  // …while a press ON an item is inside — it must reach the button's own
  // handler, so the dismisser has to know the menu left the bar.
  p.btnHandlers.click(clickEvent());
  p.menu.contains = (t) => !!t && t.id === 'an-item-inside-the-menu';
  outside({ target: { id: 'an-item-inside-the-menu' } });
  assert.equal(p.menu.hidden, false, 'a press on one of its items keeps the menu open for the action');
});

await check('an item-set change closes through the menu owner (no stranded panel on <body>)', async () => {
  const p = buildPage({ left: 864, right: 900, top: 264, bottom: 300, width: 36, height: 36 });
  p.sandbox.tdInitRouteMoreMenu(p.canvasEl);
  p.btnHandlers.click(clickEvent());
  assert.equal(typeof p.menu._tdCloseMore, 'function', 'the menu exposes the one closer other modules must use');
  p.menu._tdCloseMore(false);
  assert.equal(p.menu.parentNode, p.bar, 'closing through it restores the panel too');
  assert.equal(p.menu.hidden, true, 'and hides it');
});

// ── The menu's ORDER (user request 2026-12-04: "fix and reorder") ─────────
// The list read append order — whatever position the buttons happened to be
// re-parented in — which put the destructive ✕ between Directions and Save.
// It now reads the route's lifecycle: next step, directions, map, save, the
// offline copy, and ✕ last under its own rule. This drives the real placement
// pass over a fake DOM and measures the resulting sequence.
function menuNode(tag, id) {
  const node = {
    tagName: tag || 'button',
    id: id || '',
    hidden: false,
    parentNode: null,
    attrs: {},
    className: '',
    children: [],
    disabled: false,
    // The steps door is CREATED here (it is not in the markup until a route has
    // directions), and the module wires its click — a node with no listener
    // seam would throw instead of rendering.
    _listeners: {},
    addEventListener(type, fn) { node._listeners[type] = fn; },
    setAttribute(k, v) { node.attrs[k] = v; },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(node.attrs, k) ? node.attrs[k] : null; },
    appendChild(el) {
      const i = node.children.indexOf(el);
      if (i !== -1) node.children.splice(i, 1);
      if (el.parentNode && el.parentNode !== node && el.parentNode.removeChild) el.parentNode.removeChild(el);
      node.children.push(el);
      el.parentNode = node;
      return el;
    },
    removeChild(el) {
      const i = node.children.indexOf(el);
      if (i !== -1) node.children.splice(i, 1);
      if (el) el.parentNode = null;
      return el;
    },
    querySelector(sel) {
      if (sel === '.td-route-menu-sep') {
        return node.children.find((c) => c.className === 'td-route-menu-sep') || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      return sel === 'button' ? node.children.filter((c) => c.tagName === 'button') : [];
    },
    classList: {
      add() {}, remove() {}, toggle() {},
    },
  };
  return node;
}

function menuHarness(opts) {
  const box = menuNode('div', 'td-route-actions');
  const menu = menuNode('div', 'td-route-more-menu');
  const calcBtn = menuNode('button', 'td-route-calc');
  const dirsBtn = menuNode('button', 'td-route-dirs');
  const viewBtn = menuNode('button', 'td-route-view-map');
  const saveBtn = menuNode('button', 'td-route-save');
  const clearBtn = menuNode('button', 'td-route-clear');
  const cacheWrap = menuNode('span', 'cache');
  const moreBtn = menuNode('button', 'td-route-more-btn');
  const appliedRow = menuNode('div', 'td-route-applied');
  appliedRow.hidden = true;
  calcBtn.hidden = !!opts.calcHidden;
  saveBtn.hidden = !!opts.saveHidden;
  const nodes = {
    '#td-route-actions': box,
    '#td-route-menu': menu,
    '#td-route-more-menu': menu,
    '#td-route-more-btn': moreBtn,
    '#td-route-calc': calcBtn,
    '#td-route-save': saveBtn,
    '#td-route-dirs': dirsBtn,
    '#td-route-view-map': viewBtn,
    '#td-route-clear': clearBtn,
    '.td-route-applied-actions': cacheWrap,
    '#td-route-applied': appliedRow,
  };
  // The save button's label + glyph lookups.
  const saveLabel = { textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  saveBtn.querySelector = (sel) => {
    if (sel === '#td-route-save-label') return saveLabel;
    if (sel === '.td-route-action-ico') return { innerHTML: 'save' };
    return null;
  };
  const calcLabel = { textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  calcBtn.querySelector = () => calcLabel;
  const canvas = {
    _tdManualRoute: null,
    _tdRoute: opts.applied ? { id: '', waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] } : null,
    // A route that comes from the LIBRARY: nothing inline, the record is the
    // selected saved route (the shape that offered Calculate beside a row that
    // already said "Directions").
    _tdSelectedRouteId: opts.selectedRouteId || '',
    _tdRouteChainSig: null,
    querySelector: (sel) => nodes[sel] || null,
  };
  const captured = {};
  const stepList = (route) => (opts.stepsFor ? (opts.stepsFor(route) || []) : []);
  const ctx = {
    globalThis: {
      tdRouteChainSignature: () => 'sig',
      tdPaintRouteCard: () => {},
      UL_ICONS: { svgCheck: '<svg></svg>' },
    },
    window: {
      TripMapPreviewCard: { actionState: (o) => {
        captured.route = o.route;
        return {
          canCalculate: (typeof opts.canCalculate === 'function')
            ? !!opts.canCalculate(o) : !!opts.canCalculate,
          canSave: true
        };
      } },
      SavedRoutesPanel: { saveRoute: () => null },
      RouteUiHelpers: { routeSteps: stepList },
      UL_ICONS: { svgCheck: '<svg></svg>' },
    },
    tdGetSavedRoutes: () => (opts.savedRoutes || []),
    tdI18nFmt: (key, fallback) => fallback,
    document: { createElement: () => menuNode('span') },
    tdGetState: () => opts.state || {},
    orderedTripPoints: () => [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }],
    _tdBindRouteActionsStore: () => {},
    tdI18nText: (key, fallback) => fallback,
    Object, Array, String, Number, Math, isFinite, setTimeout, clearTimeout,
  };
  vm.createContext(ctx);
  const START = 'globalThis.tdRefreshRouteActions = function';
  const from = src.indexOf(START);
  vm.runInContext(src.slice(from, src.indexOf('\n};', from) + 3), ctx);
  ctx.globalThis.tdRefreshRouteActions(canvas, opts.state || {});
  return { box, menu, calcBtn, dirsBtn, viewBtn, saveBtn, clearBtn, cacheWrap, captured };
}

// What the READER sees: hidden actions keep their home in the DOM (so they can
// come back) but they are not rows in the list.
const idsIn = (node) => node.children.filter((c) => !c.hidden).map((c) => c.id || c.className);

await check('the menu reads the route lifecycle in ONE order, ✕ last under its own rule', () => {
  const h = menuHarness({ applied: true, calcHidden: true, canCalculate: false, state: { routeId: '', route: null } });
  assert.equal(h.box.children.length, 1, 'the row keeps one primary action');
  assert.equal(h.box.children[0].id, 'td-route-view-map', 'the available action is the primary');
  assert.deepEqual(idsIn(h.menu),
    ['td-route-save', 'cache', 'td-route-menu-sep', 'td-route-clear'],
    'then save → offline copy → rule → ✕ (no Directions without calculated steps), got ' + JSON.stringify(idsIn(h.menu)));
  const sep = h.menu.children.find((c) => c.className === 'td-route-menu-sep');
  assert.ok(sep && sep.attrs.role === 'separator' && sep.attrs['aria-orientation'] === 'horizontal',
    'the rule is a real separator, not a styled gap');
  assert.equal(h.clearBtn.attrs.role, 'menuitem', 'and ✕ is named as a menu item');
});

await check('a new primary re-places without leaving its old slot behind', () => {
  // Calculate directions and Save live in the menu; View on map takes the row.
  // Re-placing leaves no stale slot behind and keeps the destructive row last.
  const h = menuHarness({ applied: false, canCalculate: true, saveHidden: false, state: {} });
  assert.equal(h.box.children[0].id, 'td-route-view-map', 'View on map is the row action');
  const order = idsIn(h.menu);
  assert.ok(order.indexOf('td-route-calc') < order.indexOf('cache'),
    'Calculate sits above the offline copy, got ' + JSON.stringify(order));
  assert.ok(order.indexOf('td-route-save') < order.indexOf('cache'),
    'Save sits above the offline copy, got ' + JSON.stringify(order));
  assert.equal(order[order.length - 1], 'td-route-clear', 'the destructive row is always last');
});

await check('a route with directions from the LIBRARY replaces Calculate with its steps door', () => {
  // User report 2026-12-05: the library row said "Directions calculated" while
  // the bar still offered "Calculate directions". The action rule was handed
  // `canvasEl._tdRoute` only, which is null for a trip whose route comes from
  // the library, so it saw no route at all. The rule is given the record the
  // section is showing now.
  const saved = {
    id: 'sr-1',
    name: 'A Carrion',
    routeFeature: { properties: { segments: [{ steps: [{ instruction: 'Turn left' }, { instruction: 'Keep right' }] }] } },
    waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }],
  };
  const stepsFor = (r) => (r && r.routeFeature && r.routeFeature.properties
    ? r.routeFeature.properties.segments.reduce((all, seg) => all.concat(seg.steps || []), [])
    : []);
  const h = menuHarness({
    applied: false,
    selectedRouteId: 'sr-1',
    savedRoutes: [saved],
    stepsFor,
    // The card's own rule, stood in for: Calculate needs a chain AND a route
    // that has no directions yet.
    canCalculate: (o) => !o.route || !stepsFor(o.route).length,
    state: {},
  });
  assert.equal(h.captured.route && h.captured.route.id, 'sr-1',
    'the action rule is handed the library route the section is showing');
  assert.equal(h.calcBtn.hidden, true, 'so Calculate is not offered for a routed record');
  const door = h.menu.children.filter((c) => c.id === 'td-route-dirs-status');
  assert.equal(door.length, 1, 'the steps door is in the row');
  assert.equal(door[0].hidden, false, 'and visible');
  assert.ok(h.box.children.every((c) => c.id !== 'td-route-calc'),
    'the CTA is gone from the action slot');
});

await check('the ✕ row carries a visible name inside the menu (one glyph is not a row)', () => {
  const stateSrc = fs.readFileSync(path.join(__dirname, 'state.mjs'), 'utf8');
  assert.match(stateSrc,
    /class="td-route-clear"[\s\S]{0,320}?class="td-route-clear-ico"[\s\S]{0,160}?class="td-route-clear-lbl"[^>]*data-i18n="designer\.where\.routeClear"/,
    'the label reuses the clear-route key, so both locales name it');
});

if (failures.length) {
  process.stdout.write('\n' + failures.length + ' failed:\n');
  for (const f of failures) process.stdout.write('  - ' + f + '\n');
  process.exit(1);
}
process.stdout.write('\nwhere-route-actions: ' + passed + ' passed\n');
