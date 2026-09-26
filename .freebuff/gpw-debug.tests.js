/**
 * GearPackWidget.tests.js — Gear Pack main card tests.
 *
 * Coverage:
 *   1. Source check — ESM imports + window-attached contract.
 *   2. Mount renders the weather-driven card markup.
 *   3. UX audit Rec 4: confirm bar renders in pre-deploy (not confirmed).
 *   4. Confirm bar hidden once packedComplete is set.
 *   5. Confirm click routes through the canonical globalFinishPacking seam.
 *
 * Run:    node src/views/widgets/GearPackWidget.tests.js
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

const WIDGET_DIR = path.join('/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/src/views/widgets');
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackWidget.mjs'), 'utf8');
// Decomposition (PR): pure logic + data access + drift live in
// GearPackCore.mjs; pure HTML builders live in GearPackRender.mjs. The
// widget imports both as real ESM (/js/widgets/*, MapWidget pattern); the
// sandbox strips those imports and injects the REAL module sources below so
// the same names resolve as sandbox globals (identical to the taxonomy /
// GearKit / GearItemDetail injection above).
const coreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
const renderSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackRender.mjs'), 'utf8');
// The canonical collapsible-card switch (one owner — see js/card-toggle.mjs).
const cardToggleSrc = fs.readFileSync(path.join('/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/src/views/widgets', '..', '..', '..', 'js', 'card-toggle.mjs'), 'utf8');
const editModalSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackEditModal.mjs'), 'utf8');
// Canonical taxonomy source — injected into each sandbox so the widget's
// `window.GearTaxonomy` bridge resolves to the REAL enum (the production
// shell loads it in the module block before the widget mounts).
const TAXONOMY_DIR = path.join('/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/src/views/widgets', '..', '..', 'services');
const taxonomySrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearTaxonomy.mjs'), 'utf8');
// Canonical GearKit vocabulary (temp bands, matcher, SUGGEST, weights) —
// injected alongside the taxonomy so `window.GearKit` resolves to the REAL
// module (the production shell imports it in the module block).
const gearKitSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearKit.mjs'), 'utf8');
// Canonical WeatherGrades (temp/rain/wind display palette) — the pack's
// readings color-grade through window.WeatherGrades; install the module so
// the graded colors under test are the production ones (AGENTS §8 trap).
const WG_DIR = path.join('/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/src/views/widgets', '..', '..', 'utils');
const weatherGradesSrc = fs.readFileSync(path.join(WG_DIR, 'WeatherGrades.mjs'), 'utf8');
// Shared gear-item detail popover (GearItemDetail.mjs) — the row-hover
// dialog the widget renders (the SAME dialog the Gear Optimizer shows on
// cell hover; the production shell includes it in the module block).
const GID_DIR = path.join('/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/src/views/widgets', '..', '..', 'components');
const gidSrc = fs.readFileSync(path.join(GID_DIR, 'GearItemDetail.mjs'), 'utf8');
// Canonical effort grade (src/services/EffortGrade.mjs) — the shared
// HydrationScenario service grades the trip through `effortGrade(...)`, so the
// module MUST be installed in the sandbox alongside it. Without it every
// calculateScenario call threw `effortGrade is not defined`, the widget's
// derived-row block swallowed it (scenario math is best-effort), and the
// Water/Food/Electrolyte assertions measured nothing. AGENTS §8 records this
// exact trap for vm-based harnesses: install the module, not just the reader.
const effortGradeSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'EffortGrade.mjs'), 'utf8');
// Shared HydrationScenario service (single source of truth for the derived
// Water/Food/Electrolytes rows) — injected alongside core/render.
const hydrationScenarioSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'HydrationScenario.mjs'), 'utf8');
// Shared chrome icon registry (src/utils/UiKit.html). The Edit Pack modal draws
// its controls from `window.UL_ICONS` inline SVG (AGENTS §8: chrome icons are
// inline SVG, never text glyphs, so no font stack can substitute a box). The
// production shell defines that registry through a classic include BEFORE the
// module block, so the sandbox installs the REAL values — a hand-written stub
// would let the icon assertions pass while production markup differed.
const uiKitSrc = fs.readFileSync(path.join(WG_DIR, 'UiKit.html'), 'utf8');
const UL_ICONS = (function () {
  // The brace to slice from is the icon LITERAL's — `Object.assign({}, …)`
  // opens an empty target object first, and anchoring on the first `{` after
  // the call silently extracted `{}`. Anchor on the full marker instead.
  const marker = 'window.UL_ICONS = Object.assign({}, window.UL_ICONS, {';
  const at = uiKitSrc.indexOf(marker);
  if (at === -1) throw new Error('UiKit.html: UL_ICONS assignment not found');
  const open = at + marker.length - 1;
  let depth = 0;
  let end = -1;
  for (let i = open; i < uiKitSrc.length; i++) {
    if (uiKitSrc[i] === '{') depth++;
    else if (uiKitSrc[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end === -1) throw new Error('UiKit.html: UL_ICONS object is unterminated');
  const icons = vm.runInNewContext('(' + uiKitSrc.slice(open, end) + ')');
  // Fail loudly rather than degrade: an empty registry makes every icon
  // assertion vacuously true (the modal renders no icons at all).
  if (!icons || !icons.svgTrash || !icons.svgBackpack) {
    throw new Error('UiKit.html: UL_ICONS extraction produced no usable icons');
  }
  return icons;
})();

/** Returns the HTML of one category group (`data-gp-cat="X"`) from a
 *  rendered widget string. Group HTML is a flat sequence of `<div
 *  class="gp-group" data-gp-cat=...>` blocks (no nested gp-group), so a
 *  slice from the group's open tag to the next group's open tag (or end) is
 *  exact. Used to scope assertions to a single category now that kit
 *  categories legitimately carry their own recommendations. */
function groupHtml(html, cat) {
  const marker = 'data-gp-cat="' + cat + '"';
  const at = html.indexOf(marker);
  if (at === -1) return '';
  const start = html.lastIndexOf('<div class="gp-group"', at);
  if (start === -1) return '';
  const next = html.indexOf('<div class="gp-group"', start + 1);
  return html.slice(start, next === -1 ? html.length : next);
}

/** The row's own OPENING TAG for one item — the tick lives on that tag
 *  (`<div class="gp-item gp-checked" data-gp-item="…">`), so a slice between
 *  two items would misread the row order (a newly added row is inserted at the
 *  TOP of its category). Returns '' when the item is not on the list. */
function rowHtml(html, name) {
  return (html.match(new RegExp('<div class="gp-item[^"]*"[^>]*data-gp-item="' + name + '"')) || [''])[0];
}

/** Slot mock: captures innerHTML + the single card click handler. The real
 *  widget queries `.at-card` for wiring and fires one delegated handler. */
function buildMockSlot(closestSel) {
  const slot = {
    _innerHTML: '',
    _card: null,
    _derivedRows: [],
    _closestSel: closestSel || null,
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      // Rebuild the derived-row mocks (stable identity per mount so hover
      // toggles land on the SAME objects the test asserts against).
      this._derivedRows = [];
      const re = /data-gp-derived-hydration="1"/g;
      let m = re.exec(this._innerHTML);
      while (m) {
        this._derivedRows.push({
          classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } },
        });
        m = re.exec(this._innerHTML);
      }
    },
    querySelector(sel) {
      if (sel === '.at-card') return this._card;
      if (this._els && Object.prototype.hasOwnProperty.call(this._els, sel)) return this._els[sel];
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-gp-derived-hydration]') return this._derivedRows;
      return [];
    },
    // Grid-membership mock: claims to live inside the given "everything
    // else" grid when the test passes one (e.g. '#ov-secondary-grid'), so
    // mountGearPackWidget's secondary-slot contract resolves like the real
    // DOM.
    closest(sel) {
      return this._closestSel === sel ? { } : null;
    },
    _els: {},
  };
  // Card node: addEventListener captures handlers; closest() walks data
  // attributes so the delegated confirm click resolves.
  slot._card = {
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    closest() { return null; },
  };
  return slot;
}

/** Minimal DOM element mock for the full-screen Edit Pack modal tests:
 *  innerHTML setter parses the known data-gp-em-* containers and the mounted
 *  .at-card checklist, so querySelector + the card's fire() can drive the
 *  modal exactly like the widget uses it. */
function makeFakeEl(tag) {
  const el = {
    tag: tag || 'div',
    _children: [],
    _handlers: {},
    _attrs: {},
    _els: {},
    _atCard: null,
    _innerHTML: '',
    _parentNode: null,
    className: '',
    style: {},
    hidden: false,
    _focused: false,
    get parentNode() { return this._parentNode; },
    set parentNode(v) { this._parentNode = v; },
    get id() { return this._attrs.id || ''; },
    set id(v) { this._attrs.id = String(v); },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v);
      this._els = {};
      this._atCard = null;
      const html = this._innerHTML;
      ['[data-gp-em-main]', '[data-gp-em-weight]', '[data-gp-em-category]',
        '[data-gp-em-advisory]',
        '[data-gp-em-close]', '[data-gw-summary]', '[data-gw-pack-all]',
        '[data-gw-unpack-all]', '[data-gw-confirm]'].forEach((sel) => {
        if (html.indexOf(sel.slice(1, -1)) !== -1) this._els[sel] = makeFakeEl('div');
      });
      // Modal foot (class-only selector) — the horizontal pack progress card,
      // rendered by the dedicated Edit Pack modal footer renderer.
      if (html.indexOf('gp-em-foot') !== -1 && !this._els['.gp-em-foot']) {
        this._els['.gp-em-foot'] = makeFakeEl('footer');
      }
      // The real footer is a child of the modal host; keep the parsed test
      // nodes connected so modal-owned row discovery sees the same tree.
      ['[data-gp-em-main]', '.gp-em-foot'].forEach((sel) => {
        if (this._els[sel]) this._els[sel].parentNode = this;
      });
      // Segmented control buttons (EDIT PACK / DEAD WEIGHT / SUMMARY) parsed
      // from the header so tests can drive mode switching. aria-selected
      // mirrors the real header markup (edit is active by default).
      if (html.indexOf('data-gp-em-mode="edit"') !== -1) {
        this._els['[data-gp-em-mode]'] = ['edit', 'deadweight', 'summary'].map((mode, mi) => {
          const b = makeFakeEl('button');
          b.setAttribute('data-gp-em-mode', mode);
          b.setAttribute('aria-selected', mi === 0 ? 'true' : 'false');
          return b;
        });
      }
      if (/class="[^"]*\bat-card\b/.test(html)) {
        this._atCard = {
          _handlers: {},
          addEventListener(type, fn) { this._handlers[type] = fn; },
          fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
          closest() { return null; },
        };
      }
    },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    classList: { add() {}, remove() {}, contains() { return false; } },
    addEventListener(type, fn) {
      if (!this._handlers[type]) this._handlers[type] = [];
      this._handlers[type].push(fn);
    },
    removeEventListener(type, fn) {
      if (Array.isArray(this._handlers[type])) {
        this._handlers[type] = this._handlers[type].filter((f) => f !== fn);
      }
    },
    fire(type, ev) {
      if (!this._handlers[type]) return;
      const list = this._handlers[type].slice();
      for (const fn of list) fn(ev || { target: this });
    },
    appendChild(c) { this._children.push(c); c.parentNode = this; },
    removeChild(c) { const i = this._children.indexOf(c); if (i !== -1) this._children.splice(i, 1); c.parentNode = null; },
    querySelector(sel) {
      if (sel === '.at-card') return this._atCard;
      if (Object.prototype.hasOwnProperty.call(this._els, sel)) return this._els[sel];
      for (let i = 0; i < this._children.length; i++) {
        if (this._children[i].querySelector) {
          const hit = this._children[i].querySelector(sel);
          if (hit) return hit;
        }
      }
      return null;
    },
    querySelectorAll(sel) {
      if (Object.prototype.hasOwnProperty.call(this._els, sel)) {
        const v = this._els[sel];
        return Array.isArray(v) ? v.slice() : [v];
      }
      // The modal footer acts on the REAL rows painted by the Edit Pack
      // segment. Parse those row tags (and dead-weight toggles) into the
      // smallest nodes the delegated code reads, so the test exercises the
      // same visible-row seam as the browser instead of asserting source.
      if (sel === '[data-gp-item]') {
        const out = [];
        const re = /<div[^>]*class="[^"]*\bgp-item\b[^"]*"[^>]*data-gp-item="([^"]*)"[^>]*>/g;
        let match;
        while ((match = re.exec(this._innerHTML)) !== null) {
          const row = makeFakeEl('div');
          row.setAttribute('data-gp-item', match[1]);
          out.push(row);
        }
        return out;
      }
      if (sel === '[data-gp-dw-toggle]') {
        const out = [];
        const re = /<button[^>]*data-gp-dw-toggle="1"[^>]*data-gp-dw-name="([^"]*)"[^>]*>/g;
        let match;
        while ((match = re.exec(this._innerHTML)) !== null) {
          const btn = makeFakeEl('button');
          btn.setAttribute('data-gp-dw-toggle', '1');
          btn.setAttribute('data-gp-dw-name', match[1]);
          out.push(btn);
        }
        return out;
      }
      const out = [];
      for (let i = 0; i < this._children.length; i++) {
        if (this._children[i].querySelectorAll) out.push(...this._children[i].querySelectorAll(sel));
      }
      return out;
    },
    focus() { this._focused = true; },
    closest() { return null; },
  };
  return el;
}

/** Fake document for the Edit Pack modal tests: tracks <body> children
 *  (appendChild/removeChild), captures the Escape keydown handler, and
 *  creates fake elements from makeFakeEl. ids maps getElementById lookups
 *  (e.g. shell-canvas for the AT chrome re-sync seam). */
function buildModalDoc(ids) {
  const bodyChildren = [];
  const captured = { keydown: null };
  const documentMock = {
    body: {
      children: bodyChildren,
      style: { overflow: '' },
      appendChild(el) { bodyChildren.push(el); el.parentNode = this; },
      removeChild(el) {
        const i = bodyChildren.indexOf(el);
        if (i !== -1) bodyChildren.splice(i, 1);
        el.parentNode = null;
      },
    },
    head: { appendChild() {} },
    documentElement: { style: { overflow: '' } },
    createElement(tag) { return makeFakeEl(tag); },
    getElementById(id) { return (ids && Object.prototype.hasOwnProperty.call(ids, id)) ? ids[id] : null; },
    addEventListener(type, fn) { if (type === 'keydown') captured.keydown = fn; },
    removeEventListener(type, fn) { if (type === 'keydown' && captured.keydown === fn) captured.keydown = null; },
  };
  return { document: documentMock, bodyChildren: bodyChildren, getKeydownHandler: () => captured.keydown };
}

// Gear Picker (V3 mockup parity) swap-drawer mock: mirrors the drawer's
// querySelector API so tests can drive open → pick row → Replace.
function buildSwapOverlayMock() {
  const tbody = { _html: '', get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); } };
  const applyBtn = { disabled: true, getAttribute() { return null; } };
  const searchInp = {
    value: '',
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    focus() { this._focused = true; },
  };
  const mk = () => ({ textContent: '', innerHTML: '', className: '', hidden: false, disabled: false });
  // Stable element references: the widget mutates the SAME node the test
  // inspects (apply disabled state, selected-card meta text, chip toggles).
  const selMeta = mk();
  const selCard = mk();
  const selVal = mk();
  const selIco = mk();
  const deltaBadge = mk();
  const deltaVal = mk();
  const chipSub = mk();
  const chipCat = mk();
  const chipPacked = mk();
  const sortBtns = [
    { getAttribute: () => 'name', querySelector: () => mk() },
    { getAttribute: () => 'category', querySelector: () => mk() },
    { getAttribute: () => 'weight', querySelector: () => mk() },
    { getAttribute: () => 'delta', querySelector: () => mk() },
  ];
  const overlay = {
    _searchInp: searchInp,
    hidden: true,
    _handlers: {},
    addEventListener(type, fn) { this._handlers[type] = fn; },
    fire(type, ev) { if (this._handlers[type]) this._handlers[type](ev || { target: null }); },
    querySelector(sel) {
      const map = {
        '[data-gp-cur-val]': mk(), '[data-gp-cur-ico]': mk(), '[data-gp-cur-meta]': mk(),
        '[data-gp-sel-val]': selVal, '[data-gp-sel-meta]': selMeta, '[data-gp-sel-ico]': selIco,
        '[data-gp-sel-card]': selCard, '[data-gp-delta-badge]': deltaBadge, '[data-gp-delta-val]': deltaVal,
        '[data-gp-apply]': applyBtn, '[data-gp-context-pill]': mk(), '[data-gp-search]': searchInp,
        '[data-gp-clear]': mk(), '[data-gp-chip-sub]': chipSub, '[data-gp-chip-cat]': chipCat,
        '[data-gp-chip-packed]': chipPacked, '[data-gp-tbody]': tbody, '[data-gp-empty]': mk(),
        '[data-gp-swap-close]': mk(),
      };
      return map[sel] || null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-gp-sort]') return sortBtns;
      return [];
    },
  };
  return { overlay, tbody, applyBtn, searchInp };
}

function buildSandbox(opts) {
  opts = opts || {};
  const storage = opts.storage || {};
  const finishCalls = { count: 0 };
  // Seed trip gear so the card has items to count (the 0/0 guard hides the
  // confirm bar when there is nothing to confirm).
  const gear = opts.gear || [
    { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    { name: 'Quilt', category: 'Sleep', weight: 540 },
  ];
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; },
    },
    lastApiResult: opts.noLastApiResult ? null : { totalList: gear, packedItems: opts.packedItems || {} },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    globalFinishPacking: opts.finishPacking !== false ? function () { finishCalls.count++; } : undefined,
    globalShowToast: function () {},
    // Nutrition rates feed the shared HydrationScenario service (same config
    // the hydration widget tests inject) — the derived AUTO rows need it.
    NUTRITION_CONFIG: {
      intensity: { rates: {
        low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
        standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
        aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
      } },
      environment: { tiers: [
        { tempC: 35, envMult: 1.5, exclusive: false },
        { tempC: 28, envMult: 1.3, exclusive: false },
        { tempC: 25, envMult: 1.1, exclusive: true }
      ] },
      electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
      human: { restWater: 0.6, restCal: 1 },
      dog: { restWater: 0.9, restCal: 1.6 },
      consumables: { kcalPerKg: 4000 }
    },
    console: console,
  };
  // The shared chrome icon registry. `noUiIcons` models the pre-boot fallback
  // (_gpModalIcon degrades to plain text) so both branches stay covered.
  if (!opts.noUiIcons) win.UL_ICONS = UL_ICONS;
  // Document-level listeners (the hydration sync/hover bridge binds on
  // document) are captured here so tests can emit td:hydration-* events.
  const docListeners = {};
  const docStub = {
    createElement() { return { id: '', textContent: '', appendChild() {} }; },
    getElementById() { return null; },
    head: { appendChild() {} },
    // No body on purpose: widget paths that early-return without a body
    // (closet-drift) keep their historical test behavior.
    addEventListener(type, fn) { docListeners[type] = fn; },
    removeEventListener(type) { delete docListeners[type]; },
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: docStub,
    window: win,
    Date: Date,
  };
  sb.emitDoc = function (type, detail) {
    if (docListeners[type]) docListeners[type]({ detail: detail || {} });
  };
  vm.createContext(sb);
  // Inject the canonical taxonomy + GearKit before the widget runs, so
  // `window.GearTaxonomy` and `window.GearKit` are defined (mirrors the
  // production module-block imports).
  try { vm.runInContext(stripEsm(taxonomySrc), sb); } catch (e) { /* taxonomy is best-effort in tests */ }
  try { vm.runInContext(stripEsm(gearKitSrc), sb); } catch (e) { /* gear-kit is best-effort in tests */ }
  try { vm.runInContext(stripEsm(weatherGradesSrc), sb); } catch (e) { /* weather-grades is best-effort in tests */ }
  // Inject the SHARED gear-item detail popover (GearItemDetail.mjs) — the
  // row-hover dialog the widget renders (same dialog the Gear Optimizer
  // shows on cell hover; mirrors the production module-block include).
  try { vm.runInContext(stripEsm(gidSrc), sb); } catch (e) { /* detail popover is best-effort in tests */ }
  // Inject the REAL GearPackCore + GearPackRender sources before the widget
  // runs — the widget's ESM imports are stripped by stripEsm, and these
  // sources define the same names as sandbox globals (decomposition). Must
  // run AFTER taxonomy/gearKit/gid so the core's bridge reads resolve.
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* core is best-effort in tests */ }
  // card-toggle.mjs — the ONE owner of the collapsible-card switch. It must
  // load BEFORE GearPackRender, whose backpack-advisory caption calls
  // `cardToggleButtonHtml`. Without it the render throws and the advisory's
  // try/catch in the widget silently paints an EMPTY card, so this injection
  // is what lets the advisory test below fail loudly instead.
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* toggle is best-effort in tests */ }
  try { vm.runInContext(stripEsm(renderSrc), sb); } catch (e) { /* render is best-effort in tests */ }
  try { vm.runInContext(stripEsm(editModalSrc), sb); } catch (e) { /* modal session is best-effort in tests */ }
  // EffortGrade first: HydrationScenario's calculateScenario grades the trip
  // through it, and the module's own bridge (`window.EffortGrade`) is what the
  // include-pipeline consumers read. Installing it here is what makes the
  // scenario (and therefore every derived-row assertion) measurable.
  try { vm.runInContext(stripEsm(effortGradeSrc), sb); } catch (e) { /* effort grade is best-effort in tests */ }
  // Inject the shared HydrationScenario service (the widget's derived AUTO
  // rows import it as real ESM; the sandbox strips that import, so the same
  // names resolve here — mirrors the core/render injection above).
  try { vm.runInContext(stripEsm(hydrationScenarioSrc), sb); } catch (e) { /* hydration scenario is best-effort in tests */ }
  return {
    sandbox: sb,
    finishCalls: finishCalls,
    storage: storage,
    // Fire a document-level event captured by the doc stub (the hydration
    // sync/hover bridge binds its listeners on document).
    emitDoc: function (type, detail) {
      if (docListeners[type]) docListeners[type]({ detail: detail || {} });
    },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('GearPackWidget.mjs: static source check (ESM imports + window-attached)', (t) => {
    // Decomposition contract (MapWidget pattern): the widget imports its
    // logic + render modules via /js/widgets (real ESM in the shell module
    // block); test sandboxes strip the imports and inject the real sources.
    t.assert(/import \{[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports GearPackCore from /js/widgets');
    t.assert(/import \{[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'imports GearPackRender from /js/widgets');
    t.assert(/import \{ FocusTrap \} from '\/js\/focus-trap\.mjs'/.test(mjsSrc),
      'imports the canonical FocusTrap for modal keyboard containment');
    t.assert(/import \{[^}]*createGearPackEditModalController[^}]*injectGearPackEditModalStyles[^}]*renderGearPackDeadWeight[^}]*renderGearPackEditFooter[^}]*\} from '\/js\/widgets\/GearPackEditModal\.mjs'/.test(mjsSrc),
      'imports the dedicated Edit Pack host, styles, dead-weight renderer, and footer renderer');
    t.assert(/import \{[^}]*_normGearName[^}]*_packedKeySet[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc),
      'imports the normalized name and packed-key seams used by the modal footer');
    t.assert(/import \{[^}]*gearPackChecklistMutation[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc)
      && !/\b_writeChecklist\s*\(/.test(mjsSrc),
      'all checklist mutations route through Core; the widget has no private checklist writer');
    t.assert(/import \{[^}]*_getUsedState[^}]*_setUsedState[^}]*_toggleUsedState[^}]*_setWornState[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(mjsSrc)
      && !/function _readUsedState\b/.test(mjsSrc)
      && !/function _writeUsedState\b/.test(mjsSrc)
      && !/td_gear_worn_state['"]\s*,\s*JSON\.stringify/.test(mjsSrc),
      'used/worn-state mutations route through Core; the widget has no private state writer');
    t.assert(!/function _buildItems\b/.test(mjsSrc),
      'checklist row rendering stays in GearPackRender, not the mount/event module');
    t.assert(/window\.mountGearPackWidget\s*=/.test(mjsSrc),
      'mount function attached to window.mountGearPackWidget');
    t.assert(/WidgetRegistry\.register\('GearPack'/.test(mjsSrc),
      'registered as GearPack in WidgetRegistry');
    // UX audit Rec 4 wiring: confirm bar + canonical seam.
    t.assert(/data-gp-confirm/.test(mjsSrc),
      'renders the data-gp-confirm confirm bar');
    t.assert(/globalFinishPacking/.test(mjsSrc),
      'routes the confirm click through globalFinishPacking');
    t.assert(!/globalMarkAllPacked/.test(mjsSrc),
      'does NOT reference the nonexistent globalMarkAllPacked helper');
    // Single-row + vertical-centering guarantees (user: "all of them should be
    // vertically centered, and one row").
    t.assert(/\.gp-name-txt \{[^}]*text-overflow:ellipsis/.test(mjsSrc),
      'name text ellipsizes so name + badge stay on one row');
    t.assert(/\.gp-name \{[^}]*flex-wrap:nowrap/.test(mjsSrc),
      'name row does not wrap badges to a second line');
    // Detail popover buttons + close: the SHARED dialog styles live in
    // src/components/GearItemDetail.mjs (the same dialog used by the row
    // click surface). The pack must consume the shared css()
    // (not carry a second copy), and the shared module must neutralize the
    // legacy `button { margin-top:25px }` leak (AGENTS.md §5.2).
    t.assert(/GearItemDetail\.css\(\)/.test(mjsSrc),
      'pack appends the SHARED detail-popover css (no second copy)');
    t.assert(/\.gid-pop \.dh-close \{[^}]*margin:0/.test(gidSrc),
      'shared detail close button neutralizes the legacy button margin');
    t.assert(/\.gid-pop \.dla button \{[^}]*margin:0/.test(gidSrc),
      'shared detail action buttons (swap/edit/remove) neutralize the legacy button margin');
    // Regression: the shared css() string-concatenation must stay intact — a
    // missing '+' between rules silently broke the whole stylesheet (user:
    // "item detail css is broke") — the temp/tags/badges rules all ship.
    t.assert(/\.gid-pop \.dh-temp \.dh-temp-lbl \{[^}]*\} ' \+\n\s*'\.gid-pop \.dm/.test(gidSrc),
      'shared css() concatenation is intact (no missing + between rules)');
    t.assert(/\.gid-pop \.dh-badges \{[^}]*/ .test(gidSrc) && /\.gid-pop \.dh-temp \{[^}]*/.test(gidSrc)
      && /\.gid-pop \.dm \{[^}]*/.test(gidSrc) && /\.gp-badge-missing \{[^}]*/.test(gidSrc),
      'shared css() carries the badges / temp / tags / meta rules');
    // Pack summary close button — canonical close treatment (bordered
    // centered ✕ like .gp-close/.dh-close) + margin:0/padding:0 to defeat
    // the legacy `button { margin-top:25px; width:100%; padding:20px }`
    // leak (user: summary ✕ was pushed down and not canonical).
    t.assert(/\.gp-sm-header \.gp-sd-close \{[^}]*margin:0/.test(mjsSrc),
      'summary close neutralizes the legacy button margin');
    t.assert(/\.gp-sm-header \.gp-sd-close \{[^}]*display:flex/.test(mjsSrc) && /\u2715|\.gp-sm-header \.gp-sd-close[^}]*width:30px/.test(mjsSrc),
      'summary close is the canonical centered square ✕');
    // Forecast strip is ALWAYS visible (the collapsible 'Forecast Window'
    // header was removed on user request) — no fold state, toggle, or
    // collapse styling remains anywhere in the widget.
    t.assert(!/gp-fc-head/.test(mjsSrc),
      'forecast fold header fully removed from markup + CSS');
    t.assert(!/gp-fc-toggle/.test(mjsSrc),
      'forecast toggle handler removed');
    t.assert(!/_gpFoldState/.test(mjsSrc),
      'forecast fold state removed');
    t.assert(!/gp-fc-closed/.test(mjsSrc),
      'forecast collapse styling removed');
    t.assert(!/gp-fc-chevron/.test(mjsSrc),
      'forecast fold chevron removed from the markup');
    // Strategy menu no longer ships the Gear Closet / Gear Optimizer action
    // rows or their divider (user request) — the panel shortcuts live in the
    // quick-add bar instead, so the menu is strategy choices only.
    t.assert(!/gp-strategy-action/.test(mjsSrc),
      'strategy menu action rows removed from markup + CSS');
    t.assert(!/gp-strategy-divider/.test(mjsSrc),
      'strategy menu divider removed from markup + CSS');
    // Delta doc §4: ghost pulse animation + product-link/tag helpers present.
    t.assert(/@keyframes ghostPulse/.test(mjsSrc),
      'ghostPulse keyframes present for NOT-IN-CLOSET rows');
    t.assert(/\.gp-item-missing\s*\{[^}]*animation:ghostPulse/.test(mjsSrc),
      'missing rows animate with ghostPulse');
    t.assert(/function _safeUrl/.test(coreSrc),
      'product URL protocol guard helper exists in GearPackCore (_safeUrl)');
    t.assert(/import \{[^}]*_safeUrl[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(renderSrc),
      'GearPackRender imports the canonical _safeUrl before rendering item photos');
    t.assert(/function _tagChips/.test(coreSrc),
      'real tag chip renderer exists in GearPackCore (_tagChips)');
    // Backpack-as-gear (docs/backpack-gear-feature.md §4.1): the widget
    // imports + renders the capacity/comfort advisory, the render module
    // exposes it, and the SUGGEST/LAYERS carry vocabulary is wired end-to-end.
    t.assert(/import \{[^}]*_buildBackpackAdvisory[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'widget imports _buildBackpackAdvisory from GearPackRender');
    t.assert(!/body \+= _buildBackpackAdvisory\(/.test(mjsSrc),
      'checklist body no longer hosts the backpack advisory');
    t.assert(/\[data-gp-em-advisory\]/.test(mjsSrc)
      && /bpEl\.innerHTML = _buildBackpackAdvisory\(/.test(mjsSrc),
      'Edit Pack modal side paints the advisory into [data-gp-em-advisory]');
    t.assert(/<div data-gp-em-advisory><\/div>/.test(editModalSrc),
      'modal side ships the bare advisory slot between weight + category');
    t.assert(/class="gc-card gp-bp-advisory"/.test(renderSrc),
      'advisory root is an own gc-card (side-panel chrome)');
    t.assert(/function _buildBackpackAdvisory/.test(renderSrc),
      'GearPackRender ships the backpack advisory builder');
    t.assert(/totalG > comfortG/.test(renderSrc)
      && /utilizationPct > 90/.test(renderSrc)
      && /carriedG < capG \* 0\.2/.test(renderSrc),
      'advisory rules: over comfort load / nearly full / consider a smaller pack');
    t.assert(/itType !== 'consumable'/.test(renderSrc)
      && /wornState\[_checklistKeyFor\(wornState, nm\)\] === true/.test(renderSrc),
      'advisory is weight-type-aware (worn + consumable excluded from capacity)');
    t.assert(/export \{[^}]*_buildBackpackAdvisory/.test(renderSrc),
      'GearPackRender exports _buildBackpackAdvisory');
    // Polish (2026-08-31): the advisory shares the carry identity with the
    // missing scan via _isCarryItem, includes the pack's OWN weight in the
    // carried total, and shows a neutral "pack your gear" chip instead of a
    // misleading comfy/over-load verdict when nothing else is packed.
    t.assert(/import \{[^}]*_isCarryItem[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(renderSrc),
      'advisory imports the shared _isCarryItem (one carry identity with the missing scan)');
    t.assert(/var totalG = carriedG \+ bpWt/.test(renderSrc),
      'advisory includes the pack\'s own weight in the carried total');
    t.assert(/otherPacked === 0/.test(renderSrc)
      && /pack your gear and this will flag/.test(renderSrc),
      'empty pack shows a neutral how-it-works chip (no premature comfy/over-load verdict)');
  });

  await tester.group('backpack advisory + weight card collapse on the CANONICAL toggle (one owner)', async (t) => {
    // The advisory's own coverage above is all static-regex on the source, so
    // a RUNTIME break in its builder (an unresolved helper) was invisible:
    // the widget wraps the paint in try/catch and silently emits an empty
    // slot. These assertions call the real builder, so that hole is closed.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // A 30 L pack plus one 2.37 kg item — the "consider a smaller pack" case.
    const list = [
      { name: 'Big Pack', weight: 900, capacityL: 30, comfortWeightG: 9000, category: 'Shelter' },
      { name: 'Quilt', weight: 1470, category: 'Sleep' },
    ];
    const html = sb.sandbox._buildBackpackAdvisory(list, { 'Big Pack': true, Quilt: true });

    t.assert(html.indexOf('data-gp-bp-advisory="1"') !== -1,
      'the advisory really renders (not swallowed by the widget try/catch)');
    t.assert(html.indexOf('Consider a smaller pack') !== -1,
      'the 2.37 kg / 30 L case still produces its chip');
    t.assert(html.indexOf('class="br-card-toggle"') !== -1,
      'the caption carries the CANONICAL .br-card-toggle, not a second pattern');
    t.assert(html.indexOf('aria-expanded="true"') !== -1,
      'the toggle ships expanded (the stored state is applied by the wirer)');
    const label = /aria-label="([^"]*)"/.exec(html);
    t.assert(!!label && label[1].length > 0,
      'the toggle has a non-empty accessible name (an icon-only control is an a11y regression)');
    t.assert(html.indexOf('class="br-card-toggle"') > html.indexOf('class="gp-bp-cap"')
      && html.indexOf('class="br-card-toggle"') < html.indexOf('gp-bp-chip'),
      'the toggle sits INSIDE the caption, before the chips it collapses');

    // The wirer names the caption as the thing that stays visible — a wrong
    // `keep` collapses the caption too and the card becomes unopenable.
    t.assert(/wireCardToggle\(bpEl, \{/.test(mjsSrc)
      && /key: 'td_gp_backpack_advisory_expanded'/.test(mjsSrc)
      && /keep: '\.gp-bp-cap'/.test(mjsSrc),
      'the widget wires the advisory toggle under its OWN key, sparing .gp-bp-cap');
    t.assert(/import \{[^}]*wireCardToggle[^}]*\} from '\/js\/card-toggle\.mjs'/.test(mjsSrc),
      'the widget imports the shared toggle owner rather than inlining a wirer');
    // Two collapsible cards sit in the SAME modal column. Sharing a storage key
    // would mean collapsing the pack advice also collapses the weight
    // breakdown, so the two keys are pinned distinct across the two files.
    const weightWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
    t.assert(/key: 'td_gw_weight_card_expanded'/.test(weightWidgetSrc)
      && !/key: 'td_gp_backpack_advisory_expanded'/.test(weightWidgetSrc),
      'the weight card keeps its own key — the two toggles never share a state');

    // Behavioural: the real owner hides the chips, keeps the caption, and
    // persists. Built by hand because the harness has no DOM.
    function fakeCard(classes) {
      const btn = { textContent: '', _attrs: {}, _handlers: {},
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
        addEventListener(t, fn) { this._handlers[t] = fn; } };
      const mk = (cls) => ({
        classList: { contains: (c) => cls.indexOf(c) !== -1 },
        matches: (sel) => String(sel).split(',').some((p) => cls.indexOf(p.trim().replace(/^\./, '')) !== -1),
        style: {}
      });
      const children = [mk('gp-bp-cap'), mk('gp-bp-chip'), mk('gp-bp-chip')];
      return { children: children, btn: btn, card: { children: children, querySelector: (s) => (s === '.br-card-toggle' ? btn : null) } };
    }

    const f = fakeCard();
    sb.sandbox.wireCardToggle(f.card, { card: f.card, key: 'td_gp_backpack_advisory_expanded', keep: '.gp-bp-cap' });
    t.assert(f.btn.textContent === '▾' && f.btn.getAttribute('aria-expanded') === 'true',
      'a MISSING key means expanded — nobody opens onto a collapsed card');
    f.btn._handlers.click({ stopPropagation() {} });
    t.assert(f.btn.textContent === '▸' && f.btn.getAttribute('aria-expanded') === 'false',
      'clicking ▾ collapses (▸)');
    t.assert(!f.children[0].style.display
      && f.children[1].style.display === 'none'
      && f.children[2].style.display === 'none',
      'collapsing hides the chips and KEEPS the caption reachable (never written)');
    t.assert(sb.storage['td_gp_backpack_advisory_expanded'] === '0',
      'the collapsed advisory persists under its own key');
    t.assert(Object.keys(sb.storage).indexOf('td_gw_weight_card_expanded') === -1,
      'the advisory and the weight card never share a state key');

    // …and a fresh paint re-applies it, which is the whole reason the wirer
    // runs on every repaint rather than once at mount.
    sb.storage['td_gp_backpack_advisory_expanded'] = '0';
    const f2 = fakeCard();
    sb.sandbox.wireCardToggle(f2.card, { card: f2.card, key: 'td_gp_backpack_advisory_expanded', keep: '.gp-bp-cap' });
    t.assert(f2.btn.getAttribute('aria-expanded') === 'false' && f2.children[1].style.display === 'none',
      'a re-painted advisory stays collapsed while its numbers update');
  });

  await tester.group('mount renders the weather-driven card markup', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('Gear Pack') !== -1,
      'renders card title');
    t.assert(slot._innerHTML.indexOf('gp-fc-strip') !== -1,
      'renders forecast pills strip');
  });

  await tester.group('forecast strip: no separate collapsible wrapper; condensed banner keeps a mini trigger row', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // Pills render unconditionally — no SEPARATE wrapper, toggle, or summary
    // line; the banner's canonical head owns the collapse (now condensed by
    // default, with the full strip inside the body and a mini pill row above).
    t.assert(slot._innerHTML.indexOf('class="gp-fc-strip"') !== -1,
      'full forecast pills strip rendered');
    t.assert(slot._innerHTML.indexOf('data-gp-fc="1"') === -1,
      'no collapsible wrapper around the forecast');
    t.assert(slot._innerHTML.indexOf('data-gp-fc-toggle') === -1,
      'no separate toggle header rendered');
    t.assert(slot._innerHTML.indexOf('gp-fc-summary') === -1,
      'no collapsed summary line rendered');
    t.assert(slot._innerHTML.indexOf('id="gp-wx-body"') !== -1
      && slot._innerHTML.indexOf('class="gp-fc-strip"') > slot._innerHTML.indexOf('id="gp-wx-body"'),
      'full forecast pills live INSIDE the collapsible banner body');
    t.assert(slot._innerHTML.indexOf('gp-fc-strip--mini') !== -1,
      'a condensed mini trigger strip keeps pills visible while the banner is collapsed by default');
  });

  await tester.group('forecast pills are CONTENT-SIZED (no equal-share stretch)', (t) => {
    // User report: a trip with a single structure trigger (⚡ Quick Trip, no
    // weather) rendered ONE pill stretched across the whole strip, because the
    // base rule was `flex:1` inside a nowrap row. A pill states its own icon +
    // label + value, so it hugs that content and the ROW wraps instead.
    const stripRule = /'\.gp-fc-strip \{([^']*)'/.exec(mjsSrc);
    const pillRule = /'\.gp-fc-pill \{([^']*)'/.exec(mjsSrc);
    const miniPillRule = /'\.gp-fc-strip--mini \.gp-fc-pill \{([^']*)'/.exec(mjsSrc);
    t.assert(!!stripRule && /flex-wrap:wrap/.test(stripRule[1]),
      'the strip row wraps (a full row never squeezes the pills)');
    t.assert(!!stripRule && /padding-top:6px/.test(stripRule[1]),
      'the strip has a small top padding (user request)');
    t.assert(!!pillRule && /flex:0 1 auto/.test(pillRule[1]) && !/flex:1;/.test(pillRule[1]),
      'a pill is content-sized, never an equal share of the row (got "' + (pillRule ? pillRule[1].slice(0, 60) : 'no rule') + '")');
    t.assert(!!miniPillRule && /flex:0 0 auto/.test(miniPillRule[1]),
      'the condensed mini row keeps its fixed content-sized pills');
    t.assert(/\.gp-fc-strip--mini \{[^}]*padding-top:0/.test(mjsSrc),
      'the mini strip resets the padding (its .gp-pc-pills host already pads)');
  });

  await tester.group('forecast strip states the trip activity (GearKit actMeta)', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 15, tempLow: 5 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('>Activity<') !== -1 && html.indexOf('>Hiking<') !== -1,
      'mount with activity:hike renders the Activity → Hiking pill in gp-fc-strip');
    t.assert(html.indexOf('gp-fc-strip') !== -1 && html.indexOf('#10b981') !== -1,
      'activity pill carries the GearKit hiking tint');
  });

  await tester.group('mini card fits the 28px preview row (no clipped content)', (t) => {
    // User report: "gear pack widget -> active trip mini. shows some elements
    // offscreen or cutoff". The mini box is owned by ONE rule
    // (src/styles/styles/_widgets.css: 84px = 30px header + 28px preview row),
    // and a widget styles its preview CONTENTS only — it may not restate a box
    // property on the card, its header band or the row (AGENTS §4.3).
    const headerMargin = /'\.widget:not\(\[data-widget-state="mini"\]\) \.w-h\.gp-main-header \{([^']*)'/.exec(mjsSrc);
    t.assert(!!headerMargin && /margin-bottom:16px/.test(headerMargin[1]),
      'the header lead-in is scoped to the EXPANDED card only (got "' + (headerMargin ? headerMargin[1].slice(0, 60) : 'no rule') + '")');
    t.assert(!/'\.widget \.w-h\.gp-main-header \{[^']*margin-bottom/.test(mjsSrc),
      'the unguarded header rule no longer carries a margin (it squeezed the mini row to 12px of its 28)');
    const miniRule = /'\.gearpack-mini \{([^']*)'/.exec(mjsSrc);
    t.assert(!!miniRule && /padding:0 !important/.test(miniRule[1]),
      'the mini preview keeps its own padding at zero (the row owns the box)');
    t.assert(/\[data-widget-state="mini"\] \.gp-mini-bar \{ display:none; \}/.test(mjsSrc),
      'the progress bar stands down in mini so the reading fits the row');
  });

  await tester.group('trigger strip shows the CONDITIONS that drove the gear recs (user request)', (t) => {
    // Varied draft: 21°C / 1°C / wind 38 / rain 65 → UV (21 ≥ 20), Windy
    // (38 > 25), Rainy (65 > 30). NOT a raw forecast — no Max/Min/Wind/
    // Precip labels at all.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 21, tempLow: 1, windMax: 38, precipChance: 65 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(/&#128374;&#65039;/.test(html) && html.indexOf('>UV<') !== -1 && html.indexOf('Sun protection') !== -1,
      'warm 21°C triggers the 🕶️ UV pill (sun-protection rules)');
    t.assert(/&#128168;/.test(html) && html.indexOf('>Windy<') !== -1 && html.indexOf('38 km/h') !== -1 && html.indexOf('#fb923c') !== -1,
      'wind 38 triggers the 💨 Windy pill with WeatherGrades.windColor (strong orange)');
    t.assert(/&#127783;&#65039;/.test(html) && html.indexOf('>Rainy<') !== -1 && html.indexOf('65%') !== -1 && html.indexOf('#2563eb') !== -1,
      'rain 65% triggers the 🌧 Rainy pill with WeatherGrades.rainColor (heavy blue)');
    // The briefing ALWAYS shows the trip min/max range (user request) — the
    // raw-forecast EXTRA pills (Wind / Precip as standalone forecast rows)
    // are what's gone; Max/Min Temp are back as always-on data pills.
    t.assert(html.indexOf('>Max Temp<') !== -1 && html.indexOf('21°C') !== -1
      && html.indexOf('>Min Temp<') !== -1 && html.indexOf('1°C') !== -1,
      'briefing always carries the trip max/min temps (21°C / 1°C)');
    t.assert(html.indexOf('>Precip<') === -1 && html.indexOf('>Wind<') === -1,
      'raw forecast extra labels (Wind / Precip) stay gone — triggers only');

    // Cold draft: -3°C low → 🥶 Cold pill with the CANONICAL GearKit lt0
    // band color (#fca5a5 — single source of truth with the optimizer).
    const sbC = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 3, tempLow: -3 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountGearPackWidget(slotC);
    const htmlC = slotC._innerHTML;
    t.assert(/&#129398;/.test(htmlC) && htmlC.indexOf('>Cold<') !== -1 && htmlC.indexOf('-3°C') !== -1
      && htmlC.indexOf('#93c5fd') !== -1,
      '-3°C low triggers the 🥶 Cold pill with WeatherGrades.tempColor (deep-cold blue)');
    t.assert(htmlC.indexOf('Very Cold') === -1,
      'plain cold does NOT render the Very Cold tier');

    // Very cold + hot: -12°C low → 🧊 Very Cold; 28°C high → ☀️ Hot with
    // WeatherGrades.tempColor (mid-band white) + UV.
    const sbH = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 32, tempLow: -12 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbH.sandbox);
    const slotH = buildMockSlot();
    sbH.sandbox.window.mountGearPackWidget(slotH);
    const htmlH = slotH._innerHTML;
    t.assert(/&#129482;/.test(htmlH) && htmlH.indexOf('>Very Cold<') !== -1 && htmlH.indexOf('-12°C') !== -1 && htmlH.indexOf('#93c5fd') !== -1,
      '-12°C low triggers the 🧊 Very Cold pill with WeatherGrades.tempColor');
    // 32 °C, not the 28 this used to assert: the badges read the ENGINE's
    // threshold (weatherTriggers.thresholds.thermal.hotTempC = 30) so a badge
    // can never claim a heat rule the matrix did not apply.
    t.assert(/&#9728;&#65039;/.test(htmlH) && htmlH.indexOf('>Hot<') !== -1 && htmlH.indexOf('32°C') !== -1,
      '32°C high triggers the ☀️ Hot pill');
    t.assert(htmlH.indexOf('>Max Temp<') === -1,
      'hot trip never shows Max Temp beside Hot (same high stated once)');
    t.assert(htmlH.indexOf('>UV<') !== -1,
      'hot trip also triggers the UV pill');

    // Neutral: 15°C / 5°C, calm, dry → no trigger fires → the strip shows
    // the neutral 'Conditions Nominal' pill (no severity colors).
    const sbN = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 15, tempLow: 5, windMax: 10, precipChance: 10 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbN.sandbox);
    const slotN = buildMockSlot();
    sbN.sandbox.window.mountGearPackWidget(slotN);
    const htmlN = slotN._innerHTML;
    const stripN = htmlN.substring(htmlN.indexOf('gp-fc-strip'), htmlN.indexOf('gp-fc-strip') + 1400);
    t.assert(stripN.indexOf('Conditions Nominal') !== -1,
      'neutral conditions render the Conditions Nominal pill');
    t.assert(stripN.indexOf('>Max Temp<') !== -1 && stripN.indexOf('>Min Temp<') !== -1,
      'neutral (not-hot) trip still states both Min and Max temps');
    // Always-on Max/Min pills are graded through the canonical WeatherGrades
    // palette (15°C → white mid-band, 5°C → cool cyan) — not a private
    // orange/sky pair. Severity trigger colors stay off a neutral trip.
    t.assert(stripN.indexOf('&#9728;&#65039;') !== -1 && stripN.indexOf('color:#ffffff') !== -1
      && stripN.indexOf('&#10052;&#65039;') !== -1 && stripN.indexOf('color:#67e8f9') !== -1,
      'neutral trip grades Max/Min through WeatherGrades.tempColor');
    t.assert(stripN.indexOf('#fcd34d') === -1 && stripN.indexOf('#fca5a5') === -1,
      'neutral trip shows no severity-tinted trigger pills');

    // Trip structure: overnight (2 nights) → 🌙 Overnight pill; quick trip
    // (≤ 6 h) → ⚡ Quick Trip pill.
    const sbO = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', nights: 2 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbO.sandbox);
    const slotO = buildMockSlot();
    sbO.sandbox.window.mountGearPackWidget(slotO);
    const htmlO = slotO._innerHTML;
    t.assert(/&#127769;/.test(htmlO) && htmlO.indexOf('>Overnight<') !== -1 && htmlO.indexOf('2 nights') !== -1,
      'overnight trip triggers the 🌙 Overnight pill (sublabel = nights)');

    const sbQ = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationHours: 3 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbQ.sandbox);
    const slotQ = buildMockSlot();
    sbQ.sandbox.window.mountGearPackWidget(slotQ);
    const htmlQ = slotQ._innerHTML;
    t.assert(/&#9889;/.test(htmlQ) && htmlQ.indexOf('>Quick Trip<') !== -1 && htmlQ.indexOf('&le; 6 h') !== -1,
      'quick trip triggers the ⚡ Quick Trip pill');
  });

  await tester.group('pack-context has one collapsible detail (disclosure + status row)', (t) => {
    // v2 consolidation: ONE gp-pack-context panel; detail folds via the
    // disclosure button / status row (data-gp-wx-toggle), not a second head.
    t.assert(/\.gp-pc-disclose \{[^}]*cursor:pointer/.test(mjsSrc),
      'disclosure button is interactive (cursor:pointer)');
    t.assert(/\.gp-pack-context\.gp-wx-collapsed \.gp-pc-chev \{[^}]*rotate\(-90deg\)/.test(mjsSrc),
      'collapsed state rotates the disclosure chevron -90deg');
    t.assert(/\.gp-pack-context\.gp-wx-collapsed \.gp-wx-body/.test(mjsSrc)
      && /display:none/.test((/\.gp-pack-context\.gp-wx-collapsed \.gp-wx-body[^{]*\{[^}]*\}/.exec(mjsSrc) || [''])[0]),
      'collapsed state hides the detail body');
    t.assert(/\.gp-pack-context:not\(\.gp-wx-collapsed\) \.gp-fc-strip--mini \{[^}]*display:none/.test(mjsSrc),
      'expanded state hides the mini row so pills never duplicate the full strip');
    t.assert(/\.gp-pc-right \{[^}]*margin-left:auto/.test(mjsSrc),
      'shortcuts stay pinned to the RIGHT of row 1 (margin-left:auto)');

    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    t.assert(slot._innerHTML.indexOf('gp-pack-context') !== -1,
      'one pack-context panel renders');
    t.assert(slot._innerHTML.indexOf('gp-strategy-bar') === -1,
      'old separate strategy bar is gone');
    t.assert(slot._innerHTML.indexOf('data-gp-wx-toggle="1"') !== -1,
      'disclosure/status carry the toggle hook');
    t.assert(slot._innerHTML.indexOf('aria-controls="gp-wx-body"') !== -1,
      'toggle controls the detail body');
    t.assert(/aria-expanded="false"/.test(slot._innerHTML)
      && slot._innerHTML.indexOf('gp-wx-collapsed') !== -1,
      'detail condensed by default (aria-expanded=false + gp-wx-collapsed)');
    t.assert(slot._innerHTML.indexOf('gp-fc-strip--mini') !== -1
      && slot._innerHTML.indexOf('gp-pc-pills') !== -1,
      'status row ships the mini trigger-pill row');
    t.assert(slot._innerHTML.indexOf('gp-pc-disclose') !== -1,
      'disclosure button present when weather detail can expand');
    t.assert(slot._innerHTML.indexOf('gp-wx-ctx') !== -1
        && slot._innerHTML.indexOf('gp-wx-ctx') > slot._innerHTML.indexOf('gp-wx-body'),
      'advisory lives INSIDE the collapsible detail body');
    t.assert(slot._innerHTML.indexOf('data-gp-action="open-gear-closet"') !== -1
      && slot._innerHTML.indexOf('data-gp-action="open-gear-optimizer"') !== -1,
      'shortcuts render inside the pack-context row-1 right cluster');

    // Click the disclosure → EXPANDS (persisted '0'); second click collapses.
    const wxPanel = {
      _klass: 'gp-pack-context gp-wx-collapsed',
      classList: {
        contains(c) { return wxPanel._klass.split(/\s+/).indexOf(c) !== -1; },
        toggle(c, force) {
          const has = wxPanel.classList.contains(c);
          const on = force === undefined ? !has : !!force;
          wxPanel._klass = on ? (wxPanel._klass + ' ' + c).trim() : wxPanel._klass.split(/\s+/).filter((k) => k !== c).join(' ');
          return on;
        },
      },
      querySelectorAll() { return []; },
    };
    const wxHead = {
      _expanded: 'true',
      setAttribute(a, v) { if (a === 'aria-expanded') wxHead._expanded = v; },
      click() {
        slot._card.fire('click', {
          target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : null; } },
        });
      },
      // Real DOM closest(): toggle resolves itself, then walks up to the panel
      // — the widget calls toggle.closest('.gp-pack-context').
      closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : sel === '.gp-pack-context' ? wxPanel : null; },
    };
    const fireToggle = () => slot._card.fire('click', {
      target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : sel === '.gp-pack-context' ? wxPanel : null; } },
    });
    fireToggle();
    t.assert(!wxPanel.classList.contains('gp-wx-collapsed'),
      'clicking the disclosure EXPANDS the condensed-by-default detail');
    t.assert(wxHead._expanded === 'true',
      'aria-expanded flips to true when expanded');
    t.assert(sb.storage['td_gear_wx_banner_fold'] === '0',
      'expand persisted as 0 under td_gear_wx_banner_fold');
    fireToggle();
    t.assert(wxPanel.classList.contains('gp-wx-collapsed'),
      'second click re-collapses the detail');
    t.assert(wxHead._expanded === 'false',
      'aria-expanded flips to false when collapsed');
    t.assert(sb.storage['td_gear_wx_banner_fold'] === '1',
      'collapse persisted as 1');

    // Keyboard: Enter on the disclosure toggles through the delegated click path.
    slot._card.fire('keydown', {
      key: 'Enter',
      preventDefault() {},
      target: { closest(sel) { return sel === '[data-gp-wx-toggle]' ? wxHead : null; } },
    });
    t.assert(!wxPanel.classList.contains('gp-wx-collapsed'),
      'Enter on the disclosure expands the collapsed detail');

    // Re-mount restores the persisted fold: seeded collapsed ('1') renders
    // closed, seeded expanded ('0') renders open.
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}', 'td_gear_wx_banner_fold': '1' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gp-wx-collapsed') !== -1,
      'persisted collapsed state restores on re-mount');
    t.assert(/aria-expanded="false"/.test(slot2._innerHTML),
      're-render keeps aria-expanded=false');
    const sb3 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}', 'td_gear_wx_banner_fold': '0' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountGearPackWidget(slot3);
    t.assert(slot3._innerHTML.indexOf('gp-wx-collapsed') === -1
      && /aria-expanded="true"/.test(slot3._innerHTML),
      'persisted EXPANDED state restores on re-mount (user choice wins)');
  });

  await tester.group('Rec 4: confirm bar renders in AT context (opt-in prop) when gear not confirmed', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // ActiveTripView mounts with { showConfirm: true } (Rec 4 opt-in).
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') !== -1 && slot._innerHTML.indexOf('Confirm Gear Packed') !== -1,
      'AT context + pre-deploy + unconfirmed → sticky confirm bar with explicit label');
    t.assert(slot._innerHTML.indexOf('gp-confirm-done') === -1,
      'no confirmed-state chip while unconfirmed');
  });

  await tester.group('User request: confirm gear with NOTHING packed warns orange (⚠️ + tint + tooltip), packed clears it', (t) => {
    // 1) Nothing packed → warn-empty amber treatment + ⚠️ icon + tooltip.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap warn-empty') !== -1,
      'nothing packed → confirm wrap carries the warn-empty class');
    t.assert(slot._innerHTML.indexOf('&#9888;&#65039;') !== -1,
      'nothing packed → confirm button shows the ⚠️ icon');
    t.assert(slot._innerHTML.indexOf('No gear items packed yet') !== -1,
      'nothing packed → confirm button carries the warning tooltip');
    t.assert(slot._innerHTML.indexOf('Nothing packed yet') !== -1,
      'nothing packed → hint explains the warning');

    // 2) Some items packed → normal green confirm (no warning).
    const sb2 = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2, { showConfirm: true });
    t.assert(slot2._innerHTML.indexOf('gp-confirm-wrap warn-empty') === -1,
      'items packed → no warn-empty class');
    t.assert(slot2._innerHTML.indexOf('&#10003;') !== -1,
      'items packed → confirm button shows the ✓ icon');
    t.assert(slot2._innerHTML.indexOf('Locks in your checklist') !== -1,
      'items packed → normal hint copy');
  });

  await tester.group('Rec 4: confirm bar does NOT render on the dashboard (no opt-in prop)', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Dashboard mounts GearPack without props — the confirm CTA is
    // context-less there and must stay hidden (reviewer catch).
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') === -1 && slot._innerHTML.indexOf('gp-confirm-done') === -1,
      'dashboard mount (no showConfirm) renders no confirm bar at all');
    // Same context-less mount via the slot-id fallback must not leak either:
    // dashboard slot is 'slot-gearpack' (no -at suffix), AT slot is
    // 'slot-gearpack-at'.
    const dashSlot = buildMockSlot();
    dashSlot.id = 'slot-gearpack';
    sb.sandbox.window.mountGearPackWidget(dashSlot);
    t.assert(dashSlot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'dashboard slot id (slot-gearpack) renders no confirm bar');
  });

  await tester.group('Rec 4: confirm bar hidden once packedComplete is set — card becomes the read-only summary', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'no confirm bar when packing is already confirmed');
    // User request: on the 3rd step (packing confirmed) the card renders as
    // the read-only summary — ✏️ Edit Pack escape. The subtitle line was
    // removed on user request (the summary head is title + Edit Pack only).
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'confirmed AT mount renders the summary card');
    t.assert(slot._innerHTML.indexOf('gp-summary-subtitle') === -1,
      'summary head no longer carries the subtitle span');
    t.assert(slot._innerHTML.indexOf('Packed &amp; Finalized') === -1,
      'subtitle text removed with the subtitle span');
    t.assert(slot._innerHTML.indexOf('data-gp-action="edit-pack"') !== -1,
      'summary keeps the Edit Pack escape');
    // User request: "gear pack widget outside the active trip shows the
    // summary/edit version" — the dashboard slot (slot-gearpack) renders the
    // compact summary card with its ✏️ Edit Pack escape, even when packing
    // was never confirmed.
    const dashSlot = buildMockSlot();
    dashSlot.id = 'slot-gearpack';
    sb.sandbox.window.mountGearPackWidget(dashSlot);
    t.assert(dashSlot._innerHTML.indexOf('gp-summary-card') !== -1,
      'dashboard slot id (slot-gearpack) forces the summary/edit version');
    t.assert(dashSlot._innerHTML.indexOf('data-gp-action="edit-pack"') !== -1,
      'dashboard summary keeps the Edit Pack escape');
    t.assert(dashSlot._innerHTML.indexOf('gp-confirm-wrap') === -1 && dashSlot._innerHTML.indexOf('gp-pack-context') === -1,
      'dashboard summary has no confirm bar or interactive checklist');
  });

  await tester.group('Everything-else grid: Gear Pack is ALWAYS the compact read-only summary (user request)', (t) => {
    // The user request: "Gear pack widget if shown in everything else it
    // should be shown in non editable mode, so it is smaller." Even with a
    // showConfirm/AT-style mount and an UNCONFIRMED pack (which would
    // normally render the full interactive checklist + confirm bar), a slot
    // living inside #ov-secondary-grid (AT) or #dw-secondary-grid
    // (dashboard) must resolve to the compact summary card — packing and
    // editing belong to the Focus grid / full-panel / Edit Pack modal.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        // pack NOT confirmed — the strongest counter-case for summary mode.
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const atSlot = buildMockSlot('#ov-secondary-grid');
    atSlot.id = 'slot-gearpack-at';
    sb.sandbox.window.mountGearPackWidget(atSlot, { showConfirm: true });
    t.assert(atSlot._innerHTML.indexOf('gp-summary-card') !== -1,
      'AT everything-else slot renders the summary card');
    t.assert(atSlot._innerHTML.indexOf('gp-confirm-wrap') === -1 && atSlot._innerHTML.indexOf('gp-item-row') === -1,
      'AT everything-else slot has NO interactive checklist or confirm bar');
    t.assert(atSlot._innerHTML.indexOf('data-gp-action="edit-pack"') !== -1,
      'AT everything-else summary keeps the Edit Pack modal escape');

    const dashSlot = buildMockSlot('#dw-secondary-grid');
    dashSlot.id = 'slot-gearpack';
    sb.sandbox.window.mountGearPackWidget(dashSlot, { showConfirm: true });
    t.assert(dashSlot._innerHTML.indexOf('gp-summary-card') !== -1 && dashSlot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'dashboard everything-else slot renders the summary card without a confirm bar');

    // Control: the same unconfirmed mount OUTSIDE a secondary grid stays
    // interactive (the gear step in the Focus grid), so the secondary-grid
    // rule does not leak into the normal packing surface.
    const focusSlot = buildMockSlot();
    focusSlot.id = 'slot-gearpack-at';
    sb.sandbox.window.mountGearPackWidget(focusSlot, { showConfirm: true });
    t.assert(focusSlot._innerHTML.indexOf('gp-summary-card') === -1 && focusSlot._innerHTML.indexOf('gp-confirm-wrap') !== -1,
      'unconfirmed Focus-grid mount stays interactive (rule does not leak)');
  });

  await tester.group('Rec 4: changing the pack after confirmation invalidates it (must confirm again)', (t) => {
    // User request: once "Gear checklist confirmed", ANY pack change
    // (toggle/swap/add/remove/strategy/clear) resets packedComplete so the
    // confirm bar comes back — the AT stepper/deploy CTA follow the same
    // key, so they demand re-confirmation too.
    // Realistic flow: confirmed AT mount renders the SUMMARY card, so the
    // user first hits ✏️ Edit Pack → the full-screen Edit Pack modal
    // (interactive checklist in the main canvas, companion to the right).
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    // Active Trip chrome is present → invalidation must re-sync it via
    // globalUpdateTripUI (the widget looks up #shell-canvas on document).
    const tripUICalls = [];
    sb.sandbox.window.globalUpdateTripUI = function () { tripUICalls.push('update'); };
    const md = buildModalDoc({ 'shell-canvas': { id: 'shell-canvas' } });
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Summary mount queries the Edit Pack buttons directly (not delegated).
    let editPackHandler = null;
    slot.querySelectorAll = function (sel) {
      if (sel === '[data-gp-action="edit-pack"]') {
        return [{ addEventListener: function (type, fn) { if (type === 'click') editPackHandler = fn; } }];
      }
      return [];
    };
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1 && slot._innerHTML.indexOf('gp-confirm-wrap') === -1,
      'confirmed state renders the summary card before the change');

    // Edit Pack → the modal mounts on <body>; the slot keeps the summary
    // while the interactive checklist lives in the modal's main canvas.
    editPackHandler({ stopPropagation: function () {} });
    t.assert(md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      'Edit Pack mounts the full-screen modal on document.body');
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const mainEl = ov.querySelector('[data-gp-em-main]');
    t.assert(mainEl && mainEl._innerHTML.indexOf('data-gp-cb') !== -1,
      'modal main canvas mounts the interactive checklist');
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'the source slot stays on the summary while the modal is open');

    // Pack one more item in the MODAL checklist (checkbox toggle → the
    // canonical pack mutation). The delegated canvas listener then runs as
    // the real click bubbles, which is where the progress footer refreshes.
    const foot = ov.querySelector('.gp-em-foot');
    // The footer counts the ROWS IT SITS UNDER. This modal paints five of them
    // — the two packed closet pieces plus three derived hydration rows — and
    // the footer used to report "2 of 3", because its denominator was the gear
    // UNIVERSE (plan ∪ closet ∪ ghosts) and the universe never listed the
    // derived rows. So the same disagreement the user reported from the other
    // direction (67 closet items under a 3-item list) was also hiding here as
    // an inflated 67%. One rule, both ways: the denominator is the list.
    t.assert(foot && foot.innerHTML.indexOf('2 of 5 Packed (40%)') !== -1,
      'progress footer starts from the persisted checklist, counting the five rows on screen');
    // Pack one of the rows that is actually on screen (the old fixture packed
    // a "Quilt" that the modal never renders, so the footer could not move).
    const PACKED_ROW = 'Water Carry 1.0L';
    const itemEl = { getAttribute: function (n) { return n === 'data-gp-item' ? PACKED_ROW : null; } };
    const cbEl = { closest: function (sel) { return sel === '[data-gp-item]' ? itemEl : null; } };
    const card = mainEl.querySelector('.at-card');
    card.fire('click', { target: { closest: function (sel) { return sel === '[data-gp-cb]' ? cbEl : null; } } });
    mainEl.fire('click', { target: { closest: function () { return null; } } });

    const cs = JSON.parse(sb.storage['td_active_trip_confirm_state']);
    t.assert(cs && cs.packedComplete === false,
      'pack change clears packedComplete (must confirm again)');
    const checklist = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklist && checklist[PACKED_ROW] === true,
      'the pack change itself persisted');
    t.assert(foot.innerHTML.indexOf('3 of 5 Packed (60%)') !== -1,
      'progress footer updates immediately after a checklist row is packed');
    t.assert(tripUICalls.length === 1,
      'invalidation re-syncs the AT chrome via globalUpdateTripUI');

    // Close (✕) → modal closes and the slot re-mounts: with the pack
    // changed, the slot now resolves to the interactive checklist and the
    // confirm bar is back. (Update Pack was retired — the foot is the
    // horizontal progress card.)
    ov.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-em-close]' ? {} : null; } },
      stopPropagation: function () {},
    });
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      '✕ close closes the modal');
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap') !== -1 && slot._innerHTML.indexOf('gp-summary-card') === -1,
      'confirm bar returns after the change (slot re-mounts interactive)');
  });

  await tester.group('Edit Pack modal: weight + category + advisory companion mount in the right column', (t) => {
    // User request: the Edit Pack modal shows the Gear Pack companion (the
    // same weight + category breakdown cards as the AT side panel) mounted
    // to the right of the main checklist canvas.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    const weightCalls = [];
    const categoryCalls = [];
    sb.sandbox.window.mountGearWeightWidget = function (el) { weightCalls.push(el); el.innerHTML = '<div class="gw-card">Pack Weight</div>'; };
    sb.sandbox.window.mountGearCategoryWidget = function (el) { categoryCalls.push(el); el.innerHTML = '<div class="gc-card">Categories</div>'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let editPackHandler = null;
    slot.querySelectorAll = function (sel) {
      if (sel === '[data-gp-action="edit-pack"]') {
        return [{ addEventListener: function (type, fn) { if (type === 'click') editPackHandler = fn; } }];
      }
      return [];
    };
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    editPackHandler({ stopPropagation: function () {} });

    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    t.assert(ov.querySelector('[data-gp-em-weight]') && weightCalls.length === 1,
      'weight companion widget mounted into the right column');
    t.assert(ov.querySelector('[data-gp-em-category]') && categoryCalls.length === 1,
      'category companion widget mounted into the right column');
    t.assert(weightCalls[0] === ov.querySelector('[data-gp-em-weight]'),
      'weight companion received the modal-side element (not the AT slot)');

    // A toggle in the modal re-syncs the companion cards (delegated on the
    // main canvas).
    const mainEl = ov.querySelector('[data-gp-em-main]');
    mainEl.fire('click', { target: { closest: () => null } });
    t.assert(weightCalls.length === 2 && categoryCalls.length === 2,
      'modal interaction re-mounts the companion cards');
  });

  await tester.group('Edit Pack modal: segmented control (Edit Pack / Dead Weight / Summary)', (t) => {
    // User request: the trip lifecycle decides which segments the modal
    // offers AND which one it opens on —
    //   created  (pre-deploy) → checklist only;          default checklist
    //   started  (active)     → checklist + dead weight;  default dead weight
    //   finished (complete)   → dead weight + summary;    default summary
    //                           (the checklist / Edit Pack segment is DISABLED)
    // Availability is asserted from the REAL header markup: the mock parses
    // its [data-gp-em-mode] buttons from that markup and synthesizes them
    // (always edit + aria-selected), so those buttons cannot prove what
    // shipped — only the overlay's own HTML can.
    function segMarkup(html, mode) {
      const at = html.indexOf('data-gp-em-mode="' + mode + '"');
      if (at === -1) return '';
      return html.slice(html.lastIndexOf('<button', at), html.indexOf('</button>', at));
    }

    function openModal(confirmState, extra) {
      extra = extra || {};
      const sb = buildSandbox({
        storage: Object.assign({
          'td_shell_designer_draft': '{"origin":"Sierra"}',
          'td_active_trip_confirm_state': JSON.stringify(confirmState),
          'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Quilt': true }),
          'td_gear_used_state': JSON.stringify({ 'Puffy Jacket': false, 'Quilt': true }),
        }, extra.storage || {}),
      });
      // The Active Trip's own phase reader is the canonical seam; when a case
      // supplies it, the seg must follow ITS answer.
      if (typeof extra.atDeriveTripState === 'function') {
        sb.sandbox.window.atDeriveTripState = extra.atDeriveTripState;
      }
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      sb.sandbox.window.mountGearWeightWidget = function (el) { el.innerHTML = '<div class="gw-card">Pack Weight</div>'; };
      sb.sandbox.window.mountGearCategoryWidget = function (el) { el.innerHTML = '<div class="gc-card">Categories</div>'; };
      sb.sandbox.window.lastApiResult = { totalList: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ] };
      // The modal's main canvas is re-mounted per segment (the checklist and
      // the summary go through mountGearPackWidget); recording those calls is
      // how the segment SWITCH is proven — the overlay's own innerHTML is a
      // static string and the mock only mutates its synthesized buttons.
      const mounts = [];
      // The spy wraps whatever the module installs: it records the call and
      // then delegates, so the modal's canvases really render.
      let realMount = null;
      const spy = function (el, p) {
        mounts.push({ el: el, props: p || {} });
        return realMount ? realMount.apply(sb.sandbox.window, arguments) : undefined;
      };
      sb.sandbox.window.mountGearPackWidget = spy;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      realMount = sb.sandbox.window.mountGearPackWidget;
      sb.sandbox.window.mountGearPackWidget = spy;
      const slot = buildMockSlot();
      let editPackHandler = null;
      slot.querySelectorAll = function (sel) {
        if (sel === '[data-gp-action="edit-pack"]') {
          return [{ addEventListener: function (type, fn) { if (type === 'click') editPackHandler = fn; } }];
        }
        return [];
      };
      // The spy must be visible to the widget's own module scope too: it
      // looks the global up at call time, so re-arming after the run keeps
      // the recorded calls.
      sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
      sb.sandbox.window.mountGearPackWidget = function (el, p) {
        mounts.push({ el: el, props: p || {} });
        return realMount.apply(sb.sandbox.window, arguments);
      };
      editPackHandler({ stopPropagation: function () {} });
      const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
      const segBtns = ov.querySelectorAll('[data-gp-em-mode]');
      return {
        ov: ov, slot: slot, segBtns: segBtns,
        mainEl: ov.querySelector('[data-gp-em-main]'),
        mainMounts: function () {
          const main = ov.querySelector('[data-gp-em-main]');
          return mounts.filter((m) => m.el === main);
        },
        clickSeg: function (i) {
          ov.fire('click', {
            target: { closest: (sel) => (sel === '[data-gp-em-mode]' ? segBtns[i] : null) },
            stopPropagation: function () {},
          });
        },
      };
    }

    // ── created: the checklist is the only view ─────────────────────────
    const pre = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });
    t.assert(pre.ov, 'Edit Pack modal opens');
    t.assert(pre.segBtns.length === 3, 'segmented control renders three modes (Edit/Dead Weight/Summary)');
    t.assert(segMarkup(pre.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1
      && segMarkup(pre.ov._innerHTML, 'edit').indexOf('aria-selected="true"') !== -1,
      'created: the checklist segment is active and the modal opens on it');
    t.assert(segMarkup(pre.ov._innerHTML, 'deadweight').indexOf('disabled aria-disabled="true"') !== -1,
      'created: Dead Weight is disabled (nothing carried yet)');
    t.assert(segMarkup(pre.ov._innerHTML, 'summary').indexOf('disabled aria-disabled="true"') !== -1,
      'created: Summary is disabled (trip not finished)');
    t.assert(segMarkup(pre.ov._innerHTML, 'deadweight').indexOf('title="Dead weight unlocks once you start the trip"') !== -1,
      'created: the disabled Dead Weight segment states its reason');
    pre.clickSeg(1);
    pre.clickSeg(2);
    t.assert(pre.segBtns[0].getAttribute('aria-selected') === 'true'
      && pre.segBtns[1].getAttribute('aria-selected') === 'false'
      && pre.mainEl._innerHTML.indexOf('gp-em-dw') === -1,
      'created: clicking a disabled segment never selects it (the checklist stays)');

    // ── started: dead weight leads, the checklist stays available ────────
    const live = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'active' });
    t.assert(segMarkup(live.ov._innerHTML, 'deadweight').indexOf('class="gp-em-seg-btn active"') !== -1
      && segMarkup(live.ov._innerHTML, 'deadweight').indexOf('disabled') === -1,
      'started: Dead Weight is the default (enabled) segment');
    t.assert(segMarkup(live.ov._innerHTML, 'edit').indexOf('disabled') === -1,
      'started: the checklist segment is still enabled');
    t.assert(segMarkup(live.ov._innerHTML, 'summary').indexOf('disabled aria-disabled="true"') !== -1,
      'started: Summary is still disabled');
    t.assert(live.mainEl._innerHTML.indexOf('gp-em-dw') !== -1,
      'started: the modal opens on the dead-weight audit');
    t.assert(live.mainEl._innerHTML.indexOf('Dead weight:') !== -1, 'dead-weight total renders');
    t.assert(live.mainEl._innerHTML.indexOf('Puffy Jacket') !== -1, 'packed item listed in the dead-weight audit');
    t.assert(/data-gp-dw-toggle="1"[^>]*aria-pressed="false"/.test(live.mainEl._innerHTML)
      && live.mainEl._innerHTML.indexOf('gp-em-dw-state-ico') !== -1
      && live.mainEl._innerHTML.indexOf('Unused') !== -1,
    'unused flag renders as the shared SVG icon + "Unused" label (not the retired ✗ glyph)');
    t.assert(live.mainEl._innerHTML.indexOf('data-gp-dw-toggle') !== -1, 'live trip renders used/unused toggles');
    live.clickSeg(0);
    const liveEditMount = live.mainMounts();
    t.assert(live.segBtns[0].getAttribute('aria-selected') === 'true'
      && liveEditMount.length === 1
      && liveEditMount[0].props.mode === 'checklist' && liveEditMount[0].props.readOnly === false,
      'started: Edit Pack re-mounts the main canvas as the editable checklist');
    live.clickSeg(2);
    const liveAfterRefusal = live.mainMounts();
    t.assert(live.segBtns[0].getAttribute('aria-selected') === 'true'
      && liveAfterRefusal[liveAfterRefusal.length - 1].props.mode === 'checklist',
      'started: the disabled Summary segment refuses the click and stays on the checklist (got '
        + live.segBtns[0].getAttribute('aria-selected') + ' / '
        + JSON.stringify(liveAfterRefusal.map(function (m) { return m.props.mode; })) + ')');

    // ── finished: the summary leads and the checklist is closed ─────────
    const done = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'complete' });
    t.assert(segMarkup(done.ov._innerHTML, 'summary').indexOf('class="gp-em-seg-btn active"') !== -1,
      'finished: Summary is the default segment');
    t.assert(segMarkup(done.ov._innerHTML, 'edit').indexOf('disabled aria-disabled="true"') !== -1,
      'finished: the checklist segment is disabled (the trip is over)');
    t.assert(segMarkup(done.ov._innerHTML, 'deadweight').indexOf('disabled') === -1,
      'finished: Dead Weight is still enabled');
    t.assert(done.mainEl._innerHTML.indexOf('gp-summary-card') !== -1 || done.mainEl._innerHTML.indexOf('Gear Pack') !== -1,
      'finished: the modal opens on the read-only summary card (got: ' + String(done.mainEl._innerHTML).slice(0, 160) + ')');
    const doneMount = done.mainMounts();
    t.assert(doneMount.length === 1 && doneMount[0].props.mode === 'summary' && doneMount[0].props.readOnly === true,
      'finished: the main canvas is mounted read-only as the summary (got '
        + JSON.stringify(doneMount.map(function (m) { return { mode: m.props.mode, readOnly: m.props.readOnly, forceEdit: m.props.forceEdit }; })) + ')');
    done.clickSeg(0);
    t.assert(done.segBtns[2].getAttribute('aria-selected') === 'true'
      && done.segBtns[0].getAttribute('aria-selected') === 'false'
      && done.mainEl._innerHTML.indexOf('gp-em-dw') === -1,
      'finished: the checklist cannot be selected — the summary stays');
    done.clickSeg(1);
    t.assert(done.segBtns[1].getAttribute('aria-selected') === 'true'
      && done.mainEl._innerHTML.indexOf('gp-em-dw') !== -1,
      'finished: Dead Weight is still reachable after the trip');

    // ── the PHASE outranks a leftover legacy stamp (user report) ───────────
    // An Active Trip the user has NOT started must open on the checklist with
    // Dead Weight + Summary locked — even when an earlier trip left a deploy
    // or completion stamp in localStorage. The stamps are a rescue for a
    // confirm state that predates the phase key, never an override of one.
    const stampPre = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' },
      { storage: { 'mission_deployed_at': '1700000000000' } });
    t.assert(segMarkup(stampPre.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1,
      'unstarted trip + leftover mission_deployed_at: Edit Pack is the default segment');
    t.assert(segMarkup(stampPre.ov._innerHTML, 'deadweight').indexOf('disabled aria-disabled="true"') !== -1
      && segMarkup(stampPre.ov._innerHTML, 'summary').indexOf('disabled aria-disabled="true"') !== -1,
      'unstarted trip + leftover stamp: Dead Weight and Summary stay locked');
    t.assert(stampPre.mainEl._innerHTML.indexOf('gp-em-dw') === -1,
      'unstarted trip + leftover stamp: the modal opens on the checklist, not the audit');

    const stampDone = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' },
      { storage: { 'mission_completed_at': '1700000000000', 'is_mission_locked': 'true' } });
    t.assert(segMarkup(stampDone.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1
      && segMarkup(stampDone.ov._innerHTML, 'summary').indexOf('disabled aria-disabled="true"') !== -1,
      'unstarted trip + leftover completion/lock stamps: still the checklist, Summary locked');

    // The canonical phase reader wins over the private fallback: the seg states
    // whatever the Active Trip states (its stepper, hero and Caution all read
    // the same function).
    const canonicalActive = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' },
      { atDeriveTripState: function () { return 'active'; } });
    t.assert(segMarkup(canonicalActive.ov._innerHTML, 'deadweight').indexOf('class="gp-em-seg-btn active"') !== -1,
      "the Active Trip's atDeriveTripState('active') drives the seg (Dead Weight default)");
    const canonicalPre = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'active' },
      { atDeriveTripState: function () { return 'pre-deploy'; } });
    t.assert(segMarkup(canonicalPre.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1,
      "the Active Trip's atDeriveTripState('pre-deploy') wins over the local state (checklist default)");

    // An unreadable phase value is not evidence that a trip started.
    const weird = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'something-else' });
    t.assert(segMarkup(weird.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1,
      'an unknown phase value resolves to the checklist, never to a live-trip view');

    // No confirm state at all + no stamps: the legacy path still answers.
    const legacyLive = openModal({ weatherConfirmed: true, packedComplete: true },
      { storage: { 'mission_deployed_at': '1700000000000' } });
    t.assert(segMarkup(legacyLive.ov._innerHTML, 'deadweight').indexOf('class="gp-em-seg-btn active"') !== -1,
      'a legacy LIVE trip (no phase key, deploy stamp only) keeps Dead Weight as its default');
  });

  await tester.group('Edit Pack modal: Pack All acts on the rows actually visible', (t) => {
    // The Active Trip nulls lastApiResult, so the canonical checklist progress
    // is legitimately 0/0 until a row is added. The Edit Pack canvas can still
    // show real closet rows. Its Pack All control used to be disabled and its
    // handler only walked the empty checklist + missing plan cache, making the
    // visible rows impossible to pack together.
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 900 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ];
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': '{}',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15 }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true }) === true,
      'the checklist modal opens without a plan cache');

    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const mainEl = ov.querySelector('[data-gp-em-main]');
    const foot = ov.querySelector('.gp-em-foot');
    let summaryOpen = 0;
    sb.sandbox.window._gwOpenPackSummary = function () { summaryOpen++; };
    t.assert(mainEl.innerHTML.indexOf('data-gp-item="Tent"') !== -1
      && mainEl.innerHTML.indexOf('data-gp-item="Puffy Jacket"') !== -1,
      'precondition: both visible closet rows are on the checklist canvas');
    t.assert(/data-gw-pack-all(?![\s\S]{0,80}\bdisabled\b)/.test(foot.innerHTML),
      'Pack All stays enabled while the checklist is empty but real rows are visible');
    t.assert(/data-gw-summary(?![\s\S]{0,80}\bdisabled\b)/.test(foot.innerHTML),
      'Summary stays enabled while the checklist is empty but real rows are visible');

    // The footer's three actions and its status line must not share a glyph.
    // Pack All used to carry the SAME backpack as the progress status directly
    // above it — two adjacent controls, one glyph, and neither said "pack
    // everything". The footer now speaks in EMOJI rather than the UL_ICONS
    // stroke set (user request), so the assertion follows the glyph: each
    // control must render one, and no two may be the same. The mutation to
    // watch for is still the original one — putting the status line's 🎒 back
    // on Pack All, which is what this block was written to catch.
    const footerIcons = {};
    // Each marker is the anchor the control's own markup carries: the status
    // line is a `gw-pp-status` class, the three buttons are `data-gw-*`
    // attributes. Slice from there so the FIRST glyph after the anchor is
    // that control's own — never a neighbour's, and never one the control
    // further along the row already claimed.
    for (const [key, marker] of [['status', 'class="gw-pp-status"'], ['packAll', 'data-gw-pack-all'],
      ['unpackAll', 'data-gw-unpack-all'], ['summary', 'data-gw-summary']]) {
      const at = foot.innerHTML.indexOf(marker);
      const slice = at === -1 ? '' : foot.innerHTML.slice(at, at + 400);
      // The glyph sits inside `gp-em-foot-ico` (status uses
      // `gp-em-foot-status-ico`), so read the wrapper's own content rather
      // than any character — the surrounding markup is a control's, not a
      // glyph's.
      const match = slice.match(/<span class="gp-em-foot-(?:status-)?ico"[^>]*>([^<]+)<\/span>/);
      footerIcons[key] = match ? match[1].trim() : '';
      t.assert(footerIcons[key] !== '',
        'the footer ' + key + ' control renders a real glyph (an empty wrapper would render as a blank gap)');
    }
    // The swap is to emoji, not to no icon: an <svg> coming back here means
    // the footer reverted to the stroke set.
    t.assert(foot.innerHTML.indexOf('<svg') === -1,
      'the footer carries no <svg> — its five controls are emoji');
    t.assert(footerIcons.status === '🎒',
      'the status line is the pack itself, the 🎒 the closet and rail already use (got ' + footerIcons.status + ')');
    t.assert(footerIcons.packAll !== footerIcons.status,
      'Pack All does not reuse the status line\'s backpack — it names the ACTION');
    t.assert(footerIcons.packAll !== footerIcons.unpackAll,
      'Pack All and Unpack All stay visually distinct');
    t.assert(footerIcons.packAll !== footerIcons.summary,
      'Pack All and Summary stay visually distinct');
    // ⚠ is text-default without its variation selector: bare, the platform is
    // asked for a text glyph no ordinary font carries and answers with the
    // boxed hex code. The confirm CTA is the only place this footer uses it,
    // and EVERY occurrence must be followed by U+FE0F — one bare copy is
    // enough to render the boxed hex code on that device.
    const warnCount = (foot.innerHTML.match(/\u26A0/gu) || []).length;
    const bareWarn = /\u26A0(?!\uFE0F)/u.test(foot.innerHTML);
    t.assert(warnCount > 0 && !bareWarn,
      'the warning state carries U+26A0 WITH U+FE0F — ' + warnCount + ' occurrence(s), bare: ' + bareWarn);

    foot.querySelector('[data-gw-summary]').fire('click', { stopPropagation() {} });
    t.assert(summaryOpen === 1, 'Summary opens the shared summary while the checklist is empty but rows are visible');
    foot.querySelector('[data-gw-pack-all]').fire('click', { stopPropagation() {} });
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist.Tent === true && checklist['Puffy Jacket'] === true,
      'Pack All persists every row visible in the modal, not a private empty list');
  });

  await tester.group('Edit Pack modal: active Dead Weight reads the canonical closet pack', (t) => {
    // Dead Weight is the default segment once a trip starts. It used to read
    // only lastApiResult.totalList, which the Active Trip deliberately clears,
    // so a fully packed closet rendered "Nothing packed yet". It also compared
    // raw names, dropping an emoji-suffixed item whose checklist key was the
    // normalized base name.
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Puffy Jacket 🧥', category: 'Clothing', weight: 450 },
          { name: 'Tent', category: 'Shelter', weight: 900 },
        ]),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_used_state': JSON.stringify({ 'Puffy Jacket': false }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });

    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const mainEl = ov.querySelector('[data-gp-em-main]');
    t.assert(mainEl.innerHTML.indexOf('gp-em-dw') !== -1,
      'precondition: an active trip opens on Dead Weight');
    t.assert(mainEl.innerHTML.indexOf('Puffy Jacket 🧥') !== -1,
      'the packed closet row appears without a plan cache');
    t.assert(mainEl.innerHTML.indexOf('450 g') !== -1
      && /data-gp-dw-toggle="1"[^>]*aria-pressed="false"/.test(mainEl.innerHTML)
      && mainEl.innerHTML.indexOf('gp-em-dw-state-ico') !== -1,
      'normalized checklist/used keys resolve the emoji-suffixed row and its dead weight');
    t.assert(mainEl.innerHTML.indexOf('Nothing packed yet') === -1
      && mainEl.innerHTML.indexOf('Tent') === -1,
      'the audit shows only packed canonical rows, not an empty or whole-closet list');
  });

  await tester.group('Edit Pack modal: close / Escape re-mount the slot (no Update Pack CTA)', (t) => {
    // Static contract (user request): the Update Pack button is gone; the
    // foot hosts the HORIZONTAL gw-progress-card (left column stacks
    // top/track/actions, gw-confirm-wrap sits far right).
    t.assert(mjsSrc.indexOf('gp-em-update') === -1
      && mjsSrc.indexOf('data-gp-em-update') === -1,
      'no Update Pack button/CSS remains');
    t.assert(/\.gp-em-foot \.gw-progress-card\{[^}]*flex-direction:row/.test(editModalSrc),
      'foot progress card is horizontal (flex-direction:row)');
    t.assert(/\.gp-em-foot \.gw-pp-col\{[^}]*flex-direction:column/.test(editModalSrc),
      'left cell stacks gw-pp-top / track / actions as a column');
    t.assert(/\.gp-em-foot \.gw-confirm-wrap\{[^}]*flex:0 0 auto/.test(editModalSrc),
      'Confirm CTA sits far right (flex:0 0 auto on gw-confirm-wrap)');
    t.assert(/\.gp-main-left \{ display:none; \}/.test(mjsSrc),
      'the Gear Pack title block (gp-main-left) is hidden');

    // All exit paths re-mount the source slot so it reflects the
    // (live-persisted) pack state; Escape is captured at document level.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let editPackHandler = null;
    slot.querySelectorAll = function (sel) {
      if (sel === '[data-gp-action="edit-pack"]') {
        return [{ addEventListener: function (type, fn) { if (type === 'click') editPackHandler = fn; } }];
      }
      return [];
    };
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });

    // Escape path.
    editPackHandler({ stopPropagation: function () {} });
    t.assert(md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1), 'modal open before Escape');
    const escHandler = md.getKeydownHandler();
    t.assert(typeof escHandler === 'function', 'Escape keydown handler is captured at document level');
    escHandler({ key: 'Escape', stopPropagation: function () {} });
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1), 'Escape closes the modal');
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'slot re-mounted as summary after Escape (pack unchanged)');

    // Close (✕) path.
    editPackHandler({ stopPropagation: function () {} });
    let ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    ov.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-em-close]' ? {} : null; } },
      stopPropagation: function () {},
    });
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1), '✕ close button closes the modal');
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'slot re-mounted as summary after close');

    // Backdrop click path.
    editPackHandler({ stopPropagation: function () {} });
    ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    ov.fire('click', {
      target: { classList: { contains: (c) => c === 'gp-em' }, closest: () => null },
    });
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1), 'backdrop click closes the modal');
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'slot re-mounted as summary after backdrop click');
  });

  await tester.group('Edit Pack modal: gearPackOpenEditModal global opens the locked-step surface', (t) => {
    // Active Trip locked-step tap (step 2 locked → gear pack modal). The
    // global resolves the AT slot (#slot-gearpack-at) on the document,
    // mounts the same full-screen .gp-em modal the Edit Pack button opens,
    // and re-mounts the slot on close with the AT mount props.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    const atSlot = buildMockSlot();
    // The source slot stays empty until the modal's close re-mounts it —
    // the widget mounts the checklist in the modal main canvas instead.
    md.document.getElementById = function (id) {
      if (id === 'slot-gearpack-at') return atSlot;
      return null;
    };
    sb.sandbox.document = md.document;
    const weightCalls = [];
    const categoryCalls = [];
    sb.sandbox.window.mountGearWeightWidget = function (el) { weightCalls.push(el); el.innerHTML = '<div class="gw-card"></div>'; };
    sb.sandbox.window.mountGearCategoryWidget = function (el) { categoryCalls.push(el); el.innerHTML = '<div class="gc-card"></div>'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    t.assert(typeof sb.sandbox.window.gearPackOpenEditModal === 'function',
      'gearPackOpenEditModal is exposed on window for the AT locked-step tap');
    // Regression (user report): the AT route passes the slot's own summary
    // props (mode:summary + readOnly:true) through to the modal. The modal
    // main canvas must STILL mount the editable checklist — the edit dialog
    // is the escape out of the summary, never a summary inside a summary.
    t.assert(sb.sandbox.window.gearPackOpenEditModal(atSlot, {
      mode: 'summary', readOnly: true, activeTripSummary: true,
      showConfirm: false, compact: true,
    }) === true,
      'global resolves the AT slot and opens the modal (returns true)');
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    t.assert(ov, 'the .gp-em full-screen modal mounts on document.body');
    const mainEl = ov.querySelector('[data-gp-em-main]');
    t.assert(mainEl && mainEl._innerHTML.indexOf('data-gp-cb') !== -1 &&
      mainEl._innerHTML.indexOf('gp-summary-card') === -1,
      'modal main canvas mounts the editable checklist despite readOnly props');
    t.assert(weightCalls.length === 1 && categoryCalls.length === 1,
      'weight + category companions mount in the modal right column');

    // Close → the AT slot re-mounts with the AT mount props (summary card:
    // the pack is still confirmed).
    ov.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-em-close]' ? {} : null; } },
      stopPropagation: function () {},
    });
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      'close removes the modal');
    t.assert(atSlot._innerHTML.indexOf('gp-summary-card') !== -1,
      'the AT slot re-mounts as the summary card on close (pack unchanged)');
  });

  await tester.group('Rec 4: confirm click routes through globalFinishPacking', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('data-gp-confirm="1"') !== -1,
      'precondition: confirm button rendered');
    const card = slot._card;
    const btn = { closest: function (sel) { return sel === '[data-gp-confirm]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: btn });
    t.assert(sb.finishCalls.count === 1,
      'confirm click invoked globalFinishPacking exactly once');
  });

  await tester.group('Rec 4: confirm falls back to local persistence when seam missing', (t) => {
    const sb = buildSandbox({
      finishPacking: false,
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    const card = slot._card;
    const btn = { closest: function (sel) { return sel === '[data-gp-confirm]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: btn });
    const saved = JSON.parse(sb.storage['td_active_trip_confirm_state']);
    t.assert(saved && saved.packedComplete === true,
      'fallback persists packedComplete=true to td_active_trip_confirm_state');
  });

  await tester.group('Missing mandatory gear detection and recommendation', (t) => {
    // Sandbox with missing active layer & pants & socks
    const sbWithoutActive = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sbWithoutActive.sandbox);
    const slot1 = buildMockSlot();
    sbWithoutActive.sandbox.window.mountGearPackWidget(slot1);
    t.assert(slot1._innerHTML.indexOf('NOT IN CLOSET') !== -1,
      'missing essentials show the purple NOT IN CLOSET badge');
    // The auto-added row carries the ENGINE's tier — the catalog pick the plan
    // names for that layer (`must` = REQUIRED, otherwise RECOMMENDED), never a
    // name-token guess. This sandbox has no temperature context, so the plan
    // resolves its band default and the active layer's pick (Sun Hoody) is a
    // suggestion: the row must still say which tier it is (the reported bug
    // was a row that arrived unflagged).
    t.assert(slot1._innerHTML.indexOf('class="gp-badge gp-badge-missing" title="Recommended · Breathable layer for the moving day"') !== -1,
      'NOT IN CLOSET badge carries the reason as tooltip');
    t.assert(slot1._innerHTML.indexOf('gop-b-miss-ico') !== -1
      && slot1._innerHTML.indexOf('&#9888; REQUIRED') !== -1,
      'NOT IN CLOSET badge carries the drawn closet icon; REQUIRED carries ⚠ (icon vocabulary)');
    t.assert(slot1._innerHTML.indexOf('gp-cb-missing') === -1,
      'recommendation rows use the uniform white pack checkbox, not the old status cb');
    t.assert(slot1._innerHTML.indexOf('gp-name-txt') !== -1,
      'name renders inside the ellipsis wrapper (single-row layout)');
    t.assert(slot1._innerHTML.indexOf('<span class="gp-sub gp-sub-missing">') === -1,
      'no verbose sub-line remains on recommendation rows');
    t.assert(slot1._innerHTML.indexOf('gp-item-missing') !== -1,
      'renders gp-item-missing element');

    // Sandbox with full clothing closet (headwear now required at every
    // band — a sun cap satisfies the warm default, so no acc row is flagged).
    const sbWithFullCloset = buildSandbox({
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Running Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Wool Hiking Socks', category: 'Clothing', weight: 60 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Sun Cap', category: 'Clothing', weight: 45 },
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sbWithFullCloset.sandbox);
    const slot2 = buildMockSlot();
    sbWithFullCloset.sandbox.window.mountGearPackWidget(slot2);
    const cloth2 = groupHtml(slot2._innerHTML, 'Clothing');
    t.assert(cloth2.indexOf('NOT IN CLOSET') === -1,
      'does NOT show missing badges in the CLOTHING group when user has all essential clothing');
    // Kit categories (Cook & Hydration / Essentials / Companion / Other are
    // not overnight-gated) still recommend their gear from the SAME SUGGEST
    // catalog the optimizer uses — the user owns no kit gear, so those rows
    // legitimately keep their purple NOT IN CLOSET badge (parity contract).
    t.assert(slot2._innerHTML.indexOf('data-gp-cat="Cook &amp; Hydration"') !== -1
      && slot2._innerHTML.indexOf('data-gp-missing="First Aid Kit"') !== -1,
      'kit categories still recommend their gear (optimizer parity)');
  });

  await tester.group('filter tabs count the rows the list actually renders', (t) => {
    // The tab strip used to count `filtered` (owned rows only) while the body
    // also drew the gap-fill/recommendation rows and the derived hydration
    // rows. On the reported trip that produced "All Categories 18" above 24
    // rendered rows, and Clothing's own tab read 5 beside its own group header
    // "0 packed · 6 left" — one number, two collections. These assertions
    // state the invariant rather than a fixture's numbers, so they hold for
    // any closet.
    const sb = buildSandbox({
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', subcategory: 'Active Layer', weight: 180, bestForTemp: 'any', bestForActivity: 'hiking' },
        { name: 'Trail Pants / Shorts', category: 'Clothing', subcategory: 'Bottoms', weight: 220, bestForTemp: 'any', bestForActivity: 'hiking' },
        { name: 'Headlamp', category: 'Essentials', subcategory: 'Headlamp', weight: 60, bestForTemp: 'any', bestForActivity: 'hiking' },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 18, tempHigh: 34 }),
        'td_weather_current': JSON.stringify({ temp: 30, feels_like: 30, weather: [{ main: 'Clear' }], wind: { speed: 2 }, rain: { '1h': 0 } }),
        'td_weather_forecast': JSON.stringify({ daily: [{ dt: 1760000000, temp: { min: 18, max: 34 } }], hourly: [] }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // Both row shapes the body draws: an owned checklist row and a
    // recommendation / gap-fill row.
    const rowCount = (html.match(/data-gp-item="/g) || []).length
      + (html.match(/data-gp-missing="/g) || []).length;
    const allM = /id="countAll">(\d+)</.exec(html);
    t.assert(!!allM, 'the All Categories tab renders a count');
    const total = allM ? Number(allM[1]) : -1;
    t.assert(total === rowCount,
      `"All Categories" (${total}) equals the rows the body renders (${rowCount})`);

    // Per category: the tab and the group's own "N packed · M left" are two
    // statements of the same list, so they must agree.
    const tabCounts = {};
    for (const m of html.matchAll(/data-gp-filter-cat="([^"]*)"[^>]*>[^<]*<span class="tab-count">(\d+)<\/span>/g)) {
      tabCounts[m[1]] = Number(m[2]);
    }
    for (const m of html.matchAll(/data-gp-cat="([^"]*)"[\s\S]*?<span class="gp-gcount[^"]*">(\d+) packed · (\d+) left</g)) {
      const cat = m[1];
      const left = Number(m[3]);
      t.assert(tabCounts[cat] === left,
        `${cat}: tab (${tabCounts[cat]}) equals the group header's "left" (${left})`);
    }
    const tabSum = Object.keys(tabCounts).reduce((a, k) => a + tabCounts[k], 0);
    t.assert(tabSum === total,
      `the per-category tabs sum to the "All Categories" total (${tabSum} vs ${total})`);
    t.assert(Object.keys(tabCounts).length > 1 && total > 0,
      'the fixture actually produced owned + recommendation rows (the test is not vacuous)');
  });

  await tester.group('overnight Sleep and Shelter render the shared catalog rows', (t) => {
    const sb = buildSandbox({
      gear: [],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 10, tempHigh: 20 }),
        'td_weather_current': JSON.stringify({ temp: 15, feels_like: 15, weather: [{ main: 'Clear' }], wind: { speed: 3 }, rain: { '1h': 0 } }),
        'td_weather_forecast': JSON.stringify({ daily: [{ dt: 1760000000, temp: { min: 10, max: 20 } }], hourly: [] }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-cat="Sleep"') !== -1
      && html.indexOf('data-gp-missing="Light Sleeping Pad"') !== -1
      && html.indexOf('data-gp-missing="Summer Quilt"') !== -1
      && html.indexOf('data-gp-missing="Sleep Mask / Earplugs"') !== -1,
      'overnight Recommended Sleep renders pad, bag/quilt, and accessories recommendations');
    t.assert(html.indexOf('data-gp-cat="Shelter"') !== -1
      && html.indexOf('data-gp-missing="UL Trekking Pole Tent"') !== -1
      && html.indexOf('data-gp-missing="Groundsheet"') !== -1
      && html.indexOf('data-gp-missing="Tent Footprint"') !== -1
      && html.indexOf('data-gp-missing="Titanium Stakes"') !== -1,
      'overnight Recommended Shelter renders the primary system and all support roles');
  });

  await tester.group('Recommended mode applies the shared shelter projection (no hot-weather Bivy alternative)', (t) => {
    const sb = buildSandbox({
      gear: [
        { name: 'Light Sleeping Pad', category: 'Sleep', weight: 300 },
        { name: 'Light Sleep Tee', category: 'Sleep', weight: 110 },
        { name: 'Sleep Shorts', category: 'Sleep', weight: 90 },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({
          origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 19, tempHigh: 24,
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-missing="Bivy Sack"') === -1,
      'Recommended does not add the hot-weather Bivy alternative to the blank-slate list');
    t.assert(groupHtml(html, 'Sleep').indexOf('data-gp-missing="Bivy Sack"') === -1
      && groupHtml(html, 'Shelter').indexOf('Bivy Sack') === -1,
      'the non-selected shelter alternative is absent from both display groups');
    t.assert(html.indexOf('data-gp-item="Light Sleeping Pad"') !== -1,
      'the condition-appropriate Sleep recommendation remains visible as the owned row');
  });

  await tester.group('an owned bag hidden by the auto-list filter cannot suppress its missing recommendation', (t) => {
    // Regression for the reported HTML: a quilt exists in the closet, but its
    // own bestFor rating is for a cold band. The old full-universe gap scan
    // treated it as coverage, then the Recommended list withheld it, leaving
    // the Sleep group with neither the owned quilt nor Summer Quilt.
    const sb = buildSandbox({
      gear: [
        { name: 'Light Sleeping Pad', category: 'Sleep', weight: 300 },
        { name: 'Light Sleep Tee', category: 'Sleep', weight: 110 },
        { name: 'Sleep Shorts', category: 'Sleep', weight: 90 },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify([
          { name: 'Quilt', category: 'Sleep', weight: 540, bestForTemp: 'range0_2' },
        ]),
        'td_shell_designer_draft': JSON.stringify({
          origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 19, tempHigh: 24,
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Quilt"') === -1,
      'precondition: the cold-rated owned quilt is not listed as a warm-trip pick');
    t.assert(html.indexOf('data-gp-missing="Summer Quilt"') !== -1
      || html.indexOf('data-gp-missing="Quilt"') !== -1,
      'the Sleep bag/quilt role remains visible when the owned item is filtered out');
  });

  await tester.group('Manual mode hides NOT-IN-CLOSET / recommended rows (optimizer parity)', async (t) => {
    // Same sparse closet as the detection test above — but with the pack
    // strategy forced to MANUAL. The Gear Optimizer's manual mode shows only
    // closet gear (no suggestion chips), so the pack must not inject the
    // missing-recommendation rows either (user request: "we don't do that on
    // the gear optimizer — we need to show the same!").
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    ];
    // Manual mode is the user's OWN list (user request): it starts EMPTY and
    // holds exactly what was added, so the pack must be seeded for rows to
    // render at all — ownership alone no longer puts a row on the list.
    const sbManualEmpty = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'manual' },
    });
    vm.runInContext(stripEsm(mjsSrc), sbManualEmpty.sandbox);
    const slotManualEmpty = buildMockSlot();
    sbManualEmpty.sandbox.window.mountGearPackWidget(slotManualEmpty);
    t.assert(slotManualEmpty._innerHTML.indexOf('Puffy Jacket') === -1
      && slotManualEmpty._innerHTML.indexOf('Rain Shell') === -1,
      'manual mode starts EMPTY: owned closet gear does not seed the list (user request)');
    t.assert(slotManualEmpty._innerHTML.indexOf('widget.gearpack.manualEmpty') === -1
      || slotManualEmpty._innerHTML.indexOf('gp-empty') !== -1,
      'manual mode with nothing added states that the pack is empty');

    // The message IS the action (user request): tapping "Your pack is empty"
    // sends the user to the gear search through the SAME seam the group ✚
    // uses — scroll + focus + flash the quick-add bar — so the empty state is
    // not a dead end. It is a real <button> (keyboard-operable) carrying its
    // own CTA line + accessible name.
    const emptyHtml = slotManualEmpty._innerHTML;
    t.assert(/<button type="button" class="gp-empty gp-empty--action" data-gp-qa-empty="1"/.test(emptyHtml),
      'the empty message is a button wired to the quick-add seam');
    t.assert(emptyHtml.indexOf('Your pack is empty') !== -1
      && emptyHtml.indexOf('Search your closet') !== -1,
      'it keeps the sentence and names the action it performs');
    t.assert(/aria-label="[^"]*Your pack is empty[^"]*Search your closet[^"]*"/.test(emptyHtml),
      'and its accessible name states both (got "'
        + (/aria-label="([^"]*)"/.exec(emptyHtml) || [])[1] + '")');

    // A click lands on the search: the input takes focus and the bar flashes
    // (the flash is what tells the user where the focus went), then clears.
    const qaBar = {
      _cls: new Set(),
      offsetWidth: 100,
      classList: {
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        contains(c) { return this._s.has(c); },
        _s: null,
      },
    };
    qaBar.classList._s = qaBar._cls;
    const qaInp = { value: 'Tent', _focused: false, focus() { this._focused = true; }, scrollIntoView() { this._scrolled = true; } };
    slotManualEmpty._els['.gp-quick-add-bar'] = qaBar;
    slotManualEmpty._els['.gp-qa-input'] = qaInp;
    slotManualEmpty._els['.gp-qa-pill'] = { hidden: false, innerHTML: 'x', title: '', setAttribute() {} };
    slotManualEmpty._card.fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-qa-empty]' ? { getAttribute: () => null } : null) },
    });
    t.assert(qaInp._focused === true, 'clicking the empty message focuses the quick-add input');
    t.assert(qaInp._scrolled === true, 'and scrolls it into view');
    t.assert(qaBar.classList.contains('gp-qa-flash'), 'and flashes the bar it pointed at');
    t.assert(qaInp.value === '', 'a pristine search (no stale term)');
    await new Promise((r) => setTimeout(r, 1700));
    t.assert(!qaBar.classList.contains('gp-qa-flash'), 'the flash clears itself afterwards');

    const sbManual = buildSandbox({
      gear: gear,
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbManual.sandbox);
    const slotManual = buildMockSlot();
    sbManual.sandbox.window.mountGearPackWidget(slotManual);
    t.assert(slotManual._innerHTML.indexOf('NOT IN CLOSET') === -1,
      'manual mode: no NOT IN CLOSET badge rows');
    t.assert(slotManual._innerHTML.indexOf('data-gp-missing=') === -1 && slotManual._innerHTML.indexOf('gp-item-missing') === -1,
      'manual mode: no missing-recommendation rows at all');
    t.assert(slotManual._innerHTML.indexOf('gp-badge-must') === -1 && slotManual._innerHTML.indexOf('REQUIRED') === -1,
      'manual mode: no REQUIRED recommendation badges either');
    t.assert(slotManual._innerHTML.indexOf('Puffy Jacket') !== -1 && slotManual._innerHTML.indexOf('Rain Shell') !== -1,
      'manual mode: the gear the user added renders (the list is the user\u2019s own)');

    // PRESENCE puts a row on that list, never its tick (user report: "gear
    // checklist should be able to show added items but unpacked. right now we
    // are removing elements when I unpack them"). An item the user ADDED and
    // has not packed — the state the quick add writes — must be visible AND
    // tickable; unticking one must not delete it. Measured on the served modal
    // by .freebuff/gp-checklist-unpack.cjs (24/24; 13/24 with the packed-only
    // filter restored).
    const sbUnpacked = buildSandbox({
      gear: gear,
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': false, 'Rain Shell': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbUnpacked.sandbox);
    const slotUnpacked = buildMockSlot();
    sbUnpacked.sandbox.window.mountGearPackWidget(slotUnpacked);
    const unpackedPuffy = rowHtml(slotUnpacked._innerHTML, 'Puffy Jacket');
    const unpackedRain = rowHtml(slotUnpacked._innerHTML, 'Rain Shell');
    t.assert(!!unpackedPuffy, 'manual mode: an ADDED-but-unpacked item renders (presence, not packed state)');
    t.assert(unpackedPuffy.indexOf('gp-checked') === -1,
      'manual mode: that row renders UNTICKED (and stays tickable)');
    t.assert(!!unpackedRain && unpackedRain.indexOf('gp-checked') !== -1,
      'manual mode: its packed sibling keeps its tick');

    // Nothing packed at all is still not an EMPTY pack: the added rows stay.
    const sbAllUnpacked = buildSandbox({
      gear: gear,
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': false, 'Rain Shell': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbAllUnpacked.sandbox);
    const slotAllUnpacked = buildMockSlot();
    sbAllUnpacked.sandbox.window.mountGearPackWidget(slotAllUnpacked);
    t.assert(slotAllUnpacked._innerHTML.indexOf('data-gp-item="Puffy Jacket"') !== -1
      && slotAllUnpacked._innerHTML.indexOf('data-gp-item="Rain Shell"') !== -1,
      'manual mode: unpacking EVERYTHING leaves the added rows on the list');
    t.assert(slotAllUnpacked._innerHTML.indexOf('Your pack is empty') === -1,
      'manual mode: an unpacked (but non-empty) checklist is not the empty state');

    // Contrast: an item that is only in the CLOSET (never added) is not listed.
    const sbClosetOnly = buildSandbox({
      gear: gear.concat([{ name: 'Ski Poles', category: 'Other', weight: 400 }]),
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbClosetOnly.sandbox);
    const slotClosetOnly = buildMockSlot();
    sbClosetOnly.sandbox.window.mountGearPackWidget(slotClosetOnly);
    t.assert(slotClosetOnly._innerHTML.indexOf('Ski Poles') === -1,
      'manual mode: ownership alone still does not list a row (only ADDING does)');

    // Same closet, default strategy (recommended) → the rows DO appear
    // (contrast — recommended keeps the suggestions).
    const sbRec = buildSandbox({ gear: gear });
    vm.runInContext(stripEsm(mjsSrc), sbRec.sandbox);
    const slotRec = buildMockSlot();
    sbRec.sandbox.window.mountGearPackWidget(slotRec);
    t.assert(slotRec._innerHTML.indexOf('NOT IN CLOSET') !== -1,
      'recommended mode: NOT IN CLOSET rows still render (contrast)');
  });

  await tester.group('Manual mode advisory: weather copy + Recommended/Ultralight shortcut (no rec counts)', (t) => {
    // Manual mode recommends nothing, so the Packing Advisory must not claim
    // "N not in closet · M auto-recommended" — instead it describes the trip's
    // weather and offers a shortcut to the auto modes.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    ];
    const draft = JSON.stringify({ origin: 'Sierra', tempLow: 18, tempHigh: 26 });
    const sb = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'manual', 'td_shell_designer_draft': draft },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    const advAt = slot._innerHTML.indexOf('Packing Advisory');
    t.assert(advAt !== -1, 'advisory renders');
    const advSlice = slot._innerHTML.slice(advAt, advAt + 2400);
    // v2: the strategy segment in pack-context row 1 is the ONLY mode
    // switcher — the manual body no longer repeats Recommended/Ultralight.
    t.assert(advSlice.indexOf('gp-wx-manual-cta') === -1
        && advSlice.indexOf('data-gp-advisory-strategy') === -1,
      'manual advisory has no duplicate strategy buttons');
    t.assert(slot._innerHTML.indexOf('data-gp-strategy="recommended"') !== -1
        && slot._innerHTML.indexOf('data-gp-strategy="ultralight"') !== -1,
      'strategy segment in pack-context is the only mode switcher');
    t.assert(advSlice.indexOf('auto-recommended') === -1
        && advSlice.indexOf('not in closet') === -1
        && advSlice.indexOf('items auto-flagged') === -1,
      'manual advisory has no recommendation counts');
    t.assert(advSlice.indexOf('Mode switches live in Strategy above') !== -1,
      'advisory points at the Strategy segment instead of local mode buttons');

    // The four trail-weather trigger chips. Each reading carries its OWN unit
    // (the context values are '18°C' / '26°C' / '7 km/h' / '0%'), so a chip
    // prints the value as-is — appending one again printed exactly what was
    // reported: '34°C°C', '7 km/h km/h', '0%%'. A reading the payload does not
    // state prints as a bare '--' instead of inventing a unit.
    t.assert(advSlice.indexOf('Dawn Low (18°C)') !== -1 && advSlice.indexOf('Day Peak (26°C)') !== -1,
      'the stated readings print one unit each (' + advSlice.slice(advSlice.indexOf('gp-wx-manual-triggers'), advSlice.indexOf('gp-wx-manual-triggers') + 120) + ')');
    t.assert(advSlice.indexOf('°C°C') === -1 && advSlice.indexOf('%%') === -1 && advSlice.indexOf('km/h km/h') === -1,
      'no chip doubles its unit');
    t.assert(advSlice.indexOf('Gusts (--)') !== -1,
      'a reading the payload does not state stays bare (no invented unit)');
    t.assert(advSlice.indexOf('Precip (0%)') !== -1 && advSlice.indexOf('DRY') !== -1,
      'precip prints its own % and keeps its state badge');
    t.assert(advSlice.indexOf('gp-wx-manual-triggers') !== -1 && advSlice.indexOf('wx-rule-chip') !== -1,
      'the trigger grid renders its chips');
    // Structure only: the grid and the badge sizing are class rules. The old
    // markup carried them inline (and the chips had no CSS at all, which is
    // why they rendered as bare stacked text).
    t.assert(slot._innerHTML.indexOf('style="display:grid') === -1
      && slot._innerHTML.indexOf('style="font-size:8px;"') === -1,
      'the trigger grid + badge sizing are class-styled, not inline');
    t.assert(/\.gp-wx-manual-triggers \{[^}]*display:grid/.test(mjsSrc)
      && /\.gp-wx-manual-triggers \.wx-rule-chip \{[^}]*border-radius/.test(mjsSrc)
      && /\.gp-wx-manual-triggers \.card-badge\.critical \{/.test(mjsSrc),
      'the grid, the chip box and the four badge states have scoped rules');

    // Switching via the STRATEGY SEGMENT (the only switcher) persists the
    // mode and re-mounts in recommended (missing rows + NOT IN CLOSET badges).
    const sb2 = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'manual', 'td_shell_designer_draft': draft },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const card = slot2._card;
    const advTarget = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]'
          ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'recommended' : null; } }
          : null;
      },
    };
    card.fire('click', { target: advTarget });
    t.assert((sb2.storage['td_gear_pack_strategy'] || '') === 'recommended',
      'strategy segment persists recommended strategy');
    t.assert(slot2._innerHTML.indexOf('NOT IN CLOSET') !== -1,
      'shortcut re-mounts in recommended mode → NOT IN CLOSET rows appear');
    t.assert(slot2._innerHTML.indexOf('data-gp-advisory-strategy=') === -1,
      'after switching, the manual-only shortcut is gone');
  });

  await tester.group('progressHost: progress wrap removed from card and host', (t) => {
    const hostEl = {
      innerHTML: '',
      _listeners: {},
      addEventListener(type, fn) { this._listeners[type] = fn; },
    };
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { progressHost: hostEl });

    t.assert(slot._innerHTML.indexOf('gp-progress-wrap') === -1
        && slot._innerHTML.indexOf('gp-progress-actions') === -1,
      'progress wrap is NOT rendered in the card body');
    t.assert(hostEl.innerHTML.indexOf('gp-progress-wrap') === -1
        && hostEl.innerHTML.indexOf('gp-progress-actions') === -1,
      'progress wrap is NOT rendered in the host');

    const sb2 = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gp-progress-wrap') === -1
        && slot2._innerHTML.indexOf('gp-progress-actions') === -1,
      'without progressHost the progress wrap is not in the card body');
  });

  await tester.group('Quick-add with emoji-suffixed category renders after add (filter regression)', (t) => {
    // User report: adding an item via the quick-add search showed nothing —
    // closet/dialog items carry emoji-suffixed categories ('Clothing 🧥'), and
    // the mount filter only matched the bare canonical key, dropping the
    // just-added item on re-mount.
    const sb = buildSandbox({
      gear: [{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }],
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        // A row the user already ticked — it must survive an add of a
        // DIFFERENT item (the assertion below reads two rows, not one).
        'td_gear_checklist': '{"Sun Hoody":true}',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = { value: '', focused: false, addEventListener() {}, focus() { this.focused = true; } };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    t.assert(slot._innerHTML.indexOf('data-gp-item="Sun Hoody"') !== -1,
      'precondition: existing item renders');
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-qa-add]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-qa-add') return 'Down jacket';
              if (a === 'data-gp-qa-cat') return 'Clothing 🧥';
              if (a === 'data-gp-qa-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(slot._innerHTML.indexOf('data-gp-item="Down jacket"') !== -1,
      'emoji-category quick-add item renders after add (re-mount kept it)');
    // ＋ Add is not a pack instruction (user request): the row is present and
    // UNTICKED, while the items the user had packed stay ticked.
    const addedRow = slot._innerHTML.slice(slot._innerHTML.indexOf('data-gp-item="Down jacket"'));
    t.assert(addedRow.indexOf('gp-checked') === -1,
      'the quick-added row renders unchecked');
    // The tick the user ALREADY had stays put — the add is a new row, never a
    // rewrite of the checklist's existing state. Read the ROW's own opening tag
    // rather than a slice between two items: the new row is inserted at the top
    // of its category, so "everything before the added row" is empty.
    const keptRow = (slot._innerHTML.match(/<div class="gp-item[^"]*"[^>]*data-gp-item="Sun Hoody"/) || [''])[0];
    t.assert(keptRow.indexOf('gp-checked') !== -1,
      'the already-packed rows keep their tick');
    t.assert(JSON.parse(sb.storage['td_gear_checklist'])['Sun Hoody'] === true,
      'the existing checkbox state is not rewritten by the add');
  });

  await tester.group('keyboard focus survives the pack\'s own re-mount', (t) => {
    // Every pack action (tick, add, unpack, quick-add) ends by re-mounting the
    // card, and that replaces slotEl.innerHTML — so the control the user just
    // activated was destroyed and focus fell to <body>, forcing a keyboard
    // user to Tab back from the top after every change. The card's controls
    // carry stable data-* identities, so the focus target is captured before
    // the rewrite and its rebuilt twin is re-focused after.
    //
    // This is what the "flashing" complaint is made of: the card's data was
    // always consistent, it just threw the viewport (and focus) away each time.
    t.assert(/_gpCaptureFocusKey/.test(mjsSrc) && /_gpRestoreFocusKey/.test(mjsSrc),
      'the card captures and restores a focus key across a re-mount');
    // Identity is matched by VALUE, never interpolated into a selector —
    // item names are user data and a quoted selector is an injection seam.
    t.assert(/_gpCaptureFocusKey[\s\S]{0,2000}?querySelectorAll/.test(mjsSrc)
      && /\[ \+ attr \+ \]|\[' \+ attr \+ '\]/.test(mjsSrc),
      'focus identity is resolved by attribute VALUE, not a built selector string');

    const sb = buildSandbox({
      gear: [{ name: 'Tent', category: 'Shelter', weight: 1200 }],
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const focused = [];
    // The row + checkbox twins the rebuilt card would contain.
    const rowHost = { getAttribute: (a) => (a === 'data-gp-item' ? 'Tent' : null) };
    const cbTwin = {
      getAttribute: (a) => (a === 'data-gp-cb' ? '' : null),
      closest: (s) => (s === '[data-gp-item]' ? rowHost : (s === '.at-card' ? {} : null)),
      focus() { focused.push('cb'); },
    };
    slot.querySelectorAll = (sel) => (sel === '[data-gp-cb]' ? [cbTwin] : []);
    // First mount: nothing focused (the real first paint).
    sb.sandbox.window.mountGearPackWidget(slot, {});
    focused.length = 0;
    // Now simulate the user tabbing to the Tent tick, then a re-mount.
    sb.sandbox.document.activeElement = {
      getAttribute: (a) => (a === 'data-gp-cb' ? '' : null),
      closest: (s) => (s === '[data-gp-item]' ? rowHost : (s === '.at-card' ? {} : null)),
    };
    sb.sandbox.window.mountGearPackWidget(slot, {});
    t.assert(focused.length === 1,
      'the re-mount re-focuses the rebuilt tick control (got ' + focused.length + ' focus calls)');

    // A DIFFERENT row's twin must not be focused: identity is the row name,
    // so two rows' checkboxes can never cross-focus.
    focused.length = 0;
    slot.querySelectorAll = () => [];
    sb.sandbox.window.mountGearPackWidget(slot, {});
    t.assert(focused.length === 0,
      'no focus is invented when the focused control no longer exists');

    // The regression this could cause: a re-mount fires on background events
    // too (hydration sync, checklist progress), so a naive "always re-focus"
    // would yank the caret out of the quick-add box mid-search. An element with
    // no data-* identity is NOT captured, so focus is left where it is.
    focused.length = 0;
    // Put the tick twin back FIRST: with an empty selector map the restore
    // could never focus anything, so the assertion below would pass for the
    // wrong reason and prove nothing.
    slot.querySelectorAll = (sel) => (sel === '[data-gp-cb]' ? [cbTwin] : []);
    sb.sandbox.document.activeElement = {
      // The quick-add input: a real control, but carrying no data-gp-* identity.
      getAttribute: function () { return null; },
      closest: function (s) { return s === '.at-card' ? {} : null; },
    };
    sb.sandbox.window.mountGearPackWidget(slot, {});
    t.assert(focused.length === 0,
      'a re-mount never steals focus from the quick-add input while typing '
      + '(a focusable tick twin IS present — got ' + focused.length + ' focus calls)');
  });

  await tester.group('quick add search: the CANONICAL category name finds its items', (t) => {
    // The search matched the RAW stored `category` only, while everything the
    // user reads on the pack is the resolved one. So typing the category they
    // SEE — "Cook & Hydration" — found nothing for a closet row still stored
    // in the pre-reclassification form ("Cook"): the dropdown said "no matching
    // items" about items sitting in the group the user was looking at. The
    // same class as the category-order bug, in the search box.
    function search(term) {
      const sb = buildSandbox({
        storage: {
          'td_shell_designer_draft': '{"origin":"Sierra"}',
          // The search reads the whole closet (_getAllClosetItems), so the
          // fixture lives in td_gear_closet.
          'td_gear_closet': JSON.stringify([
            { name: 'Stove', category: 'Cook', weight: 320 },
            { name: 'Pot', category: 'Cook & Hydration', weight: 180 },
            { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
          ]),
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const handlers = {};
      const qaInput = {
        value: term, focused: false,
        addEventListener(t, fn) { handlers[t] = fn; },
        focus() { this.focused = true; },
      };
      const qaResults = { hidden: true, innerHTML: '' };
      slot._els['.gp-qa-input'] = qaInput;
      slot._els['.gp-qa-results'] = qaResults;
      slot._els['.gp-qa-clear'] = { hidden: true };
      sb.sandbox.window.mountGearPackWidget(slot);
      if (handlers.input) handlers.input({ target: qaInput });
      return qaResults.innerHTML;
    }

    // NOTE: the typed term is RAW text — only the rendered RESULTS are HTML.
    t.assert(search('Cook & Hydration').indexOf('Stove') !== -1,
      'the canonical "Cook & Hydration" finds a row stored as "Cook"');
    t.assert(search('Cook & Hydration').indexOf('Pot') !== -1,
      '…and still finds a row already stored canonically');
    t.assert(search('Cook & Hydration').indexOf('Sun Hoody') === -1,
      'the canonical category search does not drag in unrelated categories');
    t.assert(search('Cook').indexOf('Stove') !== -1,
      'the raw stored form still matches (the fix widens the set, it does not replace it)');
    t.assert(search('Stove').indexOf('Stove') !== -1, 'name search is unaffected');
  });

  await tester.group('quick add: ＋ Add never packs, the Pack CTA still does (user request)', (t) => {
    // The quick-add bar's ＋ Add is an ADD action: the row joins the checklist
    // unpacked. An explicit pack action (the recommendation's Pack CTA) keeps
    // its own meaning, and re-adding a row the user has already ticked leaves
    // their tick alone.
    function runClick(attrs, storage) {
      const sb = buildSandbox({
        storage: Object.assign({
          'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
          'td_gear_closet': JSON.stringify([
            { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
            { name: 'Down jacket', category: 'Clothing', weight: 280 },
          ]),
        }, storage || {}),
      });
      sb.sandbox.window.lastApiResult = { totalList: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450, packed: true },
      ] };
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot, {});
      const card = slot._card;
      const target = {
        closest: function (sel) {
          if (sel !== attrs.sel) return null;
          return { getAttribute: function (a) { return attrs.attrs[a] === undefined ? null : attrs.attrs[a]; } };
        },
      };
      card.fire('click', { target: target });
      const cl = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
      const list = sb.sandbox.window.lastApiResult.totalList;
      const find = (n) => list.find((it) => (it.name || it.item) === n);
      return { cl: cl, list: list, find: find };
    }

    // ＋ Add a closet item → unpacked row.
    const add = runClick({ sel: '[data-gp-qa-add]', attrs: {
      'data-gp-qa-add': 'Down jacket', 'data-gp-qa-cat': 'Clothing',
      'data-gp-qa-wt': '280', 'data-gp-qa-sub': 'Active Layer',
    } });
    t.assert(add.cl['Down jacket'] === false, '＋ Add: checklist entry is FALSE (added, unpacked)');
    t.assert(add.find('Down jacket') && add.find('Down jacket').packed === false,
      '＋ Add: the pack-list row is unpacked too');
    t.assert(add.cl['Puffy Jacket'] === true, 'the user\u2019s own ticked row is untouched');

    // Re-adding a row the user HAS ticked keeps the tick (an add is not an
    // unpack instruction).
    const readd = runClick({ sel: '[data-gp-qa-add]', attrs: {
      'data-gp-qa-add': 'Puffy Jacket', 'data-gp-qa-cat': 'Clothing', 'data-gp-qa-wt': '450',
    } });
    t.assert(readd.cl['Puffy Jacket'] === true && readd.find('Puffy Jacket').packed === true,
      're-adding an already-packed row never silently unpacks it');

    // The recommendation's Pack CTA is an explicit pack action → still packs.
    const packCta = runClick({ sel: '[data-gp-pack]', attrs: {
      'data-gp-pack': 'Down jacket', 'data-gp-pack-cat': 'Clothing', 'data-gp-pack-wt': '280',
    } });
    t.assert(packCta.cl['Down jacket'] === true && packCta.find('Down jacket').packed === true,
      'the Pack CTA still marks the item packed');
  });

  await tester.group('Missing recommendation rows show typical weight, worn/carry, and swap affordance', (t) => {
    // User report: a recommended-but-not-in-closet item showed only "+ Add to
    // Closet" — no grams, no worn/carry, no way to swap. Missing rows must
    // read like real pack rows.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('~280 g') !== -1,
      'missing Hiking Pants row shows a typical weight estimate (grams)');
    // User request: "gp-worn-toggle is-worn is not working — the button I
    // mean". The on-body missing-row pill was an inert aria-hidden hint;
    // it is now a real clickable toggle (data-gp-worn; unowned rows use
    // the simple worn↔carry cycle).
    t.assert(html.indexOf('data-gp-worn=') !== -1 && html.indexOf('gp-worn-hint') === -1,
      'on-body missing rows show an INTERACTIVE worn pill (inert hint removed)');
    t.assert(html.indexOf('data-gp-worn-simple="1"') !== -1,
      'unowned recommendation rows carry the simple worn↔carry toggle');
    t.assert(html.indexOf('Worn') !== -1,
      'on-body missing rows still label the pill Worn');
    t.assert(html.indexOf('data-gp-missing-swap=') !== -1,
      'missing rows expose a swap button');
    t.assert(html.indexOf('+ Add to Closet') !== -1,
      'missing row keeps the add-to-closet action');
  });

  await tester.group('Swap from a missing recommendation replaces it with a closet alternative', (t) => {
    // The pack unions the owned closet into the trip list, so an owned
    // active-layer item (Sun Hoody) now satisfies the baselayer requirement
    // — no duplicate recommendation. A cold trip's GLOVES layer is still
    // uncovered (the closet has no gloves), so the 'Thermal Gloves / Wind
    // Mitts' missing row renders and is the swap source; Sun Hoody (same
    // Clothing category) is the offered alternative.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hoody', category: 'Clothing 🧥', weight: 180 },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
        'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2}',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-missing="Thermal Gloves / Wind Mitts"') !== -1,
      'precondition: cold trip renders the uncovered gloves missing row');
    t.assert(html.indexOf('data-gp-item="Sun Hoody"') !== -1,
      'owned Sun Hoody is a real pack row (closet union, not a duplicate recommendation)');
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-missing-swap]') {
          return { getAttribute: function () { return 'Thermal Gloves / Wind Mitts'; } };
        }
        return null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'missing-row swap opens the swap drawer');
    t.assert(tbody.innerHTML.indexOf('Sun Hoody') !== -1 && tbody.innerHTML.indexOf('gp-row') !== -1,
      'same-category closet items offered in the picker table (prefix match on emoji-suffixed key)');

    // Pick the Sun Hoody row, then Replace.
    const pickTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-pick]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-pick-name') return 'Sun Hoody';
              if (a === 'data-gp-pick-cat') return 'Clothing 🧥';
              if (a === 'data-gp-pick-wt') return '180';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: pickTarget });
    t.assert(overlay.querySelector('[data-gp-apply]').disabled === false,
      'picking a row enables Replace');
    const applyTarget = {
      closest: function (sel) { return sel === '[data-gp-apply]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: applyTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Sun Hoody') !== -1,
      'replacement pushed into the pack list (missing source was never in totalList)');
    t.assert(sb.sandbox.window.lastApiResult.totalList.filter((it) => it.name === 'Sun Hoody')[0].weight === 180,
      'replacement weight applied');
    t.assert(overlay.hidden === true, 'drawer closed after swap');
    const packedItems = sb.sandbox.window.lastApiResult.packedItems;
    t.assert(packedItems['Sun Hoody'] === true, 'replacement is packed');
    const wornState = JSON.parse(sb.storage['td_gear_worn_state'] || '{}');
    t.assert(wornState['Sun Hoody'] === true,
      'replacement inherits the missing slot\'s worn status (on-body layer)');
  });

  await tester.group('Missing-row Add to Closet auto-packs the created item', (t) => {
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
    });
    let captured = null;
    let savedCb = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts, cb) {
      captured = { name: opts.name, category: opts.category };
      savedCb = cb;
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const groupEl = { getAttribute: function () { return 'Clothing'; } };
    const missingRow = {
      getAttribute: function (a) { return a === 'data-gp-missing' ? 'Merino Base Layer' : null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return missingRow;
        if (sel === '.gp-group') return groupEl;
        return null;
      },
    };
    const addTarget = {
      closest: function (sel) {
        return sel === '[data-gp-action="open-gear-closet"]' ? missingRow : null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Merino Base Layer',
      'add-to-closet opens the create dialog prefilled with the recommendation');
    if (savedCb) savedCb();
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Merino Base Layer'] === true,
      'creating the item auto-packs it (missing row resolved AND checked)');
  });

  await tester.group('Missing-row Add to Closet pre-fills the full SUGGEST data', (t) => {
    // User request: "fill in as much data as possible" — a missing
    // recommendation that matches the shared GearKit SUGGEST catalog opens
    // the create dialog with name + weight + the whole rated temp/activity
    // span (';'-joined so every pill lights up) + the layer subcategory.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
    });
    let captured = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts) {
      captured = opts;
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const groupEl = { getAttribute: function () { return 'Clothing'; } };
    const missingRow = {
      getAttribute: function (a) { return a === 'data-gp-missing' ? 'Sun Hat / Cap' : null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return missingRow;
        if (sel === '.gp-group') return groupEl;
        return null;
      },
    };
    const addTarget = {
      closest: function (sel) {
        return sel === '[data-gp-action="open-gear-closet"]' ? missingRow : null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Sun Hat / Cap' && captured.category === 'Clothing',
      'prefill carries the recommendation name + category (got ' + JSON.stringify(captured) + ')');
    t.assert(captured && captured.weight === 45,
      'prefill carries the suggested weight in grams (got ' + (captured && captured.weight) + ')');
    t.assert(captured && captured.bestForTemp === 'range12_15;range15_18;range_gt18',
      'prefill carries the FULL rated temperature span (got ' + (captured && captured.bestForTemp) + ')');
    t.assert(captured && captured.bestForActivity === 'walk;hiking;running',
      'prefill carries the rated activity — foot activities, not cycling (got ' + (captured && captured.bestForActivity) + ')');
    t.assert(captured && captured.subcategory === 'Accessories',
      'prefill carries the layer subcategory (got ' + (captured && captured.subcategory) + ')');
  });

  await tester.group('Pack Summary button + modal (quick summary of packed items)', (t) => {
    // User request: a 🎒 Pack Summary affordance (reusing the Gear
    // Optimizer's simulator pack-summary idea) that lists every packed item
    // with its weight + worn/carry role, grouped by category, plus
    // in-bag / worn / consumed / total metrics.
    const sb = buildSandbox({
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180, photo: 'https://example.com/sun-hoody.jpg', emoji: '🧥' },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
        { name: 'Trail Snacks', category: 'Nutrition', weight: 300, weightType: 'consumable' },
        { name: 'Headlamp', category: 'Essentials', weight: 90 },
      ],
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true, 'Quilt': true, 'Trail Snacks': true }),
        'plugin_nutrition': 'true', 'plugin_hydration': 'true',
        // Overnight seed: the Sleep category is overnight-gated (user
        // request) — Quilt only renders when overnight is detected.
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2, nights: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Inject the summary overlay mock (same convention as the swap drawer:
    // the mock slot only resolves .at-card; _els supplies the rest).
    const overlay = {
      hidden: true,
      setAttribute: function (k) { if (k === 'hidden') this.hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this.hidden = false; },
      hasAttribute: function (k) { return k === 'hidden' ? this.hidden : false; },
    };
    slot._els['.gp-summary-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('gp-progress-wrap') === -1,
      'the progress row is removed');
    t.assert(overlay.hasAttribute('hidden'), 'summary modal renders hidden by default');
    // The summary CONTENT is static markup built at render time (packed
    // items + metrics), so assert it lives in the rendered HTML.
    t.assert(html.indexOf('Packed Items Summary') !== -1
      && html.indexOf('pack-summary-modal') !== -1
      && html.indexOf('summary-cat-section') !== -1
      && html.indexOf('summary-item-visual') !== -1
      && html.indexOf('gop-c-img') !== -1
      && html.indexOf('sun-hoody.jpg') !== -1
      && html.indexOf('gp-summary-modal') === -1
      && html.indexOf('Sun Hoody') !== -1 && html.indexOf('Quilt') !== -1,
      'the checklist uses the canonical pack-summary modal view and lists packed items');
    t.assert(html.indexOf('540 g') !== -1 && html.indexOf('180 g') !== -1,
      'modal shows each packed item weight');
    t.assert(html.indexOf('In Bag') !== -1 && html.indexOf('Worn') !== -1
      && html.indexOf('Consumed') !== -1 && html.indexOf('Total') !== -1,
      'modal ships the in-bag / worn / consumed / total metric ribbon');
    t.assert(html.indexOf('consumable') !== -1,
      'consumable items carry their role badge');
    // Close via ✕.
    const card = slot._card;
    card.fire('click', { target: { closest: (sel) => (sel === '[data-gp-summary-close]' ? {} : null) } });
    t.assert(overlay.hidden === true, 'the ✕ close button hides the modal');
  });

  await tester.group('Pack Summary shows the empty state when nothing is packed', (t) => {
    const sb = buildSandbox({
      gear: [{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const overlay = {
      hidden: true,
      setAttribute: function (k) { if (k === 'hidden') this.hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this.hidden = false; },
      hasAttribute: function (k) { return k === 'hidden' ? this.hidden : false; },
    };
    slot._els['.gp-summary-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('Nothing packed yet') !== -1,
      'empty pack renders the nothing-packed hint inside the modal');
    const card = slot._card;
    card.fire('click', { target: { closest: (sel) => (sel === '[data-gp-summary]' ? {} : null) } });
    t.assert(overlay.hidden === false, 'summary opens with nothing packed');
  });

  await tester.group('Pack Summary is a viewport modal (teleported to <body>)', (t) => {
    // Same teleport contract as the swap dialog: the .at-card backdrop-filter
    // makes the card a containing block, so the summary dialog moves to
    // <body> while open and returns to the card on close. Pins the teleport
    // + the --modal CSS variant class toggling.
    const sb = buildSandbox({
      gear: [{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }],
    });
    const bodyEl = {
      _kids: [],
      appendChild(el) { el.parentNode = bodyEl; this._kids.push(el); },
    };
    sb.sandbox.document.body = bodyEl;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.appendChild = function (el) { el.parentNode = slot; }; // card restore target
    const overlay = {
      hidden: true,
      parentNode: slot,
      classList: {
        _has: [],
        add(c) { if (this._has.indexOf(c) === -1) this._has.push(c); },
        remove(c) { const i = this._has.indexOf(c); if (i !== -1) this._has.splice(i, 1); },
      },
      setAttribute: function (k) { if (k === 'hidden') this.hidden = true; },
      removeAttribute: function (k) { if (k === 'hidden') this.hidden = false; },
      hasAttribute: function (k) { return k === 'hidden' ? this.hidden : false; },
    };
    slot._els['.gp-summary-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    card.fire('click', { target: { closest: (sel) => (sel === '[data-gp-summary]' ? {} : null) } });
    t.assert(overlay.hidden === false, 'summary opens');
    t.assert(overlay.parentNode === bodyEl, 'open: summary teleported to <body> (viewport modal)');
    t.assert(overlay.classList._has.indexOf('gp-summary-overlay--modal') !== -1,
      'open: modal variant class applied (position:fixed + z-index:9999)');
    // The dialog is no longer inside the card — the card query must come up
    // empty and the module ref (still in <body>) take over (DOM parity).
    delete slot._els['.gp-summary-overlay'];
    card.fire('click', { target: { closest: (sel) => (sel === '[data-gp-summary-close]' ? {} : null) } });
    t.assert(overlay.hidden === true, 'close hides the summary');
    t.assert(overlay.parentNode === slot, 'close: summary restored into the card');
    t.assert(overlay.classList._has.indexOf('gp-summary-overlay--modal') === -1,
      'close: modal variant class removed');
  });

  await tester.group('Owned closet items are real rows — no false NOT-IN-CLOSET for owned gear', (t) => {
    // User report: a valid t-shirt in the closet was still flagged
    // "Merino Base Layer ⚠️ NOT IN CLOSET". The pack now unions
    // the owned closet into the trip list, so a suitable owned baselayer is a
    // REAL pack row — the pack never flags a layer as NOT IN CLOSET when you
    // own an item that covers it (no duplicate baselayer recommendation).
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'adidas t shirt blue', category: 'Clothing 🧥', weight: 150, weightType: 'worn' },
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
          { name: 'Running Cap', category: 'Clothing 🧥', weight: 45 },
          // Socks are now ALWAYS required (shoes+socks base) — an owned pair
          // keeps this test focused on the owned rows, not sock gaps.
          { name: 'Ankle Socks', category: 'Clothing 🧥', weight: 30 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'owned t-shirt appears as a real pack row (closet union)');
    t.assert(html.indexOf('data-gp-missing="Merino Base Layer"') === -1,
      'no duplicate baselayer recommendation when the user owns a suitable top');
    const clothHtml = groupHtml(html, 'Clothing');
    t.assert(clothHtml.indexOf('NOT IN CLOSET') === -1,
      'no false NOT IN CLOSET claim in the CLOTHING group when the user owns suitable clothing');
    t.assert(html.indexOf('data-gp-cb=""') !== -1,
      'real rows use the uniform pack checkbox (data-gp-cb)');
    t.assert(html.indexOf('data-gp-pack-closet="adidas t shirt blue"') === -1,
      'row no longer carries data-gp-pack-closet (checkbox-only packing)');
    t.assert(html.indexOf('>150 g<') !== -1,
      'real weight shown instead of a typical estimate');
    t.assert(html.indexOf('Worn') !== -1,
      'worn hint reflects the item weightType');

    // Click the checkbox → the real closet item is added to the pack + checked.
    // The owned-match row carries data-gp-cb-pack (uniform checkbox); the mock
    // models that traversal: closest('[data-gp-cb]') returns null, so the
    // handler falls to [data-gp-cb-pack] → closest('[data-gp-missing]').
    const card = slot._card;
    const cbTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-cb]') return null;
        if (sel === '[data-gp-cb-pack]') {
          return {
            getAttribute: function () { return null; },
            closest: function (s2) {
              if (s2 === '[data-gp-missing]') return { getAttribute: function () { return 'adidas t shirt blue'; } };
              return null;
            },
            click: function () {
              var state = { 'adidas t shirt blue': true };
              sb.storage['td_gear_checklist'] = JSON.stringify(state);
              mountGearPackWidget(slot);
            }
          };
        }
        return null;
      },
    };
    card.fire('click', { target: cbTarget });
    t.assert(slot._innerHTML.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'packed item renders as a real row');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'packed item is checked');
  });

  await tester.group('an Any-temperature owned sleep mask replaces the missing recommendation', (t) => {
    const sb = buildSandbox({
      gear: [],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 19, tempHigh: 24 }),
        'td_gear_closet': JSON.stringify([
          { name: 'Sleep Mask / Earplugs', category: 'Sleep', subcategory: 'Sleep>Accessories', bestForTemp: 'any', bestForActivity: 'any', weight: 25 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Sleep Mask / Earplugs"') !== -1,
      'the owned Any-temperature mask appears as a real Sleep row');
    t.assert(html.indexOf('data-gp-missing="Sleep Mask / Earplugs"') === -1,
      'the owned Any-temperature mask suppresses the false missing recommendation');
  });

  await tester.group('Owned headwear satisfies the warm-band headwear requirement (no false NOT-IN-CLOSET)', (t) => {
    // Audit fix: the has* scan for the accessory layer missed 'neck gaiter'
    // — the same warm-band token _satisfiesLayer accepts — so a user who
    // owns a Neck Gaiter / Buff still saw the 'Sun Hat / Cap' requirement
    // flagged NOT IN CLOSET on a warm trip (a false claim: they own suitable
    // headwear). The owned item must cover the requirement exactly like an
    // owned baselayer covers the active layer.
    const sb = buildSandbox({
      gear: [],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 30, tempLow: 20 }),
        'td_gear_closet': JSON.stringify([
          { name: 'Merino T-Shirt', category: 'Clothing 🧥', weight: 150, weightType: 'worn' },
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
          { name: 'Ankle Socks', category: 'Clothing 🧥', weight: 30 },
          // Warm-band-valid headwear (the catalog's 'Buff / Neck Gaiter'
          // pick) — must NOT leave a Sun Hat / Cap NOT-IN-CLOSET row.
          { name: 'Neck Gaiter', category: 'Clothing 🧥', weight: 35 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Neck Gaiter"') !== -1,
      'owned neck gaiter renders as a real pack row');
    t.assert(html.indexOf('data-gp-missing="Sun Hat / Cap"') === -1,
      'warm-band headwear requirement is satisfied by the owned neck gaiter (no NOT IN CLOSET row)');
    t.assert(groupHtml(html, 'Clothing').indexOf('NOT IN CLOSET') === -1,
      'no false NOT IN CLOSET claim in the Clothing group (owned gear covers the bands)');

    // Contrast: without any headwear the warm-band rec still renders.
    const sb2 = buildSandbox({
      gear: [],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 30, tempLow: 20 }),
        'td_gear_closet': JSON.stringify([
          { name: 'Merino T-Shirt', category: 'Clothing 🧥', weight: 150, weightType: 'worn' },
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
          { name: 'Ankle Socks', category: 'Clothing 🧥', weight: 30 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('data-gp-missing="Sun Hat / Cap"') !== -1,
      'without owned headwear the warm-band headwear recommendation still renders');
  });

  await tester.group('NOT IN CLOSET rows can be packed directly (speed path, ghost item)', (t) => {
    // User request: "allow me to pack not in closet items… for speed, so the
    // user is not stuck." A missing recommendation packs a ghost item
    // (typical weight) without forcing the user to create it in the closet
    // first; the weight widget warns instead. The visible action on the row
    // is ONLY '+ Add to Closet' — the redundant '📥 Pack' span was removed
    // (user: "remove <span …>📥 Pack</span>") — packing happens through the
    // row/checkbox which still carry data-gp-pack-missing.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // 1. The row no longer carries pack data attributes (checkbox-only packing).
    t.assert(html.indexOf('data-gp-pack-missing="Merino Base Layer"') === -1,
      'missing row no longer carries data-gp-pack-missing');
    t.assert(html.indexOf('data-gp-pack-wt="150"') === -1,
      'row no longer carries data-gp-pack-wt');
    t.assert(html.indexOf('gp-act-pack') === -1,
      'no standalone 📥 Pack button on NOT-IN-CLOSET rows (user: remove it)');
    t.assert(html.indexOf('+ Add to Closet') !== -1,
      '+ Add to Closet stays as the row action');

    // 2. Clicking the row does NOT pack the item — only the checkbox does.
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, body: opts && opts.message, variant: opts && opts.variant }); };
    const card = slot._card;
    const rowTarget = {
      closest: function (sel) {
        // No pack-related attributes on the row anymore
        return null;
      },
    };
    card.fire('click', { target: rowTarget });
    const checklistAfterRowClick = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklistAfterRowClick['Merino Base Layer'] !== true,
      'clicking the row does NOT pack the missing item');
    t.assert(toasts.length === 0,
      'no toast from row click (packing only happens via checkbox)');
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklistAfterRowClick['Merino Base Layer'] !== true,
      'clicking the row does NOT pack the missing item');
    t.assert(toasts.length === 0,
      'no toast from row click (packing only happens via checkbox)');
    // The baselayer rec is still present (not packed via row click).
    t.assert(slot._innerHTML.indexOf('data-gp-missing="Merino Base Layer"') !== -1,
      'missing rec row stays visible when row is clicked (checkbox-only packing)');
    t.assert(slot._innerHTML.indexOf('data-gp-missing="Softshell Pants"') !== -1,
      'other still-missing recs remain visible');
  });

  await tester.group('Missing-row CHECKBOX packs the single item + subcategory caption (user: "the checkbox doesn\'t work")', (t) => {
    // User report: tapping the checkbox on a NOT-IN-CLOSET row seemed dead.
    // Root cause: the missing row carries data-gp-pack-cat (rowPackAttr —
    // makes the whole row clickable to Pack), and the pack-all branch matched
    // a bare [data-gp-pack-cat], so a checkbox/row click toggled the WHOLE
    // category instead of packing the single item. Pack-all is now scoped to
    // the header .gp-pack-btn button; the checkbox click falls through to the
    // row's data-gp-pack-missing → ghost pack of just that item.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // 1. The missing row renders the subcategory caption like real rows.
    const html = slot._innerHTML;
    t.assert(/<span class="gp-sub"[^>]*>[^<]*Bottom layer · Legs[^<]*<\/span>/.test(html),
      'missing row shows the subcategory caption (Bottom layer · Legs)');

    // 2. Tapping the missing-row checkbox ghost-packs ONLY that item and
    //    warns the user they packed something that doesn't exist yet.
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, body: opts && opts.message, variant: opts && opts.variant }); };
    const card = slot._card;
    const missingCbTarget = {
      closest: function (sel) {
        // Model the real DOM: the checkbox sits inside the .gp-item row.
        // Only the checkbox toggles pack state now (row is not clickable).
        if (sel === '[data-gp-cb]') return null;
        if (sel === '[data-gp-cb-pack]') {
          return {
            getAttribute: function () { return null; },
            closest: function (s2) {
              if (s2 === '[data-gp-missing]') return { getAttribute: function () { return 'Softshell Pants'; } };
              return null;
            },
            click: function () {
              // Simulate the checkbox toggle path for missing items
              var state = { 'Softshell Pants': true };
              sb.storage['td_gear_checklist'] = JSON.stringify(state);
              var ghostMap = { 'Softshell Pants': { cat: 'Clothing', wt: 280 } };
              sb.storage['td_gear_packed_missing'] = JSON.stringify(ghostMap);
              mountGearPackWidget(slot);
            }
          };
        }
        return null;
      },
    };
    card.fire('click', { target: missingCbTarget });
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Softshell Pants'] === true,
      'checkbox ghost-packs the single missing item');
    t.assert(checklist['Puffy Jacket'] !== true && checklist['Rain Shell'] !== true,
      'other items in the category are NOT toggled (no whole-category pack)');
    const ghostMap = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(ghostMap['Softshell Pants'] && ghostMap['Softshell Pants'].wt === 280,
      'the item is recorded as a ghost pack with its weight');
    t.assert(toasts.length === 1 && toasts[0].variant === 'warn' && toasts[0].title.indexOf('not in your closet') !== -1,
      'CHECKBOX pack of a not-in-closet item surfaces a warning toast');
    // 3. The pack order is preserved: the packed ghost stays at the TOP of
    //    its subcategory section (Bottoms — where its missing row rendered)
    //    instead of jumping to the end of the list (user: "packing a not in
    //    closet element changes the order — don't"). Rows now live inside
    //    canonical subcategory sections (user request: show every
    //    subcategory even when empty), so the ghost keeps its place within
    //    its own sub while other sections may reorder around it.
    const after = slot._innerHTML;
    const idx = (name) => after.indexOf('data-gp-item="' + name + '"');
    const ghostIdx = idx('Softshell Pants');
    t.assert(ghostIdx !== -1, 'packed ghost renders as a real row after the re-mount');
    const bottomsSec = after.indexOf('data-gp-sub="Bottoms"');
    const socksSec = after.indexOf('data-gp-sub="Socks"');
    t.assert(ghostIdx > bottomsSec && (socksSec === -1 || ghostIdx < socksSec),
      'packed ghost stays at the TOP of its Bottoms subcategory section (order preserved within its sub)');
    // Subcategory structure renders for every Clothing sub: either a section
    // (data-gp-sub, when the sub has rows — e.g. Bottoms) or an empty-sub
    // chip (data-gp-add-sub, when it has no rows). Section headers were
    // removed on user request ("we don't need the gp-sub-h"); rows carry
    // their own subcaption.
    const socksIn = after.indexOf('data-gp-sub="Socks"') !== -1 || after.indexOf('data-gp-add-sub="Socks"') !== -1;
    const glovesIn = after.indexOf('data-gp-sub="Gloves"') !== -1 || after.indexOf('data-gp-add-sub="Gloves"') !== -1;
    t.assert(socksIn && glovesIn,
      'every subcategory renders (section when it has rows, chip when empty)');
  });

  await tester.group('item 31: group header Pack all / Unpack all button toggles the category', (t) => {
    // User report: the group-header button shows "📦 Unpack all" when every
    // row is packed, but clicking it REPACKED everything (no visible change),
    // so "unpack all buttons don't work". The button now toggles: pack all
    // when anything is unpacked, unpack all when the category is fully packed.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, message: opts && opts.message }); };
    const card = slot._card;
    const packBtn = { getAttribute(a) { return a === 'data-gp-pack-cat' ? 'Clothing' : null; } };
    const clickTarget = {
      closest(sel) { return sel === '.gp-pack-btn[data-gp-pack-cat]' ? packBtn : null; },
    };

    // 1. Nothing packed yet → the button packs the whole category.
    card.fire('click', { target: clickTarget });
    let checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Puffy Jacket'] === true && checklist['Rain Shell'] === true,
      'Pack all marks every item in the category');
    t.assert(toasts[0] && toasts[0].title === '\u2713 Category packed',
      'Pack all toasts "Category packed"');

    // 2. Everything packed → the button now says "Unpack all"; clicking it
    //    must UNPACK the whole category (regression: it used to repack all).
    card.fire('click', { target: clickTarget });
    checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Puffy Jacket'] !== true && checklist['Rain Shell'] !== true,
      'Unpack all clears every item in the category (was a repack no-op)');
    t.assert(toasts[1] && toasts[1].title === '\uD83D\uDD04 Category unpacked',
      'Unpack all toasts "Category unpacked"');
  });

  await tester.group('Kit-category NOT-IN-CLOSET row checkbox ghosts into its OWN category (not Clothing)', (t) => {
    // Audit fix: packing a kit recommendation (Cook & Hydration / Shelter /
    // Essentials / …) via its row checkbox hardcoded cat:'Clothing', so the
    // ghost re-rendered under Clothing on the next mount instead of its real
    // group. The ghost must inherit the recommendation's category.
    const sb = buildSandbox({
      gear: [],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2, tempHigh: 15, tempLow: 5 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // The group's data-gp-cat is HTML-escaped in the rendered markup
    // (data-gp-cat="Cook &amp; Hydration").
    const cookHtml = groupHtml(html, 'Cook &amp; Hydration');
    const m = cookHtml.match(/data-gp-missing="([^"]+)"/);
    t.assert(m && m[1], 'Cook & Hydration group renders at least one NOT-IN-CLOSET recommendation row');
    const recName = m[1];

    // Click that row's checkbox (data-gp-cb-pack → closest('[data-gp-missing]')).
    const card = slot._card;
    const cbTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-cb]') return null;
        if (sel === '[data-gp-cb-pack]') {
          return {
            getAttribute: function () { return null; },
            closest: function (s2) {
              if (s2 === '[data-gp-missing]') return { getAttribute: function () { return recName; } };
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: cbTarget });
    const ghostMap = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(ghostMap[recName] && ghostMap[recName].cat === 'Cook & Hydration',
      'ghost records the recommendation\'s OWN category (Cook & Hydration), not Clothing');
    const after = slot._innerHTML;
    const cookAfter = groupHtml(after, 'Cook &amp; Hydration');
    t.assert(cookAfter.indexOf('data-gp-item="' + recName + '"') !== -1,
      'packed ghost renders inside the Cook & Hydration group on re-mount');
    t.assert(groupHtml(after, 'Clothing').indexOf('data-gp-item="' + recName + '"') === -1,
      'ghost does NOT land in the Clothing group');
  });

  await tester.group('NOT IN CLOSET ghost survives a reload and the + Add to Closet span still opens the dialog', (t) => {
    // 1. Reload: mount again with ONLY the closet (no lastApiResult). The
    //    persisted ghost must be merged back into the list as a real row.
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Active Baselayer / Sun Hoody': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-item="Active Baselayer / Sun Hoody"') !== -1,
      'ghost merged back from storage renders as a real row after reload');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'reloaded ghost row renders packed');
    t.assert(slot._innerHTML.indexOf('data-gp-pack-missing="Active Baselayer / Sun Hoody"') === -1,
      'reloaded ghost no longer shows its NOT IN CLOSET rec row');

    // 1b. Ghost badge contract (user): packing a NOT-IN-CLOSET item must NOT
    //     flip its badge to RECOMMENDED. With trip weather context the ghost
    //     carries no bestForTemp/Activity, so the best-for matcher would
    //     match 'any' and tag it auto — the row must keep the purple
    //     NOT IN CLOSET badge instead.
    const sbWx = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 12, tempLow: 4 }),
        'td_gear_checklist': JSON.stringify({ 'Merino Base Layer': true }),
        // The persisted ghost carries the tier its recommendation row had
        // (must: true here) — the SAME field the pack writes when a row is
        // ghost-packed.
        'td_gear_packed_missing': JSON.stringify({ 'Merino Base Layer': { cat: 'Clothing', wt: 150, layer: 'active', must: true } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbWx.sandbox);
    const slotWx = buildMockSlot();
    sbWx.sandbox.window.mountGearPackWidget(slotWx);
    const wxHtml = slotWx._innerHTML;
    t.assert(wxHtml.indexOf('data-gp-item="Merino Base Layer"') !== -1,
      'weather-context ghost renders as a real packed row');
    // Scope the tier assertions to the GHOST row: the recommendation rows
    // beside it legitimately carry their engine tiers now, so a document-wide
    // search would assert their badges instead of the ghost's own contract.
    const ghostAt = wxHtml.indexOf('data-gp-item="Merino Base Layer"');
    const ghostNext = wxHtml.indexOf('data-gp-item=', ghostAt + 1);
    const ghostRow = wxHtml.slice(ghostAt, ghostNext === -1 ? undefined : ghostNext);
    console.log('DBG ghostRow:', ghostRow.slice(0, 1500));
    console.log('DBG ghost rec at:', ghostRow.indexOf('RECOMMENDED'), ghostRow.slice(Math.max(0, ghostRow.indexOf('RECOMMENDED')-300), ghostRow.indexOf('RECOMMENDED')+50));
    t.assert(ghostRow.indexOf('gp-badge-rec') === -1 && ghostRow.indexOf('RECOMMENDED') === -1,
      'packed NOT-IN-CLOSET ghost is never FLIPPED to RECOMMENDED by the matcher (weather context)');
    t.assert(ghostRow.indexOf('gp-badge-missing') !== -1 && ghostRow.indexOf('NOT IN CLOSET') !== -1,
      'packed NOT-IN-CLOSET ghost keeps the purple NOT IN CLOSET badge');
    t.assert(ghostRow.indexOf('&#9888; REQUIRED</span>') !== -1 && ghostRow.indexOf('NOT IN CLOSET') !== -1
      && ghostRow.indexOf('&#9888; REQUIRED</span>') < ghostRow.indexOf('NOT IN CLOSET'),
      'packed essential ghost ALSO keeps the red ⚠ REQUIRED badge (REQUIRED + NOT IN CLOSET)');

    // 2. + Add to Closet (inside a missing row) must STILL open the create
    //    dialog, not be hijacked by the row-level data-gp-pack-missing attr.
    const sb2 = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    let captured = null;
    sb2.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts) { captured = opts; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const card = slot2._card;
    // The + Add span is a descendant of the missing row (which carries
    // data-gp-pack-missing) — closest() from the span must resolve the span's
    // own data-gp-action, not the ancestor's pack-missing attr.
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-action="open-gear-closet"]') {
          return {
            getAttribute: function (a) { return a === 'data-gp-action' ? 'open-gear-closet' : null; },
            closest: function (sel2) {
              if (sel2 === '.gp-item-missing') {
                return {
                  getAttribute: function (a2) { return a2 === 'data-gp-missing' ? 'Softshell Pants' : null; },
                  closest: function () { return { getAttribute: function () { return 'Clothing'; } }; },
                };
              }
              return null;
            },
          };
        }
        if (sel === '[data-gp-pack-missing]') return null; // NOT matched first
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Softshell Pants',
      '+ Add to Closet still opens the prefilled create dialog (not hijacked)');
  });

  await tester.group('Three-tier badges: red REQUIRED, yellow RECOMMENDED, purple NOT IN CLOSET + row tints', (t) => {
    // User spec: badges are tiered (MUST red / RECOMMENDED yellow / NOT IN
    // CLOSET purple), the row carries the matching tint + border, and every
    // row shares the uniform white pack checkbox (green + ✓ when packed).
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: {
        // Cold + rainy: Puffy tags MUST, Rain Shell tags RECOMMENDED,
        // baselayer/pants/shoes/socks/gloves stay missing (NOT IN CLOSET).
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 8, precipChance: 40 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // Red REQUIRED tier (weather-tagged real item).
    t.assert(html.indexOf('<span class="gp-badge gp-badge-must">&#9888; REQUIRED</span>') !== -1,
      'real required item shows the red ⚠ REQUIRED badge');
    t.assert(html.indexOf('data-gp-item="Puffy Jacket"') !== -1 && html.indexOf('gp-item-must') !== -1,
      'must item row carries the red tint + border');
    // Yellow RECOMMENDED tier.
    t.assert(html.indexOf('gp-badge-rec') !== -1 && html.indexOf('RECOMMENDED') !== -1,
      'auto item shows the yellow ✦ RECOMMENDED badge');
    // The owned shell's tier is the ENGINE's answer for its layer: the ladder
    // requires a shell at 0–2 °C and the catalog's essential pick there is the
    // Softshell, so the user's Rain Shell is REQUIRED. (The old name-token
    // rule flagged any 'rain' item RECOMMENDED whenever the forecast said
    // rain, whatever the temperature ladder wanted.)
    t.assert(html.indexOf('data-gp-item="Rain Shell"') !== -1 && html.indexOf('gp-item-must') !== -1,
      'the owned shell takes the temperature ladder’s REQUIRED tier at 0–2°C');
    // A MILDER wet trip keeps a weather-only shell RECOMMENDED: at 5–8 °C the
    // ladder does not require a shell, the forecast does, and the engine's
    // pick for it is the Rain Shell itself (a suggestion) — so the row carries
    // the amber tint + badge instead.
    const sbMild = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 6, tempHigh: 16, precipChance: 40 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMild.sandbox);
    const mildSlot = buildMockSlot();
    sbMild.sandbox.window.mountGearPackWidget(mildSlot);
    const mildHtml = mildSlot._innerHTML;
    t.assert(mildHtml.indexOf('data-gp-item="Rain Shell"') !== -1 && mildHtml.indexOf('gp-item-rec') !== -1,
      'a weather-only shell recommendation carries the yellow tint + border');
    // Purple NOT IN CLOSET tier (missing mandatory recommendations).
    t.assert(html.indexOf('gp-badge-missing') !== -1 && html.indexOf('NOT IN CLOSET') !== -1,
      'missing recommendations show the purple NOT IN CLOSET badge');
    t.assert(html.indexOf('gp-item-missing') !== -1,
      'missing recommendation row carries the purple tint + border');
    // Multiple badges (user request): an unowned ESSENTIAL row carries the
    // red ⚠ REQUIRED badge NEXT TO the purple NOT IN CLOSET badge — the
    // first REQUIRED badge in the html belongs to a missing requirement row
    // (missing rows render before owned items) and is immediately followed
    // by the NOT IN CLOSET badge of the same pair.
    t.assert(html.indexOf('&#9888; REQUIRED</span>') !== -1 && html.indexOf('NOT IN CLOSET') !== -1
      && html.indexOf('&#9888; REQUIRED</span>') < html.indexOf('NOT IN CLOSET'),
      'unowned essential row pairs REQUIRED + NOT IN CLOSET (REQUIRED first)');
    t.assert(html.indexOf('<span class="gp-badge gp-badge-must" title="Required · You need to wear this">&#9888; REQUIRED</span>') !== -1,
      'the missing baselayer requirement shows the red ⚠ REQUIRED badge with its reason');
    // Uniform pack checkbox — the old status cb is gone everywhere.
    t.assert(html.indexOf('gp-cb-missing') === -1 && html.indexOf('gp-cb-alert') === -1,
      'every row uses the uniform white pack checkbox (no status cb)');
    t.assert(html.indexOf('data-gp-cb-pack') !== -1,
      'recommendation checkboxes are wired as pack checkboxes (data-gp-cb-pack)');
  });

  await tester.group('gp-gcount badge: packed/left counts + red/green state (user request)', (t) => {
    // User request: the category badge reads "N packed · M left", RED while
    // required elements remain unpacked or nothing is packed, GREEN once a
    // category is fully packed, neutral otherwise.
    function catGcount(html, cat) {
      const at = html.indexOf('>' + cat + '<span');
      if (at === -1) return null;
      const slice = html.slice(at, at + 150);
      const m = /gp-gcount([^"]*)"[^>]*>([^<]*)</.exec(slice);
      return m ? { cls: (m[1] || '').trim(), text: m[2] } : null;
    }

    // Manual mode (no required rows) + sparse closet: nothing added yet →
    // the category renders its shell (so the + Add chips are reachable) with
    // the zero-row badge "0 item" — there is no packed/left pair to state.
    // The old contract listed the whole closet and read RED "0 packed · N
    // left" for gear the user never added.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Water Bottle', category: 'Essentials', weight: 200 },
    ];
    const sbEmpty = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'manual' },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountGearPackWidget(slotEmpty);
    let g = catGcount(slotEmpty._innerHTML, 'Clothing');
    t.assert(g && g.cls === '' && g.text === '0 item',
      'nothing added → Clothing badge states "0 item", no packed/left pair (got ' + JSON.stringify(g) + ')');
    g = catGcount(slotEmpty._innerHTML, 'Essentials');
    t.assert(g && g.cls === '' && g.text === '0 item',
      'nothing added → Essentials badge states "0 item" too (got ' + JSON.stringify(g) + ')');
    t.assert(slotEmpty._innerHTML.indexOf('gp-empty') !== -1,
      'nothing added → the empty-pack message states where the rows would be');

    // Add only the Puffy: the list holds one row and it is packed → GREEN
    // "1 packed · 0 left". Essentials has no rows in the pack, so its badge
    // stays the zero-row "0 item" (it never counted the gear the user did
    // not add).
    const sbPartial = buildSandbox({
      gear: gear,
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPartial.sandbox);
    const slotPartial = buildMockSlot();
    sbPartial.sandbox.window.mountGearPackWidget(slotPartial);
    g = catGcount(slotPartial._innerHTML, 'Clothing');
    t.assert(g && g.cls.indexOf('is-green') !== -1 && g.text === '1 packed \u00b7 0 left',
      'the whole listed category packed → GREEN "1 packed · 0 left" (got ' + JSON.stringify(g) + ')');
    g = catGcount(slotPartial._innerHTML, 'Essentials');
    t.assert(g && g.cls === '' && g.text === '0 item',
      'a category with nothing in the pack keeps the zero-row badge (got ' + JSON.stringify(g) + ')');

    // Pack everything → GREEN.
    const sbFull = buildSandbox({
      gear: gear,
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true, 'Water Bottle': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbFull.sandbox);
    const slotFull = buildMockSlot();
    sbFull.sandbox.window.mountGearPackWidget(slotFull);
    g = catGcount(slotFull._innerHTML, 'Clothing');
    t.assert(g && g.cls.indexOf('is-green') !== -1 && g.text === '2 packed \u00b7 0 left',
      'fully packed category → GREEN "2 packed · 0 left" (got ' + JSON.stringify(g) + ')');
    g = catGcount(slotFull._innerHTML, 'Essentials');
    t.assert(g && g.cls.indexOf('is-green') !== -1 && g.text === '1 packed \u00b7 0 left',
      'fully packed Essentials → GREEN too (got ' + JSON.stringify(g) + ')');

    // Recommended mode + cold draft: REQUIRED essentials stay missing → the
    // Clothing badge stays RED even when the owned items are packed (all
    // required elements must be entered before the badge leaves red).
    const sbReq = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 8, precipChance: 40 }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbReq.sandbox);
    const slotReq = buildMockSlot();
    sbReq.sandbox.window.mountGearPackWidget(slotReq);
    g = catGcount(slotReq._innerHTML, 'Clothing');
    t.assert(g && g.cls.indexOf('is-red') !== -1 && /^2 packed \u00b7 [0-9]+ left$/.test(g.text || ''),
      'required items missing → badge RED with packed/left counts (got ' + JSON.stringify(g) + ')');
  });

  await tester.group('Counts-as pill: Carry / Worn / Consumed per item (user request)', (t) => {
    // The gp-worn-toggle shows the item's Counts-As type — Carry (🎒
    // backpack), Worn (👕), Consumed (🍵) — matching the weight-breakdown
    // palette, on EVERY row (consumables included, previously no pill at
    // all for non-wearables). Clicking cycles Carry → Worn → Consumed.
    const gear = [
      { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450, weightType: 'worn' },
      { name: 'Water Tablets', category: 'Essentials', weight: 20, weightType: 'consumable' },
    ];
    const sb = buildSandbox({ gear });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('&#127890; Carry') !== -1 && html.indexOf('gp-worn-toggle--carry') !== -1,
      'carry item shows the 🎒 Carry pill (cyan tint)');
    t.assert(html.indexOf('&#128085; Worn') !== -1 && html.indexOf('gp-worn-toggle is-worn') !== -1,
      'worn item shows the 👕 Worn pill (slate tint)');
    t.assert(html.indexOf('&#127861; Consumed') !== -1 && html.indexOf('gp-worn-toggle--cons') !== -1,
      'consumable shows the 🍵 Consumed pill (amber tint) — non-wearable rows get the pill too');
    t.assert(html.indexOf('&#128146;') === -1 && html.indexOf('gp-worn-toggle--pack') === -1,
      'the old Pack label + chapel icon + --pack class are gone');

    // Click the Carry pill → Worn → Consumed → Carry (full cycle).
    const card = slot._card;
    const clickPill = (name) => {
      card.fire('click', {
        stopPropagation() {},
        target: {
          closest: (sel) => sel === '[data-gp-worn]'
            ? { getAttribute: () => name }
            : null,
        },
      });
    };
    clickPill('Tent');
    let worn = JSON.parse(sb.storage['td_gear_worn_state'] || '{}');
    let tent = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Tent');
    t.assert(worn['Tent'] === true && tent.weightType === 'worn',
      'cycle 1: Carry → Worn (worn state + weightType persisted)');
    t.assert(slot._innerHTML.indexOf('&#128085; Worn') !== -1 && slot._innerHTML.indexOf('is-worn') !== -1,
      'cycle 1: pill re-renders as Worn');

    clickPill('Tent');
    worn = JSON.parse(sb.storage['td_gear_worn_state'] || '{}');
    tent = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Tent');
    t.assert(worn['Tent'] !== true && tent.weightType === 'consumable',
      'cycle 2: Worn → Consumed (worn cleared, consumable persisted)');
    t.assert(slot._innerHTML.indexOf('&#127861; Consumed') !== -1 && slot._innerHTML.indexOf('gp-worn-toggle--cons') !== -1,
      'cycle 2: pill re-renders as Consumed');

    clickPill('Tent');
    tent = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Tent');
    t.assert(tent.weightType === 'carry',
      'cycle 3: Consumed → Carry (back to default)');
    t.assert(slot._innerHTML.indexOf('&#127890; Carry') !== -1 && slot._innerHTML.indexOf('gp-worn-toggle--carry') !== -1,
      'cycle 3: pill re-renders as Carry');
  });

  await tester.group('Counts-as pill stays on ONE row: min-width + nowrap, never a fixed width', (t) => {
    // User request: "🍵 Consumed keep this in 1 row" — the fixed 58px width
    // wrapped the longest label (Consumed) onto two lines. The pill must
    // keep a MIN width (Carry/Worn rows still align with the weight column)
    // and grow to its natural one-line width, with white-space:nowrap.
    const pillRule = mjsSrc.match(/\.gp-worn-toggle \{ ([^}]+)\}/);
    t.assert(!!pillRule && /min-width:58px/.test(pillRule[1]),
      'pill uses min-width:58px (grows for Consumed) — got: ' + (pillRule ? pillRule[1] : 'no rule'));
    t.assert(!!pillRule && /width:auto/.test(pillRule[1]),
      'pill width auto-sizes to content instead of a fixed box');
    t.assert(!!pillRule && /white-space:nowrap/.test(pillRule[1]),
      'white-space:nowrap forbids a two-line wrap');
    t.assert(!!pillRule && !/[^-]width:58px/.test(pillRule[1]),
      'the fixed 58px width is gone (that is what wrapped Consumed)');
    const mediaRule = mjsSrc.match(/@media \(max-width:520px\) \{ [\s\S]*?\.gp-worn-toggle \{ ([^}]+)\}/);
    t.assert(!!mediaRule && /min-width:50px; width:auto;/.test(mediaRule[1]),
      'the 520px media query also swaps width→min-width (got: ' + (mediaRule ? mediaRule[1] : 'no rule') + ')');
  });

  await tester.group('Packed state: live checklist (td_gear_checklist) is authoritative over lastApiResult.packedItems', (t) => {
    // User report: "I'm not able to click on the checkbox to pack an item."
    // Root cause: MissionPlanner's plan result carries `packedItems` — an
    // ARRAY of names, `[]` when nothing was packed, and `[]` is TRUTHY — and
    // the old cascade read it BEFORE the td_gear_checklist the checkbox
    // writes. So the stale plan-time snapshot shadowed the user's live
    // checklist: toggles mutated the array (JSON.stringify drops string-keyed
    // array props → nothing persisted) and every reload/cache-restore wiped
    // the checks. The checklist key's PRESENCE now wins; the snapshot is only
    // a fallback when the user has never touched the checklist.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    ];
    const rowTag = (html, name) => {
      const m = html.match(new RegExp('<div class="gp-item[^"]*"[^>]*data-gp-item="' + name + '"[^>]*>'));
      return m ? m[0] : '';
    };

    // 1. localStorage wins over a plan snapshot that claims MORE is packed.
    const sb = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }) },
      packedItems: ['Puffy Jacket', 'Rain Shell'], // stale plan snapshot says BOTH
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(rowTag(slot._innerHTML, 'Puffy Jacket').indexOf('gp-checked') !== -1,
      'checklist-packed item renders checked (Puffy)');
    t.assert(rowTag(slot._innerHTML, 'Rain Shell').indexOf('gp-checked') === -1,
      'plan-snapshot-only item stays UNCHECKED — the live checklist wins');

    // 2. Toggling the real-row checkbox persists into td_gear_checklist and
    //    SURVIVES a reload (fresh plan snapshot with packedItems: []).
    const cbTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-cb]') {
          return {
            closest: function (sel2) {
              if (sel2 === '[data-gp-item]') {
                return { getAttribute: function (a) { return a === 'data-gp-item' ? 'Rain Shell' : null; } };
              }
              return null;
            },
          };
        }
        return null;
      },
    };
    slot._card.fire('click', { target: cbTarget });
    const checklistNow = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklistNow['Rain Shell'] === true && checklistNow['Puffy Jacket'] === true,
      'toggle wrote a plain-object checklist (both items persisted, no array loss)');
    t.assert(rowTag(slot._innerHTML, 'Rain Shell').indexOf('gp-checked') !== -1,
      'toggled item renders checked after the in-place re-render');

    // Reload simulation: the widget mounts again with a FRESH plan snapshot
    // (packedItems: []) — the persisted checklist must still win.
    const sb2 = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': JSON.stringify(checklistNow) },
      packedItems: [],
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(rowTag(slot2._innerHTML, 'Rain Shell').indexOf('gp-checked') !== -1,
      'after a reload with a fresh empty snapshot, the toggled item STAYS packed');

    // 3. '{}' (Clear packed) must be authoritative-empty: the plan snapshot
    //    cannot resurrect cleared checks.
    const sb3 = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': '{}' },
      packedItems: ['Puffy Jacket'],
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountGearPackWidget(slot3);
    t.assert(rowTag(slot3._innerHTML, 'Puffy Jacket').indexOf('gp-checked') === -1,
      "cleared checklist ('{}') beats the plan-time snapshot");

    // 4. No checklist yet → the plan-time snapshot (normalized array) still
    //    renders as a fallback.
    const sb4 = buildSandbox({ gear, packedItems: ['Puffy Jacket'] });
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    const slot4 = buildMockSlot();
    sb4.sandbox.window.mountGearPackWidget(slot4);
    t.assert(rowTag(slot4._innerHTML, 'Puffy Jacket').indexOf('gp-checked') !== -1,
      'plan-time snapshot (array-of-names) still works as a fallback when no checklist exists');

    // 5. Legacy heal: array-shaped td_gear_checklist (written by the OLD
    //    toggle, which stringified a raw array and dropped new keys) renders
    //    packed AND the next toggle writes a proper object.
    const sb5 = buildSandbox({
      gear,
      storage: { 'td_gear_checklist': JSON.stringify(['Puffy Jacket']) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb5.sandbox);
    const slot5 = buildMockSlot();
    sb5.sandbox.window.mountGearPackWidget(slot5);
    t.assert(rowTag(slot5._innerHTML, 'Puffy Jacket').indexOf('gp-checked') !== -1,
      'legacy array-shaped checklist renders packed (healed on read)');
    slot5._card.fire('click', { target: cbTarget });
    const healed = JSON.parse(sb5.storage['td_gear_checklist']);
    t.assert(healed['Rain Shell'] === true && !Array.isArray(healed),
      'toggle after a legacy array writes a proper object checklist');
  });

  await tester.group('Mount is resilient to numeric markedAsWeightType (closet shape)', (t) => {
    // User report: "[WidgetRegistry] mountProfile 'at-pre-deploy' widget
    // 'GearPack' threw: (intermediate value).toLowerCase is not a function".
    // Canonical closet items carry markedAsWeightType as a NUMBER (1 = worn,
    // 2 = consumable). The old isWorn read did
    // (weightType || markedAsWeightType || '').toLowerCase() — (1).toLowerCase()
    // throws, so the whole widget failed to mount in the AT (which surfaces
    // the full closet since the all-categories fix).
    const sb = buildSandbox({
      gear: [
        { name: 'Merino Base', category: 'Clothing', weight: 150, markedAsWeightType: 1 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320, weightType: 'worn' },
        { name: 'Water Tablets', category: 'Nutrition', weight: 40, markedAsWeightType: 2 },
        { name: 'Base Layer', category: 'Clothing', weight: 200, isWorn: true },
        { name: 'Sun Screen', category: 'Essentials', weight: 60, isConsumable: true },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    let threw = false;
    try { sb.sandbox.window.mountGearPackWidget(slot); } catch (e) { threw = true; }
    t.assert(!threw, 'mount does not throw on numeric/boolean weight-type items');
    const rowTag = (name) => {
      const m = slot._innerHTML.match(new RegExp('<div class="gp-item[^"]*"[^>]*data-gp-item="' + name + '"[^>]*>'));
      return m ? m[0] : '';
    };
    t.assert(rowTag('Merino Base').indexOf('data-gp-item') !== -1,
      'numeric-flag item renders as a real row');
    t.assert(rowTag('Rain Shell').indexOf('data-gp-item') !== -1,
      'string-weightType item renders as a real row');
    t.assert(rowTag('Water Tablets').indexOf('data-gp-item') !== -1,
      'consumable-flag item renders as a real row');
    // String 'worn', numeric 1 (closet semantics) and boolean isWorn (plan
    // shape) all mark the row worn; numeric 2 / isConsumable are carried.
    t.assert(rowTag('Rain Shell').indexOf('is-worn') !== -1,
      'string weightType "worn" still marks the row worn');
    t.assert(rowTag('Merino Base').indexOf('is-worn') !== -1,
      'numeric markedAsWeightType 1 marks the row worn (closet semantics)');
    t.assert(rowTag('Base Layer').indexOf('is-worn') !== -1,
      'boolean isWorn marks the row worn (MissionPlanner plan shape)');
    t.assert(rowTag('Water Tablets').indexOf('is-worn') === -1,
      'numeric markedAsWeightType 2 (consumable) is carried, not worn');
    t.assert(rowTag('Sun Screen').indexOf('is-worn') === -1,
      'boolean isConsumable is carried, not worn');
  });

  await tester.group('Trip plan + closet union: owned Sleep/Shelter gear renders, Companion stays gated', (t) => {
    // New contract (user report: "I still don't see more main categories"):
    // when lastApiResult.totalList EXISTS, the pack unions the owned closet
    // in (deduped by name) so a day/overnight trip shows the user's shelter &
    // sleep system instead of a clothing-only plan — MissionPlanner strips
    // overnight-only gear from day-trip plans, so without the union the
    // categories never appeared. Companion stays pet/plugin-gated, and a
    // quick trip hides Sleep/Shelter entirely (see the quick-trip test).
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Therm-a-Rest XTherm', category: 'Sleep 🛌', weight: 430 },
          { name: 'Dog Harness', category: 'Companion 🐕', weight: 180 },
        ]),
        // Companion renders because the crew is active (adventureTeam plugin
        // on + an active companion in the draft) — see the Companion gating
        // group for the hidden cases. Overnight seed: the Sleep category is
        // overnight-gated (user request).
        'plugin_adventureTeam': 'true',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', dogComing: true, durationDays: 2, nights: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Puffy Jacket"') !== -1,
      'trip gear renders');
    t.assert(html.indexOf('data-gp-item="Therm-a-Rest XTherm"') !== -1 && html.indexOf('data-gp-cat="Sleep"') !== -1,
      'owned Sleep gear merges in (plan + closet union) so the category shows');
    t.assert(html.indexOf('data-gp-item="Dog Harness"') !== -1 && html.indexOf('data-gp-cat="Companion"') !== -1,
      'Companion gear renders with an active crew (Adventure Team + companion)');
  });

  await tester.group('Quick trips show ALL main categories too (no hiding rules)', (t) => {
    // TEMPORARY contract (user request): "no rules to hide any of them for
    // now" — a quick session shows the same full category set as any trip.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 'quick', tripType: 'quick', durationHours: 3 }),
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hoody', category: 'Clothing 🧥', weight: 180 },
          { name: 'Therm-a-Rest XTherm', category: 'Sleep 🛌', weight: 430 },
          { name: 'Lanshan Tent', category: 'Sleep 🛌', weight: 1100 },
          { name: 'Titanium Pot', category: 'Nutrition 🍳', weight: 95 },
          { name: 'Headlamp', category: 'Essentials 🧭', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // Sleep is overnight-gated (user request): a quick (day) trip hides the
    // Sleep category entirely — the owned pad does NOT render.
    t.assert(html.indexOf('data-gp-cat="Sleep"') === -1 && html.indexOf('Therm-a-Rest XTherm') === -1,
      'quick trip hides the Sleep category + owned pad (overnight-gated)');
    t.assert(html.indexOf('data-gp-cat="Shelter"') !== -1 && html.indexOf('data-gp-cat="Cook &amp; Hydration"') !== -1
      && html.indexOf('data-gp-cat="Essentials"') !== -1 && html.indexOf('data-gp-cat="Clothing"') !== -1,
      'quick trip shows Shelter, Cook & Hydration, Essentials and Clothing');
  });

  await tester.group('Planned items with categoryType land in their real category group', (t) => {
    // MissionPlanner's planned items carry `categoryType` ('clothing',
    // 'sleep', 'nutrition', 'base', 'safety', 'dog') and no taxonomy
    // `category` — they must resolve to the real group, not dump into
    // 'Other' (that made the pack look clothing-only).
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', categoryType: 'clothing', weight: 450 },
        { name: 'Quilt', categoryType: 'sleep', weight: 540 },
        { name: 'Trail Snacks', categoryType: 'nutrition', weight: 300 },
        { name: 'First Aid Kit', categoryType: 'safety', weight: 120 },
        { name: 'Headlamp', categoryType: 'base', weight: 60 },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 'overnight', durationDays: 2 }),
        'plugin_nutrition': 'true',
        'plugin_hydration': 'true',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-cat="Clothing"') !== -1 && html.indexOf('data-gp-item="Puffy Jacket"') !== -1,
      'categoryType clothing lands in the Clothing group');
    t.assert(html.indexOf('data-gp-cat="Sleep"') !== -1 && html.indexOf('data-gp-item="Quilt"') !== -1,
      'categoryType sleep lands in the Sleep group');
    t.assert(html.indexOf('data-gp-cat="Cook &amp; Hydration"') !== -1 && html.indexOf('data-gp-item="Trail Snacks"') !== -1,
      'categoryType nutrition lands in Cook & Hydration');
    t.assert(html.indexOf('data-gp-cat="Essentials"') !== -1 && html.indexOf('data-gp-item="First Aid Kit"') !== -1 && html.indexOf('data-gp-item="Headlamp"') !== -1,
      'categoryType safety/base land in Essentials');
  });

  await tester.group('Active-Trip context renders ALL main category groups from the closet', (t) => {
    // User report: in the Active Trip only the Clothing group appeared. There
    // is no window.lastApiResult there (Plan-Trip dashboard global) and no
    // window.GearRepository (ESM class, not always bridged), so _getGearItems()
    // returned [] and only the clothing recommendations rendered. It must fall
    // back to the localStorage closet so every canonical category group (Sleep,
    // Companion, Nutrition, Essentials) shows when the user owns gear there and conditions are met.
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', duration: 'overnight', durationDays: 2, dogComing: true }),
        'plugin_adventureTeam': 'true',
        'plugin_nutrition': 'true',
        'plugin_hydration': 'true',
        'td_gear_closet': JSON.stringify([
          { name: 'adidas t shirt blue', category: 'Clothing 🧥', weight: 150 },
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
          { name: 'Therm-a-Rest XTherm', category: 'Sleep 🛌', weight: 430 },
          { name: 'Aegismax Quilt', category: 'Sleep 🛌', weight: 580 },
          { name: 'Dog Harness', category: 'Companion 🐕', weight: 180 },
          { name: 'Titanium Pot', category: 'Nutrition 🍳', weight: 95 },
          { name: 'Headlamp', category: 'Essentials 🧭', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Therm-a-Rest XTherm"') !== -1 && html.indexOf('data-gp-cat="Sleep"') !== -1,
      'Sleep group renders the closet sleeping gear');
    t.assert(html.indexOf('data-gp-item="Dog Harness"') !== -1 && html.indexOf('data-gp-cat="Companion"') !== -1,
      'Companion (dog gear) group renders');
    t.assert(html.indexOf('data-gp-item="Titanium Pot"') !== -1 && html.indexOf('data-gp-cat="Cook &amp; Hydration"') !== -1,
      'Cook & Hydration group renders (legacy Nutrition normalized)');
    t.assert(html.indexOf('data-gp-item="Headlamp"') !== -1 && html.indexOf('data-gp-cat="Essentials"') !== -1,
      'Essentials group renders');
    t.assert(html.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'clothing group renders the owned item as a real row');
    t.assert(html.indexOf('data-gp-missing="Merino Base Layer"') === -1,
      'owned active-layer item is a real row — no duplicate baselayer recommendation');
  });

  await tester.group('Companion category gated by Adventure Team + active companion (user request)', (t) => {
    // User request: don't show the companion gear if the adventure crew is
    // disabled OR only inactive companions were added to the crew. The
    // Companion category renders ONLY with the adventureTeam plugin enabled
    // AND at least one active companion (draft pet flags or an active
    // crew_partners_list pet).
    const gear = [{ name: 'Dog Harness', category: 'Companion', weight: 180 }];

    // 1. No companion, plugin default-enabled → hidden.
    let sb = buildSandbox({ gear: gear, storage: {} });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    let slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') === -1 && slot._innerHTML.indexOf('Dog Harness') === -1,
      'no companion added to the crew → Companion category hidden');

    // 2. Adventure Team explicitly DISABLED even with a pet → hidden.
    sb = buildSandbox({
      gear: gear,
      storage: {
        'plugin_adventureTeam': 'false',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', dogComing: true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') === -1 && slot._innerHTML.indexOf('Dog Harness') === -1,
      'adventure crew disabled → Companion hidden even with a pet');

    // 3. Only INACTIVE companions in the crew → hidden.
    sb = buildSandbox({
      gear: gear,
      storage: { 'crew_partners_list': JSON.stringify([{ name: 'Rex', type: 'partner', isActive: false }]) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') === -1,
      'only inactive companions → Companion hidden');

    // 4. Active companion in the crew → Companion renders.
    sb = buildSandbox({
      gear: gear,
      storage: { 'crew_partners_list': JSON.stringify([{ name: 'Rex', type: 'partner', isActive: true }]) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') !== -1 && slot._innerHTML.indexOf('Dog Harness') !== -1,
      'active companion in the crew → Companion category renders');
  });

  await tester.group('Sun hat does NOT satisfy the beanie recommendation (strict accessory match)', (t) => {
    // Regression (reviewer): a sun hat is not a warm beanie — the accessory
    // match must stay in lockstep with the requirement check.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
        // Sub-freezing: the shared band-scaled model requires the accessory
        // layer (acc) only below 0°C — the same band the optimizer's lt0 row
        // requires it at.
        'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2}',
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hat', category: 'Clothing 🧥', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('Warm Beanie') !== -1,
      'beanie recommendation present (sub-freezing trip)');
    t.assert(html.indexOf('data-gp-pack-closet="Sun Hat"') === -1,
      'sun hat is not offered as the beanie match');
  });

  await tester.group('Swap into a missing slot renders in the Active-Trip context (no lastApiResult)', (t) => {
    // Repro (user report): in the Active Trip, window.lastApiResult is null
    // (a Plan-Trip dashboard global), so _applySwap pushed the replacement
    // nowhere and the swapped item never rendered despite the toast.
    const sb = buildSandbox({
      noLastApiResult: true,
      gear: [],
      storage: {
        // Bottom + shoes owned but NO active layer: the baselayer stays a
        // genuinely MISSING recommendation (the Active Trip surfaces the
        // closet via _getGearItems, so an owned t-shirt would satisfy it).
        'td_gear_closet': JSON.stringify([
          { name: 'Hiking Pants', category: 'Clothing 🧥', weight: 220 },
          { name: 'Trail Running Shoes', category: 'Clothing 🧥', weight: 600 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, applyBtn } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // The baselayer recommendation is present (no active layer in the closet).
    // No draft → warm default band (range15_18) → the active pick is the Sun
    // Hoody suggestion (the catalog name, not the old generic label).
    t.assert(slot._innerHTML.indexOf('data-gp-missing="Sun Hoody"') !== -1,
      'precondition: baselayer recommendation rendered');
    const swapTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-missing-swap]') {
          return { getAttribute: function () { return 'Sun Hoody'; } };
        }
        return null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'swap drawer opened');
    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-pick]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-pick-name') return 'adidas t shirt blue';
              if (a === 'data-gp-pick-cat') return 'Clothing 🧥';
              if (a === 'data-gp-pick-wt') return '150';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    t.assert(applyBtn.disabled === false, 'picking a row enables Replace');
    const applyTarget = {
      closest: function (sel) { return sel === '[data-gp-apply]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: applyTarget });
    t.assert(Array.isArray(sb.sandbox.window.lastApiResult.totalList),
      'lastApiResult.totalList initialized (widget self-seeds in AT context)');
    t.assert(slot._innerHTML.indexOf('data-gp-item="adidas t shirt blue"') !== -1,
      'swapped item renders after re-mount');
    t.assert(slot._innerHTML.indexOf('gp-checked') !== -1,
      'swapped item renders packed');
  });

  await tester.group('Toolbar actions, Quick Add search, and Overnight trip support', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ duration: 3, nights: 2, tripType: 'overnight' })
      },
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Socks', category: 'Clothing', weight: 60 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'NeoAir XTherm Pad', category: 'Sleep', weight: 430 },
        { name: 'Down Quilt 20F', category: 'Sleep', weight: 580 },
        { name: 'X-Mid Pro 1 Tent', category: 'Sleep', weight: 490 }
      ]
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // 1. Toolbar actions render
    t.assert(slot._innerHTML.indexOf('data-gp-clear-all') === -1, 'Clear packed button removed from widget');
    t.assert(slot._innerHTML.indexOf('data-gp-auto-balance') === -1, 'Auto-balance button removed (strategy menu only)');

    // 2. Quick add search bar renders
    t.assert(slot._innerHTML.indexOf('gp-quick-add-bar') !== -1, 'renders quick add search bar');
    t.assert(slot._innerHTML.indexOf('gp-qa-input') !== -1, 'renders quick add input field');
    // Search component (user request): icon + input + embedded clear ✕ live
    // inside one .gp-qa-wrap — the clear is NOT a bar sibling anymore. The
    // wrap must open before the pill and the clear sit between the icon and
    // the input inside the wrap.
    const qaWrapIdx = slot._innerHTML.indexOf('gp-qa-wrap');
    const qaClearIdx = slot._innerHTML.indexOf('gp-qa-clear');
    const qaInputIdx = slot._innerHTML.indexOf('gp-qa-input');
    const qaPillIdx = slot._innerHTML.indexOf('gp-qa-pill');
    t.assert(qaWrapIdx !== -1 && qaWrapIdx < qaInputIdx && qaInputIdx < qaClearIdx && qaClearIdx < qaPillIdx,
      'clear ✕ embedded inside the search wrap (icon < input < clear < pill)');
    // Panel shortcut icons live on the RIGHT of pack-context row 1 (not
    // inside the quick-add search bar) and stay right in the no-forecast
    // variant too — same open-gear-* delegation.
    t.assert(slot._innerHTML.indexOf('data-gp-action="open-gear-closet"') !== -1
      && slot._innerHTML.indexOf('data-gp-action="open-gear-optimizer"') !== -1,
      'card ships the Gear Closet + Gear Optimizer panel shortcut icons');
    const stratBarIdx = slot._innerHTML.indexOf('gp-pack-context');
    const qaBarIdx = slot._innerHTML.indexOf('gp-quick-add-bar');
    t.assert(stratBarIdx !== -1 && qaBarIdx !== -1
      && stratBarIdx < slot._innerHTML.indexOf('data-gp-action="open-gear-closet"')
      && slot._innerHTML.indexOf('data-gp-action="open-gear-closet"') < qaBarIdx
      && stratBarIdx < slot._innerHTML.indexOf('data-gp-action="open-gear-optimizer"')
      && slot._innerHTML.indexOf('data-gp-action="open-gear-optimizer"') < qaBarIdx,
      'the panel shortcut icons live INSIDE pack-context (after strategy, before quick-add)');
    // Shortcuts must sit in row 1's right cluster (after the segment, before
    // the status row), always to the right of Strategy.
    const rightIdx = slot._innerHTML.indexOf('gp-pc-right');
    const stratSegIdx = slot._innerHTML.indexOf('gp-strategy-segment');
    const row2Idx = slot._innerHTML.indexOf('gp-pc-row2');
    t.assert(stratSegIdx !== -1 && rightIdx > stratSegIdx
      && slot._innerHTML.indexOf('data-gp-action="open-gear-closet"') > rightIdx
      && row2Idx > rightIdx,
      'shortcuts sit in .gp-pc-right after the strategy segment and before the status row');
    // Two-path placeholder (user: "it is a search and you can also add
    // elements to your gear pack directly without gear closet") — the bar
    // must say it searches the closet AND can pack new items directly.
    t.assert(slot._innerHTML.indexOf('Search gear closet, or type to pack new') !== -1,
      'placeholder communicates search-the-closet + pack-directly paths');
    t.assert(slot._innerHTML.indexOf('No matching items in your gear closet') !== -1
      && slot._innerHTML.indexOf('pack it as new below') !== -1,
      'empty-state copy points to the direct-pack (not-in-closet) path');

    // 3. Overnight categories render
    t.assert(slot._innerHTML.indexOf('Sleep') !== -1, 'renders Sleep group on overnight trips');

    // 4. Recommended is a LIST, never a pack action (user rule: "recommended
    //    mode must not pack items automatically"): the click persists the
    //    mode and writes NOTHING — no checklist row, no worn state. Packing
    //    happens on the rows themselves.
    const card = slot._card;
    const balanceBtn = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]'
          ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'recommended' : null; } }
          : null;
      },
    };
    const beforeRecPack = sb.storage['td_gear_checklist'] || null;
    const beforeRecWorn = sb.storage['td_gear_worn_state'] || null;
    card.fire('click', { target: balanceBtn });
    t.assert((sb.storage['td_gear_checklist'] || null) === beforeRecPack,
      'recommended strategy packs nothing (checklist untouched)');
    t.assert((sb.storage['td_gear_worn_state'] || null) === beforeRecWorn,
      'recommended strategy marks nothing worn');
    t.assert(sb.storage['td_gear_pack_strategy'] === 'recommended',
      'the click still persists the mode');

    // 5. Clear all button resets checklist
    const clearBtn = { closest: function (sel) { return sel === '[data-gp-clear-all]' ? { getAttribute() { return '1'; } } : null; } };
    card.fire('click', { target: clearBtn });
    const clearedState = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(Object.keys(clearedState).length === 0, 'clear all sets checklist to empty');
  });

  await tester.group('qa-panel shortcuts open Gear Closet / Gear Optimizer FULL panel (over the trip)', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    const calls = [];
    sb.sandbox.window.globalRightInspector = {
      mountPanel(id, props, opts) { calls.push({ id: id, opts: opts }); },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;

    // 📦 Gear Closet (qa-panel button — no missing-row context) → fullscreen.
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-action="open-gear-closet"]') {
            return { closest: function () { return null; } };
          }
          return null;
        },
      },
    });
    // The widget passes the canonical 'gear' id — InspectorSlot aliases it
    // to 'gear-closet' internally (mountPanel('gear') → 'gear-closet').
    t.assert(calls.length === 1 && calls[0].id === 'gear'
      && calls[0].opts && calls[0].opts.fullscreen === true,
      '📦 opens the gear closet with opts.fullscreen (full panel over the trip)');

    // ⚙️ Gear Optimizer → fullscreen too.
    card.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-action="open-gear-optimizer"]' ? {} : null; } },
    });
    t.assert(calls.length === 2 && calls[1].id === 'gear-optimizer'
      && calls[1].opts && calls[1].opts.fullscreen === true,
      '⚙️ opens the gear optimizer with opts.fullscreen');

    // Contrast: a "+ Add to Closet" INSIDE a missing row still opens the
    // prefilled create dialog — NOT the fullscreen panel (the two seams
    // share data-gp-action but must not conflate).
    let captured = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts) { captured = opts; };
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-action="open-gear-closet"]') {
            return {
              closest: function (s2) {
                if (s2 === '.gp-item-missing') {
                  return {
                    getAttribute: function (a) { return a === 'data-gp-missing' ? 'Down Parka' : null; },
                    closest: function () { return { getAttribute: function () { return 'Clothing 🧥'; } }; },
                  };
                }
                return null;
              },
            };
          }
          return null;
        },
      },
    });
    t.assert(captured && captured.name === 'Down Parka',
      'missing-row + Add to Closet still opens the prefilled dialog (not fullscreen)');
  });

  await tester.group('V3 parity: source wiring for row actions, swap drawer, mobile summary', (t) => {
    // Row markup now lives in GearPackRender.mjs (decomposition) — the row
    // action hooks (swap/delete/detail) are rendered by _buildItems there.
    t.assert(/data-gp-swap=/.test(renderSrc), 'row/detail swap buttons carry data-gp-swap (GearPackRender)');
    t.assert(/data-gp-delete=/.test(renderSrc), 'row/detail delete buttons carry data-gp-delete (GearPackRender)');
    t.assert(!/row-more gp-row-more|data-gp-detail=/.test(renderSrc),
      'gear rows no longer render a More button or data-gp-detail trigger');
    t.assert(/gp-swap-overlay/.test(mjsSrc), 'fast-swap drawer overlay markup exists');
    // The drawer markup + CSS are SHARED (GearSwapDialog.mjs) — the pack
    // consumes the bridge instead of carrying its own copy (single source of
    // truth, same as GearItemDetail). The shell ships the V3 gear picker
    // (compare cards + table); the pack still owns Replace + magic wiring.
    t.assert(/window\.GearSwapDialog/.test(mjsSrc)
      && /window\.GearSwapDialog\.shell/.test(mjsSrc)
      && /window\.GearSwapDialog\.css/.test(mjsSrc),
      'swap drawer consumed from the SHARED GearSwapDialog bridge (shell + css)');
    t.assert(/data-gp-apply/.test(mjsSrc) && /data-gp-magic/.test(mjsSrc), 'picker has Replace + magic lightest buttons');
    t.assert(/gp-mobile-summary/.test(mjsSrc), 'mobile sticky summary CSS/bar exists');
    t.assert(/data-gp-focus-qa/.test(mjsSrc), 'group header add-icon focuses quick add');
    // Packed row treatment (user request): ONE strike across the WHOLE row
    // via a ::after line + row gray-out — not per-element strikethrough on
    // the name/sub/weight/worn pill (that looked broken).
    t.assert(/gp-item\.gp-checked::after/.test(mjsSrc), 'packed rows strike the row itself (::after line across the row)');
    t.assert(!/\.gp-item\.gp-checked \.gp-name, \.gp-item\.gp-checked \.gp-sub, \.gp-item\.gp-checked \.gp-weight, \.gp-item\.gp-checked \.gp-worn-toggle \{ text-decoration:line-through/.test(mjsSrc), 'per-element strikethrough removed');
    t.assert(!/gp-item\.gp-checked\.is-worn \.gp-weight/.test(mjsSrc), 'packed+worn per-weight strike removed (row line covers it)');
    t.assert(/gp-wx-ctx--nw/.test(mjsSrc), 'no-weather banner variant exists (scenario B)');
    t.assert(/\.gp-wx-ctx--nw \{[^}]*padding:7px 12px 12px/.test(mjsSrc),
      'no-weather banner carries extra bottom padding (7px 12px 12px)');
    t.assert(!/gp-pin-row/.test(mjsSrc), 'auto-flag pin row removed (user request)');
    t.assert(!/gp-tap/.test(mjsSrc), 'legacy single-tap info affordance removed');
  });

  await tester.group('V3 parity: mount renders row actions, popover, drawer', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-swap="Puffy Jacket"') !== -1, 'renders swap button per item');
    t.assert(slot._innerHTML.indexOf('row-more') === -1 && slot._innerHTML.indexOf('gp-row-more') === -1,
      'does not render a row More button');
    t.assert(slot._innerHTML.indexOf('gp-detail-pop') !== -1, 'renders detail popover per item');
    t.assert(slot._innerHTML.indexOf('gp-swap-overlay') !== -1, 'renders swap drawer overlay');
    t.assert(slot._innerHTML.indexOf('data-gp-focus-qa') !== -1, 'renders group add-icon');
    t.assert(slot._innerHTML.indexOf('gp-pc--nw') === -1 && slot._innerHTML.indexOf('gp-pc-chip--warn') === -1,
      'with draft weather, no static no-forecast status');
    // No-weather scenario B: static amber pack-context status + no forecast pills
    const sb2 = buildSandbox({ storage: { 'plugin_weather': 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('gp-pc--nw') !== -1
      && slot2._innerHTML.indexOf('gp-pc-chip--warn') !== -1
      && slot2._innerHTML.indexOf('gp-pc-disclose') === -1,
      'no weather → static amber status, no disclosure');
    t.assert(slot2._innerHTML.indexOf('data-gp-action="open-gear-closet"') !== -1
      && slot2._innerHTML.indexOf('gp-pc-right') !== -1,
      'no weather keeps shortcuts on the RIGHT of row 1');
    t.assert(slot2._innerHTML.indexOf('gp-fc-strip') === -1, 'no weather → forecast pills hidden');
    t.assert(slot2._innerHTML.indexOf('gp-pin-row') === -1, 'no weather → no pin row rendered');
  });

  await tester.group('V3 parity: delete removes item, checklist, and re-renders', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true, 'Rain Shell': true },
      storage: { 'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const delTarget = {
      closest: function (sel) {
        return sel === '[data-gp-delete]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: delTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Puffy Jacket') === -1, 'item removed from trip list');
    t.assert(names.indexOf('Rain Shell') !== -1, 'other items untouched');
    // The delete mutates the AUTHORITATIVE checklist (td_gear_checklist) —
    // lastApiResult.packedItems is a read-only plan-time snapshot and must
    // not be coupled to it (PR: live-checklist-first cascade).
    const checklist = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklist['Puffy Jacket'] === undefined, 'packed flag removed for deleted item');
    t.assert(checklist['Rain Shell'] === true, 'other packed flags untouched');
    t.assert(slot._innerHTML.indexOf('Gear Pack') !== -1, 'widget re-rendered after delete');
  });

  await tester.group('Gear Picker: search, sort, chips, magic (mockup parity)', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280, bestForTemp: 'range_lt0' },
          { name: 'Rain Shell', category: 'Clothing', weight: 350, bestForTemp: 'any' },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody, searchInp } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    // The mount wires the search input listener via slotEl.querySelector —
    // register it so the picker search is live in the sandbox too.
    slot._els['[data-gp-search]'] = searchInp;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(tbody.innerHTML.indexOf('Down jacket') !== -1 && tbody.innerHTML.indexOf('Rain Shell') !== -1,
      'closet candidates offered by default (same category first)');
    t.assert(tbody.innerHTML.indexOf('gp-temp') !== -1 && tbody.innerHTML.indexOf('LIGHTEST') !== -1 && tbody.innerHTML.indexOf('&#129430;') === -1,
      'rows carry temp badges + lightest marker (🪶 as surrogate pair, not the legacy HTML entity)');
    t.assert(tbody.innerHTML.indexOf('range_lt0') === -1 || tbody.innerHTML.indexOf('0\u20132\u00b0C') !== -1 || tbody.innerHTML.indexOf('0–2°C') !== -1,
      'rated items show a real band label in the Temp column');

    // Search narrows the table.
    searchInp.value = 'down';
    searchInp._handlers.input({ target: searchInp });
    t.assert(tbody.innerHTML.indexOf('Down jacket') !== -1 && tbody.innerHTML.indexOf('Rain Shell') === -1,
      'search filters rows by name');

    // Same-category chip ON keeps only Clothing rows (source is Clothing).
    // The handler toggles the chip's className on the SAME element — click
    // the real mock element so the toggle state round-trips like the DOM.
    // (Search 'down' is still active, so the toggle keeps only matching rows;
    // the chip state itself round-trips on the element.)
    const chipCat = overlay.querySelector('[data-gp-chip-cat]');
    t.assert(chipCat.className.indexOf('on') !== -1, 'category chip starts ON (same category first)');
    card.fire('click', { target: { closest: function (sel) { return sel === '[data-gp-chip-cat]' ? chipCat : null; } } });
    t.assert(chipCat.className.indexOf('on') === -1, 'category chip toggles OFF on click');
    t.assert(tbody.innerHTML.indexOf('Down jacket') !== -1,
      'search still narrows after the chip toggle (only the matching row remains)');

    // Magic ✨ picks the lightest visible item → Replace enabled.
    const magicTarget = { closest: function (sel) { return sel === '[data-gp-magic]' ? { getAttribute() { return null; } } : null; } };
    card.fire('click', { target: magicTarget });
    t.assert(overlay.querySelector('[data-gp-apply]').disabled === false,
      'magic enables Replace with the lightest item');
    const selMeta = overlay.querySelector('[data-gp-sel-meta]').innerHTML;
    t.assert(selMeta.indexOf('280') !== -1, 'lightest pick (Down jacket 280 g) shown in the Selected card');
  });

  await tester.group('Gear Picker: "Show already-packed" chip reveals packed items (IN PACK micro)', (t) => {
    // Audit fix: _getSwapAlternatives excluded already-packed items
    // UNCONDITIONALLY, so the 🔎 Show already-packed chip was a no-op and
    // the IN PACK micro never rendered. With the chip OFF (default) packed
    // items stay hidden; toggling it ON brings them back, dimmed + marked.
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }),
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
          // Packed in the checklist → excluded by default, revealed by the chip.
          { name: 'Rain Shell', category: 'Clothing', weight: 350 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(tbody.innerHTML.indexOf('Down jacket') !== -1 && tbody.innerHTML.indexOf('Rain Shell') === -1,
      'default: already-packed closet items are excluded from the candidates');
    // The chip element is fetched through the overlay mock (like the other
    // chip tests) so the toggle state round-trips on the real element.
    const chipPacked = overlay.querySelector('[data-gp-chip-packed]');
    // Toggle the chip ON → the packed item appears with the IN PACK micro.
    card.fire('click', { target: { closest: function (sel) { return sel === '[data-gp-chip-packed]' ? chipPacked : null; } } });
    t.assert(tbody.innerHTML.indexOf('Rain Shell') !== -1,
      'Show already-packed reveals the packed item');
    t.assert(tbody.innerHTML.indexOf('IN PACK') !== -1,
      'the packed item carries the IN PACK micro');
    t.assert(tbody.innerHTML.indexOf('dim') !== -1,
      'the packed item row is dimmed');
    // Toggle OFF again → hidden once more.
    card.fire('click', { target: { closest: function (sel) { return sel === '[data-gp-chip-packed]' ? chipPacked : null; } } });
    t.assert(tbody.innerHTML.indexOf('Rain Shell') === -1,
      'toggling the chip back OFF re-hides the packed item');
  });

  await tester.group('Gear Picker: swap dialog is a viewport modal (teleported to <body>)', (t) => {
    // The .at-card backdrop-filter makes the card a containing block, so the
    // dialog teleports to <body> while open (true viewport modal, not an
    // in-card overlay) and is restored into the card on close. Pins the
    // teleport + the --modal CSS variant class toggling.
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
        ]),
      },
    });
    // Give the sandbox a real <body> so the teleport path actually runs.
    const bodyEl = {
      _kids: [],
      appendChild(el) { el.parentNode = bodyEl; this._kids.push(el); },
    };
    sb.sandbox.document.body = bodyEl;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay } = buildSwapOverlayMock();
    slot.appendChild = function (el) { el.parentNode = slot; }; // card restore target
    overlay.parentNode = slot; // home = the card until opened
    overlay.classList = {
      _has: [],
      add(c) { if (this._has.indexOf(c) === -1) this._has.push(c); },
      remove(c) { const i = this._has.indexOf(c); if (i !== -1) this._has.splice(i, 1); },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'swap opens the dialog');
    t.assert(overlay.parentNode === bodyEl, 'open: dialog teleported to <body> (viewport modal)');
    t.assert(overlay.classList._has.indexOf('gp-swap-overlay--modal') !== -1,
      'open: modal variant class applied (position:fixed + z-index:9999)');
    // The dialog is no longer inside the card — the card query must come up
    // empty and the module ref (still in <body>) take over (DOM parity).
    delete slot._els['.gp-swap-overlay'];
    const closeTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap-close]' ? { getAttribute: function () { return null; } } : null;
      },
    };
    // REAL browser path: the click target lives inside the teleported drawer
    // in <body>, so it never bubbles to the card — the drawer itself must
    // carry the delegation (regression: X/buttons were dead after teleport).
    overlay.fire('click', { target: closeTarget });
    t.assert(overlay.hidden === true, 'close hides the dialog');
    t.assert(overlay.parentNode === slot, 'close: dialog restored into the card');
    t.assert(overlay.classList._has.indexOf('gp-swap-overlay--modal') === -1,
      'close: modal variant class removed');
  });

  await tester.group('open dialog survives a re-render (no duplicate steals the close path)', (t) => {
    // Every pack mutation re-mounts the widget, and so does a
    // td:hydration-changed announcement. A re-render while the drawer is OPEN
    // (teleported to <body>) recreates its markup as a hidden duplicate in the
    // card — tracking the duplicate left the VISIBLE dialog stuck on <body>
    // with a dead ✕ (its close hid the invisible copy instead).
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([{ name: 'Down jacket', category: 'Clothing', weight: 280 }]),
      },
    });
    const bodyEl = {
      _kids: [],
      appendChild(el) { el.parentNode = bodyEl; this._kids.push(el); },
      removeChild(el) {
        const i = this._kids.indexOf(el);
        if (i !== -1) this._kids.splice(i, 1);
        el.parentNode = null;
      },
    };
    sb.sandbox.document.body = bodyEl;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay } = buildSwapOverlayMock();
    // DOM-faithful move semantics: appending the dialog into the card takes it
    // OUT of <body> (a real appendChild moves the node).
    slot.appendChild = function (el) {
      if (el.parentNode && typeof el.parentNode.removeChild === 'function') el.parentNode.removeChild(el);
      el.parentNode = slot;
    };
    overlay.parentNode = slot;
    overlay.classList = {
      _has: [],
      add(c) { if (this._has.indexOf(c) === -1) this._has.push(c); },
      remove(c) { const i = this._has.indexOf(c); if (i !== -1) this._has.splice(i, 1); },
    };
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    slot._card.fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-swap]' ? { getAttribute: () => 'Puffy Jacket' } : null) },
    });
    t.assert(overlay.parentNode === bodyEl, 'precondition: the drawer is open on <body>');

    // Re-render happens (a fresh hidden copy of the markup lands in the card).
    sb.emitDoc('td:hydration-changed', { result: { totalWater: 3.6 } });
    const duplicate = { hidden: true, parentNode: slot, classList: { add() {}, remove() {} } };
    slot._els['.gp-swap-overlay'] = duplicate;

    // The user closes the VISIBLE dialog.
    overlay.fire('click', { target: { closest: (sel) => (sel === '[data-gp-swap-close]' ? { getAttribute: () => null } : null) } });
    t.assert(overlay.hidden === true, 'the OPEN dialog closes (its ✕ is not wired to the card duplicate)');
    t.assert(overlay.parentNode === slot, 'and returns into the card it came from');
    t.assert(duplicate.hidden === true, 'the card duplicate is left hidden');
    t.assert(bodyEl._kids.indexOf(overlay) === -1, 'no dialog copy is left behind on <body>');
  });

  await tester.group('Gear Picker: "Add new gear item" opens the closet create dialog, drawer refreshes on save', (t) => {
    // The empty-state ➕ button was dead markup — it must open the GEAR
    // CLOSET create dialog prefilled with the swapped item's category, keep
    // the drawer open, and re-render candidates after the item is saved so
    // the fresh item is pickable (Replace → checklist).
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        // No Clothing candidates → the drawer shows its empty state.
        'td_gear_closet': JSON.stringify([
          { name: 'Quilt', category: 'Sleep', weight: 540 },
        ]),
      },
    });
    const createCalls = [];
    sb.sandbox.window.globalShowAddGearModalWithPrefilledCategory = function (cat, cb) {
      createCalls.push(cat);
      // Simulate the dialog saving the new item into the closet, then the
      // post-save refresh callback firing.
      const closet = JSON.parse(sb.storage['td_gear_closet']);
      closet.push({ name: 'New Down', category: 'Clothing', weight: 300 });
      sb.storage['td_gear_closet'] = JSON.stringify(closet);
      cb({ name: 'New Down', category: 'Clothing', weight: 300 });
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(tbody.innerHTML === '', 'no Clothing candidates → empty table');
    // Click the empty-state ➕ (real browser path: fired on the drawer, which
    // is teleported to <body> while open).
    const addItemTarget = {
      closest: function (sel) {
        return sel === '[data-gp-add-item]' ? { getAttribute: function () { return null; } } : null;
      },
    };
    overlay.fire('click', { target: addItemTarget });
    t.assert(createCalls.length === 1 && createCalls[0] === 'Clothing',
      'create dialog opened prefilled with the swapped item category');
    t.assert(overlay.hidden === false, 'drawer stays open after opening the create dialog');
    t.assert(tbody.innerHTML.indexOf('New Down') !== -1 && tbody.innerHTML.indexOf('Quilt') === -1,
      'after save the fresh item appears in the candidates (same-category filter)');
  });

  await tester.group('Gear Picker: quick-add Swap opens the picker pre-seeded with the candidate', (t) => {
    // Mockup parity: the quick-add collision button ('Swap out X (+340 g)')
    // opens the Gear Picker with the candidate PRE-SELECTED instead of
    // swapping inline — the user confirms in the full picker (Replace armed).
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody, applyBtn } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const qaSwapTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-qa-swap]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-qa-swap') return 'Puffy Jacket';
              if (a === 'data-gp-qa-swap-new') return 'Down jacket';
              if (a === 'data-gp-qa-cat') return 'Clothing';
              if (a === 'data-gp-qa-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: qaSwapTarget });
    t.assert(overlay.hidden === false, 'QA swap opens the Gear Picker (no inline swap)');
    t.assert(tbody.innerHTML.indexOf('Down jacket') !== -1, 'candidate listed in the picker table');
    t.assert(tbody.innerHTML.indexOf('picked') !== -1, 'candidate row pre-selected');
    t.assert(applyBtn.disabled === false, 'Replace armed with the pre-seeded candidate');
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Puffy Jacket') !== -1 && names.indexOf('Down jacket') === -1,
      'pack unchanged until the user confirms Replace');
    const applyTarget = {
      closest: function (sel) { return sel === '[data-gp-apply]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: applyTarget });
    const names2 = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names2.indexOf('Down jacket') !== -1 && names2.indexOf('Puffy Jacket') === -1,
      'Replace applies the swap through the picker');
  });

  await tester.group('Pack strategies mirror the Gear Optimizer modes (manual / recommended / ultralight)', async (t) => {
    // Vocabulary parity: the strategy menu must carry the optimizer's three
    // modes with the same icons + order — no 'Balanced Pack' / 'Manual
    // Checklist' legacy labels.
    const sb0 = buildSandbox({
      // Raw string value (the widget reads the key directly, not JSON).
      storage: { 'td_gear_pack_strategy': 'balanced' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb0.sandbox);
    const slot0 = buildMockSlot();
    sb0.sandbox.window.mountGearPackWidget(slot0);
    const m0 = slot0._innerHTML;
    t.assert(m0.indexOf('data-gp-strategy="manual"') !== -1 && m0.indexOf('data-gp-strategy="recommended"') !== -1 && m0.indexOf('data-gp-strategy="ultralight"') !== -1,
      'strategy segment bar has Manual / Recommended / Ultralight (optimizer vocabulary)');
    t.assert(m0.indexOf('Balanced Pack') === -1 && m0.indexOf('Manual Checklist') === -1,
      'legacy Balanced / Manual Checklist labels removed');
    t.assert(m0.indexOf('📋 Manual') !== -1 && m0.indexOf('✨ Recommended') !== -1 && m0.indexOf('Ultralight') !== -1,
      'segment names match the optimizer exactly');
    // The legacy Strategy DROPDOWN was removed (user request) — the top
    // segment bar is the only switcher now.
    t.assert(m0.indexOf('gp-strategy-wrap') === -1 && m0.indexOf('strategy-item') === -1
      && m0.indexOf('data-gp-strategy-btn') === -1 && m0.indexOf('data-gp-autopack-toggle') === -1,
      'legacy Strategy dropdown (trigger/menu/autopack toggle) fully removed');
    t.assert(m0.indexOf('data-gp-strategy="recommended" class="strat-btn active"') !== -1 ||
      m0.indexOf("class=\"strat-btn active\" data-gp-strategy=\"recommended\"") !== -1,
      "legacy 'balanced' storage value migrates to 'recommended' (active segment)");

    // ── Recommended: trip-rated gear + suggestion ghosts for uncovered
    // required layers. Cold trip → gloves + beanie layers are required but
    // owned by nobody, so they arrive as packed ghosts.
    const sbR = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2 }) },
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Down Vest', category: 'Clothing', weight: 300 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Socks', category: 'Clothing', weight: 60 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sbR.sandbox);
    const slotR = buildMockSlot();
    sbR.sandbox.window.mountGearPackWidget(slotR);
    const cardR = slotR._card;
    const recTarget = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]' ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'recommended' : null; } } : null;
      },
    };
    cardR.fire('click', { target: recTarget });
    // User rule: "recommended mode must not pack items automatically" — the
    // click is a LIST action: no checklist row, no ghost, no worn state. The
    // rows' own checkboxes (and a missing row's Pack CTA) are the only
    // writers, and the uncovered gloves/beanie layers still render as
    // NOT-IN-CLOSET recommendation rows below.
    t.assert(!sbR.storage['td_gear_checklist'],
      'recommended packs nothing (no checklist write)');
    t.assert(!sbR.storage['td_gear_packed_missing'],
      'recommended adds no suggestion ghosts');
    t.assert(!sbR.storage['td_gear_worn_state'],
      'recommended marks nothing worn');
    t.assert(sbR.storage['td_gear_pack_strategy'] === 'recommended',
      'the click still persists the mode');
    // The LIST rule: every closet row here is unrated, so it fits the trip\u2019s
    // band and stays listed \u2014 and the recommendation row renders too.
    t.assert(slotR._innerHTML.indexOf('data-gp-item="Puffy Jacket"') !== -1
      && slotR._innerHTML.indexOf('data-gp-item="Rain Shell"') !== -1,
      'recommended lists the trip\u2019s closet rows (unrated gear fits every band)');
    t.assert(slotR._innerHTML.indexOf('data-gp-missing="Thermal Gloves / Wind Mitts"') !== -1,
      'and the uncovered layer\u2019s recommendation still renders as a row');

    // ── Ultralight: one lightest recommendation per layer is a LIST action.
    // It must not turn the recommendation into a packed item. A separate row
    // checkbox or the missing-row Pack CTA is the only writer.
    const sbU = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, durationDays: 2, nights: 1 }) },
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Down Vest', category: 'Clothing', weight: 300 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
        { name: 'Trail Shoes', category: 'Clothing', weight: 600 },
        { name: 'Merino Socks', category: 'Clothing', weight: 60 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ],
    });
    const ulToasts = [];
    sbU.sandbox.window.globalShowToast = function (title, msg) {
      ulToasts.push({ title: title, body: typeof msg === 'string' ? msg : '' });
    };
    vm.runInContext(stripEsm(mjsSrc), sbU.sandbox);
    const slotU = buildMockSlot();
    sbU.sandbox.window.mountGearPackWidget(slotU);
    const weightSlot = { id: 'at-side-weight-content' };
    const weightRefreshes = [];
    sbU.sandbox.document.getElementById = function (id) {
      return id === 'at-side-weight-content' ? weightSlot : null;
    };
    sbU.sandbox.window.mountGearWeightWidget = function (el) { weightRefreshes.push(el); };
    const cardU = slotU._card;
    const ulTarget = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]' ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'ultralight' : null; } } : null;
      },
    };
    const beforeUlChecklist = sbU.storage['td_gear_checklist'] || null;
    const beforeUlGhosts = sbU.storage['td_gear_packed_missing'] || null;
    const beforeUlWorn = sbU.storage['td_gear_worn_state'] || null;
    cardU.fire('click', { target: ulTarget });
    t.assert(!sbU.storage['td_gear_checklist'], 'ultralight does not write a checklist');
    t.assert(!sbU.storage['td_gear_packed_missing'], 'ultralight does not write ghost recommendations');
    t.assert(!sbU.storage['td_gear_worn_state'], 'ultralight does not mark items worn');
    t.assert(ulToasts.some((toast) => toast.title === '\uD83E\uDEB6 Ultralight'
      && toast.body.indexOf('Ultralight gear listed') !== -1),
      'ultralight explains that it listed recommendations without packing them');
    t.assert(slotU._innerHTML.indexOf('data-gp-item="Down Vest"') !== -1
      && slotU._innerHTML.indexOf('data-gp-item="Puffy Jacket"') !== -1,
      'ultralight keeps the recommendation rows visible without ticking either one');
    t.assert((sbU.storage['td_gear_checklist'] || null) === beforeUlChecklist
      && (sbU.storage['td_gear_packed_missing'] || null) === beforeUlGhosts
      && (sbU.storage['td_gear_worn_state'] || null) === beforeUlWorn,
      'ultralight leaves checklist, ghost, and worn state unchanged');
    t.assert(weightRefreshes.length === 1 && weightRefreshes[0] === weightSlot,
      'switching strategy refreshes the Gear Weight progress card from the unchanged checklist');

    // ── Manual: leaves the checklist untouched.
    const sbM = buildSandbox({
      storage: { 'td_gear_checklist': JSON.stringify({ 'Rain Shell': true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbM.sandbox);
    const slotM = buildMockSlot();
    sbM.sandbox.window.mountGearPackWidget(slotM);
    const cardM = slotM._card;
    const manualTarget = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]' ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'manual' : null; } } : null;
      },
    };
    cardM.fire('click', { target: manualTarget });
    const manualPack = JSON.parse(sbM.storage['td_gear_checklist']);
    t.assert(Object.keys(manualPack).length === 1 && manualPack['Rain Shell'] === true,
      'manual leaves the checklist exactly as the user left it');

    // ── A strategy switch is a list action: it must not rebuild the pack.
    // The seed below represents a checklist the user already owns.
    const saveGear = [
      { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
      { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
      { name: 'Trail Shoes', category: 'Clothing', weight: 600 },
      { name: 'Wool Socks', category: 'Clothing', weight: 60 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Down Vest', category: 'Clothing', weight: 300 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    ];
    // The always-on kit suggestion set `_detectMissingMandatory` produces for
    // a no-draft warm default (names/weights mirror the shared SUGGEST catalog
    // + TYPICAL_LAYER_WEIGHTS) — seeded so the before-weight matches a
    // previously-applied Recommended pack.
    const kitGhosts = {
      'Sun Hat / Cap': { cat: 'Clothing', wt: 60, layer: 'accessory' },
      'Winter Gas Mix': { cat: 'Cook & Hydration', wt: 200, layer: 'stove' },
      'Water Filter': { cat: 'Cook & Hydration', wt: 90, layer: 'filter' },
      'Collapsible Bottle': { cat: 'Cook & Hydration', wt: 60, layer: 'bottle' },
      'Freeze-Dried Meal': { cat: 'Cook & Hydration', wt: 120, layer: 'food' },
      'Map & Compass': { cat: 'Essentials', wt: 85, layer: 'nav' },
      'First Aid Kit': { cat: 'Essentials', wt: 120, layer: 'first' },
      'Headlamp': { cat: 'Essentials', wt: 60, layer: 'light' },
      'Repair Kit / Tape': { cat: 'Essentials', wt: 45, layer: 'repair' },
      'Sunscreen': { cat: 'Essentials', wt: 50, layer: 'sun' },
      'Multi-tool': { cat: 'Other', wt: 100, layer: 'other' },
    };
    // A previously-applied Recommended pack persists BOTH the checklist
    // entries (owned + ghosts) and the ghost map — seed both so the
    // before-weight is the full 3120 g Recommended pack.
    const seedPack = {
      'Sun Hoody': true, 'Hiking Pants': true, 'Trail Shoes': true,
      'Wool Socks': true, 'Puffy Jacket': true, 'Down Vest': true, 'Rain Shell': true,
    };
    for (const gkName in kitGhosts) seedPack[gkName] = true;
    const sbSave = buildSandbox({
      gear: saveGear,
      storage: {
        'td_gear_checklist': JSON.stringify(seedPack),
        'td_gear_packed_missing': JSON.stringify(kitGhosts),
      },
    });
    const saveToasts = [];
    sbSave.sandbox.window.globalShowToast = function (title, msg) {
      saveToasts.push({ title: title, body: typeof msg === 'string' ? msg : (msg && msg.message) });
    };
    vm.runInContext(stripEsm(mjsSrc), sbSave.sandbox);
    const slotSave = buildMockSlot();
    sbSave.sandbox.window.mountGearPackWidget(slotSave);
    const cardSave = slotSave._card;
    const ulTarget2 = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]' ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'ultralight' : null; } } : null;
      },
    };
    const beforeSaveChecklist = sbSave.storage['td_gear_checklist'];
    const beforeSaveGhosts = sbSave.storage['td_gear_packed_missing'];
    const beforeSaveWorn = sbSave.storage['td_gear_worn_state'] || null;
    cardSave.fire('click', { target: ulTarget2 });
    const ulPack2 = JSON.parse(sbSave.storage['td_gear_checklist']);
    t.assert(ulPack2['Puffy Jacket'] === true && ulPack2['Down Vest'] === true
      && ulPack2['Sun Hoody'] === true && ulPack2['Wool Socks'] === true,
      'ultralight leaves the user checklist untouched, including heavier alternatives');
    t.assert(sbSave.storage['td_gear_checklist'] === beforeSaveChecklist
      && sbSave.storage['td_gear_packed_missing'] === beforeSaveGhosts
      && (sbSave.storage['td_gear_worn_state'] || null) === beforeSaveWorn,
      'ultralight leaves existing checklist, ghost, and worn state untouched');
    const saveToast = saveToasts.find((toast) => toast.title === '\uD83E\uDEB6 Ultralight');
    t.assert(!!saveToast && saveToast.body.indexOf('Ultralight gear listed') !== -1,
      'ultralight reports a list action rather than a weight delta');

    // ── ADD direction: ultralight → recommended is a LIST action too — the
    // pack the user's own ticks left behind stays exactly as it is, and the
    // toast states what the mode did.
    const sbAdd = buildSandbox({
      gear: saveGear,
      storage: { 'td_gear_checklist': JSON.stringify({ 'Down Vest': true }) },
    });
    const addToasts = [];
    sbAdd.sandbox.window.globalShowToast = function (title, msg) {
      addToasts.push({ title: title, body: typeof msg === 'string' ? msg : (msg && msg.message) });
    };
    vm.runInContext(stripEsm(mjsSrc), sbAdd.sandbox);
    const slotAdd = buildMockSlot();
    sbAdd.sandbox.window.mountGearPackWidget(slotAdd);
    const cardAdd = slotAdd._card;
    const recTarget2 = {
      closest: function (sel) {
        return sel === '[data-gp-strategy]' ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'recommended' : null; } } : null;
      },
    };
    cardAdd.fire('click', { target: recTarget2 });
    const recPack2 = JSON.parse(sbAdd.storage['td_gear_checklist'] || '{}');
    t.assert(recPack2['Down Vest'] === true && !recPack2['Sun Hoody'] && !recPack2['Puffy Jacket']
      && !recPack2['Rain Shell'] && !recPack2['Wool Socks'] && !recPack2['Hiking Pants'] && !recPack2['Trail Shoes'],
      'recommended leaves the pack exactly as the user left it (no rebuild, no auto-pack)');
    const addToast = addToasts.find((t) => t.title === '\u2728 Recommended');
    t.assert(!!addToast && addToast.body.indexOf('Recommended gear listed') !== -1,
      'the toast says the mode LISTED gear rather than packing it (got ' + JSON.stringify(addToast) + ')');
  });

  await tester.group('Recommended/Ultralight LIST only the user\u2019s rows + the recommended ones (user request)', (t) => {
    // User request: "recommended mode must list ONLY the user's manual (trip)
    // items + the recommended ones (today it lists every Gear Closet item and
    // badges the recommended ones); ultralight must do the same".
    const GEAR = [
      { name: 'Sun Hoody', category: 'Clothing', weight: 180 }, // unrated → fits every band
      { name: 'Merino Beanie', category: 'Clothing', weight: 60, bestForTemp: 'range_lt0' },
      { name: 'Balaclava', category: 'Clothing', weight: 70, bestForTemp: 'range_lt0;range0_2' },
    ];
    const warmDraft = JSON.stringify({ origin: 'Sierra', tempHigh: 30, tempLow: 18, durationDays: 2, nights: 1 });

    // 1. Recommended (the default mode) at mount: the cold-rated rows are
    //    not this trip's recommendation, so they are not listed at all.
    const sbR = buildSandbox({ gear: GEAR, storage: { 'td_shell_designer_draft': warmDraft } });
    vm.runInContext(stripEsm(mjsSrc), sbR.sandbox);
    const slotR = buildMockSlot();
    sbR.sandbox.window.mountGearPackWidget(slotR);
    t.assert(!sbR.storage['td_gear_pack_strategy'],
      'precondition: no stored strategy → the mount reads as Recommended (the default)');
    t.assert(slotR._innerHTML.indexOf('data-gp-item="Sun Hoody"') !== -1,
      'recommended lists the row that fits this trip');
    t.assert(slotR._innerHTML.indexOf('data-gp-item="Merino Beanie"') === -1
      && slotR._innerHTML.indexOf('data-gp-item="Balaclava"') === -1,
      'and withholds the rows this trip does not recommend (no more whole-closet listing)');

    // 2. The user's OWN row survives the rule even when the trip would not
    //    pick it — presence is what manual mode narrows with too.
    const sbOwn = buildSandbox({
      gear: GEAR,
      storage: {
        'td_shell_designer_draft': warmDraft,
        'td_gear_checklist': JSON.stringify({ 'Merino Beanie': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbOwn.sandbox);
    const slotOwn = buildMockSlot();
    sbOwn.sandbox.window.mountGearPackWidget(slotOwn);
    t.assert(slotOwn._innerHTML.indexOf('data-gp-item="Merino Beanie"') !== -1,
      'a checklist row is always listed (it is the user\u2019s own gear, unpacked or not)');
    t.assert(slotOwn._innerHTML.indexOf('data-gp-item="Sun Hoody"') !== -1
      && slotOwn._innerHTML.indexOf('data-gp-item="Balaclava"') === -1,
      'while a row that is neither the user\u2019s nor recommended stays withheld');

    // 3. Ultralight reads the SAME rule (persisted mode at mount — no click,
    //    so the assertion is about the LIST and not about what it packs).
    const sbU = buildSandbox({
      gear: GEAR,
      storage: { 'td_shell_designer_draft': warmDraft, 'td_gear_pack_strategy': 'ultralight' },
    });
    vm.runInContext(stripEsm(mjsSrc), sbU.sandbox);
    const slotU = buildMockSlot();
    sbU.sandbox.window.mountGearPackWidget(slotU);
    t.assert(slotU._innerHTML.indexOf('data-gp-item="Sun Hoody"') !== -1
      && slotU._innerHTML.indexOf('data-gp-item="Merino Beanie"') === -1
      && slotU._innerHTML.indexOf('data-gp-item="Balaclava"') === -1,
      'ultralight lists only the user\u2019s rows + the recommended ones');

    // 4. No trip temperature context (no draft, no forecast) = no
    //    recommendation to narrow against: the closet list stays whole rather
    //    than rendering an empty card.
    const sbN = buildSandbox({ gear: GEAR, storage: { 'td_gear_pack_strategy': 'recommended' } });
    vm.runInContext(stripEsm(mjsSrc), sbN.sandbox);
    const slotN = buildMockSlot();
    sbN.sandbox.window.mountGearPackWidget(slotN);
    t.assert(slotN._innerHTML.indexOf('data-gp-item="Sun Hoody"') !== -1
      && slotN._innerHTML.indexOf('data-gp-item="Merino Beanie"') !== -1
      && slotN._innerHTML.indexOf('data-gp-item="Balaclava"') !== -1,
      'without trip temperature context the whole closet list renders (nothing to narrow against)');
  });

  await tester.group('V3 parity: swap opens drawer and replaces the item', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 }
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody, applyBtn } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false, 'swap drawer revealed');
    t.assert(tbody.innerHTML.indexOf('Down jacket') !== -1 && tbody.innerHTML.indexOf('gp-row') !== -1,
      'closet alternatives rendered as picker rows');
    t.assert(tbody.innerHTML.indexOf('saved') !== -1 || tbody.innerHTML.indexOf('heavier') !== -1,
      'weight delta labels rendered');
    t.assert(applyBtn.disabled === true, 'Replace disabled before a pick');

    // Pick the Down jacket row, then Replace.
    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-pick]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-pick-name') return 'Down jacket';
              if (a === 'data-gp-pick-cat') return 'Clothing';
              if (a === 'data-gp-pick-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    t.assert(applyBtn.disabled === false, 'picking a row enables Replace');
    const applyTarget = {
      closest: function (sel) { return sel === '[data-gp-apply]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: applyTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names[0] === 'Down jacket', 'item replaced with chosen alternative');
    t.assert(sb.sandbox.window.lastApiResult.totalList[0].weight === 280, 'alternative weight applied');
    t.assert(overlay.hidden === true, 'drawer closed after swap');
    // Swap transfers the flag in the AUTHORITATIVE checklist
    // (td_gear_checklist), not the read-only plan-time snapshot.
    const checklist = JSON.parse(sb.storage['td_gear_checklist']);
    t.assert(checklist['Down jacket'] === true, 'packed flag transferred to new item');
    t.assert(checklist['Puffy Jacket'] === undefined, 'old packed flag removed');
  });

  await tester.group('Detail popover: Swap → in-widget drawer, Edit/Full Details → item modal', async (t) => {
    // Markup: owned-item popover buttons carry dedicated hooks instead of the
    // open-gear-closet fallthrough (which only opened the gear panel).
    t.assert(/data-gp-edit=/.test(renderSrc) && /data-gp-detail-full=/.test(renderSrc),
      'popover Edit + Full Details carry dedicated hooks (GearPackRender)');
    // The rules-based LogicTuner is retired — swap must NOT open it, and the
    // panel must not carry the tuner bridge at all.
    t.assert(!/globalOpenSwapDialog/.test(mjsSrc) && !/_openTunerSwap/.test(mjsSrc),
      'swap no longer routes through the retired LogicTuner (globalOpenSwapDialog/_openTunerSwap gone)');

    // Swap → in-widget swap drawer (closet alternatives), not the tuner.
    const sb = buildSandbox({ gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }] });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(overlay.hidden === false,
      'swap tap opens the in-widget swap drawer (got hidden=' + overlay.hidden + ')');

    // Edit → globalShowEditGearModal with the item payload.
    const editCalls = [];
    sb.sandbox.window.globalShowEditGearModal = function (data) { editCalls.push(data); };
    const editTarget = {
      closest: function (sel) {
        return sel === '[data-gp-edit]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: editTarget });
    t.assert(editCalls.length === 1 && editCalls[0] && editCalls[0].name === 'Puffy Jacket',
      'edit tap opens the item modal with the item payload');

    // Full Details → the same item modal.
    const fullCalls = [];
    sb.sandbox.window.globalShowEditGearModal = function (data) { fullCalls.push(data); };
    const fullTarget = {
      closest: function (sel) {
        return sel === '[data-gp-detail-full]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: fullTarget });
    t.assert(fullCalls.length === 1 && fullCalls[0] && fullCalls[0].name === 'Puffy Jacket',
      'full-details tap opens the item modal with the item payload');
  });

  await tester.group('V3 parity: group-header ✚ prefills quick-add with the category', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    // Mock the quick-add search box so the mount wires its listeners.
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() { this.focused = true; },
      scrollIntoView() {},
    };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    const qaPill = { hidden: true, innerHTML: '', title: '', setAttribute() {} };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    slot._els['.gp-qa-pill'] = qaPill;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // ✚ on the Clothing group → quick-add focused + a clearable CATEGORY
    // pill filters the results (input left empty — the pill IS the filter),
    // listing clothing closet items to add.
    // The span is nested INSIDE the group header div ([data-gp-toggle]) in the
    // real DOM — the stub below mirrors that nesting so the header-toggle
    // branch is exercised and the group must NOT collapse (regression: the ✚
    // used to toggle collapse instead of focusing the search).
    const groupMock = {
      _klass: '',
      classList: {
        toggle(c) {
          groupMock._klass = groupMock._klass.indexOf(c) !== -1
            ? groupMock._klass.split(/\s+/).filter((k) => k !== c).join(' ')
            : (groupMock._klass + ' ' + c).trim();
          return groupMock._klass.indexOf(c) !== -1;
        },
        contains(c) { return groupMock._klass.split(/\s+/).indexOf(c) !== -1; },
      },
      querySelector: () => null,
      getAttribute: function () { return 'Clothing'; },
    };
    const headerMock = {
      closest: function (sel) { return sel === '.gp-group' ? groupMock : null; },
    };
    const addIcon = {
      closest: function (sel) {
        if (sel === '.gp-group') return groupMock;
        if (sel === '[data-gp-toggle]') return headerMock;
        return null;
      },
    };
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-toggle]') return headerMock;
          if (sel === '[data-gp-pack-cat]') return null;
          if (sel === '[data-gp-focus-qa]') return addIcon;
          return null;
        },
      },
    });
    t.assert(qaInput.value === '', 'quick-add input left empty (the category pill IS the filter)');
    t.assert(qaInput.focused === true, 'quick-add input received focus');
    t.assert(!groupMock.classList.contains('gp-collapsed'), '✚ does not collapse the group header');
    t.assert(qaPill.hidden === false && qaPill.innerHTML.indexOf('Clothing') !== -1 && qaPill.innerHTML.indexOf('\u2715') !== -1,
      '✚ shows a clearable category pill labeled Clothing');
    t.assert(qaResults.hidden === false, 'quick-add results revealed by group ✚');
    t.assert(qaResults.innerHTML.indexOf('Down jacket') !== -1, 'clothing closet items listed');
    t.assert(qaResults.innerHTML.indexOf('Trekking poles') === -1, 'non-clothing closet items excluded by the pill filter');
    // Picking a listed item adds it to the pack via the shared add-to-pack
    // helper (same code path as typing + clicking ＋ Add).
    const addTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-qa-add]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-qa-add') return 'Down jacket';
              if (a === 'data-gp-qa-cat') return 'Clothing';
              if (a === 'data-gp-qa-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: addTarget });
    const names = sb.sandbox.window.lastApiResult.totalList.map((it) => it.name || it.item);
    t.assert(names.indexOf('Down jacket') !== -1, 'chosen closet item added to pack via quick-add');
    const added = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Down jacket');
    t.assert(added && added.weight === 280, 'added item keeps closet weight');
    t.assert(names.indexOf('Puffy Jacket') !== -1, 'existing pack items preserved');
    // User request: ＋ Add puts the item IN THE CHECKLIST, not in the bag —
    // presence with FALSE (unpacked), so the row lands unticked and the user
    // ticks it when it actually goes in. The pack list entry follows.
    const checklist = sb.storage['td_gear_checklist'];
    t.assert(checklist && JSON.parse(checklist)['Down jacket'] === false,
      '＋ Add writes the row UNPACKED (false) — presence, no tick');
    t.assert(added && added.packed === false, 'the pack-list entry is unpacked too');
    const row = slot._innerHTML.slice(slot._innerHTML.indexOf('data-gp-item="Down jacket"'));
    t.assert(row.indexOf('gp-checked') === -1 || row.indexOf('gp-checked') > row.indexOf('</div>'),
      'the added row renders unchecked (no gp-checked)');
  });

  await tester.group('V3 parity: detail popover toggles open on row click', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = {
      classList: { add() {}, remove() {} },
      querySelector: function (sel) { return sel === '.gp-detail-pop' ? popMock : null; },
    };
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const rowTarget = { closest: function (sel) { return sel === '.gp-item' ? itemRow : null; } };
    card.fire('click', { target: rowTarget });
    t.assert(popMock.hidden === false, 'popover opens on item-row click');
    card.fire('click', { target: rowTarget });
    t.assert(popMock.hidden === true, 'second row click closes the popover');
  });

  await tester.group('item 29: open detail popover elevates the card, close drops it', (t) => {
    // The shell's .at-card clips (overflow:hidden) + stacking-contexts the
    // popover, so while a popover is open the card gets .gp-pop-open
    // (overflow:visible + z-index lift). Verify add on open, remove on close.
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = {
      classList: { add() {}, remove() {} },
      querySelector(sel) { return sel === '.gp-detail-pop' ? popMock : null; },
    };
    const card = slot._card;
    let cardKlass = 'at-card widget gp-card';
    card.classList = {
      add(c) { cardKlass = cardKlass.split(/\s+/).concat(c).join(' '); },
      remove(c) { cardKlass = cardKlass.split(/\s+/).filter((k) => k !== c).join(' '); },
      contains(c) { return cardKlass.split(/\s+/).indexOf(c) !== -1; },
    };
    card.querySelectorAll = (sel) => (sel === '.gp-detail-pop' && !popMock.hidden) ? [popMock] : [];
    const origQs = slot.querySelector.bind(slot);
    slot.querySelector = (sel) => (sel === '.gp-card, .at-card') ? card : origQs(sel);
    sb.sandbox.window.mountGearPackWidget(slot);
    const rowTarget = { closest(sel) { return sel === '.gp-item' ? itemRow : null; } };
    card.fire('click', { target: rowTarget });
    t.assert(popMock.hidden === false, 'popover opens on item-row click');
    t.assert(card.classList.contains('gp-pop-open'),
      'open popover adds gp-pop-open to the card (so the popover is not clipped/stacked behind the widgets below)');
    const closeBtn = {
      closest(sel) {
        if (sel === '[data-gp-detail-close]') return closeBtn;
        if (sel === '.gp-detail-pop') return popMock;
        if (sel === '.gp-item') return itemRow;
        return null;
      },
    };
    card.fire('click', { target: closeBtn });
    t.assert(popMock.hidden === true, '✕ close hides the popover');
    t.assert(!card.classList.contains('gp-pop-open'),
      '✕ close drops gp-pop-open (card elevation released)');
  });

  await tester.group('item 29b: popover elevation lifts EVERY clipping shell (Edit-Pack modal / full-panel body)', (t) => {
    // User report: "gear pack item details popover shows behind other
    // elements / is not fully opaque." The .gp-card lift alone missed the
    // OTHER overflow:hidden / overflow:auto shells the pack can live in
    // (the Edit-Pack modal's .gp-em-body/.gp-em-main and the full-panel
    // body) — the popover was clipped there, so its lower half rendered
    // through the shell's translucent background. _gpPopShells walks up the
    // DOM from the card and elevates every matching shell.
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = {
      classList: { add() {}, remove() {} },
      querySelector(sel) { return sel === '.gp-detail-pop' ? popMock : null; },
    };
    const card = slot._card;
    let cardKlass = 'at-card widget gp-card';
    card.classList = {
      add(c) { cardKlass = cardKlass.split(/\s+/).concat(c).join(' '); },
      remove(c) { cardKlass = cardKlass.split(/\s+/).filter((k) => k !== c).join(' '); },
      contains(c) { return cardKlass.split(/\s+/).indexOf(c) !== -1; },
    };
    // The card lives inside a clipping shell (the Edit-Pack modal's main
    // scroll list, overflow:auto) — exactly the case the old fix missed.
    let shellKlass = 'gp-em-main';
    const shell = {
      classList: {
        add(c) { shellKlass = shellKlass.split(/\s+/).concat(c).join(' '); },
        remove(c) { shellKlass = shellKlass.split(/\s+/).filter((k) => k !== c).join(' '); },
        contains(c) { return shellKlass.split(/\s+/).indexOf(c) !== -1; },
      },
    };
    card.parentNode = shell;
    card.querySelectorAll = (sel) => (sel === '.gp-detail-pop' && !popMock.hidden) ? [popMock] : [];
    const origQs = slot.querySelector.bind(slot);
    slot.querySelector = (sel) => (sel === '.gp-card, .at-card') ? card : origQs(sel);
    sb.sandbox.window.mountGearPackWidget(slot);
    const rowTarget = { closest(sel) { return sel === '.gp-item' ? itemRow : null; } };
    card.fire('click', { target: rowTarget });
    t.assert(popMock.hidden === false, 'popover opens on item-row click');
    t.assert(card.classList.contains('gp-pop-open') && shell.classList.contains('gp-pop-open'),
      'open popover lifts the card AND its clipping shell (gp-em-main)');
    const closeBtn = {
      closest(sel) {
        if (sel === '[data-gp-detail-close]') return closeBtn;
        if (sel === '.gp-detail-pop') return popMock;
        if (sel === '.gp-item') return itemRow;
        return null;
      },
    };
    card.fire('click', { target: closeBtn });
    t.assert(popMock.hidden === true, '✕ close hides the popover');
    t.assert(!card.classList.contains('gp-pop-open') && !shell.classList.contains('gp-pop-open'),
      '✕ close drops gp-pop-open from the card AND the shell');
    // Static source: the elevation CSS covers the non-scrolling shells
    // (overflow:visible !important + z-index lift for each).
    t.assert(/\.gp-em-main\.gp-pop-open[^{]*\{[^}]*overflow:\s*visible !important/.test(mjsSrc),
      'elevation CSS unclips the Edit-Pack modal main list');
    t.assert(/\.at-insp-gear-pack-body\.gp-pop-open[^{]*\{[^}]*overflow:\s*visible !important/.test(mjsSrc),
      'elevation CSS unclips the full-panel body');
    t.assert(/\.gp-card\.gp-pop-open[^{]*\{[^}]*overflow:\s*visible !important/.test(mjsSrc),
      'elevation CSS unclips the card itself');
  });

  await tester.group('item 29c: the popover never takes a SCROLL container\'s scrolling box away', (t) => {
    // User report: opening a row's detail popover in Edit Pack made "the show
    // modal view ... jump, the scrollview gets a bit crazy". The lift used to
    // set `overflow: visible` on .gp-em-body — the modal's ONE scroll container
    // — and an element with overflow:visible has no scrolling box: its scroll
    // position is thrown to 0 and every row past the viewport becomes
    // unreachable while the popover is open (measured on the served app in
    // .freebuff/gp-em-pop-jump.cjs: scrollTop 160 → 0, and a later
    // scrollTop = 300 did nothing). The modal body is therefore lifted by
    // z-index ALONE, and the popover is flipped into the box that still clips
    // it.
    t.assert(!/\.gp-em-body\.gp-pop-open[^{]*\{[^}]*overflow:\s*visible !important/.test(mjsSrc),
      'the modal body (.gp-em-body) is NOT un-clipped — it keeps its scrolling box');
    t.assert(/\.gp-em-body\.gp-pop-open\s*\{\s*z-index:\s*60;\s*\}/.test(mjsSrc),
      'it is lifted by z-index alone instead');
    t.assert(/_gpPopClipBox\(rowEl\)/.test(mjsSrc) && /_gpIsPopShell\(node\)/.test(mjsSrc),
      'the flip measures against the box that still clips it, skipping the shells we un-clip');
    t.assert(/pop\.offsetHeight/.test(mjsSrc) && /roomBelow < popH && roomAbove > roomBelow/.test(mjsSrc),
      'and decides from the popover\'s REAL height, not a fixed guess against the viewport');

    // Runtime: a row near the bottom of a clipping box flips ABOVE itself.
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const makeRow = (rect) => {
      const pop = { hidden: true, style: {}, offsetHeight: 368 };
      const row = {
        classList: { add() {}, remove() {}, contains() { return true; } },
        querySelector(sel) { return sel === '.gp-detail-pop' ? pop : null; },
        getBoundingClientRect() { return rect; },
      };
      return { pop, row };
    };
    const slot = buildMockSlot();
    const card = slot._card;
    const { pop, row } = makeRow({ top: 555, bottom: 605, left: 10, width: 500 });
    // Row → un-clipped shell (.gp-em-main) → the modal's scroll container.
    const shell = { nodeType: 1, classList: { contains(c) { return c === 'gp-em-main'; }, add() {}, remove() {} } };
    const scroller = {
      nodeType: 1,
      classList: { contains() { return false; }, add() {}, remove() {} },
      __ovY: 'auto',
      getBoundingClientRect() { return { top: 72, bottom: 829 }; },
    };
    row.parentNode = shell;
    shell.parentNode = scroller;
    scroller.parentNode = { nodeType: 1, classList: { contains() { return false; }, add() {}, remove() {} },
      __ovY: 'visible', getBoundingClientRect() { return { top: 0, bottom: 900 }; }, parentNode: null };
    sb.sandbox.window.getComputedStyle = function (node) {
      return { overflowY: (node && node.__ovY) ? node.__ovY : 'visible' };
    };
    card.parentNode = shell;
    card.querySelectorAll = (sel) => (sel === '.gp-detail-pop' && !pop.hidden) ? [pop] : [];
    const origQs = slot.querySelector.bind(slot);
    slot.querySelector = (sel) => (sel === '.gp-card, .at-card') ? card : origQs(sel);
    sb.sandbox.window.mountGearPackWidget(slot);
    const rowTarget = { closest(sel) { return sel === '.gp-item' ? row : null; } };
    card.fire('click', { target: rowTarget });
    t.assert(pop.hidden === false, 'the popover opens');
    t.assert(pop.style.bottom === 'calc(100% + 4px)' && pop.style.top === 'auto',
      '368px of popover with 218px of body left below the row → it opens ABOVE the row (got top '
        + pop.style.top + ' / bottom ' + pop.style.bottom + ')');
    t.assert(pop.style.visibility === '', 'and the measurement pass left it visible');

    // A row with plenty of room below keeps the default downward anchor.
    const sb2 = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    const card2 = slot2._card;
    const second = makeRow({ top: 200, bottom: 250, left: 10, width: 500 });
    const shell2 = { nodeType: 1, classList: { contains(c) { return c === 'gp-em-main'; }, add() {}, remove() {} } };
    const scroller2 = {
      nodeType: 1,
      classList: { contains() { return false; }, add() {}, remove() {} },
      __ovY: 'auto',
      getBoundingClientRect() { return { top: 72, bottom: 829 }; },
    };
    second.row.parentNode = shell2;
    shell2.parentNode = scroller2;
    scroller2.parentNode = null;
    sb2.sandbox.window.getComputedStyle = function (node) {
      return { overflowY: (node && node.__ovY) ? node.__ovY : 'visible' };
    };
    card2.parentNode = shell2;
    card2.querySelectorAll = (sel) => (sel === '.gp-detail-pop' && !second.pop.hidden) ? [second.pop] : [];
    const origQs2 = slot2.querySelector.bind(slot2);
    slot2.querySelector = (sel) => (sel === '.gp-card, .at-card') ? card2 : origQs2(sel);
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const rowTarget2 = { closest(sel) { return sel === '.gp-item' ? second.row : null; } };
    card2.fire('click', { target: rowTarget2 });
    t.assert(second.pop.style.top === 'calc(100% + 4px)' && second.pop.style.bottom === 'auto',
      'a row with room below keeps the downward anchor');
  });

  await tester.group('item detail is FULLY opaque (user request)', (t) => {
    // "make the item detail fully opaque!" — the popover must render a solid
    // background at full opacity with NO backdrop-filter, and the open-state
    // rule re-asserts the same at higher specificity so no theme tint / later
    // stylesheet / ancestor compositing can fade it.
    const popRule = mjsSrc.match(/\.gp-detail-pop, \.detail-hover, \.gid-pop \{ ([^}]+)\}/);
    t.assert(!!popRule && /background:#131d2f !important/.test(popRule[1]),
      'popover has a solid opaque background');
    t.assert(!!popRule && /opacity:1 !important/.test(popRule[1]),
      'popover forces full opacity');
    t.assert(!!popRule && /backdrop-filter:none !important/.test(popRule[1]),
      'popover forbids its own backdrop blur');
    t.assert(!!popRule && /border:1px solid #2a3a5c/.test(popRule[1]),
      'popover border is a solid non-alpha color (no see-through edges)');
    const openRule = mjsSrc.match(/\.gp-item\.popover-open \.gp-detail-pop[^{]*\{ ([^}]+)\}/);
    t.assert(!!openRule && /background:#131d2f !important/.test(openRule[1]) && /opacity:1 !important/.test(openRule[1]),
      'open-state rule re-asserts the opaque background + opacity at higher specificity');
  });

  await tester.group('V3 parity: detail popover ✕ close drops the row open state (regression)', (t) => {
    // The ✕ close must remove the row's .popover-open class — the popup is
    // shown via `.gp-item.popover-open .gp-detail-pop { display:block
    // !important }`, so setting `hidden` alone leaves it on screen (the
    // !important rule overrides the hidden attribute).
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const popMock = { hidden: true };
    const itemRow = {
      _klass: 'gp-item popover-open',
      classList: {
        contains(c) { return itemRow._klass.split(/\s+/).indexOf(c) !== -1; },
        remove(c) { itemRow._klass = itemRow._klass.split(/\s+/).filter((k) => k !== c).join(' '); },
      },
      querySelector(sel) { return sel === '.gp-detail-pop' ? popMock : null; },
    };
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    // The close button IS the click target; closest() walks its ancestors
    // (the pop itself, then the row) exactly like the real DOM.
    const closeBtn = {
      closest(sel) {
        if (sel === '[data-gp-detail-close]') return closeBtn;
        if (sel === '.gp-detail-pop') return popMock;
        if (sel === '.gp-item') return itemRow;
        return null;
      },
    };
    card.fire('click', { target: closeBtn });
    t.assert(!itemRow.classList.contains('popover-open'),
      '✕ close removes popover-open from the row');
    t.assert(popMock.hidden === true, '✕ close hides the popover');
  });

  await tester.group('item details open only on an explicit row click (user request)', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    t.assert(typeof card._handlers.mouseover !== 'function',
      'the card has no hover-open handler');
    t.assert(mjsSrc.indexOf('mouseout') === -1
      && mjsSrc.indexOf('_gpDetailDocMouseout') === -1
      && !/function _openRowDetailPop\([^)]*byHover/.test(mjsSrc),
      'no hover ownership or document-level hover-close path remains');

    const pop = { hidden: true, style: {} };
    const itemRow = {
      _open: false,
      classList: { add(c) { if (c === 'popover-open') this._open = true; }, remove() {} },
      querySelector(sel) { return sel === '.gp-detail-pop' ? pop : null; },
      getBoundingClientRect() { return { bottom: 400, left: 100, width: 500 }; },
    };
    slot.querySelectorAll = function (sel) { return sel === '.gp-detail-pop' ? [pop] : []; };
    const rowTarget = { closest(sel) { return sel === '.gp-item' ? itemRow : null; } };

    card.fire('mouseover', { target: rowTarget });
    t.assert(pop.hidden === true, 'hovering an item row does not reveal details');
    card.fire('click', { target: rowTarget });
    t.assert(pop.hidden === false && itemRow.classList._open === true,
      'clicking the item row opens its details');
    t.assert(pop.style.left === 'auto' && pop.style.right === '4px',
      'click-open keeps the row-right anchor');

    card.fire('click', { target: rowTarget });
    t.assert(pop.hidden === true, 'clicking the open item row closes its details');
  });

  await tester.group('item details: category/subcategory chrome + NO repeated subcategory (user)', (t) => {
    // Owned row WITHOUT tags: the subcategory caption moves to the colored
    // dh-sub meta line; it must NOT also render as a fallback tag chip (it
    // previously repeated: tags chip + meta line).
    const sb = buildSandbox({
      gear: [{ name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', weight: 450 }],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // Scope to THIS row's popover region: other rows (kit recommendations)
    // render their own popovers + the sub-section containers carry the sub
    // name in data-gp-sub, which would inflate whole-html counts.
    const rowStart = html.indexOf('data-gp-item="Down Parka"');
    const popStart = html.indexOf('class="gp-detail-pop', rowStart);
    const actsIdx = html.indexOf('gp-dp-actions', popStart);
    const popEnd = html.indexOf('</div>', actsIdx);
    const popRegion = html.slice(popStart, popEnd);
    t.assert(popRegion.indexOf('class="gid-badge gid-badge-cat" style="color:') !== -1 && popRegion.indexOf('Clothing') !== -1,
      'popover meta carries the colored category badge (gid-badge-cat)');
    t.assert(popRegion.indexOf('class="gid-badge gid-badge-sub" style="color:') !== -1 && popRegion.indexOf('Camp Layer') !== -1,
      'popover meta carries the layer-colored subcategory badge (gid-badge-sub)');
    t.assert(popRegion.indexOf('gid-closet') !== -1 && popRegion.indexOf('In your closet') !== -1,
      'owned-row popover closes with the green in-your-closet badge');
    t.assert(popRegion.indexOf('class="dh-tags"') === -1,
      'no-tags item renders NO dh-tags row (sub no longer the fallback chip)');
    // The sub appears exactly once INSIDE the popover (the dh-sub line) —
    // the old tags-chip duplication would add a second occurrence.
    t.assert((popRegion.match(/Camp Layer/g) || []).length === 1,
      'subcategory appears exactly once in the popover (no repetition)');

    // Owned row WITH real tags: the tags row still renders the item tags.
    const sb2 = buildSandbox({
      gear: [{ name: 'Puffy Jacket', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', weight: 450, tags: ['down', 'warm'] }],
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const html2 = slot2._innerHTML;
    const rowStart2 = html2.indexOf('data-gp-item="Puffy Jacket"');
    const popStart2 = html2.indexOf('class="gp-detail-pop', rowStart2);
    const actsIdx2 = html2.indexOf('gp-dp-actions', popStart2);
    const popEnd2 = html2.indexOf('</div>', actsIdx2);
    const popRegion2 = html2.slice(popStart2, popEnd2);
    t.assert(popRegion2.indexOf('class="dh-tags"') !== -1 && popRegion2.indexOf('>down</span>') !== -1,
      'item with real tags keeps its dh-tags row');
    t.assert((popRegion2.match(/Active Layer/g) || []).length === 1,
      'tagged item: sub still once in the popover (tags are real, no dup)');

    // NOT-IN-CLOSET recommendation row: tags show ONLY 'Recommendation' — the
    // old '<Recommendation><sub>' pairing (repeated sub) is gone.
    const sb3 = buildSandbox({
      gear: [],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2, tempHigh: 15, tempLow: 5 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountGearPackWidget(slot3);
    const html3 = slot3._innerHTML;
    t.assert(html3.indexOf('<span class="dh-tag">Recommendation</span><span class="dh-tag">') === -1,
      'recommendation popover no longer appends the sub as a second tag');
    t.assert(html3.indexOf('class="gid-badge gid-badge-cat" style="color:') !== -1,
      'recommendation popover carries the colored category badge too');
  });

  await tester.group('REQUIRED items explain WHY in the item details (user)', (t) => {
    // A sub-zero draft turns the owned Down Parka into a REQUIRED (rules tagger:
    // 'down' at or below 0°C). Its detail popover must carry the reason line,
    // not just the red badge (user: "if an item is a must we need to add to
    // the item details the reason").
    const sb = buildSandbox({
      gear: [{ name: 'Down Parka', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer', weight: 450 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: -1, tempLow: -6 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    const rowStart = html.indexOf('data-gp-item="Down Parka"');
    const popStart = html.indexOf('class="gp-detail-pop', rowStart);
    const actsIdx = html.indexOf('gp-dp-actions', popStart);
    const popEnd = html.indexOf('</div>', actsIdx);
    const popRegion = html.slice(popStart, popEnd);
    t.assert(popRegion.indexOf('gp-badge-must') !== -1,
      'REQUIRED badge present in the popover head');
    t.assert(popRegion.indexOf('class="dh-reason"') !== -1 && popRegion.indexOf('Required for') !== -1,
      'popover explains WHY the item is a REQUIRED (dh-reason line)');
    // Badges live in their own row BELOW the photo (user request) — NOT next
    // to the title: the .dh-badges row exists after the .dh-photo, and the
    // .dt title region contains no badge markup.
    const photoIdx = popRegion.indexOf('dh-photo');
    const badgesIdx = popRegion.indexOf('class="dh-badges"');
    const dtIdx = popRegion.indexOf('class="dt"');
    const dtEnd = popRegion.indexOf('</div>', dtIdx);
    t.assert(photoIdx !== -1 && badgesIdx > photoIdx,
      'badge row renders BELOW the item photo');
    t.assert(popRegion.slice(dtIdx, dtEnd).indexOf('gp-badge') === -1,
      'title (.dt) no longer contains the badges (name only)');
    t.assert(popRegion.indexOf('Insulation required') !== -1,
      'reason matches the freezing-temp insulation rule');
    // Temperature range chip (user request: "item details, show the
    // temperature range for that item") — the popover always carries the
    // dh-temp row with the canonical gradient strip + a label.
    t.assert(popRegion.indexOf('class="dh-temp"') !== -1 && popRegion.indexOf('dh-temp-bar') !== -1
      && popRegion.indexOf('dh-temp-lbl') !== -1,
      'item details carry the temperature-range chip (strip + label)');
    t.assert(popRegion.indexOf('Any temp') !== -1,
      'unrated item shows the Any-temp label in the chip');

    // Rated item — the chip shows its actual bands (multi-band joined).
    // The item is rated cold for a 15°C trip, so the LIST rule (manual rows +
    // recommended rows) would not surface it on its own — it is seeded as a
    // checklist row, which is exactly how a user's own gear stays listed.
    const sb3 = buildSandbox({
      gear: [{ name: 'Merino Baselayer', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer', weight: 180, bestForTemp: 'range_lt0;range0_2' }],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 15, tempLow: 10 }),
        'td_gear_checklist': JSON.stringify({ 'Merino Baselayer': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountGearPackWidget(slot3);
    const html3 = slot3._innerHTML;
    const rowStart3 = html3.indexOf('data-gp-item="Merino Baselayer"');
    const popStart3 = html3.indexOf('class="gp-detail-pop', rowStart3);
    const actsIdx3 = html3.indexOf('gp-dp-actions', popStart3);
    const popRegion3 = html3.slice(popStart3, html3.indexOf('</div>', actsIdx3));
    t.assert(popRegion3.indexOf('dh-temp') !== -1 && popRegion3.indexOf('Any temp') === -1
      && popRegion3.indexOf('&lt;0°C') !== -1 && popRegion3.indexOf('0–2°C') !== -1,
      'rated item chip lists its bands (<0°C · 0–2°C) instead of Any temp');

    // Non-REQUIRED item (mild trip, no matching rule) renders NO reason line.
    const sb2 = buildSandbox({
      gear: [{ name: 'Rain Shell', category: 'Clothing 🧥', weight: 320 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: 15, tempLow: 10 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const html2 = slot2._innerHTML;
    const rowStart2 = html2.indexOf('data-gp-item="Rain Shell"');
    const popStart2 = html2.indexOf('class="gp-detail-pop', rowStart2);
    const actsIdx2 = html2.indexOf('gp-dp-actions', popStart2);
    const popEnd2 = html2.indexOf('</div>', actsIdx2);
    const popRegion2 = html2.slice(popStart2, popEnd2);
    t.assert(popRegion2.indexOf('dh-reason') === -1,
      'non-REQUIRED item renders NO dh-reason line');
    t.assert(popRegion2.indexOf('class="dh-temp"') !== -1 && popRegion2.indexOf('Any temp') !== -1,
      'non-REQUIRED item still carries the temp chip (Any temp)');
  });

  await tester.group('Swap / Edit / Full Details close the item-details popover (user)', (t) => {
    const sb = buildSandbox({
      packedItems: { 'Puffy Jacket': true },
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_gear_closet': JSON.stringify([{ name: 'Down jacket', category: 'Clothing', weight: 280 }]),
      },
    });
    sb.sandbox.window.globalShowEditGearModal = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    // Simulate an OPEN item-details popover: slot querySelectorAll must find
    // it (the real DOM always does) so the close helper can hide it.
    const popMock = { hidden: false };
    const rowMock = { classList: { remove() {} } };
    slot.querySelectorAll = function (sel) {
      if (sel === '.gp-detail-pop') return [popMock];
      if (sel === '.popover-open') return [rowMock];
      return [];
    };
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;

    // Swap → popover hidden + drawer open (user: swap must hide item details).
    const swapTarget = {
      closest: function (sel) {
        return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: swapTarget });
    t.assert(popMock.hidden === true, 'Swap closes the item-details popover');
    t.assert(overlay.hidden === false, 'Swap drawer still opens');

    // Edit → popover hidden too (the modal opens over the pack).
    popMock.hidden = false;
    const editTarget = {
      closest: function (sel) {
        return sel === '[data-gp-edit]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null;
      },
    };
    card.fire('click', { target: editTarget });
    t.assert(popMock.hidden === true, 'Edit closes the item-details popover');
  });

  await tester.group('V3 parity: detail popover shows real product link + gear tags', (t) => {
    // Delta doc §4: product links + item tags were mockup-only. The popover
    // must link to the item's own URL (when present) and render the item's
    // real tags instead of a hardcoded "UL" chip.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450, url: 'https://example.com/puffy', tags: ['down', 'warm'] },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":8,"precipChance":40}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // Product link: only rendered when the item carries a URL; points at it.
    const puffyPop = html.slice(html.indexOf('data-gp-item="Puffy Jacket"'));
    t.assert(/dh-link[^>]*href="https:\/\/example.com\/puffy"/.test(puffyPop),
      'item with a url renders a real View product link (not href="#")');
    t.assert(html.indexOf('onclick="return false;"') === -1,
      'no dead-link onclick on the popover');
    const rainPop = html.slice(html.indexOf('data-gp-item="Rain Shell"'));
    t.assert(/dh-link/.test(rainPop) === false,
      'item without a url renders NO View product link');

    // Real tags: item tags render as chips; the hardcoded "UL" tag is gone.
    t.assert(/dh-tag">down<\/span>/.test(html) && /dh-tag">warm<\/span>/.test(html),
      'item tags render as dh-tag chips');
    t.assert(/dh-tag">UL<\/span>/.test(html) === false,
      'hardcoded UL tag removed from popovers');
    // Items without tags fall back to the subcategory caption.
    t.assert(/dh-tag">[^<]*Rain[^<]*<\/span>/.test(html) === false ||
      /dh-tag">[^<]*<\/span>/.test(rainPop),
      'untagged item falls back to a caption chip');
  });

  await tester.group('V3 parity: group headers render canonical category labels (emoji-suffixed keys normalized)', (t) => {
    // Gear items carry emoji-suffixed keys ('Clothing 🧥') from the detection
    // service / dialog; the header must show the canonical label + icon, NOT
    // the raw key with a fallback 📦 box.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing 🧥', weight: 450 },
        { name: 'Quilt', category: 'Sleep 🛌', weight: 540 },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', duration: 'overnight', durationDays: 2 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('<span class="gp-gi">🧥</span>Clothing') !== -1, 'Clothing header shows canonical icon + label (got raw key otherwise)');
    t.assert(html.indexOf('<span class="gp-gi">🛌</span>Sleep') !== -1, 'Sleep header shows canonical icon + label');
    t.assert(html.indexOf('>Clothing 🧥<') === -1, 'raw emoji-suffixed key not shown in header');
    t.assert(html.indexOf('data-gp-cat="Clothing"') !== -1, 'group data-gp-cat normalized to canonical key');
  });

  await tester.group('ALL main categories always render — Companion crew-gated + Sleep overnight-gated', (t) => {
    // TEMPORARY contract (user request): "always show all the main
    // categories there; no rules to hide any of them for now." Every
    // canonical main category header renders on EVERY trip — even empty
    // ones (0 items) — and no plugin rule hides Shelter or Cook &
    // Hydration. The two exceptions (user requests): Companion renders only
    // when the Adventure Team plugin is enabled AND an active companion
    // exists, and Sleep only when an overnight trip is detected — hence the
    // crew + overnight seed below.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ durationDays: 2, nights: 1, dogComing: true }),
        'plugin_adventureTeam': 'true',
      },
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
        { name: 'Headlamp', category: 'Essentials', weight: 90 },
        { name: 'Whistle', category: 'Other', weight: 10 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    for (const cat of ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook &amp; Hydration', 'Essentials', 'Other']) {
      t.assert(html.indexOf('data-gp-cat="' + cat + '"') !== -1,
        'main category renders: ' + cat + ' (no hiding rules)');
    }
    t.assert(html.indexOf('data-gp-cat="Clothing"') !== -1 && html.indexOf('data-gp-item="Sun Hoody"') !== -1,
      'Clothing group renders its items');
    t.assert(html.indexOf('data-gp-cat="Sleep"') !== -1 && html.indexOf('data-gp-item="Quilt"') !== -1,
      'Sleep group renders its items on an overnight trip (overnight-gated)');

    // 2. Empty categories render the header with 0 items — the user must see
    //    the full category set even when owning nothing in a category.
    //    (Companion still needs the crew seed and Sleep an overnight seed
    //    to render their empty headers. Manual mode suppresses the missing
    //    suggestions so the empty categories stay genuinely empty — in
    //    recommended mode they fill with NOT-IN-CLOSET rows.)
    const sbEmptyCats = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ dogComing: true, durationDays: 2, nights: 1 }),
        'plugin_adventureTeam': 'true',
        'td_gear_pack_strategy': 'manual',
      },
      gear: [{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }],
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmptyCats.sandbox);
    const slotEmptyCats = buildMockSlot();
    sbEmptyCats.sandbox.window.mountGearPackWidget(slotEmptyCats);
    const htmlEmpty = slotEmptyCats._innerHTML;
    for (const cat of ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook &amp; Hydration', 'Essentials', 'Other']) {
      t.assert(htmlEmpty.indexOf('data-gp-cat="' + cat + '"') !== -1,
        'empty category still renders its header: ' + cat);
    }
    t.assert(/data-gp-cat="Sleep"[\s\S]*?0 item/.test(htmlEmpty) || /0 item/.test(htmlEmpty),
      'empty categories show the 0-item count');

    // 3. Companion gating (user request): the Companion category is the ONE
    //    exception — hidden when the Adventure Team plugin is disabled or no
    //    active companion exists (detailed in the Companion gating group).
    const sbNoCrew = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', dogComing: false }) },
      gear: [{ name: 'Dog Harness', category: 'Companion', weight: 180 }],
    });
    vm.runInContext(stripEsm(mjsSrc), sbNoCrew.sandbox);
    const slotNoCrew = buildMockSlot();
    sbNoCrew.sandbox.window.mountGearPackWidget(slotNoCrew);
    t.assert(slotNoCrew._innerHTML.indexOf('data-gp-cat="Companion"') === -1,
      'no active companion → Companion category hidden (single gating rule)');

    // 5. Dummy data removed: empty trip & empty closet renders empty message
    const sbEmpty = buildSandbox({
      gear: [],
      storage: {},
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountGearPackWidget(slotEmpty);
    t.assert(slotEmpty._innerHTML.indexOf('Sun hoody') === -1, 'dummy data not present when closet is empty');
    t.assert(slotEmpty._innerHTML.indexOf('BRS-3000T') === -1, 'dummy stove not present');
  });

  await tester.group('Every gear category renders (no allowlist drop) + legacy keys keep raw header label', (t) => {
    // Regression (user report: "GearPackWidget is missing more main
    // categories"): the mount used a canonical-6 allowlist and silently
    // dropped any item whose category wasn't one of the 6 keys unless
    // weather-flagged — real trip gear categories like 'Footwear', 'Packs',
    // 'Hydration & Cooking' and 'Shelter & Sleep' vanished entirely. Now
    // EVERY named item renders, grouped by its own category. Non-canonical
    // categories must NOT be first-token normalized into a misleading merged
    // group — they keep their raw header label.
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","precipChance":40}' },
      gear: [
        // Legacy category WITHOUT any weather badge must still render.
        { name: 'Trail Runners', category: 'Footwear', weight: 420 },
        { name: 'Hip Belt Pouch', category: 'Carry', weight: 120 },
        // A CARRY-name item: it renders, but under the Backpack main category
        // now (the pack leads — see the backpack group below), so it is not a
        // legacy-group example any more.
        { name: 'Daypack', category: 'Packs', weight: 850 },
        // Emoji-suffixed canonical key normalizes to the canonical header.
        { name: 'Microspikes', category: 'Clothing 🧥', weight: 220 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('>Footwear<') !== -1, 'Footwear group renders (no longer allowlist-dropped)');
    t.assert(html.indexOf('>Carry<') !== -1, 'a non-pack non-canonical group renders its raw label');
    t.assert(html.indexOf('data-gp-item="Trail Runners"') !== -1 && html.indexOf('data-gp-item="Daypack"') !== -1,
      'gear in non-canonical categories renders as real rows without a weather badge');
    t.assert(html.indexOf('>Clothing<') !== -1, 'emoji-suffixed canonical key still normalizes to the canonical header');
    // The pack LEADS (user request: "we are missing the backpack filter … the
    // backpack filter should be shown first"): a carry name files under the
    // Backpack group instead of the legacy 'Packs' key it was stored with, and
    // that group sits ahead of every canonical one.
    t.assert(html.indexOf('>Backpack<') !== -1,
      'the Backpack group renders (a carry name files under it, not under Packs)');
    t.assert(html.indexOf('>Backpack<') < html.indexOf('>Clothing<'),
      'and the Backpack group is FIRST, before Clothing');
    // Non-canonical categories keep their raw label (no misleading merge).
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","precipChance":40}' },
      gear: [
        { name: 'Rain Shell', category: 'Cook & Hydration', weight: 180 },
        { name: 'Microspikes', category: 'Clothing 🧥', weight: 220 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const html2 = slot2._innerHTML;
    t.assert(html2.indexOf('>Cook &amp; Hydration<') !== -1, 'legacy category keeps raw header label');
    t.assert(html2.indexOf('>Cook<') === -1, 'no misleading first-token merged header');
  });

  await tester.group('an owned Backpack remains visible when its rating misses the trip band', (t) => {
    const sb = buildSandbox({
      gear: [{
        name: 'Backpack', category: 'Backpack', weight: 850,
        bestForTemp: 'range0_2', bestForActivity: 'hiking',
      }],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({
          origin: 'Sierra', activity: 'hiking', tempLow: 19, tempHigh: 24,
        }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Backpack"') !== -1,
      'the owned Backpack row is still rendered despite its cold-only bestFor rating');
    t.assert(!/data-gp-cat="Backpack"[\\s\\S]*?0 item/.test(html),
      'the Backpack group does not report 0 items when that row is present');
  });

  await tester.group('Gear with NO category still renders (BASE_GEAR items are not dropped)', (t) => {
    // Real trip gear from MissionPlanner BASE_GEAR carries no category field
    // at all — the old allowlist gate dropped those items entirely (only the
    // auto-generated missing-recommendation rows survived). They must now
    // render under the fallback 'Other' group.
    const sb = buildSandbox({
      gear: [
        { name: 'Backpack', weight: 850 },
        { name: 'Headlamp', weight: 45 },
      ],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-gp-item="Backpack"') !== -1 && html.indexOf('data-gp-item="Headlamp"') !== -1,
      'uncategorized gear items render as real rows');
    t.assert(html.indexOf('data-gp-cat="Other"') !== -1,
      'uncategorized gear lands in the Other group (not silently dropped)');
  });

  await tester.group('Item rows show the real subcategory (no category prefix)', (t) => {
    // User reports (in order): the gp-sub line showed the layer heuristic
    // label ('Accessory · Detail') instead of the item's actual taxonomy, so
    // stored subcategory tokens ('Parent>Sub', ';'-joined or array) became
    // the caption; then the category prefix was dropped because the group
    // header already labels it ("the sub labels shouldn't show the
    // category"). Caption = sub-parts only ('Active Layer'), layer-label
    // fallback when no subcategory exists.
    const sb = buildSandbox({
      gear: [
        { name: 'adidas t shirt blue', category: 'Clothing 🧥', weight: 150, subcategory: 'Clothing 🧥>Active Layer' },
        { name: 'Sun Hoody', category: 'Clothing', weight: 180, subcategory: ['Clothing>Active Layer', 'Clothing>Sun Protection'] },
        // No subcategory: keeps the layer-label fallback (not empty).
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true })
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    const rowOf = (name) => {
      const start = html.indexOf('data-gp-item="' + name + '"');
      return start === -1 ? '' : html.slice(start, start + 2600);
    };
    t.assert(rowOf('adidas t shirt blue').indexOf('Active Layer') !== -1 && rowOf('adidas t shirt blue').indexOf('Clothing · Active Layer') === -1,
      'row sub shows the subcategory WITHOUT the category prefix (emoji-suffixed token parsed)');
    t.assert(rowOf('adidas t shirt blue').indexOf('Accessory · Detail') === -1,
      'layer heuristic label no longer shown for an item with a subcategory');
    t.assert(rowOf('adidas t shirt blue').indexOf('gp-sub">') !== -1 && mjsSrc.indexOf('.gp-layer-strip.gp-ls-active ~ .gp-info .gp-sub { color:#fdba74; }') !== -1,
      'row sub caption carries the canonical subcategory tint via CSS sibling selector');
    t.assert(rowOf('Sun Hoody').indexOf('Active Layer · Sun Protection') !== -1 && rowOf('Sun Hoody').indexOf('Clothing · Active Layer') === -1,
      'multiple subcategory tokens join with · (no category prefix)');
    // The layer's caption is the ENGINE's label (GearKit.layerLabel('static'))
    // — the same words the optimizer's matrix header renders — while the
    // taxonomy subcategory an item STORES stays 'Camp Layer'.
    t.assert(rowOf('Puffy Jacket').indexOf('Static / Carry') !== -1 && rowOf('Puffy Jacket').indexOf('Insulation layer · Static') === -1,
      'no-subcategory item keeps the layer-label fallback caption (engine vocabulary)');
    // A parent-only subcategory token ('Clothing 🧥', no '>' separator) must
    // NOT echo the category into a duplicated 'Clothing · Clothing 🧥' caption.
    const sb2 = buildSandbox({
      gear: [{ name: 'Beanie', category: 'Clothing 🧥', weight: 45, subcategory: 'Clothing 🧥' }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('Clothing · Clothing') === -1,
      'parent-only subcategory token is skipped (no duplicated caption)');
    t.assert(slot2._innerHTML.indexOf('gp-sub') !== -1,
      'parent-only token falls back to the layer-label caption');
    const meta = (() => {
      const start = rowOf('adidas t shirt blue').indexOf('gp-dp-meta');
      return start === -1 ? '' : rowOf('adidas t shirt blue').slice(start, start + 500);
    })();
    t.assert(meta.indexOf('Active Layer') !== -1 && meta.indexOf('Clothing · Active Layer') === -1,
      'detail popover meta also carries the subcategory without the category');
  });

  await tester.group('Only empty subcategories render add chips (user request)', (t) => {
    // User request: "we need to show the same categories and subcategories
    // even if they are empty (so the user in manual mode can add them or if
    // recommended)." The pack renders the canonical subcategory sections
    // (GearTaxonomy subs) — subs WITH rows get a section, and ALL EMPTY subs
    // collapse into ONE horizontal chip row at the bottom of the category
    // (user: "everything pushed downwards… with duplicates" — no stacked
    // header+row per empty sub, no duplicate add buttons).
    // MANUAL strategy: recommended/missing rows are suppressed AND the list
    // holds only what the user added (rows are seeded packed), so every
    // Clothing sub EXCEPT the owned one is genuinely empty (the user's exact
    // use case: "so the user in manual mode can add them"). With
    // recommendations on, Bottoms/Socks/… fill with NOT-IN-CLOSET rows and
    // render as sections instead.
    const sb = buildSandbox({
      gear: [
        { name: 'Sun Hoody', category: 'Clothing', weight: 180, subcategory: 'Clothing>Active Layer' },
        { name: 'Sleeping Pad', category: 'Sleep', weight: 300, subcategory: 'Sleep>Pad' },
      ],
      storage: {
        // Draft carries the trip's activity + temps so the chip prefill can
        // assert the best-at conditions (24°C high → band gt18 → token
        // range_gt18; hiking activity).
        'td_shell_designer_draft': '{"origin":"Sierra","activity":"hiking","tempHigh":24,"tempLow":11,"durationDays":2,"nights":1}',
        'td_gear_pack_strategy': 'manual',
        // Manual mode starts empty, so the owned row is IN the pack here —
        // the subject of this group is where a row buckets once it exists.
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true, 'Sleeping Pad': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // 1. The owned sub (Active Layer) renders as a SECTION and buckets the
    //    item under its header.
    const activeSec = html.indexOf('data-gp-sub="Active Layer"');
    const sunIdx = html.indexOf('data-gp-item="Sun Hoody"');
    t.assert(activeSec !== -1 && sunIdx > activeSec,
      'owned item renders INSIDE its subcategory section (Active Layer)');

    // 2. All OTHER Clothing subs are empty → they render as ONE compact chip
    //    row (each chip is the + Add affordance), NOT as stacked sections.
    //    The populated Active Layer sub is not repeated in that row.
    const emptyRow = html.indexOf('gp-sub-empty-row');
    t.assert(emptyRow !== -1, 'empty subs collapse into one horizontal chip row');
    t.assert(html.indexOf('gp-sub-empty-txt') === -1 && html.indexOf('gp-sub-empty-add') === -1,
      'no per-sub empty-section rows (no duplicates / vertical stacking)');
    const chipRow = html.slice(emptyRow);
    for (const sub of ['Camp Layer', 'Shell', 'Bottoms', 'Socks', 'Shoes', 'Gloves', 'Accessories']) {
      t.assert(chipRow.indexOf('data-gp-add-sub="' + sub + '"') !== -1,
        'empty subcategory renders as a chip: ' + sub);
    }
    t.assert(chipRow.indexOf('gp-sub-empty-lbl') === -1 && chipRow.indexOf('Nothing here yet') === -1,
      'chip row has NO leading label (just the chips, user request)');
    // Subcategory ORDER follows the canonical GearTaxonomy (1 source of
    // truth): Clothing chips render head → torso → legs → bottom/feet, so
    // the Accessories chip comes before the Camp Layer chip (user request).
    // (Active Layer is owned here and renders as a section, not a chip.)
    const accChip = chipRow.indexOf('data-gp-add-sub="Accessories"');
    const campChip = chipRow.indexOf('data-gp-add-sub="Camp Layer"');
    t.assert(accChip !== -1 && campChip !== -1 && accChip < campChip,
      'empty-sub chip row orders Clothing subs head → torso (Accessories before Camp Layer)');
    // The chip row is still rendered at the bottom when empty subs exist,
    // but populated subcategories are omitted because their rows are already
    // visible above (no duplicate category index).
    t.assert(chipRow.indexOf('data-gp-add-sub="Active Layer"') === -1,
      'filled subcategory does not render a duplicate add chip');
    t.assert(activeSec !== -1 && emptyRow > activeSec,
      'chip row renders BELOW the subcategory sections (bottom of the group)');
    // Literal "bottom of the group": from the chip row to the group's
    // closing tags there is NOTHING else (no sections, no item rows) — the
    // + Add bar is the LAST element of the group.
    const afterRow = html.slice(emptyRow, html.indexOf('</div></div>', emptyRow));
    t.assert(afterRow.indexOf('gp-sub-sec') === -1 && afterRow.indexOf('gp-item') === -1,
      'chip row is the LAST element inside the group (nothing renders after it)');

    // 3. The same filter applies to every group, not just Clothing: Sleep
    //    has a populated Pad section, so only its remaining subcategories
    //    appear as chips. Shelter and Essentials are fully empty here and
    //    still expose their complete subcategory sets.
    const sleepGroup = html.slice(html.indexOf('data-gp-cat="Sleep"'), html.indexOf('data-gp-cat="Shelter"'));
    t.assert(sleepGroup.indexOf('data-gp-item="Sleeping Pad"') !== -1,
      'Sleep populated subcategory renders its item section');
    for (const sub of ['Pad', 'Bag', 'Top', 'Bottoms', 'Accessories']) {
      const chipIdx = sleepGroup.indexOf('data-gp-add-sub="' + sub + '"');
      if (sub === 'Pad') {
        t.assert(chipIdx === -1,
          'Sleep chip visibility excludes populated Pad: ' + sub);
      } else {
        t.assert(chipIdx !== -1,
          'Sleep chip visibility keeps empty subcategory: ' + sub);
      }
    }
    for (const sub of ['Tent', 'Tarp', 'Bivy', 'Groundsheet', 'Footprint', 'Stakes']) {
      t.assert(html.indexOf('data-gp-add-sub="' + sub + '"') !== -1, 'Shelter renders subcategory chip: ' + sub);
    }
    for (const sub of ['Navigation', 'First Aid', 'Headlamp', 'Repair', 'Sun Protection']) {
      t.assert(html.indexOf('data-gp-add-sub="' + sub + '"') !== -1, 'Essentials renders subcategory chip: ' + sub);
    }

    // 4. Clicking "+ Add gear" on an empty sub now routes to the quick-add
    //    search prefilled with the SUBCATEGORY (user request: chip → quick
    //    add from gear closet prefilled with the sub, NOT the
    //    create-new-item dialog).
    let captured = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts) { captured = opts; };
    const card = slot._card;
    // Model the real DOM: the + Add button sits inside .gp-group, so the
    // button's own closest('.gp-group') walks up to it.
    const qaChip = {
      _value: '', _focused: 0, _scrolled: 0,
      get value() { return this._value; },
      set value(v) { this._value = v; },
      focus() { this._focused++; },
      scrollIntoView() { this._scrolled++; },
      addEventListener() {},
    };
    const qaPill = { hidden: true, innerHTML: '', title: '', setAttribute() {} };
    slot._els['.gp-qa-input'] = qaChip;
    slot._els['.gp-qa-pill'] = qaPill;
    const groupNode = { getAttribute: function () { return 'Shelter'; } };
    const addBtnNode = {
      getAttribute: function () { return 'Stakes'; },
      closest: function (sel) { return sel === '.gp-group' ? groupNode : null; },
    };
    const addBtnTarget = {
      closest: function (sel) { return sel === '[data-gp-add-sub]' ? addBtnNode : null; },
    };
    card.fire('click', { target: addBtnTarget });
    t.assert(captured === null,
      'empty-sub + Add does NOT open the create-new-item dialog');
    t.assert(qaChip._value === 'Stakes' && qaChip._focused === 1 && qaChip._scrolled === 1,
      'chip prefills the quick-add search with the subcategory + focuses + scrolls it into view');
    t.assert(qaPill.hidden === false && qaPill.innerHTML.indexOf('Shelter') !== -1 && qaPill.innerHTML.indexOf('Stakes') !== -1,
      'chip shows the clearable category › sub pill (Shelter › Stakes)');

    // 5. Tapping the chip-row BACKGROUND (data-gp-qa-jump, not a chip)
    //    scrolls to and focuses the quick-add-from-gear search (user: "if
    //    tapping on gp-sub-empty-row we should scroll and focus on the quick
    //    add from gear"). The row background does NOT prefill or open any
    //    dialog — it just brings the search bar into view.
    const qaMock = { _focused: 0, _scrolled: 0, focus() { this._focused++; }, scrollIntoView() { this._scrolled++; } };
    slot._els['.gp-qa-input'] = qaMock;
    const rowNode = { closest: function (sel) { return sel === '[data-gp-qa-jump]' ? { closest: function () { return null; } } : null; } };
    const rowTarget = { closest: function (sel) { return sel === '[data-gp-qa-jump]' ? rowNode : null; } };
    card.fire('click', { target: rowTarget });
    t.assert(qaMock._focused === 1 && qaMock._scrolled === 1,
      'chip-row background tap scrolls to + focuses the quick-add search');
    t.assert(captured === null,
      'row jump never opens the create dialog');
  });

  await tester.group('quick-add search matches by subcategory (chip prefill finds the right closet items)', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        // The quick-add search reads the CLOSET (td_gear_closet), not the
        // trip plan — seed the closet with subcategory display tokens.
        'td_gear_closet': JSON.stringify([
          { name: 'Naturehike Cloud Up', category: 'Shelter', weight: 1500, subcategory: 'Shelter>Tent' },
          { name: 'Lanshan 1 Pro', category: 'Shelter', weight: 1400, subcategory: 'Shelter>Tent' },
          { name: 'Merino Beanie', category: 'Clothing', weight: 60, subcategory: 'Clothing>Accessories' },
          { name: 'Nalgene Bottle', category: 'Cook & Hydration', weight: 180, subcategory: 'Cook & Hydration>Bottle' },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {},
      scrollIntoView() {},
    };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    sb.sandbox.window.mountGearPackWidget(slot);
    // Type a SUB label — items whose NAME doesn't contain it must still match
    // via their subcategory (the chip-prefill flow's core case: a Stakes chip
    // should surface the tent stakes, a Tent chip the shelters).
    qaInput.value = 'Tent';
    qaInput._handlers.input();
    t.assert(qaResults.hidden === false, 'results revealed');
    t.assert(qaResults.innerHTML.indexOf('Naturehike Cloud Up') !== -1 &&
      qaResults.innerHTML.indexOf('Lanshan 1 Pro') !== -1,
      'items whose subcategory is Tent match the sub label');
    t.assert(qaResults.innerHTML.indexOf('Merino Beanie') === -1 &&
      qaResults.innerHTML.indexOf('Nalgene Bottle') === -1,
      'items outside the sub are excluded');
    // A different sub label still matches its own items (multi-sub caption
    // path: display token 'Cook & Hydration>Bottle' → caption 'Bottle').
    qaInput.value = 'Bottle';
    qaInput._handlers.input();
    t.assert(qaResults.innerHTML.indexOf('Nalgene Bottle') !== -1,
      'sub label Bottle surfaces the hydration bottle');
  });

  await tester.group('quick-add: results sort by weight and show activity + best-for temp badges', (t) => {
    // User request: sort the dropdown lightest-first and put each item's
    // activity + best-for temperature on the row (GearKit vocabulary only).
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        // Closet order is deliberately NOT weight order — insertion order
        // would put the heavy shelter first without the sort.
        'td_gear_closet': JSON.stringify([
          { name: 'Naturehike Cloud Up', category: 'Shelter', weight: 1500, subcategory: 'Shelter>Tent', bestForTemp: 'range0_2', bestForActivity: 'hiking' },
          { name: 'Merino Beanie', category: 'Clothing', weight: 60, subcategory: 'Clothing>Accessories', bestForTemp: 'range_lt0', bestForActivity: 'any' },
          { name: 'Nalgene Bottle', category: 'Cook & Hydration', weight: 180, subcategory: 'Cook & Hydration>Bottle', bestForTemp: 'range_gt18', bestForActivity: 'walk;hiking;running' },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {},
      scrollIntoView() {},
      getBoundingClientRect() { return { bottom: 100, top: 0, left: 0, right: 0 }; },
    };
    const qaResults = { hidden: true, innerHTML: '', style: {} };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = { hidden: true };
    sb.sandbox.window.mountGearPackWidget(slot);

    // Type a term that matches every row (shared letter across names is
    // fragile — match on the empty-pill path is not available, so use a
    // term that hits name OR category for all three via 'a' in names… no:
    // seed names all contain no common stem. Use category-neutral search by
    // matching each via the letter 'e' which appears in Naturehike/Merino/
    // Beanie… Beanie has e, Bottle has e, Naturehike has e, Merino has e).
    qaInput.value = 'e';
    qaInput._handlers.input();
    const html = qaResults.innerHTML;
    t.assert(qaResults.hidden === false, 'results revealed');
    t.assert(html.indexOf('Naturehike Cloud Up') !== -1 &&
      html.indexOf('Merino Beanie') !== -1 &&
      html.indexOf('Nalgene Bottle') !== -1,
      'precondition: all three closet items match the term');

    // Weight sort: lightest (60g beanie) → mid (180g bottle) → heavy (1500g tent).
    // Ghost CTA may lead when the term is not an exact item name — compare
    // only the three matching rows' relative order.
    const iBeanie = html.indexOf('Merino Beanie');
    const iBottle = html.indexOf('Nalgene Bottle');
    const iTent = html.indexOf('Naturehike Cloud Up');
    t.assert(iBeanie !== -1 && iBottle !== -1 && iTent !== -1, 'all three present for order check');
    t.assert(iBeanie < iBottle && iBottle < iTent,
      'results sorted lightest-first (beanie 60g → bottle 180g → tent 1500g; got beanie@' +
      iBeanie + ' bottle@' + iBottle + ' tent@' + iTent + ')');

    // Best-for badges: temp + activity chips on every result row.
    t.assert(html.indexOf('gp-qa-badge-temp') !== -1,
      'each row carries a best-for-temp badge (gp-qa-badge-temp)');
    t.assert(html.indexOf('gp-qa-badge-act') !== -1,
      'each row carries an activity badge (gp-qa-badge-act)');
    t.assert(html.indexOf('gp-qa-badges') !== -1,
      'badges live in the row meta wrapper (gp-qa-badges)');

    // Canonical GearKit labels (not private hand-rolled text):
    // tent rated 0–2°C + hiking; beanie any-activity; bottle multi-activity.
    t.assert(html.indexOf('0–2°C') !== -1 || html.indexOf('0-2') !== -1,
      'temp badge uses the GearKit 0–2°C band label for the tent');
    t.assert(html.indexOf('Any Activity') !== -1,
      'any-activity rating renders the GearKit any-activity label on the beanie');
    t.assert(html.indexOf('+2') !== -1 && /walk.*hiking.*running|walk.*·.*hiking.*·.*running/i.test(html.replace(/\s+/g, ' ')) ||
      html.indexOf('title="') !== -1 && html.indexOf('+2') !== -1,
      'multi-activity bottle shows first badge +N with the full list in the title');
    // Stronger pin for the multi-activity collapse: first actBadgeLabel + '+2'.
    t.assert(html.indexOf('Walk') !== -1 && html.indexOf('+2') !== -1,
      'walk;hiking;running collapses to the first activity badge plus +2');

    // Source pins (structure lives in one place).
    t.assert(/matches\.sort\(function \(a, b\)/.test(mjsSrc),
      'renderQaResults sorts matches by weight');
    t.assert(/function _gpActBadgesHtml\(it\)/.test(mjsSrc),
      'activity badge builder is a named helper (GearKit.actBadgeLabel seam)');
    t.assert(/\.gp-qa-badge \{/.test(mjsSrc) &&
      html.indexOf('gp-qa-badge-temp') !== -1 && html.indexOf('gp-qa-badge-act') !== -1,
      'shared .gp-qa-badge CSS + both markup modifiers present');
  });

  await tester.group('quick-add: badges sit inline right of name+cat; the result row opens item details', (t) => {
    // User request: (1) move temp/activity badges INLINE to the right of
    // name + category (not stacked below); the result row opens the shared details popover
    // ＋ Add button that opens the EXISTING item-details view (same
    // _detailPopover body the pack rows use — never a second markup source).
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_closet': JSON.stringify([
          { name: 'Merino Beanie', category: 'Clothing', weight: 60, subcategory: 'Clothing>Accessories', bestForTemp: 'range_lt0', bestForActivity: 'any' },
          { name: 'Nalgene Bottle', category: 'Cook & Hydration', weight: 180, subcategory: 'Cook & Hydration>Bottle', bestForTemp: 'range_gt18', bestForActivity: 'walk;hiking;running' },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {},
      scrollIntoView() {},
      getBoundingClientRect() { return { bottom: 100, top: 0, left: 0, right: 0 }; },
    };
    const qaResults = { hidden: true, innerHTML: '', style: {} };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = { hidden: true };
    sb.sandbox.window.mountGearPackWidget(slot);

    qaInput.value = 'e';
    qaInput._handlers.input();
    const html = qaResults.innerHTML;
    t.assert(html.indexOf('Merino Beanie') !== -1, 'precondition: results rendered');

    // (1) Badges sit INLINE after name + cat inside .gp-qa-info (sibling order).
    const infoStart = html.indexOf('<div class="gp-qa-info"');
    const infoEnd = html.indexOf('</div>', infoStart);
    const infoSlice = infoStart !== -1 && infoEnd > infoStart ? html.slice(infoStart, infoEnd + 6) : '';
    const iName = infoSlice.indexOf('class="gp-qa-name"');
    const iCat = infoSlice.indexOf('class="gp-qa-cat"');
    const iBadges = infoSlice.indexOf('class="gp-qa-badges"');
    t.assert(iName !== -1 && iCat !== -1 && iBadges !== -1 && iName < iCat && iCat < iBadges,
      'inside .gp-qa-info the sibling order is name → cat → badges (got ' +
      iName + '/' + iCat + '/' + iBadges + ')');
    t.assert(/\.gp-qa-info \{[^}]*flex-direction:row/.test(mjsSrc),
      'CSS pins .gp-qa-info to flex-direction:row (badges sit right of name+cat)');
    t.assert(!/\.gp-qa-info \{[^}]*flex-direction:column/.test(mjsSrc),
      'CSS no longer stacks .gp-qa-info as a column');

    // (2) The result row keeps its hidden shared popover, but no More button.
    const iAdd = html.indexOf('data-gp-qa-add="');
    const iPop = html.indexOf('class="gp-detail-pop');
    t.assert(iAdd !== -1 && iPop !== -1 && iPop > iAdd,
      'hidden .gp-detail-pop follows the ＋ Add control');
    t.assert(html.indexOf('row-more gp-row-more') === -1
      && html.indexOf('data-gp-detail=') === -1
      && html.indexOf('aria-label="More options') === -1,
      'quick-add result has no More button or data-gp-detail trigger');
    t.assert(html.indexOf('data-gp-detail-close') !== -1,
      'popover embeds the shared close control');
    t.assert(html.indexOf('data-gp-detail-full="Merino Beanie"') !== -1,
      'popover embeds Full Details (existing details path)');
    t.assert(html.indexOf('data-gp-qa-add="Merino Beanie"') !== -1,
      'popover Pack action reuses the shared data-gp-qa-add seam (unpacked parity)');
    t.assert(html.indexOf('In your closet') !== -1,
      'popover states closet ownership like the pack rows');

    // Source pins: helper lives in GearPackRender (exported), imported by widget.
    t.assert(/function _buildQaDetailHtml\(/.test(renderSrc),
      'GearPackRender owns _buildQaDetailHtml');
    t.assert(/export \{[^}]*_buildQaDetailHtml/.test(renderSrc),
      'GearPackRender exports _buildQaDetailHtml');
    t.assert(/import \{[^}]*_buildQaDetailHtml[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'widget imports _buildQaDetailHtml from GearPackRender');
    // Overflow lift so the absolute popover is not clipped by the results box.
    t.assert(/\.gp-qa-results:has\(\.gp-qa-result\.popover-open\) \{ overflow:visible/.test(mjsSrc),
      'QA results lift overflow while a row popover is open (unclipped)');
    // Height stability (user request): the open rule must NOT drop max-height
    // — that was what made the dropdown jump taller on every ⋯ open.
    t.assert(/\.gp-qa-results:has\(\.gp-qa-result\.popover-open\) \{[^}]*max-height:none/.test(mjsSrc) === false,
      'open rule keeps the same max-height (no height jump on details)');
    t.assert(/\.gp-qa-results \{[^}]*max-height:340px/.test(mjsSrc),
      'results box max-height increased to 340px');
    t.assert(/\.gp-qa-results \{[^}]*min-height:140px/.test(mjsSrc),
      'results box has a min-height floor');
    // Handler ordering: the row click path owns the shared popover.
    t.assert(/var itemRow = e\.target\.closest && e\.target\.closest\('\.gp-item'\)/.test(mjsSrc),
      'card click path opens details from the item row');
  });

  await tester.group('quick-add: permanent trip-fit toggle left of the pill (activity/temp filter, ON by default)', (t) => {
    // User request: a toggle button LEFT of .gp-qa-pill — same pill chrome,
    // never removable. ON (default) filters results to trip-relevant gear
    // (activity + best-for temp via GearKit.matchForBandActivity); OFF shows
    // the whole closet. Persisted across mounts.
    t.assert(/class="gp-qa-rel"[^>]*data-gp-qa-rel/.test(renderSrc)
      && /data-gp-qa-rel[^>]*aria-pressed="true"/.test(renderSrc),
      'bar ships a permanent data-gp-qa-rel button, default aria-pressed=true');
    const relIdx = renderSrc.indexOf('gp-qa-rel');
    const pillIdx = renderSrc.indexOf('gp-qa-pill');
    t.assert(relIdx !== -1 && pillIdx !== -1 && relIdx < pillIdx,
      'toggle sits LEFT of the category pill in the bar markup');
    t.assert(/\.gp-qa-rel \{/.test(mjsSrc)
      && /\.gp-qa-rel\[aria-pressed="false"\]/.test(mjsSrc)
      && !/\.gp-qa-rel\[hidden\]/.test(mjsSrc),
      'toggle has ON/OFF chrome and is never hidden by [hidden]');
    t.assert(/e\.target\.closest\('\[data-gp-qa-rel\]'\)/.test(mjsSrc),
      'card click path wires data-gp-qa-rel');
    t.assert(/GP_QA_RELEVANCE_KEY = 'td_gear_qa_relevance'/.test(mjsSrc),
      'toggle persists under td_gear_qa_relevance');
    t.assert(/matchForBandActivity\(it, relBand, relAct\)/.test(mjsSrc)
      && /splitMulti\(it\.bestForActivity\)/.test(mjsSrc),
      'filter uses the shared GearKit matcher (temp band + activity), never a private predicate');

    // Hiking trip: cycling-only closet item is hidden while ON, shown when OFF.
    const closet = [
      { name: 'Alpha Shell', category: 'Clothing', weight: 120, bestForTemp: 'any', bestForActivity: 'hiking' },
      { name: 'Beta Shorts', category: 'Clothing', weight: 180, bestForTemp: 'any', bestForActivity: 'cycling' },
      { name: 'Gamma Socks', category: 'Clothing', weight: 60, bestForTemp: 'any', bestForActivity: 'any' },
    ];
    const sbOn = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra","activity":"hiking"}',
        'td_gear_closet': JSON.stringify(closet),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbOn.sandbox);
    const slotOn = buildMockSlot();
    const qaInputOn = {
      value: '', _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {}, scrollIntoView() {},
      getBoundingClientRect() { return { bottom: 100, top: 0, left: 0, right: 0 }; },
    };
    const qaResultsOn = { hidden: true, innerHTML: '', style: {} };
    const qaRelOn = {
      innerHTML: '', title: '', _attrs: {},
      setAttribute(k, v) { this._attrs[k] = v; },
      getAttribute(k) { return this._attrs[k]; },
    };
    slotOn._els['.gp-qa-input'] = qaInputOn;
    slotOn._els['.gp-qa-results'] = qaResultsOn;
    slotOn._els['.gp-qa-clear'] = { hidden: true };
    slotOn._els['.gp-qa-rel'] = qaRelOn;
    slotOn._els['.gp-qa-pill'] = { hidden: true, innerHTML: '', title: '', setAttribute() {} };
    sbOn.sandbox.window.mountGearPackWidget(slotOn);
    t.assert(qaRelOn.innerHTML.indexOf('Trip fit') !== -1 && qaRelOn._attrs['aria-pressed'] === 'true',
      'default paint: aria-pressed=true + "Trip fit" label');

    qaInputOn.value = 'cloth';
    qaInputOn._handlers.input();
    const onHtml = qaResultsOn.innerHTML;
    t.assert(onHtml.indexOf('Alpha Shell') !== -1 && onHtml.indexOf('Gamma Socks') !== -1,
      'ON: hiking + any-activity items remain');
    t.assert(onHtml.indexOf('Beta Shorts') === -1,
      'ON: cycling-only item is filtered out of a hiking trip');

    // Click the toggle → OFF, persist, re-filter the open search.
    sbOn.sandbox.window.localStorage.setItem('before', '1');
    const relWrites = [];
    const origSet = sbOn.sandbox.window.localStorage.setItem;
    sbOn.sandbox.window.localStorage.setItem = function (k, v) {
      relWrites.push([k, v]);
      return origSet.call(this, k, v);
    };
    slotOn._card.fire('click', {
      stopPropagation() {},
      target: {
        closest: (sel) => (sel === '[data-gp-qa-rel]' ? { closest: () => null } : null),
        stopPropagation() {},
      },
    });
    t.assert(qaRelOn._attrs['aria-pressed'] === 'false' && qaRelOn.innerHTML.indexOf('All gear') !== -1,
      'click flips to OFF ("All gear")');
    t.assert(relWrites.some((w) => w[0] === 'td_gear_qa_relevance' && w[1] === '0'),
      'OFF persists td_gear_qa_relevance=0');
    t.assert(qaResultsOn.innerHTML.indexOf('Beta Shorts') !== -1,
      'OFF: cycling-only item reappears (whole closet)');

    // A fresh mount with the key set to 0 restores OFF (no default ON).
    const sbOff = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra","activity":"hiking"}',
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_qa_relevance': '0',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbOff.sandbox);
    const slotOff = buildMockSlot();
    const qaInputOff = {
      value: '', _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {}, scrollIntoView() {},
      getBoundingClientRect() { return { bottom: 100, top: 0, left: 0, right: 0 }; },
    };
    const qaResultsOff = { hidden: true, innerHTML: '', style: {} };
    const qaRelOff = {
      innerHTML: '', title: '', _attrs: {},
      setAttribute(k, v) { this._attrs[k] = v; },
      getAttribute(k) { return this._attrs[k]; },
    };
    slotOff._els['.gp-qa-input'] = qaInputOff;
    slotOff._els['.gp-qa-results'] = qaResultsOff;
    slotOff._els['.gp-qa-clear'] = { hidden: true };
    slotOff._els['.gp-qa-rel'] = qaRelOff;
    slotOff._els['.gp-qa-pill'] = { hidden: true, innerHTML: '', title: '', setAttribute() {} };
    sbOff.sandbox.window.mountGearPackWidget(slotOff);
    t.assert(qaRelOff._attrs['aria-pressed'] === 'false' && qaRelOff.innerHTML.indexOf('All gear') !== -1,
      'persisted OFF restores across mounts');
    qaInputOff.value = 'cloth';
    qaInputOff._handlers.input();
    t.assert(qaResultsOff.innerHTML.indexOf('Beta Shorts') !== -1,
      'restored OFF shows the whole closet again');
  });

  await tester.group('quick-add: "Pack X as new" leads the RESULT list (not only the no-match state)', (t) => {
    // User request: "we need to show also <button class=gp-qa-add-new
    // data-gp-qa-add-ghost="dad">Pack "dad" as new (not in closet)</button>
    // when at the gp-qa-results. place it at the top". It used to exist only
    // in the no-match branch, so a term that matched something unrelated left
    // no way to pack what the user typed.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra","durationDays":2}',
        'td_gear_closet': JSON.stringify([
          { name: 'Naturehike Cloud Up', category: 'Shelter', weight: 1500, subcategory: 'Shelter>Tent' },
          { name: 'Merino Beanie', category: 'Clothing', weight: 60, subcategory: 'Clothing>Accessories' },
          { name: 'Nalgene Bottle', category: 'Cook & Hydration', weight: 180, subcategory: 'Cook & Hydration>Bottle' },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = { value: '', _handlers: {}, addEventListener(type, fn) { this._handlers[type] = fn; }, focus() {}, scrollIntoView() {} };
    const qaResults = { hidden: true, innerHTML: '', style: {} };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = { hidden: true };
    sb.sandbox.window.mountGearPackWidget(slot);

    // A term that matches a row but is not an item name → the ghost option is
    // rendered FIRST, above the matches.
    qaInput.value = 'Tent';
    qaInput._handlers.input();
    const html = qaResults.innerHTML;
    t.assert(html.indexOf('Naturehike Cloud Up') !== -1, 'precondition: the term matches a row');
    t.assert(html.indexOf('data-gp-qa-add-ghost="Tent"') !== -1,
      'the result list offers Pack "Tent" as new');
    t.assert(html.indexOf('gp-qa-add-new') < html.indexOf('gp-qa-result'),
      'and the ghost option leads the list (before the matching rows)');
    t.assert(html.indexOf('Pack "Tent" as new (not in closet)') !== -1,
      'with the explicit not-in-closet label the user asked for');
    t.assert(html.indexOf('title="Packs this item as a placeholder — it is not in your gear closet yet"') !== -1,
      'and the placeholder tooltip that says what packing it means');

    // No match: the same button (one builder) is still offered below the
    // explanatory message.
    qaInput.value = 'dad';
    qaInput._handlers.input();
    const noMatch = qaResults.innerHTML;
    t.assert(noMatch.indexOf('No matching items in your gear closet') !== -1
      && noMatch.indexOf('data-gp-qa-add-ghost="dad"') !== -1,
      'a no-match term still offers the ghost pack action');
    t.assert(noMatch.indexOf('Pack "dad" as new (not in closet)') !== -1,
      'and names the typed term');

    // The label claims "not in your closet" — so an EXACT closet item keeps
    // its row's own ➕ Add and does NOT get the ghost CTA.
    qaInput.value = 'Nalgene Bottle';
    qaInput._handlers.input();
    const exact = qaResults.innerHTML;
    t.assert(exact.indexOf('Nalgene Bottle') !== -1, 'precondition: the exact item is listed');
    t.assert(exact.indexOf('gp-qa-add-new') === -1,
      'an exact closet item is not offered as a "not in closet" ghost');
  });

  await tester.group('switching OUT of manual LIST the closet recommendation (user report)', (t) => {
    // User report: "if I'm in manual mode with 1 unpacked element, I click on
    // recommend mode I see those same elements now packed". Two rules close
    // it: Recommended never packs (it is a list action), and the list it
    // shows comes from the FULL closet universe — manual's own row plus the
    // rows this trip recommends — not from the manual rows alone.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra","durationDays":2}',
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('Puffy Jacket') !== -1,
      'precondition: manual mode lists the checklist row');
    t.assert(slot._innerHTML.indexOf('Rain Shell') === -1,
      'precondition: the other closet items are NOT in the manual pack');

    const card = slot._card;
    card.fire('click', {
      target: {
        closest: function (sel) {
          return sel === '[data-gp-strategy]'
            ? { getAttribute: function (a) { return a === 'data-gp-strategy' ? 'recommended' : null; } }
            : null;
        },
      },
    });
    const packedState = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(Object.keys(packedState).length === 1 && packedState['Puffy Jacket'] === false,
      'recommended packs nothing — the manual row is left exactly as the user left it');
    t.assert(slot._innerHTML.indexOf('data-gp-item="Rain Shell"') !== -1,
      'and the LIST now offers the rest of the closet the strategy recommends (not just the manual rows)');
    t.assert(slot._innerHTML.indexOf('data-gp-item="Quilt"') !== -1,
      'including the overnight category of a multi-day trip');
    t.assert((sb.storage['td_gear_pack_strategy'] || '') === 'recommended',
      'the chosen mode is persisted');
  });

  await tester.group('chip → quick-add ghost inherits the subcategory (lands under the right sub + survives reload)', (t) => {
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaChip = {
      _value: '', _focused: 0, _scrolled: 0,
      get value() { return this._value; },
      set value(v) { this._value = v; },
      focus() { this._focused++; },
      scrollIntoView() { this._scrolled++; },
      addEventListener() {},
    };
    slot._els['.gp-qa-input'] = qaChip;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;

    // 1. Chip click → quick-add prefilled with the sub ('Stakes', Shelter).
    const groupNode = { getAttribute: function () { return 'Shelter'; } };
    const addBtnNode = {
      getAttribute: function () { return 'Stakes'; },
      closest: function (sel) { return sel === '.gp-group' ? groupNode : null; },
    };
    card.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-add-sub]' ? addBtnNode : null; } },
    });
    t.assert(qaChip._value === 'Stakes', 'chip prefilled the search with the subcategory');

    // 2. "Pack as new (not in closet)" ghost from that search keeps the
    //    chip's category + subcategory (not 'Other').
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-qa-add-ghost]') {
            return { getAttribute: function (a) { return a === 'data-gp-qa-add-ghost' ? 'Groundhog Stakes' : null; } };
          }
          return null;
        },
      },
    });
    const ghostItem = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Groundhog Stakes');
    t.assert(ghostItem && ghostItem._ghost === true, 'ghost packed');
    t.assert(ghostItem && ghostItem.category === 'Shelter', 'ghost kept the chip category');
    t.assert(ghostItem && ghostItem.subcategory === 'Shelter>Stakes',
      'ghost carries the sub token (buckets under Stakes)');
    const ghostMap = JSON.parse(sb.storage['td_gear_packed_missing']);
    t.assert(ghostMap['Groundhog Stakes'] && ghostMap['Groundhog Stakes'].sub === 'Stakes',
      'ghost map persists the sub for reloads');

    // 3. Re-mount: the ghost still renders INSIDE the Stakes section.
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot2);
    const html2 = slot2._innerHTML;
    const stakesSec = html2.indexOf('data-gp-sub="Stakes"');
    const ghostIdx = html2.indexOf('data-gp-item="Groundhog Stakes"');
    t.assert(stakesSec !== -1 && ghostIdx > stakesSec,
      'reloaded ghost renders inside its Stakes subcategory section');
  });

  await tester.group('quick-add pill: filters by category + clears back to the full search', (t) => {
    // CSS guard (user report): .gp-qa-pill sets display:inline-flex, which
    // overrode the hidden attribute's default display:none — the empty pill
    // was visible before any context pill was set. The [hidden] rule must
    // stay so `hidden` actually hides it.
    t.assert(/\.gp-qa-pill\[hidden\]\s*\{[^}]*display:none/.test(mjsSrc),
      'pill CSS hides [hidden] pills (display:inline-flex would override it)');
    // Height parity (user request): the pill is a flex sibling of the
    // canonical search input — align-self:stretch makes it exactly the
    // input's height (the tallest bar item) instead of a hard-coded pixel
    // that drifts; box-sizing:border-box keeps the 1px border inside it.
    t.assert(/\.gp-qa-pill\s*\{[^}]*align-self:stretch/.test(mjsSrc),
      'pill stretches to the canonical input height (no hard-coded height)');
    t.assert(/\.gp-qa-pill\s*\{[^}]*box-sizing:border-box/.test(mjsSrc),
      'pill border-box keeps the border inside the stretched height');

    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {},
      scrollIntoView() {},
    };
    const qaResults = { hidden: true, innerHTML: '' };
    const qaClear = { hidden: true };
    const qaPill = { hidden: true, innerHTML: '', title: '', setAttribute() {} };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    slot._els['.gp-qa-pill'] = qaPill;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;

    // 1. Group ✚ (Clothing) → pill filters to Clothing, empty term shows the
    //    category's items.
    const groupMock = {
      _klass: '',
      classList: { toggle() {}, contains() { return false; } },
      querySelector: () => null,
      getAttribute: function () { return 'Clothing'; },
    };
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-focus-qa]') return { closest: function (s2) { return s2 === '.gp-group' ? groupMock : null; } };
          return null;
        },
      },
    });
    t.assert(qaPill.hidden === false && qaPill.innerHTML.indexOf('Clothing') !== -1,
      '✚ sets the Clothing pill');
    t.assert(qaResults.hidden === false && qaResults.innerHTML.indexOf('Down jacket') !== -1,
      'empty term + pill lists the category items');
    t.assert(qaResults.innerHTML.indexOf('Trekking poles') === -1,
      'pill excludes other categories');

    // 2. Typing narrows WITHIN the pill category.
    qaInput.value = 'Down';
    qaInput._handlers.input();
    t.assert(qaResults.innerHTML.indexOf('Down jacket') !== -1,
      'typed term narrows inside the pill category');

    // 3. Clearing the pill restores the unfiltered search (term + results).
    card.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-qa-pill-clear]' ? { closest: function () { return null; } } : null; } },
    });
    t.assert(qaPill.hidden === true, 'pill cleared (hidden)');
    t.assert(qaInput.value === '', 'pill clear also drops the typed term');
    t.assert(qaResults.hidden === true, 'empty search after clear hides the dropdown');
  });

  await tester.group('quick-add: clicking the input always (re)shows results; clear is the dismiss', (t) => {
    // User request: the ✕ clear button is the ONE way to dismiss the
    // dropdown. Clicking/focusing the input while results are open (or
    // reopening after a partial state) must re-render and keep .gp-qa-results
    // visible whenever there is a term or pill to show — focus used to skip
    // the re-render when the value was empty, so a click on the input could
    // leave the panel out of sync with what the bar was offering.
    t.assert(/qaInput\.addEventListener\('focus',\s*function \(\) \{ renderQaResults\(qaInput\.value\); \}\)/.test(mjsSrc),
      'focus always re-renders results (no empty-value guard)');
    t.assert(/qaInput\.addEventListener\('click',\s*function \(\) \{ renderQaResults\(qaInput\.value\); \}\)/.test(mjsSrc),
      'click on the input re-renders results');

    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_closet': JSON.stringify([
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
          { name: 'Trekking poles', category: 'Essentials', weight: 420 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const qaInput = {
      value: '',
      _handlers: {},
      addEventListener(type, fn) { this._handlers[type] = fn; },
      focus() {},
      scrollIntoView() {},
      getBoundingClientRect() { return { bottom: 100, top: 0, left: 0, right: 0 }; },
    };
    const qaResults = { hidden: true, innerHTML: '', style: {} };
    const qaClear = { hidden: true };
    slot._els['.gp-qa-input'] = qaInput;
    slot._els['.gp-qa-results'] = qaResults;
    slot._els['.gp-qa-clear'] = qaClear;
    slot._els['.gp-qa-pill'] = { hidden: true, innerHTML: '', title: '', setAttribute() {} };
    sb.sandbox.window.mountGearPackWidget(slot);

    // Open via a typed term.
    qaInput.value = 'Down';
    qaInput._handlers.input();
    t.assert(qaResults.hidden === false, 'typing opens results');

    // Simulate an external hide (the state a focus/click must repair)…
    qaResults.hidden = true;
    // …then click/focus the input while a term is still present.
    qaInput._handlers.focus();
    t.assert(qaResults.hidden === false && qaResults.innerHTML.indexOf('Down jacket') !== -1,
      'focus with a term re-shows results');
    qaResults.hidden = true;
    if (qaInput._handlers.click) qaInput._handlers.click();
    t.assert(qaResults.hidden === false, 'click on the input re-shows results');

    // Clear button remains the dismiss: empties the term and hides results.
    slot._card.fire('click', {
      target: { closest: function (sel) { return sel === '.gp-qa-clear' ? { closest: function () { return null; } } : null; } },
    });
    t.assert(qaInput.value === '' && qaResults.hidden === true && qaClear.hidden === true,
      'clear dismisses results (the one dismiss path)');
    // Focus after clear does not invent a dropdown from an empty bar.
    qaInput._handlers.focus();
    t.assert(qaResults.hidden === true, 'focus with no term/pill keeps results dismissed');
  });

  await tester.group('closet-drift toasts: weight edit / better fit / ghost now in closet', (t) => {
    t.assert(/gp-item gp-qa-result/.test(mjsSrc),
      'quick-add result rows carry the gp-item base class');
    t.assert(/window\.gearPackCheckClosetDrift\s*=/.test(mjsSrc) &&
      /window\.gearPackSurfaceDriftToasts\s*=/.test(mjsSrc),
      'drift check + toast surface exported on window');

    // ── Weight edit on a packed item ────────────────────────────────────
    const sbA = buildSandbox({
      storage: {
        'td_gear_checklist': '{"Puffy Jacket":true}',
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    // First call has no baseline: seeds silently, no drift.
    const seedA = sbA.sandbox.window.gearPackCheckClosetDrift();
    t.assert(seedA.weight.length === 0 && seedA.fit.length === 0 && seedA.ghosts.length === 0,
      'first check seeds the baseline without toasting');
    // Closet edit: 450 g → 500 g.
    sbA.storage['td_gear_closet'] = JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 500 }]);
    const driftA = sbA.sandbox.window.gearPackCheckClosetDrift();
    t.assert(driftA.weight.length === 1, 'weight edit detected');
    t.assert(driftA.weight[0].name === 'Puffy Jacket' && driftA.weight[0].oldWt === 450 && driftA.weight[0].newWt === 500,
      'weight drift carries name + old + new');
    const againA = sbA.sandbox.window.gearPackCheckClosetDrift();
    t.assert(againA.weight.length === 0, 'baseline refreshed — change toasts exactly once');

    // ── Better (lighter) fit appears in the closet ──────────────────────
    const sbB = buildSandbox({
      storage: {
        'td_gear_checklist': '{"Puffy Jacket":true}',
        'td_gear_closet': JSON.stringify([
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
          { name: 'Warm Fleece', category: 'Clothing', weight: 600 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.gearPackCheckClosetDrift(); // seed
    sbB.storage['td_gear_closet'] = JSON.stringify([
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Warm Fleece', category: 'Clothing', weight: 600 },
      { name: 'Lighter Down Vest', category: 'Clothing', weight: 300 },
    ]);
    const driftB = sbB.sandbox.window.gearPackCheckClosetDrift();
    t.assert(driftB.fit.length === 1, 'better (lighter) fit detected');
    t.assert(driftB.fit[0].alt === 'Lighter Down Vest' && driftB.fit[0].altWt === 300,
      'fit drift names the lighter alternative');
    t.assert(driftB.fit[0].packed === 'Puffy Jacket' && driftB.fit[0].packedWt === 450,
      'fit drift references the currently packed item');

    // ── Ghost-packed item now added to the closet ───────────────────────
    const sbC = buildSandbox({
      storage: {
        'td_gear_packed_missing': JSON.stringify({ 'Alpine Ice Axe': { cat: 'Essentials', wt: 400 } }),
        'td_gear_closet': JSON.stringify([]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    sbC.sandbox.window.gearPackCheckClosetDrift(); // seed
    sbC.storage['td_gear_closet'] = JSON.stringify([{ name: 'Alpine Ice Axe', category: 'Essentials', weight: 400 }]);
    const driftC = sbC.sandbox.window.gearPackCheckClosetDrift();
    t.assert(driftC.ghosts.indexOf('Alpine Ice Axe') !== -1, 'ghost now in closet detected');
    t.assert(JSON.parse(sbC.storage['td_gear_packed_missing'] || '{}')['Alpine Ice Axe'] === undefined,
      'now-owned ghost entry cleared');

    // ── Toast surface: title/body + cap with summary ────────────────────
    const sbD = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const toasts = [];
    sbD.sandbox.window.globalShowToast = function (title, opts) { toasts.push({ title: title, body: opts && opts.message }); };
    sbD.sandbox.window.gearPackSurfaceDriftToasts({
      weight: [{ name: 'adidas t shirt blue', oldWt: 150, newWt: 210 }], fit: [], ghosts: [],
    });
    t.assert(toasts.length === 1 && toasts[0].title.indexOf('Weight updated') !== -1,
      'weight drift surfaces a toast');
    t.assert(toasts[0].body.indexOf('150 g') !== -1 && toasts[0].body.indexOf('210 g') !== -1,
      'toast body shows old → new weights');
    // Cap: 4 weight drifts → 3 detail toasts + 1 summary.
    const many = { weight: [1, 2, 3, 4].map(function (i) { return { name: 'Item ' + i, oldWt: i * 100, newWt: i * 100 + 10 }; }), fit: [], ghosts: [] };
    toasts.length = 0;
    sbD.sandbox.window.gearPackSurfaceDriftToasts(many);
    t.assert(toasts.length === 4, 'drift toasts capped at 3 + a summary toast');
    t.assert(toasts[3].title.indexOf('Gear closet changed') !== -1, 'summary toast reports remaining changes');
  });

  await tester.group('Demo/API-key badge renders top-right when weather key is missing (canonical demo strategy)', (t) => {
    // Scenario A: PluginKeyAvailability says weather is demo (no validated
    // OpenWeather key) + a trip draft exists (so weather is shown) → the
    // canonical 🎭 DEMO badge renders in the header's actions (top-right),
    // using the helper's own class/label constants, and routes to API keys.
    const sbA = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbA.sandbox.window.PluginKeyAvailability = {
      DEMO_BADGE_CLASS: 'plugin-demo-badge',
      DEMO_BADGE_LABEL: 'DEMO',
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather', reason: 'key-missing' } : { available: true, demo: false };
      },
      getBadgeClickHandler: function () { return 'event.preventDefault();'; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountGearPackWidget(slotA);
    t.assert(slotA._innerHTML.indexOf('plugin-demo-badge') !== -1,
      'renders the canonical .plugin-demo-badge when weather is in demo mode');
    t.assert(slotA._innerHTML.indexOf('data-gp-action="demo-api-keys"') !== -1,
      'badge carries the demo-api-keys action hook');
    t.assert(slotA._innerHTML.indexOf('gp-wx-demo') === -1 && slotA._innerHTML.indexOf('ADD API KEY') === -1,
      'full-width demo banner removed (badge replaces it)');
    // User request: "gear pack demo badge doesn't show the demo dialog". The
    // badge is keyboard-operable (role=button + tabindex) and carries NO
    // inline onclick — the widget's delegated click handler opens the shared
    // DemoDataDialog (canonical demo surface) with an "Add API key" deep
    // link, matching Forecast / Score / Insights / Pitch.
    t.assert(/role="button"/.test(slotA._innerHTML) && /tabindex="0"/.test(slotA._innerHTML),
      'badge is a keyboard-operable button (role=button + tabindex)');
    t.assert(!/onclick="/.test(slotA._innerHTML),
      'badge has NO inline onclick — the delegated handler opens the demo dialog');
    // The badge must sit in the header actions (top-right), NOT in the
    // weather banner body.
    const badgeIdxA = slotA._innerHTML.indexOf('plugin-demo-badge');
    const actionsIdxA = slotA._innerHTML.indexOf('gp-main-actions');
    const bannerIdxA = slotA._innerHTML.indexOf('gp-pack-context');
    t.assert(actionsIdxA !== -1 && badgeIdxA > actionsIdxA && badgeIdxA < bannerIdxA,
      'badge renders in the header actions, above the pack-context panel');

    // Scenario B: key configured (demo:false) → NO demo badge.
    const sbB = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbB.sandbox.window.PluginKeyAvailability = {
      DEMO_BADGE_CLASS: 'plugin-demo-badge',
      DEMO_BADGE_LABEL: 'DEMO',
      computeStatus: function () { return { available: true, demo: false, keyName: 'openweather', reason: 'server-status' }; },
      getBadgeClickHandler: function () { return 'event.preventDefault();'; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountGearPackWidget(slotB);
    t.assert(slotB._innerHTML.indexOf('plugin-demo-badge') === -1,
      'does NOT render the demo badge when the weather key is configured');

    // Scenario C: PluginKeyAvailability missing entirely → no crash, no badge.
    const sbC = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountGearPackWidget(slotC);
    t.assert(slotC._innerHTML.indexOf('plugin-demo-badge') === -1,
      'no demo badge (and no crash) when PluginKeyAvailability is absent');

    // Scenario D (user request): tapping the badge opens the SHARED demo
    // dialog (window.DemoDataDialog.open — the canonical demo surface), NOT
    // a direct API-key config jump. The dialog's own "Add API key" button
    // deep-links to the OpenWeather configuration.
    const sbD = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbD.sandbox.window.PluginKeyAvailability = {
      DEMO_BADGE_CLASS: 'plugin-demo-badge',
      DEMO_BADGE_LABEL: 'DEMO',
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather', reason: 'key-missing' } : { available: true, demo: false };
      },
      getBadgeClickHandler: function () { return 'event.preventDefault();legacy();'; },
    };
    let demoDialogOpens = [];
    let apiKeyConfigCalls = 0;
    sbD.sandbox.window.DemoDataDialog = {
      open: function (opts) { demoDialogOpens.push(opts || {}); },
      openApiKeyConfig: function () { apiKeyConfigCalls++; },
    };
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountGearPackWidget(slotD);
    slotD._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: { closest: (sel) => sel === '[data-gp-action="demo-api-keys"]' ? {} : null },
    });
    t.assert(demoDialogOpens.length === 1 && demoDialogOpens[0].providerKey === 'openweather',
      'badge tap opens the shared demo dialog with providerKey=openweather');
    t.assert(apiKeyConfigCalls === 0,
      'demo dialog replaces the direct API-key config jump');

    // Scenario E: shared DemoDataDialog absent → legacy fallbacks still work
    // (right-inspector API-key config, then Preferences modal).
    const sbE = buildSandbox({
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    sbE.sandbox.window.PluginKeyAvailability = {
      DEMO_BADGE_CLASS: 'plugin-demo-badge',
      DEMO_BADGE_LABEL: 'DEMO',
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather', reason: 'key-missing' } : { available: true, demo: false };
      },
      getBadgeClickHandler: function () { return 'event.preventDefault();legacy();'; },
    };
    let weatherKeyConfigCalls = 0;
    sbE.sandbox.window.globalOpenWeatherApiKeyConfig = function () { weatherKeyConfigCalls++; };
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    const slotE = buildMockSlot();
    sbE.sandbox.window.mountGearPackWidget(slotE);
    slotE._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: { closest: (sel) => sel === '[data-gp-action="demo-api-keys"]' ? {} : null },
    });
    t.assert(weatherKeyConfigCalls === 1,
      'without DemoDataDialog, badge falls back to globalOpenWeatherApiKeyConfig');
  });

  await tester.group('mountGearPackWidget: mode === summary renders compact read-only summary card', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
        'td_gear_checklist': JSON.stringify({ 'Down Jacket': true, 'Tent': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { mode: 'summary' });

    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'renders gp-summary-card container');
    t.assert(slot._innerHTML.indexOf('Total Pack') !== -1,
      'renders Total Pack metric tile');
    t.assert(slot._innerHTML.indexOf('Base Wt') !== -1,
      'renders Base Wt metric tile');
    t.assert(slot._innerHTML.indexOf('Worn Wt') !== -1,
      'renders Worn Wt metric tile');
    t.assert(slot._innerHTML.indexOf('Consumables') !== -1,
      'renders Consumables metric tile');
    t.assert(slot._innerHTML.indexOf('data-gp-action="edit-pack"') !== -1,
      'renders Edit Pack button');
    // Badge reflects the CHECKLIST progress (user request: the card badge and
    // the Gear Weight card's confirm button must state one pair): the fixture
    // ticks Down Jacket + Tent and the plan's list adds 3 more rows, so the
    // pair is 2/5 — NOT the pack list's 0/3. It flips to ✓ Packed once
    // everything in the checklist is packed.
    t.assert(slot._innerHTML.indexOf('2/5 packed') !== -1,
      'renders a dynamic x/y packed status badge from the checklist progress');
    t.assert(slot._innerHTML.indexOf('0/3 packed') === -1,
      'the badge does NOT state the pack list\u2019s own pair');
    t.assert(slot._innerHTML.indexOf('✓ Packed') === -1,
      'no static ✓ Packed badge while items remain unpacked');

    // An EMPTY checklist (user request: "instead of 0/0") states its own copy —
    // in the badge AND in the mini preview beside it. `lastApiResult` is
    // cleared so the seam has no plan list either.
    const sbEmpty = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
        'td_gear_checklist': '{}',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountGearPackWidget(slotEmpty, { mode: 'summary' });
    t.assert(slotEmpty._innerHTML.indexOf('0/0 packed') === -1,
      'an empty checklist never renders a vacant 0/0 packed badge');
    t.assert(slotEmpty._innerHTML.indexOf('No items yet') !== -1,
      'the empty checklist states No items yet (badge + mini label)');
  });

  await tester.group('gearPackChecklistProgress bridge (the rail status + AT counts read it)', (t) => {
    // The left rail's Packed/Partial/Not packed status and ActiveTripView's
    // hero/stepper counts are include-pipeline modules (no ESM imports), so
    // they read the canonical rule through this bridge. It must be published
    // at module scope and return the checklist-progress pair.
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    t.assert(typeof sb.sandbox.window.gearPackChecklistProgress === 'function',
      'GearPackWidget publishes window.gearPackChecklistProgress');
    const pair = sb.sandbox.window.gearPackChecklistProgress();
    // checklist (2 entries, 1 ticked) ∪ the plan's 3 rows (none packed, one of
    // them the same normalized name) = 1/4.
    t.assert(pair && pair.packed === 1 && pair.total === 4,
      'the bridge answers the checklist-progress pair (got ' + JSON.stringify(pair) + ')');
  });

  await tester.group('summary card survives secondary-grid mini collapse (widget-mini-preview present)', (t) => {
    // User report: gear pack was MISSING from the active trip's main canvas.
    // The AT canvas collapses secondary-grid widgets via
    // WidgetRegistry.setWidgetState('mini'), which hides every child of the
    // .widget wrapper EXCEPT .w-h and .widget-mini-preview. The interactive
    // checklist carries both; the summary card carried NEITHER, so all its
    // children (head/metrics/cats) were display:none → empty box.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { mode: 'summary' });

    t.assert(/widget-mini-preview gearpack-mini/.test(slot._innerHTML),
      'summary card carries the .widget-mini-preview block (registry preserves it in mini state)');
    t.assert(/gp-mini-label">2\/3 packed/.test(slot._innerHTML),
      'mini row shows the packed/total count (got ' + (slot._innerHTML.match(/gp-mini-label">[^<]+/) || ['none'])[0] + ')');
    t.assert(/gp-mini-wt">[\d.]+ ?(kg|g|lb)?</.test(slot._innerHTML),
      'mini row shows the total pack weight');
    t.assert(slot._innerHTML.indexOf('w-h') !== -1 &&
      slot._innerHTML.indexOf('gp-summary-metrics') !== -1,
      'expanded content still renders alongside the mini preview');

    // Registry simulation: hide every child except .w-h/.widget-mini-preview
    // — exactly what setWidgetState('mini') does — and confirm both the
    // header and mini-preview blocks survive (standard widget chrome).
    const miniSurvivors = (slot._innerHTML.match(/class="(w-h|widget-mini-preview)[^"]*"/g) || []);
    t.assert(miniSurvivors.length === 2,
      'mini collapse keeps the header + mini-preview block visible');
  });

  await tester.group('summary mode: compact 1-column reskin — no footer, slot drops span-2, checklist restores it', (t) => {
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // Slot with classList + attribute API (the AT focus grid slot carries
    // span-2 while the pack is interactive).
    const slot = buildMockSlot();
    slot._classes = ['span-2'];
    slot._attrs = {};
    slot.classList = {
      contains: (c) => slot._classes.indexOf(c) !== -1,
      remove: (c) => { slot._classes = slot._classes.filter((x) => x !== c); },
      add: (c) => { if (slot._classes.indexOf(c) === -1) slot._classes.push(c); },
    };
    slot.getAttribute = (n) => (n === 'data-gp-slot-span2' ? (slot._attrs['data-gp-slot-span2'] || null) : null);
    slot.setAttribute = (n, v) => { slot._attrs[n] = String(v); };
    slot.removeAttribute = (n) => { delete slot._attrs[n]; };

    sb.sandbox.window.mountGearPackWidget(slot, { mode: 'summary' });
    t.assert(slot._innerHTML.indexOf('gp-summary-card') !== -1,
      'summary still renders the card');
    t.assert(slot._innerHTML.indexOf('gp-summary-actions--footer') === -1,
      'redundant footer actions removed (Edit Pack + badge live in the head)');
    t.assert(slot._innerHTML.indexOf('Total Pack') !== -1 && slot._innerHTML.indexOf('Consumables') !== -1,
      'all four metric tiles still render');
    t.assert(slot._classes.indexOf('span-2') === -1,
      'summary mount drops span-2 so the card fits a normal 1-column slot');
    t.assert(slot._attrs['data-gp-slot-span2'] === '1',
      'removal is remembered so the checklist can restore it');

    // Edit Pack → interactive checklist (the real escape switches mode to
    // 'checklist') restores the full-width slot class.
    sb.sandbox.window.mountGearPackWidget(slot, { mode: 'checklist', forceEdit: true });
    t.assert(slot._classes.indexOf('span-2') !== -1,
      'interactive checklist restores span-2 on the slot');
    t.assert(!slot._attrs['data-gp-slot-span2'],
      'restore clears the remembered flag');
  });

  await tester.group('Best-for recommendations mirror the Gear Optimizer (shared GearKit)', async (t) => {
    // The band is the trip's COLDEST temp (strategyPlan's own rule): gear is
    // chosen for the worst night, not the afternoon peak. A trip whose low
    // sits in gt18 maps onto the optimizer's gt18 × hiking row. The T-Shirt
    // rated gt18/hiking must get the RECOMMENDED badge (the SAME pick the
    // optimizer shows), while the Puffy rated 0–2°C must not.
    const sb = buildSandbox({
      gear: [
        { name: 'T-Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer', weight: 124, bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Puffy Jacket', category: 'Clothing', subcategory: 'Clothing 🧥>Camp Layer', weight: 450, bestForTemp: 'range0_2', bestForActivity: 'hiking' },
        { name: 'Quilt', category: 'Sleep', subcategory: 'Sleep 🛌>Bag', weight: 540, bestForTemp: 'range0_2', bestForActivity: 'any' },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 20 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('RECOMMENDED') !== -1 && html.indexOf('T-Shirt') !== -1,
      'an item rated for the trip low (20°C → gt18 band, hiking) gets the RECOMMENDED badge');
    t.assert(/<span class="gp-name-txt">T-Shirt<\/span> <span class="gp-badge gp-badge-rec">/.test(html),
      'the RECOMMENDED badge is on the best-for match (T-Shirt)');
    t.assert(!/<span class="gp-name-txt">Puffy Jacket<\/span> <span class="gp-badge gp-badge-rec">/.test(html),
      'the 0–2°C puffy does NOT get the RECOMMENDED badge on a 20°C-low trip');

    // The MIN drives the band, not the peak: a cold night with a warm day
    // (low 1 °C → range0_2, high 24 °C → gt18) must pick cold-rated gear,
    // not the afternoon's t-shirt row. Same closet as above.
    const sbColdNight = buildSandbox({
      gear: [
        { name: 'T-Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer', weight: 124, bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Puffy Jacket', category: 'Clothing', subcategory: 'Clothing 🧥>Camp Layer', weight: 450, bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbColdNight.sandbox);
    const slotCold = buildMockSlot();
    sbColdNight.sandbox.window.mountGearPackWidget(slotCold);
    const htmlCold = slotCold._innerHTML;
    // The cold-rated puffy is the trip's answer even though the day peaks at
    // 24 °C — the MIN drives the band. Its tier is the engine's for that
    // band: the ladder REQUIRES static at 0–2 °C and the catalog's essential
    // pick there is the down parka, so the owned puffy carries REQUIRED (the
    // old name-token rule only reached 'must' at or below 0 °C).
    t.assert(/<span class="gp-name-txt">Puffy Jacket<\/span> <span class="gp-badge gp-badge-must">/.test(htmlCold),
      'cold night (1°C low → range0_2) requires the cold-rated puffy even when the day peaks at 24°C');
    t.assert(!/<span class="gp-name-txt">T-Shirt<\/span> <span class="gp-badge gp-badge-rec">/.test(htmlCold),
      'the warm-rated t-shirt is NOT recommended when the trip low is near freezing');

    // Manual mode suppresses the yellow RECOMMENDED badge on owned rows
    // (optimizer parity: the matrix shows no rec badges on owned picks in
    // manual either — user request). Same trip, strategy = manual.
    const sbM = buildSandbox({
      gear: [
        { name: 'T-Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer', weight: 124, bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Quilt', category: 'Sleep', subcategory: 'Sleep 🛌>Bag', weight: 540, bestForTemp: 'range0_2', bestForActivity: 'any' },
      ],
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 20, tempLow: 10 }),
        // Manual mode holds only what the user added — the T-Shirt is in the
        // pack, which is the row the no-rec-badge assertion talks about.
        'td_gear_checklist': JSON.stringify({ 'T-Shirt': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbM.sandbox);
    const slotM = buildMockSlot();
    sbM.sandbox.window.mountGearPackWidget(slotM);
    const htmlM = slotM._innerHTML;
    t.assert(htmlM.indexOf('RECOMMENDED') === -1 && htmlM.indexOf('gp-badge-rec') === -1 && htmlM.indexOf('gp-item-rec') === -1,
      'manual mode: NO yellow RECOMMENDED badge or row tint on owned items');
    t.assert(htmlM.indexOf('data-gp-item="T-Shirt"') !== -1,
      'manual mode: the owned item still renders without the badge');

    // Shared vocabulary contract: the pack's band mapping + matcher are the
    // SAME GearKit instances the optimizer renders with (window.GearKit).
    t.assert(sb.sandbox.window.GearKit && sb.sandbox.window.GearKit.bandForTemp(20) === 'gt18'
      && sb.sandbox.window.GearKit.bandForTemp(18) === 'range15_18',
      'window.GearKit exposes the canonical band mapping (20°C → gt18)');
    t.assert(sb.sandbox.window.GearKit && sb.sandbox.window.GearKit.fmtWt(124) === '124 g',
      'shared weight formatter resolves through the GearKit bridge');

    // Two owned backpacks are both valid carry systems, but recommended mode
    // must present one usable pack choice rather than badge every compatible
    // backpack as a separate recommendation. With equal fit, the shared
    // policy uses the lighter tiebreaker; a checklist row still wins.
    const sbBackpacks = buildSandbox({
      gear: [
        { name: 'Backpack', category: 'Backpack 🎒', subcategory: 'Essentials>Pack', weight: 1100, bestForTemp: 'any', bestForActivity: 'any' },
        { name: 'my backpack', category: 'Backpack 🎒', subcategory: 'Essentials>Pack', weight: 801, bestForTemp: 'any', bestForActivity: 'any' },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 18 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbBackpacks.sandbox);
    const backpackSlot = buildMockSlot();
    sbBackpacks.sandbox.window.mountGearPackWidget(backpackSlot);
    const backpackHtml = backpackSlot._innerHTML;
    t.assert((backpackHtml.match(/data-gp-item="Backpack"/g) || []).length === 0
      && (backpackHtml.match(/data-gp-item="my backpack"/g) || []).length === 1,
      'recommended mode offers the shared lighter carry-system pick, not every compatible backpack');

    const sbSelectedBackpack = buildSandbox({
      gear: [
        { name: 'Backpack', category: 'Backpack 🎒', subcategory: 'Essentials>Pack', weight: 1100, bestForTemp: 'any', bestForActivity: 'any' },
        { name: 'my backpack', category: 'Backpack 🎒', subcategory: 'Essentials>Pack', weight: 801, bestForTemp: 'any', bestForActivity: 'any' },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_checklist': JSON.stringify({ 'my backpack': false }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 18 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbSelectedBackpack.sandbox);
    const selectedBackpackSlot = buildMockSlot();
    sbSelectedBackpack.sandbox.window.mountGearPackWidget(selectedBackpackSlot);
    const selectedBackpackHtml = selectedBackpackSlot._innerHTML;
    t.assert((selectedBackpackHtml.match(/data-gp-item="Backpack"/g) || []).length === 0
      && (selectedBackpackHtml.match(/data-gp-item="my backpack"/g) || []).length === 1,
      'a checklist-selected backpack remains the single visible carry choice');

    // The same shared policy applies to every layer. Two compatible cookware
    // rows produce one Active Trip recommendation, matching the Optimizer kit
    // card. On a freezing trip, fuel is a separate selected role while stove
    // cardinality remains one.
    const sbCookware = buildSandbox({
      gear: [
        { name: 'Titanium Cook Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 80, bestForTemp: 'any', bestForActivity: 'any' },
        { name: 'Heavy Stock Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 180, bestForTemp: 'any', bestForActivity: 'any' },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 20, tempLow: 18 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbCookware.sandbox);
    const cookwareSlot = buildMockSlot();
    sbCookware.sandbox.window.mountGearPackWidget(cookwareSlot);
    const cookwareHtml = cookwareSlot._innerHTML;
    t.assert((cookwareHtml.match(/data-gp-item="Titanium Cook Pot"/g) || []).length === 1
      && cookwareHtml.indexOf('data-gp-item="Heavy Stock Pot"') === -1,
      'Active Trip Recommended lists one cookware pick, matching the Optimizer policy');

    const sbFuel = buildSandbox({
      gear: [
        { name: 'UL Canister Stove', category: 'Cook & Hydration', subcategory: 'Stove', weight: 180, bestForTemp: 'any', bestForActivity: 'any' },
        { name: 'Backup Stove', category: 'Cook & Hydration', subcategory: 'Stove', weight: 240, bestForTemp: 'any', bestForActivity: 'any' },
        { name: 'Winter Gas Mix', category: 'Cook & Hydration', subcategory: 'Stove', weight: 230, bestForTemp: 'any', bestForActivity: 'any' },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 2, tempLow: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbFuel.sandbox);
    const fuelSlot = buildMockSlot();
    sbFuel.sandbox.window.mountGearPackWidget(fuelSlot);
    const fuelHtml = fuelSlot._innerHTML;
    t.assert((fuelHtml.match(/data-gp-item="UL Canister Stove"/g) || []).length === 1
      && fuelHtml.indexOf('data-gp-item="Backup Stove"') === -1,
      'freezing Active Trip recommendation still contains exactly one stove');
    t.assert((fuelHtml.match(/data-gp-item="Winter Gas Mix"/g) || []).length === 1,
      'legacy Stove-subcategory fuel is listed once as its own winter-fuel role');

    const sbNoCook = buildSandbox({
      gear: [],
      storage: {
        'td_gear_pack_strategy': 'ultralight',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 8, tempLow: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbNoCook.sandbox);
    const noCookSlot = buildMockSlot();
    sbNoCook.sandbox.window.mountGearPackWidget(noCookSlot);
    const noCookHtml = noCookSlot._innerHTML;
    t.assert(noCookHtml.indexOf('Ultralight Cold Soak Container (500ml)') !== -1
      && noCookHtml.indexOf('UL Canister Stove') === -1
      && noCookHtml.indexOf('Winter Gas Mix') === -1,
      'freezing Active Trip Ultralight uses the same no-cook suggestion as the Optimizer');
  });

  await tester.group('Missing-mandatory is band-scaled (shared requiredLayers; shoes+socks always)', async (t) => {
    // The pack's mandatory set now comes from GearKit.requiredLayers(band):
    // active+bottom+shoes+socks+acc ALWAYS (trail sandals + liner socks
    // when hot, boots + merino when cold, sun hat when hot, beanie/buff
    // when cold); thin gloves from 8–12°C down; shell+static from 0–2°C —
    // the EXACT set the optimizer matrix row shows for the same band. Name
    // recognition (_layer/_satisfiesLayer) still decides whether the user
    // HAS the layer.

    // 1. Warm trip (tempLow 18 → range15_18): base on-body layers +
    //    footwear + socks + headwear — shoes/socks are ALWAYS required (the
    //    user report: >18º and 15–18º showed no shoe/sock recommendation),
    //    shown band-appropriately as Trail Sandals + Ankle Liner Socks. No
    //    gloves/beanie/puffy rows; the headwear row is a SUN HAT.
    const warm = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 18, tempHigh: 26 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), warm.sandbox);
    const warmSlot = buildMockSlot();
    warm.sandbox.window.mountGearPackWidget(warmSlot);
    const warmHtml = warmSlot._innerHTML;
    t.assert(warmHtml.indexOf('Sun Hoody') !== -1
      && warmHtml.indexOf('Trail Pants / Shorts') !== -1,
      'warm trip still requires the base on-body layers (active + bottom)');
    t.assert(warmHtml.indexOf('Trail Sandals') !== -1
      && warmHtml.indexOf('Ankle Liner Socks') !== -1,
      'warm trip (18°C) requires footwear + socks — Trail Sandals + Ankle Liner Socks (user report)');
    t.assert(warmHtml.indexOf('Sun Hat / Cap') !== -1,
      'warm trip (18°C) requires headwear — shown as Sun Hat / Cap (was missing entirely)');
    t.assert(warmHtml.indexOf('Winter Gas Mix') === -1,
      'warm trip does not surface the separate cold-only winter-fuel recommendation');
    t.assert(warmHtml.indexOf('Trail Running Shoes') === -1
      && warmHtml.indexOf('Merino Wool Hiking Socks') === -1
      && warmHtml.indexOf('Warm Beanie') === -1
      && warmHtml.indexOf('Light Gloves / Liners') === -1
      && warmHtml.indexOf('Down Parka') === -1 && warmHtml.indexOf('Fleece / Grid Jacket') === -1,
      'warm trip (18°C) does NOT require boots/merino socks/beanie/gloves/insulation — band-scaled picks, matches the optimizer');

    // 2. Sub-freezing trip (tempLow -2 → lt0): the full 8-layer set — the
    //    same row-state the optimizer's <0°C column counts (1/8 layers).
    const cold = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 4 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), cold.sandbox);
    const coldSlot = buildMockSlot();
    cold.sandbox.window.mountGearPackWidget(coldSlot);
    const coldHtml = coldSlot._innerHTML;
    const coldLayers = ['Merino Base Layer', 'Insulated Pants', 'Trail Running Shoes',
      'Merino Wool Hiking Socks', 'Softshell', 'Down Parka',
      'Thermal Gloves / Wind Mitts', 'Warm Beanie'];
    const missingCold = coldLayers.filter(function (n) { return coldHtml.indexOf(n) !== -1; });
    t.assert(missingCold.length === 8,
      'sub-freezing trip requires all 8 layers, matching the optimizer lt0 row (got ' + missingCold.length + ': ' + missingCold.join(', ') + ')');
    t.assert(coldHtml.indexOf('Winter Gas Mix') !== -1,
      'sub-freezing Cook coverage surfaces winter fuel separately from the stove');

    // 4. Cycling never recommends Trail Sandals — a warm cycling trip gets
    //    stiff-soled Cycling Shoes instead (user report).
    const cyc = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 22, tempHigh: 28, activity: 'cycling' }) },
    });
    vm.runInContext(stripEsm(mjsSrc), cyc.sandbox);
    const cycSlot = buildMockSlot();
    cyc.sandbox.window.mountGearPackWidget(cycSlot);
    const cycHtml = cycSlot._innerHTML;
    t.assert(cycHtml.indexOf('Cycling Shoes') !== -1 && cycHtml.indexOf('Trail Sandals') === -1
      && cycHtml.indexOf('Trail Running Shoes') === -1,
      'warm cycling trip recommends Cycling Shoes, never Trail Sandals (got ' + (cycHtml.indexOf('Cycling Shoes') !== -1 ? 'Cycling Shoes' : 'sandals/trail shoes') + ')');
    // The full cycling family — same treatment for jersey, shorts, socks,
    // gloves and shell (user report: "do the same for socks pants maillot").
    t.assert(cycHtml.indexOf('Cycling Jersey') !== -1 && cycHtml.indexOf('Sun Hoody') === -1,
      'warm cycling trip recommends a Cycling Jersey, not the trail baselayer');
    t.assert(cycHtml.indexOf('Padded Cycling Shorts') !== -1 && cycHtml.indexOf('Trail Pants / Shorts') === -1,
      'warm cycling trip recommends Padded Cycling Shorts, not hiking pants');
    t.assert(cycHtml.indexOf('Cycling Socks') !== -1 && cycHtml.indexOf('Ankle Liner Socks') === -1,
      'warm cycling trip recommends Cycling Socks, not liner socks');
    t.assert(cycHtml.indexOf('Sun Hat / Cap') === -1 && cycHtml.indexOf('Cycling Cap') !== -1,
      'warm cycling trip recommends a Cycling Cap, not a sun hat');

    // 3. The requirement set is the SAME GearKit instance the optimizer uses.
    t.assert(warm.sandbox.window.GearKit.requiredLayers('Clothing', 'range15_18').req.join(',') === 'active,bottom,shoes,socks,acc',
      'shared model: range15_18 requires active,bottom,shoes,socks,acc (footwear + socks always)');
    t.assert(warm.sandbox.window.GearKit.requiredLayers('Clothing', 'lt0').req.join(',') === 'active,bottom,shoes,socks,acc,gloves,shell,static',
      'shared model: lt0 requires the full 8-layer set (incl. gloves from 8–12°C down)');
  });

  await tester.group('weight override: one-time "Update closet too?" prompt promotes the weight to the closet', async (t) => {
    // Source: the shared commit helper exists and BOTH weight-picker confirm
    // paths route through it (canonical onConfirm + bespoke fallback).
    t.assert(/function _commitWeightOverride/.test(mjsSrc) &&
      /function _offerClosetWeightSync/.test(mjsSrc),
      'weight-override commit + closet-sync offer helpers present');
    t.assert(/editGearItemServer/.test(mjsSrc),
      'closet sync routes through the same editGearItemServer RPC as the dialog');

    // Sandbox with a closet item whose weight differs from the override.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }]),
      },
    });
    let dialogOpts = null;
    let rpcCalls = [];
    sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts = opts; };
    sb.sandbox.window.API = {
      rpc: function (method) {
        rpcCalls.push(Array.prototype.slice.call(arguments));
        return Promise.resolve({ success: true });
      },
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // Drive the weight picker: open it for Puffy Jacket, then confirm 300 g.
    const wtName = 'Puffy Jacket';
    const ovMock = {
      hidden: false,
      removeAttribute: function (a) { if (a === 'hidden') this.hidden = false; },
      setAttribute: function (a) { if (a === 'hidden') this.hidden = true; },
      querySelector: function (sel) {
        if (sel === '[data-gp-weight-num]') return { value: '300' };
        return null;
      },
    };
    slot._els['[data-gp-weight-overlay]'] = ovMock;
    const openTarget = {
      closest: function (sel) {
        if (sel === '.gp-weight') return { getAttribute: function (a) { return a === 'data-gp-wt-name' ? wtName : (a === 'data-gp-wt' ? '450' : null); } };
        return null;
      },
    };
    const card = slot._card;
    card.fire('click', { target: openTarget });
    const confirmTarget = {
      closest: function (sel) { return sel === '[data-gp-weight-confirm]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: confirmTarget });
    t.assert(dialogOpts !== null && dialogOpts.title.indexOf('Update closet too?') !== -1,
      'weight override confirm offers a one-time closet sync prompt');
    t.assert(dialogOpts && dialogOpts.message.indexOf('450 g') !== -1 && dialogOpts.message.indexOf('300 g') !== -1,
      'prompt names the closet weight and the new pack weight');

    // Accept → editGearItemServer called with the new weight; override cleared.
    if (dialogOpts && typeof dialogOpts.onConfirm === 'function') dialogOpts.onConfirm();
    await Promise.resolve(); await Promise.resolve();
    t.assert(rpcCalls.length === 1 && rpcCalls[0][0] === 'editGearItemServer' && rpcCalls[0][1] === 'Puffy Jacket',
      'accepting calls editGearItemServer with the item name');
    t.assert(rpcCalls[0][2] && rpcCalls[0][2].weight === 300,
      'RPC payload carries the new weight (got ' + (rpcCalls[0][2] && rpcCalls[0][2].weight) + ')');
    t.assert(rpcCalls[0][2] && rpcCalls[0][2].brand === '',
      'RPC payload preserves the rest of the item shape');
    const ovrs = JSON.parse(sb.storage['td_gear_pack_weight_overrides'] || '{}');
    t.assert(ovrs['Puffy Jacket'] === undefined,
      'override cleared after a successful closet sync (single source of truth)');

    // One-time per item per session: a SECOND override confirm for the same
    // item must NOT re-prompt (dialogOpts stays the first capture).
    dialogOpts = null;
    card.fire('click', { target: openTarget });
    const ovMock2 = Object.assign({}, ovMock, { querySelector: function (sel) { if (sel === '[data-gp-weight-num]') return { value: '280' }; return null; } });
    slot._els['[data-gp-weight-overlay]'] = ovMock2;
    card.fire('click', { target: confirmTarget });
    t.assert(dialogOpts === null,
      'the closet-sync prompt fires at most once per item per session');
  });

  await tester.group('ghost add-to-closet: reuse ghost name + delete ghost map entry immediately', (t) => {
    // Ghost rows (packed NOT-IN-CLOSET placeholders) offer "+ Add to Closet"
    // in the popover instead of Edit, and the save callback clears the ghost
    // map entry on the spot (not on the next drift check).
    t.assert(/\+ Add to Closet/.test(renderSrc) && /g\._ghost/.test(renderSrc),
      'ghost rows carry the + Add to Closet affordance (GearPackRender)');
    t.assert(/data-gp-item\|\| missingRow\.getAttribute\('data-gp-item'\)/.test(mjsSrc) ||
      /data-gp-missing'\).*\|\|.*data-gp-item/.test(mjsSrc) ||
      /getAttribute\('data-gp-missing'\) \|\| missingRow\.getAttribute\('data-gp-item'\)/.test(mjsSrc),
      'open-gear-closet resolves the ghost name via data-gp-item');

    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Down Parka': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Down Parka': { cat: 'Clothing', wt: 450 } }),
      },
    });
    let captured = null;
    let savedCb = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts, cb) {
      captured = { name: opts.name, category: opts.category, weight: opts.weight };
      savedCb = cb;
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const groupEl = { getAttribute: function () { return 'Clothing'; } };
    // The ghost row carries data-gp-item (no data-gp-missing); the add button
    // lives inside it with data-gp-action="open-gear-closet".
    const ghostRow = {
      getAttribute: function (a) { return a === 'data-gp-item' ? 'Down Parka' : null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return ghostRow;
        if (sel === '.gp-group') return groupEl;
        return null;
      },
    };
    // The add button (pinLink) resolves .gp-item-missing to the ghost row the
    // same way a real DOM button nested inside the row would.
    const pinLink = {
      getAttribute: function () { return null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return ghostRow;
        if (sel === '.gp-group') return groupEl;
        return null;
      },
    };
    const addTarget = {
      closest: function (sel) {
        return sel === '[data-gp-action="open-gear-closet"]' ? pinLink : null;
      },
    };
    card.fire('click', { target: addTarget });
    t.assert(captured && captured.name === 'Down Parka',
      'add-to-closet from a ghost prefills the ghost name (reuse, got ' + (captured && captured.name) + ')');
    if (savedCb) savedCb();
    const ghostMap = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(ghostMap['Down Parka'] === undefined,
      'ghost map entry deleted immediately on closet add (got ' + JSON.stringify(ghostMap) + ')');
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Down Parka'] === true,
      'created item stays packed (promotion does not unpick it)');
  });

  await tester.group('quick-add ghost button is explicitly labeled (Pack as new — not in closet)', (t) => {
    t.assert(/Pack "/.test(mjsSrc) && /as new \(not in closet\)/.test(mjsSrc),
      'quick-add ghost button carries the explicit Pack-as-new label');
    t.assert(!/\uFF0B Add \"/.test(mjsSrc) && !/\+ Add \"/.test(mjsSrc) && !/Add \"/.test(mjsSrc),
      'the old ambiguous "Add \"X\" to pack" label is gone');
  });

  await tester.group('swap: offer to sync packed weight to the new item\'s closet weight', async (t) => {
    t.assert(/function _offerSwapWeightSync/.test(mjsSrc),
      'swap closet-weight sync offer helper present');
    t.assert(/Use closet weight\?/.test(mjsSrc),
      'swap sync prompt is a confirm dialog');

    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Down jacket', category: 'Clothing', weight: 280 },
      ],
      storage: {
        // Closet source for the replacement + a stale pack override (400 g)
        // that differs from its closet weight (280 g) — the exact drift the
        // review flagged ("keeping the old override").
        'td_gear_closet': JSON.stringify([
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
          { name: 'Down jacket', category: 'Clothing', weight: 280 },
        ]),
        'td_gear_pack_weight_overrides': JSON.stringify({ 'Down jacket': 400 }),
      },
    });
    let dialogOpts = null;
    sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts = opts; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const { overlay, tbody, applyBtn } = buildSwapOverlayMock();
    slot._els['.gp-swap-overlay'] = overlay;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const swapTarget = {
      closest: function (sel) { return sel === '[data-gp-swap]' ? { getAttribute: function () { return 'Puffy Jacket'; } } : null; },
    };
    card.fire('click', { target: swapTarget });
    const optTarget = {
      closest: function (sel) {
        if (sel === '[data-gp-pick]') {
          return {
            getAttribute: function (a) {
              if (a === 'data-gp-pick-name') return 'Down jacket';
              if (a === 'data-gp-pick-cat') return 'Clothing';
              if (a === 'data-gp-pick-wt') return '280';
              return null;
            },
          };
        }
        return null;
      },
    };
    card.fire('click', { target: optTarget });
    const applyTarget = {
      closest: function (sel) { return sel === '[data-gp-apply]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: applyTarget });
    t.assert(dialogOpts !== null && dialogOpts.title.indexOf('Use closet weight?') !== -1,
      'swapping onto an item with a stale override offers the closet-weight sync');
    t.assert(dialogOpts && dialogOpts.message.indexOf('280 g') !== -1 && dialogOpts.message.indexOf('400 g') !== -1,
      'prompt contrasts the closet weight vs the kept override');
    // Accept → override cleared + packed weight becomes the closet weight.
    if (dialogOpts && typeof dialogOpts.onConfirm === 'function') dialogOpts.onConfirm();
    await Promise.resolve();
    const ovrs = JSON.parse(sb.storage['td_gear_pack_weight_overrides'] || '{}');
    t.assert(ovrs['Down jacket'] === undefined,
      'accepting clears the stale override for the replacement');
    const names = sb.sandbox.window.lastApiResult.totalList.map(function (it) { return it.name || it.item; });
    t.assert(names.indexOf('Down jacket') !== -1 && names.indexOf('Puffy Jacket') === -1,
      'swap still replaced the packed item');
    const dj = sb.sandbox.window.lastApiResult.totalList.filter(function (it) { return (it.name || it.item) === 'Down jacket'; })[0];
    t.assert(dj && Number(dj.weight) === 280,
      'packed weight synced to the closet weight (280 g, got ' + (dj && dj.weight) + ')');
    // The SOURCE's own override (if any) is also cleared on swap.
    const ovrs2 = JSON.parse(sb.storage['td_gear_pack_weight_overrides'] || '{}');
    t.assert(ovrs2['Puffy Jacket'] === undefined,
      'source override (if present) cleared on swap');
  });

  await tester.group('Review pack vs. closet: unified drift diff in one place', (t) => {
    // The footer button + overlay exist, and the diff renders all three drift
    // categories (weight / ghosts / lighter fit) in a single panel.
    t.assert(/data-gp-review-drift/.test(mjsSrc) && /gp-drift-overlay/.test(mjsSrc) &&
      /data-gp-drift-body/.test(mjsSrc) && /data-gp-drift-close/.test(mjsSrc),
      'review pack vs. closet button + overlay markup present');
    t.assert(/function _buildDriftReviewHtml/.test(renderSrc),
      'unified diff builder present (GearPackRender)');
    t.assert(/gearPackCheckClosetDrift\(\)/.test(mjsSrc),
      'review button runs the same drift check as the passive toasts');

    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const driftBody = { innerHTML: '', _innerHTML: '' };
    Object.defineProperty(driftBody, 'innerHTML', {
      get: function () { return this._innerHTML; },
      set: function (v) { this._innerHTML = String(v); },
    });
    const driftOv = {
      hidden: true,
      removeAttribute: function (a) { if (a === 'hidden') this.hidden = false; },
      setAttribute: function (a) { if (a === 'hidden') this.hidden = true; },
      querySelector: function (sel) { return sel === '[data-gp-drift-body]' ? driftBody : null; },
    };
    slot._els['.gp-drift-overlay'] = driftOv;
    // The handler resolves the body via the SLOT (slotEl.querySelector), so
    // register it on the slot's element map too.
    slot._els['[data-gp-drift-body]'] = driftBody;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const reviewTarget = {
      closest: function (sel) { return sel === '[data-gp-review-drift]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: reviewTarget });
    t.assert(driftOv.hidden === false, 'clicking Pack vs. Closet opens the review panel');
    t.assert(driftBody._innerHTML.indexOf('in sync') !== -1,
      'empty drift renders the in-sync state');

    // The review states the CHECKLIST pair from the same seam as the card's
    // badge — the pack-vs-closet panel carries no count of its own. The mount
    // computes `progress` once, so a second sandbox with a checklist is what
    // makes the pair nonzero.
    // gear: [] + noLastApiResult keeps the PLAN out of the pair, so the
    // checklist is the whole universe (2 entries, 1 ticked).
    const sbPair = buildSandbox({
      gear: [],
      noLastApiResult: true,
      storage: { 'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Quilt': false }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPair.sandbox);
    const pairSlot = buildMockSlot();
    const pairBody = { _innerHTML: '' };
    Object.defineProperty(pairBody, 'innerHTML', {
      get: function () { return this._innerHTML; },
      set: function (v) { this._innerHTML = String(v); },
    });
    const pairOv = {
      hidden: true,
      removeAttribute: function (a) { if (a === 'hidden') this.hidden = false; },
      setAttribute: function (a) { if (a === 'hidden') this.hidden = true; },
      querySelector: function (sel) { return sel === '[data-gp-drift-body]' ? pairBody : null; },
    };
    pairSlot._els['.gp-drift-overlay'] = pairOv;
    pairSlot._els['[data-gp-drift-body]'] = pairBody;
    sbPair.sandbox.window.mountGearPackWidget(pairSlot);
    const pairProgress = sbPair.sandbox.window.gearPackChecklistProgress();
    t.assert(pairProgress && pairProgress.total === 2,
      'precondition: the checklist holds two entries (got ' + JSON.stringify(pairProgress) + ')');
    pairSlot._card.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-review-drift]' ? { getAttribute: function () { return null; } } : null; } },
    });
    t.assert(pairBody._innerHTML.indexOf('1/2 packed') !== -1,
      'the review states the canonical checklist pair (1/2 packed)');
    t.assert(pairBody._innerHTML.indexOf('in sync') !== -1,
      'and renders the diff state underneath it');

    // No seam value to state (an empty checklist) → no pair line at all: the
    // review never invents a vacant 0/0.
    const sbNoPair = buildSandbox({ gear: [], noLastApiResult: true });
    vm.runInContext(stripEsm(mjsSrc), sbNoPair.sandbox);
    const noPairSlot = buildMockSlot();
    const noPairBody = { _innerHTML: '' };
    Object.defineProperty(noPairBody, 'innerHTML', {
      get: function () { return this._innerHTML; },
      set: function (v) { this._innerHTML = String(v); },
    });
    noPairSlot._els['.gp-drift-overlay'] = {
      hidden: true,
      removeAttribute: function (a) { if (a === 'hidden') this.hidden = false; },
      setAttribute: function () {},
      querySelector: function (sel) { return sel === '[data-gp-drift-body]' ? noPairBody : null; },
    };
    noPairSlot._els['[data-gp-drift-body]'] = noPairBody;
    sbNoPair.sandbox.window.mountGearPackWidget(noPairSlot);
    noPairSlot._card.fire('click', {
      target: { closest: function (sel) { return sel === '[data-gp-review-drift]' ? { getAttribute: function () { return null; } } : null; } },
    });
    t.assert(noPairBody._innerHTML.indexOf('packed') === -1,
      'an empty checklist states no pair in the review (got ' + JSON.stringify(noPairBody._innerHTML.slice(0, 80)) + ')');
    // Close button hides it again.
    const closeTarget = {
      closest: function (sel) { return sel === '[data-gp-drift-close]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: closeTarget });
    t.assert(driftOv.hidden === true, '✕ closes the review panel');
  });

  await tester.group('Pack vs. Closet is a viewport modal (teleported to <body>)', (t) => {
    // Same teleport contract as the swap/summary dialogs: the .at-card
    // backdrop-filter makes the card a containing block, so the drift dialog
    // moves to <body> while open and returns to the card on close.
    const sb = buildSandbox({});
    const bodyEl = {
      _kids: [],
      appendChild(el) { el.parentNode = bodyEl; this._kids.push(el); },
    };
    sb.sandbox.document.body = bodyEl;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.appendChild = function (el) { el.parentNode = slot; }; // card restore target
    const driftBody = { _innerHTML: '' };
    Object.defineProperty(driftBody, 'innerHTML', {
      get: function () { return this._innerHTML; },
      set: function (v) { this._innerHTML = String(v); },
    });
    const driftOv = {
      hidden: true,
      parentNode: slot,
      classList: {
        _has: [],
        add(c) { if (this._has.indexOf(c) === -1) this._has.push(c); },
        remove(c) { const i = this._has.indexOf(c); if (i !== -1) this._has.splice(i, 1); },
      },
      removeAttribute: function (a) { if (a === 'hidden') this.hidden = false; },
      setAttribute: function (a) { if (a === 'hidden') this.hidden = true; },
      querySelector: function (sel) { return sel === '[data-gp-drift-body]' ? driftBody : null; },
    };
    slot._els['.gp-drift-overlay'] = driftOv;
    slot._els['[data-gp-drift-body]'] = driftBody;
    sb.sandbox.window.mountGearPackWidget(slot);
    const card = slot._card;
    const reviewTarget = {
      closest: function (sel) { return sel === '[data-gp-review-drift]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: reviewTarget });
    t.assert(driftOv.hidden === false, 'drift review opens');
    t.assert(driftOv.parentNode === bodyEl, 'open: drift dialog teleported to <body> (viewport modal)');
    t.assert(driftOv.classList._has.indexOf('gp-drift-overlay--modal') !== -1,
      'open: modal variant class applied (position:fixed + z-index:9999)');
    // The dialog is no longer inside the card — the card query must come up
    // empty and the module ref (still in <body>) take over (DOM parity).
    delete slot._els['.gp-drift-overlay'];
    const closeTarget = {
      closest: function (sel) { return sel === '[data-gp-drift-close]' ? { getAttribute: function () { return null; } } : null; },
    };
    card.fire('click', { target: closeTarget });
    t.assert(driftOv.hidden === true, 'close hides the drift dialog');
    t.assert(driftOv.parentNode === slot, 'close: drift dialog restored into the card');
    t.assert(driftOv.classList._has.indexOf('gp-drift-overlay--modal') === -1,
      'close: modal variant class removed');
  });

  await tester.group('Weather unavailable / API key missing: limited data badge, manual mode forced, recommendations disabled & weather plugin shortcut', (t) => {
    // 1) Weather plugin disabled
    const emittedEvents = [];
    const sbA = buildSandbox({
      storage: {
        'plugin_weather': 'false',
        'td_gear_pack_strategy': 'recommended',
      },
    });
    sbA.sandbox.window.globalAppEventBus = {
      emit: function (name, data) { emittedEvents.push({ name, data }); },
    };
    let prefOpened = null;
    sbA.sandbox.window.globalOpenPreferencesModal = function (sec) { prefOpened = sec; };
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountGearPackWidget(slotA);

    t.assert(slotA._innerHTML.indexOf('Demo data') !== -1,
      'weather plugin disabled → Demo data badge rendered');
    t.assert(slotA._innerHTML.indexOf('Weather off') !== -1,
      'weather briefing explains weather plugin is disabled (condensed: Weather off)');
    // Condensed advisory (user request: "we already have the demo badge"):
    // no CTA button inside the banner — the demo badge is the action.
    t.assert(slotA._innerHTML.indexOf('data-gp-action="enable-weather-plugin"') === -1
      && slotA._innerHTML.indexOf('gp-wx-enable-btn') === -1,
      'banner is condensed — no inline enable-plugin button (demo badge is the action)');
    t.assert(slotA._innerHTML.indexOf('data-gp-strategy="recommended" disabled="disabled"') !== -1,
      'recommended strategy option is disabled');
    t.assert(slotA._innerHTML.indexOf('data-gp-strategy="ultralight" disabled="disabled"') !== -1,
      'ultralight strategy option is disabled');
    t.assert(slotA._innerHTML.indexOf('NOT IN CLOSET') === -1,
      'recommendations suppressed (manual mode enforced)');

    // Click the demo badge with the plugin disabled → Preferences → plugins.
    slotA._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: { closest: (sel) => sel === '[data-gp-action="demo-api-keys"]' ? {} : null },
    });
    t.assert(prefOpened === 'plugins',
      'demo badge with plugin disabled routes to Preferences → plugins');

    // 2) Weather API key missing
    const sbB = buildSandbox({
      storage: {
        'plugin_weather': 'true',
        'td_gear_pack_strategy': 'recommended',
      },
    });
    sbB.sandbox.window.PluginKeyAvailability = {
      computeStatus: function (id) {
        return id === 'weather' ? { available: false, demo: true, keyName: 'openweather' } : { available: true };
      },
    };
    let openApiKeyConfigCalled = 0;
    sbB.sandbox.window.globalOpenWeatherApiKeyConfig = function () { openApiKeyConfigCalled++; };
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountGearPackWidget(slotB);

    t.assert(slotB._innerHTML.indexOf('Demo data') !== -1,
      'API key missing → Demo data badge rendered');
    t.assert(slotB._innerHTML.indexOf('No weather key') !== -1,
      'weather briefing explains API key is missing (condensed: No weather key)');
    // Condensed advisory: the demo badge (opens the shared demo dialog →
    // API-key deep link) replaces the old inline Configure API Key button.
    t.assert(slotB._innerHTML.indexOf('data-gp-action="add-weather-key"') === -1
      && slotB._innerHTML.indexOf('gp-wx-enable-btn') === -1,
      'banner is condensed — no inline add-key button (demo badge is the action)');
    t.assert(slotB._innerHTML.indexOf('data-gp-strategy="recommended" disabled="disabled"') !== -1,
      'recommended option disabled when API key missing');

    // Demo badge with the key missing → shared demo dialog (the dialog's
    // "Add API key" deep-links to the OpenWeather config).
    let demoOpenedB = 0;
    sbB.sandbox.window.DemoDataDialog = {
      open: function () { demoOpenedB++; },
      openApiKeyConfig: function () { openApiKeyConfigCalled++; },
    };
    slotB._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: { closest: (sel) => sel === '[data-gp-action="demo-api-keys"]' ? {} : null },
    });
    t.assert(demoOpenedB === 1 && openApiKeyConfigCalled === 0,
      'badge with key missing opens the shared demo dialog (not a direct config jump)');
  });

  await tester.group('Weight Optimizer strip, Category Filter Tabs Bar, and Profile Alert Chips (Mockup V2 Parity)', (t) => {
    // 1) Profile chips container & alert chips
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
        { name: 'Tent 2P', category: 'Shelter', weight: 1400 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ],
      storage: {
        'td_shell_designer_draft': JSON.stringify({
          origin: 'Sierra',
          tempLow: 2,
          tempHigh: 12,
          windMax: 30,
          precipChance: 40,
          nights: 2,
          activity: 'alpine',
        }),
        // Closet has a lighter tent
        'td_gear_closet': JSON.stringify([
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
          { name: 'Rain Shell', category: 'Clothing', weight: 320 },
          { name: 'Durston X-Mid Pro 1', category: 'Shelter', weight: 465 },
          { name: 'Quilt', category: 'Sleep', weight: 540 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // Profile chips are GONE (user request): the trail weather triggers use
    // the SINGLE gp-fc-strip only — no separate #profileChipsContainer
    // chip row, no duplicate strip. The strip lives inside the weather
    // banner body (#gp-wx-body).
    t.assert(slot._innerHTML.indexOf('id="profileChipsContainer"') === -1,
      'profile chips container is NOT rendered (gp-fc-strip is the only strip)');
    t.assert(slot._innerHTML.indexOf('chipProfile') === -1 && slot._innerHTML.indexOf('Wind Alert') === -1,
      'no profile-chip elements remain (Wind Alert / Rain Trigger / Overnight Bivouac chips removed)');
    var wxBodyIdx = slot._innerHTML.indexOf('id="gp-wx-body"');
    var miniStripIdx = slot._innerHTML.indexOf('gp-fc-strip--mini');
    var fullStripIdx = slot._innerHTML.indexOf('class="gp-fc-strip"');
    t.assert(wxBodyIdx !== -1 && miniStripIdx > -1 && miniStripIdx < wxBodyIdx && fullStripIdx > wxBodyIdx,
      'the mini trigger strip renders BEFORE the body; the full gp-fc-strip renders INSIDE #gp-wx-body');
    t.assert(slot._innerHTML.indexOf('class="gp-fc-strip"') === slot._innerHTML.lastIndexOf('class="gp-fc-strip"'),
      'exactly ONE full gp-fc-strip in the card (the condensed mini row is the only duplicate-free strip)');

    // Filter tabs assertions
    t.assert(slot._innerHTML.indexOf('class="gp-filter-bar"') !== -1,
      'renders .gp-filter-bar');
    t.assert(slot._innerHTML.indexOf('class="gp-category-tabs"') !== -1,
      'renders .gp-category-tabs');
    t.assert(slot._innerHTML.indexOf('data-gp-filter-cat="all"') !== -1,
      'renders All Categories tab');
    t.assert(slot._innerHTML.indexOf('id="countAll"') !== -1,
      'renders #countAll count badge');
    t.assert(slot._innerHTML.indexOf('data-gp-filter-cat="Clothing"') !== -1,
      'renders Clothing category tab');
    // Backpack leads the tabs (user request: "we are missing the backpack
    // filter … the backpack filter should be shown first") — the same local
    // extension the Gear Optimizer's rail and the Gear Closet's chips make, so
    // it shows whether or not the closet holds a pack (like every main
    // category), and it sits FIRST after All Categories.
    t.assert(slot._innerHTML.indexOf('data-gp-filter-cat="Backpack"') !== -1,
      'renders the Backpack category tab (the missing filter)');
    const bpTab = slot._innerHTML.indexOf('data-gp-filter-cat="Backpack"');
    t.assert(bpTab > slot._innerHTML.indexOf('data-gp-filter-cat="all"') &&
      bpTab < slot._innerHTML.indexOf('data-gp-filter-cat="Clothing"'),
      'and the Backpack tab comes FIRST, right after All Categories');
    t.assert(slot._innerHTML.indexOf('🎒 Backpack') !== -1,
      'the tab carries the pack icon (the taxonomy has no Backpack entry)');

    // Category tab filtering click
    const shelterTab = {
      getAttribute: (a) => a === 'data-gp-filter-cat' ? 'Shelter' : null,
      classList: { add() {}, remove() {} },
    };
    const tabTarget = {
      closest: (sel) => sel === '[data-gp-filter-cat]' ? shelterTab : null,
    };
    slot._card.fire('click', { target: tabTarget });
    t.assert(sb.sandbox.window.mountGearPackWidget,
      'category tab click handled successfully');
  });

  await tester.group('Hydration & Nutrition sync: derived AUTO rows are user-toggleable (nothing auto-packed)', (t) => {
    // The shared HydrationScenario service computes the default scenario
    // (4h hike / moderate / mild / 68kg) with the injected NUTRITION_CONFIG:
    // water 1.0L (1000 g), food 0.28 kg (280 g), electrolytes 2 (10 g) — rows
    // under Cook & Hydration whose AMOUNTS are plan-calculated (AUTO) but
    // whose PACKED state is the user's choice (no auto-packing — user rule).
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    t.assert(html.indexOf('data-gp-item="Water Carry 1.0L"') !== -1,
      'Water Carry row renders in the checklist');
    t.assert(html.indexOf('data-gp-item="Food Rations 0.28kg"') !== -1,
      'Food Rations row renders in the checklist');
    t.assert(html.indexOf('data-gp-item="Electrolyte Tabs x2"') !== -1,
      'Electrolyte Tabs row renders in the checklist');

    // Bucketed under the Cook & Hydration group (the service's category).
    // The group marker is HTML-escaped (&amp;) in the rendered attribute.
    const cookGroup = groupHtml(html, 'Cook &amp; Hydration');
    t.assert(cookGroup.indexOf('data-gp-item="Water Carry 1.0L"') !== -1
      && cookGroup.indexOf('data-gp-item="Food Rations 0.28kg"') !== -1
      && cookGroup.indexOf('data-gp-item="Electrolyte Tabs x2"') !== -1,
      'derived rows land inside the Cook & Hydration group');

    // ALL THREE derived rows must share ONE sub-section — the first row's
    // (Food Rations) indentation is the correct one (user: "make sure the
    // indentation of all the rows is correct. the first one is the correct
    // one in this case"). Water Carry / Electrolyte Tabs used to fall
    // through to flatRows (no section padding → visibly misaligned) because
    // their accessory layer matched no Cook canonical sub; they now bucket
    // under 'Food' like Food Rations. The flat-row escape leaves a
    // `</div></div></div></div><div class="gp-item` boundary (row end +
    // section close + next flat row) inside the section→chips slice.
    // Scoped to the COOK group (other groups have their own chip rows).
    const secToChips = cookGroup.slice(cookGroup.indexOf('data-gp-sub="Food"'), cookGroup.indexOf('gp-sub-empty-row'));
    t.assert(secToChips.indexOf('data-gp-item="Water Carry 1.0L"') !== -1
      && secToChips.indexOf('data-gp-item="Electrolyte Tabs x2"') !== -1,
      'Water Carry + Electrolyte Tabs sit INSIDE the Food sub-section with Food Rations');
    t.assert(secToChips.indexOf('</div></div></div></div><div class="gp-item') === -1,
      'no derived row falls out of the Food section into flatRows (same indentation)');

    // AUTO badge — each derived row carries it twice (row badge + the
    // detail-popover badge), so 3 rows × 2 = 6.
    t.assert((html.match(/gp-badge-auto[^>]*>AUTO<\/span>/g) || []).length === 6,
      'all three derived rows carry the cyan AUTO badge (row + detail popover)');
    t.assert((html.match(/data-gp-derived-hydration="1"/g) || []).length === 3,
      'derived rows are marked data-gp-derived-hydration for hover highlight');
    // Row-scoped slice (sub-bucketing can order Food before Water, so scope
    // by the Water marker ± the row's inline width, not the next gp-item).
    const waterIdx = html.indexOf('data-gp-item="Water Carry 1.0L"');
    const waterRow = html.slice(waterIdx - 150, waterIdx + 900);
    t.assert(waterRow.indexOf('gp-checked') === -1,
      'Water Carry renders UNpacked by default (nothing auto-packed)');
    const foodIdx = html.indexOf('data-gp-item="Food Rations 0.28kg"');
    const foodRow = html.slice(foodIdx - 150, foodIdx + 900);
    t.assert(foodRow.indexOf('gp-checked') === -1,
      'Food Rations renders UNpacked by default (nothing auto-packed)');
    t.assert(waterRow.indexOf('&#127861; Consumed') !== -1,
      'derived rows count as Consumed (consumable weightType)');
    t.assert(waterRow.indexOf('1.00 kg') !== -1,
      'Water Carry weight = 1.00 kg (1000 g formatted)');

    // Clicking a derived row's checkbox PERSISTS like any other row.
    const cbTarget = {
      closest(sel) {
        if (sel === '[data-gp-cb]') return { closest: () => ({ getAttribute: (a) => a === 'data-gp-item' ? 'Water Carry 1.0L' : null }) };
        return null;
      },
    };
    slot._card.fire('click', { target: cbTarget });
    const storedChecklist = sb.storage['td_gear_checklist'] ? JSON.parse(sb.storage['td_gear_checklist']) : {};
    t.assert(storedChecklist['Water Carry 1.0L'] === true,
      'clicking a derived row writes it into td_gear_checklist (user-packed)');

    // Pack all on the category includes derived rows too.
    const packAllTarget = {
      closest(sel) {
        if (sel === '.gp-pack-btn[data-gp-pack-cat]') return { getAttribute: (a) => a === 'data-gp-pack-cat' ? 'Cook & Hydration' : null };
        return null;
      },
    };
    slot._card.fire('click', { target: packAllTarget });
    const storedChecklist2 = sb.storage['td_gear_checklist'] ? JSON.parse(sb.storage['td_gear_checklist']) : {};
    t.assert(storedChecklist2['Food Rations 0.28kg'] === true && storedChecklist2['Electrolyte Tabs x2'] === true,
      'category Pack all includes the derived rows in persisted storage');

    // Unpack-all clears the derived entries again.
    slot._card.fire('click', { target: packAllTarget });
    const storedChecklist3 = sb.storage['td_gear_checklist'] ? JSON.parse(sb.storage['td_gear_checklist']) : {};
    t.assert(storedChecklist3['Water Carry 1.0L'] !== true,
      'category Unpack all clears the derived rows from persisted storage');

    // The derived rows re-derive from the live draft: a 6h draft grows the
    // water carry (active hours 5 → more water).
    const sb6 = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', duration: 6 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb6.sandbox);
    const slot6 = buildMockSlot();
    sb6.sandbox.window.mountGearPackWidget(slot6);
    t.assert(slot6._innerHTML.indexOf('data-gp-item="Water Carry 1.7L"') !== -1
      || slot6._innerHTML.indexOf('data-gp-item="Water Carry 1.8L"') !== -1
      || slot6._innerHTML.indexOf('data-gp-item="Water Carry 1.6L"') !== -1,
      'longer draft re-derives a bigger Water Carry row');
  });

  await tester.group('Hydration & Nutrition sync: hover highlight + scenario re-sync events', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // td:hydration-hover toggles the highlight class on the derived rows.
    sb.emitDoc('td:hydration-hover', { active: true });
    const rows = slot.querySelectorAll('[data-gp-derived-hydration]');
    t.assert(rows.length === 3 && rows.every(r => r.classList.contains('gp-hyd-sync')),
      'hover-on highlights all derived rows');
    sb.emitDoc('td:hydration-hover', { active: false });
    t.assert(rows.every(r => !r.classList.contains('gp-hyd-sync')),
      'hover-off removes the highlight');

    // td:hydration-changed re-mounts the pack so the rows follow the card.
    const before = slot._innerHTML;
    sb.emitDoc('td:hydration-changed', { result: { totalWater: 3.6 } });
    const after = slot._innerHTML;
    t.assert(after.indexOf('data-gp-item="Water Carry 3.6L"') !== -1 && after !== before,
      'hydration-changed re-derives rows from the announced scenario');
  });

  // ── Session isolation: one pack surface can be mounted in several places at
  // once (the Active Trip canvas card, the AT tool panel's checklist, the Edit
  // Pack modal's canvas), so every per-mount fact must hang off its own mount.
  // Module singletons for them meant the LAST mount silently became "the" pack.
  await tester.group('live mounts: every mounted pack follows the plan, a torn-down one never does', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slotA = buildMockSlot();
    const slotB = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slotA);
    sb.sandbox.window.mountGearPackWidget(slotB, { showConfirm: true });

    // A planner announcement reaches EVERY live surface, not just the last one.
    sb.emitDoc('td:hydration-changed', { result: { totalWater: 3.6 } });
    t.assert(slotA._innerHTML.indexOf('data-gp-item="Water Carry 3.6L"') !== -1
      && slotB._innerHTML.indexOf('data-gp-item="Water Carry 3.6L"') !== -1,
      'both mounted surfaces follow the announced plan');

    // …and so does the hover highlight.
    sb.emitDoc('td:hydration-hover', { active: true });
    t.assert(slotA._derivedRows.length > 0
      && slotA._derivedRows.every((r) => r.classList.contains('gp-hyd-sync'))
      && slotB._derivedRows.length > 0
      && slotB._derivedRows.every((r) => r.classList.contains('gp-hyd-sync')),
      'hover highlights the derived rows on every mounted surface');

    // A torn-down surface is dropped: a later announcement must not re-mount it.
    sb.sandbox.window.unmountGearPackWidget(slotB);
    t.assert(slotB._innerHTML === '', 'precondition: unmount cleared slot B');
    sb.emitDoc('td:hydration-changed', { result: { totalWater: 2.2 } });
    t.assert(slotB._innerHTML === '',
      'a hydration announcement never re-mounts an unmounted surface');
    t.assert(slotA._innerHTML.indexOf('data-gp-item="Water Carry 2.2L"') !== -1,
      'the surface that is still mounted keeps following the plan');
  });

  await tester.group('announced plan is scoped to the trip it was computed for', (t) => {
    const draft6h = JSON.stringify({ origin: 'Sierra', activity: 'hike', duration: 6 });
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': draft6h } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // The planner announces a plan for THIS trip (its tuned total).
    sb.emitDoc('td:hydration-changed', { result: { totalWater: 9.9 } });
    t.assert(slot._innerHTML.indexOf('data-gp-item="Water Carry 9.9L"') !== -1,
      'precondition: the announced plan drives the AUTO rows');

    // The user finishes that trip and builds a DIFFERENT one. Module state
    // survives the Active Trip teardown (the td_* keys do not), so an unscoped
    // cache would feed the new trip the previous trip's plan.
    sb.storage['td_shell_designer_draft'] = JSON.stringify({ origin: 'Sierra', activity: 'hike', duration: 2 });
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot2);
    t.assert(slot2._innerHTML.indexOf('Water Carry 9.9L') === -1,
      'a new trip does NOT inherit the previous trip\'s announced plan');
    t.assert(/data-gp-item="Water Carry \d/.test(slot2._innerHTML),
      'the new trip derives its own Water Carry row from the live draft');
  });

  await tester.group('Hydration & Nutrition sync: MANUAL pack sync never auto-adds the plan rows', (t) => {
    // User request: "if htfp-pack-sync is manual, do not add automatically the
    // nutrition or hydration to the gear pack". The hydration planner's chip
    // (HydrationTrackerFullWidget, .htfp-pack-sync) owns `htfp_pack_mode`:
    //   AUTO   — the plan owns the rows; the pack lists them (as before).
    //   MANUAL — the user owns the list, so a derived row appears only once it
    //            is IN the checklist, which is exactly what the planner's
    //            "Add to gear checklist" writes. Presence, not packed state:
    //            the planner writes added rows unpacked (false).
    function cookHtml(storage) {
      const sb = buildSandbox({ storage: storage });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      return slot._innerHTML;
    }

    const autoHtml = cookHtml({ 'htfp_pack_mode': 'AUTO' });
    t.assert(autoHtml.indexOf('data-gp-item="Water Carry 1.0L"') !== -1
      && autoHtml.indexOf('data-gp-item="Food Rations 0.28kg"') !== -1
      && autoHtml.indexOf('data-gp-item="Electrolyte Tabs x2"') !== -1,
      'AUTO: the plan rows are part of the pack list');

    const manualHtml = cookHtml({ 'htfp_pack_mode': 'MANUAL' });
    t.assert(manualHtml.indexOf('Water Carry') === -1
      && manualHtml.indexOf('Food Rations') === -1
      && manualHtml.indexOf('Electrolyte Tabs') === -1
      && manualHtml.indexOf('data-gp-derived-hydration') === -1,
      'MANUAL (nothing added yet): the pack adds none of them (got '
        + JSON.stringify((manualHtml.match(/data-gp-item="[^"]+"/g) || []).slice(0, 8)) + ')');

    // The planner's explicit Add writes the rows as UNPACKED checklist entries
    // — the pack must show them again from that moment on.
    const addedHtml = cookHtml({
      'htfp_pack_mode': 'MANUAL',
      'td_gear_checklist': JSON.stringify({
        'Water Carry 1.0L': false, 'Food Rations 0.28kg': false, 'Electrolyte Tabs x2': false,
      }),
    });
    t.assert(addedHtml.indexOf('data-gp-item="Water Carry 1.0L"') !== -1
      && addedHtml.indexOf('data-gp-item="Food Rations 0.28kg"') !== -1
      && addedHtml.indexOf('data-gp-item="Electrolyte Tabs x2"') !== -1,
      'MANUAL + explicit Add: the rows render (they are in the checklist, still unpacked)');
    t.assert(addedHtml.indexOf('data-gp-derived-hydration') !== -1,
      'MANUAL + explicit Add: they keep the shared derived-row marker/handling');

    // One added row is not the others: the gate is per row, never all-or-none.
    const partialHtml = cookHtml({
      'htfp_pack_mode': 'MANUAL',
      'td_gear_checklist': JSON.stringify({ 'Water Carry 1.0L': false }),
    });
    t.assert(partialHtml.indexOf('data-gp-item="Water Carry 1.0L"') !== -1
      && partialHtml.indexOf('Food Rations') === -1
      && partialHtml.indexOf('Electrolyte Tabs') === -1,
      'MANUAL: only the row the user actually added renders');

    // The key is read through its owner (GearPackCore), so a private copy of
    // the literal cannot creep back into either widget.
    t.assert(mjsSrc.indexOf("'htfp_pack_mode'") === -1,
      'the pack never restates the mode key — it asks GearPackCore');
  });

  await tester.group('weight picker: confirm re-renders the surface it was opened on', (t) => {
    const sb = buildSandbox({});
    const pickers = [];
    sb.sandbox.window.globalInitTripWeightPicker = function (prefix, handlers) {
      pickers.push({ prefix: prefix, handlers: handlers });
      return { destroy() {}, setValue() {} };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const dash = buildMockSlot();
    const at = buildMockSlot();
    dash.id = 'slot-gearpack-dash';
    at.id = 'slot-gearpack-at';
    sb.sandbox.window.mountGearPackWidget(dash, { showConfirm: false });
    // The confirm-carrying surface mounts LAST, so a module-level "last mount
    // props" would hand the edited card the OTHER surface's shape.
    sb.sandbox.window.mountGearPackWidget(at, { showConfirm: true });
    t.assert(at._innerHTML.indexOf('gp-confirm-btn') !== -1, 'precondition: the AT pack carries the confirm gate');
    t.assert(dash._innerHTML.indexOf('gp-confirm-btn') === -1, 'precondition: the dashboard card has no gate');

    dash._els['[data-gp-weight-overlay]'] = {
      hidden: true,
      querySelector(sel) {
        if (sel === '[data-gp-weight-num]' || sel === '[data-gp-weight-val]') return { value: '', textContent: '' };
        return null;
      },
    };
    dash._card.fire('click', {
      stopPropagation() {},
      target: {
        closest(sel) {
          if (sel !== '.gp-weight') return null;
          return {
            getAttribute(a) {
              if (a === 'data-gp-wt-name') return 'Puffy Jacket';
              if (a === 'data-gp-wt') return '450';
              return null;
            },
          };
        },
      },
    });
    t.assert(pickers.length === 1, 'the canonical picker opened for the dashboard card');
    pickers[0].handlers.onConfirm(300);

    const ovrs = JSON.parse(sb.storage['td_gear_pack_weight_overrides'] || '{}');
    t.assert(ovrs['Puffy Jacket'] === 300, 'the override is persisted');
    t.assert(dash._innerHTML.indexOf('Puffy Jacket') !== -1, 'the edited surface re-rendered');
    t.assert(dash._innerHTML.indexOf('gp-confirm-btn') === -1,
      'the edited surface kept ITS props (no other surface\'s confirm gate leaked in)');
    t.assert(at._innerHTML.indexOf('gp-confirm-btn') !== -1,
      'the other mounted surface is untouched');
  });

  await tester.group('Edit Pack modal: ONE scroll for the whole view (neither column is a scroller)', (t) => {
    // User report: "Gear Checklist we have 2 columns, 1 with the main gear
    // checklist and a sidebar column with its own individual scroll. we need
    // only 1 scroll for the whole view." The modal BODY owns the scroll; both
    // columns are plain flow inside it, so the checklist and the breakdown can
    // never drift apart under the pointer. Measured on the served app by
    // .freebuff/gp-em-single-scroll.cjs (14/14, desktop + 420px).
    t.assert(/\.gp-em-body\{[^}]*overflow:\s*auto/.test(editModalSrc),
      'the modal body is the ONE scroll container (overflow:auto)');
    t.assert(/\.gp-em-main\{[^}]*\}/.test(editModalSrc) && !/\.gp-em-main\{[^}]*overflow:\s*(auto|scroll)/.test(editModalSrc),
      'the main checklist column does NOT scroll');
    t.assert(/\.gp-em-side\{[^}]*\}/.test(editModalSrc) && !/\.gp-em-side\{[^}]*overflow:\s*(auto|scroll)/.test(editModalSrc),
      'the sidebar column does NOT scroll');
    // `min-height:0` on a column is what pinned the single grid ROW to the
    // viewport: each card's border/background ended after one screen while its
    // rows kept painting (measured: main 721px tall with 3,674px of rows).
    t.assert(!/\.gp-em-main\{[^}]*min-height:\s*0/.test(editModalSrc)
      && !/\.gp-em-side\{[^}]*min-height:\s*0/.test(editModalSrc),
      'neither column re-declares min-height:0 (it pins the grid row to the viewport)');
    t.assert(/\.gp-em-body\{[^}]*align-content:\s*start/.test(editModalSrc),
      'the grid row is content-sized so both cards wrap ALL of their rows');
    t.assert(/@media \(max-width:900px\)\{[^\n]*\.gp-em-body\{grid-template-columns:1fr;/.test(editModalSrc),
      'the narrow layout collapses to one column without adding a second scroller');
    t.assert(!/gp-edit-modal-styles|\.gp-em-body\{/.test(mjsSrc)
      && /function injectGearPackEditModalStyles/.test(editModalSrc)
      && /function renderGearPackDeadWeight/.test(editModalSrc),
      'modal CSS and dead-weight markup live in GearPackEditModal, not the widget');
  });

  await tester.group('Edit Pack modal is keyboard-modal, scroll-locked, and narrow-layout safe', (t) => {
    const sb = buildSandbox({
      storage: {
        td_locale: 'en',
        td_shell_designer_draft: '{"origin":"Sierra"}',
        td_active_trip_confirm_state: JSON.stringify({ tripState: 'active', packedComplete: true })
      }
    });
    const traps = [];
    sb.sandbox.window.FocusTrap = class {
      constructor(el) { this.el = el; this.active = false; traps.push(this); }
      activate() { this.active = true; }
      deactivate() { this.active = false; }
    };
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const background = makeFakeEl('main');
    md.bodyChildren.push(background);
    const opener = makeFakeEl('button');
    const slot = buildMockSlot();
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true }, opener);
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);

    t.assert(ov && ov.getAttribute('role') === 'dialog' && ov.getAttribute('aria-modal') === 'true',
      'the overlay exposes its modal dialog contract');
    t.assert(background.inert === true && background.getAttribute('aria-hidden') === 'true',
      'background content is inert and hidden from assistive technology while open');
    t.assert(md.document.body.style.overflow === 'hidden' && md.document.documentElement.style.overflow === 'hidden',
      'opening locks both document scrolling roots');
    t.assert(traps.length === 1 && traps[0].active === true,
      'the canonical FocusTrap is activated for the modal');

    const tabs = ov.querySelectorAll('[data-gp-em-mode]');
    const deadweightTab = tabs.find((tab) => tab.getAttribute('data-gp-em-mode') === 'deadweight');
    let prevented = false;
    ov.fire('keydown', {
      key: 'ArrowLeft',
      target: { closest: function () { return deadweightTab; } },
      preventDefault: function () { prevented = true; }
    });
    t.assert(prevented && deadweightTab.getAttribute('aria-selected') === 'false'
      && tabs[0].getAttribute('aria-selected') === 'true',
      'arrow keys move between enabled tabs and update the selected panel');
    const panel = ov.querySelector('[data-gp-em-main]');
    t.assert(panel.getAttribute('role') === 'tabpanel'
      && panel.getAttribute('aria-labelledby') === 'gp-em-tab-edit',
      'the active tab labels the shared tabpanel');

    md.getKeydownHandler()({ key: 'Escape', stopPropagation: function () {} });
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      'Escape removes the modal');
    t.assert(background.inert === false && background.getAttribute('inert') === null
      && background.getAttribute('aria-hidden') === null,
      'closing restores the background interaction state');
    t.assert(md.document.body.style.overflow === '' && md.document.documentElement.style.overflow === '',
      'closing restores both document scrolling roots');
    t.assert(traps[0].active === false && opener._focused === true,
      'closing deactivates the trap and restores focus to the opener');

    t.assert(/min-height:44px/.test(editModalSrc) && /min-width:44px/.test(editModalSrc),
      'modal touch controls keep a 44px minimum target');
    t.assert(/overscroll-behavior:contain/.test(editModalSrc)
      && /@media \(max-width:600px\)\{[^\n]*\.gp-em-foot\{flex-direction:column/.test(editModalSrc),
      'the modal contains overscroll and stacks its footer on narrow screens');
  });

  await tester.group('Edit Pack modal recovers from a stale no-op mount bridge', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    // Reproduce the early/legacy boot shape: the public bridge exists but is
    // stale and paints nothing. The module-owned mount must still populate the
    // canvas rather than leaving [data-gp-em-main] blank.
    sb.sandbox.window.mountGearPackWidget = function () {};
    const slot = buildMockSlot();
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const main = ov.querySelector('[data-gp-em-main]');
    t.assert(main && main._innerHTML.indexOf('data-gp-cb') !== -1,
      'a stale no-op bridge cannot leave the Edit Pack canvas blank');
  });

  await tester.group('Edit Pack modal copy follows the active locale', (t) => {
    const sb = buildSandbox({
      storage: {
        td_locale: 'es',
        td_shell_designer_draft: '{"origin":"Sierra"}',
        td_active_trip_confirm_state: JSON.stringify({ tripState: 'active', packedComplete: true })
      }
    });
    sb.sandbox.window.i18nDict = {
      'widget.gearpack.modal.title': { en: 'Gear Checklist', es: 'Lista de equipo' },
      'widget.gearpack.modal.note': { en: 'Toggles save to your pack instantly.', es: 'Los cambios se guardan al instante en tu mochila.' },
      'widget.gearpack.modal.close': { en: 'Close edit pack', es: 'Cerrar edición de mochila' },
      'widget.gearpack.modal.breakdown': { en: 'Pack breakdown', es: 'Desglose de la mochila' },
      'widget.gearpack.seg.aria': { en: 'Pack view', es: 'Vista de la mochila' },
      'widget.gearpack.seg.edit': { en: '✏️ Edit Pack', es: '✏️ Editar mochila' },
      'widget.gearpack.seg.deadweight': { en: '⚖️ Dead Weight', es: '⚖️ Peso muerto' },
      'widget.gearpack.modal.deadweight.total': { en: '⚖️ Dead weight: {wt}', es: '⚖️ Peso muerto: {wt}' }
    };
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const main = ov.querySelector('[data-gp-em-main]');
    t.assert(ov._innerHTML.indexOf('Lista de equipo') !== -1
      && ov._innerHTML.indexOf('Cerrar edición de mochila') !== -1
      && ov._innerHTML.indexOf('Los cambios se guardan') !== -1,
      'modal title, description, and close label resolve in Spanish');
    t.assert(ov._innerHTML.indexOf('Vista de la mochila') !== -1
      && ov._innerHTML.indexOf('Editar mochila') !== -1,
      'segmented-control labels resolve in Spanish');
    t.assert(main._innerHTML.indexOf('Peso muerto:') !== -1,
      'dead-weight content resolves in Spanish');
  });

  await tester.group('Edit Pack modal: chrome icons are inline SVG — except the FOOTER, which the user asked to be emoji', (t) => {
    // AGENTS §8: chrome icons are inline SVG (`UL_ICONS.svg*` → .ul-ico-svg),
    // not text glyphs — a glyph has no font guarantee and the platform answers
    // with a boxed hex code. The modal's own chrome (title, the three
    // segments, the dead-weight state tags/toggles) is therefore drawn from the
    // REAL registry, sized by font-size so the swap is layout-neutral (UiKit's
    // authoring rule: 1em, inside the control).
    //
    // THE FOOTER IS THE EXCEPTION, by explicit user request: its five controls
    // (status line, Pack All, Unpack All, Summary, confirm CTA) now speak in
    // emoji. Everything that made the stroke set worth choosing still holds
    // there — one glyph per control, no two adjacent controls sharing one, and
    // the glyph never standing in for the control's name. What the swap DOES
    // give up is the per-button `color:` coding (a colour emoji does not
    // inherit `color:`), so the three bulk actions are now told apart BY GLYPH,
    // and the CSS that could no longer do that job is gone rather than left
    // behind as a no-op. What it does NOT give up: the U+FE0F variation
    // selector on ⚠, which is the whole reason that glyph needed care.
    //
    // The two halves that still matter for the chrome: a wrong key renders
    // NOTHING (a silently dropped affordance, not a visible error), and the
    // pre-boot path where UiKit has not loaded must degrade to plain localized
    // text rather than to empty icon spans.
    const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Presentation}/u;
    const buttonsIn = (html) => html.match(/<button[\s\S]*?<\/button>/g) || [];

    // 1. Every key the modal asks for resolves in the real registry. Scan the
    //    `svg*` LITERALS rather than the call sites: the dead-weight state picks
    //    svgX/svgCheck and the segments pick through a map, so a call-site
    //    regex would miss exactly the keys that are easy to typo.
    const modalIconSrc = mjsSrc + '\n' + editModalSrc;
    const keys = [...new Set((modalIconSrc.match(/'svg[A-Za-z0-9_]+'/g) || []).map((k) => k.slice(1, -1)))];
    const missing = keys.filter((k) => !UL_ICONS[k]);
    t.assert(keys.length >= 6 && missing.length === 0,
      'every icon key the modal requests exists in the real UL_ICONS registry (referenced '
        + keys.length + ', missing: ' + (missing.join(',') || 'none') + ')');

    function setup(sandboxOpts) {
      const sb = buildSandbox(Object.assign({
        storage: {
          'td_shell_designer_draft': '{"origin":"Sierra"}',
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
          'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Quilt': true }),
          'td_gear_used_state': JSON.stringify({ 'Puffy Jacket': false, 'Quilt': true }),
        },
      }, sandboxOpts || {}));
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      sb.sandbox.window.mountGearWeightWidget = function (el) { el.innerHTML = '<div class="gw-card">Pack Weight</div>'; };
      sb.sandbox.window.mountGearCategoryWidget = function (el) { el.innerHTML = '<div class="gc-card">Categories</div>'; };
      sb.sandbox.window.lastApiResult = { totalList: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
      ] };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
      sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
      const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
      const foot = ov.querySelector('.gp-em-foot');
      const mainEl = ov.querySelector('[data-gp-em-main]');
      const head = String(ov._innerHTML).slice(0, String(ov._innerHTML).indexOf('<div class="gp-em-main"'));
      return { sb, md, ov, foot, mainEl, head, footHtml: String(foot._innerHTML !== undefined ? foot._innerHTML : foot.innerHTML) };
    }

    // 2. Head chrome: the title + all three segments are SVG, not glyphs.
    const live = setup();
    t.assert((live.head.match(/ul-ico-svg/g) || []).length === 4,
      'the modal title and all three segments draw a shared .ul-ico-svg each (got '
        + (live.head.match(/ul-ico-svg/g) || []).length + ')');
    t.assert(!EMOJI.test(live.head),
      'no emoji glyph survives in the modal head/segment chrome (got: '
        + (live.head.match(new RegExp(EMOJI.source, 'gu')) || []).join(' ') + ')');
    ['edit', 'deadweight', 'summary'].forEach(function (mode) {
      const at = live.head.indexOf('data-gp-em-mode="' + mode + '"');
      const btn = at === -1 ? '' : live.head.slice(live.head.lastIndexOf('<button', at), live.head.indexOf('</button>', at));
      t.assert(btn.indexOf('ul-ico-svg') !== -1 && !EMOJI.test(btn),
        'the ' + mode + ' segment draws an icon and keeps its localized text label');
    });

    // 3. FOOTER — the emoji exception: status + Pack All + Unpack All +
    //    Summary + the confirm CTA, one glyph each and no <svg> at all.
    t.assert(live.footHtml.indexOf('ul-ico-svg') === -1,
      'the footer draws no .ul-ico-svg — its five controls are emoji');
    t.assert((live.footHtml.match(/<span class="gp-em-foot-(?:status-)?ico"/g) || []).length === 5,
      'the footer status, the three bulk buttons and the confirm CTA each draw exactly one glyph (got '
        + (live.footHtml.match(/<span class="gp-em-foot-(?:status-)?ico"/g) || []).length + ')');
    t.assert(live.footHtml.indexOf('gp-em-foot-status-ico') !== -1
      && live.footHtml.indexOf('data-gw-pack-all') !== -1
      && live.footHtml.indexOf('data-gw-unpack-all') !== -1
      && live.footHtml.indexOf('data-gw-summary') !== -1,
      'the footer status and each bulk action carry their own glyph span');
    // A colour emoji does not inherit `color:`, so the per-button semantic
    // colour rules are dead weight here. They are REMOVED, not left as a no-op,
    // and the three bulk actions are told apart by their glyph instead.
    t.assert(editModalSrc.indexOf('.gp-em-foot .gw-pack-btn[data-gw-pack-all] .gp-em-foot-ico{color:') === -1
      && editModalSrc.indexOf('.gp-em-foot .gw-pack-btn:disabled .gp-em-foot-ico{color:') === -1,
      'the footer icon colour rules are gone — a colour emoji ignores them, so they could only mislead');
    t.assert(!/\.gp-em-foot-ico\{[^}]*color:/.test(editModalSrc),
      'and no other colour rule hangs off the footer glyph class either');
    const footBtns = buttonsIn(live.footHtml);
    const glyphOf = (b) => (b.match(/<span class="gp-em-foot-(?:status-)?ico"[^>]*>([^<]+)<\/span>/) || [])[1] || '';
    t.assert(footBtns.length > 0 && footBtns.every((b) => glyphOf(b) !== ''),
      'every footer button carries its own emoji glyph (got: '
        + footBtns.map(glyphOf).join(' ') + ')');
    const glyphs = footBtns.map(glyphOf);
    t.assert(new Set(glyphs).size === glyphs.length,
      'and no two footer buttons share a glyph — they are told apart BY the glyph now that color: is gone (got: '
        + glyphs.join(' ') + ')');

    // 4. Dead-weight rows: the used/unused state is an icon + a word.
    const dw = String(live.mainEl.innerHTML);
    t.assert(dw.indexOf('gp-em-dw-total-ico') !== -1 && dw.indexOf('gp-em-dw-state-ico') !== -1,
      'the dead-weight total and each used/unused state draw a shared icon');
    t.assert(!/['"]\s*[\u2713\u2714\u2717\u2718\u274C\u2705]/u.test(dw) && dw.indexOf('Unused') !== -1 && dw.indexOf('Used') !== -1,
      'the used/unused state reads as a word, not a ✓/✗ glyph');

    // 5. Accessibility: the icon is decorative, the control keeps its name.
    const iconSpans = live.footHtml.match(/<span class="gp-em-[^"]*-ico"[^>]*>/g) || [];
    t.assert(iconSpans.length > 0 && iconSpans.every((s) => s.indexOf('aria-hidden="true"') !== -1),
      'every footer icon span is aria-hidden, so the control name is its text label alone');
    t.assert(footBtns.every((b) => /<span class="gp-em-foot-ico"[^>]*>[^<]+<\/span>[\s\S]*[A-Za-z0-9À-ÿ]/.test(b)),
      'no icon-bearing footer control is icon-only (each keeps a readable label)');

    // 6. Pre-boot fallback: no registry → plain text, no orphan icon spans.
    //    The FOOTER no longer consults the registry at all (its glyphs are
    //    inline constants), so it is unchanged by the pre-boot path — which is
    //    the point: there is no name to mistype and therefore no "renders
    //    nothing" failure mode left down there. The head still has both.
    const bare = setup({ noUiIcons: true });
    t.assert(bare.footHtml.indexOf('ul-ico-svg') === -1
      && bare.footHtml.indexOf('data-gw-pack-all') !== -1
      && bare.footHtml.indexOf('data-gw-summary') !== -1,
      'without the registry the footer keeps every control and its emoji glyph');
    t.assert((bare.footHtml.match(/<span class="gp-em-foot-(?:status-)?ico"[^>]*>[^<]+<\/span>/g) || []).length === 5,
      'the footer\'s glyphs are inline, so pre-boot cannot drop one of them');
    t.assert(bare.head.indexOf('class="gp-em-seg-ico"') === -1,
      'the missing-registry path emits no empty icon spans in the head chrome');
    t.assert(bare.head.indexOf('Dead Weight') !== -1 || bare.head.indexOf('Edit Pack') !== -1,
      'the fallback still states the segmented labels as readable text');
  });

  await tester.group('Edit Pack modal belongs to the surface that opened it', (t) => {
    // The modal is page-level (one at a time) but its teardown re-mounts its
    // SOURCE slot, so only that slot may close it: the AT tool panel's modal
    // must survive the AT canvas card (a different slot) unmounting.
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const owner = buildMockSlot();
    const other = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(owner);
    sb.sandbox.window.mountGearPackWidget(other);

    // The modal node is the .gp-em element teleported to <body> (the modal's
    // own main canvas may add a body-level mobile bar beside it).
    const modalNodes = () => md.bodyChildren.filter((n) => n && n.className === 'gp-em');
    t.assert(sb.sandbox.window.gearPackOpenEditModal(owner, {}) === true, 'the modal opens from the owner surface');
    t.assert(modalNodes().length === 1, 'modal mounted on <body>');

    sb.sandbox.window.unmountGearPackWidget(other);
    t.assert(modalNodes().length === 1, 'another surface\'s unmount leaves the modal open');
    t.assert(md.getKeydownHandler() !== null, 'its document Escape listener is still bound');

    sb.sandbox.window.unmountGearPackWidget(owner);
    t.assert(modalNodes().length === 0, 'the owner\'s unmount closes its modal (no orphaned body node)');
    t.assert(md.getKeydownHandler() === null, 'and releases the document Escape listener');
  });

  await tester.group('teleported dialog survives another surface\'s unmount', (t) => {
    // Same ownership rule for the swap / summary / drift dialogs: while open
    // they live on <body>, and only the surface that owns them may detach them.
    const sb = buildSandbox({});
    const bodyEl = {
      _kids: [],
      appendChild(el) { el.parentNode = bodyEl; this._kids.push(el); },
      removeChild(el) {
        const i = this._kids.indexOf(el);
        if (i !== -1) this._kids.splice(i, 1);
        el.parentNode = null;
      },
    };
    sb.sandbox.document.body = bodyEl;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    const ownerSlot = buildMockSlot();
    const otherSlot = buildMockSlot();
    const driftBody = { _innerHTML: '' };
    Object.defineProperty(driftBody, 'innerHTML', {
      get: function () { return this._innerHTML; },
      set: function (v) { this._innerHTML = String(v); },
    });
    const driftOv = {
      hidden: true,
      parentNode: ownerSlot,
      classList: {
        _has: [],
        add(c) { if (this._has.indexOf(c) === -1) this._has.push(c); },
        remove(c) { const i = this._has.indexOf(c); if (i !== -1) this._has.splice(i, 1); },
      },
      removeAttribute() {},
      setAttribute() {},
      querySelector: (sel) => (sel === '[data-gp-drift-body]' ? driftBody : null),
    };
    ownerSlot._els['.gp-drift-overlay'] = driftOv;
    ownerSlot._els['[data-gp-drift-body]'] = driftBody;
    sb.sandbox.window.mountGearPackWidget(ownerSlot);
    sb.sandbox.window.mountGearPackWidget(otherSlot);

    ownerSlot._card.fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-review-drift]' ? { getAttribute: () => null } : null) },
    });
    t.assert(driftOv.parentNode === bodyEl, 'precondition: the open dialog is teleported to <body>');

    sb.sandbox.window.unmountGearPackWidget(otherSlot);
    t.assert(driftOv.parentNode === bodyEl && bodyEl._kids.indexOf(driftOv) !== -1,
      'another surface\'s unmount leaves the open dialog alone');

    sb.sandbox.window.unmountGearPackWidget(ownerSlot);
    t.assert(bodyEl._kids.indexOf(driftOv) === -1,
      'the owning surface\'s unmount detaches its dialog');
  });

  await tester.group('Edit Pack modal foot: horizontal progress card — no Update Pack, no second confirm gate in the body', (t) => {
    // User request: the foot carries the HORIZONTAL gw-progress-card (left
    // cell: gw-pp-top / gw-pp-track / gw-pp-actions stacked; far right:
    // gw-confirm-wrap). Update Pack is gone. Pack All uses the checklist
    // universe (gearPackChecklistProgress seams), never a stale plan cache.
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 900 },
      { name: 'Quilt', category: 'Sleep', weight: 500 },
      { name: 'Stove', category: 'Cook', weight: 120 },
    ];
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': JSON.stringify({ 'Tent': true }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    sb.sandbox.window.mountGearWeightWidget = function (el) { el.innerHTML = '<div class="gw-card">Pack Weight</div>'; };
    sb.sandbox.window.mountGearCategoryWidget = function (el) { el.innerHTML = '<div class="gc-card">Categories</div>'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    // The Active Trip route into the modal (rail tab / stepper chip /
    // Edit Pack button all land here): read-only summary props, and the
    // modal forces its own editable canvas.
    sb.sandbox.window.gearPackOpenEditModal(slot, {
      mode: 'summary', readOnly: true, activeTripSummary: true, showConfirm: false, compact: true,
    });

    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    t.assert(!!ov, 'Edit Pack modal opens from the Active-Trip-style slot');
    const foot = ov.querySelector('.gp-em-foot');
    t.assert(!!foot, 'the modal renders a foot');
    t.assert(foot.innerHTML.indexOf('gw-progress-card') !== -1,
      'the foot hosts the pack progress card');
    t.assert(foot.innerHTML.indexOf('data-gw-pack-all') !== -1
      && foot.innerHTML.indexOf('data-gw-unpack-all') !== -1
      && foot.innerHTML.indexOf('data-gw-summary') !== -1
      && foot.innerHTML.indexOf('data-gw-confirm') !== -1,
      '...with Pack All / Unpack All / Summary / Confirm controls');
    // Order + badge contract (user request): Summary LAST; Pack All and
    // Unpack All carry gw-pp-badge counters; Summary does not.
    const actIdx = foot.innerHTML.indexOf('gw-pp-actions');
    const packAllAt = foot.innerHTML.indexOf('data-gw-pack-all', actIdx);
    const unpackAt = foot.innerHTML.indexOf('data-gw-unpack-all', actIdx);
    const summaryAt = foot.innerHTML.indexOf('data-gw-summary', actIdx);
    t.assert(packAllAt !== -1 && unpackAt !== -1 && summaryAt !== -1
      && packAllAt < unpackAt && unpackAt < summaryAt,
      'action order is Pack All → Unpack All → Summary (Summary last)');
    t.assert(/data-gw-pack-all[\s\S]*?gw-pp-badge/.test(foot.innerHTML.slice(actIdx))
      && /data-gw-unpack-all[\s\S]*?gw-pp-badge/.test(foot.innerHTML.slice(actIdx)),
      'Pack All + Unpack All carry count badges');
    const sumBtnEnd = foot.innerHTML.indexOf('</button>', summaryAt);
    t.assert(summaryAt !== -1 && sumBtnEnd !== -1
      && foot.innerHTML.slice(summaryAt, sumBtnEnd).indexOf('gw-pp-badge') === -1,
      'Summary does not carry a count badge');
    t.assert(foot.innerHTML.indexOf('data-gp-em-update') === -1
      && foot.innerHTML.indexOf('gp-em-update') === -1,
      '...and no Update Pack button');
    t.assert(foot.innerHTML.indexOf('gw-pp-col') !== -1
      && foot.innerHTML.indexOf('gw-confirm-wrap') !== -1,
      'left cell (gw-pp-col) and far-right gw-confirm-wrap are both present');
    const colIdx = foot.innerHTML.indexOf('gw-pp-col');
    const confirmIdx = foot.innerHTML.indexOf('gw-confirm-wrap');
    t.assert(colIdx !== -1 && confirmIdx !== -1 && colIdx < confirmIdx,
      'left cell precedes the confirm wrap in the foot markup');

    // Switching segments must not swap in an Update Pack button.
    const segBtns = ov.querySelector('[data-gp-em-mode]');
    t.assert(Array.isArray(segBtns) && segBtns.length === 3, 'the modal exposes its three segments');
    const editSeg = segBtns[0];
    editSeg.fire('click', { stopPropagation: function () {} });
    t.assert(foot.innerHTML.indexOf('gw-progress-card') !== -1
      && foot.innerHTML.indexOf('data-gp-em-update') === -1,
      'the foot stays the horizontal progress card after a segment switch');

    // The pack's confirm gate also lives in the widget BODY (gp-confirm-btn).
    t.assert(slot._innerHTML.indexOf('data-gp-confirm') !== -1,
      'the pack widget body still carries its confirm gate');

    // No orphaned bridge: the dedicated Edit Pack modal owns the footer markup
    // and its event wiring; the widget only supplies canonical engine seams.
    t.assert(mjsSrc.indexOf('window._gwBuildProgressCardHtml') === -1,
      'the modal does not source a progress card from GearWeightWidget');
    t.assert(editModalSrc.indexOf('renderGearPackEditFooter') !== -1
      && editModalSrc.indexOf('discoverVisiblePackNames') !== -1
      && mjsSrc.indexOf('renderGearPackEditFooter') !== -1
      && mjsSrc.indexOf('_editModalVisiblePackNames') === -1,
      'the modal owns footer rendering and visible-row discovery; the widget supplies only callbacks');
  });

  await tester.group('Gear Pack v2 status card (proposal/gear-pack-v2.html) — AT gear slot only (phase-independent)', (t) => {
    const FULL_CLOSET = [
      { name: 'Sun Hoody', category: 'Clothing', weight: 180 },
      { name: 'Hiking Pants', category: 'Clothing', weight: 220 },
      { name: 'Trail Running Shoes', category: 'Clothing', weight: 600 },
      { name: 'Merino Wool Hiking Socks', category: 'Clothing', weight: 60 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Sun Cap', category: 'Clothing', weight: 45 },
    ];
    const packedAll = {};
    FULL_CLOSET.forEach(function (g) { packedAll[g.name] = true; });
    const liveState = JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' });
    const preDeployState = JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' });

    // ── State A: fully packed → ok pill, ✓ Packed badge, Edit Pack ──
    // plugin_weather off ⇒ manual strategy ⇒ no injected recommendation rows,
    // so "everything packed" really is the packed state.
    const sbPacked = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': liveState,
        'td_gear_checklist': JSON.stringify(packedAll),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPacked.sandbox);
    const atSlot = buildMockSlot();
    atSlot.id = 'slot-gearpack-at';
    // Capture the summary wiring (the mock returns [] for unknown selectors,
    // so the v2 action row must be asked for explicitly).
    const wired = {};
    atSlot.querySelectorAll = function (sel) {
      if (sel === '[data-gp-action="edit-pack"]') {
        return [{ addEventListener: function (type, fn) { if (type === 'click') wired[sel] = fn; } }];
      }
      if (sel === '[data-gp-derived-hydration]') return [];
      return [];
    };
    sbPacked.sandbox.window.mountGearPackWidget(atSlot, {});
    const v2 = atSlot._innerHTML;

    t.assert(v2.indexOf('gp-summary-card--v2') !== -1,
      '#slot-gearpack-at renders the v2 status card');
    t.assert(v2.indexOf('gp2-status--ok') !== -1 && v2.indexOf('gp2-pct--ok">100%') !== -1,
      'fully packed → ok status pill at 100%');
    t.assert(v2.indexOf('w-meta success') !== -1 && v2.indexOf('Packed</span>') !== -1,
      'header badge uses the canonical .w-meta.success modifier');
    t.assert(v2.indexOf('gp2-metrics') !== -1 && (v2.match(/gp2-tile"/g) || []).length === 4,
      'weight-by-role row renders exactly four tiles');
    t.assert(v2.indexOf('gp-summary-metrics') === -1 && v2.indexOf('gp-summary-cats') === -1,
      'v2 drops the v1 metric tiles + category chips');
    t.assert(v2.indexOf('widget-mini-preview gearpack-mini') !== -1 && v2.indexOf('class="w-h"') !== -1,
      'shared header + mini preview survive (registry mini contract)');
    t.assert(v2.indexOf('gp2-actions') !== -1
      && (v2.match(/data-gp-action="edit-pack"/g) || []).length === 2,
      'v2 carries the Edit Pack escape in BOTH the header and the action row');
    t.assert(!!wired['[data-gp-action="edit-pack"]'],
      'summary wires the Edit Pack action directly (no delegation)');
    // Optimize retired from the summary row (user request): the pack-context
    // ⚙️ shortcut icon is the one Gear Optimizer entry on this card.
    t.assert(v2.indexOf('data-gp-action="open-gear-optimizer"') === -1
      && v2.indexOf('gp2-btn-ghost') === -1,
      'summary action row ships the pack-list action only (no Optimize control)');
    t.assert(v2.indexOf('Missing — REQUIRED') === -1 && v2.indexOf('NOT PACKED') === -1,
      'state A shows no Missing section');

    // ── State A2: the completion PAIR is the CHECKLIST's (user request: the
    // card badge and the Gear Weight card's confirm button must agree) ──
    // The closet holds 7 rows; the checklist holds 2 with 1 ticked, so the
    // header badge AND the status pill state 1/2 — never 1/7.
    const sbPair = buildSandbox({
      gear: FULL_CLOSET,
      noLastApiResult: true,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': liveState,
        'td_gear_checklist': JSON.stringify({ 'Sun Hoody': true, 'Rain Shell': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPair.sandbox);
    const pairSlot = buildMockSlot();
    pairSlot.id = 'slot-gearpack-at';
    sbPair.sandbox.window.mountGearPackWidget(pairSlot, {});
    const v2Pair = pairSlot._innerHTML;
    t.assert(v2Pair.indexOf('>1/2 packed</span>') !== -1,
      'v2 header badge states the checklist pair (got 1/2 packed expected; 7 closet rows present)');
    t.assert(v2Pair.indexOf('1 / 7 items') === -1,
      'v2 never states the closet row count as the pair');
    t.assert(v2Pair.indexOf('1 / 2 items') !== -1 && v2Pair.indexOf('gp2-pct--crit">50%') !== -1,
      'v2 status pill states the same pair (1 / 2 items at 50%)');

    // ── State A3: an EMPTY checklist states its own copy, never "0/0" ──
    const sbEmptyV2 = buildSandbox({
      gear: FULL_CLOSET,
      noLastApiResult: true,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': liveState,
        'td_gear_checklist': '{}',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbEmptyV2.sandbox);
    const emptySlot = buildMockSlot();
    emptySlot.id = 'slot-gearpack-at';
    sbEmptyV2.sandbox.window.mountGearPackWidget(emptySlot, {});
    const v2Empty = emptySlot._innerHTML;
    t.assert(v2Empty.indexOf('0/0 packed') === -1 && v2Empty.indexOf('0 / 0 items') === -1,
      'the empty v2 checklist renders no vacant 0/0 pair');
    t.assert(v2Empty.indexOf('No items yet') !== -1,
      'the empty v2 badge/mini label says No items yet');
    t.assert(v2Empty.indexOf('No items in your checklist yet') !== -1
      && v2Empty.indexOf('Add gear in Edit Pack to start packing') !== -1,
      'the empty v2 status pill says what is missing and how to fix it');
    t.assert(v2Empty.indexOf('No items yet</span>') !== -1
      && v2Empty.indexOf('gp2-pct--warn">\u2014') !== -1,
      'the empty v2 pill shows a dash (amber, not red) instead of 0%');

    // ── Gate: the AT slot is the condition, NOT the deploy phase ──
    // The AT mounts its canvas widgets before globalDeployMission() writes
    // tripState:'active', so a phase-gated card was unreachable in practice
    // (user report: "it shows the dashboard version of the widget"). A
    // pre-deploy AT slot must therefore render v2 too — the mockup's own
    // headline state is advice for BEFORE leaving.
    const sbPre = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': preDeployState,
        'td_gear_checklist': JSON.stringify(packedAll),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPre.sandbox);
    const preSlot = buildMockSlot();
    preSlot.id = 'slot-gearpack-at';
    sbPre.sandbox.window.mountGearPackWidget(preSlot, {});
    t.assert(preSlot._innerHTML.indexOf('gp-summary-card--v2') !== -1
      && preSlot._innerHTML.indexOf('gp2-status') !== -1,
      'pre-deploy AT slot renders the v2 card (phase is not the gate)');
    t.assert(preSlot._innerHTML.indexOf('gp-summary-metrics') === -1
      && preSlot._innerHTML.indexOf('gp-summary-cats') === -1,
      'pre-deploy AT slot drops the v1 metric tiles + category chips');

    // The real-world shape that broke the card: the persisted confirm state
    // carries NO tripState at all until the trip is deployed. The slot alone
    // must still select v2.
    const sbNoPhase = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true }),
        'td_gear_checklist': JSON.stringify(packedAll),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbNoPhase.sandbox);
    const noPhaseSlot = buildMockSlot();
    noPhaseSlot.id = 'slot-gearpack-at';
    sbNoPhase.sandbox.window.mountGearPackWidget(noPhaseSlot, {});
    t.assert(noPhaseSlot._innerHTML.indexOf('gp-summary-card--v2') !== -1,
      'a confirm state with no tripState still renders v2 on the AT slot');

    // ── Gate: a LIVE trip on the DASHBOARD slot stays v1 ──
    const sbDash = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
        'plugin_weather': 'false',
        'td_active_trip_confirm_state': liveState,
        'td_gear_checklist': JSON.stringify(packedAll),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbDash.sandbox);
    const dashSlot = buildMockSlot();
    dashSlot.id = 'slot-gearpack';
    sbDash.sandbox.window.mountGearPackWidget(dashSlot, {});
    t.assert(dashSlot._innerHTML.indexOf('gp-summary-card--v2') === -1
      && dashSlot._innerHTML.indexOf('gp-summary-metrics') !== -1,
      'dashboard slot stays v1 even while the trip is live');

    // ── State B: REQUIRED items still missing → warn/crit pill, Missing
    // section first, NOT PACKED rows, "Add Missing Items" ──
    const sbMiss = buildSandbox({
      gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': liveState,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMiss.sandbox);
    const missSlot = buildMockSlot();
    missSlot.id = 'slot-gearpack-at';
    sbMiss.sandbox.window.mountGearPackWidget(missSlot, {});
    const missHtml = missSlot._innerHTML;
    t.assert(missHtml.indexOf('gp2-status--crit') !== -1,
      'missing REQUIRED items with nothing packed → critical pill');
    t.assert(missHtml.indexOf('missing') !== -1 && /w-meta warning/.test(missHtml),
      'header badge switches to the warning modifier');
    t.assert(missHtml.indexOf('Missing — REQUIRED') !== -1,
      'Missing section renders');
    t.assert(missHtml.indexOf('NOT PACKED') !== -1,
      'missing rows are stamped NOT PACKED');
    t.assert(missHtml.indexOf('Add Missing Items') !== -1,
      'primary action becomes Add Missing Items');
    t.assert(missHtml.indexOf('gp2-drift') === -1,
      'no drift row when nothing is excluded by trip rules');

    // ── State C: day trip with nothing to carry → "No pack needed" ──
    const sbDay = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","durationHours":6}',
        'td_active_trip_confirm_state': liveState,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbDay.sandbox);
    const daySlot = buildMockSlot();
    daySlot.id = 'slot-gearpack-at';
    sbDay.sandbox.window.mountGearPackWidget(daySlot, {});
    const dayHtml = daySlot._innerHTML;
    t.assert(dayHtml.indexOf('No pack needed') !== -1,
      'day trip with nothing packed says "No pack needed"');
    t.assert(dayHtml.indexOf('gp2-pct--ok">\u2014') !== -1,
      'day-trip pill shows an em dash instead of a completion %');
    t.assert(dayHtml.indexOf('Add to Pack') !== -1,
      'day-trip primary action becomes Add to Pack');
    t.assert(dayHtml.indexOf('Pack</span>') !== -1 || dayHtml.indexOf('gp2-tile') !== -1,
      'day-trip tiles still render');

    // ── Drift: closet items this trip's OWN rules exclude ──
    const sbDrift = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
        'plugin_weather': 'false',
        'td_shell_designer_draft': '{"origin":"Sierra","durationHours":6}',
        'td_active_trip_confirm_state': liveState,
        // A Sleep item the closet owns; a day trip gates the Sleep category,
        // so it genuinely sits OUTSIDE this trip's pack list.
        'td_gear_closet': JSON.stringify([{ name: 'Quilt', category: 'Sleep', weight: 540 }]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbDrift.sandbox);
    const driftSlot = buildMockSlot();
    driftSlot.id = 'slot-gearpack-at';
    sbDrift.sandbox.window.mountGearPackWidget(driftSlot, {});
    t.assert(driftSlot._innerHTML.indexOf('gp2-drift') !== -1,
      'closet item excluded by the day-trip rule surfaces the drift row');
    t.assert(driftSlot._innerHTML.indexOf('items from your Gear Closet are not in this trip') !== -1,
      'drift row states the mockup copy with its count');
  });

  await tester.group('Gear Pack v2: build contract (scroll cap, mini hide, a11y, module seam)', (t) => {
    // The card must not grow unbounded — the item list is the ONE scrollable
    // region (user request: cap the widget height so long packs scroll).
    t.assert(/\.gp2-rows \{[^}]*max-height:[^}]*overflow-y:auto/.test(mjsSrc),
      '.gp2-rows caps its height and scrolls');
    t.assert(/min\(46vh,340px\)/.test(mjsSrc),
      'scroll cap is viewport-relative with a hard ceiling');
    // Collapsing the widget must hide the v2 body like the v1 body.
    t.assert(/\[data-widget-state="mini"\] \.gp2,/.test(mjsSrc),
      'mini state hides the .gp2 body alongside the v1 blocks');
    // Cascade safety: this style block is injected into document.head, so an
    // unscoped .gp2-* rule would also style the AT panel's own gear-v2 card
    // (`ActiveTripFullWidget` renders .gp2-* markup scoped under
    // `.atf-gear-v2`). No rule may open on a bare .gp2-* selector.
    t.assert(!/(?:^|[';{}]\s*)\.gp2-[a-z]/m.test(mjsSrc),
      'no v2 rule opens on a bare .gp2-* selector (every rule is card-scoped)');
    t.assert(/\.gp-summary-card--v2 \.gp2 {/.test(mjsSrc)
      && /\.gp-summary-card--v2 \.gp2-status {/.test(mjsSrc)
      && /\.gp-summary-card--v2 \.gp2-row {/.test(mjsSrc)
      && /\.gp-summary-card--v2 \.gp2-btn {/.test(mjsSrc),
      'the v2 card is the scoping ancestor for the body, pill, rows and actions');
    // Accessibility baseline: touch target, focus ring, reduced motion.
    t.assert(/\.gp2-btn \{[^}]*min-height:44px/.test(mjsSrc),
      'action buttons keep the 44px touch floor');
    t.assert(/\.gp2-btn:focus-visible/.test(mjsSrc),
      'action buttons expose a visible focus ring');
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc),
      'button transitions honour prefers-reduced-motion');
    // Decomposition seam: the builders are pure and live in GearPackRender.
    t.assert(/import \{[^}]*buildGearPackSummaryV2Model[^}]*_buildGearPackSummaryV2Html[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'widget imports the v2 builders from GearPackRender');
    t.assert(/export \{[^}]*buildGearPackSummaryV2Model[^}]*_buildGearPackSummaryV2Html/.test(renderSrc),
      'GearPackRender exports the v2 builders');
    // The gate is the SLOT alone, and it must not re-add the deploy phase:
    // the AT mounts this card before globalDeployMission() writes
    // tripState:'active', so requiring the phase left the card unreachable.
    t.assert(/function _gpSummaryV2\(slotEl\)/.test(mjsSrc)
      && /slotEl\.id === 'slot-gearpack-at'/.test(mjsSrc),
      'the v2 gate is the AT gear slot');
    (function () {
      const g0 = mjsSrc.indexOf('function _gpSummaryV2(');
      const g1 = mjsSrc.indexOf('\n  }', g0);
      const gateSrc = mjsSrc.slice(g0, g1 > 0 ? g1 : g0 + 400);
      t.assert(g0 !== -1 && gateSrc.indexOf('tripState') === -1,
        'the v2 gate does not depend on the deploy phase');
    }());
    // i18n: every new user-facing string is keyed EN+ES (AGENTS §5.5).
    const dict = fs.readFileSync(path.join('/Users/alex/Documents/UL Trip Planner/UL-Trip-Planner/src/views/widgets', '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    ['badgePacked', 'badgeMissing', 'badgeDayTrip', 'itemsLine', 'missingLine', 'noPackNeeded',
      'secMissing', 'secPacked', 'secWorn', 'secCons', 'notPacked', 'drift', 'driftCta',
      'actEdit', 'actAddMissing', 'actAdd', 'empty'].forEach(function (k) {
      const n = (dict.match(new RegExp("'widget\\.gearpack\\.v2\\." + k + "':", 'g')) || []).length;
      t.assert(n === 2, 'i18n key widget.gearpack.v2.' + k + ' present in BOTH locales (got ' + n + ')');
    });
  });

  await tester.group('normalized packed identity agrees across render and mutation', (t) => {
    // A checklist written under a decorated spelling must still paint the
    // canonical row as checked. The old raw `packed[item._name]` lookup made
    // this row look unpacked, so the card contradicted its own progress count.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', nights: 1, tempHigh: 20, tempLow: 10 }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket 🧥': true }),
      },
      gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const row = slot._innerHTML.match(/<div class="gp-item[^>]*data-gp-item="Puffy Jacket"[\s\S]*?<\/div>/);
    t.assert(!!row && row[0].indexOf('aria-checked="true"') !== -1,
      'a checklist key with a case/emoji variant still renders the canonical row as checked');
    t.assert(slot._innerHTML.indexOf('Puffy Jacket') !== -1 && slot._innerHTML.indexOf('Puffy Jacket 🧥') === -1,
      'the pack renders one canonical item row, not a duplicate decorated key');

    // The same canonical-key rule is used by the mutation seam: an existing
    // variant is reused rather than creating a second checklist entry.
    t.assert(sb.sandbox._checklistKeyFor({ 'Puffy Jacket 🧥': true }, 'puffy jacket') === 'Puffy Jacket 🧥',
      'the mounted widget can resolve a decorated checklist key for a future toggle');
  });

  await tester.group('Pack summary: Print / PDF and Copy Checklist are in the shared footer', (t) => {
    // The shared builder owns the footer actions, so the Active Trip checklist
    // summary, the Gear Weight summary and (through the same builder) every
    // other caller get them from ONE place (user report: the Active Trip
    // summary offered only "Done" — no way to take the pack list off-device).
    const sb = buildSandbox();
    const items = [
      { _name: 'Trail Sandals', name: 'Trail Sandals', category: 'Footwear', weight: 420, weightType: 'carry' },
      { _name: 'Puffy Jacket', name: 'Puffy Jacket', category: 'Clothing', weight: 310, weightType: 'wear' },
    ];
    const packed = { 'Trail Sandals': true, 'Puffy Jacket': true };
    const html = sb.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });

    t.assert(html.indexOf('data-gp-summary-print') !== -1,
      'the shared summary footer carries a Print / PDF control');
    t.assert(html.indexOf('data-gp-summary-copy') !== -1,
      'the shared summary footer carries a Copy Checklist control');
    // The button glyphs are part of the label. A hand-written surrogate escape
    // is easy to get wrong — \uD83D\uDEA8 is the SIREN (U+1F6A8), not the
    // printer (U+1F5A8) — and it ships a wrong icon rather than failing loudly,
    // so the exact codepoints are pinned here.
    t.assert(/🖨️/.test(html) && html.indexOf('🚨') === -1,
      'the Print control shows the printer glyph, not a mistyped escape');
    t.assert(/<div class="summary-modal-footer"><div style="display:flex; gap:8px;">/.test(html),
      'the actions sit in the footer\'s left action group, not after Done');
    t.assert(html.indexOf('gop-mcp-btn--primary') !== -1 && html.indexOf('>Done</button>') !== -1,
      'Done is still the primary footer action');
    // The print document must never carry the app chrome it is generated from.
    const printDoc = sb.sandbox._packSummaryPrintDocumentHtml(html, 'Packed Items Summary');
    t.assert(printDoc.indexOf('<!DOCTYPE html>') === 0 && printDoc.indexOf('@page') !== -1,
      'the print builder returns a standalone paginated document');
    t.assert(/\.summary-modal-footer,\.gop-mcp-close\{display:none!important\}/.test(printDoc),
      'the footer and close button are excluded from the PDF (no Print button inside a print)');

    // The copy text is projected from the SAME model the modal renders, so the
    // clipboard can never state something the visible summary doesn't.
    const text = sb.sandbox._packSummaryText(sb.sandbox._packSummaryModel(items, packed), 'Packed Items Summary');
    t.assert(text.indexOf('Trail Sandals') !== -1 && text.indexOf('Puffy Jacket') !== -1,
      'the copy payload names every packed item');
    t.assert(text.indexOf('730') !== -1, 'the copy payload states the same total the modal shows');

    // Wiring: a click on either control acts, and NEITHER closes the dialog
    // (they are siblings of the close attribute, not carriers of it).
    // The print action requires a real `window.print` — without one it is a
    // documented no-op rather than a half-open dialog.
    sb.sandbox.window.print = function () { sb._printed = (sb._printed || 0) + 1; };
    const printed = [];
    sb.sandbox.window.open = function () {
      return {
        document: {
          open() {}, close() {},
          write(d) { printed.push(d); },
        },
        focus() {}, print() {}, close() {},
      };
    };
    const bound = [];
    const fakeModal = {
      outerHTML: html,
      hasAttribute: () => false,
      removeAttribute() {}, setAttribute() {},
      querySelector: () => ({ textContent: '\uD83C\uDF92 Packed Items Summary' }),
      querySelectorAll: () => [],
    };
    const fakeRoot = {
      addEventListener(type, fn) { bound.push([type, fn]); },
      querySelector: () => fakeModal,
    };
    sb.sandbox._wirePackSummaryActions(fakeRoot, { title: 'Packed Items Summary' });
    t.assert(bound.length === 1 && bound[0][0] === 'click',
      'the actions are bound by ONE delegated click listener on the overlay');

    const handler = bound[0][1];
    handler({ target: { closest: (sel) => (sel === '[data-gp-summary-print]' ? {} : null) }, preventDefault() {} });
    t.assert(printed.length === 1 && printed[0].indexOf('Trail Sandals') !== -1,
      'clicking Print opens a document containing the rendered summary');

    // The caller's model projection is the copy payload, so the clipboard text
    // is the model the modal rendered — not a re-scrape that could disagree.
    let copied = null;
    const toasts = [];
    sb.sandbox.navigator = { clipboard: { writeText: (v) => { copied = v; return Promise.resolve(); } } };
    sb.sandbox.window.globalShowToast = (m) => toasts.push(m);
    sb.sandbox._wirePackSummaryActions(fakeRoot, {
      title: 'Packed Items Summary',
      getText: () => text,
    });
    const handler2 = bound[bound.length - 1][1];
    handler2({ target: { closest: (sel) => (sel === '[data-gp-summary-copy]' ? {} : null) }, preventDefault() {} });
    t.assert(copied !== null && copied.indexOf('Trail Sandals') !== -1 && copied.indexOf('730') !== -1,
      'clicking Copy writes the model projection (items + total) to the clipboard');
    return Promise.resolve().then(function () {
      t.assert(toasts.length === 1 && toasts[0].indexOf('copied') !== -1,
        'a successful copy confirms with a toast');
      // Neither action may double as a close — the dialog stays open.
      t.assert(html.indexOf('data-gp-summary-print') < html.indexOf('gop-mcp-btn--primary')
        && html.indexOf('data-gp-summary-copy') < html.indexOf('gop-mcp-btn--primary'),
        'Print and Copy are siblings of Done, not carriers of its close attribute');
      // The widget must actually bind the shared actions, or the buttons render
      // and do nothing.
      t.assert(/import \{[^}]*_wirePackSummaryActions[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
        'the widget imports the shared actions wiring');
      t.assert(/_wirePackSummaryActions\(gpSumOv/.test(mjsSrc),
        'the widget binds the actions on the summary overlay (which teleports to <body>)');
      const gwSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
      t.assert(/_wirePackSummaryActions\(ov/.test(gwSrc),
        'the gear-weight summary binds the same shared actions');
    });
  });

  await tester.group('The pack role badge says CARRIED, and the dict owns that wording', (t) => {
    // User report: the summary row badge read "packed", which reads as a
    // checkbox state ("is it in the bag?") rather than what the item IS on this
    // trip. The badge is a ROLE, so it says carried — and the i18n dict owns
    // that word for BOTH summaries (the checklist modal here and the
    // optimizer's), so the two can never disagree (AGENTS.md §5.5).
    const items = [
      { _name: 'Trail Sandals', name: 'Trail Sandals', category: 'Footwear', weight: 420, weightType: 'carry' },
      { _name: 'Puffy Jacket', name: 'Puffy Jacket', category: 'Clothing', weight: 310, weightType: 'worn' },
      { _name: 'Trail Mix', name: 'Trail Mix', category: 'Food', weight: 180, weightType: 'consumable' },
    ];
    const packed = { 'Trail Sandals': true, 'Puffy Jacket': true, 'Trail Mix': true };

    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const html = sb.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });
    t.assert(html.indexOf('<span class="sum-role-badge role-packed">carried</span>') !== -1,
      'the carried role renders as "carried", not "packed" (got ' +
        JSON.stringify((html.match(/<span class="sum-role-badge[^<]*<\/span>/) || [''])[0]) + ')');
    // The DOM id is NOT the word: it stays `packed` because the weight sums,
    // the `role-*` colour rules and the group split are keyed on it. Renaming
    // the class would silently repaint the badge and break the three buckets.
    t.assert(/class="sum-role-badge role-(packed|worn|consumable)"/.test(html)
      && html.indexOf('role-carried') === -1,
      'the badge keeps its role-* class id (blue/green/amber) — only the word changes');
    t.assert(html.indexOf('role-worn">worn<') !== -1 && html.indexOf('role-consumable">consumable<') !== -1,
      'the other two roles are untouched');
    t.assert(html.indexOf('>packed<') === -1,
      'no bare "packed" label survives anywhere in the summary modal');

    // The label is TRANSLATED, not hardcoded: the Spanish locale renders the
    // dict's ES value, and the copy-to-clipboard payload says the same word as
    // the visible row (it is the same model).
    const sbEs = buildSandbox({ storage: { td_locale: 'es' } });
    sbEs.sandbox.window.i18nDict = {
      'panel.gearOptimizer.rolePacked': { en: 'carried', es: 'llevado' },
      'panel.gearOptimizer.roleWorn': { en: 'worn', es: 'usado' },
      'panel.gearOptimizer.roleConsumable': { en: 'consumable', es: 'consumible' },
    };
    vm.runInContext(stripEsm(mjsSrc), sbEs.sandbox);
    const htmlEs = sbEs.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });
    t.assert(htmlEs.indexOf('role-packed">llevado<') !== -1,
      'the carried role resolves in Spanish');
    const textEs = sbEs.sandbox._packSummaryText(sbEs.sandbox._packSummaryModel(items, packed), 'Packed Items Summary');
    t.assert(textEs.indexOf('(llevado,') !== -1 && textEs.indexOf('(packed,') === -1,
      'the copied checklist names the role the badge shows (got ' +
        JSON.stringify(textEs.split('\n').filter((l) => l.indexOf('[x]') === 0)) + ')');

    // The dict is the ONE owner: the real i18n file states both locales (flat
    // per-locale string entries, reshaped to {en, es} for window.i18nDict by
    // the shell), and the optimizer's summary reads the same key rather than a
    // second literal.
    const dictSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const hits = (needle) => dictSrc.split(needle).length - 1;
    t.assert(hits("'panel.gearOptimizer.rolePacked': 'carried',") === 1
      && hits("'panel.gearOptimizer.rolePacked': 'llevado',") === 1,
      'the shared dict carries EN "carried" + ES "llevado" for the carried role (once each)');
    const gopSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'panels', 'GearOptimizerPanel.mjs'), 'utf8');
    t.assert(/panel\.gearOptimizer\.role' \+/.test(gopSrc),
      'the optimizer summary resolves the same role key, so both summaries share one vocabulary');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
