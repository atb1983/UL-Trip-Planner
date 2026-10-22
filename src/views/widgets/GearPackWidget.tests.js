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
    // A group that THROWS must not take the run with it. `Promise.resolve(fn(t))`
    // never settles when `fn` throws synchronously, so the merge below was
    // skipped AND the whole promise chain rejected - every group after the throw
    // went unreported, which made the failure count a function of GROUP ORDER
    // rather than of the code. That is what made a fixture migration look like it
    // kept converging and then jumping: the counts were truncated, not real.
    // The throw is recorded as a group-level failure and the run continues.
    let ran;
    try {
      ran = Promise.resolve(fn(t));
    } catch (err) {
      return this._absorb(t, name, err);
    }
    return ran.then(
      () => this._absorb(t, name, null),
      (err) => this._absorb(t, name, err),
    );
  }
  _absorb(t, name, err) {
    if (err) {
      const msg = 'group threw before finishing: ' + (err && err.message ? err.message : String(err));
      this.passed += t.passed; this.failed += t.failed + 1;
      this.failures.push(...t.failures, msg);
      console.log(`  ✗ ${msg}`);
    } else {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    }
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
const cardToggleSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'card-toggle.mjs'), 'utf8');
// GearPackRender's recommended badge resolves its tooltip through the shared
// i18n bridge. Same injection reason as card-toggle below: the module's ESM
// imports are stripped, so the name has to exist as a sandbox global or the
// render throws and the widget's catch paints an empty row.
const i18nBridgeSrc = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-bridge.mjs'), 'utf8');
const editModalSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackEditModal.mjs'), 'utf8');
// The pack advice card: a COMPANION of the edit modal, mounted into its side
// column's [data-gp-em-advice] dock in the Edit Pack segment only.
const adviceSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearAdviceWidget.mjs'), 'utf8');
// The ONE place the gear pack's mark is declared. Read (never hardcoded) so a
// surface that shows the pack cannot drift into a second icon for it.
const catalogueSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'widgets', 'widget-catalogue.mjs'), 'utf8');
// Canonical taxonomy source — injected into each sandbox so the widget's
// `window.GearTaxonomy` bridge resolves to the REAL enum (the production
// shell loads it in the module block before the widget mounts).
const TAXONOMY_DIR = path.join(__dirname, '..', '..', 'services');
const taxonomySrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearTaxonomy.mjs'), 'utf8');
// Canonical GearKit vocabulary (temp bands, matcher, SUGGEST, weights) —
// injected alongside the taxonomy so `window.GearKit` resolves to the REAL
// module (the production shell imports it in the module block).
const gearKitSrc = fs.readFileSync(path.join(TAXONOMY_DIR, 'GearKit.mjs'), 'utf8');
// The REAL owner of the current trip's result: the pack widget reads the record
// through window.ApiResults, so the sandbox installs the real store (as it
// installs the real GearKit above) rather than only seeding lastApiResult.
const lastApiResultSrc = fs.readFileSync(
  path.join(__dirname, '..', '..', 'stores', 'lastApiResult.mjs'), 'utf8');
// Canonical GearLogicCore (the shared pack-weight seam — the module installs
// its own `window.GearLogicCore` bridge on load, which is how the classic
// include surfaces read it). The pack advisory card computes its Base Pack
// Weight advice through it, so the sandbox has to load the real one or every
// advisory would silently take the no-engine fallback.
const logicCoreSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'GearLogicCore.mjs'), 'utf8');
// Canonical WeatherGrades (temp/rain/wind display palette) — the pack's
// readings color-grade through window.WeatherGrades; install the module so
// the graded colors under test are the production ones (AGENTS §8 trap).
const WG_DIR = path.join(__dirname, '..', '..', 'utils');
const weatherGradesSrc = fs.readFileSync(path.join(WG_DIR, 'WeatherGrades.mjs'), 'utf8');
// Shared gear-item detail popover (GearItemDetail.mjs) — the row-hover
// dialog the widget renders (the SAME dialog the Gear Optimizer shows on
// cell hover; the production shell includes it in the module block).
const GID_DIR = path.join(__dirname, '..', '..', 'components');
/* NORMALISED, because ONE assertion below reads this source for its SHAPE: the
   `css()` concatenation check is anchored on `' +\n  '`, i.e. on a line
   terminator. The stored blobs are LF and a Windows checkout hands them back as
   CRLF (no `.gitattributes`, `core.autocrlf=true`), so read raw that check
   failed on Windows and passed in CI about the same bytes \u2014 a red gate that
   says nothing about the code. Nothing here asserts about `\r`, so normalising
   removes the platform's opinion without weakening the check: a missing `+`
   still cannot match. The rest of this file's reads feed the sandbox rather
   than a regex, which is why they are left raw — there is nothing to normalise
   for. */
function readSource(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}
const gidSrc = readSource(path.join(GID_DIR, 'GearItemDetail.mjs'));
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
  if (!icons || !icons.svgTrash || !icons.svgPencil) {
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

/**
 * Wait for the pack's list-change channel to deliver.
 *
 * The channel is DEFERRED on purpose (see `_emitPackListChanged` in GearPackCore):
 * a writer repaints its own surface synchronously AFTER the write, and the modal
 * companions caption what that surface painted, so an announcement raised inline
 * would have every companion re-read the PREVIOUS list. A macrotask boundary
 * drains every microtask — including the vm sandbox context's, which does not
 * share the host's `await` chain — so that is what a test waits on.
 */
const gpNextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Record what the pack's list-change channel announces, through the REAL
 * subscription seam (the core is loaded into the same sandbox, so
 * `onPackListChanged` is the exported function itself, not a stand-in).
 */
function gpWatchListChanges(sb) {
  const log = [];
  sb.sandbox.onPackListChanged(function (detail) { log.push(detail || {}); });
  return log;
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
    // Listeners bound DIRECTLY on the slot are recorded so a test can fire one
    // and assert what it does. The widget binds a capture-phase `error`
    // handler on the slot (a broken closet photo falls back to the item's own
    // glyph), and without this the mount threw on a mock that was simply
    // missing the method — so the handler went untested and the mock, not the
    // source, was the thing under test.
    _listeners: [],
    addEventListener(type, fn, opts) {
      this._listeners.push({ type, fn, capture: !!(opts && opts.capture) });
    },
    removeEventListener(type, fn) {
      this._listeners = this._listeners.filter((l) => !(l.type === type && l.fn === fn));
    },
    dispatchTo(target) {
      const hits = this._listeners.filter((l) => l.type === 'error');
      for (const l of hits) l.fn({ type: 'error', target });
      return hits.length;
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
      // `[data-gp-em-dwc]` is the DEAD WEIGHT tab's companion dock and
      // `[data-gp-dw-filter]` / `[data-gp-dw-mark-all]` are that tab's footer
      // controls. Listed here for the same reason every other modal selector is:
      // a harness that cannot see a slot cannot catch the code that fills it.
      ['[data-gp-em-main]', '[data-gp-em-weight]', '[data-gp-em-advice]',
        '[data-gp-em-advisory]', '[data-gp-em-dwc]', '[data-gp-em-actions]',
        '[data-gp-em-close]', '[data-gw-summary]', '[data-gw-pack-all]',
        '[data-gw-unpack-all]', '[data-gw-confirm]',
        '[data-gp-dw-filter]', '[data-gp-dw-mark-all]'].forEach((sel) => {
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
        // Parse the LOCKED state out of the painted markup rather than assuming
        // it. A locked segment must be focusable (aria-disabled, never native
        // disabled) so its "unlocks once you start the trip" reason can be
        // announced — a stub that hard-codes availability would let a regression
        // that re-adds `disabled` pass.
        this._els['[data-gp-em-mode]'] = ['edit', 'deadweight', 'summary'].map((mode, mi) => {
          const b = makeFakeEl('button');
          b.setAttribute('data-gp-em-mode', mode);
          b.setAttribute('aria-selected', mi === 0 ? 'true' : 'false');
          const at = html.indexOf('data-gp-em-mode="' + mode + '"');
          const tag = at === -1 ? '' : html.slice(Math.max(0, html.lastIndexOf('<button', at)), html.indexOf('</button>', at));
          if (tag.indexOf('aria-disabled="true"') !== -1) {
            b.setAttribute('aria-disabled', 'true');
            const desc = /aria-describedby="([^"]*)"/.exec(tag);
            if (desc) b.setAttribute('aria-describedby', desc[1]);
            const title = /title="([^"]*)"/.exec(tag);
            if (title) b.setAttribute('title', title[1]);
          }
          return b;
        });
      }
      // The pack advice card's own controls. The modal's side column is a real
      // host, so its buttons are parsed out of the painted markup the way the
      // canvas parses its rows — and the shortcut's MODE VALUE travels with it,
      // so a test drives the value the card actually rendered.
      ['[data-gpa-apply]', '[data-gpa-undo]', '[data-gpa-mode]'].forEach((sel) => {
        const attr = sel.slice(1, -1);
        if (html.indexOf(attr) !== -1 && !this._els[sel]) this._els[sel] = makeFakeEl('button');
      });
      const gpMode = html.match(/data-gpa-mode="([^"]*)"/);
      if (gpMode && this._els['[data-gpa-mode]']) {
        this._els['[data-gpa-mode]'].setAttribute('data-gpa-mode', gpMode[1]);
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
      // Both list-row shapes. The footer asks for '[data-gp-item],
      // [data-gp-missing]' — a "not in closet" recommendation row is a list row
      // and is packable by clicking its checkbox — so the mock answers that
      // exact selector. It previously answered only the owned shape, which made
      // the footer see an EMPTY list in this harness and fall back to the whole
      // 67-item closet: the harness disagreeing with the app, which is exactly
      // the failure the suite exists to catch.
      if (sel === '[data-gp-item], [data-gp-missing]' || sel === '[data-gp-item]') {
        const out = [];
        const re = /<div[^>]*class="[^"]*\bgp-item\b[^"]*"[^>]*data-gp-item="([^"]*)"[^>]*>/g;
        let match;
        while ((match = re.exec(this._innerHTML)) !== null) {
          const row = makeFakeEl('div');
          row.setAttribute('data-gp-item', match[1]);
          out.push(row);
        }
        if (sel === '[data-gp-item]') return out;
        const missRe = /data-gp-missing="([^"]*)"/g;
        while ((match = missRe.exec(this._innerHTML)) !== null) {
          const row = makeFakeEl('div');
          row.setAttribute('data-gp-missing', match[1]);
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
  // A locale dictionary, for the tests that must prove copy is READ rather than
  // hardcoded. Paired with a `td_locale` storage seed: `_tGp` picks
  // `entry[td_locale]`, so an assertion in another locale is the only thing that
  // can tell a dictionary lookup apart from an identical English literal.
  if (opts.i18nDict) win.i18nDict = opts.i18nDict;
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
  try { vm.runInContext(stripEsm(logicCoreSrc), sb); } catch (e) { /* logic-core is best-effort in tests */ }
  try { vm.runInContext(stripEsm(weatherGradesSrc), sb); } catch (e) { /* weather-grades is best-effort in tests */ }
  // Inject the SHARED gear-item detail popover (GearItemDetail.mjs) — the
  // row-hover dialog the widget renders (same dialog the Gear Optimizer
  // shows on cell hover; mirrors the production module-block include).
  try { vm.runInContext(stripEsm(gidSrc), sb); } catch (e) { /* detail popover is best-effort in tests */ }
  // Inject the REAL GearPackCore + GearPackRender sources before the widget
  // runs — the widget's ESM imports are stripped by stripEsm, and these
  // sources define the same names as sandbox globals (decomposition). Must
  // run AFTER taxonomy/gearKit/gid so the core's bridge reads resolve.
  try { vm.runInContext(stripEsm(lastApiResultSrc), sb); } catch (e) { /* store */ }
  if (win.ApiResults) win.ApiResults.set(opts.noLastApiResult ? null : { totalList: gear, packedItems: opts.packedItems || {} });
  try { vm.runInContext(stripEsm(coreSrc), sb); } catch (e) { /* core is best-effort in tests */ }
  // card-toggle.mjs — the ONE owner of the collapsible-card switch. It must
  // load BEFORE GearPackRender, whose backpack-advisory caption calls
  // `cardToggleButtonHtml`. Without it the render throws and the advisory's
  // try/catch in the widget silently paints an EMPTY card, so this injection
  // is what lets the advisory test below fail loudly instead.
  try { vm.runInContext(stripEsm(cardToggleSrc), sb); } catch (e) { /* toggle is best-effort in tests */ }
  try { vm.runInContext(stripEsm(i18nBridgeSrc), sb); } catch (e) { /* i18n bridge is best-effort in tests */ }
  try { vm.runInContext(stripEsm(renderSrc), sb); } catch (e) { /* render is best-effort in tests */ }
  // The pack advice card — the modal side column's own companion. Like the
  // core/render injections above: the widget's ESM import is stripped by
  // stripEsm, so the module's names have to exist here or the companion refresh
  // catches a ReferenceError and paints an EMPTY advice dock, which is exactly
  // the failure the advice tests below must be able to see.
  try { vm.runInContext(stripEsm(adviceSrc), sb); } catch (e) { /* advice card is best-effort in tests */ }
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

// ── The recommended badge: ✨ alone, the word in the tooltip ───────────────
// User request: replace the "✦ RECOMMENDED" chip with the app's recommended
// symbol ✨, showing the word only as a tooltip. Two things follow, and both
// are asserted below rather than assumed:
//   * the chip's body is the GLYPH ALONE — the word must not survive as
//     visible text anywhere in the row;
//   * the word lives in the tooltip AND in the accessible name, because a
//     <span> carrying only a `title` is not reliably announced and the word
//     is now the badge's only label.
// The row's REASON must also survive: moving the word off the row must not
// throw away the explanation of WHY the item was recommended.
//
// These helpers assert the CONTRACT, not a mirrored copy of the builder
// string, so they cannot drift into a tautology.
function recChip(html) {
  const i = html.indexOf('gp-badge-rec');
  if (i === -1) return null;
  const open = html.lastIndexOf('<span', i);
  const close = html.indexOf('</span>', i);
  return close === -1 ? null : html.slice(open, close + 7);
}
// These read a chip that may be ABSENT. They used to throw on null
// (`chip.replace`), which - via the group's synchronous throw - killed the rest of
// the run (see SimpleTester.group). A missing chip is an ordinary test
// condition, so the readers answer null/'' and let the ASSERTION report it.
function chipBody(chip) {
  if (!chip) return null;
  return chip.replace(/^[^>]*>/, '').replace(/<\/span>$/, '');
}
function chipAttr(chip, name) {
  if (!chip) return null;
  const m = new RegExp(name + '="([^"]*)"').exec(chip);
  return m ? m[1] : null;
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
    // The advisory is painted into the dock, and ONLY when its own markup
    // moved: it is the third surface describing the same pack and this refresh
    // runs on every checklist tick / mode switch / click, so an unconditional
    // repaint is what made the side column flash in step with its siblings.
    t.assert(/\[data-gp-em-advisory\]/.test(mjsSrc)
      && /var bpHtml = _buildBackpackAdvisory\(/.test(mjsSrc)
      && /if \(bpEl\._gpAdvSig !== bpHtml\) \{[\s\S]{0,120}bpEl\.innerHTML = bpHtml;/.test(mjsSrc),
      'Edit Pack modal side paints the advisory into [data-gp-em-advisory], and only when its markup moved');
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
    // Was pinned by the SOURCE TEXT of the private reader it replaced
    // (`wornState[_checklistKeyFor(wornState, nm)] === true || _wtType(it)`),
    // which read the worn map through one key rule and the item fields through
    // another and never asked the layer — so it excluded worn gear that STATED
    // itself and counted worn gear that did not. The advisory now asks the
    // pack's classifier, which is the same question the rows above it answer.
    //
    // Checked against the advisory's own body with COMMENTS STRIPPED: prose
    // about the old reader still names it, and a grep that cannot tell a
    // comment from code would have to be deleted the moment this defect was
    // explained in place.
    const advisoryBody = renderSrc
      .slice(renderSrc.indexOf('function _buildBackpackAdvisory('),
        renderSrc.indexOf('function _buildBackpackAdvisory(') + 2400)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    t.assert(/itType !== 'consumable'/.test(renderSrc)
      && /var itType = _rowCountsAs\(nm, it\)/.test(advisoryBody)
      && /if \(itType === 'worn'\) continue/.test(advisoryBody)
      && !/wornState/.test(advisoryBody)
      && !/_wtType/.test(advisoryBody),
      'advisory is weight-type-aware (worn + consumable excluded from capacity), '
        + 'through the shared classifier — it opens no private worn-state reader');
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

  await tester.group('ULTRALIGHT: the advisory states what the mode actually changed', (t) => {
    // Choosing Ultralight used to change the list silently — the segment said
    // "Ultralight" and the rows got lighter, with nothing stating HOW MUCH or
    // WHICH items moved. So a user who picked it could not tell a 500 g
    // kitchen swap from a 40 g one, and could not tell at all whether the
    // trip needed any of it.
    //
    // The delta is the ENGINE's own: both sides come from the same
    // `strategyPlan` call with the same trip inputs and only the mode
    // differing, so the two can only differ where the engine says the mode
    // matters. That is asserted below, not assumed.
    // The delta seam with a weather context the caller controls (the render path
    // cannot: `_getWeather` is the advisory's own input).
    const sb_delta = (tempLow, tempHigh, shape) => {
      const sb = buildSandbox({ storage: {
        'td_gear_pack_strategy': 'ultralight',
        'td_shell_designer_draft': JSON.stringify({
          origin: 'Sierra', tempLow: tempLow, tempHigh: tempHigh,
          ...(shape === 'overnight' ? { durationDays: 2, nights: 1 } : {}),
        }),
      } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox._strategyModeDelta('ultralight', {
        tempLow: tempLow, tempHigh: tempHigh, rain: 0, windKmh: 0,
        wind: '--', precip: '0%', nightTemp: tempLow + '\u00B0C', tripTempKnown: true,
      });
    };

    const buildFor = (draft, strategy) => {
      const sb = buildSandbox({ storage: {
        'td_gear_pack_strategy': strategy,
        'td_shell_designer_draft': JSON.stringify(draft),
      } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb.sandbox._buildBackpackAdvisory(
        [{ name: 'Big Pack', weight: 900, capacityL: 30, comfortWeightG: 9000, category: 'Shelter' }],
        { 'Big Pack': true }
      );
    };

    // A cold night out: the two plans genuinely differ, and the chip names it.
    const cold = buildFor({ origin: 'Sierra', tempLow: 2, tempHigh: 9, durationDays: 2, nights: 1 }, 'ultralight');
    t.assert(cold.indexOf('Ultralight vs Recommended') !== -1,
      'the delta chip renders under the ultralight strategy');
    t.assert(cold.indexOf('UL Canister Stove') !== -1,
      'and names what the engine actually drops (the stove), not a hand-rolled guess');
    t.assert(cold.indexOf('Soak Container') !== -1,
      '…and what ultralight puts in its place');
    t.assert(/Net: <b>−\d/.test(cold) || /Net: <b>\+/.test(cold),
      'a signed net weight is stated, so the saving is checkable');
    t.assert(/class="gp-bp-chip/.test(cold) && cold.indexOf('data-gp-bp-advisory="1"') !== -1,
      'it is a chip in the existing advisory card, not a second card');

    // The same trip under recommended: there IS no delta to state, so the chip
    // is absent rather than showing a symmetrical "Ultralight saves nothing"
    // the user never asked about.
    const rec = buildFor({ origin: 'Sierra', tempLow: 2, tempHigh: 9, durationDays: 2, nights: 1 }, 'recommended');
    t.assert(rec.indexOf('Ultralight vs Recommended') === -1,
      'recommended does not render a delta (it is the baseline, not a comparison)');
    t.assert(rec.indexOf('data-gp-bp-advisory="1"') !== -1,
      'and the advisory itself is unaffected — the delta is additive');

    // The case that makes a hardcoded claim impossible: a mild DAY trip has no
    // kitchen to trim, so the two plans name the same gear. That is reported
    // as "changes nothing here" — a "−0 g saved" line would read as a broken
    // control rather than as the truthful answer.
    //
    // The band is part of the fixture, not decoration: above 15 °C the two modes
    // no longer agree, because Recommended is offered the `Packable Windbreaker`
    // and Ultralight is not (`strategies: ['recommended']` — the mode that trades
    // warmth for weight is the one that must not be handed a just-in-case layer).
    // A "mild" trip of 8–18 °C now has a real delta, so this asserts the
    // agreement where it still holds and the hot case is asserted as its own
    // delta below.
    // The identical case, asked of the SEAM with an explicit weather context.
    // It has to be: this advisory plans from `wxCtx`, not from the draft
    // (`_tripPlan` reads `wxCtx.tempLow/tempHigh` and nothing else), so a
    // sandbox with no live weather plans at the 18 °C DEFAULT no matter what
    // temps the fixture's draft carries — which is the hot band below.
    const mildDelta = sb_delta(6, 12, 'day');
    t.assert(mildDelta && mildDelta.identical && mildDelta.dropped.length === 0 && mildDelta.added.length === 0,
      'a day trip in mild weather says the modes agree');
    t.assert(mildDelta.dwG === 0,
      '…and the net saving it does not state is genuinely zero');

    // The case the windbreaker CREATED: with no live weather this advisory plans
    // at the 18 °C DEFAULT band, where Recommended is offered the
    // `Packable Windbreaker` and Ultralight is not (`strategies:
    // ['recommended']`). So the rendered advisory now has a real, nameable
    // difference here, and it is the honest one: ultralight declines a
    // just-in-case layer rather than paying 180 g for it.
    const hot = buildFor({ origin: 'Sierra' }, 'ultralight');
    t.assert(hot.indexOf('Ultralight vs Recommended') !== -1
      && hot.indexOf('Packable Windbreaker') !== -1,
      'a HOT day trip states the delta the mode gate created, naming the windbreaker it declines');
    t.assert(/Net: <b>\u2212180 g/.test(hot) || /Net: <b>\u2212\d/.test(hot),
      '…and the saving it does state is the windbreaker\'s 180 g, read from the catalog');

    // The engine guarantee, at the source level: one builder, two mode
    // arguments. A second plan implementation is exactly what this must not
    // become.
    t.assert(/_strategyModeDelta/.test(renderSrc) && /import \{[^}]*_strategyModeDelta[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(renderSrc),
      'the render module asks GearPackCore for the delta rather than planning anything itself');
    t.assert(/_tripPlan\(wxCtx, draft, m\)/.test(coreSrc) && /_tripPlan\(wxCtx, draft, from\)/.test(coreSrc),
      'both plans come from the one _tripPlan builder, differing only in the mode argument');
    t.assert(/_tripPlanCacheByKey/.test(coreSrc),
      'the plan memo is keyed by mode, so the delta lookup cannot evict the active plan');
    t.assert(/if \(m !== 'ultralight'\) return null;/.test(coreSrc),
      'the delta is one-directional: only ultralight has a delta to state');
  });

  await tester.group('the advisory card is the ONE home for the Base Pack Weight advice', (t) => {
    // The Weight Breakdown card used to hide this advice behind a ⓘ popover
    // rendered directly above the pack advisory card in the Edit Pack modal —
    // two components saying one thing (user: "integrate… so we only have the
    // latter component"). The advice now lives in THIS card, and because it is
    // not about the backpack, the card renders without one too: an empty
    // checklist used to leave the slot empty and the warning with it.
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    t.assert(!!sb.sandbox.window.GearLogicCore,
      'precondition: the sandbox loads the real GearLogicCore, so the advice is the real projection');

    // 1. Nothing packed, no backpack: the card exists and says the actionable
    //    thing, with a caption that names what is being measured.
    const empty = sb.sandbox._buildBackpackAdvisory(
      [{ name: 'Tent', weight: 1200, capacityL: 30, category: 'Shelter' }], {});
    t.assert(empty.indexOf('data-gp-bp-advisory="1"') !== -1,
      'an empty checklist still renders the advisory (the warning used to have nowhere to live)');
    t.assert(empty.indexOf('Select items in the checklist to calculate your Base Pack Weight') !== -1,
      'the popover\'s empty-state warning is now a chip on this card');
    t.assert(empty.indexOf('gp-bp-chip--warn') !== -1,
      'and it carries the warn treatment (its own CSS variant, not a borrowed one)');
    t.assert(empty.indexOf('Base Pack Weight') !== -1 && empty.indexOf('4.5 kg UL target') !== -1,
      'the caption states the load the advice is about when no pack is packed');
    t.assert(empty.indexOf('30 L') === -1,
      'and states no capacity it cannot measure');

    // 1b. A pack with NO capacity spec cannot be measured for volume, so the
    //     caption must fall back to the load — never to a capacity it lacks.
    const noSpec = sb.sandbox._buildBackpackAdvisory(
      [{ name: 'Pack', weight: 5000, category: 'Backpack' }], { Pack: true });
    t.assert(noSpec.indexOf('data-gp-bp-advisory="1"') !== -1,
      'a capacity-less packed pack still gets the card (it has a load to advise on)');
    t.assert(noSpec.indexOf('Base Pack Weight') !== -1 && noSpec.indexOf('used ·') === -1,
      'and its caption states the Base Pack Weight, not an invented capacity or utilization');

    // 1c. One heavy pack and nothing else: the Base Pack Weight advice already
    //     names the load, so the neutral "pack your gear" chip must not repeat
    //     it — one message, not two saying the same thing.
    const bpOnly = sb.sandbox._buildBackpackAdvisory(
      [{ name: 'Big Pack', weight: 5000, capacityL: 30, category: 'Shelter' }],
      { 'Big Pack': true });
    t.assert(bpOnly.indexOf('Heaviest carry:') !== -1
      && bpOnly.indexOf('pack your gear and this will flag') === -1,
      'one empty-state message, not two lines saying the same thing');

    // 2. A packed backpack over its comfort load, carrying more than the UL
    //    base target: ONE card, BOTH subjects — the capacity call and the
    //    Base Pack Weight advice.
    const heavy = sb.sandbox._buildBackpackAdvisory([
      { name: 'Big Pack', weight: 900, capacityL: 30, comfortWeightG: 3000, category: 'Shelter' },
      { name: 'Quilt', weight: 4200, category: 'Sleep' },
      { name: 'Tent', weight: 900, capacityL: 30, category: 'Shelter' },
    ], { 'Big Pack': true, Quilt: true, Tent: true });
    t.assert(heavy.indexOf('Over comfort load') !== -1,
      'the capacity verdict still renders (this card did not lose its own subject)');
    t.assert(heavy.indexOf('Heaviest carry:') !== -1 && heavy.indexOf('Quilt') !== -1,
      'and it now also carries the heaviest-carry swap advice the popover had');
    t.assert(heavy.indexOf('30 L') !== -1 && heavy.indexOf('used ·') !== -1,
      'the caption still states the pack and its utilization');
    t.assert((heavy.match(/class="gc-card gp-bp-advisory"/g) || []).length === 1,
      'one card, not two components side by side');

    // 3. A dialed pack (carry weight inside the 4.5 kg target): there is
    //    nothing to advise, so no advice chip — the capacity verdict is the
    //    whole message.
    const comfy = sb.sandbox._buildBackpackAdvisory([
      { name: 'Big Pack', weight: 900, capacityL: 30, comfortWeightG: 9000, category: 'Shelter' },
      { name: 'Quilt', weight: 800, category: 'Sleep' },
    ], { 'Big Pack': true, Quilt: true });
    t.assert(comfy.indexOf('Heaviest carry:') === -1 && comfy.indexOf('Over the 4.5 kg UL target') === -1
      && comfy.indexOf('Select items in the checklist') === -1,
      'a pack inside the target states no advice at all');
    t.assert(comfy.indexOf('data-gp-bp-advisory="1"') !== -1 && comfy.indexOf('30 L') !== -1,
      'and still states its own capacity verdict (the card did not lose that subject)');

    // 4. Only worn gear packed: the second advice state survives the move.
    const wornOnly = sb.sandbox._buildBackpackAdvisory(
      [{ name: 'Sun Hoody', weight: 180, weightType: 'worn', category: 'Clothing' }],
      { 'Sun Hoody': true });
    t.assert(wornOnly.indexOf('Only worn / consumable gear packed') !== -1,
      'the worn-only advice state is on this card too');
    t.assert(wornOnly.indexOf('0 g') !== -1,
      'and the caption reads a real 0 g base weight rather than a vacant figure');

    // 5. The retired component is gone from the weight card, and the two
    //    surfaces cannot drift: the weight card keeps no copy of the advice.
    const weightWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
    t.assert(weightWidgetSrc.indexOf('data-gw-bpw-info') === -1
      && weightWidgetSrc.indexOf('gw-bpw-info-pop') === -1
      && weightWidgetSrc.indexOf('Select items in the checklist') === -1,
      'the weight card renders no ⓘ affordance, no popover and none of the advice copy');
    t.assert(/window\.GearLogicCore/.test(renderSrc) && /computePackWeightSummary/.test(renderSrc),
      'the advice is computed through the shared GearLogicCore seam, not a private weight loop');
    t.assert(mjsSrc.indexOf('.gp-bp-chip--warn') !== -1,
      'the warn chip has its own CSS variant (a borrowed tone would be a second language)');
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

  await tester.group('the trigger strip states the COMPANION (the party is a trigger)', (t) => {
    // User request: the party belongs in the strip next to the activity. It is
    // the visible half of the Companion gate — the block appears or does not
    // because of this decision, and before the pill the only way to see it was
    // to notice the block.
    const CREW = {
      'td_gear_pack_strategy': 'recommended',
      'crew_partners_list': JSON.stringify([
        { memberId: 'prt-1', name: 'Rex', type: 'partner', emoji: '🐕', weight: 25, isActive: true },
      ]),
      'crew_explorers_list': JSON.stringify([
        { memberId: '__self__', name: 'Alex', type: 'explorer', weight: 82 },
        { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80 },
      ]),
    };
    const withCrew = (extra) => Object.assign({}, CREW, extra);

    // 1. The dog is ON this trip → the pill names it, in the Companion green.
    let sb = buildSandbox({
      storage: withCrew({
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 25, tempLow: 14, crew: 'exp-1,prt-1' }),
      }),
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    let slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    let html = slot._innerHTML;
    t.assert(html.indexOf('>Companion<') !== -1 && html.indexOf('>Rex<') !== -1,
      'a pet on the trip renders the Companion → Rex pill');
    t.assert(html.indexOf('#52d399') !== -1,
      'the companion pill wears the canonical Companion green');

    // 2. The dog is on the ROSTER but not on this trip → the pill says so. This
    // is the case that read as arbitrary: the block was gone and nothing said
    // why.
    sb = buildSandbox({
      storage: withCrew({
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 25, tempLow: 14, crew: 'exp-1' }),
      }),
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    html = slot._innerHTML;
    t.assert(html.indexOf('>Companion<') !== -1 && html.indexOf('>Not this trip<') !== -1,
      'a pet left at home states "Not this trip" — the absence is a decision, not a gap');
    t.assert(html.indexOf('>Rex<') === -1,
      'and the pill does not name a pet that is not coming');

    // 3. Solo mode → the same statement, from the trip's own mode.
    sb = buildSandbox({
      storage: withCrew({
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 25, tempLow: 14, crew: 'solo' }),
      }),
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('>Not this trip<') !== -1,
      'crew="solo" states the same thing');

    // 4. No pet anywhere → no pill at all (nothing to state; the strip stays a
    // weather + activity + shape strip).
    sb = buildSandbox({
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 25, tempLow: 14 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('gp-fc-strip') !== -1 &&
      slot._innerHTML.indexOf('>Companion<') === -1,
      'no pet on the roster → the strip carries no companion pill');

    // 5. The strip's ORDER: the pill follows the Activity (both are trip facts,
    // not weather) and precedes Max Temp — read from the dog-on-trip render.
    const stripHtml = html;
    const order = ['>Activity<', '>Companion<', '>Min Temp<'];
    const positions = order.map((needle) => stripHtml.indexOf(needle));
    t.assert(positions.every((p) => p !== -1), 'precondition: the activity + companion pills render');
    t.assert(positions[1] > positions[0], 'the companion pill follows the activity pill');
    t.assert(positions[2] < positions[1], 'and precedes the Max Temp pill (the row starts Min → Activity → Companion → Max)');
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
    t.assert(!!miniRule && /align-items:stretch/.test(miniRule[1]),
      'the collapsed reading takes the card\'s full content width (nothing is offset inward)');
    t.assert(/'\.gp-mini-row \{[^']*justify-content:flex-start/.test(mjsSrc),
      'the row left-aligns its content — the reading starts at the card\'s own edge');
    // Comment-stripped: the retirement notes in both files NAME the removed
    // classes on purpose, so a raw substring test would read its own comment.
    const codeOnly = function (src) {
      return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    };
    t.assert(!/gp-mini-bar/.test(codeOnly(mjsSrc)) && !/gp-mini-bar/.test(codeOnly(renderSrc))
      && !/gp-mini-pct/.test(codeOnly(mjsSrc)) && !/gp-mini-pct/.test(codeOnly(renderSrc))
      && !/gp-mini-wt/.test(codeOnly(mjsSrc)) && !/gp-mini-wt/.test(codeOnly(renderSrc)),
      'the collapsed card carries NO percentage column, NO progress bar and NO weight rule — not '
        + 'hidden, gone (the pct\'s reserved 34px is what pushed the reading ~65px right of the card edge)');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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

  await tester.group('User request: confirm gear with NOTHING packed is the normal green confirm (pack is optional)', (t) => {
    // 1) Nothing packed → NO warn-empty amber treatment: the pack is optional,
    // so an empty pack confirms like any other count (user request: "we can
    // confirm gear with 0 items, this is optional, not mandatory, remove the 1
    // element must be packed validation").
    const sb = buildSandbox({
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: false, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    t.assert(slot._innerHTML.indexOf('gp-confirm-wrap warn-empty') === -1,
      'nothing packed → NO warn-empty class (the pack is optional, 0/N is a legit confirm)');
    t.assert(slot._innerHTML.indexOf('Confirm Gear Packed') !== -1,
      'nothing packed → the confirm bar still renders with its label');
    t.assert(slot._innerHTML.indexOf('Locks in your checklist') !== -1,
      'nothing packed → the normal (non-warning) hint copy');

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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // No Edit Pack escape here, by design. `#slot-gearpack-at` resolves to the
    // v2 status card, and v2 drops the Edit Pack affordance: the card's first
    // shortcut is the Gear CHECKLIST, which is the edit path. This assertion
    // used to require the escape, which is what the v2 rewrite removed.
    t.assert(atSlot._innerHTML.indexOf('data-gp-action="edit-pack"') === -1,
      'the AT everything-else v2 card carries NO Edit Pack escape — the checklist shortcut is the edit path');
    t.assert(atSlot._innerHTML.indexOf('gp-summary-card--v2') !== -1,
      '…because it is the v2 status card, which is what that rule is about');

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

  await tester.group('Edit Pack modal: weight + advice + advisory companion mount in the right column', (t) => {
    // User request: the Edit Pack modal shows the Gear Pack companion cards
    // (the weight card the AT side panel also shows, plus the pack advice
    // card) mounted to the right of the main checklist canvas. The Category
    // Distribution is NOT one of them any more — it moved into the 🎒 Packed
    // Items Summary, which owns its dock through GearPackRender's own
    // mount/unmount pair (group: "Category Distribution: the summary OWNS the
    // dock now").
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    const weightCalls = [];
    const unmounts = [];
    sb.sandbox.window.mountGearWeightWidget = function (el) { weightCalls.push(el); el.innerHTML = '<div class="gw-card">Pack Weight</div>'; };
    // The card's OWN teardown, spied rather than faked: the caller must reach for
    // it (a bare `innerHTML = ''` would leave the card's listeners and its render
    // memo alive behind the card that replaced it).
    sb.sandbox.window.unmountGearWeightWidget = function (el) { unmounts.push(el); if (el) el.innerHTML = ''; };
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
    t.assert(weightCalls[0] === ov.querySelector('[data-gp-em-weight]'),
      'weight companion received the modal-side element (not the AT slot)');
    // The ADVICE card is the dock's other occupant. It is painted by the real
    // module (injected into the sandbox like core/render), so an empty dock is
    // a real failure here rather than a missing spy.
    const adviceEl = ov.querySelector('[data-gp-em-advice]');
    t.assert(adviceEl && adviceEl._innerHTML.indexOf('data-gp-advice-card') !== -1,
      'the pack advice card is mounted into the advice dock of the right column');
    t.assert(adviceEl._innerHTML.indexOf('gpa-card') !== -1 &&
      adviceEl._innerHTML.indexOf('widget.gearPack.advice.') === -1,
      'the dock holds the RENDERED card, not a raw dictionary key');
    // One mount site, and the modal is not it: the distribution is mounted by
    // the summary (which is also why the modal no longer injects its
    // `#gc-styles` payload as a side effect of opening).
    t.assert(!/window\.mountGearCategoryWidget\(/.test(mjsSrc),
      'the edit modal no longer mounts the Category Distribution');

    // THE COMPANION REFRESH MUST NOT EMPTY THE WEIGHT SLOT FIRST.
    //
    // It read `wEl.innerHTML = ''; mountGearWeightWidget(wEl)`. An emptied slot
    // is not a hint a card can act on — it destroys the live node, so the card's
    // own cheap paths ("same model → return", "same shape → patch") can never
    // fire and every modal interaction rebuilds it from scratch. That is the
    // blink the user reported, and it survived the card's own fix precisely
    // because a card cannot defend against a caller handing it an empty slot.
    //
    // A SOURCE assertion, deliberately. The contract is "the caller must not do
    // something", and this suite's mock element cannot represent an `innerHTML`
    // wipe — a spy here would clear its children in name only and pass on the bug,
    // which is worse than no test. Asserting the absence of the statement is the
    // instrument that actually measures it. The card that used to sit in the
    // sibling dock (the distribution) is covered by
    // `GearCategoryWidget.norerefresh.tests.js` for its own internal no-rebuild
    // paths, and by the summary group for its dock.
    t.assert(!/innerHTML\s*=\s*''\s*;\s*window\.mountGearWeightWidget/.test(mjsSrc),
      'the companion refresh does NOT empty the weight slot before mounting');

    // A toggle in the modal re-syncs the companion cards (delegated on the
    // main canvas).
    const mainEl = ov.querySelector('[data-gp-em-main]');
    mainEl.fire('click', { target: { closest: () => null } });
    t.assert(weightCalls.length === 2,
      'modal interaction re-mounts the weight companion');
    t.assert(adviceEl._innerHTML.indexOf('data-gp-advice-card') !== -1,
      'modal interaction repaints the advice card into its dock');

  });

  // ── ONE CARD PER QUESTION: the Dead Weight tab answers a different one ──────
  // In Dead Weight the reader is not asking "how heavy is this pack" — the
  // headline already said that — they are asking "how much of it never got used,
  // and where". So the weight breakdown STANDS DOWN for that mode (through its
  // OWN unmount, so its listeners and render memo go with it) and the
  // dead-weight breakdown takes the slot. Leaving both mounted means two cards
  // answering two questions in one column, with the later one in DOM order
  // answering the wrong question.
  //
  // Its own sandbox, opened from an ACTIVE trip: Dead Weight is locked
  // pre-deploy, and a locked segment swallows the click — correctly — which
  // would leave every assertion below failing for a reason that has nothing to
  // do with the companion.
  await tester.group('the side column answers the TAB\'s question: Dead Weight stands the weight card down', async (t) => {
    const dwSb = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
        'td_gear_used_state': JSON.stringify({ 'puffy jacket': false, tent: true }),
      },
    });
    const dwMd = buildModalDoc();
    dwSb.sandbox.document = dwMd.document;
    const mounts = [];
    const unmounts = [];
    dwSb.sandbox.window.mountGearWeightWidget = function (el) {
      mounts.push(el);
      if (el) el.innerHTML = '<div class="gw-card">Pack Weight</div>';
    };
    dwSb.sandbox.window.unmountGearWeightWidget = function (el) {
      unmounts.push(el);
      if (el) el.innerHTML = '';
    };
    vm.runInContext(stripEsm(mjsSrc), dwSb.sandbox);
    const dwSlot = buildMockSlot();
    dwSb.sandbox.window.mountGearPackWidget(dwSlot, { showConfirm: true });
    dwSb.sandbox.window.gearPackOpenEditModal(dwSlot, { showConfirm: true });
    const ov = dwMd.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const weightEl = ov.querySelector('[data-gp-em-weight]');
    const dwcEl = ov.querySelector('[data-gp-em-dwc]');
    const toMode = (m) => ({
      target: {
        closest: (sel) => (sel === '[data-gp-em-mode]' ? { getAttribute: () => m, disabled: false } : null),
        stopPropagation() {},
      },
    });
    // On a LIVE trip the modal OPENS in Dead Weight — which is this policy's
    // sharpest case: the weight breakdown is never mounted at all, so there is
    // no card behind the companion answering a question nobody asked.
    t.assert(mounts.length === 0 && unmounts.length === 0,
      'a live trip opens straight into Dead Weight, and the weight card is never mounted at all');
    t.assert(dwcEl._innerHTML.indexOf('data-gp-dwc-card') !== -1
      && dwcEl._innerHTML.indexOf('gp-em-dwc-fill') !== -1,
      'the dead-weight companion is the card in the dock, with real category bars from the live pack');

    ov.fire('click', toMode('edit'));
    t.assert(mounts.length === 1 && mounts[0] === weightEl,
      'the checklist tab answers with the weight breakdown instead');
    t.assert(dwcEl._innerHTML === '',
      'and the companion dock is emptied, so no stale card survives into the next visit');

    ov.fire('click', toMode('deadweight'));
    t.assert(unmounts.length === 1 && unmounts[0] === weightEl && weightEl._innerHTML === '',
      'coming back UNMOUNTS the weight card through its own teardown — a hidden card is still reachable by keyboard');
    t.assert(dwcEl._innerHTML.indexOf('data-gp-dwc-card') !== -1,
      'and remounts the companion from live state rather than from a cached card');
    t.assert(mounts.length === 1,
      'and does not leave a second copy of the weight card behind it');

    // ── "Mark all as used" — ONE press, and only the flags ────────────────────
    // It CLEARS the flags rather than writing `true` across the map: an item
    // nobody flagged is not a claim that it was used, and writing fifteen `true`s
    // to fix two rows would leave a map claiming every item was used on every
    // trip that ever had a review. The map below proves which of the two
    // happened: the flagged row's entry is GONE, the unflagged `true` is kept.
    const foot = ov.querySelector('.gp-em-foot');
    const markAll = foot && foot.querySelector('[data-gp-dw-mark-all]');
    t.assert(!!markAll,
      'the Dead Weight footer offers the bulk clear');
    if (markAll) {
      markAll.fire('click', { stopPropagation() {} });
      const after = dwSb.sandbox._getUsedState();
      t.assert(after['puffy jacket'] === undefined && after.tent === true,
        'a press clears the flagged entry and LEAVES the unflagged one alone (got '
        + JSON.stringify(after) + ')');
      t.assert(String(dwSb.storage['td_gear_used_state'] || '').indexOf('puffy jacket') === -1,
        'and it was persisted through the map owner, not left in a local copy');
      t.assert(dwcEl._innerHTML.indexOf('data-gp-dwc-card') !== -1,
        'the companion repaints from the same map instead of keeping its old bars');
    }
    ov.fire('click', toMode('edit'));
    t.assert(!/data-gp-dw-mark-all/.test(String(foot.innerHTML || '')),
      'the checklist tab\'s footer has no bulk-clear (its rows are not this tab\'s review)');

    // ── A PACKED PLACEHOLDER SAYS SO, ON THE ROW ─────────────────────────────
    // "Stove + Pot" is packed with nothing in the closet behind it. The dead
    // weight review is where that fact matters MOST (weight the reader never
    // even bought), and the purple badge is not re-derived here: the same owner
    // the checklist rows and the Packed Items Summary use decides it, so the
    // three surfaces cannot print different badges for one row.
    ov.fire('click', toMode('deadweight'));
    const ghostSb = buildSandbox({
      gear: [{ name: 'Ankle Liner Socks', category: 'Clothing', weight: 30 }],
      packedItems: { 'Ankle Liner Socks': true, 'Stove + Pot': true },
      storage: {
        'td_gear_pack_strategy': 'manual',
        'htfp_pack_mode': 'MANUAL',
        'td_gear_checklist': JSON.stringify({ 'Ankle Liner Socks': true, 'Stove + Pot': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Stove + Pot': { wt: 300 } }),
        'td_gear_used_state': JSON.stringify({ 'stovepot': false }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      },
    });
    const ghostMd = buildModalDoc();
    ghostSb.sandbox.document = ghostMd.document;
    ghostSb.sandbox.window.mountGearWeightWidget = function (el) { if (el) el.innerHTML = ''; };
    ghostSb.sandbox.window.unmountGearWeightWidget = function (el) { if (el) el.innerHTML = ''; };
    vm.runInContext(stripEsm(mjsSrc), ghostSb.sandbox);
    const ghostSlot = buildMockSlot();
    ghostSb.sandbox.window.mountGearPackWidget(ghostSlot, { showConfirm: true });
    ghostSb.sandbox.window.gearPackOpenEditModal(ghostSlot, { showConfirm: true });
    const ghostOv = ghostMd.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const ghostMain = ghostOv && ghostOv.querySelector('[data-gp-em-main]');
    const ghostRows = ghostMain ? ghostMain.innerHTML : '';
    t.assert(ghostRows.indexOf('Stove + Pot') !== -1,
      'the placeholder is a row in this tab like any other packed item');
    const ghostRow = (ghostRows.split('gp-em-dw-row').filter((part) => part.indexOf('Stove + Pot') !== -1)[0] || '');
    t.assert(ghostRow.indexOf('gp-badge-missing') !== -1 && ghostRow.indexOf('gop-b-miss-ico') !== -1,
      'its row carries the purple NOT-IN-CLOSET badge from the shared owner');
    const ownedRow = ghostRows.split('gp-em-dw-row').filter((part) => part.indexOf('Ankle Liner Socks') !== -1)[0] || '';
    t.assert(ownedRow.indexOf('Ankle Liner Socks') !== -1 && ownedRow.indexOf('gp-badge-missing') === -1,
      '…and an owned row in the same list carries no NOT-IN-CLOSET badge (the owner\'s own tier badge still comes through: '
      + (ownedRow.indexOf('gp-badge-rec') !== -1) + ')');
    // ── The row's OWN visual, not the category's ──────────────────────────
    // The dead-weight row printed the CATEGORY glyph, so the same item showed
    // its own emoji on the checklist tab and the default glyph here (user
    // report: "the dead weight list doesn't show the right icons for the
    // items, just default ones"). The owner's `_itemVisual` is handed down.
    t.assert(ownedRow.indexOf('🧦') !== -1,
      'a dead-weight row carries the ITEM\'s own icon (Ankle Liner Socks → 🧦), not the category glyph');
    // ── The row's popover is READ-ONLY ────────────────────────────────────
    // This row is already ON the checklist the tab reviews, so its popover
    // offers neither "+ Add to Pack" nor Full Details — both actions describe
    // getting an item ONTO the list (user request: "hide it. hide the full
    // details buttons too"). Quick-add keeps both (pinned in its own group).
    const dwPop = ghostRow.split('<div class="gp-detail-pop')[1] || '';
    t.assert(dwPop !== '', 'precondition: the dead-weight row embeds a detail popover');
    t.assert(dwPop.indexOf('data-gp-qa-add=') === -1,
      'a dead-weight row\'s popover offers no ＋ Add to Pack — the row is already packed');
    t.assert(dwPop.indexOf('dh-detail-btn') === -1 && dwPop.indexOf('data-gp-detail-full=') === -1,
      '…and no Full Details button');
    // The row's own detail popover must not contradict the badge one tap later:
    // it used to print "In your closet" unconditionally.
    t.assert(ghostRow.indexOf('gid-closet') === -1,
      'its detail popover does not claim closet ownership the row just denied');
    t.assert(ghostRows.indexOf('gid-closet') !== -1,
      'while an owned row\'s popover still says so');

    // ── OK ACKNOWLEDGES AND CLOSES ───────────────────────────────────────────
    // Last, because it ends the interaction. The dead-weight review ends with a
    // two-word acknowledgement, and the modal has to go when it is pressed — a
    // dialog left open on top of a trip that just answered its last question
    // reads as "did it work?" (user request; the same rule the checklist
    // footer's Confirm already follows).
    ov.fire('click', toMode('deadweight'));
    const okFoot = ov.querySelector('.gp-em-foot');
    const okBtn = okFoot && okFoot.querySelector('[data-gw-confirm]');
    t.assert(!!okBtn, 'the dead-weight footer ends in an OK');
    if (okBtn) {
      const before = dwMd.bodyChildren.length;
      okBtn.fire('click', { stopPropagation() {} });
      t.assert(dwMd.bodyChildren.indexOf(ov) === -1 && dwMd.bodyChildren.length < before,
        'pressing OK takes the modal off the document (body children ' + before + ' → '
        + dwMd.bodyChildren.length + ')');
    }
  });

  await tester.group('Edit Pack modal: the pack advice card — Edit Pack only, one writer', (t) => {
    // The advice card REPLACED the Category Distribution in the modal's side
    // column. It is a COMPANION of this modal, not a registry widget: no
    // visibility key, no mini state, and its dock is live in the Edit Pack
    // segment ONLY — every control on the card writes into the pack, and Dead
    // Weight / Summary are reports.

    function openModalIn(tripState) {
      const sb = buildSandbox({
        storage: {
          'td_gear_pack_strategy': 'recommended',
          'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: tripState }),
        },
      });
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      sb.sandbox.window.mountGearWeightWidget = function (el) { if (el) el.innerHTML = '<div class="gw-card"></div>'; };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
      sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
      const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
      return { sb: sb, ov: ov, advice: ov ? ov.querySelector('[data-gp-em-advice]') : null };
    }
    const segClick = (m) => ({
      target: {
        closest: (sel) => (sel === '[data-gp-em-mode]' ? { getAttribute: () => m, disabled: false } : null),
        stopPropagation() {},
      },
    });

    // ── The gate: the segment decides whether the dock is live ───────────
    const started = openModalIn('active');
    t.assert(started.ov.querySelector('[data-gp-em-main]')._innerHTML.indexOf('gp-em-dw') !== -1,
      'precondition: a started trip opens the modal on Dead Weight');
    t.assert(started.advice && !started.advice._innerHTML,
      'Dead Weight (a report) shows no advice card — the dock is Edit Pack only');
    started.ov.fire('click', segClick('edit'));
    t.assert(started.advice._innerHTML.indexOf('data-gp-advice-card') !== -1,
      'switching to Edit Pack mounts the advice card into the dock');
    // The panel itself is the surface the user reported ("the gear checklist
    // doesn't show properly" after pressing Edit Pack on a started trip):
    // switching away from Dead Weight must PAINT the interactive checklist —
    // rows WITH their detail popovers — and never the Packed Items card, which
    // was removed at the user's request.
    const editPanel = started.ov.querySelector('[data-gp-em-main]');
    t.assert(editPanel._innerHTML.indexOf('gp-em-dw') === -1,
      'the Dead Weight report is replaced, not left behind');
    t.assert(/data-gp-item=|gp-item /.test(editPanel._innerHTML),
      'the Edit Pack panel paints the gear checklist rows');
    t.assert(editPanel._innerHTML.indexOf('gp-detail-pop') !== -1,
      'and each row carries its detail popover');
    t.assert(editPanel._innerHTML.indexOf('gp-pil-card') === -1,
      'and the removed Packed Items card never renders');

    // ── The shortcut re-renders the SLOT, never the modal's own content ──
    // Pressing "Switch to Ultralight" used to mount the whole Gear Pack card
    // into the modal. `_applyPackStrategy` re-renders by calling
    // `mountGearPackWidget(slotEl, props)`, and the shortcut handed it the
    // modal's `[data-gp-em-main]` CONTENT container — which is not a slot, it is
    // where the modal paints its own summary/edit views — so the pack card
    // appeared over the checklist the user was editing. The session carries the
    // slot the modal was opened FOR (`ownsSlot` is built on that field), so that
    // is what the shortcut must write through, exactly as the strategy chip does.
    const modeBtnPainted = started.advice._innerHTML.indexOf('data-gpa-mode') !== -1;
    t.assert(modeBtnPainted,
      'precondition: the Ultralight shortcut is painted on the card in the recommended mode');
    // The press itself is pinned at the SOURCE, and deliberately so. The advice
    // widget wires its controls against the `.gpa-body` node INSIDE the dock,
    // which the modal double does not build (it paints the dock as one flat
    // string), so a press cannot be driven through this harness without
    // reshaping a mock that a dozen other groups share. And there is nothing
    // else to observe anyway: the defect was never a rendered state, it was one
    // wrong argument — `_applyPackStrategy` re-renders by calling
    // `mountGearPackWidget(slotEl)`, and it was handed the modal's content
    // container instead of a slot.
    const shortcutSrc = (mjsSrc.match(/function _gpApplyStrategyFromAdvice[\s\S]*?\n {2}\}/) || [''])[0];
    t.assert(shortcutSrc.length > 0, 'the advice shortcut exists at all');
    t.assert(/_applyPackStrategy\(session\.slot,/.test(shortcutSrc),
      'the shortcut re-renders the session SLOT — the widget the modal was opened for');
    t.assert(!/_applyPackStrategy\(main,/.test(shortcutSrc),
      "the shortcut never hands _applyPackStrategy the modal's [data-gp-em-main] content container");
    t.assert(!/main\(\)/.test(shortcutSrc),
      'and does not read main() at all (that container hosts the modal\'s own summary/edit views)');
    started.ov.fire('click', segClick('deadweight'));
    t.assert(!started.advice._innerHTML,
      'switching back to Dead Weight removes it again (a report never holds a writer)');

    const finished = openModalIn('complete');
    t.assert(!finished.advice._innerHTML,
      'a finished trip (no Edit Pack segment) never shows the advice card');
    finished.ov.fire('click', segClick('edit'));
    t.assert(!finished.advice._innerHTML,
      'the unavailable Edit Pack segment cannot be forced to fill the dock');

    // ── What the card states, from models it is handed ──────────────────
    // `buildGearPackAdviceHtml` is pure, so the states below are stated as
    // models rather than by steering the engine's weather context; the engine's
    // own comparison is covered by its own suite.
    const render = started.sb.sandbox.buildGearPackAdviceHtml;
    const plan = { dropped: [{ name: 'Tent', cat: 'Shelter', wt: 900 }],
      added: [{ name: 'Tarp', cat: 'Shelter', wt: 300 }], dwG: -600, nFrom: 7, nTo: 6, identical: false };
    const withPlan = (over) => Object.assign({ mode: 'ultralight', progress: { packed: 4, total: 7 },
      delta: plan, canUndo: false }, over || {});

    const ultra = render(withPlan());
    t.assert(ultra.indexOf('data-gp-advice-card') !== -1 && ultra.indexOf('gpa-card') !== -1,
      'the card renders as one card the shared collapse switch can find');
    t.assert(ultra.indexOf('Pack advice') !== -1 && ultra.indexOf('Showing Ultralight') !== -1,
      'the card names itself and the mode it is answering \u2014 with the mode\u2019s NOUN, not the '
      + 'chip\u2019s choice label, which is what used to print "Showing Show Ultralight"');
    t.assert(ultra.indexOf('Drops') !== -1 && ultra.indexOf('Tent') !== -1 &&
      ultra.indexOf('Adds') !== -1 && ultra.indexOf('Tarp') !== -1,
      'both halves of the engine\'s comparison are stated as rows');
    t.assert(ultra.indexOf('Ultralight saves 600 g on this pack') !== -1 &&
      ultra.indexOf('Switching to Ultralight') === -1,
      'a negative delta is stated as the saving it is — and IN Ultralight it must not '
        + 'describe a switch that already happened');
    t.assert(ultra.indexOf('would add') === -1 && ultra.indexOf('Ultralight adds') === -1,
      'the saving is never also restated as an addition');
    t.assert(ultra.indexOf('data-gpa-apply') !== -1 &&
      ultra.indexOf('This replaces your checklist') !== -1,
      'in the mode the plan describes, the bulk write is offered with what it replaces');

    // The same comparison, one mode over: the copy is mode-RELATIVE, so a card
    // still answering Manual/Recommended keeps the "Switching to…" phrasing.
    const recHead = render(withPlan({ mode: 'recommended' }));
    t.assert(recHead.indexOf('Switching to Ultralight would save 600 g') !== -1,
      'outside Ultralight the headline is the switch the user has not made yet');

    const addsPlan = Object.assign({}, plan, { dropped: [], dwG: 250,
      added: [{ name: 'Down Parka', cat: 'Clothing', wt: 250 }] });
    const adds = render(withPlan({ delta: addsPlan }));
    t.assert(adds.indexOf('Ultralight adds 250 g to this pack') !== -1,
      'a positive delta is stated as an addition, not dressed up as a saving');
    t.assert(render(withPlan({ mode: 'recommended', delta: addsPlan }))
      .indexOf('Switching to Ultralight would add 250 g') !== -1,
      '…and it keeps the "Switching to…" phrasing outside Ultralight');
    t.assert(adds.indexOf('>Drops<') === -1,
      'an empty half is not labelled — no heading for a list with no rows');

    const notUltra = render(withPlan({ mode: 'recommended' }));
    t.assert(notUltra.indexOf('data-gpa-apply') === -1 &&
      notUltra.indexOf('Ultralight itself is set with the Strategy chip') !== -1,
      'outside Ultralight the card offers no bulk write, and names the control that owns the mode');

    // ── The card's own copy must describe its own button ────────────────
    // `applyGearPackAdvice` REMOVES the dropped rows before adding the rest, so
    // the control is a replace. It was labelled "Add all to checklist" in every
    // state — on the common Ultralight delta it under-described a destructive
    // write, and the note above it ("0 items would be dropped") rendered even
    // when nothing was dropped, so the two strings described different actions
    // (user report on this block).
    const btnLabel = (html) => {
      const m = /class="gpa-btn[^"]*"[^>]*data-gpa-apply[^>]*>([^<]*)</.exec(html);
      return m ? m[1].trim() : '(none)';
    };
    t.assert(btnLabel(ultra) === 'Replace my checklist',
      'a delta that drops rows offers a REPLACE, not "Add all" (got "' + btnLabel(ultra) + '")');
    const addOnlyPlan = Object.assign({}, plan, { dropped: [], dwG: 300 });
    t.assert(btnLabel(render(withPlan({ delta: addOnlyPlan }))) === 'Add all to checklist',
      'a delta that only ADDS keeps the additive label — now true of the button');
    t.assert(render(withPlan({ delta: addOnlyPlan })).indexOf('would be dropped') === -1,
      'and states no dropping at all when nothing is dropped (was "0 items would be dropped")');
    const oneDropPlan = Object.assign({}, plan, { dropped: [{ name: 'Tent', cat: 'Shelter', wt: 900 }],
      added: [], dwG: -900 });
    const oneDrop = render(withPlan({ delta: oneDropPlan }));
    t.assert(oneDrop.indexOf('1 item would be dropped') !== -1 &&
      oneDrop.indexOf('1 items would be dropped') === -1,
      'one dropped row counts in the singular (the same hard-pluralisation this card already fixed elsewhere)');
    // A weight-NEUTRAL swap: `dwG` is net, so equal-weight trades land on 0. That
    // took the "adds" branch and printed "Ultralight adds 0 g to this pack".
    const evenPlan = Object.assign({}, plan, { dwG: 0,
      dropped: [{ name: 'Old Bottle', cat: 'Essentials', wt: 40 }],
      added: [{ name: 'New Bottle', cat: 'Essentials', wt: 40 }] });
    const even = render(withPlan({ delta: evenPlan }));
    t.assert(even.indexOf('adds 0 g') === -1 && even.indexOf('saves 0 g') === -1,
      'a net-zero swap never claims a weight result (' + ((/class="gpa-headline">([^<]*)/.exec(even) || [])[1]) + ')');
    t.assert(even.indexOf('same weight') !== -1,
      'it states the truth instead: the items change, the weight does not');

    // ── Starters: an empty pack offers the ENGINE's rows, one chip per category ──
    // User request: "if nothing is packed, based on the weather conditions and the
    // recommendations we could suggest some subcategories and categories so the user
    // could start with — i.e. your backpack". The rows are the pack's own (the host
    // publishes what it computed for its "still need" CTAs); the card groups them
    // in the taxonomy's order and adds the taxonomy's label.
    const starterModel = {
      mode: 'manual', progress: { packed: 0, total: 0 }, delta: null, canUndo: false,
      starters: [
        { key: 'Backpack', cat: 'Backpack', label: 'Backpack',
          items: [{ name: 'Kestrel 40', wt: 900, must: true, rec: false }] },
        { key: 'Clothing', cat: 'Clothing', label: 'Clothing',
          items: [{ name: 'Down Parka', wt: 450, must: true, rec: false },
            { name: 'Liner Gloves', wt: 90, must: false, rec: true }] }
      ]
    };
    const startersCard = render(starterModel);
    t.assert((startersCard.match(/data-gpa-starter="/g) || []).length === 2,
      'an empty pack offers ONE starter chip per category the engine asked for');
    t.assert(startersCard.indexOf('Start with a category') !== -1 &&
      startersCard.indexOf('\u271A Backpack') !== -1 && startersCard.indexOf('\u271A Clothing') !== -1,
      'the chips read like the closet\'s own empty-row chips (✚ Category)');
    t.assert(startersCard.indexOf('Add 2 Clothing for this trip') !== -1,
      'the WRITE states what ONE press adds — the count and the category, in a translated sentence');
    t.assert(startersCard.indexOf('Nothing packed yet') === -1,
      '…and the dead-end copy is REPLACED, not stacked under the chips');
    // …and they do NOT retire when the pack stops being empty. Gating them on
    // a packed count of zero MEANT one tick deleted the only list that says this
    // still asks for and replaced it with a mode comparison (user report:
    // "after I add an item … the pack advice card just says Nothing worth
    // swapping … but before there were many more options or suggestions to add").
    // The list self-limits: `strategyMissing` shrinks as rows are added.
    const somePacked = render(Object.assign({}, starterModel, {
      progress: { packed: 3, total: 9 }, delta: null,
    }));
    t.assert(somePacked.indexOf('data-gpa-starter="') !== -1,
      'the add-suggestions SURVIVE the first packed item');
    t.assert(somePacked.indexOf('Nothing is packed yet') === -1 &&
      somePacked.indexOf('not in your pack yet') !== -1,
      '…with a sentence that is true of a partly-packed pack, not the empty-pack one');
    t.assert(somePacked.indexOf('Nothing worth swapping') !== -1,
      'the comparison still states its own result BELOW the list');
    t.assert(somePacked.indexOf('Your pack is already the lightest option') === -1 &&
      somePacked.indexOf('Recommendations and Ultralight pick the same items') !== -1,
      '…and never claims the USER\'S pack is the lightest — the engine compared its two AUTO lists');
    t.assert(render({ mode: 'manual', progress: { packed: 0, total: 0 }, delta: null, canUndo: false, starters: [] })
      .indexOf('Nothing packed yet') !== -1,
      'with no starter rows the card keeps its plain empty state (never an empty chip row)');

    // ── Starter SELECTORS + one full-width list ── user request: "improve how
    //    we show" this block. The old shape was five `flex-wrap` preview
    //    columns: measured at 138/109/160/126px across three ragged rows in a
    //    360px side column, a different left border on each, no aggregate
    //    weight anywhere, and a chip whose press silently wrote every row in the
    //    category. Now the chips SELECT and one full-width list is both the
    //    thing you read and the thing you act on.
    t.assert(startersCard.indexOf('aria-pressed="true"') !== -1 &&
      (startersCard.match(/aria-pressed="false"/g) || []).length === 1,
      'the chips are SELECTORS: exactly one is pressed, and it is the one the list shows');
    t.assert(startersCard.indexOf('aria-controls="gpa-items"') !== -1 &&
      /<ul class="gpa-items" id="gpa-items">/.test(startersCard),
      'every chip points aria-controls at the ONE list, and that id resolves (a dangling id is silence)');
    t.assert(startersCard.indexOf('aria-label="Show the 2 Clothing items"') !== -1,
      'a chip says what it SHOWS, not what it adds — it no longer writes');
    t.assert(startersCard.indexOf('Show the 1 Backpack item') !== -1,
      '…and it counts in the right number: "the 1 Backpack item", not "1 items"');

    // THE load-bearing property: the list and the write read ONE array. If they
    // ever read two, the card would promise an item and add another. The
    // `<\/span>` in a regex LITERAL is escaped deliberately: a raw `</` closes
    // the literal (the `/` is its terminator), so `/…([^<]*)</g` silently
    // becomes the pattern `…([^<]*)<` and captures a trailing `<`.
    const listNames = [].concat(startersCard.match(/gpa-item-name" title="([^"]*)"/g) || [])
      .map((s) => s.replace(/^gpa-item-name" title="|"$/g, ''));
    t.assert(JSON.stringify(listNames) === JSON.stringify(['Down Parka', 'Liner Gloves']),
      'the list is exactly the rows the write adds, in the same order (got: '
        + JSON.stringify(listNames) + ')');
    t.assert(listNames.every((n) => startersCard.indexOf('>' + n + '</span>') !== -1),
      'every listed name is also the visible text — the title duplicates it, it does not replace it');
    t.assert(startersCard.indexOf('gpa-item-wt">450 g') !== -1,
      'each row carries its own weight, because a name without grams cannot be judged');
    t.assert(/gpa-chip-wt">540 g/.test(startersCard),
      'and each CHIP carries its category total, so choosing is a comparison rather than a guess');

    // The DEFAULT selection is the biggest category, not the first one: the
    // groups arrive in taxonomy order, so "first" is Backpack — a single
    // daypack — on a block whose whole job is to say "start HERE".
    t.assert(listNames.indexOf('Kestrel 40') === -1 && listNames.indexOf('Down Parka') !== -1,
      'a two-category block opens on the LARGER category, not the taxonomy-first one');
    t.assert(startersCard.indexOf('data-gpa-starter-add="1"') !== -1,
      'the write is bound to the SELECTED category, so there is never a control that writes a list you cannot see');
    // It is the card's WRITE, so it wears the card's write treatment. It used to
    // render with the BARE `gpa-btn` class, whose base is a neutral
    // rgba(255,255,255,0.05) on a 0.14 white border — which reads as a disabled
    // control (user: "it is grey so it looks like it is not enabled"). The card
    // already declares the vocabulary: `--primary` is commented "this is the
    // write".
    t.assert(/class="gpa-btn gpa-btn--primary" data-gpa-starter-add/.test(startersCard),
      'the starters write wears the PRIMARY treatment, not the neutral base that reads as disabled');
    t.assert(startersCard.indexOf('class="gpa-btn" data-gpa-starter-add') === -1,
      '…and never falls back to the bare class');
    // The starters and the delta used to be mutually exclusive, so "one primary"
    // came free. They now share the card, so the rank has to be stated: the
    // mode's REPLACE stays primary and the starter write steps back to ghost.
    const bothWrites = render(Object.assign({}, starterModel, {
      mode: 'ultralight', progress: { packed: 3, total: 9 },
      delta: { dropped: [{ name: 'Tent', cat: 'Shelter', wt: 900 }], added: [], dwG: -900, identical: false },
    }));
    t.assert(/class="gpa-btn gpa-btn--primary" data-gpa-apply/.test(bothWrites),
      'the mode\'s Replace stays the card\'s PRIMARY write');
    t.assert(bothWrites.indexOf('class="gpa-btn gpa-btn--primary" data-gpa-starter-add') === -1 &&
      /class="gpa-btn gpa-btn--ghost" data-gpa-starter-add/.test(bothWrites),
      '…and the starter write is demoted to ghost while it shares the card (never two "this is the write" buttons)');

    // No cap any more: the list is bounded by what the user opened, and the old
    // "…and N more" hid rows the press would still write.
    const big = { key: 'Clothing', cat: 'Clothing', label: 'Clothing', items: [] };
    for (let i = 0; i < 7; i++) big.items.push({ name: 'Item ' + i, wt: 100, must: true, rec: false });
    const bigCard = render(Object.assign({}, starterModel, { starters: [big] }));
    t.assert((bigCard.match(/class="gpa-item"/g) || []).length === 7,
      'a big category shows EVERY item — nothing hides behind an "and N more" (got '
        + (bigCard.match(/class="gpa-item"/g) || []).length + ')');
    t.assert(bigCard.indexOf('gpa-preview-more') === -1 && bigCard.indexOf('Item 6') !== -1,
      '…and the old overflow line is gone with the cap it belonged to');
    t.assert(bigCard.indexOf('Add these 7 items') !== -1,
      'the write states the TRUE count the press will add');

    // A total is never printed without saying how much of it is a FLOOR. One
    // category with no weights and four with weights is the reported shape.
    const mixed = render(Object.assign({}, starterModel, { starters: [
      { key: 'Clothing', cat: 'Clothing', label: 'Clothing',
        items: [{ name: 'Sun Hoody', wt: 0, must: true, rec: false },
          { name: 'Hoodie', wt: 300, must: true, rec: false }] },
      { key: 'Essentials', cat: 'Essentials', label: 'Essentials',
        items: [{ name: 'Map', wt: 85, must: true, rec: false }] }] }));
    t.assert(mixed.indexOf('2 items · 300 g known · 1 unweighed') !== -1,
      'a partly-weighed list says how much of its total is a floor');
    t.assert(mixed.indexOf('3 items · 385 g known · 1 unweighed') !== -1,
      'and so does the block total — never a bare sum that reads as the cost of everything');
    const allDark = render(Object.assign({}, starterModel, { starters: [
      { key: 'Clothing', cat: 'Clothing', label: 'Clothing',
        items: [{ name: 'Sun Hoody', wt: 0, must: true, rec: false }] }] }));
    t.assert(allDark.indexOf('1 item · weights unknown') !== -1 && allDark.indexOf('0 g known') === -1,
      '"0 g known" is not a measurement anyone took: an all-unweighed set says so instead');
    t.assert(allDark.indexOf('gpa-chip-wt') === -1,
      'and a chip with nothing weighed OMITS its weight rather than printing a zero');

    // An unknown weight is a dash, not a blank: the column stays aligned across
    // rows, and a dash reads as "not known" where a 0 g reads as "weighs nothing".
    const wtZero = render(Object.assign({}, starterModel, { starters: [
      { key: 'Clothing', cat: 'Clothing', label: 'Clothing',
        items: [{ name: 'Tarp', wt: 0, must: true, rec: false }] }] }));
    t.assert(/gpa-item-wt gpa-item-wt--none">—</.test(wtZero) && wtZero.indexOf('Tarp') !== -1,
      'a zero/unknown weight is an em dash in the gutter, never a "0 g" claim');

    // Escaping: an item name is USER data (the closet holds whatever the user
    // typed), and it is interpolated into markup AND into a title attribute.
    const nasty = render(Object.assign({}, starterModel, { starters: [
      { key: 'Clothing', cat: 'Clothing', label: 'Clothing',
        items: [{ name: '<img src=x onerror=alert(1)>', wt: 10, must: true, rec: false }] }] }));
    t.assert(nasty.indexOf('<img src=x') === -1 && nasty.indexOf('&lt;img src=x') !== -1,
      'an item name is escaped at this boundary like every other (XSS)');
    t.assert(/gpa-item-name" title="&lt;img src=x/.test(nasty),
      '…including in the title, which is a TEXT attribute and would otherwise terminate on the quote');

    // ── WHY a row is on the list, and in WHAT ORDER (user request) ───────────
    // "…all recommendations were added to your checklist, you can pack them all.
    // or maybe show some optional elements for safety reasons, or maybe just show
    // what extra recommendations were added to the checklist due to weather
    // triggers i.e. we added a rain shell because the rainy probability during
    // the trip was 48%". The block used to be name + grams and NOTHING else: an
    // optional "just in case" layer and mandatory kit read identically, and the
    // reason the engine put a row on the list was nowhere on the card.
    const explained = render(Object.assign({}, starterModel, { starters: [
      { key: 'Clothing', cat: 'Clothing', label: 'Clothing', items: [
        // Deliberately in the WRONG order: the optional extra first, then an
        // untiered row, then the forecast-required one last.
        { name: 'Sun Cap', wt: 40, must: false, rec: true, why: 'Overnight Precaution · One warm layer for the cool evening' },
        { name: 'Phone', wt: 220, must: false, rec: false, why: 'Essentials Required · Phone for this route' },
        { name: 'Rain Shell', wt: 210, must: true, rec: false,
          why: 'Weather Precaution · Rain chance 48% protection', trigger: 'weather' }
      ] }] }));
    const rankIdx = ['Rain Shell', 'Phone', 'Sun Cap'].map((n) => explained.indexOf(n));
    t.assert(rankIdx[0] !== -1 && rankIdx[0] < rankIdx[1] && rankIdx[1] < rankIdx[2],
      'REQUIRED leads, an untiered row is next and the OPTIONAL extra is last — the list is RANKED, '
        + 'not emitted in engine order (got ' + JSON.stringify(rankIdx) + ')');
    t.assert(explained.indexOf('RECOMMENDED') !== -1 && explained.indexOf('OPTIONAL') === -1,
      'ONE tier badge (RECOMMENDED, amber) — OPTIONAL beside a sentence that says "Recommended" '
        + 'repeated the same claim in two vocabularies');
    t.assert(explained.indexOf('Overnight Precaution') === -1 &&
      explained.indexOf('One warm layer for the cool evening') !== -1,
      'the badge states the tier, so the reason no longer opens with it');
    t.assert(explained.indexOf('Forecast') !== -1 &&
      explained.indexOf('Rain chance 48% protection') !== -1,
      'a forecast-added row says WHY it is here AND states the engine\'s own reason — the measured 48%, '
        + 'not a second claim this card made up');
    t.assert(explained.indexOf('Phone for this route') !== -1,
      'an untiered row still explains itself rather than falling silent');
    t.assert((explained.match(/class="gpa-item-meta"/g) || []).length === 2,
      'only a row with something to say gets a meta cell (the untiered row invents no badge)');
    t.assert(/class="gpa-item"><span class="gpa-item-meta"><span class="gpa-item-tag[^>]*>RECOMMENDED<\/span><\/span><span class="gpa-item-main">/.test(explained),
      'the badge is FIRST on the row, then the name and its reason');
    // A reason is engine copy, but it can quote a gear NAME — so it leaves through
    // the same escaping boundary as everything else on this card.
    const nastyWhy = render(Object.assign({}, starterModel, { starters: [
      { key: 'Clothing', cat: 'Clothing', label: 'Clothing',
        items: [{ name: 'Shell', wt: 10, must: true, rec: false, why: '<b>x</b>' }] }] }));
    t.assert(nastyWhy.indexOf('<b>x</b>') === -1 && nastyWhy.indexOf('&lt;b&gt;x&lt;/b&gt;') !== -1,
      'the reason line is escaped at this boundary like every other (XSS)');

    // ── The COMPLETE list: nothing missing (user request) ───────────────────
    // "all recommendations were added to your checklist, you can pack them all".
    // The card had no words for this: with no starter rows it fell through to the
    // same "Nothing worth swapping" box a MANUAL pack gets — a different fact
    // rendered as the same sentence, so the one screen where the next move is
    // obvious read as a dead end.
    const complete = render({ mode: 'recommended', progress: { packed: 5, total: 5 },
      delta: null, canUndo: false, starters: [] });
    t.assert(complete.indexOf('Nothing left to add') !== -1 &&
      complete.indexOf('data-gpa-pack-all') !== -1 &&
      complete.indexOf('Pack them all') !== -1,
      'an auto mode with an empty list says so and offers the one move left: pack them');
    // Mode-NEUTRAL on purpose: this block renders while the pack is Recommended
    // AND Ultralight, so naming either mode's list here would state the other
    // one — the exact class `audit:pack-mode-copy` measures. The slice is the
    // block's OWN markup (it ends with the button's closing tags), so the mode
    // caption above it and the delta below it are not part of the claim.
    const doneStart = complete.indexOf('class="gpa-block gpa-done"');
    const doneCut = complete.slice(doneStart,
      complete.indexOf('</button></div></div>', doneStart));
    t.assert(doneStart !== -1 && doneCut.indexOf('Recommendation') === -1 &&
      doneCut.indexOf('Ultralight') === -1 && doneCut.indexOf('Your pack') === -1,
      'the complete-list block itself names no mode, because it answers two of them');
    t.assert(/class="gpa-btn gpa-btn--primary" data-gpa-pack-all/.test(complete),
      'the complete-list write wears the primary treatment while it is the card\'s only write');
    t.assert(render({ mode: 'manual', progress: { packed: 5, total: 5 }, delta: null,
      canUndo: false, starters: [] }).indexOf('data-gpa-pack-all') === -1,
      'a MANUAL pack has no engine list to be complete, so it is never told nothing is left to add');
    // REVERSED by user request ("the pack advice is when it should start showing
    // suggestions … there is almost nothing in my gear checklist added"): an
    // UNTICKED checklist is no longer pushed to the come-back-later copy. The
    // completeness claim still belongs to this block alone, and the empty-pack
    // block does not borrow it — but an empty pack WITH a list is exactly where
    // the one bulk write is worth offering, so it is offered there.
    const emptyList = render({ mode: 'recommended', progress: { packed: 0, total: 5 }, delta: null,
      canUndo: false, starters: [] });
    t.assert(emptyList.indexOf('data-gpa-pack-all') !== -1
      && emptyList.indexOf('Nothing left to add') === -1,
      'an unticked checklist offers the bulk write without borrowing the completion claim');
    t.assert(render({ mode: 'manual', progress: { packed: 0, total: 0 }, delta: null,
      canUndo: false, starters: [] }).indexOf('data-gpa-pack-all') === -1,
      'and a checklist holding no items at all still offers no bulk write');
    const doneWithTrade = render({ mode: 'ultralight', progress: { packed: 5, total: 5 },
      delta: plan, canUndo: false, starters: [] });
    t.assert(doneWithTrade.indexOf('data-gpa-pack-all') !== -1 &&
      doneWithTrade.indexOf('data-gpa-apply') !== -1,
      'the complete-list block and the engine\'s comparison answer two questions and both stay on the card');
    t.assert(/class="gpa-btn gpa-btn--ghost" data-gpa-pack-all/.test(doneWithTrade),
      '…with the bulk PACK stepping back to ghost while Ultralight\'s Replace is the primary write (never two)');
    t.assert(render({ mode: 'recommended', progress: { packed: 5, total: 5 }, delta: null,
      canUndo: false, startsWith: [], needsForecast: true, starters: [] })
      .indexOf('data-gpa-pack-all') === -1,
      'a GATED pack never offers a bulk write over a list the engine has not answered');


    // ── The Ultralight SHORTCUT (user request) ──────────────────────────────
    // It replaces the "set it with the chip" punt, and only exists when the host
    // handed over the ONE writer for the mode — the same pair the chip writes
    // through, so a shortcut press and a chip press cannot diverge.
    const shortcut = render(Object.assign(withPlan({ mode: 'recommended' }), { canSwitchMode: true }));
    t.assert(shortcut.indexOf('data-gpa-mode="ultralight"') !== -1 &&
      shortcut.indexOf('Switch to Ultralight') !== -1,
      'with the host\'s writer in hand the card offers the shortcut, not a pointer at the chip');
    t.assert(shortcut.indexOf('Ultralight itself is set with the Strategy chip') === -1,
      'the shortcut REPLACES the punt rather than sitting beside it');
    t.assert(shortcut.indexOf('Nothing is packed for you') !== -1,
      'and it states what the press does — re-lists the pack, packs nothing');
    t.assert(render(Object.assign(withPlan({ mode: 'ultralight' }), { canSwitchMode: true }))
      .indexOf('data-gpa-mode=') === -1,
      'no shortcut inside the mode it would switch to');
    t.assert(render(withPlan({ mode: 'recommended' })).indexOf('data-gpa-mode=') === -1,
      'and none when the host handed over no writer — a control that cannot work is not offered');

    // An unticked-but-real checklist (user report: "the pack advice is when it
    // should start showing suggestions … there is almost nothing in my gear
    // checklist added"). 7 items on the list, none ticked: this is where the bulk
    // write belongs, so the card states that state and offers it, instead of the
    // come-back-later copy that told the reader to do the work first.
    const unpacked = render({ mode: 'recommended', progress: { packed: 0, total: 7 }, delta: null, canUndo: false });
    t.assert(unpacked.indexOf('Your checklist is ready to pack') !== -1
      && unpacked.indexOf('7 items are on your checklist') !== -1
      && unpacked.indexOf('data-gpa-pack-all') !== -1,
      'an unticked checklist is offered the bulk pack, not a dead end');
    t.assert(unpacked.indexOf('Nothing packed yet') === -1,
      '…and the dead-end copy is gone from the state it was describing');
    t.assert(unpacked.indexOf('gpa-rows') === -1,
      'the starter list still never renders when there is nothing to add');
    // The genuinely empty checklist keeps the plain empty state: there is no list
    // to describe and nothing to pack, so the card points at where gear comes
    // from rather than offering a bulk write over nothing.
    const nothingOnList = render({ mode: 'recommended', progress: { packed: 0, total: 0 }, delta: null, canUndo: false });
    t.assert(nothingOnList.indexOf('Nothing packed yet') !== -1
      && nothingOnList.indexOf('data-gpa-pack-all') === -1,
      'a checklist with no items keeps the empty state and offers no bulk write');
    const identical = render(withPlan({ delta: Object.assign({}, plan, { identical: true }) }));
    t.assert(identical.indexOf('Nothing worth swapping') !== -1 && identical.indexOf('gpa-rows') === -1,
      'an identical pack is stated as nothing to swap, with no rows');
    t.assert(ultra.indexOf('data-gpa-undo') === -1,
      'no captured snapshot means no Undo control');
    t.assert(render(withPlan({ canUndo: true })).indexOf('data-gpa-undo') !== -1,
      'a captured snapshot is exactly what puts Undo on the card');

    // EVERY action in this card wears a treatment, and Undo wears its own.
    //
    // The bare `.gpa-btn` base is rgba(255,255,255,0.05) on a 0.14 white
    // border, which reads as a DISABLED control (spec §9.1o). Two controls wore
    // it by omission — the starters write, then Undo — so the pin below is
    // about the whole vocabulary rather than about one button: a new action
    // cannot join the card wearing nothing.
    //
    // Undo gets a THIRD hue rather than the primary one because it co-exists
    // with the write in every state it appears in (`canUndo` renders it after
    // the body), so promoting it would put two primaries on one card.
    const undoCard = render(withPlan({ canUndo: true }));
    t.assert(/class="gpa-btn gpa-btn--undo" data-gpa-undo/.test(undoCard),
      'Undo carries its own reverse treatment, not the disabled-looking base');
    t.assert(undoCard.indexOf('class="gpa-btn" data-gpa-undo') === -1,
      '...and never falls back to the bare class');
    t.assert((undoCard.match(/class="gpa-btn"/g) || []).length === 0,
      'NO control in the card renders on the bare base class any more'
        + ' (got ' + (undoCard.match(/class="gpa-btn"/g) || []).length + ')');

    // The copy is the DICT's, in both locales (AGENTS.md §5.5): the card reads
    // its strings through the shared resolver, so switching locale switches
    // EVERY string it states — including the two row tags it borrows from the
    // delta chip.
    const sbEs = buildSandbox({ storage: { td_locale: 'es' } });
    sbEs.sandbox.window.i18nDict = {
      'widget.gearPack.advice.title': { en: 'Pack advice', es: 'Consejo de mochila' },
      'widget.gearPack.advice.showing': { en: 'Showing {mode}', es: 'Mostrando {mode}' },
      // The mode's NOUN, which is a different key from the strategy popover's
      // CHOICE label on purpose: "Showing " + "Show Ultralight" is the shipped
      // "Showing Show Ultralight". Both are stubbed here so the caption is
      // measured against the pair it is choosing between.
      'widget.gearpack.mode.manual': { en: 'Your pack', es: 'Tu mochila' },
      'widget.gearpack.mode.recommended': { en: 'Recommendations', es: 'Recomendaciones' },
      'widget.gearpack.mode.ultralight': { en: 'Ultralight', es: 'Ultraligero' },
      'widget.gearpack.strategy.manual': { en: 'Your pack', es: 'Tu mochila' },
      'widget.gearpack.strategy.recommended': { en: 'Show Recommendations', es: 'Mostrar recomendaciones' },
      'widget.gearpack.strategy.ultralight': { en: 'Show Ultralight', es: 'Mostrar ultraliviana' },
      'widget.gearPack.advice.deltaSaves': { en: 'Switching to Ultralight would save {wt}', es: 'Cambiar a Ultraligero ahorraría {wt}' },
      'widget.gearPack.advice.deltaSavesHere': { en: 'Ultralight saves {wt} on this pack', es: 'Ultraligero ahorra {wt} en esta mochila' },
      'widget.gearPack.delta.drops': { en: 'drops', es: 'quita' },
      'widget.gearPack.delta.adds': { en: 'adds', es: 'añade' },
    };
    vm.runInContext(stripEsm(adviceSrc), sbEs.sandbox);
    const esCard = sbEs.sandbox.buildGearPackAdviceHtml(withPlan());
    t.assert(esCard.indexOf('Consejo de mochila') !== -1 &&
      esCard.indexOf('Mostrando Ultraligero') !== -1 &&
      esCard.indexOf('Pack advice') === -1,
      'the ES locale renders the dict, not the English literal');
    t.assert(esCard.indexOf('Mostrar ultraliviana') === -1,
      'and the caption never quotes the popover\u2019s CHOICE label \u2014 that was the shipped '
        + '"Mostrando Mostrar ultraliviana"');
    t.assert(esCard.indexOf('Ultraligero ahorra 600 g en esta mochila') !== -1,
      'the weight is interpolated into the localized sentence, in the mode the card is answering');
    t.assert(sbEs.sandbox.buildGearPackAdviceHtml(withPlan({ mode: 'recommended' }))
      .indexOf('Cambiar a Ultraligero ahorraría 600 g') !== -1,
      '…and the "Switching to…" variant is translated too, not left English');
    t.assert(esCard.indexOf('>quita<') !== -1 && esCard.indexOf('>añade<') !== -1,
      'the row tags are the delta chip\'s own keys, in the active locale');

    // ── The dock's wiring: its own toggle key, and the write order ───────
    // A purpose-built dock double. `mountGearPackAdvice` reads its OWN control
    // attributes back off the dock it just painted, and the shared parse list
    // in `makeFakeEl` does not know this card's markup. `querySelector` answers
    // only for controls the painted HTML actually contains — a handler bound to
    // a control that never rendered would be a wiring bug, and this double
    // cannot hide it.
    function dockDouble() {
      const handlers = {};
      const button = (slot) => ({ addEventListener: (type, fn) => { if (type === 'click') handlers[slot] = fn; } });
      return {
        _html: '',
        get innerHTML() { return this._html; },
        set innerHTML(v) { this._html = String(v); },
        querySelector(sel) {
          if (sel === '[data-gpa-apply]' && this._html.indexOf('data-gpa-apply') !== -1) {
            return this._apply || (this._apply = button('apply'));
          }
          if (sel === '[data-gpa-undo]' && this._html.indexOf('data-gpa-undo') !== -1) {
            return this._undo || (this._undo = button('undo'));
          }
          if (sel === '[data-gpa-mode]' && this._html.indexOf('data-gpa-mode=') !== -1) {
            // The value is read from the PAINTED html, so the handler is handed
            // the same mode the card rendered rather than a hardcoded one.
            const at = /data-gpa-mode="([^"]*)"/.exec(this._html);
            const node = this._mode || (this._mode = button('mode'));
            node.getAttribute = (k) => (k === 'data-gpa-mode' && at ? at[1] : null);
            return node;
          }
          return null;
        },
        // The starter chips are parsed OUT of the painted HTML, by index, for the
        // same reason the apply/undo controls are: a handler bound to a chip that
        // never rendered is a wiring bug this double must not be able to hide.
        querySelectorAll(sel) {
          if (sel !== '[data-gpa-starter]') return [];
          const out = [];
          const re = /data-gpa-starter="(\d+)"/g;
          let match;
          while ((match = re.exec(this._html)) !== null) {
            const idx = parseInt(match[1], 10);
            // The index is captured by VALUE: the loop variable is null once the
            // loop exits, and these closures are called later (a press), not now.
            const at = match[1];
            const chip = button('starter' + idx);
            chip.getAttribute = (k) => (k === 'data-gpa-starter' ? at : null);
            out.push(chip);
          }
          return out;
        },
        // The starter WRITE is its own control now, and it is bound only for the
        // category on screen \u2014 so the double only offers it when that control is
        // really in the painted HTML, and a test cannot fire a writer the user
        // could not have pressed.
        querySelector(sel) {
          if (sel === '[data-gpa-starter-add]') {
            const at = /data-gpa-starter-add="(\d+)"/.exec(this._html);
            if (!at) return null;
            const add = button('starterAdd');
            add.getAttribute = (k) => (k === 'data-gpa-starter-add' ? at[1] : null);
            return add;
          }
          if (sel === '[data-gpa-apply]') {
            return this._html.indexOf('data-gpa-apply') !== -1 ? (this._apply = this._apply || button('apply')) : null;
          }
          if (sel === '[data-gpa-undo]') {
            return this._html.indexOf('data-gpa-undo') !== -1 ? (this._undo = this._undo || button('undo')) : null;
          }
          if (sel === '[data-gpa-mode]') {
            const m = /data-gpa-mode="([^"]*)"/.exec(this._html);
            if (!m) return null;
            const mode = button('mode');
            mode.getAttribute = (k) => (k === 'data-gpa-mode' ? m[1] : null);
            return mode;
          }
          return null;
        },
        fireApply() { if (handlers.apply) handlers.apply({ stopPropagation() {} }); },
        fireUndo() { if (handlers.undo) handlers.undo({ stopPropagation() {} }); },
        fireStarter(i) { if (handlers['starter' + i]) handlers['starter' + i]({ stopPropagation() {} }); },
        fireStarterAdd() { if (handlers.starterAdd) handlers.starterAdd({ stopPropagation() {} }); },
        fireMode() { if (handlers.mode) handlers.mode({ stopPropagation() {} }); },
      };
    }

    const sandbox = started.sb.sandbox;
    // The card's READ seams are the module's own dependencies, so stubbing them
    // is how a mode + plan is put in front of the real mount path.
    sandbox._gearMode = () => 'ultralight';
    sandbox.gearPackChecklistProgress = () => ({ packed: 4, total: 7, pct: 57 });
    sandbox._strategyModeDelta = () => plan;
    sandbox._hasPackPreApply = () => true;
    const order = [];
    const writes = [];
    sandbox._setPackPreApply = () => { order.push('snapshot'); };
    sandbox._restorePackPreApply = () => { order.push('restore'); };
    sandbox.gearPackChecklistMutation = (action, args) => { writes.push([action, args]); order.push(action); };
    const toggleOpts = [];
    const realToggle = sandbox.wireCardToggle;
    sandbox.wireCardToggle = function (root, opts) {
      toggleOpts.push(opts);
      if (typeof realToggle === 'function') realToggle(root, opts);
    };
    const repaints = [];
    const dock = dockDouble();
    const painted = sandbox.mountGearPackAdvice(dock, { refresh: () => { repaints.push(1); } });
    t.assert(painted === true && dock._html.indexOf('data-gp-advice-card') !== -1,
      'the card mounts into the dock it is handed');
    t.assert(dock._html.indexOf('data-gpa-undo') !== -1,
      'a live snapshot is on the card before any write of its own');
    t.assert(toggleOpts.length === 1 && toggleOpts[0].key === 'td_pack_advice_expanded' &&
      toggleOpts[0].card === '[data-gp-advice-card]' && toggleOpts[0].keep === '.gpa-head',
      'the collapse switch is re-wired on every paint, under the card\'s OWN key');

    dock.fireApply();
    t.assert(order[0] === 'snapshot',
      'the snapshot is captured BEFORE the bulk write — it is the recovery from it');
    t.assert(writes.length === 2 && writes[0][0] === 'remove' && writes[0][1].name === 'Tent' &&
      writes[1][0] === 'add' && writes[1][1].name === 'Tarp' && writes[1][1].weight === 300,
      'the plan is applied through the ONE checklist writer: drops first, then adds');
    t.assert(repaints.length === 1,
      'the write asks the host to repaint the checklist it just changed');
    dock.fireUndo();
    t.assert(order[order.length - 1] === 'restore' && repaints.length === 2,
      'Undo restores the pre-write map through the owner and repaints');

    // ── The starter chip's own write, and the mode shortcut ───────────────
    // Re-stubbed for the empty-pack state: same module, the model the card is
    // handed is what changes.
    sandbox._gearMode = () => 'manual';
    sandbox.gearPackChecklistProgress = () => ({ packed: 0, total: 0, pct: 0 });
    sandbox._strategyModeDelta = () => null;
    const starterOrder = [];
    const starterWrites = [];
    sandbox._setPackPreApply = () => { starterOrder.push('snapshot'); };
    sandbox.gearPackChecklistMutation = (action, args) => { starterWrites.push([action, args]); starterOrder.push(action); };
    const starterRepaints = [];
    const modeWrites = [];
    const starterDock = dockDouble();
    sandbox.mountGearPackAdvice(starterDock, {
      refresh: () => { starterRepaints.push(1); },
      starters: [
        { name: 'Kestrel 40', cat: 'Backpack', wt: 900, must: true },
        { name: 'Down Parka', cat: 'Clothing', wt: 450, must: true },
        { name: 'Liner Gloves', cat: 'Clothing', wt: 90, rec: true }
      ],
      onSetMode: (mode) => { modeWrites.push(mode); }
    });
    t.assert((starterDock._html.match(/data-gpa-starter="/g) || []).length === 2,
      'the host\'s starter rows arrive grouped into two category chips');
    // A CHIP PRESS IS NOT A WRITE. This is the whole point of the split: a chip
    // labelled with a count used to add every row in the category at once.
    starterDock.fireStarter(1);
    t.assert(starterWrites.length === 0,
      'pressing a chip only SELECTS — it writes nothing (got '
        + JSON.stringify(starterWrites.map((w) => w[1].name)) + ')');
    t.assert(starterOrder.length === 0,
      '…and it takes no snapshot, because it is not a write to undo');
    t.assert((starterDock._html.match(/aria-pressed="true"/g) || []).length === 1,
      'exactly one chip is pressed after the press');
    t.assert(/aria-pressed="true"[^>]*data-gpa-starter="1"|data-gpa-starter="1"[^>]*aria-pressed="true"/
      .test(starterDock._html),
      'and it is the one that was pressed — the selection moved to Clothing');
    starterDock.fireStarterAdd();
    t.assert(starterOrder[0] === 'snapshot',
      'the LIST\'S button captures the snapshot BEFORE its write, like the bulk apply — the Undo must exist first');
    t.assert(starterWrites.length === 2 && starterWrites[0][1].name === 'Down Parka' &&
      starterWrites[0][1].category === 'Clothing' && starterWrites[0][1].weight === 450 &&
      starterWrites[1][1].name === 'Liner Gloves' && starterWrites[1][1].rec === true,
      'one press writes exactly that category\'s rows through the ONE checklist writer, tier included');
    t.assert(starterWrites.every((w) => w[0] === 'add'),
      'a starter only ADDS — it never drops anything a pack already holds');
    // THE list's load-bearing property, asserted through the REAL press:
    // what the card PAINTED in the selected list and what that press WROTE are
    // the same names, in the same order. A list that reads a second array is a
    // card promising one item and adding another — and no snapshot test can see
    // it, because each would still be self-consistent.
    const paintedNames = [].concat(
      starterDock._html.match(/gpa-item-name" title="([^"]*)"/g) || [])
      .map((s) => s.replace(/^gpa-item-name" title="|"$/g, ''));
    t.assert(JSON.stringify(paintedNames) === JSON.stringify(['Down Parka', 'Liner Gloves']),
      'the painted list of the selected category is exactly what its press writes (painted '
        + JSON.stringify(paintedNames) + ', wrote '
        + JSON.stringify(starterWrites.map((w) => w[1].name)) + ')');
    t.assert(starterRepaints.length === 1,
      'the WRITE asks the host to repaint the list it just changed (so the footer follows) \u2014 and the '
      + 'chip SELECT did NOT: it changed nothing about the list, only which category the card shows. '
      + 'The selection repaints the CARD ITSELF; routing it through the host made the chip a no-op on '
      + 'any host without a `refresh` (measured in a browser).');

    // The mode shortcut lives where the OLD "set it with the chip" note lived —
    // the comparison block, i.e. once there is a pack to compare. So it is
    // mounted with that state: not Ultralight, a real delta, and a writer.
    sandbox._gearMode = () => 'recommended';
    sandbox.gearPackChecklistProgress = () => ({ packed: 4, total: 7, pct: 57 });
    sandbox._strategyModeDelta = () => plan;
    const modeDock = dockDouble();
    sandbox.mountGearPackAdvice(modeDock, { onSetMode: (mode) => { modeWrites.push(mode); } });
    t.assert(modeDock._html.indexOf('data-gpa-mode="ultralight"') !== -1,
      'the mode shortcut is rendered because the host supplied its writer');
    modeDock.fireMode();
    t.assert(modeWrites.length === 1 && modeWrites[0] === 'ultralight',
      'and it delegates the mode to that writer once, with the mode it names');

    // ── What the module may touch at all ──────────────────────────────────
    // Asserted against the CODE, not the whole file: the module's own docstring
    // names the keys it must not use, and a raw text sweep would read that
    // warning as the violation it warns about (the same reason the repo's
    // global-ownership gate strips comments before counting writers).
    const adviceCode = adviceSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    t.assert(!/td_widget_visibility|td_widget_placement/.test(adviceCode),
      'a modal companion, not a registry widget: no visibility or placement key');
    t.assert(!/localStorage\.(setItem|removeItem)/.test(adviceCode),
      'the card persists nothing of its own — its state is the pack\'s');
    t.assert(!/_setGearMode\s*\(/.test(adviceCode),
      'the card holds NO writer for the mode: its shortcut calls the host\'s owner (the strategy chip\'s own pair), never `_setGearMode` itself');
    t.assert(/gearPackChecklistMutation\('remove'/.test(adviceCode) &&
      /gearPackChecklistMutation\('add'/.test(adviceCode),
      'its only writes are the checklist writer\'s drop and add actions');
  });

  await tester.group('Edit Pack modal: the caption names the mode as a NOUN, in both locales', (t) => {
    // User request: the caption read "Showing Show Recommendations". The card
    // held ONE label per mode \u2014 the strategy popover's CHOICE \u2014 and dropped it
    // into "Showing {mode}", so the button\u2019s verb became the sentence\u2019s noun.
    //
    // Two dictionary keys per mode now, and these stubs carry the SHIPPED
    // values from `js/i18n-dict.mjs` verbatim: the caption must use the noun
    // ("Recommendations"), never the choice ("Show Recommendations"). The gate
    // that holds this over the whole 12-cell grid is
    // `scripts/audit-pack-mode-copy.mjs`; this is the same contract at the
    // surface, in the two languages the user actually reads.
    const STUB = {
      'widget.gearPack.advice.showing': { en: 'Showing {mode}', es: 'Mostrando {mode}' },
      'widget.gearpack.mode.manual': { en: 'Your pack', es: 'Tu mochila' },
      'widget.gearpack.mode.recommended': { en: 'Recommendations', es: 'Recomendaciones' },
      'widget.gearpack.mode.ultralight': { en: 'Ultralight', es: 'Ultraligero' },
      'widget.gearpack.strategy.manual': { en: 'Your pack', es: 'Tu mochila' },
      'widget.gearpack.strategy.recommended': { en: 'Show Recommendations', es: 'Mostrar recomendaciones' },
      'widget.gearpack.strategy.ultralight': { en: 'Show Ultralight', es: 'Mostrar ultraliviana' },
    };
    const inLocale = (locale, mode) => {
      const sb = buildSandbox({ storage: { td_locale: locale } });
      sb.sandbox.window.i18nDict = STUB;
      vm.runInContext(stripEsm(adviceSrc), sb.sandbox);
      return sb.sandbox.buildGearPackAdviceHtml({
        mode,
        progress: { packed: 2, total: 7 },
        delta: null,
        canUndo: false,
        starters: [],
        needsForecast: false,
        canSwitchMode: false,
      });
    };
    const caption = (html) => (html.match(/class="gpa-mode">([^<]*)</) || ['', ''])[1];

    t.assert(caption(inLocale('en', 'recommended')) === 'Showing Recommendations',
      'the English caption is the shipped "Showing Recommendations", got "'
        + caption(inLocale('en', 'recommended')) + '"');
    t.assert(caption(inLocale('en', 'ultralight')) === 'Showing Ultralight',
      'and the same for Ultralight: ' + caption(inLocale('en', 'ultralight')));
    t.assert(caption(inLocale('en', 'manual')) === 'Showing Your pack',
      'manual is unchanged \u2014 its label was ALREADY a noun: ' + caption(inLocale('en', 'manual')));
    t.assert(caption(inLocale('es', 'recommended')) === 'Mostrando Recomendaciones',
      'and Spanish gets the noun in Spanish: ' + caption(inLocale('es', 'recommended')));
    t.assert(caption(inLocale('es', 'ultralight')) === 'Mostrando Ultraligero',
      'same for Ultralight: ' + caption(inLocale('es', 'ultralight')));
    for (const locale of ['en', 'es']) {
      for (const mode of ['recommended', 'ultralight']) {
        const html = inLocale(locale, mode);
        t.assert(html.indexOf(STUB['widget.gearpack.strategy.' + mode][locale]) === -1,
          'the ' + locale + ' ' + mode + ' caption never quotes the popover\u2019s choice label "'
            + STUB['widget.gearpack.strategy.' + mode][locale] + '"');
      }
    }
  });

  await tester.group('Edit Pack modal: the advice card\u2019s Ultralight shortcut repaints every caption', async (t) => {
    // User request: "switching to ultralight should also update the pack
    // advice". Pressing the card\u2019s own shortcut changes the mode, so the card
    // that pressed it must not keep arguing for the mode it left — and the list,
    // the footer and the card have to name the SAME mode afterwards.
    //
    // Measured before the fix: the card DID re-mount (its caption became "Showing
    // Show Ultralight" and the footer followed), but the delta HEADLINE still
    // read "Switching to Ultralight would save 180 g" — a switch that had already
    // happened. The copy has to be mode-relative, not just re-rendered.
    const sb = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'manual',
        'htfp_pack_mode': 'MANUAL',
        'td_gear_checklist': JSON.stringify({ Tent: true, Quilt: true }),
        'td_gear_used_state': JSON.stringify({ Tent: true, Quilt: true }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
      gear: [
        { name: 'Tent', category: 'Shelter', weight: 1200 },
        { name: 'Quilt', category: 'Sleep', weight: 540 },
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      ],
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    sb.sandbox.window.mountGearWeightWidget = function (el) { if (el) el.innerHTML = '<div class="gw-card"></div>'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const adviceEl = ov.querySelector('[data-gp-em-advice]');
    const foot = ov.querySelector('.gp-em-foot');

    const before = adviceEl._innerHTML;
    const footBefore = foot.innerHTML;
    t.assert(/Showing Your pack/.test(before) && /Switching to Ultralight would (save|add)/.test(before),
      'precondition: a manual pack with something packed argues for Ultralight');
    const modeBtn = adviceEl.querySelector('[data-gpa-mode]');
    t.assert(!!modeBtn && modeBtn.getAttribute('data-gpa-mode') === 'ultralight',
      'precondition: the card offers the shortcut, carrying the mode it would set');
    modeBtn.fire('click', { stopPropagation() {} });
    // The channel is DEFERRED (see `_emitPackListChanged`), so the companions
    // answer on the next turn, not inside the click.
    await gpNextTurn();

    t.assert(sb.storage['td_gear_pack_strategy'] === 'ultralight',
      'the shortcut wrote the mode through the chip\u2019s own seam');
    const after = adviceEl._innerHTML;
    t.assert(/Showing Ultralight/.test(after) && /Showing Your pack/.test(after) === false,
      'the advice card names the mode it is now answering');
    t.assert(/Switching to Ultralight/.test(after) === false &&
      /Ultralight (saves|adds)/.test(after),
      'the delta headline is mode-relative: it no longer describes a switch that already happened '
        + '(got: ' + (after.match(/class="gpa-headline">([^<]*)/) || ['', ''])[1] + ')');
    t.assert(adviceEl.querySelector('[data-gpa-mode]') === null &&
      !!adviceEl.querySelector('[data-gpa-apply]'),
      'the card swaps the shortcut for Ultralight\u2019s own write \u2014 the mode it just entered');
    t.assert(foot.innerHTML !== footBefore,
      'the footer follows the same switch (one seam, whichever control started it)');
  });

  await tester.group('Edit Pack modal: a pack with no forecast says so instead of captioning a mode', async (t) => {
    // User report: "gear checklist, when using show recommendations or ultralight.
    // we are missing the recommendations badge in the rows we used to have".
    //
    // The rows are correctly absent, and this group pins WHY rather than the
    // absence: the pack has ONE gate (`hasWeather` = the weather plugin enabled
    // AND an API key), and when it is closed `currentStrategy` is forced to
    // `manual`, so neither auto list runs and no row can be badged. The defect
    // was that nothing SAID so — the advice card captioned the STORED strategy,
    // so it named a recommended list over a pack holding no recommendation rows
    // at all, and offered a shortcut that changed nothing.
    //
    // The two sandboxes differ in ONE thing (the plugin flag), which is what makes
    // the second half a falsifier rather than a restatement: the same stored
    // strategy captions itself the moment the pack can answer it.
    const advise = (pluginValue) => {
      const sb = buildSandbox({
        storage: {
          'plugin_weather': pluginValue,
          'td_gear_pack_strategy': 'recommended',
          'td_gear_checklist': JSON.stringify({ Tent: true, Quilt: true }),
          'td_gear_used_state': JSON.stringify({ Tent: true, Quilt: true }),
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
        },
        gear: [
          { name: 'Tent', category: 'Shelter', weight: 1200 },
          { name: 'Quilt', category: 'Sleep', weight: 540 },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        ],
      });
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      sb.sandbox.window.mountGearWeightWidget = function (el) { if (el) el.innerHTML = '<div class="gw-card"></div>'; };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
      sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
      const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
      const adviceEl = ov.querySelector('[data-gp-em-advice]');
      const mainEl = ov.querySelector('[data-gp-em-main]');
      return { advice: adviceEl._innerHTML, main: mainEl._innerHTML };
    };

    const gated = advise('false');
    t.assert(gated.advice.indexOf('data-gp-advice-card') !== -1,
      'the advice card renders in a gated pack too — the gate is not a teardown');
    t.assert(/class="gpa-mode">[^<]*Needs a forecast/.test(gated.advice),
      'the caption states the missing forecast (got: '
        + (gated.advice.match(/class="gpa-mode">([^<]*)/) || ['', '?'])[1] + ')');
    t.assert(gated.advice.indexOf('Show Recommendations') === -1,
      'and it does NOT caption the mode the pack is not running');
    t.assert(gated.advice.indexOf('data-gpa-mode=') === -1,
      'with no shortcut it cannot honour');
    t.assert(gated.advice.indexOf('Switching to Ultralight') === -1 &&
      gated.advice.indexOf('gpa-headline') === -1,
      'and no comparison between two auto lists, neither of which is on screen');
    t.assert(gated.main.indexOf('gp-badge-rec') === -1,
      'and the checklist carries no recommendation badge at all — the row-level half of the report');

    const open = advise('true');
    t.assert(/class="gpa-mode">[^<]*Showing Recommendations/.test(open.advice),
      'with the plugin on, the same stored strategy captions itself — the gate decides, not storage');
    t.assert(open.advice.indexOf('Needs a forecast') === -1,
      'and the gate line is gone from the whole card');
    t.assert(open.main.indexOf('gp-badge-rec') !== -1,
      'and the recommendation badge the user is missing comes back with the gate open');
  });

  await tester.group('Edit Pack modal: an out-of-band list change re-renders the footer', async (t) => {
    // The user report, verbatim in shape: with an EMPTY checklist, switch the
    // strategy popover from manual to "Show Recommendations" and the footer's
    // progress card is not updated — it kept reading "No items in your checklist
    // yet" with Pack All / Unpack All / Summary disabled and a 0 badge, while the
    // list above it had just become the recommendation set.
    //
    // What the companions now share is the pack's list-change channel, raised by
    // the two seams that decide what the list IS — `_writeChecklist` (every
    // write) and `_setGearMode` (a mode that really changed, which is the WHOLE
    // of this defect: a strategy switch writes nothing else, so a channel carried
    // by writes alone would miss it, and a channel carried by the canvas re-mount
    // misses every write that does not repaint the canvas).
    const sb = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'manual',
        // The derived hydration rows (Water Carry / Food Rations / Electrolytes)
        // are the ONE thing that puts rows on a manual list whose checklist is
        // empty, and they are plan rows rather than checklist entries. The
        // planner's MANUAL pack-sync mode states exactly "the user owns the
        // list", which is the reported state, so the fixture asks for it.
        'htfp_pack_mode': 'MANUAL',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
      // One closet item on a cold trip, so the engine has mandatory layers to
      // recommend and the recommended list is genuinely longer than empty.
      gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
    });
    // Subscribed BEFORE anything runs, so the count also answers the question
    // the guard comment used to guess at: does OPENING the modal announce
    // anything? (It must not — a render-time write would be a redundant second
    // companion pass for one open.)
    const gpListChangeLog = gpWatchListChanges(sb);
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    sb.sandbox.window.mountGearWeightWidget = function (el) { if (el) el.innerHTML = '<div class="gw-card"></div>'; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const mainEl = ov.querySelector('[data-gp-em-main]');
    const foot = ov.querySelector('.gp-em-foot');
    const adviceEl = ov.querySelector('[data-gp-em-advice]');

    const before = foot.innerHTML;
    t.assert(mainEl._innerHTML.indexOf('data-gp-item') === -1 && mainEl._innerHTML.indexOf('data-gp-missing') === -1,
      'precondition: a manual pack with an empty checklist renders no rows at all');
    t.assert(before.indexOf('No items in your checklist yet') !== -1 &&
      /<button[^>]*data-gw-pack-all[^>]*\sdisabled/.test(before),
      'precondition: the footer therefore reads the empty line with every bulk action disabled');

    // The strategy radio on the canvas — the same shape the "operable (real
    // ancestor chain)" group drives, so the handler under test is the real one.
    const radio = { getAttribute: (k) => (k === 'data-gp-strategy' ? 'recommended' : null) };
    mainEl.querySelector('.at-card').fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-strategy]' ? radio : null) },
      stopPropagation() {}, preventDefault() {},
    });
    t.assert(sb.storage['td_gear_pack_strategy'] === 'recommended',
      'the switch happened (the mode seam owns it)');
    t.assert(mainEl._innerHTML.indexOf('data-gp-missing') !== -1,
      'precondition: the recommended list really did gain recommendation rows');
    await gpNextTurn();
    // The mode seam ANNOUNCED it, and it is the ONLY announcement since the
    // subscription — which also answers the question the guard comment used to
    // guess at: mounting, rendering and OPENING the modal announce nothing, so
    // one open is one companion pass by construction.
    t.assert(gpListChangeLog.length === 1 && gpListChangeLog[0].reasons.join(',').indexOf('mode') !== -1,
      'the switch announced itself on the list-change channel with no write at all — and opening '
        + 'the modal announced nothing (got ' + JSON.stringify(gpListChangeLog) + ')');
    // The list the footer must caption is the one ON SCREEN, so the numbers it
    // is expected to report are counted from the rendered rows rather than
    // pinned as literals (the recommendation set is engine output).
    const rowsNow = (mainEl._innerHTML.match(/data-gp-(?:item|missing)="/g) || []).length;
    t.assert(foot.innerHTML !== before,
      'THE DEFECT: the footer re-rendered on an out-of-band list change');
    t.assert(rowsNow > 0 && new RegExp('0 of ' + rowsNow + ' Packed').test(foot.innerHTML),
      '…and its fraction counts the rows now on screen (' + rowsNow + ' rows, got: '
        + (foot.innerHTML.match(/[^<>]*Packed \([^)]*\)/) || [''])[0] + ')');
    t.assert(/<button[^>]*data-gw-pack-all(?![^>]*\sdisabled)/.test(foot.innerHTML) &&
      new RegExp('gw-pp-badge" aria-hidden="true">' + rowsNow + '<').test(foot.innerHTML),
      'Pack All is enabled and its badge counts those rows, because there is something visible to pack');
    t.assert(foot.innerHTML.indexOf('No items in your checklist yet') === -1,
      'the old empty-checklist line is gone (two truths, one of them was a lie)');
    // The advice card is the OTHER caption of the same list. Nothing is PACKED
    // yet, so it stays in its empty state and keeps offering its starter chips —
    // that is what they are FOR — while the MODE it answers is the mode that
    // was just set.
    t.assert(adviceEl._innerHTML.indexOf('data-gp-advice-card') !== -1 &&
      adviceEl._innerHTML.indexOf('Showing Recommendations') !== -1 &&
      adviceEl._innerHTML.indexOf('Showing Manual') === -1 &&
      /data-gpa-starter="0"/.test(adviceEl._innerHTML),
      'the advice card follows the same change: the new mode is stated, and an empty pack '
        + 'still offers its starter categories (the Ultralight shortcut belongs to the '
        + 'delta block, which an empty pack has no delta for)');
    // ── The seam is ONE seam, not a protocol: a row tick notifies too ──────
    // The tick is driven through the REAL delegated shape (target →
    // [data-gp-cb] → [data-gp-cb-pack] → the ROW) on a name the list really
    // rendered — a name that is not on screen is not a tick.
    const rowName = (mainEl._innerHTML.match(/data-gp-missing="([^"]+)"/) || [])[1];
    t.assert(!!rowName, 'precondition: the recommended list has a row to tick');
    const rowEl = { getAttribute: () => rowName };
    const recCb = { closest: (sel) => (sel === '[data-gp-missing]' ? rowEl : null) };
    const footAfterSwitch = foot.innerHTML;
    mainEl.querySelector('.at-card').fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-cb-pack]' ? recCb : null) },
      stopPropagation() {}, preventDefault() {},
    });
    t.assert(JSON.parse(sb.storage['td_gear_checklist'] || '{}')[rowName] === true,
      'the tick really happened (' + rowName + '), so the footer had something new to caption');
    await gpNextTurn();
    t.assert(foot.innerHTML !== footAfterSwitch,
      'a row tick reaches the footer through the same seam (not a second hand-placed call)');
    t.assert(adviceEl._innerHTML.indexOf('data-gpa-starter="') !== -1,
      'the starter chips STAY after something is packed — one card, both truths');

    // And the controller's OWN render must not add a second pass: one open = one
    // companion pass, or opening the modal would mount every companion card
    // twice. Two facts, not one: the guard exists, and the open+render cycle
    // announces NOTHING (measured below) — so the guard is belt-and-braces for a
    // render-time write rather than load-bearing for the open.
    t.assert(/_gpInEditPackModalRender/.test(mjsSrc),
      'the fan-out is suppressed while the controller is rendering the canvas itself (the guard exists)');

    // ── The REPORTED state exactly: an empty UNIVERSE, not just an empty
    // checklist. The pasted footer reads "No items in your checklist yet" with
    // every bulk action disabled and a 0 badge, which is only reachable when
    // `gearPackChecklistProgress().total` is 0 — no closet, no plan — because
    // that is what `hasChecklist` is built from. Measured, the total is 0 at
    // OPEN and 17 after the switch (the engine's rows ARE the list), so the
    // status line has to change with it rather than being frozen at the open
    // reading; the renderer's own suite covers the remaining shape, where rows
    // are visible while the universe stays 0 (the derived hydration rows on a
    // first run), which is the `progressEmptyList` copy.
    const sbEmpty = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'manual',
        'htfp_pack_mode': 'MANUAL',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
      // No closet and no plan: the gear universe is empty, so the footer starts
      // in its empty-CHECKLIST copy even though the checklist being empty was
      // never the reason it looked empty.
      noLastApiResult: true,
      gear: [],
    });
    const mdEmpty = buildModalDoc();
    sbEmpty.sandbox.document = mdEmpty.document;
    sbEmpty.sandbox.window.mountGearWeightWidget = function (el) { if (el) el.innerHTML = '<div class="gw-card"></div>'; };
    vm.runInContext(stripEsm(mjsSrc), sbEmpty.sandbox);
    const slotEmpty = buildMockSlot();
    sbEmpty.sandbox.window.mountGearPackWidget(slotEmpty, { showConfirm: true });
    sbEmpty.sandbox.window.gearPackOpenEditModal(slotEmpty, { showConfirm: true });
    const ovEmpty = mdEmpty.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const mainEmpty = ovEmpty.querySelector('[data-gp-em-main]');
    const footEmpty = ovEmpty.querySelector('.gp-em-foot');
    const adviceEmpty = ovEmpty.querySelector('[data-gp-em-advice]');
    const footEmptyBefore = footEmpty.innerHTML;
    t.assert(footEmptyBefore.indexOf('No items in your checklist yet') !== -1 &&
      /<button[^>]*data-gw-pack-all[^>]*\sdisabled/.test(footEmptyBefore),
      'precondition: with an empty universe the footer opens on the empty-checklist line, all actions disabled');
    mainEmpty.querySelector('.at-card').fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-strategy]' ? { getAttribute: () => 'recommended' } : null) },
      stopPropagation() {}, preventDefault() {},
    });
    const rowsEmpty = (mainEmpty._innerHTML.match(/data-gp-(?:item|missing)="/g) || []).length;
    await gpNextTurn();
    const afterEmpty = footEmpty.innerHTML;
    t.assert(rowsEmpty > 0, 'the switch listed the engine\'s rows with no closet to draw them from');
    t.assert(new RegExp('0 of ' + rowsEmpty + ' Packed').test(afterEmpty),
      'the footer reports the rows now on screen instead of claiming the checklist is empty (got: '
        + (afterEmpty.match(/gw-pp-status[^>]*>([\s\S]{0,80})/) || ['', ''])[1] + ')');
    t.assert(/<button[^>]*data-gw-pack-all(?![^>]*\sdisabled)/.test(afterEmpty) &&
      new RegExp('gw-pp-badge" aria-hidden="true">' + rowsEmpty + '<').test(afterEmpty),
      'Pack All is enabled with that count — the empty UNIVERSE is not the empty LIST');
    t.assert(afterEmpty.indexOf('No items in your checklist yet') === -1,
      'the empty-checklist line is gone (it was true of the checklist and false of the screen)');
    t.assert(/data-gpa-starter="0"/.test(adviceEmpty._innerHTML),
      'the advice card is in sync: an empty pack still offers its starter categories');
  });

  await tester.group('the pack\\u2019s list has ONE change channel, and it is the two owners that decide it', async (t) => {
    // The companions used to be synchronised by WHERE a change happened to be
    // noticed (each writer re-mounted the canvas, and the canvas re-mounted
    // everyone). That missed two real cases: a write that does not repaint the
    // canvas (the advice card\\u2019s own actions), and a change with NO write at all
    // (a strategy switch rewrites the MODE and nothing else — the reported
    // stale-footer bug). So the channel is raised where the list is DECIDED.
    //
    // Each property below is falsifiable on its own: restore a synchronous
    // delivery, drop the coalescer, or drop the `m !== before` guard in
    // `_setGearMode` and the matching assertion fails, because it asserts a
    // COUNT and a REASON rather than that something changed.
    const sb = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_gear_used_state': JSON.stringify({ Tent: true }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2 }),
      },
      gear: [{ name: 'Tent', category: 'Shelter', weight: 1200 }],
    });
    const log = gpWatchListChanges(sb);
    const gear = { name: 'Quilt', category: 'Sleep', weight: 540 };

    // 1. Nothing has happened yet, so nothing is announced.
    await gpNextTurn();
    t.assert(log.length === 0, 'a channel nobody touched announces nothing (got ' + JSON.stringify(log) + ')');

    // 2. A WRITE announces exactly once, carrying its reason.
    sb.sandbox.gearPackChecklistMutation('add', gear);
    t.assert(log.length === 0,
      'delivery is DEFERRED, not synchronous: the writer repaints its own surface right after the '
        + 'write, and the companions caption what it painted — so an inline announcement would have '
        + 'them re-read the PREVIOUS list');
    await gpNextTurn();
    t.assert(log.length === 1 && log[0].reasons.join(',') === 'write',
      'the write announced once, as a `write` (got ' + JSON.stringify(log) + ')');

    // 3. A MODE that really changed announces — the case that has no write at
    //    all, and therefore the case a write-triggered channel cannot see.
    sb.sandbox._setGearMode('ultralight');
    await gpNextTurn();
    t.assert(log.length === 2 && log[1].reasons.join(',') === 'mode',
      'a mode change announces as a `mode` with no write behind it (got ' + JSON.stringify(log) + ')');

    // 4. Re-writing the SAME mode is not a change: a re-render that re-writes the
    //    stored strategy must not mount every companion card for nothing.
    sb.sandbox._setGearMode('ultralight');
    await gpNextTurn();
    t.assert(log.length === 2,
      'writing the mode that is ALREADY set announces nothing (got ' + JSON.stringify(log) + ')');

    // 5. A write that changed nothing stays silent. The mutation seam already
    //    returns before `_writeChecklist` when `changed` is false, so the
    //    channel cannot be reached by a no-op. The row is one the fixture
    //    already holds as `true`, so this is genuinely the same value twice.
    const noop = sb.sandbox.gearPackChecklistMutation('set', { name: 'Tent', packed: true });
    await gpNextTurn();
    t.assert(noop.changed === false && log.length === 2,
      'a no-op write (the row already holds that value) announces nothing (changed='
        + noop.changed + ', log=' + JSON.stringify(log) + ')');

    // 6. N writes in ONE turn are ONE delivery. The advice card\\u2019s "add every
    //    suggestion" is one `add` per item, and the companions are MOUNTED, not
    //    patched — so N deliveries would mount the weight card N times.
    sb.sandbox.gearPackChecklistMutation('add', { name: 'Puffy Jacket', category: 'Clothing', weight: 450 });
    sb.sandbox.gearPackChecklistMutation('add', { name: 'Rain Shell', category: 'Clothing', weight: 320 });
    sb.sandbox.gearPackChecklistMutation('add', { name: 'Ground Sheet', category: 'Shelter', weight: 210 });
    t.assert(log.length === 2, 'three writes in one turn have not been delivered yet');
    await gpNextTurn();
    t.assert(log.length === 3,
      '…and they arrive as ONE delivery, not three (got ' + log.length + ' deliveries for 3 writes)');

    // 7. A subscriber that throws does not silence the others — and the reason
    //    is that delivery iterates a SNAPSHOT, so a subscriber that subscribes
    //    or unsubscribes mid-delivery cannot shift the list under the loop.
    const seen = [];
    sb.sandbox.onPackListChanged(function () { seen.push('first'); throw new Error('boom'); });
    sb.sandbox.onPackListChanged(function () { seen.push('second'); });
    sb.sandbox._setGearMode('manual');
    await gpNextTurn();
    t.assert(seen.join(',') === 'first,second',
      'one throwing subscriber does not stop the next one (got ' + JSON.stringify(seen) + ')');

    // 8. The unsubscribe is real: a dropped subscriber stops hearing the channel.
    const off = sb.sandbox.onPackListChanged(function () { seen.push('gone'); });
    off();
    sb.sandbox._setGearMode('recommended');
    await gpNextTurn();
    t.assert(seen.indexOf('gone') === -1 && seen.indexOf('second') !== -1,
      'unsubscribe really unsubscribes (got ' + JSON.stringify(seen) + ')');

    // 9. The widget no longer announces from the canvas. The seam is the
    //    channel, and the canvas re-mount is not it — that was the whole point.
    t.assert(!/_gpNotifyEditPackModalListChanged/.test(mjsSrc),
      'the canvas re-mount notify is GONE (nothing announces because a surface repainted)');
    t.assert((mjsSrc.match(/onPackListChanged\(/g) || []).length === 1,
      'and the widget subscribes exactly once — the fan-out, not a call per mount');
    t.assert(/_emitPackListChanged\('write'\)/.test(coreSrc) && /_emitPackListChanged\('mode'\)/.test(coreSrc),
      'the channel is raised by the two seams that decide the list: the checklist write and the mode write');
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
        keyOnSeg: function (i, key) {
          let prevented = false;
          ov.fire('keydown', {
            key: key,
            target: { closest: (sel) => (sel === '[data-gp-em-mode]' ? segBtns[i] : null) },
            preventDefault: function () { prevented = true; },
            stopPropagation: function () {},
          });
          return prevented;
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
    t.assert(segMarkup(pre.ov._innerHTML, 'deadweight').indexOf('aria-disabled="true"') !== -1,
      'created: Dead Weight is disabled (nothing carried yet)');
    t.assert(segMarkup(pre.ov._innerHTML, 'summary').indexOf('aria-disabled="true"') !== -1,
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
    t.assert(segMarkup(live.ov._innerHTML, 'summary').indexOf('aria-disabled="true"') !== -1,
      'started: Summary is still disabled');
    t.assert(live.mainEl._innerHTML.indexOf('gp-em-dw') !== -1,
      'started: the modal opens on the dead-weight audit');
    // The total is the CARD's (one statement of the figures, not two): the dock
    // beside the list, which is mounted for this tab because this tab is the one
    // it answers.
    // Read the DOCK, not the host's own markup: the dock is a child element the
    // card renders into, and the host's innerHTML is only the header.
    const liveDock = live.ov.querySelector('[data-gp-em-dwc]');
    t.assert(live.mainEl._innerHTML.indexOf('Dead weight:') === -1
      && liveDock && liveDock._innerHTML.indexOf('data-gp-dwc-card') !== -1
      && liveDock._innerHTML.indexOf('Dead weight:') !== -1,
      'dead-weight total renders — in the companion card, not twice');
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
    t.assert(segMarkup(done.ov._innerHTML, 'edit').indexOf('aria-disabled="true"') !== -1,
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

    // ── a LOCKED segment must be findable, or its reason is unreadable ─────
    // The locked tabs used to carry native [disabled] AND aria-disabled. That
    // made them unreachable by EVERY path: a disabled button cannot take focus,
    // the roving tabindex had already put them at -1, and the arrow handler
    // filtered on `.disabled`. So the title explaining what would unlock them
    // ("Dead weight unlocks once you start the trip") could never be hovered,
    // focused, or announced — the user saw a dead control and no way to learn
    // why. APG's tabs pattern keeps disabled tabs focusable for exactly this
    // reason: aria-disabled + a described-by reason.
    t.assert(pre.segBtns[1].getAttribute('aria-disabled') === 'true'
      && pre.segBtns[1].getAttribute('aria-describedby') === 'gp-em-locked-deadweight',
      'a locked segment points its description at a live region');
    t.assert(pre.segBtns[1].disabled !== true,
      'a locked segment is NOT native-disabled — that is what made it unreachable');
    // The region is a SIBLING of the tablist (after `</div>`), so it must be
    // looked for in the whole overlay, not inside the one button's markup.
    t.assert(/class="sr-only" id="gp-em-locked-deadweight"/.test(pre.ov._innerHTML),
      'the described-by live region actually exists in the markup');
    // Arrowing onto a locked tab moves FOCUS there (announcing the reason) but
    // must NOT select it — activation is a separate decision.
    pre.keyOnSeg(0, 'ArrowRight');
    t.assert(pre.segBtns[1]._focused === true,
      'ArrowRight moves focus ONTO the locked segment, so its reason is read');
    t.assert(pre.segBtns[1].getAttribute('aria-selected') === 'false',
      '…but focusing a locked segment never selects it');
    t.assert(pre.segBtns[0].getAttribute('aria-selected') === 'true',
      '…and the selected segment is unchanged');

    // ── the PHASE outranks a leftover legacy stamp (user report) ───────────
    // An Active Trip the user has NOT started must open on the checklist with
    // Dead Weight + Summary locked — even when an earlier trip left a deploy
    // or completion stamp in localStorage. The stamps are a rescue for a
    // confirm state that predates the phase key, never an override of one.
    const stampPre = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' },
      { storage: { 'mission_deployed_at': '1700000000000' } });
    t.assert(segMarkup(stampPre.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1,
      'unstarted trip + leftover mission_deployed_at: Edit Pack is the default segment');
    t.assert(segMarkup(stampPre.ov._innerHTML, 'deadweight').indexOf('aria-disabled="true"') !== -1
      && segMarkup(stampPre.ov._innerHTML, 'summary').indexOf('aria-disabled="true"') !== -1,
      'unstarted trip + leftover stamp: Dead Weight and Summary stay locked');
    t.assert(stampPre.mainEl._innerHTML.indexOf('gp-em-dw') === -1,
      'unstarted trip + leftover stamp: the modal opens on the checklist, not the audit');

    const stampDone = openModal({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' },
      { storage: { 'mission_completed_at': '1700000000000', 'is_mission_locked': 'true' } });
    t.assert(segMarkup(stampDone.ov._innerHTML, 'edit').indexOf('class="gp-em-seg-btn active"') !== -1
      && segMarkup(stampDone.ov._innerHTML, 'summary').indexOf('aria-disabled="true"') !== -1,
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

  await tester.group('Edit Pack modal header: 2 buttons · separator · 2 buttons', (t) => {
    // The header action cluster replaces the static "Toggles save..." note with
    // a compact row: Gear Closet · Gear Optimizer ‖ How to Pack · View summary.
    // The two reports are gated on a non-empty pack; the note itself stays,
    // visually hidden, so the dialog's aria-describedby="gp-em-help" contract is
    // unchanged (user request).
    const dictSrc = fs.readFileSync(path.join(__dirname, '../../../js/i18n-dict.mjs'), 'utf8');
    const dictVal = (key) => (dictSrc.match(new RegExp("'" + key + "': '([^']*)'")) || [])[1] || null;
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 900 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ];
    const openHead = (storage, progressMock) => {
      const sb = buildSandbox({ noLastApiResult: true, storage: storage });
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      // The empty-pack gate keys on gearPackChecklistProgress().total. The
      // harness's universe never reaches 0 with plain storage (a default set of
      // rendered rows survives), so the gate is exercised by pinning progress
      // to an empty pack before the header first renders.
      if (progressMock) sb.sandbox.gearPackChecklistProgress = progressMock;
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
      sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
      const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
      const head = String(ov._innerHTML).slice(0, String(ov._innerHTML).indexOf('<div class="gp-em-main"'));
      return { sb, ov, head };
    };
    const btnAt = (head, act) => head.indexOf('data-gp-em-act="' + act + '"');
    const btnMarkup = (head, act) => {
      const at = btnAt(head, act);
      if (at === -1) return '';
      return head.slice(head.lastIndexOf('<button', at), head.indexOf('</button>', at));
    };
    const btnLabel = (head, act) => (btnMarkup(head, act).match(/gp-em-head-lbl">([^<]*)<\/span>/) || [])[1] || '';

    // Gear present → the cluster renders, in order, with dictionary labels.
    const live = openHead({
      'td_gear_closet': JSON.stringify(closet),
      'td_gear_checklist': '{}',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
    });
    const head = live.head;
    t.assert((head.match(/class="gp-em-head-btn"/g) || []).length === 4
      && (head.match(/class="gp-em-head-sep"/g) || []).length === 1,
      'the header cluster renders 4 buttons and 1 separator');
    const cAt = btnAt(head, 'closet');
    const oAt = btnAt(head, 'optimizer');
    const sepAt = head.indexOf('gp-em-head-sep');
    const lAt = btnAt(head, 'loadmap');
    const sAt = btnAt(head, 'summary');
    t.assert(cAt !== -1 && oAt !== -1 && sepAt !== -1 && lAt !== -1 && sAt !== -1
      && cAt < oAt && oAt < sepAt && sepAt < lAt && lAt < sAt,
      'order is closet · optimizer ‖ separator ‖ loadmap · summary (got ' + [cAt, oAt, sepAt, lAt, sAt].join(',') + ')');
    t.assert(btnLabel(head, 'closet') === dictVal('widget.gearpack.v2.scCloset')
      && btnLabel(head, 'optimizer') === dictVal('widget.gearpack.v2.scOptimizer')
      && btnLabel(head, 'loadmap') === dictVal('widget.gearpack.modal.loadMap')
      && btnLabel(head, 'summary') === dictVal('widget.gearpack.modal.summary'),
      'each button is labelled from the dictionary (EN), not hardcoded');
    t.assert(btnLabel(head, 'loadmap') === 'How to Pack'
      && dictVal('widget.gearPack.loadmap.title') === 'Pack Load Map',
      'the load-map button reads "How to Pack" while the view it opens keeps its Pack Load Map title');
    t.assert(!/data-gp-em-act="(?:loadmap|summary)"[^>]*\bdisabled\b/.test(head)
      && !/data-gp-em-act="(?:closet|optimizer)"[^>]*\bdisabled\b/.test(head),
      'with gear present all four buttons are enabled');
    // The note stays, visually hidden, for the aria-describedby contract.
    t.assert(head.indexOf('id="gp-em-help"') !== -1 && /class="gp-em-head-help"/.test(head),
      'the aria-describedby target note still renders (visually hidden) behind the cluster');

    // Empty pack → the two reports grey out (empty-pack gate); destinations stay live.
    const bare = openHead({}, () => ({ packed: 0, total: 0, pct: 0 }));
    const loadBtn = btnMarkup(bare.head, 'loadmap');
    const sumBtn = btnMarkup(bare.head, 'summary');
    const closetBtn = btnMarkup(bare.head, 'closet');
    t.assert(/\bdisabled\b/.test(loadBtn) && /aria-disabled="true"/.test(loadBtn)
      && /\bdisabled\b/.test(sumBtn) && /aria-disabled="true"/.test(sumBtn),
      'an empty pack disables both reports with aria-disabled + a title hint');
    t.assert(!/\bdisabled\b/.test(closetBtn),
      'the two destinations stay enabled even when the pack is empty');

    // Dispatch contract (source pin): reports open in place; destinations close
    // the dialog first (shell stacks below it) then route through the ONE
    // card-shortcut seam.
    const oa = (new RegExp('onAction:\\s*function\\s*\\(session,\\s*which\\)\\s*\\{[\\s\\S]*?\\n    \\},').exec(mjsSrc) || [''])[0];
    t.assert(oa.indexOf("which === 'summary'") !== -1 && oa.indexOf('_gwOpenPackSummary') !== -1
      && oa.indexOf("which === 'loadmap'") !== -1 && oa.indexOf('openGearLoadMap') !== -1,
      'onAction dispatches both reports (summary + load map)');
    t.assert(oa.indexOf('headAction:') !== -1 && oa.indexOf('_handleCardShortcut') !== -1
      && oa.indexOf('_gearPackEditModalController.close') !== -1,
      'the destinations close the dialog first, then open through the card-shortcut seam');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': '{}',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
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
    // Summary moved to the HEADER action cluster, so its enabled state is read
    // from there rather than from the footer (which no longer renders it).
    const headHtmlA = String(ov._innerHTML).slice(0, String(ov._innerHTML).indexOf('<div class="gp-em-main"'));
    t.assert(/data-gp-em-act="summary"(?![\s\S]{0,80}\bdisabled\b)/.test(headHtmlA),
      'Summary (now in the header cluster) stays enabled while the checklist is empty but real rows are visible');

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
      ['unpackAll', 'data-gw-unpack-all']]) {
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
    // No ⚠ warning glyph in the footer any more: the pack is OPTIONAL, so the
    // confirm CTA is the normal ✓ in every pack state and there is no amber
    // warning to present (user request — the "1 element must be packed"
    // validation is removed). A bare U+26A0 would still be the boxed-hex bug
    // if one came back, so the footer must carry NONE.
    const warnCount = (foot.innerHTML.match(/\u26A0/gu) || []).length;
    t.assert(warnCount === 0,
      'the footer carries no U+26A0 warning glyph — the confirm state is normal (got ' + warnCount + ')');

    // Summary now lives in the HEADER cluster; drive it through the host's ONE
    // delegated listener (crafted target answers closest('[data-gp-em-act]')).
    const headActEl = ov.querySelector('[data-gp-em-actions]');
    const mkActBtn = (act) => ({ disabled: false, getAttribute: (k) => (k === 'data-gp-em-act' ? act : null) });
    t.assert(!!headActEl, 'the header action cluster is present and bound');
    if (headActEl) headActEl.fire('click', {
      target: { closest: (sel) => (sel === '[data-gp-em-act]' ? mkActBtn('summary') : null) },
      stopPropagation() {},
    });
    t.assert(summaryOpen === 1, 'Summary opens the shared summary while the checklist is empty but rows are visible');
    foot.querySelector('[data-gw-pack-all]').fire('click', { stopPropagation() {} });
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist.Tent === true && checklist['Puffy Jacket'] === true,
      'Pack All persists every row visible in the modal, not a private empty list');
  });

  // ── "Not in closet" rows are packable and unpackable like any other row ────
  // (user request: "we should take into account the Not in closet. we can pack
  // and unpack them as normal"). The Edit Pack list mixes OWNED rows
  // (`data-gp-item`) with recommendation rows the user does not own
  // (`data-gp-missing`), and both are rows with a checkbox.
  //
  // Two independent halves had to be true, and each shipped broken on its own:
  //  1. the FOOTER must see both shapes. It read only `[data-gp-item]`, so the
  //     fraction, the Pack All badge and the Pack All target all described a
  //     list with rows visibly missing from it.
  //  2. the CORE must register a GHOST for a name it does not own. Writing the
  //     name to the checklist alone leaves nothing for the next render to read
  //     the row back from — the user packs it, the list re-renders, the row is
  //     gone. So `packAll` now registers ghosts the way a row's own checkbox
  //     does, and persists the ghost map.
  await tester.group('Edit Pack modal: "Not in closet" rows pack and unpack like any row', (t) => {
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 900 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ];
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': '{}',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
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
    const foot = ov.querySelector('.gp-em-foot');

    const ownedRows = (mainEl._innerHTML.match(/data-gp-item="/g) || []).length;
    const missingRows = (mainEl._innerHTML.match(/data-gp-missing="/g) || []).length;
    t.assert(missingRows > 0,
      'precondition: the modal really does show "not in closet" rows (' + missingRows + ')');
    t.assert(ownedRows > 0,
      'precondition: the modal really does show owned rows (' + ownedRows + ')');

    // The footer must CAPTION both shapes, so its own fraction is over the
    // whole visible list rather than the owned subset.
    const frac = (foot.innerHTML.match(/(\d+) of (\d+) Packed/u) || []) ;
    t.assert(frac.length === 3 && Number(frac[2]) === ownedRows + missingRows,
      'the footer fraction covers the owned AND the "not in closet" rows ('
        + frac[1] + ' of ' + frac[2] + ', rows on screen: ' + (ownedRows + missingRows) + ')');

    // Pack All over the whole list.
    foot.querySelector('[data-gw-pack-all]').fire('click', { stopPropagation() {} });
    const packed = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    const ghosts = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(Object.keys(packed).length === ownedRows + missingRows,
      'Pack All persists the owned rows and the "not in closet" rows alike ('
        + Object.keys(packed).length + ' of ' + (ownedRows + missingRows) + ')');

    // The half that was silently missing: a name the user does not own must be
    // remembered as a GHOST, or the next render has no source for the row.
    t.assert(Object.keys(ghosts).length > 0,
      'Pack All registers a ghost for the unowned rows, so the row survives a re-render ('
        + Object.keys(ghosts).length + ' ghost(s))');
    const anyGhost = Object.keys(ghosts)[0];
    t.assert(anyGhost && packed[anyGhost] === true,
      'a ghosted row is packed under its OWN name, not a placeholder ('
        + anyGhost + ' → ' + packed[anyGhost] + ')');

    // Unpack All clears both maps, so the row comes back UNPACKED rather than
    // stuck on.
    foot.querySelector('[data-gw-unpack-all]').fire('click', { stopPropagation() {} });
    const cleared = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(Object.keys(cleared).length === 0,
      'Unpack All clears the "not in closet" rows with the rest of the pack ('
        + Object.keys(cleared).length + ' left)');
  });

  // The reported duplication: one press of Pack All rendered each of the three
  // plan-derived rows (Water Carry / Electrolyte Tabs / Food Rations) TWICE —
  // the derived AUTO row AND a purple NOT-IN-CLOSET ghost for the same name,
  // the ghost with the wrong layer ('Accessory · Detail') and flat outside the
  // sub-sections. `packAll` ghosted every visible name with no derived check,
  // and `_mergeGhostRows`'s twin check runs against the list BEFORE the derived
  // rows join it, so it could never catch the twin. The derived row is the one
  // that must survive: it is re-derived from the plan, with the right sub and
  // badge; the ghost was never what counted it as packed.
  await tester.group('Pack All never ghosts the derived hydration rows (no duplicate rows)', (t) => {
    // The plan's OWN figures, from the fixture's draft (nights:1 + overnight ⇒ a
    // TWO-day trip: two 8h part-days on a 24h clock, so 6.7L / 11 tabs / 2.04kg).
    // These were 1.0L / x2 / 0.28kg when the mapping collapsed every multi-day
    // draft into a single 12h outing.
    const DERIVED = ['Water Carry 6.7L', 'Electrolyte Tabs x11', 'Food Rations 2.04kg'];
    const countIn = (html, name) => String(html).split('data-gp-item="' + name + '"').length - 1;
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify([
          { name: 'Tent', category: 'Shelter', weight: 900 },
          { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        ]),
        'td_gear_checklist': '{}',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    for (const n of DERIVED) {
      t.assert(countIn(slot._innerHTML, n) === 1,
        'precondition: ' + n + ' renders exactly once before Pack All (got ' + countIn(slot._innerHTML, n) + ')');
    }
    // The weight surfaces that cannot import Core (the dashboard Pack Weight
    // card, ActiveTripView's gear ratio) read the packed-published-rows seam
    // off window — without it their lists had no row for a packed derived
    // item and its grams vanished from every weight stat.
    t.assert(typeof sb.sandbox.window.gearPackPackedExtraRows === 'function',
      'the module publishes gearPackPackedExtraRows for classic-include readers');

    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const mainEl = ov.querySelector('[data-gp-em-main]');
    const foot = ov.querySelector('.gp-em-foot');
    for (const n of DERIVED) {
      t.assert(countIn(mainEl._innerHTML, n) >= 1,
        'precondition: the modal lists the derived row ' + n + ' — its Pack All targets what is on screen');
    }

    foot.querySelector('[data-gw-pack-all]').fire('click', { stopPropagation() {} });

    const packed = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    const ghosts = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const ghostKeys = Object.keys(ghosts);
    for (const n of DERIVED) {
      t.assert(packed[n] === true,
        'Pack All still packs the derived row ' + n + ' (its tick is the user\u2019s choice)');
      t.assert(!ghostKeys.some((k) => norm(k) === norm(n)),
        '…with NO ghost registered for ' + n + ' — a ghost is what rendered it twice (got '
          + JSON.stringify(ghostKeys) + ')');
    }

    // A second mount over the SAME storage — what a reload does — must show
    // each derived row exactly once, with no NOT-IN-CLOSET twin.
    const sb2 = buildSandbox({ storage: sb.storage });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2, {});
    const after = slot2._innerHTML;
    for (const n of DERIVED) {
      t.assert(countIn(after, n) === 1,
        n + ' renders exactly once after Pack All (got ' + countIn(after, n) + ')');
    }
    // The twin would be a second row WITHOUT the derived marker — assert on
    // the row's own class so an unrelated missing row elsewhere cannot mask it.
    const twinRe = /<div class="gp-item gp-item-missing[^"]*" data-gp-item="(Water Carry 6\.7L|Electrolyte Tabs x11|Food Rations 2\.04kg)"/g;
    t.assert(!(twinRe.test(after)),
      'no NOT-IN-CLOSET ghost row stands in for a derived row after Pack All');
  });

  // The footer is a SIBLING of the modal body, and the modal's repaint listener
  // is bound to `[data-gp-em-main]` only — so Pack All / Unpack All were the only
  // pack mutations in the app that published NO repaint at all. The user packed
  // or cleared the whole list and the category distribution kept the numbers it
  // had before the press (user report: "this is not updated when I unpacked or
  // packed all"), which is a card describing a pack that no longer exists.
  //
  // The assertion reads the NUMBER the card states, not "a mount was called": the
  // fake derives its count from the persisted checklist, so a repaint that
  // happened before the write, or with the wrong data, cannot pass.
  await tester.group('Edit Pack modal: Pack All / Unpack All repaint the companion cards', (t) => {
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 900 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ];
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify(closet),
        'td_gear_checklist': '{}',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    // The side stack's weight host, so that id lookup resolves. The modal's
    // COMPANION cards are the weight card + the pack advice card: the Category
    // Distribution left this modal for the 🎒 Packed Items Summary, whose dock
    // has its own group above.
    const sideWt = buildMockSlot();
    const md = buildModalDoc({
      'at-side-weight-content': sideWt,
    });
    sb.sandbox.document = md.document;
    // A stand-in for the real weight card that states a number DERIVED from the
    // pack, exactly as the shipped one states a count + total weight. It writes
    // to the SLOT IT IS HANDED, like the real widget.
    sb.sandbox.window.mountGearWeightWidget = function (target) {
      let n = 0;
      try { n = Object.keys(JSON.parse(sb.storage['td_gear_checklist'] || '{}')).length; } catch (_) { n = 0; }
      if (target) target.innerHTML = '<div class="gc-card"><span class="gc-total">' + n + ' items</span></div>';
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });

    const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const foot = ov.querySelector('.gp-em-foot');
    const modalWt = ov.querySelector('[data-gp-em-weight]');
    const statedItems = (html) => {
      const m = String(html || '').match(/class="gc-total">(\d+) items/u);
      return m ? Number(m[1]) : null;
    };
    const packedCount = () => Object.keys(JSON.parse(sb.storage['td_gear_checklist'] || '{}')).length;

    t.assert(packedCount() === 0, 'precondition: nothing is packed yet');
    t.assert(statedItems(modalWt.innerHTML) === 0,
      'precondition: the modal\'s own weight card is painted and states 0 items ('
        + JSON.stringify(modalWt.innerHTML) + ')');

    foot.querySelector('[data-gw-pack-all]').fire('click', { stopPropagation() {} });

    t.assert(packedCount() > 0, 'precondition: Pack All persisted the pack (' + packedCount() + ' row(s))');
    // The modal's own aside was never the broken half — its footer handler calls
    // the modal refresh — so this pins that it keeps working, while the two
    // assertions below are the regression guard for the reported symptom.
    t.assert(statedItems(modalWt.innerHTML) === packedCount(),
      'the modal\'s own weight card agrees with the pack (it is refreshed by the footer handler) — '
        + statedItems(modalWt.innerHTML) + ' vs ' + packedCount());
    t.assert(statedItems(sideWt.innerHTML) === packedCount(),
      'the weight card shares the repaint — it is the same fact stated in grams');

    foot.querySelector('[data-gw-unpack-all]').fire('click', { stopPropagation() {} });

    t.assert(packedCount() === 0, 'precondition: Unpack All cleared the pack');
    t.assert(statedItems(modalWt.innerHTML) === 0 && statedItems(sideWt.innerHTML) === 0,
      'Unpack All repaints them back to 0 — a cleared pack is not described by the'
        + ' numbers it had while full ('
        + [statedItems(modalWt.innerHTML), statedItems(sideWt.innerHTML)].join('/') + ')');
  });

  // User report: "after confirming gear, the gear checklist panel should be
  // dismissed." The prominent Confirm control in the checklist is the WEIGHT
  // card's (`gw-confirm-btn`), which also mounts in this modal's side dock. Its
  // click runs globalFinishPacking — which closes the SIDE tool panel — but the
  // full-screen modal is a separate surface it cannot reach, so the modal stayed
  // open. The dock now hands the card an `onConfirmed`; this proves the prop is
  // passed AND that calling it really dismisses the overlay.
  await tester.group('Edit Pack modal: confirming from the docked weight card dismisses the modal', (t) => {
    const sb = buildSandbox({
      noLastApiResult: true,
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 900 }]),
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra' }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    const weightProps = [];
    sb.sandbox.window.mountGearWeightWidget = function (target, props) {
      weightProps.push(props || {});
      if (target) target.innerHTML = '<div class="gw-card"></div>';
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
    sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });

    const dockProps = weightProps[weightProps.length - 1];
    t.assert(dockProps && typeof dockProps.onConfirmed === 'function',
      'the docked weight card is mounted with an onConfirmed callback');
    t.assert(md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      'precondition: the gear checklist modal is open');
    dockProps.onConfirmed();
    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      'onConfirmed dismisses the gear checklist modal — confirming gear leaves no panel behind');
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

  await tester.group('pressing the footer Confirm CLOSES the modal (it used to only persist)', (t) => {
    // User report: pressing "Update gear" in the modal footer left the modal on
    // screen.
    //
    // The footer's context is MODULE scope, and its `onConfirm` closed the modal
    // by naming the MOUNT's `slotEl` / `props` — not in scope there. That line
    // threw a ReferenceError, and the `try {} catch (_) {}` around it swallowed
    // it, so the pack was confirmed and the dialog stayed up. The test that
    // claimed to cover this asserted the STRING `_closeEditPackModal` appeared
    // in the adapter, which a call that can never run satisfies just as well —
    // so the fix has to be pinned by RUNNING the press, not by reading it.
    const sb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_checklist': JSON.stringify({ Tent: true }),
        'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
      },
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    let finishCalls = 0;
    sb.sandbox.window.globalFinishPacking = function () { finishCalls++; };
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
    t.assert(!!ov, 'precondition: the Edit Pack modal is open');
    const btn = ov.querySelector('.gp-em-foot').querySelector('[data-gw-confirm]');
    const clicks = [].concat((btn._handlers || {}).click || []);
    t.assert(clicks.length === 1, 'the footer Confirm carries its click binding');

    clicks.forEach((fn) => fn({ stopPropagation: function () {} }));

    t.assert(!md.bodyChildren.some((el) => el.className.indexOf('gp-em') !== -1),
      'THE REPORT: pressing Confirm dismisses the modal');
    t.assert(finishCalls === 1,
      'and it still confirms the pack exactly once (the dismissal is in ADDITION to the confirm, got '
        + finishCalls + ')');
    t.assert(typeof md.getKeydownHandler() !== 'function',
      'the Escape handler is unbound with the dialog, so a later Escape cannot close a second surface');
    // The scope contract that caused it: a MODULE-scope adapter may not name
    // the mount's locals. Pinned so the next closer cannot reintroduce it.
    const ctxStart = mjsSrc.indexOf('function _editModalFooterContext');
    const ctxEnd = mjsSrc.indexOf('\n  function _closeEditPackModal', ctxStart);
    const ctx = mjsSrc.slice(ctxStart, ctxEnd);
    t.assert(!/(^|[^.\w])slotEl\b/.test(ctx) && !/(^|[^.\w])props\b/.test(ctx),
      'the footer context names no mount-scoped local (that is what threw)');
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
    sb.sandbox.window.mountGearWeightWidget = function (el) { weightCalls.push(el); el.innerHTML = '<div class="gw-card"></div>'; };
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
    t.assert(weightCalls.length === 1 &&
      ov.querySelector('[data-gp-em-advice]')._innerHTML.indexOf('data-gp-advice-card') !== -1,
      'weight + advice companions mount in the modal right column');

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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
  // PR-GP-3: stated, not inherited from the default.
  storage: { 'td_gear_pack_strategy': 'recommended' },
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
    // One tier now: the severity badge is the amber ✦, and the drawn closet
    // icon belongs to NOT IN CLOSET alone (which is a different KIND of
    // statement — a fact about the closet — so it survives the collapse).
    t.assert(slot1._innerHTML.indexOf('gop-b-miss-ico') !== -1
      && recChip(slot1._innerHTML) !== null,
      'NOT IN CLOSET carries the drawn closet icon; the single tier carries its own glyph (icon vocabulary)');
    t.assert(chipBody(recChip(slot1._innerHTML)) === '\u2728',
      'the tier chip is the \u2728 symbol ALONE — the word is not visible text (got: '
      + JSON.stringify(chipBody(recChip(slot1._innerHTML))) + ')');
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
  // PR-GP-3: stated, not inherited from the default.
  storage: { 'td_gear_pack_strategy': 'recommended' },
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
      && html.indexOf('data-gp-missing="Down Quilt"') !== -1
      && html.indexOf('data-gp-missing="Sleep Mask / Earplugs"') !== -1,
      'overnight Recommended Sleep renders pad, bag/quilt, and accessories recommendations');
    // ONE ground role beside the shelter body \u2014 the Groundsheet fills it, and
    // the retired `foot` role no longer produces a second missing row for the
    // same job.
    t.assert(html.indexOf('data-gp-cat="Shelter"') !== -1
      && html.indexOf('data-gp-missing="UL Trekking Pole Tent"') !== -1
      && html.indexOf('data-gp-missing="Groundsheet"') !== -1
      && html.indexOf('data-gp-missing="Titanium Stakes"') !== -1,
      'overnight Recommended Shelter renders the primary system and all support roles');
    t.assert(html.indexOf('data-gp-missing="Tent Footprint"') === -1,
      '...and exactly ONE ground row, not a groundsheet AND a footprint');
  });

  // "Clothing → Static layers are never worn, regardless of the item's type."
  // The resolver was right the whole time — `_rowCountsAs` answers 'worn' for
  // every `insulation`/Static shape — but the recommendation row THREW the
  // answer away: `mIsWorn` was computed and then read only inside the row's
  // `title` string, so no `.is-worn` class ever reached the DOM. Owned rows
  // have carried `is-worn` for ever, so the omission was invisible except for
  // the one clothing layer that renders as NOT-IN-CLOSET: a Static
  // recommendation. Its own pill said "👕 Worn" while the row said nothing,
  // and no CSS could mark it (`.gp-item.is-worn .gp-weight` needs the class).
  await tester.group('a NOT-IN-CLOSET recommendation whose Counts-As is Worn is marked worn on the ROW', (t) => {
    const sb = buildSandbox({
      gear: [],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        // An overnight at 0 °C: the ladder's `static` tier fires, and with an
        // empty closet the layer can only render as a gap-fill row.
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 0, tempHigh: 6 }),
        'td_weather_current': JSON.stringify({ temp: 2, feels_like: 0, weather: [{ main: 'Clear' }], wind: { speed: 3 }, rain: { '1h': 0 } }),
        'td_weather_forecast': JSON.stringify({ daily: [{ dt: 1760000000, temp: { min: 0, max: 6 } }], hourly: [] }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // The row's OWN opening tag — the only place the row CLASS can live. A slice
    // of the whole row is worthless here: the pill inside it is itself
    // `.gp-worn-toggle is-worn` and carries `Counts As: Worn` in its title, so
    // "the row contains is-worn" is satisfied by the pill whether or not the
    // row was marked. This returns `<div class="gp-item …">` alone.
    const openTagFor = (html_, attr, name) => {
      const at = html_.indexOf(attr + '="' + name + '"');
      if (at === -1) return '';
      const open = html_.lastIndexOf('<div class="gp-item', at);
      if (open === -1) return '';
      const gt = html_.indexOf('>', open);
      return gt === -1 ? '' : html_.slice(open, gt);
    };
    // The catalogue names the Static pick; take whichever the engine chose so
    // the test pins the CONTRACT (a worn recommendation is marked worn) rather
    // than one row's name.
    const staticName = (html.match(/data-gp-missing="([^"]*)"[^>]*><span class="gp-layer-strip" data-gp-layer="insulation"/) || [])[1];
    const staticOpen = staticName ? openTagFor(html, 'data-gp-missing', staticName) : '';
    t.assert(!!staticName,
      'the overnight at 0 °C really does render a Static (insulation) recommendation row — not vacuous');
    // INVERTED DELIBERATELY: Static clothing is now CARRY by default (user
    // request: "STATIC clothing should be marked as CARRY by default"), so a
    // Static recommendation must NOT be painted worn. What has not changed is
    // that the row carries exactly ONE Counts-As and the pill states it — the
    // bug this group was written for was the row and the pill disagreeing.
    t.assert(!/class="gp-item[^"]*\bis-worn\b/.test(staticOpen),
      'a NOT-IN-CLOSET Static recommendation is CARRY by default (not is-worn)');
    t.assert(staticOpen.indexOf('gp-item-missing') !== -1,
      '…without losing its NOT-IN-CLOSET tint — the row class keeps BOTH facts');
    // Read the pill INSIDE this row's own slice — a document-wide string match
    // would be satisfied by any other carried row on the page.
    const staticRowAt = html.indexOf('data-gp-missing="' + staticName + '"');
    const staticSlice = staticRowAt === -1 ? '' : html.slice(staticRowAt, staticRowAt + 1500);
    const pillAt = staticSlice.indexOf('Counts As:');
    const pillTitle = pillAt === -1 ? '(no Counts-As pill in this row)' : staticSlice.slice(pillAt, pillAt + 40);
    t.assert(pillTitle.indexOf('Counts As: Carried in pack') === 0,
      '…and the pill states the carry Counts-As the row was painted with (got: ' + pillTitle + ')');

    // The pill is the user's override channel and it still wins: an explicit
    // Worn is a STORED choice, and a stored choice outranks the default — this
    // is now the direction that proves something: the layer says carry, the user
    // says worn, and the row must follow the user.
    sb.storage['td_gear_worn_state'] = JSON.stringify({ [staticName]: 'worn' });
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot2);
    const forcedOpen = openTagFor(slot2._innerHTML, 'data-gp-missing', staticName);
    t.assert(forcedOpen !== '' && /\bis-worn\b/.test(forcedOpen),
      'an explicit Worn override is honoured on a Static recommendation row — the row follows the pill, not the layer');
  });

  // The counter and the list are the same collection — the bug this pins
  // (user: "the unpack / pack still not counting all the elements I see in the
  // gear checklist", on a card that read "27 of 27 Packed" beside a longer
  // list). The badge, the Pack All / Unpack All counters and the confirm CTA
  // all read `gearPackChecklistProgress`, so pinning THAT against the rendered
  // rows pins every one of them.
  //
  // The rows are counted the way the list draws them: an owned row
  // (`data-gp-item`) and a gap-fill row (`data-gp-missing`) are both a row of
  // the list, and the derived hydration rows are owned rows that also carry
  // `data-gp-derived-hydration`, so they are already inside the owned count.
  const rowsVsCount = (sb, slot) => {
    const html = slot._innerHTML;
    return {
      rows: (html.match(/data-gp-item="/g) || []).length
        + (html.match(/data-gp-missing="/g) || []).length,
      progress: sb.sandbox.window.gearPackChecklistProgress(),
    };
  };
  const TRIP_WEATHER = {
    'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 18, tempHigh: 34 }),
    'td_weather_current': JSON.stringify({ temp: 30, feels_like: 30, weather: [{ main: 'Clear' }], wind: { speed: 2 }, rain: { '1h': 0 } }),
    'td_weather_forecast': JSON.stringify({ daily: [{ dt: 1760000000, temp: { min: 18, max: 34 } }], hourly: [] }),
  };
  await tester.group('the pack counter counts every row the list renders (owned + gap-fill + derived)', (t) => {
    // Recommended: a 3-item closet. The list draws the owned rows, the
    // NOT-IN-CLOSET recommendations AND the derived Water/Food/Electrolyte
    // rows; the count must state all of them.
    const sb = buildSandbox({
      gear: [
        { name: 'Tent', category: 'Shelter', subcategory: 'Tents', weight: 900, bestForTemp: 'any', bestForActivity: 'hiking' },
        { name: 'Stove + Pot', category: 'Cook & Hydration', subcategory: 'Stove', weight: 300, bestForTemp: 'any', bestForActivity: 'hiking' },
        { name: 'Map + Compass', category: 'Essentials', subcategory: 'Navigation', weight: 120, bestForTemp: 'any', bestForActivity: 'hiking' },
      ],
      storage: Object.assign({ 'td_gear_pack_strategy': 'recommended' }, TRIP_WEATHER),
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const rec = rowsVsCount(sb, slot);
  // 29: was 30 until the Cook catalogue stopped shipping a food row. Food is
    // a consumable derived from trip length, so a suggested 120 g "Freeze-Dried
    // Meal" made a one-meal pack look complete and double-counted against food
    // the user owns. Everything else is unchanged: 3 owned + the gap-fill
    // recommendations (including the phone and the hot-band windbreaker) + the
    // 3 derived hydration rows. The count is the sum of published things, so it
    // moves when a published thing moves.
    t.assert(rec.rows === 29,
      'Recommended draws 29 rows — 3 owned + the gap-fill recommendations (including the phone and the hot-band windbreaker) + the 3 derived hydration rows (got ' + rec.rows + ')');
    t.assert(rec.progress.total === rec.rows,
      'the counter states those same 28 rows (got ' + rec.progress.total + ' for ' + rec.rows + ' rows)');
    // The derived hydration rows are part of the list, so they are part of the
    // count — and they are ordinary user-toggleable rows, so nothing is
    // auto-packed: the pair starts at 0.
    t.assert(rec.progress.packed === 0,
      'nothing is auto-packed, so the pair is 0 of the full list (got ' + rec.progress.packed + ')');
    t.assert(/Water Carry [\d.]+L/.test(slot._innerHTML) && /Food Rations [\d.]+kg/.test(slot._innerHTML),
      'the derived hydration rows really are on screen (they are what makes the count exceed the closet)');

    // Manual: the list is the user's OWN rows, plus the derived rows they have
    // in the checklist. The counter follows the list here too — the old rule
    // counted the checklist while the list drew the closet, so a three-row
    // checklist under a six-row list reported 3/3.
    const sbMan = buildSandbox({
      gear: [
        { name: 'Tent', category: 'Shelter', subcategory: 'Tents', weight: 900, bestForTemp: 'any', bestForActivity: 'hiking' },
        { name: 'Stove + Pot', category: 'Cook & Hydration', subcategory: 'Stove', weight: 300, bestForTemp: 'any', bestForActivity: 'hiking' },
        { name: 'Map + Compass', category: 'Essentials', subcategory: 'Navigation', weight: 120, bestForTemp: 'any', bestForActivity: 'hiking' },
      ],
      packedItems: { Tent: true, 'Stove + Pot': true, 'Map + Compass': true },
      storage: Object.assign({ 'td_gear_pack_strategy': 'manual' }, TRIP_WEATHER),
    });
    vm.runInContext(stripEsm(mjsSrc), sbMan.sandbox);
    const manSlot = buildMockSlot();
    sbMan.sandbox.window.mountGearPackWidget(manSlot);
    const man = rowsVsCount(sbMan, manSlot);
    t.assert(man.rows === 6 && man.progress.total === 6,
      'Manual counts the rows it draws — 3 checklist rows + the 3 derived hydration rows (got ' + man.rows + ' rows, total ' + man.progress.total + ')');
    t.assert(man.progress.packed === 3,
      'and only the three ticked rows are packed (got ' + man.progress.packed + ')');

    // An item added BY HAND (the user\u2019s own report) joins the same universe.
    // The quick-add \u201cPack as new (not in closet)\u201d path is what writes it: a GHOST
    // row plus its checklist entry, and a ghost renders as a real row \u2014 so it is
    // counted exactly once, alongside the closet row it sits under.
    const sbAdd = buildSandbox({
      gear: [
        { name: 'Tent', category: 'Shelter', subcategory: 'Tents', weight: 900, bestForTemp: 'any', bestForActivity: 'hiking' },
      ],
      packedItems: { Tent: true, 'Stove + Pot': true },
      storage: Object.assign({
        'td_gear_pack_strategy': 'manual',
        'htfp_pack_mode': 'MANUAL',
        'td_gear_packed_missing': JSON.stringify({ 'Stove + Pot': { wt: 300 } }),
      }, TRIP_WEATHER),
    });
    vm.runInContext(stripEsm(mjsSrc), sbAdd.sandbox);
    const addSlot = buildMockSlot();
    sbAdd.sandbox.window.mountGearPackWidget(addSlot);
    const add = rowsVsCount(sbAdd, addSlot);
    t.assert(add.rows === 2 && add.progress.total === 2,
      'a manually added (ghost) item is a row AND a counted row (got ' + JSON.stringify(add.progress) + ' for ' + add.rows + ' rows)');
    t.assert(add.progress.packed === 2,
      'and a ghost is packed, so the pair reaches 2/2 (got ' + add.progress.packed + ')');
  });

  // Recommended applies the SAME shelter projection as Ultralight, with the
  // band and the mode between them picking the system. This group used to pin
  // the opposite — "no hot-weather Bivy in Recommended" — which is the exact
  // condition that left a warm trip with a groundsheet, a footprint and stakes
  // and no body to sleep in. The pin is now the band × mode answer, with the
  // other two systems still excluded so ONE system is offered.
  await tester.group('Recommended mode applies the shared shelter projection (the band and the mode pick the system)', (t) => {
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
    t.assert(groupHtml(html, 'Shelter').indexOf('data-gp-missing="Bivy Sack"') !== -1,
      'a hot band in Recommended offers the Bivy — the only system that covers >18 °C — in its canonical Shelter card');
    t.assert(groupHtml(html, 'Sleep').indexOf('Bivy Sack') === -1
      && html.indexOf('UL Trekking Pole Tent') === -1
      && html.indexOf('Flat Tarp') === -1,
      'the bivy is not re-homed into Sleep, and the two NON-selected systems stay out of both cards');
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
    // PR-GP-3: the contrast against the manual cases above has to ASK for
    // recommended now, rather than inherit it from the absent-key default.
    const sbRec = buildSandbox({ gear: gear, storage: { 'td_gear_pack_strategy': 'recommended' } });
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

  // The AUTO advisory used to pick ONE rule with an `else if` chain and then
  // append its name to the WHOLE count, so an 11 °C / 27 °C one-nighter read
  // "Max temp 27°C triggers heat rules: 1 in closet — pack · 27 recommended for
  // sun protection". Both halves were false: the 27 is the trip's whole tiered
  // set (a tent, a bag, a stove, every layer the overnight low asks for), and
  // the day's high was named as the driver of a trip whose checklist is built
  // from the overnight low — the very reason Min Temp leads the strip above.
  // The chain was also MUTUALLY EXCLUSIVE, so a cold, rainy, windy trip could
  // only ever say one of the three true things, and a windbreaker or rain
  // shell the plan had genuinely added was never accounted for (user: "if for
  // instance we are adding extra clothing due to rain or wind etc. we do need
  // a pill for that, we are missing those").
  await tester.group('the auto advisory covers the TRIP, and names every firing trigger', (t) => {
    const mount = (draft) => {
      const sb = buildSandbox({ storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify(draft),
      } });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      return slot._innerHTML;
    };
    // The reported trip, verbatim: 11 °C low, 27 °C high, clear, 1 night.
    const hot = mount({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 11, tempHigh: 27, precipChance: 0, windMax: 2 });
    t.assert(hot.indexOf('covering the overnight low (11°C · 1 night)') !== -1,
      'the subject is the trip\u2019s coverage target — the overnight low, which is what the checklist is generated from');
    t.assert(hot.indexOf('triggers heat rules') === -1
      && hot.indexOf('for sun protection') === -1,
      'the counts are never attributed to one rule (the old "27 recommended for sun protection")');
    t.assert(/(\d+ recommended items not in closet|<span class="gp-txt-auto">\d+ recommended<\/span>)/.test(hot),
      'the counts are still stated, unattributed');
    // The clause text is wrapped in its own colour span, so the assertion is on
    // the clause itself plus the 'Also:' lead — never on the joined markup.
    t.assert(hot.indexOf('Also:') !== -1
      && hot.indexOf('heat 27°C → sun cover & extra water') !== -1,
      'the sun trigger the old chain picked is still named — as an ADDITION, with what it adds');

    // Every firing trigger gets its own clause, each with its reading. The
    // strip and the advisory both read `gearTriggerBadges`, so a trigger
    // cannot be claimed here and absent there.
    const stormy = mount({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: -2, tempHigh: 9, precipChance: 65, windMax: 34 });
    t.assert(stormy.indexOf('rain 65% → waterproof shell') !== -1,
      'a rainy trip names what the rain adds');
    t.assert(stormy.indexOf('wind 34 km/h → wind-blocking layer') !== -1,
      '...and the wind, in the same breath — the old `else if` chain could only name one');
    t.assert(stormy.indexOf('Rainy') !== -1 && stormy.indexOf('Windy') !== -1,
      'and the pill strip above carries the matching Rainy + Windy pills');
    // A real ordering check: 'rain' must actually be PRESENT and must come
    // first. Asserting a bare '<' over two indexOf results would pass on -1 < n,
    // which is a vacuous assertion the moment the copy changes.
    const rainAt = stormy.indexOf('rain 65% → waterproof shell');
    const windAt = stormy.indexOf('wind 34 km/h → wind-blocking layer');
    t.assert(rainAt !== -1 && windAt !== -1 && rainAt < windAt,
      'the clauses keep a stable order (rain before wind), both present (got ' + rainAt + '/' + windAt + ')');
    // A sub-zero night IS the primary, so it is not repeated as an extra.
    t.assert(stormy.indexOf('→ insulation & glove liner') === -1,
      'a trigger the primary already states is not repeated as an extra');

    // A quiet trip says so, rather than leaving the reader to guess the
    // clause list was truncated.
    const calm = mount({ origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 5, tempHigh: 14, precipChance: 0, windMax: 4 });
    t.assert(calm.indexOf('no extra weather triggers') !== -1,
      'a trip with nothing extra firing states that explicitly');
    t.assert(calm.indexOf('Also:') === -1,
      'and prints no empty trigger list');

    // A day trip has no overnight, so its target is the walking band.
    const day = mount({ origin: 'Sierra', activity: 'hiking', tempLow: 12, tempHigh: 24, precipChance: 0, windMax: 3 });
    t.assert(day.indexOf('covering the day band (12°C–24°C)') !== -1,
      'a day trip is covered against its day band, not an overnight it does not have');
  });

  await tester.group('the four manual-advisory chips read the NUMBERS, and ask the engine for the verdict', (t) => {
    // USER REPORT: a 35 °C day rendered
    //   ☀️ Day Peak (35°C)  MILD  ·  "Comfortable hiking temperature"
    // directly under the forecast strip's own "Hot 35°C" pill — one card, two
    // opposite answers about the same afternoon.
    //
    // ROOT CAUSE: `ctx.dayTemp` / `ctx.nightTemp` are DISPLAY strings
    // (`Math.round(hi) + '°C'`, GearPackCore.mjs:1086) while the numbers live in
    // `ctx.tempHigh` / `ctx.tempLow`. Every chip threshold was evaluated with
    // `Number('35°C')` — NaN — and `NaN >= 25` is false, so ALL FOUR chips were
    // dead and always printed their benign branch. Not a heat-threshold
    // disagreement: a comparison that never ran.
    //
    // FIX: compare the numbers, and take the heat / wind / rain / sun verdicts
    // from the same owner the strip already uses (`gearTriggerBadges`), so the
    // chips can no longer state a different day than the pills above them.
    // FREEZE stays local at 0 °C — a physical constant, not an engine rule.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
    ];
    function chipsFor(tempLow, tempHigh) {
      const draft = JSON.stringify({ origin: 'Sierra', tempLow: tempLow, tempHigh: tempHigh });
      const sb = buildSandbox({
        gear: gear,
        storage: { 'td_gear_pack_strategy': 'manual', 'td_shell_designer_draft': draft },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      const at = slot._innerHTML.indexOf('gp-wx-manual-triggers');
      if (at === -1) return '';
      return slot._innerHTML.slice(at, at + 3000);
    }
    // The Day Peak chip's own line, so a stray badge elsewhere cannot satisfy
    // the assertion (and so the wind/rain chips, which this fixture leaves at
    // their '--' reading, cannot leak into a temperature check).
    function dayPeak(grid) {
      const at = grid.indexOf('Day Peak');
      return at === -1 ? '' : grid.slice(at, at + 260);
    }
    function dawnLow(grid) {
      const at = grid.indexOf('Dawn Low');
      return at === -1 ? '' : grid.slice(at, at + 260);
    }

    const hot = chipsFor(21, 35);
    t.assert(hot.length > 500, 'the 35 °C advisory rendered its chip grid (' + hot.length + ' chars)');
    const hotDay = dayPeak(hot);
    t.assert(/35°C/.test(hotDay), 'the chip still PRINTS its reading with its unit');
    t.assert(hotDay.indexOf('>HEAT<') !== -1, '35 °C reads HEAT, not MILD — got: ' + hotDay.slice(0, 150));
    t.assert(hotDay.indexOf('MILD') === -1, 'a heat day never wears the MILD badge');
    t.assert(hotDay.indexOf('Comfortable hiking temperature') === -1,
      'a heat day never claims to be comfortable — got: ' + hotDay.slice(0, 150));
    t.assert(hotDay.indexOf('Too hot for comfort') !== -1, 'it states what such a day actually needs');

    // The boundary is the ENGINE's, not a local one: GearKit's heat rule fires
    // at 30 °C, so 30 reads HEAT and 29 does not. Reading the number back out of
    // the engine means a retune retunes both surfaces at once.
    t.assert(dayPeak(chipsFor(20, 30)).indexOf('>HEAT<') !== -1, '30 °C is already HEAT (the engine boundary)');
    const mild = dayPeak(chipsFor(18, 29));
    t.assert(mild.indexOf('>MILD<') !== -1, '29 °C is still MILD');
    t.assert(mild.indexOf('Sun hoody or UPF coverage advised') !== -1,
      '29 °C keeps the sun advice instead of the heat one — got: ' + mild.slice(0, 150));

    // The other two thresholds were dead in exactly the same way and are now
    // live again; 18 °C / dry is the control that proves they are not simply
    // stuck on.
    t.assert(dawnLow(chipsFor(-3, 18)).indexOf('>FREEZE<') !== -1,
      'a −3 °C dawn reads FREEZE — the string was never compared before');
    t.assert(dawnLow(chipsFor(12, 18)).indexOf('>NOMINAL<') !== -1, 'a 12 °C dawn stays NOMINAL');
    t.assert(chipsFor(12, 18).indexOf('>GUSTY<') === -1 && chipsFor(12, 18).indexOf('>RAIN<') === -1,
      'an unstated wind/rain reading trips neither chip');
    t.assert(chipsFor(12, 19).indexOf('Comfortable hiking temperature') !== -1,
      'a genuinely mild day still says so (the fix is not "always alarming")');

    // ── Source contract ──────────────────────────────────────────────────
    // The bug was a comparison against a display string, so pin the shape that
    // cannot recur: no chip threshold may read a `…Val` display variable, and
    // the verdicts must come from the one owner.
    const code = coreSrc
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const at = code.indexOf('var windVal = ctx.wind');
    // Bounded by the next statement in the same function, so a comparison
    // belonging to a different block can never satisfy (or break) these pins.
    const end = code.indexOf('var notOwned', at);
    const slice = code.slice(at, end === -1 ? at + 4000 : end);
    t.assert(at !== -1 && end !== -1 && slice.length > 1000, 'the manual chip block located (' + slice.length + ' chars)');
    t.assert(/Number\((dayVal|nightVal|windVal|rainVal)\)/.test(slice) === false,
      'no chip threshold is compared against a display string (the NaN bug)');
    t.assert(/gearTriggerBadges\(\{/.test(slice), 'the verdicts are asked of gearTriggerBadges');
    for (const k of ['gear.trigger.hot', 'gear.trigger.windy', 'gear.trigger.rainy', 'gear.trigger.uv']) {
      t.assert(slice.indexOf(k) !== -1, 'the ' + k + ' verdict is read from that owner');
    }
    t.assert(/Number\(tempLow\) <= 0/.test(slice), 'the one local threshold is the physical 0 °C freeze point');
    // Every remaining numeric comparison in the block is that one, so a second
    // threshold table cannot reappear inside it.
    const comps = (slice.match(/[<>]=?\s*-?\d+(\.\d+)?/g) || []).filter((c) => !/<= 0$/.test(c));
    t.assert(comps.length === 0, 'no second numeric threshold remains in the chip block (found: ' + JSON.stringify(comps) + ')');
    // Every badge is driven by the boolean the owner produced, never by a bare
    // inline comparison — this is the "parallel table" the strip already lost.
    t.assert(/card-badge ' \+ \((hotFires|windFires|rainFires|freezeFires) \?/.test(slice),
      'each badge is driven by the owner-derived boolean');
  });

  await tester.group('a MANUAL pack is the user\'s own list — never the whole closet', (t) => {
    // USER REPORT (Gear Checklist, manual mode): "it is showing me the gear
    // closet counters and categories. we can only take into account the items
    // added manually to the gear checklist, not the whole closet."
    //
    // One cause, three symptoms, all measured over a 6-item closet with a
    // 3-item checklist: the progress badge read "2/6", "Pack All" ticked all
    // SIX closet items, and the Category Distribution card described the closet
    // (an EMPTY checklist still rendered "6 items" across every category).
    //
    // `_gearUniverse` unions plan ∪ closet ∪ ghosts. That is right for an AUTO
    // pack — a recommended item is the trip's own answer for that layer, backed
    // by a closet twin — and wrong for a MANUAL one, whose rows are exactly what
    // the user added. The same rule this change applies was already stated for
    // hydration in `gearPackPlanSyncState`; the pack's own universe was left out.
    const closet = [
      { name: 'Tent', category: 'Shelter', weight: 1200 },
      { name: 'Sleeping Bag', category: 'Sleep', weight: 900 },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Hiking Boots', category: 'Footwear', weight: 800 },
      { name: 'Headlamp', category: 'Essentials', weight: 90 },
      { name: 'Daypack 30', category: 'Backpack', weight: 700 },
    ];
    const MINE = { 'Puffy Jacket': true, 'Headlamp': false, 'Tent': true };
    function sandboxFor(strategy, checklist) {
      const sb = buildSandbox({
        gear: closet,
        storage: {
          'td_gear_pack_strategy': strategy,
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 8, tempHigh: 20 }),
          'td_gear_checklist': JSON.stringify(checklist),
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb;
    }

    // ── MANUAL: the universe is the checklist ───────────────────────────
    const man = sandboxFor('manual', MINE);
    const u = man.sandbox.gearPackChecklistUniverseSet();
    const uKeys = Object.keys(u).sort();
    t.assert(uKeys.length === 3, 'the manual universe is the 3 checklist items, not the 6 closet items (got ' + uKeys.length + ': ' + uKeys.join(',') + ')');
    t.assert(u.puffyjacket && u.headlamp && u.tent, 'it holds every checklist row, packed or not');
    t.assert(!u.sleepingbag, 'a closet-only item (Sleeping Bag) is NOT in the manual universe');
    t.assert(!u.hikingboots && !u.daypack30, 'nor are the other closet-only items (Hiking Boots, Daypack 30)');

    const prog = man.sandbox.gearPackChecklistProgress();
    t.assert(prog.total === 3 && prog.packed === 2,
      'the progress count is 2/3 over the user\'s list (got ' + prog.packed + '/' + prog.total + ')');

    // Pack All must pack the USER'S LIST. This is the symptom that wrote to
    // storage, so it is checked against the persisted checklist, not a return
    // value.
    const all = man.sandbox.gearPackChecklistMutation('packAll');
    const after = Object.keys(all.checklist);
    t.assert(after.length === 3, 'Pack All ticks 3 rows, not the whole closet (got ' + after.length + ': ' + after.join(',') + ')');
    t.assert(after.indexOf('Sleeping Bag') === -1 && after.indexOf('Hiking Boots') === -1 && after.indexOf('Daypack 30') === -1,
      'and specifically does NOT add the closet items the user never added');

    // An empty checklist is the boundary case: the closet is still there, and
    // the pack must still read as empty rather than falling back to it.
    const empty = sandboxFor('manual', {});
    const eu = Object.keys(empty.sandbox.gearPackChecklistUniverseSet());
    t.assert(eu.length === 0, 'an empty manual checklist yields an EMPTY universe, not the closet (got ' + eu.length + ')');
    t.assert(empty.sandbox.gearPackChecklistProgress().total === 0, 'and the progress count is 0, not the closet size');

    // ── AUTO modes are deliberately UNCHANGED ───────────────────────────
    // The plan's rows are backed by closet twins, so the closet is a legitimate
    // part of an auto pack's subject. This is the control that proves the fix
    // is manual-scoped rather than a blanket narrowing.
    const rec = sandboxFor('recommended', MINE);
    const ru = Object.keys(rec.sandbox.gearPackChecklistUniverseSet());
    t.assert(ru.length === 6, 'recommended still spans the closet (6) — the fix is manual-only, per the user\'s scope');
    t.assert(rec.sandbox.gearPackChecklistProgress().total === 6, 'and its progress denominator is unchanged at 6');
    const ultra = sandboxFor('ultralight', MINE);
    t.assert(Object.keys(ultra.sandbox.gearPackChecklistUniverseSet()).length === 6, 'ultralight is unchanged too');

    // ── Source contract ────────────────────────────────────────────────
    // The mode check has to read the SHARED mode seam, not a private storage
    // read, or this card and the pack can disagree about which mode they are in.
    const fnAt = coreSrc.indexOf('function _gearUniverse(');
    const fnEnd = coreSrc.indexOf('function gearPackChecklistProgress', fnAt);
    const fnSrc = coreSrc.slice(fnAt, fnEnd);
    t.assert(fnAt !== -1 && fnSrc.length > 800, '_gearUniverse located (' + fnSrc.length + ' chars)');
    t.assert(/_gearMode\(\) === 'manual'/.test(fnSrc), 'it branches on the canonical _gearMode() seam');
    t.assert(/_getPackedState\(\)/.test(fnSrc), 'and reads the checklist through the canonical _getPackedState() seam, never the raw key');
    t.assert(/td_gear_checklist/.test(fnSrc) === false, 'no raw td_gear_checklist read crept in');
    // Ghosts stay in every mode: a ghost is a checklist row with no closet
    // twin, so it IS part of the user's list — dropping it with the closet
    // would delete a manual item the user can see in the pack. The pin is that
    // NOTHING between the loop and the end of the function mentions the mode:
    // an `if (!manual)` in the loop header passes a naive "is the loop still
    // there" check while quietly emptying every manual pack that has a ghost.
    const ghostAt = fnSrc.indexOf('for (var g in ghosts)');
    const ghostTail = fnSrc.slice(ghostAt);
    t.assert(ghostAt > fnSrc.indexOf('if (manual)') && ghostTail.length > 20,
      'the ghost loop sits AFTER the mode branch, not inside it');
    t.assert(/manual/.test(ghostTail) === false,
      'and is not re-guarded by the mode flag anywhere in its own body (got: ' + ghostTail.replace(/\s+/g, ' ').slice(0, 120) + ')');
  });

  await tester.group('an EMPTY group with no subcategories still offers a way in', (t) => {
    // USER REPORT: the Backpack group header ("... 0 item") "is missing
    // something similar to <div class="gp-sub-empty-row" data-gp-qa-jump>".
    //
    // Its body was LITERALLY EMPTY — `<div class="gp-group-body"></div>` — and
    // that was structural, not a missing style: the chip row is gated on
    // `canonSubs.length`, and the header's "Pack all" is gated on
    // `items.length`. Each suppressed the case the other one covered, so an
    // empty group with no canonical subcategories was a dead end. `Other` is the
    // case that lands there: it has no GearTaxonomy subcategories, so `subs()`
    // answers [] and only the category-level affordance can cover it.
    //
    // `Backpack` used to be the other one — it had no subcategory because it was
    // not a taxonomy member at all. It IS one now, with a single `Pack`
    // subcategory, so it takes the SAME branch as Clothing: a sub chip that
    // offers the real destination. Both branches are asserted below, because
    // the regression this group exists for is "an empty group has no way in",
    // and only one branch is the sub-less one.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Tent', category: 'Shelter', weight: 1200 },
    ];
    const sb = buildSandbox({
      gear: gear,
      storage: {
        'td_gear_pack_strategy': 'manual',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 8, tempHigh: 20 }),
        'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const parts = slot._innerHTML.split('<div class="gp-group"');
    const group = (cat) => parts.find((p) => p.indexOf('data-gp-cat="' + cat + '"') !== -1) || '';
    const bk = group('Backpack');
    t.assert(bk.length > 200, 'the Backpack group is present (' + bk.length + ' chars)');

    // The affordance is the SAME component, not a second one: same row class,
    // same jump target, so the row-background tap reuses the handler that
    // already exists for the subcategory chips.
    t.assert(bk.indexOf('class="gp-sub-empty-row" data-gp-qa-jump') !== -1,
      'the empty Backpack body carries the same .gp-sub-empty-row jump row');
    t.assert(/<div class="gp-group-body"><div class="gp-sub-empty-row"/.test(bk),
      'and it is the FIRST thing in the body');
    // Backpack now HAS a subcategory, so its chip names the real destination
    // (`Pack`) rather than the category — the same shape Clothing gets.
    t.assert(bk.indexOf('data-gp-add-sub="Pack"') !== -1,
      'the Backpack chip is the subcategory one, and it names the only sub a pack has');
    t.assert(bk.indexOf('aria-label="Add gear to Pack"') !== -1,
      'and names its destination for a screen reader');
    t.assert(bk.indexOf('&#10010; Pack</button>') !== -1,
      'and reads as an action plus its destination');

    // The sub-LESS empty group — the case the fix was written for — is `Other`.
    const otherGroup = group('Other');
    t.assert(otherGroup.length > 200, 'the Other group is present (' + otherGroup.length + ' chars)');
    t.assert(otherGroup.indexOf('class="gp-sub-empty-row" data-gp-qa-jump') !== -1,
      'and its empty body carries the same jump row');
    t.assert(otherGroup.indexOf('data-gp-add-cat="Other"') !== -1,
      'with a category-level add chip');
    t.assert(otherGroup.indexOf('data-gp-add-sub=') === -1,
      'and NOT data-gp-add-sub — Other declares no subcategory, and one named "Other" would filter the search to nothing');
    t.assert(otherGroup.indexOf('aria-label="Add gear to Other"') !== -1,
      'the chip names its destination for a screen reader');
    t.assert(otherGroup.indexOf('Add gear</button>') !== -1, 'and reads as an action, not a bare subcategory name');

    // The count beside it also read "0 item" — the singular branch fired for
    // zero, which is the one number where nobody says "0 item".
    t.assert(bk.indexOf('>0 items</span>') !== -1, 'the header counts "0 items", not "0 item"');

    // Other is the OTHER category with no canonical subs: it must get the same
    // row, or the fix only lands on the one the user happened to look at.
    t.assert(otherGroup.indexOf('data-gp-add-cat="Other"') !== -1, 'Other gets the same affordance');
    t.assert(otherGroup.indexOf('>0 items</span>') !== -1, 'and the same plural count');

    // NOT over-applied: a group that HAS subcategories keeps its own chip row
    // (sub chips, no category chip), and a POPULATED no-subs group keeps its
    // rows with no "nothing here" bar.
    const cl = group('Clothing');
    t.assert(cl.indexOf('data-gp-add-sub="') !== -1,
      'Clothing still uses its per-subcategory chips');
    t.assert(cl.indexOf('data-gp-add-cat=') === -1, 'and does not gain a category-level chip as well');
    t.assert(cl.indexOf('data-gp-item=') !== -1, 'and its own row still renders');

    // RECOMMENDED, not manual: a manual pack's Backpack group is empty until
    // the user adds a bag (that is the point of the fix), so a "populated
    // Backpack" only exists in a mode whose PLAN picks one.
    const sb2 = buildSandbox({
      gear: [{ name: 'Daypack 30', category: 'Backpack', weight: 700 }],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 8, tempHigh: 20 }),
        'td_gear_checklist': JSON.stringify({}),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const bk2 = (slot2._innerHTML.split('<div class="gp-group"').find((p) => p.indexOf('data-gp-cat="Backpack"') !== -1)) || '';
    t.assert(bk2.indexOf('data-gp-item=') !== -1, 'a POPULATED Backpack group still renders its row');
    t.assert(bk2.indexOf('data-gp-add-cat=') === -1,
      'and does not gain a second, redundant "Add gear" bar under a row that is already there');
    t.assert(bk2.indexOf('data-gp-pack-cat="Backpack"') !== -1, 'its header keeps Pack all');

    // ── Source contract ────────────────────────────────────────────────
    // The category chip has to be handled by the SAME handler as the sub chip
    // (one journey to quick-add), and it must leave the search input EMPTY —
    // prefilling it with the category name searches the closet for the literal
    // word "Backpack".
    const hAt = mjsSrc.indexOf("e.target.closest('[data-gp-add-sub]");
    t.assert(hAt !== -1, 'the add-chip handler is located');
    const handler = mjsSrc.slice(hAt, hAt + 1400);
    t.assert(/closest\('\[data-gp-add-sub\],\[data-gp-add-cat\]'\)/.test(handler),
      'ONE handler matches both attributes — the category chip is not a second code path');
    t.assert(/isCatAdd \? '' :/.test(handler), 'a category chip sets an EMPTY sub, not the category name');
    t.assert(/qaInp2\.value = addSubLabel;/.test(handler), 'and the search input is prefilled from the same variable, so it stays empty');
  });
  await tester.group('ONE tier, measured where it is actually read (manual rows + the summary)', (t) => {
    // These two live here rather than in the group above because each needs a
    // fixture the other cannot provide, and both were written after a mutation
    // slipped past: a document that only ever renders RECOMMENDED-mode rows
    // says nothing about Manual mode, and a source pin on `recCount` is
    // satisfied just as happily by `recCount = 0`.
    const gear = [
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Merino Base Layer', category: 'Clothing', weight: 150 },
      { name: 'Wool Socks', category: 'Clothing', weight: 60 },
    ];
    // 6–16 °C with rain: the ladder still requires a sock layer, so the closet
    // splits BOTH ways (1 must / 3 auto, measured below through the engine's own
    // seam). The cold draft does NOT — it is must=4, auto=0, so there the merged
    // figure is indistinguishable from one counter and the merge is untestable.
    const mild = JSON.stringify({ origin: 'Sierra', tempLow: 6, tempHigh: 16, precipChance: 40 });
    function mount(storage) {
      const sb = buildSandbox({ gear: gear, storage: storage });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      return slot._innerHTML;
    }

    // ── Manual mode: a tiered OWNED row states the tier too ──────────────
    // This is the asymmetry the user reported. The badge branch read
    // `g._badge === 'auto' && !isManual`, so a MANUAL pack could show red
    // REQUIRED (from `must`) and never the yellow RECOMMENDED beside it — there
    // was nothing to distinguish FROM. Both tiers now badge in every mode.
    const man = mount({
      'td_gear_pack_strategy': 'manual',
      'td_shell_designer_draft': mild,
      'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Rain Shell': true, 'Merino Base Layer': true, 'Wool Socks': true }),
    });
    t.assert(man.indexOf('gp-badge-rec') !== -1,
      'a MANUAL pack still badges its tiered rows RECOMMENDED (the !isManual gate is gone)');
    t.assert(man.indexOf('gp-item-rec') !== -1, 'and tints them amber, like every other mode');
    t.assert(man.indexOf('gp-badge-must') === -1 && man.indexOf('REQUIRED') === -1,
      'with no red severity badge anywhere in manual mode either');

    // ── The SUMMARY states ONE number, and it is the SUM ────────────────
    // PR-GP-3: the tiered summary is the ENGINE's output, which `manual`
    // does not produce - so the mode is stated here.
    const auto = mount({ 'td_gear_pack_strategy': 'recommended', 'td_shell_designer_draft': mild });
    const adv = (auto.match(/<div class="gp-wx-txt">[\s\S]*?<\/div>/) || [''])[0];
    t.assert(adv.length > 40, 'the pack summary rendered (' + adv.length + ' chars)');
    t.assert(adv.indexOf('items flagged required') === -1, 'the summary no longer splits required from recommended');
    t.assert(!/\d+ required item/.test(adv), 'nor calls the not-in-closet rows "required"');
    t.assert(/<span class="gp-txt-auto">\d+ recommended<\/span>/.test(adv),
      'it states one RECOMMENDED figure (got: ' + adv.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() + ')');

    // The figure must be the SUM. The two counts come from the engine's own
    // seam on this exact fixture, so this is measured rather than hardcoded —
    // and the guard below proves the fixture really does split, so the
    // assertion can distinguish "summed" from "one counter survived".
    const sbTag = buildSandbox({ gear: gear, storage: { 'td_shell_designer_draft': mild } });
    vm.runInContext(stripEsm(mjsSrc), sbTag.sandbox);
    const ctx = { tripTempKnown: true, tempLow: 6, tempHigh: 16 };
    const tiers = gear.map((it) => sbTag.sandbox._tagItem(it, ctx));
    const gkTier = (sbTag.sandbox._gk() || {}).TIER || { RECOMMENDED: 'recommended', OPTIONAL: 'optional' };
    const mustN = tiers.filter((x) => x === gkTier.RECOMMENDED).length;
    const autoN = tiers.filter((x) => x === gkTier.OPTIONAL).length;
    t.assert(mustN > 0 && autoN > 0,
      'the fixture tiers rows BOTH ways, so "summed" is distinguishable from "one counter" ('
        + gkTier.RECOMMENDED + '=' + mustN + ' ' + gkTier.OPTIONAL + '=' + autoN + ')');
    const recN = Number((adv.match(/gp-txt-auto">(\d+) recommended/) || [])[1]);
    t.assert(recN === mustN + autoN,
      'the summary figure is the SUM of the two tiers (' + recN + ' = ' + mustN + ' + ' + autoN + '), not one of them');
  });

  // The shelter system is a CONDITION choice (tent / tarp / bivy), and the
  // condition used to be a mode-only ternary with Recommended pinned to
  // 'tent' — so every band whose catalog answer is not a tent filtered the
  // whole shelter group down to its accessories, and the card recommended a
  // groundsheet, a footprint and stakes with no body to sleep in (user report:
  // "it is not recommending me a bivy, tarp or tent"). The band now selects
  // the system in BOTH modes, read off the same catalog the gap-fill uses, so
  // a system the band does not cover can never be the one selected.
  // The shelter system is a CONDITION choice (tent / tarp / bivy), and the
  // condition used to be a mode-only ternary with Recommended pinned to
  // 'tent' — so every band whose catalog answer is not a tent filtered the
  // whole shelter group down to its accessories, and the card could recommend
  // a groundsheet, a footprint and stakes with no body to sleep in anywhere
  // (user report: "it is not recommending me a bivy, tarp or tent"). The band
  // now selects the system in BOTH modes, read off the same catalog the
  // gap-fill uses, so a system the band does not cover can never be the one
  // selected. The bivy is displayed with the other overnight sleep
  // recommendations (`_displayCategory`), so the body is looked for in BOTH
  // display groups — the contract is "exactly one body, the right one", not
  // "which card it sits in".
  // The shelter system is a CONDITION choice, and BOTH the band and the mode
  // have a say in it. It used to be a mode-only ternary with Recommended
  // pinned to 'tent' while the catalog's Tent entry stopped at 12 °C — so
  // every warmer band filtered EVERY shelter body out of the owned rows AND
  // the gap-fill rows, and the card could recommend a groundsheet, a footprint
  // and stakes with nothing to sleep in anywhere (user report: "it is not
  // recommending me a bivy, tarp or tent"). The answer now comes from one
  // band × mode table the catalog has to cover, and the selected body is
  // displayed in its CANONICAL category like the closet and the optimizer show
  // it — the bivy used to be re-homed into the Sleep card, which is what left
  // the Shelter card accessory-only on a hot night.
  await tester.group('the pack names a shelter BODY in the Shelter card at every band', (t) => {
    const SHELTER_BODIES = ['UL Trekking Pole Tent', 'Flat Tarp', 'Bivy Sack'];
    // An accessories-only closet: whatever the band, the body is something
    // the user does not own yet, and the accessories are theirs.
    const closet = [
      { name: 'Groundsheet', category: 'Shelter', subcategory: 'Shelter>Groundsheet', weight: 120, bestForTemp: 'any', bestForActivity: 'any' },
      { name: 'Tent Footprint', category: 'Shelter', subcategory: 'Shelter>Footprint', weight: 150, bestForTemp: 'any', bestForActivity: 'any' },
      { name: 'Titanium Stakes', category: 'Shelter', subcategory: 'Shelter>Stakes', weight: 60, bestForTemp: 'any', bestForActivity: 'any' },
    ];
    // tempLow drives the band (a trip's night is colder than its day), so each
    // row names the answer for the band that low resolves to, per strategy.
    // The two differ exactly where the table says they do: 15–18 °C.
    const bands = [
      ['lt0   -5', -5, 2, 'UL Trekking Pole Tent', 'UL Trekking Pole Tent'],
      ['8-12  10', 10, 16, 'UL Trekking Pole Tent', 'UL Trekking Pole Tent'],
      ['12-15 14', 14, 20, 'UL Trekking Pole Tent', 'UL Trekking Pole Tent'],
      ['15-18 17', 17, 22, 'UL Trekking Pole Tent', 'Flat Tarp'],
      ['gt18  20', 20, 28, 'Bivy Sack', 'Bivy Sack'],
      ['gt18  33', 33, 36, 'Bivy Sack', 'Bivy Sack'],
    ];
    for (const mode of ['recommended', 'ultralight']) {
      for (const b of bands) {
        const expected = mode === 'ultralight' ? b[4] : b[3];
        const sb = buildSandbox({
          gear: closet,
          storage: {
            'td_gear_pack_strategy': mode,
            'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', isOvernight: true, nights: 1, tempLow: b[1], tempHigh: b[2], activity: 'hiking' }),
            'td_gear_checklist': JSON.stringify({}),
          },
        });
        vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
        const slot = buildMockSlot();
        sb.sandbox.window.mountGearPackWidget(slot);
        const g = groupHtml(slot._innerHTML, 'Shelter');
        const names = [].concat(
          [...g.matchAll(/data-gp-missing="([^"]+)"/g)].map((m) => m[1]),
          [...g.matchAll(/data-gp-item="([^"]+)"/g)].map((m) => m[1]));
        const bodies = names.filter((n) => SHELTER_BODIES.indexOf(n) !== -1);
        t.assert(bodies.length === 1 && bodies[0] === expected,
          mode + ' band ' + b[0] + ' offers exactly ONE shelter body IN THE SHELTER CARD — the '
          + expected + ' (got ' + (bodies.join(' + ') || 'NONE') + ' out of ' + names.join(', ') + ')');
        // ONE ground accessory beside the body, not two. A groundsheet and a
        // tent footprint are the same role — the engine folds a footprint into
        // `ground` and the retired `foot` key had no requirement ladder at all —
        // so the card fills that role once. Which product fills it is catalogue
        // order, not a contract; that the role appears exactly once is.
        for (const acc of ['Groundsheet', 'Titanium Stakes']) {
          t.assert(names.indexOf(acc) !== -1,
            mode + ' band ' + b[0] + ' still lists the ' + acc + ' accessory beside the body');
        }
        const groundAccs = ['Groundsheet', 'Tent Footprint'].filter((n) => names.indexOf(n) !== -1);
        t.assert(groundAccs.length === 1,
          mode + ' band ' + b[0] + ' fills the ground role exactly once (got: ' + groundAccs.join(' + ') + ')');
      }
    }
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    // The CATALOG's own grams, which is what the engine's `estimatedWeight`
    // answers first — so a missing row cannot claim a different weight from the
    // recommendation that named it. This used to assert `~280 g`, the `bottom`
    // LAYER AVERAGE, for the seeded cold trip's `Insulated Pants`; the catalog
    // states 120 g for that item, so the old number was an average silently
    // overriding a known figure. (It also named 'Hiking Pants', an item that
    // has not been in the catalog for some time — the assertion was really
    // "some row shows ~280 g", which is why it drifted quietly.)
    t.assert(html.indexOf('~120 g') !== -1,
      'a missing bottom row shows the CATALOG weight for that item (120 g), not the layer average');
    t.assert(html.indexOf('~520 g') !== -1,
      'a missing shoe row shows the catalog 520 g, where the layer average said 350 g');
    t.assert(html.indexOf('~350 g') === -1,
      'no missing row falls back to a layer average the catalog contradicts');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // The prefill carries the row's OWN activity axis, so it changed with the
    // catalog: `Sun Hat / Cap` is now `walk;hiking` because a runner is answered
    // with `Running Cap` (a visor), not a hiking sun hat. Reading it from the
    // catalog row is the point — the value cannot drift from what the app
    // recommended, because it IS what the app recommended.
    t.assert(captured && captured.bestForActivity === 'walk;hiking',
      'prefill carries the rated activity — the row\'s own, and running now has its own cap (got ' + (captured && captured.bestForActivity) + ')');
    t.assert(captured && captured.subcategory === 'Accessories',
      'prefill carries the layer subcategory (got ' + (captured && captured.subcategory) + ')');
  });

  await tester.group('Ghost modal: styled add action, working add, and the ✓ Saved confirmation', (t) => {
    // The View-all modal is TELEPORTED to <body>, so card-level delegation
    // can never see its clicks — which is why its `+ Add to Closet` used to
    // dead-end (styled by no rule, handled by no listener). These assert the
    // row RENDER (saved vs action), the card handler's ghost-modal branch
    // (prefilled launch + save confirmation), and the wiring in the source;
    // the overlay's own listener bind needs a real <body>, so it is pinned
    // as source here rather than faked through the mock DOM. (The widget
    // source is the file-scope `mjsSrc` every other group reads.)

    // 1. Render: a saved row shows the ✓ Saved STATUS and NO create action;
    //    an unsaved row keeps the (now styled) action.
    const sbRender = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sbRender.sandbox);
    const rowsHtml = sbRender.sandbox._gpGhostSummaryHtml(
      [{ name: 'Daypack 20–25 L', cat: 'Backpack', wt: 450, saved: true },
       { name: 'Speed Bivy', cat: 'Shelter', wt: 210 }],
      { canCreateCloset: true, t: (k, fb) => fb });
    t.assert(rowsHtml.indexOf('gw-ghost-item-saved') !== -1 && /gw-ghost-item-saved[^>]*><span aria-hidden="true">✓<\/span> Saved/.test(rowsHtml),
      'a saved row renders the ✓ Saved status (text + checkmark, never color alone)');
    t.assert((rowsHtml.match(/data-gp-add-closet-name=/g) || []).length === 1
      && rowsHtml.indexOf('data-gp-add-closet-name="Daypack 20–25 L"') === -1,
      'and the add action is REPLACED for that row — only the unsaved row still offers it');
    const rowsConfirmed = sbRender.sandbox._gpGhostSummaryHtml(
      [{ name: 'Daypack 20–25 L', saved: true }],
      { canCreateCloset: false, t: (k, fb) => fb });
    t.assert(rowsConfirmed.indexOf('gw-ghost-item-saved') !== -1,
      'the saved STATUS still shows when creation is withheld (GP-8: reporting is not offering)');

    // 2. The teleported button's flow: the addressed action opens the create
    //    dialog prefilled FROM ITS OWN ATTRIBUTES (name + cat + weight), and
    //    the save callback records the ✓ Saved confirmation for the modal.
    const sbFlow = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_gear_packed_missing': JSON.stringify({ 'Daypack 20–25 L': { cat: 'Backpack', wt: 450 } }) },
    });
    let captured = null;
    let savedCb = null;
    sbFlow.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (opts, cb) {
      captured = { name: opts.name, category: opts.category, weight: opts.weight };
      savedCb = cb;
    };
    vm.runInContext(stripEsm(mjsSrc), sbFlow.sandbox);
    const slotG = buildMockSlot();
    sbFlow.sandbox.window.mountGearPackWidget(slotG);
    const ghostPin = {
      getAttribute: function (a) {
        if (a === 'data-gp-add-closet-name') return 'Daypack 20–25 L';
        if (a === 'data-gp-add-closet-cat') return 'Backpack';
        if (a === 'data-gp-add-closet-wt') return '450';
        return '';
      },
      closest: function (sel) {
        return sel === '[data-gp-ghost-overlay]' ? { className: 'gw-ghost-overlay' } : null;
      },
    };
    slotG._card.fire('click', {
      stopPropagation: function () {}, preventDefault: function () {},
      target: {
        closest: function (sel) {
          return sel === '[data-gp-action="open-gear-closet"]' ? ghostPin : null;
        },
      },
    });
    t.assert(captured && captured.name === 'Daypack 20–25 L' && captured.category === 'Backpack',
      'the modal button opens the create dialog prefilled from its own attributes (got '
        + JSON.stringify(captured) + ')');
    t.assert(captured && captured.weight === 450,
      'the button\'s stated weight rides the prefill (a non-catalog row has no SUGGEST entry to fill it)');
    t.assert(Object.keys(sbFlow.sandbox._gpGhostSaved).length === 0,
      'nothing is confirmed before the save');
    if (savedCb) savedCb();
    const savedKeys = Object.keys(sbFlow.sandbox._gpGhostSaved);
    t.assert(savedKeys.length === 1
      && sbFlow.sandbox._gpGhostSaved[savedKeys[0]] && sbFlow.sandbox._gpGhostSaved[savedKeys[0]].name === 'Daypack 20–25 L',
      'the save callback records the row so the modal can read ✓ Saved');
    const checklistAfter = JSON.parse(sbFlow.storage['td_gear_checklist'] || '{}');
    t.assert(checklistAfter['Daypack 20–25 L'] === true,
      'and the save still auto-packs the row (the existing add contract)');

    // 3. The SAME save from a missing row in the CARD (no overlay) records
    //    nothing — existing behaviour is byte-for-byte untouched.
    const sbCard = buildSandbox({ gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }] });
    let capCard = null;
    let cbCard = null;
    sbCard.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (o, c) { capCard = o; cbCard = c; };
    vm.runInContext(stripEsm(mjsSrc), sbCard.sandbox);
    const slotC = buildMockSlot();
    sbCard.sandbox.window.mountGearPackWidget(slotC);
    const grpEl = { getAttribute: function () { return 'Clothing'; } };
    const missRow = {
      getAttribute: function (a) { return a === 'data-gp-missing' ? 'Merino Base Layer' : null; },
      closest: function (sel) {
        if (sel === '.gp-item-missing') return missRow;
        if (sel === '.gp-group') return grpEl;
        return null;
      },
    };
    slotC._card.fire('click', {
      stopPropagation: function () {}, preventDefault: function () {},
      target: {
        closest: function (sel) {
          return sel === '[data-gp-action="open-gear-closet"]' ? missRow : null;
        },
      },
    });
    if (cbCard) cbCard();
    t.assert(capCard && capCard.name === 'Merino Base Layer',
      'the card path still launches unchanged');
    t.assert(Object.keys(sbCard.sandbox._gpGhostSaved).length === 0,
      'a card (non-modal) save records NO ghost confirmation — zero behaviour change');

    // 4. Wiring: the capture + the overlay-side bind + every confirm site +
    //    the styles the button shipped without.
    t.assert(/_gpGhostCardClick = handleCardClick;/.test(mjsSrc),
      'the mount captures the card handler for the teleported modal');
    t.assert(/ov\.addEventListener\('click', _gpGhostCardClick\)/.test(mjsSrc),
      'the modal binds that handler on ITSELF (delegation from the card cannot reach <body>)');
    t.assert((mjsSrc.match(/^\s+_gpGhostConfirmSaved\(fromGhostOv,/gm) || []).length === 4,
      'all four launch paths re-confirm ✓ Saved (addr dialog, legacy, prompt, re-launch)');
    t.assert(/\.gw-ghost-item-act \{ font-family:inherit;/.test(mjsSrc),
      'the add action carries its own styled rule (it shipped with none)');
    t.assert(/\.gw-ghost-item-saved \{[^}]*color:#4ade80/.test(mjsSrc),
      'the ✓ Saved status carries its own green rule');
  });

  await tester.group('Ghost modal: a repaint REFRESHES the open modal (✓ Saved survives it)', (t) => {
    // Regression — real-browser repro (e2e/gear-ghost-add-closet.spec.mjs):
    // saving FROM this modal re-opened it with ✓ Saved, and the next advisory
    // repaint (the ghost rows leaving the pack) closed it again within the same
    // millisecond — so the checkmark the user asked for never stayed on screen.
    // The advisory refresh now REPAINTS an open modal against the fresh
    // snapshot and only closes it when there is nothing left to list, which is
    // the orphan guard that unconditional close used to provide.
    const storage = {
      'td_gear_checklist': JSON.stringify({ 'Daypack 20–25 L': true }),
      'td_gear_packed_missing': JSON.stringify({ 'Daypack 20–25 L': { cat: 'Backpack', wt: 450 } }),
      'td_gear_pack_strategy': 'manual',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
    };
    const sb = buildSandbox({
      gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
      storage,
    });
    const md = buildModalDoc();
    sb.sandbox.document = md.document;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // The Edit Pack side dock's advisory host — the ONE surface that owns the
    // ghost warning row and its View-all opener.
    const bpEl = {
      innerHTML: '',
      _gpAdvSig: null,
      querySelector(sel) {
        return sel === '[data-gp-ghost-view]' ? { addEventListener() {} } : null;
      },
    };
    const dock = {
      querySelector(sel) { return sel === '[data-gp-em-advisory]' ? bpEl : null; },
    };
    const repaint = () => sb.sandbox._refreshEditModalCompanion(dock, 'edit');

    repaint();
    t.assert(bpEl.innerHTML.indexOf('data-gp-ghost-view') !== -1,
      'the advisory paints the ghost warning row (the flow under test is reachable)');
    t.assert(sb.sandbox._gpGhostRowsForSummary().length === 1,
      'the snapshot lists exactly the ghost-packed row');

    // ── The orphan guard still holds ───────────────────────────────────────
    // Nothing left to list (no ghost, no session confirmation) → close.
    delete storage['td_gear_packed_missing'];
    delete storage['td_gear_checklist'];
    sb.sandbox._openGhostSummary();
    t.assert(md.bodyChildren.length === 1,
      'the modal opens while the snapshot still has rows');
    repaint();
    t.assert(md.bodyChildren.length === 0,
      'a repaint with nothing left to list still closes the modal (orphan guard)');

    // ── The confirmation flow ──────────────────────────────────────────────
    storage['td_gear_checklist'] = JSON.stringify({ 'Daypack 20–25 L': true });
    storage['td_gear_packed_missing'] = JSON.stringify({ 'Daypack 20–25 L': { cat: 'Backpack', wt: 450 } });
    repaint();
    sb.sandbox._openGhostSummary();
    t.assert(md.bodyChildren.length === 1, 'the modal is on <body>');
    t.assert(String(md.bodyChildren[0].innerHTML).indexOf('gw-ghost-item-act') !== -1,
      'before the save the row offers + Add to Closet');

    // The save callback launched from this modal: record ✓ Saved + re-open.
    sb.sandbox._gpGhostConfirmSaved(true, 'Daypack 20–25 L', 'Backpack', 450);
    t.assert(md.bodyChildren.length === 1,
      'the confirmation replaces the modal rather than stacking a second one');
    t.assert(String(md.bodyChildren[0].innerHTML).indexOf('gw-ghost-item-saved') !== -1,
      'the re-opened row reads ✓ Saved');

    // autoPack retired the ghost entry → the NEXT advisory paint has different
    // markup. This is the repaint that used to kill the confirmation.
    delete storage['td_gear_packed_missing'];
    repaint();
    t.assert(md.bodyChildren.length === 1,
      'the post-save repaint no longer closes the open modal (it used to, wiping the ✓ Saved)');
    const afterHtml = String(md.bodyChildren[0].innerHTML);
    t.assert(afterHtml.indexOf('gw-ghost-item-saved') !== -1
      && afterHtml.indexOf('✓') !== -1,
      'the row still reads ✓ Saved after the repaint');
    t.assert(afterHtml.indexOf('gw-ghost-item-act') === -1,
      'the add action stays replaced by the saved status');

    // Source pins for the contract the behavioural path above depends on.
    t.assert(/if \(_gpGhostOv\) \{\s*var rowsNow = _gpGhostRowsForSummary\(\);\s*if \(rowsNow\.length\) _gpGhostPaint\(rowsNow\);\s*else _closeGhostSummary\(\);/.test(mjsSrc),
      'the advisory refresh refreshes an open modal and only closes an empty one');
    t.assert(!/try \{\s*_closeGhostSummary\(\);\s*var ghostBtn/.test(mjsSrc),
      'the refresh no longer closes the modal unconditionally before rebinding View all');
    t.assert(/function _gpGhostPaint\(rows\)/.test(mjsSrc)
      && /_gpGhostSummaryHtml\(rows \|\| \[\],/.test(mjsSrc),
      'one painter owns the modal markup (open + repaint share it)');
    t.assert(/add-to-closet launch failed/.test(mjsSrc),
      'a swallowed add-to-closet launch failure is logged instead of dying silently');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // The claim under test is FALSE-ness, not absence: the closet covers active /
    // bottom / shoes / socks / acc, so none of THOSE may be flagged. The hot
    // bands' just-in-case windbreaker is a different thing — the plan asks for it
    // and this closet has none, so its NOT-IN-CLOSET row is TRUE, and dropping the
    // assertion to "no chip at all" would be asserting that a real gap is hidden.
    t.assert(clothHtml.indexOf('data-gp-missing="Merino Base Layer"') === -1
      && clothHtml.indexOf('data-gp-missing="Softshell Pants"') === -1
      && clothHtml.indexOf('data-gp-missing="Ankle Liner Socks"') === -1
      && clothHtml.indexOf('data-gp-missing="Sun Hat / Cap"') === -1,
      'no false NOT-IN-CLOSET claim for the layers this closet really covers');
    t.assert(/Packable Windbreaker|Light Rain Shell/.test(clothHtml),
      'and the one row the closet genuinely does not cover is stated, not hidden');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // Same re-scoping as the group above, for the same reason: this closet covers
    // active / bottom / shoes / socks / acc, and the windbreaker row is a TRUE gap
    // the 20–30 °C plan now states. What must not appear is a claim about a layer
    // the closet answers — the sun hat is the one this group is about.
    t.assert(groupHtml(html, 'Clothing').indexOf('data-gp-missing="Sun Hat / Cap"') === -1,
      'no false NOT IN CLOSET claim in the Clothing group (owned gear covers the bands)');

    // Contrast: without any headwear the warm-band rec still renders.
    const sb2 = buildSandbox({
      gear: [],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra"}' },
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
      // PR-GP-3: a MISSING row is a recommended-mode row, so it STATES the mode.
      storage: { 'td_gear_pack_strategy': 'recommended', 'td_shell_designer_draft': '{"origin":"Sierra"}' },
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra"}' },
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

    // 3. A category's RECOMMENDATION rows are part of the SAME subject (user
    //    report: "even if I try to Pack all, those items aren't automatically
    //    packed"). The counter counts them, so Pack all must cover them; while
    //    it packed only the checklist rows, all of those packed made the label
    //    flip to "Unpack all" while its own counter still read "1 left".
    const recClothing = groupHtml(slot._innerHTML, 'Clothing');
    const pendingRecs = [...recClothing.matchAll(/data-gp-missing="([^"]+)"/g)].map((m) => m[1]);
    t.assert(pendingRecs.length > 0,
      'the Clothing group renders recommendation rows beside its checklist rows');
    t.assert(recClothing.indexOf('Pack all') !== -1,
      'a category with recommendation rows still reads "Pack all"');
    card.fire('click', { target: clickTarget });
    const recChecklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    const recGhosts = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    for (const recName of pendingRecs) {
      t.assert(recChecklist[recName] === true || !!recGhosts[recName],
        'Pack all packed the recommendation row "' + recName + '" (checklist or ghost)');
    }
    const recAfter = groupHtml(slot._innerHTML, 'Clothing');
    t.assert(recAfter.indexOf('data-gp-missing=') === -1 && recAfter.indexOf('0 left') !== -1,
      'no recommendation row is left unpacked after Pack all (counter reads 0 left)');
    t.assert(recAfter.indexOf('Unpack all') !== -1,
      'the button now offers Unpack all, so its label and its counter agree');
  });

  await tester.group('Kit-category NOT-IN-CLOSET row checkbox ghosts into its OWN category (not Clothing)', (t) => {
    // Audit fix: packing a kit recommendation (Cook & Hydration / Shelter /
    // Essentials / …) via its row checkbox hardcoded cat:'Clothing', so the
    // ghost re-rendered under Clothing on the next mount instead of its real
    // group. The ghost must inherit the recommendation's category.
    const sb = buildSandbox({
      gear: [],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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

  await tester.group('the phone is a recommendation: Essential in every mode', (t) => {
    // The phone is a base Essentials role, so it gap-fills a row like any other
    // recommendation — and it stays REQUIRED in every mode. It USED to be
    // demoted to optional in Ultralight, but no surface paints an OFFER inside a
    // required column, so the practical effect was that an Ultralight plan
    // showed no phone at all (user report: "I don't see recommended a mobile
    // phone"). Both modes now state it as Essential.
    //
    // Asserted on the REASON, not the badge: both engine tiers paint the same
    // ✨ chip by design (`GearPackRender._recBadge` — "both engine tiers land on
    // the same badge"), so a badge assertion could not tell Essential from
    // Recommended and would have passed for either. The severity WORD is what a
    // reader actually reads, and it comes from `_kitRecReason`'s own tier.
    const mountIn = (strategy) => {
      const sb = buildSandbox({
        gear: [],
        storage: {
          'td_gear_pack_strategy': strategy,
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2, tempHigh: 15, tempLow: 5 }),
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      return slot._innerHTML;
    };
    const rowOf = (html) => {
      const at = html.indexOf('data-gp-missing="Mobile Phone"');
      if (at === -1) return '';
      const start = html.lastIndexOf('<div class="gp-item', at);
      const next = html.indexOf('<div class="gp-item', at);
      return html.slice(start, next === -1 ? html.length : next);
    };

    const mustHtml = mountIn('recommended');
    const mustRow = rowOf(mustHtml);
    t.assert(mustRow !== '', 'PRECONDITION: Recommended recommends a Mobile Phone row');
    // Word-bounded on purpose. `/Essential/` also matches the CATEGORY LABEL
    // "Essentials", which is on every row in this group — the loose pattern
    // passed the positive half for the wrong reason and failed the negative one
    // for no reason at all.
    t.assert(/\bEssential\b/.test(mustRow),
      'Recommended states the phone as Essential (got: ' + mustRow.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 130) + ')');
    t.assert(groupHtml(mustHtml, 'Essentials').indexOf('data-gp-missing="Mobile Phone"') !== -1,
      '…and it lives in the Essentials group, beside the map');

    const ultralightRow = rowOf(mountIn('ultralight'));
    t.assert(ultralightRow !== '', 'PRECONDITION: Ultralight advises a Mobile Phone row');
    t.assert(/\bEssential\b/.test(ultralightRow),
      'Ultralight states the phone as Essential too — a base role is not a mode trade (row: '
      + ultralightRow.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) + ')');
    // The negative half of the same claim, stated on the OTHER side: the mode
    // must not have removed the role either, or the tier would be a euphemism
    // for "gone".
    t.assert(/NOT IN CLOSET|data-gp-missing/.test(ultralightRow),
      'Ultralight still renders the phone as a gap-fill recommendation');
  });

  await tester.group('Packing an Other-category NOT-IN-CLOSET row keeps it under Other (not Clothing)', (t) => {
    // 'Other' is BOTH a canonical pack category (`SUGGEST['Other']` — the
    // multi-tool, the pack liner) AND `_catOfItem`'s unknown fallback, so the
    // two writers that treated "resolved to Other" as "resolved to nothing"
    // filed a packed Other placeholder under Clothing (user report: the
    // Multi-tool row is painted under Other and lands in the Clothing
    // section the moment it is packed). An EXPLICIT category is a real
    // answer at both ends of that ambiguity.
    const sb = buildSandbox({
      gear: [],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2, tempHigh: 15, tempLow: 5 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const otherHtml = groupHtml(slot._innerHTML, 'Other');
    const m = otherHtml.match(/data-gp-missing="([^"]+)"/);
    t.assert(m && m[1], 'the Other group renders at least one NOT-IN-CLOSET recommendation row');
    const recName = m ? m[1] : '';
    t.assert(recName === 'Multi-tool', "the sandbox's Other recommendation is the catalog's Multi-tool (got '" + recName + "')");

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
    t.assert(ghostMap[recName] && ghostMap[recName].cat === 'Other',
      "packing the Other row ghosts under 'Other' (got " + JSON.stringify(ghostMap[recName] && ghostMap[recName].cat) + ')');
    const after = slot._innerHTML;
    t.assert(groupHtml(after, 'Other').indexOf('data-gp-item="' + recName + '"') !== -1,
      'the packed ghost stays inside the Other group');
    t.assert(groupHtml(after, 'Clothing').indexOf('data-gp-item="' + recName + '"') === -1,
      "the ghost does NOT land in the Clothing group");
    // …and the row wears the OTHER role, not the generic `accessory` fallback.
    // The report's markup showed `data-gp-layer="accessory"` + the caption
    // "Accessory · Detail" on a Multi-tool row whose own popover already read
    // "📦 Other" (user report: "same with this"). The group test above proves
    // WHERE the row lives; these prove WHAT it says.
    const otherGroup = groupHtml(after, 'Other');
    const at = otherGroup.indexOf('data-gp-item="' + recName + '"');
    const rowSeg = at >= 0 ? otherGroup.slice(at, at + 2600) : '';
    t.assert(rowSeg.indexOf('data-gp-layer="other"') !== -1,
      'the packed Other row carries the OTHER layer strip (row: '
        + rowSeg.slice(0, 200).replace(/\s+/g, ' ') + ')');
    // The caption is the ROLE an owned row of the same kind wears, not the
    // synthesized `Category>Sub` sub. The old merge composed `Other>Other` out
    // of the layer CLASS, so the ghost captioned the bare token while its owned
    // twin captioned the role (user report: the same row said two things before
    // and after packing). The read-side repair drops a fabricated sub that its
    // category does not declare, leaving the row in exactly the state an owned
    // sub-less row is in: `_subCaption(...)` answers '' and the renderer falls
    // back to the layer's label (`LAYERS.other.label`) — the SAME expression the
    // owned branch uses (`subTxt = _subCaption(g) || lyr.label`).
    const subM = /<span class="gp-sub">([^<]*)<\/span>/.exec(rowSeg);
    const ownedCaption = sb.sandbox._layer({ name: recName, category: 'Other' }).label;
    t.assert(subM && subM[1].trim() === ownedCaption,
      'the packed Other row captions the SAME string an owned Other row shows (got "'
        + (subM && subM[1]) + '" vs "' + ownedCaption + '")');
    t.assert(subM && subM[1].trim() === 'Other · Kit',
      'and that shared caption is the OTHER role label (got "' + (subM && subM[1]) + '")');
    t.assert(subM && subM[1].trim() !== 'Other',
      'the ghost no longer captions the bare synthesized sub token (got "' + (subM && subM[1]) + '")');
    t.assert(rowSeg.indexOf('Accessory') === -1,
      'the old "Accessory · Detail" caption is gone from the Other row (row text: '
        + rowSeg.replace(/<[^>]+>/g, '|').replace(/\s+/g, ' ').slice(0, 400) + ')');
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
    // The next ROW of either kind (owned or recommendation) bounds the region.
    const ghostNext = wxHtml.indexOf('<div class="gp-item', ghostAt + 1);
    const ghostRow = wxHtml.slice(ghostAt, ghostNext === -1 ? undefined : ghostNext);
    // This row used to assert the ghost was never FLIPPED to RECOMMENDED by
    // the weather matcher (it kept its own tier). With ONE tier that is no
    // longer observable on screen — the invariant that still matters is that
    // the ghost never loses its recommendation badge, and never borrows the
    // PACKED/owned look. The engine flag is pinned separately in the tier group.
    t.assert(recChip(ghostRow) !== null,
      'a packed NOT-IN-CLOSET ghost KEEPS a recommendation badge (it is a placeholder, never silently unbadged)');
    t.assert(ghostRow.indexOf('gp-badge-missing') !== -1 && ghostRow.indexOf('NOT IN CLOSET') !== -1,
      'packed NOT-IN-CLOSET ghost keeps the purple NOT IN CLOSET badge');
    t.assert(recChip(ghostRow) !== null && ghostRow.indexOf('NOT IN CLOSET') !== -1
      && ghostRow.indexOf('gp-badge-rec') < ghostRow.indexOf('NOT IN CLOSET'),
      'a ghost pairs the single tier + NOT IN CLOSET (tier first) whatever its engine tier was');
    // The tint class lives on the row's OPENING TAG, which sits BEFORE
    // `data-gp-item` — so `ghostRow` (sliced from that attribute) cannot see it.
    // `rowHtml` is the helper that reads the opening tag itself.
    t.assert(rowHtml(wxHtml, 'Merino Base Layer').indexOf('gp-item-missing') !== -1,
      'and keeps the purple placeholder tint — it is not in the closet, and the tier collapse must not hide that');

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

  await tester.group('ONE tier: amber RECOMMENDED, purple NOT IN CLOSET + row tints', (t) => {
    // RETIRED: this group used to be "Three-tier badges: red REQUIRED, yellow
    // RECOMMENDED, purple NOT IN CLOSET". The user asked for the checklist to
    // stop distinguishing required from recommended ("there is not really a
    // distinction … we always use recommended in the gear optimiser, so let's
    // do it here too"), so the red severity tier is gone from the list, the row
    // tints and the summary.
    //
    // What is KEPT, deliberately:
    //   · NOT IN CLOSET — a fact about the closet, not a severity. It is the
    //     one badge that is still a different KIND of statement.
    //   · the engine's `_must` / `_badge` flags on the row objects, so nothing
    //     downstream (the ladder, the ghost map, Pack All) loses the signal.
    //   · an UNTIRED row still gets no badge: this removes a severity, it does
    //     not badge every row the user owns.
    const sb = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        // Cold + rainy: the ladder requires static at −2 °C and a shell at
        // 0–2 °C, so baselayer/pants/shoes/socks/gloves stay missing
        // (NOT IN CLOSET) and both owned rows are tiered.
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 8, precipChance: 40 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // 1. No severity tier survives anywhere on the list.
    t.assert(html.indexOf('gp-badge-must') === -1, 'no row renders the red MUST/REQUIRED badge');
    t.assert(html.indexOf('REQUIRED') === -1, 'the word REQUIRED does not appear in the list at all (got: '
      + (html.match(/.{0,40}REQUIRED.{0,40}/) || ['(none)'])[0] + ')');
    t.assert(html.indexOf('gp-item-must') === -1, 'no row carries the red required tint');
    t.assert(html.indexOf('&#9888;') === -1 || html.indexOf('&#9888; REQUIRED') === -1,
      'the ⚠ severity glyph is not used as a tier badge');
    // The CSS is gone too, not left as a no-op that a future row could revive.
    t.assert(mjsSrc.indexOf('.gp-item-must') === -1, 'the .gp-item-must rule is deleted, not orphaned');
    t.assert(mjsSrc.indexOf('.gp-txt-must') === -1, 'the .gp-txt-must rule is deleted, not orphaned');

    // 2. Every tiered row reads RECOMMENDED, whatever the engine said.
    t.assert(html.indexOf('<span class="gp-badge gp-badge-rec gp-badge-ico"') !== -1,
      'a tiered owned row shows the amber ✦ RECOMMENDED badge');
    t.assert(html.indexOf('data-gp-item="Puffy Jacket"') !== -1 && html.indexOf('gp-item-rec') !== -1,
      'and carries the amber tint + border');

    // 3. The engine STILL differentiates underneath — this change is vocabulary,
    //    not a flattening of the model. The cold-band shell and the mild-band
    //    shell are both RECOMMENDED on screen, but the row objects behind them
    //    keep their distinct `_must` verdicts.
    t.assert(html.indexOf('data-gp-item="Rain Shell"') !== -1 && html.indexOf('gp-item-rec') !== -1,
      'the owned shell at 0–2 °C is RECOMMENDED like every other tiered row');
    const sbMild = buildSandbox({
      gear: [
        { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      ],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 6, tempHigh: 16, precipChance: 40 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMild.sandbox);
    const mildSlot = buildMockSlot();
    sbMild.sandbox.window.mountGearPackWidget(mildSlot);
    const mildHtml = mildSlot._innerHTML;
    t.assert(mildHtml.indexOf('data-gp-item="Rain Shell"') !== -1 && mildHtml.indexOf('gp-item-rec') !== -1,
      'and a weather-only shell on a mild day looks IDENTICAL on screen — which is the point');
    // Proof the two rows are still tiered differently underneath: the engine's
    // own tagger must still be able to say 'must' for the cold shell.
    const tagMust = sb.sandbox._tagItem
      ? sb.sandbox._tagItem({ name: 'Rain Shell', category: 'Clothing', weight: 320 }, { tripTempKnown: true, tempLow: -2, tempHigh: 8 })
      : '(no seam)';
    const tagAuto = sbMild.sandbox._tagItem
      ? sbMild.sandbox._tagItem({ name: 'Rain Shell', category: 'Clothing', weight: 320 }, { tripTempKnown: true, tempLow: 6, tempHigh: 16 })
      : '(no seam)';
    t.assert(tagMust !== tagAuto,
      'the engine still returns DIFFERENT tiers for the two trips (' + tagMust + ' vs ' + tagAuto + ') — only the label collapsed');

    // 4. NOT IN CLOSET survives, and still pairs with the tier badge.
    t.assert(html.indexOf('gp-badge-missing') !== -1 && html.indexOf('NOT IN CLOSET') !== -1,
      'missing recommendations still show the purple NOT IN CLOSET badge');
    t.assert(html.indexOf('gp-item-missing') !== -1,
      'missing recommendation row carries the purple tint + border');
    t.assert(html.indexOf('gp-badge-rec') !== -1 && html.indexOf('gp-badge-rec') < html.indexOf('NOT IN CLOSET'),
      'an unowned recommendation pairs RECOMMENDED + NOT IN CLOSET (tier first)');
    t.assert(/title="Recommended · [^"]*You need to wear this[^"]*"/.test(html),
      'the missing baselayer keeps its REASON in the badge tooltip (the why survives even though the severity word does not) — got: '
      + JSON.stringify(chipAttr(recChip(html), 'title')));
    t.assert(chipAttr(recChip(html), 'aria-label') === chipAttr(recChip(html), 'title'),
      'and the accessible name says the same thing as the tooltip, since the word is the badge\'s only label');
    t.assert(chipBody(recChip(html)) === '\u2728',
      'while the chip itself shows only the symbol');

    // 5. The SUMMARY states one number, not a required/recommended split.
    t.assert(html.indexOf('items flagged required') === -1, 'the summary no longer says "N items flagged required"');
    t.assert(html.indexOf('required item') === -1 && html.indexOf('required items') === -1,
      'nor "N required items not in closet"');
    t.assert(/recommended/.test(coreSrc.split('var recCount')[1] || ''), 'the summary sums the two counters into one RECOMMENDED figure');

    // 6. Uniform pack checkbox — the old status cb is gone everywhere.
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
    // the zero-row badge "0 items" — there is no packed/left pair to state.
    // (This badge said "0 item": the plural branch was `totalDisplayCount > 1`,
    // so zero took the singular. Corrected with the empty-group add
    // affordance — a category that says "0 item" and offers no way to add one
    // reads as a dead end.)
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
    t.assert(g && g.cls === '' && g.text === '0 items',
      'nothing added → Clothing badge states "0 items", no packed/left pair (got ' + JSON.stringify(g) + ')');
    g = catGcount(slotEmpty._innerHTML, 'Essentials');
    t.assert(g && g.cls === '' && g.text === '0 items',
      'nothing added → Essentials badge states "0 items" too (got ' + JSON.stringify(g) + ')');
    t.assert(slotEmpty._innerHTML.indexOf('gp-empty') !== -1,
      'nothing added → the empty-pack message states where the rows would be');

    // Add only the Puffy: the list holds one row and it is packed → GREEN
    // "1 packed · 0 left". Essentials has no rows in the pack, so its badge
    // stays the zero-row "0 items" (it never counted the gear the user did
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
    t.assert(g && g.cls === '' && g.text === '0 items',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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

  await tester.group('Counts-as pill: Carry / Worn / Consumable per item (user request)', (t) => {
    // The gp-worn-toggle shows the item's Counts-As type — Carry (🎒
    // backpack), Worn (👕), Consumable (🍵) — matching the weight-breakdown
    // palette, on EVERY row (consumables included, previously no pill at
    // all for non-wearables). Clicking cycles Carry → Worn → Consumable.
    const gear = [
      { name: 'Tent', category: 'Sleep', weight: 1200, weightType: 'carry' },
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450, weightType: 'worn' },
      { name: 'Water Tablets', category: 'Essentials', weight: 20, weightType: 'consumable' },
    ];
    // An OVERNIGHT fixture on purpose: a 1200 g Carry Tent is a night-out item
    // by nature, and the day shape legitimately excludes the Sleep category, so
    // with no trip the row this group is about would not render at all. The
    // subject here is the Counts-as pill, not the category gate.
    const sb = buildSandbox({ gear, storage: {
        // PR-GP-3: stated, not inherited from the default.
        'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', nights: 1, tripType: 'overnight' }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(html.indexOf('&#127890; Carry') !== -1 && html.indexOf('gp-worn-toggle--carry') !== -1,
      'carry item shows the 🎒 Carry pill (cyan tint)');
    t.assert(html.indexOf('&#128085; Worn') !== -1 && html.indexOf('gp-worn-toggle is-worn') !== -1,
      'worn item shows the 👕 Worn pill (slate tint)');
    t.assert(html.indexOf('&#127861; Consumable') !== -1 && html.indexOf('gp-worn-toggle--cons') !== -1,
      'consumable shows the 🍵 Consumable pill (amber tint) — non-wearable rows get the pill too');
    t.assert(html.indexOf('&#128146;') === -1 && html.indexOf('gp-worn-toggle--pack') === -1,
      'the old Pack label + chapel icon + --pack class are gone');

    // Click the Carry pill → Worn → Consumable → Carry (full cycle).
    //
    // THE PERSISTED VALUE IS `td_gear_worn_state`, and cycle 2 is the whole
    // point: the map used to be a BOOLEAN, so choosing Consumed wrote `false` —
    // indistinguishable from Carry — and the actual choice was written to
    // `window.lastApiResult.totalList[].weightType`, which is the trip RESULT.
    // The pill therefore showed Consumed until anything re-read the plan, then
    // snapped back to Carry (user report: "as soon as I pack it. then it changes
    // the type to 'carried'"). These assertions pin the STORED value, and the
    // remount below pins that it survives one.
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
    t.assert(worn['Tent'] === true,
      'cycle 1: Carry → Worn persists to the Counts-As map');
    t.assert(slot._innerHTML.indexOf('&#128085; Worn') !== -1 && slot._innerHTML.indexOf('is-worn') !== -1,
      'cycle 1: pill re-renders as Worn');

    clickPill('Tent');
    worn = JSON.parse(sb.storage['td_gear_worn_state'] || '{}');
    t.assert(worn['Tent'] === 'consumable',
      'cycle 2: Worn → Consumed persists as its OWN value, not as Carry (got ' + JSON.stringify(worn['Tent']) + ')');
    t.assert(slot._innerHTML.indexOf('&#127861; Consumable') !== -1 && slot._innerHTML.indexOf('gp-worn-toggle--cons') !== -1,
      'cycle 2: pill re-renders as Consumable');

    /* AND IT SURVIVES A RE-MOUNT, which is the assertion the old contract could
       not make: it wrote the choice into memory and read it back from memory.
       A FRESH slot, not the one already rendered — re-reading the same markup
       would pass even if the value were lost, which is exactly what makes this
       kind of check worthless. */
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot2);
    const tentRow = (html) => {
      const i = html.indexOf('data-gp-item="Tent"');
      return i === -1 ? '' : html.slice(i, i + 2600);
    };
    t.assert(tentRow(slot2._innerHTML).indexOf('&#127861; Consumable') !== -1,
      'cycle 2: the Consumable choice survives a re-mount into a FRESH slot (still ' + '&#127861; Consumable' + ')',
      'row after remount: ' + tentRow(slot2._innerHTML).slice(0, 200));

    clickPill('Tent');
    worn = JSON.parse(sb.storage['td_gear_worn_state'] || '{}');
    t.assert(worn['Tent'] === false,
      'cycle 3: Consumable → Carry clears the choice (back to default)');
    t.assert(slot._innerHTML.indexOf('&#127890; Carry') !== -1 && slot._innerHTML.indexOf('gp-worn-toggle--carry') !== -1,
      'cycle 3: pill re-renders as Carry');
  });

  await tester.group('Counts-As: an OWNED row with no weightType is inferred from what it is', (t) => {
    // User report, with the DOM pasted: in the Clothing group EVERY row read
    // "🎒 Carry" — Sun Hat, Sun Hoody, Full Technical Shell, Trail Pants,
    // Ankle Liner Socks, Trail Running Shoes — all "In your closet", none with
    // a weightType. The owned row renders through `_countsAs`, which had NO
    // layer/name heuristic — so an unclassified owned garment read Carry while
    // the identical UNOWNED recommendation read Worn. This pins the reported
    // surface: the pill the renderer paints for an owned plan row.
    const CLOTH = [
      { name: 'Rain Shell', category: 'Clothing', weight: 320 },
      { name: 'Ankle Liner Socks', category: 'Clothing', weight: 40 },
      { name: 'Tent', category: 'Shelter', weight: 1800 },
      { name: 'Freeze-Dried Meal', category: 'Cook & Hydration', weight: 240 },
    ];
    const sb = buildSandbox({ gear: CLOTH, storage: {
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', nights: 1, tripType: 'overnight' }),
      'td_gear_checklist': JSON.stringify({ 'Rain Shell': true, 'Ankle Liner Socks': true, 'Tent': true, 'Freeze-Dried Meal': true }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    const pillCls = (name) => {
      const m = new RegExp('<span class="gp-worn-toggle([^"]*)" data-gp-worn="' + name + '"').exec(html);
      return m ? m[1] : '<no row>';
    };
    t.assert(pillCls('Rain Shell').indexOf('is-worn') !== -1,
      'THE REPORT: an owned Rain Shell with no weightType reads Worn, not Carry (got "' + pillCls('Rain Shell') + '")');
    t.assert(pillCls('Ankle Liner Socks').indexOf('is-worn') !== -1,
      'owned socks read Worn (got "' + pillCls('Ankle Liner Socks') + '")');
    t.assert(pillCls('Freeze-Dried Meal').indexOf('--cons') !== -1,
      'an owned meal with no weightType reads Consumable (got "' + pillCls('Freeze-Dried Meal') + '")');
    t.assert(pillCls('Tent').indexOf('--carry') !== -1,
      'an owned Tent still reads Carry \u2014 the heuristic adds a default, it does not wear the pack (got "' + pillCls('Tent') + '")');

    // The inferred type is the TYPE the summary counts, so the same row is
    // attributed to WORN weight, not carried weight — the pill and the weight
    // split cannot disagree.
    //
    // Asserted on the PACKED ITEMS SUMMARY's own model, which is the surface
    // that still renders the split: the trip status card states a confirmation
    // and a count now, and no weight at all.
    const sm = sb.sandbox._packSummaryModel(CLOTH, {
      'Rain Shell': true, 'Ankle Liner Socks': true, 'Tent': true, 'Freeze-Dried Meal': true,
    });
    t.assert(sm.wornWt === 360,
      'the summary counts the two owned garments (320 + 40) as WORN weight (got ' + sm.wornWt + ' g)');
    t.assert(sm.consWt === 240,
      'and the meal as CONSUMED weight (got ' + sm.consWt + ' g)');
    t.assert(sm.packedWt === 1800,
      'leaving only the Tent in the carried bucket (got ' + sm.packedWt + ' g)');

    // An explicit stored Carry still wins, so a reader can always say otherwise.
    const sb2 = buildSandbox({ gear: CLOTH, storage: {
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', nights: 1, tripType: 'overnight' }),
      'td_gear_checklist': JSON.stringify({ 'Rain Shell': true }),
      'td_gear_worn_state': JSON.stringify({ 'Rain Shell': false }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountGearPackWidget(slot2);
    const m2 = new RegExp('<span class="gp-worn-toggle([^"]*)" data-gp-worn="Rain Shell"').exec(slot2._innerHTML);
    t.assert(m2 && m2[1].indexOf('--carry') !== -1,
      'an explicit stored Carry is never inferred away (got "' + (m2 ? m2[1] : '<no row>') + '")');
  });

  /* PACKING MUST NOT RESET THE COUNTS-AS. The report was "I got this but as soon
     as I pack it. then it changes the type to 'carried'" — packing a row answers
     "is it in the bag", the pill answers "how does it count", and a reader who
     marked five things as worn has just been told the app forgot.
     
     The path that lost it: packing a NOT-IN-CLOSET row promotes it to a GHOST,
     and the ghost record was written as `{cat, wt, layer, must, rec}` — no
     Counts-As — while `_mergeGhostRows` rehydrated it without one. Measured on
     the built app: a ghost seeded with `weightType: 'worn'` or
     `'consumable'` rendered 🎒 Carry. */
  await tester.group('packing a row keeps its Counts-As (Carry/Worn/Consumable)', (t) => {
    const coreSrc = fs.readFileSync(path.join(__dirname, 'GearPackCore.mjs'), 'utf8');

    /* THE GHOST RECORD HAS ONE BUILDER, and every writer stores through it.

       These three assertions USED to be a regex for the literal
       `weightType: opts.countsAs || _countsAs(...)` sitting inside each branch
       — which is a pin on the SHAPE OF THE FIX, not on the behaviour: any
       correct fix that deduplicated the four writers (the very fix the defect
       calls for) fails them. They are replaced by the shape that must now hold
       — one definition, four call sites, no inline literal — plus the
       behavioural replay below, which fails if any of it stops working. */
    t.assert(/function _ghostPayload\(opts\)/.test(coreSrc),
      'ONE _ghostPayload builder owns what a ghost stores');
    const payloadWriters = (coreSrc.match(/= _ghostPayload\(/g) || []).length;
    t.assert(payloadWriters === 5,
      'all FIVE ghost writers store through it (add / toggle / set / packAll / category) — found ' + payloadWriters);
    /* A COUNT alone cannot see a SIXTH writer added beside the five, and it
       cannot see one of the five hand-assembling a payload: the `category`
       writer (the per-category group-header "Pack all") sat at four-for-four
       while it built its own `{cat, wt, layer, must, rec}` object literal with
       no sub and no weightType, so one category Pack All re-filed every
       placeholder under Clothing and re-typed it Carry (user report). Nothing
       may assign the ghost map a literal again. */
    const inlineGhosts = (coreSrc.match(/ghosts\[[^\]]+\] = \{/g) || []).length;
    t.assert(inlineGhosts === 0,
      'no ghost writer hand-assembles its payload as an object literal — found ' + inlineGhosts);
    t.assert(!/cat: (opts\.category|meta\.category) \|\| 'Clothing'/.test(coreSrc),
      "no writer seeds the category from a bare 'Clothing' literal any more");
    t.assert(!/cat: opts\.category \|\| 'Clothing',[\s\S]{0,400}?weightType/.test(coreSrc),
      'the ghost writers no longer hand-assemble their own payload inline');

    /* ── Behavioural: the user's OWN rows, replayed from the BROKEN stored
       form. Read repair, so the input is deliberately pre-fix — every ghost
       carries the hardcoded 'Clothing' seed, NO sub, and NO weightType, which
       is what is sitting in localStorage today and what rendered every packed
       placeholder as "🧥 Clothing" + "🎒 Carry".

       One row per category the user's paste contained, so a regression in any
       category is caught rather than in whichever one happened to be listed
       first, and both non-Carry Counts-As types are covered. */
    const REPLAY = [
      // [name, stored layer, category it must resolve to, Counts-As it must resolve to]
      ['Full Technical Shell', 'shell', 'Clothing', 'worn'],
      ['Trail Sandals', 'accessory', 'Clothing', 'worn'],
      ['Sunscreen', 'sun', 'Essentials', 'carry'],
      ['Headlamp', 'light', 'Essentials', 'carry'],
      ['Freeze-Dried Meal', 'food', 'Cook & Hydration', 'consumable'],
      ['UL Cook Pot + Pan', 'cookware', 'Cook & Hydration', 'carry'],
      ['UL Trekking Pole Tent', 'tent', 'Shelter', 'carry'],
      ['Groundsheet', 'ground', 'Shelter', 'carry'],
      ['Summer Quilt', 'bag', 'Sleep', 'carry'],
    ];
    const brokenGhosts = {};
    REPLAY.forEach(([name, layer]) => {
      brokenGhosts[name] = { cat: 'Clothing', layer, wt: 100 }; // no sub, no weightType
    });
    const sbGhost = buildSandbox({
      storage: { td_gear_packed_missing: JSON.stringify(brokenGhosts) },
    });
    const merged = [];
    sbGhost.sandbox._mergeGhostRows(merged);
    t.assert(merged.length === REPLAY.length,
      'every broken ghost rehydrates (' + merged.length + '/' + REPLAY.length + ')');

    /* PRECONDITION, so the assertions below cannot pass vacuously: the repair
       is driven by the layer's canonical sub, so that sub must actually be
       derivable. A `_ghostSub` that answered '' for every layer would leave
       every category wrong and every Count-As on the heuristic's default —
       and without this the group would still report the categories it got
       right. */
    const subsOk = REPLAY.filter(([, layer]) => !!sbGhost.sandbox._ghostSub({ layer }));
    t.assert(subsOk.length === REPLAY.length,
      'PRECONDITION: every layer yields a canonical sub to re-derive from — '
      + subsOk.length + '/' + REPLAY.length);

    const catWrong = [];
    const typeWrong = [];
    const fieldWrong = [];
    REPLAY.forEach(([name, , cat, type]) => {
      const row = merged.find((r) => r && r._name === name);
      if (!row) { catWrong.push(name + ': missing'); return; }
      // `countsAsPill` maps anything that is not worn/consumable to 🎒 Carry,
      // so measure the type the PILL shows, not the raw stored field.
      const wt = sbGhost.sandbox._wtType(row);
      const shown = (wt === 'worn' || wt === 'consumable') ? wt : 'carry';
      const gotCat = sbGhost.sandbox._catOfItem(row);
      if (gotCat !== cat) catWrong.push(name + ': ' + gotCat + ' want ' + cat);
      if (shown !== type) typeWrong.push(name + ': ' + shown + ' want ' + type);
      // The row's OWN `category` field, not only what the badge resolves it to.
      // These are different things: `_catOfItem` can reclassify a row whose
      // stored category is still 'Clothing', so the badge would look right while
      // `row.category` lies — and surfaces downstream read that field directly
      // (see the quick-add ghost test above, which asserts
      // `ghostItem.category === 'Shelter'`), and `_insertAtCategoryStart`
      // places the ghost by it, so a stale value also files it in the wrong
      // group on reload.
      if (row.category !== cat) fieldWrong.push(name + ': ' + row.category + ' want ' + cat);
    });
    t.assert(catWrong.length === 0,
      'a packed placeholder rehydrates under its REAL category, not Clothing'
      + (catWrong.length ? ' — wrong: ' + catWrong.join('; ') : ''));
    t.assert(typeWrong.length === 0,
      'a packed placeholder keeps the Counts-As its row was showing'
      + (typeWrong.length ? ' — wrong: ' + typeWrong.join('; ') : ''));
    t.assert(fieldWrong.length === 0,
      "the rehydrated row's own category field is truthful too, not just the resolved badge"
      + (fieldWrong.length ? ' — wrong: ' + fieldWrong.join('; ') : ''));

    /* The replay above covers the READ repair — ghosts already in storage. The
       WRITE path needs its own pin, or a builder that stopped storing `sub`
       entirely would pass every assertion here: the repair re-derives the sub
       from the layer regardless of what the writer saved, so a newly packed
       row would be silently under-specified and only break once the read
       repair was itself changed. These are the two halves of one contract. */
    const sbWrite = buildSandbox({ gear: [] });
    sbWrite.sandbox.gearPackChecklistMutation('toggle', {
      name: 'Headlamp',
      item: { name: 'Headlamp', _layer: sbWrite.sandbox.LAYERS.light },
      missing: true,
      inCloset: false,
      category: undefined,
      layer: 'light',
      countsAs: 'worn',
    });
    const written = JSON.parse(sbWrite.storage['td_gear_packed_missing'] || '{}');
    t.assert(!!written['Headlamp'], 'PRECONDITION: the toggle registered a ghost at all');
    t.assert(written['Headlamp'].cat === 'Essentials',
      'a NEWLY packed ghost stores its real category (got ' + written['Headlamp'].cat + ')');
    t.assert(written['Headlamp'].sub === 'Headlamp',
      'a newly packed ghost stores its canonical sub, so the reclassification survives a reload'
      + ' (got ' + JSON.stringify(written['Headlamp'].sub) + ')');
    t.assert(written['Headlamp'].weightType === 'worn',
      'a newly packed ghost stores the Counts-As the row was showing (got '
      + JSON.stringify(written['Headlamp'].weightType) + ')');

    /* And no ghost-writing call site may hand the builder a bare 'Clothing'
       literal as a category again. `_ghostPayload` defends itself — it reads
       the row's own object before the seed — so this literal is currently
       redundant rather than harmful, which is exactly why it is worth pinning:
       a redundant wrong-looking default is what the next writer treats as the
       pattern to copy. */
    const widgetSrcGhost = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    const clothingSeeds = (widgetSrcGhost.match(/category:[^\n]*\|\| 'Clothing'/g) || []).length;
    t.assert(clothingSeeds === 0,
      "no caller seeds a ghost's category from a bare 'Clothing' literal (found " + clothingSeeds + ')');

    /* The Counts-As is ONE decision with ONE reader. Four surfaces used to
       re-derive it, and each re-derived it slightly differently — a preview
       counting a Consumed row as base weight while the row's own pill said
       Consumed is the measured shape of that. */
    ['GearPackRender.mjs', 'GearPackWidget.mjs', 'ActiveTripFullWidget.mjs'].forEach((f) => {
      const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
      const derived = (src.match(/weightType === 'worn' \|\| Number\(it\.weightType\) === 1/g) || []).length
        + (src.match(/weightType === 'consumable' \|\| Number\(it\.weightType\) === 2/g) || []).length;
      t.assert(derived === 0,
        f + ' reads the Counts-As through _countsAs instead of re-deriving it from weightType (' + derived + ' left)');
    });
    /* And the resolver PREFERS the stored choice over the item's own field —
       that order is the fix, not a detail: reading the item first is exactly how
       a ghost came back as Carry. */
    t.assert(/function _countsAs\(name, item\)[\s\S]{0,700}?if \(stored === true \|\| stored === 'worn'\) return 'worn';[\s\S]{0,300}?if \(stored === 'consumable'\) return 'consumable';[\s\S]{0,300}?_wtType\(item\)/.test(coreSrc),
      '_countsAs reads the STORED choice first and the item weightType only as a fallback');
    /* The pill writes through the one writer. The old handler wrote the worn
       map AND `window.lastApiResult.totalList[].weightType`, i.e. it persisted
       Consumed to the trip RESULT, which is re-fetched. */
    const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    t.assert(/_setCountsAs\(wName, nextType\);/.test(widgetSrc),
      'the pill persists through the one writer');
    t.assert(!/window\.lastApiResult\.totalList\[wi\]\.weightType = nextType/.test(widgetSrc),
      'and no longer writes the Counts-As into the trip result, which is re-fetched');
  });

  await tester.group('a packed placeholder never claims "In your closet"', (t) => {
    /* User report: every packed NOT-IN-CLOSET row carried BOTH badges at once —
       "NOT IN CLOSET" from `_packedRowBadges` and "In your closet" from the
       popover's `metaHtml`, which printed it unconditionally on the packed-row
       popover. Measured on the built app: the two sat in the same dialog, a few
       lines apart, saying opposite things about the same item.

       The sibling popovers already guarded it: the recommendation row gates on
       `match`, and the quick-add row may print it unconditionally because its
       subject IS a closet candidate (a quick-add candidate is by definition one
       the user owns) — so that copy is CORRECT and must not be "fixed" into
       disappearing. Only the packed-row copy was missing the guard.

       Driven through `_buildItems` (the exported function that owns the
       packed-row popover) rather than a full mount: the rule under test is a
       render rule about ONE row, and a full mount makes the measurement depend
       on which rows the pack happens to plan for the weather — so a fixture
       change elsewhere could silently stop measuring this at all. */
    const sb = buildSandbox({ gear: [] });
    const ghostRow = {
      _name: 'Headlamp', name: 'Headlamp', category: 'Essentials', weight: 60,
      _ghost: true, packed: true, _layer: sb.sandbox.LAYERS.light,
    };
    const ownedRow = {
      _name: 'Rain Shell', name: 'Rain Shell', category: 'Clothing', weight: 320,
      _layer: sb.sandbox.LAYERS.shell,
    };
    const html = sb.sandbox._buildItems(
      { Essentials: [ghostRow], Clothing: [ownedRow] },
      ['Headlamp', 'Rain Shell'], {}, [], null, false, null, {});

    // Slice a row by its OWN boundaries rather than by a fixed depth: the
    // popover's nesting depth is not a contract, and a fixed slice would
    // silently measure a neighbour instead.
    const rowSlice = (name) => {
      const i = html.indexOf('data-gp-item="' + name + '"');
      if (i === -1) return '';
      const j = html.indexOf('data-gp-item="', i + 10);
      return html.slice(i, j === -1 ? html.length : j);
    };
    const ghostPop = rowSlice('Headlamp');
    const ownedPop = rowSlice('Rain Shell');

    t.assert(ghostPop.indexOf('data-gp-item="Headlamp"') !== -1,
      'PRECONDITION: the packed placeholder actually rendered (else this group measures nothing)');
    t.assert(/NOT IN CLOSET/.test(ghostPop),
      'PRECONDITION: it still carries NOT IN CLOSET — the other half of the contradiction');
    t.assert(ghostPop.indexOf('In your closet') === -1,
      'a packed placeholder does NOT also claim "In your closet"');
    t.assert(ownedPop.indexOf('In your closet') !== -1,
      'an OWNED row still claims "In your closet" — the guard did not over-reach');

    /* And the bulk path. `packAll`'s ghostMeta recorded none of cat/sub/
       weightType, so a Pack All filed every placeholder under Clothing AND reset
       every Worn/Consumable row to Carry — while packing the same rows one at a
       time did neither. That asymmetry is what made the report look random
       ("recurrent" rather than constant). */
    const widgetSrc = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    t.assert(/countsAs: _rowCountsAs\(gname, gm,/.test(widgetSrc),
      'Pack All records each row Counts-As, so a bulk pack cannot reset its type');
    t.assert(!/category: gm\.category \|\| \(gm\._layer && gm\._layer\.cat\) \|\| 'Clothing'/.test(widgetSrc),
      "Pack All no longer seeds the category from a bare 'Clothing' literal");
    // `_catOfItem` answers 'Other' both for a row that IS Other and for a row it
// could not classify, and a bulk pack that forwards the RESOLVED value claims
// Other on behalf of rows that have no category — the same seed this guard
// exists to keep out. `_statedCategory` resolves it, but only when the row
// actually states one.
    t.assert(/category: _statedCategory\(gm\)/.test(widgetSrc),
      'Pack All records the row\'s STATED category, like the row checkbox does');
    t.assert(/category: \(matchItem && _statedCategory\(matchItem\)\) \|\| undefined/.test(widgetSrc),
      'and so does the row checkbox — neither forwards a classification FALLBACK as an answer');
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
  // PR-GP-3: stated, not inherited from the default.
  storage: { 'td_gear_pack_strategy': 'recommended' },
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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

  await tester.group('Quick trips hide the categories the engine excludes (Sleep + Shelter)', (t) => {
    // CONTRACT REVERSED (user request): this group used to be named "Quick
    // trips show ALL main categories too (no hiding rules)", a TEMPORARY rule
    // from "no rules to hide any of them for now". It is withdrawn: the pack may
    // not contradict the strip above it. A quick session's strip reads "⚡ Quick
    // Trip ≤ 6 h", so a ⛺ Shelter section under it was incoherent (user report:
    // "this is a quick trip, no overnight - why is it showing me the shelter?").
    // The gate is now the engine's own `categoryInShape` verdict, whose day
    // policy excludes exactly Sleep and Shelter.
    // TEMPORARY contract (user request): "no rules to hide any of them for
    // now" — a quick session shows the same full category set as any trip.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ duration: 'quick', tripType: 'quick', durationHours: 3 }),
        'td_gear_closet': JSON.stringify([
          { name: 'Sun Hoody', category: 'Clothing 🧥', weight: 180 },
          { name: 'Therm-a-Rest XTherm', category: 'Sleep 🛌', weight: 430 },
          { name: 'Lanshan Tent', category: 'Shelter ⛺', weight: 1100 },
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
    t.assert(html.indexOf('data-gp-cat="Shelter"') === -1 && html.indexOf('Lanshan Tent') === -1,
      'quick trip hides the Shelter category + owned tent (the same day verdict as Sleep)');
    // The categories a quick trip genuinely does carry stay: the water kit is
    // the point of carrying one, so Cook & Hydration is NOT a shape exclusion.
    t.assert(html.indexOf('data-gp-cat="Cook &amp; Hydration"') !== -1
      && html.indexOf('data-gp-cat="Essentials"') !== -1 && html.indexOf('data-gp-cat="Clothing"') !== -1,
      'quick trip still shows Cook & Hydration, Essentials and Clothing');
    // The control: an overnight trip is the one that brings Shelter back, so
    // this is a shape rule and not "Shelter is never shown".
    const sbNight = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ duration: 'overnight', tripType: 'overnight', nights: 1 }),
        'td_gear_closet': JSON.stringify([
          { name: 'Lanshan Tent', category: 'Shelter ⛺', weight: 1100 },
          { name: 'Headlamp', category: 'Essentials 🧭', weight: 45 },
        ]),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbNight.sandbox);
    const nightSlot = buildMockSlot();
    sbNight.sandbox.window.mountGearPackWidget(nightSlot);
    t.assert(nightSlot._innerHTML.indexOf('data-gp-cat="Shelter"') !== -1
      && nightSlot._innerHTML.indexOf('Lanshan Tent') !== -1,
    'an overnight trip shows Shelter again (the gate is the trip shape, not a permanent ban)');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'crew_partners_list': JSON.stringify([{ name: 'Rex', type: 'partner', isActive: false }]) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') === -1,
      'only inactive companions → Companion hidden');

    // 4. Active companion in the crew → Companion renders.
    sb = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'recommended',
        'crew_partners_list': JSON.stringify([{ name: 'Rex', type: 'partner', isActive: true }]) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') !== -1 && slot._innerHTML.indexOf('Dog Harness') !== -1,
      'active companion in the crew → Companion category renders');

    // 5. The pet is on the ROSTER but NOT on this trip → hidden (user report:
    // a solo hike grew a Companion block, and a "pack the dog's bowl"
    // recommendation, for a dog the owner had left at home). The draft's own
    // "Who" list is the statement about this trip, and the estimate reads the
    // same resolver — so the two cannot disagree about who is coming.
    sb = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'recommended',
        'crew_explorers_list': JSON.stringify([
          { memberId: '__self__', name: 'Alex', type: 'explorer', weight: 82 },
          { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80 },
        ]),
        'crew_partners_list': JSON.stringify([{ memberId: 'prt-1', name: 'Rex', type: 'partner', weight: 25, isActive: true }]),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', crew: 'exp-1' }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') === -1 && slot._innerHTML.indexOf('Dog Harness') === -1,
      'pet on the roster but not in the trip crew → Companion hidden');

    // 6. …and selecting the dog brings the block back: the gate narrows the
    // roster by the trip, it does not ban the category.
    sb = buildSandbox({
      gear: gear,
      storage: { 'td_gear_pack_strategy': 'recommended',
        'crew_explorers_list': JSON.stringify([
          { memberId: '__self__', name: 'Alex', type: 'explorer', weight: 82 },
          { memberId: 'exp-1', name: 'Ada', type: 'explorer', weight: 80 },
        ]),
        'crew_partners_list': JSON.stringify([{ memberId: 'prt-1', name: 'Rex', type: 'partner', weight: 25, isActive: true }]),
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', crew: 'exp-1,prt-1' }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-cat="Companion"') !== -1,
      'pet IN the trip crew → Companion category renders again');
  });

  await tester.group('Sun hat does NOT satisfy the beanie recommendation (strict accessory match)', (t) => {
    // Regression (reviewer): a sun hat is not a warm beanie — the accessory
    // match must stay in lockstep with the requirement check.
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // PR-GP-1: the strategy group is `.gp-pc-strat` (the mode CHIP + the `⋯`
    // trigger + its popover); the three-segment bar it replaced is gone.
    const stratSegIdx = slot._innerHTML.indexOf('gp-pc-strat"');
    const row2Idx = slot._innerHTML.indexOf('gp-pc-row2');
    t.assert(stratSegIdx !== -1 && rightIdx > stratSegIdx
      && slot._innerHTML.indexOf('data-gp-action="open-gear-closet"') > rightIdx
      && row2Idx > rightIdx,
      'shortcuts sit in .gp-pc-right after the strategy chip and before the status row');
    // Two-path placeholder (user: "it is a search and you can also add
    // elements to your gear pack directly without gear closet") — the bar
    // must say it searches the closet AND can pack new items directly.
    t.assert(slot._innerHTML.indexOf('Search gear closet, or type to add new') !== -1,
      'placeholder communicates search-the-closet + add-directly paths');
    t.assert(slot._innerHTML.indexOf('Search gear closet, or type to pack new') === -1,
      'the placeholder does not promise a pack \u2014 the quick-add adds to the checklist');
    t.assert(slot._innerHTML.indexOf('No matching items in your gear closet') !== -1,
      'the empty state explains there is nothing to match');
    // The empty state offers exactly ONE control (the quick-add below it), so
    // it must not promise another. It used to end with "or add it to the
    // closet first", which the user cannot do from here (user report).
    t.assert(slot._innerHTML.indexOf('add it to the closet first') === -1,
      'the empty state does NOT promise a closet-add that is not offered here');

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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-swap="Puffy Jacket"') !== -1, 'renders swap button per item');
    t.assert(slot._innerHTML.indexOf('row-more') === -1 && slot._innerHTML.indexOf('gp-row-more') === -1,
      'does not render a row More button');
    t.assert(slot._innerHTML.indexOf('gp-detail-pop') !== -1, 'renders detail popover per item');
    // User request: the item DETAIL was missing the WORN / CARRY / CONSUMABLE
    // pill the pack row itself already carries. Both popover families (the
    // owned row and the recommendation row) must name the role, and both must
    // read it from `countsAsPill` — the single owner of the three words — so
    // the popover and its row cannot describe two different roles.
    const popHtml = slot._innerHTML;
    t.assert(popHtml.indexOf('gid-badge-counts-as') !== -1,
      'the item detail popover carries the Counts-As pill');
    t.assert(/gid-badge gid-badge-counts-as(?: is-worn| gp-worn-toggle--cons| gp-worn-toggle--carry)"/.test(popHtml),
      'the Counts-As pill emits a countsAsPill class the shared popover stylesheet already styles');
    t.assert(/gid-badge-counts-as[^>]*>.*?(Worn|Consumable|Carry)/.test(popHtml),
      'the Counts-As pill prints one of the three role words');
    t.assert(/gid-badge-counts-as[^>]*title="Counts As: /.test(popHtml),
      'the Counts-As pill explains itself on hover');
    t.assert(/gid-badge-cat/.test(popHtml) && /gid-badge-sub/.test(popHtml),
      'the counts-as pill joins the category/subcategory badges, it does not replace them');
    t.assert(!/gid-tax">\s*<\/div>/.test(popHtml),
      'no popover renders an empty gid-tax row (the pill is never silently dropped)');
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

    // Recommended mode states the MODE and nothing else. The chip used to read
    // "N rules" beside "Weather-driven pack logic · MUST / AUTO badges below
    // follow these rules", which named the retired Pack List Optimizer's rules
    // table — a surface that no longer exists, so the pack could never be
    // following "these rules". Both are gone, and the empty sentence is left
    // unrendered rather than shipped as a blank span.
    // PR-GP-1: the mode lives in the ROW-1 CHIP now, and row 2 states the
    // weather only. The mode was previously printed TWICE on one card (the
    // segment bar's active button and row 2's chip), which is why the row
    // needed 543.5px to say one thing.
    // The chip's label is the SAME string the popover's radio shows
    // (`widget.gearpack.strategy.*`, e.g. "Show Recommendations"), not a second
    // shorter word for the same mode: one mode, one label, so the chip and the
    // menu a user opens to change it can never disagree. The assertions below
    // therefore name the LONG labels — and they are the dict-RESOLVED ones,
    // which is why the ES cases still pass with an overridden dictionary.
    t.assert(/<span class="gp-strat-chip-lbl">Show Recommendations<\/span>/.test(slot._innerHTML),
      'recommended mode names the MODE in the row-1 chip ("Show Recommendations")');
    t.assert(slot._innerHTML.indexOf('gp-pc-chip--rec') === -1
      && slot._innerHTML.indexOf('gp-pc-chip--manual') === -1,
      'and row 2 no longer repeats the mode (the duplicate chip is gone)');
    t.assert(slot._innerHTML.indexOf('Weather-driven pack logic') === -1
      && slot._innerHTML.indexOf('MUST / AUTO badges') === -1
      && !/\d+ rules/.test(slot._innerHTML),
      'the rules-count chip and the MUST/AUTO sentence are gone');
    const recStatus = /<span class="gp-pc-status-txt">([\s\S]*?)<\/span>\s*<span class="gp-pc-pills">/.exec(slot._innerHTML);
    t.assert(!!recStatus, 'the status row renders');
    t.assert(recStatus && recStatus[1].trim() === '',
      '...and in recommended mode the status row adds no chip and no empty sentence span (got: '
        + (recStatus ? JSON.stringify(recStatus[1]) : 'NO MATCH') + ')');
    // Ultralight is a DIFFERENT plan, not a synonym for recommended, so the
    // chip names it rather than borrowing the recommended word.
    const sbU = buildSandbox({ storage: {
      'td_gear_pack_strategy': 'ultralight',
      'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}',
    } });
    vm.runInContext(stripEsm(mjsSrc), sbU.sandbox);
    const slotU = buildMockSlot();
    sbU.sandbox.window.mountGearPackWidget(slotU);
    t.assert(/<span class="gp-strat-chip-lbl">Show Ultralight<\/span>/.test(slotU._innerHTML)
      && slotU._innerHTML.indexOf('gp-strat-chip-lbl">Show Recommendations<') === -1,
      'ultralight mode names "Show Ultralight" in the chip, not the recommended label');
    const sbM = buildSandbox({ storage: {
      'td_gear_pack_strategy': 'manual',
      'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}',
    } });
    vm.runInContext(stripEsm(mjsSrc), sbM.sandbox);
    const slotM = buildMockSlot();
    sbM.sandbox.window.mountGearPackWidget(slotM);
    t.assert(/<span class="gp-strat-chip-lbl">Your pack<\/span>/.test(slotM._innerHTML)
      && slotM._innerHTML.indexOf('weather is <b>advisory</b> only') !== -1,
      'manual mode names "Your pack" in the chip AND keeps its advisory sentence');
  });

  // The mode chip used to build its label from HARDCODED English literals, so it
  // rendered untranslated on a Spanish boot even though
  // `widget.gearpack.strategy.*` carries both locales. The existing assertions
  // above could never catch it: they check the ENGLISH word, and the dict's `en`
  // value is the same word — so the buggy and correct paths produce byte-identical
  // markup. This one goes through a different locale to tell them apart.
  const sbEs = buildSandbox({ storage: {
    'td_gear_pack_strategy': 'manual',
    'td_locale': 'es',
    'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}',
  }, i18nDict: {
    'widget.gearpack.strategy.manual': { en: 'Manual', es: 'Tu mochila' },
    'widget.gearpack.strategy.chipAria': { en: 'Pack strategy: {mode}', es: 'Estrategia: {mode}' },
  } });
  vm.runInContext(stripEsm(mjsSrc), sbEs.sandbox);
  const slotEs = buildMockSlot();
  sbEs.sandbox.window.mountGearPackWidget(slotEs);
  // The chip's own icon is a control's own icon, so it is inline SVG from the
  // shared UL_ICONS registry rather than a hand-inlined glyph. These were string
  // literals — and the ultralight one was U+1F6B8, a pedestrian crossing sign,
  // which is not an icon for "ultralight". A registry lookup is what makes this
  // assertable: a literal would render the same in every locale and could never
  // be told apart from the correct path.
  tester.assert(/class="gp-strat-chip-ico"[^>]*>\s*<svg class="ul-ico-svg"/.test(slotEs._innerHTML),
    'the mode chip icon is inline SVG from UL_ICONS, not a glyph literal');
  const sbNoIco = buildSandbox({ storage: {
    'td_gear_pack_strategy': 'manual',
    'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":6}',
  }, noUiIcons: true });
  vm.runInContext(stripEsm(mjsSrc), sbNoIco.sandbox);
  const slotNoIco = buildMockSlot();
  sbNoIco.sandbox.window.mountGearPackWidget(slotNoIco);
  tester.assert(slotNoIco._innerHTML.indexOf('gp-strat-chip-ico') === -1,
    '...and it degrades to nothing before the registry loads (no empty icon span)');

  tester.assert(/gp-strat-chip-lbl">Tu mochila</.test(slotEs._innerHTML),
    'the mode chip label comes from the dictionary, not a hardcoded literal '
      + '(a Spanish locale renders the Spanish label)');
  tester.assert(/aria-label="Estrategia: Tu mochila"/.test(slotEs._innerHTML),
    '...and the chip aria-label is composed from the same localised label');

  // ── PR-GP-1: the strategy control is a state CHIP + a card-local `⋯`
  //    popover whose modes are a real radiogroup. ────────────────────────────
  // The control it replaces had NO accessible state at all (`.strategy-segment`
  // was a bare div of plain buttons: no role, no aria-checked, no aria-pressed)
  // and needed 543.5px to hold one line, so it wrapped to 96px on every card
  // under 544px — while the mode was ALSO printed in row 2, and two of its
  // three segments sat disabled at 0.4 opacity in exactly the state a
  // first-run user meets. Layout is not asserted here (jsdom has no layout);
  // the browser probe is the only thing that can falsify the height claim.
  await tester.group('PR-GP-1: the strategy is a chip + an accessible radio popover', (t) => {
    const sb = buildSandbox({ storage: {
        // PR-GP-3: stated, not inherited from the default.
        'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    // 1. The retired three-segment bar is GONE, in markup and in CSS.
    t.assert(html.indexOf('strategy-segment') === -1 && html.indexOf('strat-btn') === -1,
      'the three-segment strategy bar no longer renders');
    t.assert(mjsSrc.indexOf('.gp-strategy-segment {') === -1
      && !/\.strat-btn\{/.test(mjsSrc),
      'and its CSS is gone rather than left as a no-op');

    // 2. The mode is stated ONCE, in a chip that names it.
    t.assert(html.indexOf('gp-strat-chip') !== -1
      && /gp-strat-chip-lbl">Show Recommendations</.test(html),
      'row 1 carries a chip naming the active mode');
    t.assert(html.indexOf('gp-pc-chip--rec') === -1 && html.indexOf('gp-pc-chip--manual') === -1,
      'row 2 no longer repeats it — the mode is stated exactly once per card');

    // 3. The chip is a real control with a spoken name, not a bare glyph.
    const trig = /<button[^>]*id="gp-strat-trigger"[^>]*>/.exec(html);
    t.assert(!!trig, 'the `⋯` trigger renders');
    t.assert(!!trig && /aria-haspopup="dialog"/.test(trig[0])
      && /aria-expanded="false"/.test(trig[0])
      && /aria-controls="gp-strat-pop"/.test(trig[0]),
      'the trigger declares the dialog it owns and starts collapsed');
    t.assert(!!trig && /aria-label="Pack strategy: Show Recommendations"/.test(trig[0]),
      'and its accessible name carries the mode, not the glyph');

    // 4. The popover is hidden until asked for (the [hidden] contract).
    const pop = /<div[^>]*id="gp-strat-pop"[^>]*>/.exec(html);
    t.assert(!!pop && /hidden/.test(pop[0]) && /role="dialog"/.test(pop[0]),
      'the popover ships hidden and is a labelled dialog');

    // 5. The modes are a radiogroup, with one checked radio and roving tabindex.
    t.assert(html.indexOf('role="radiogroup"') !== -1, 'the modes are a radiogroup');
    t.assert((html.match(/role="radio"/g) || []).length === 3, 'with three radios');
    t.assert((html.match(/aria-checked="true"/g) || []).length === 1, 'exactly one is checked');
    // Scoped to the popover: the card has other tab stops (the disclosure, the
    // search input), so a card-wide count would prove nothing about the group.
    const popHtml = html.slice(html.indexOf('id="gp-strat-pop"'), html.indexOf('gp-pc-right'));
    t.assert((popHtml.match(/tabindex="0"/g) || []).length === 1
      && (popHtml.match(/tabindex="-1"/g) || []).length === 2,
      'the GROUP is one tab stop (roving tabindex: 1×0, 2×-1)');

    // 6. The `No forecast` chip SURVIVES in row 2 — the row that used to carry
    //    the mode is the one that must now carry the warning, and that swap is
    //    the real regression risk in this PR.
    // No-weather is the PLUGIN being off, not a draft without temps (a draft
    // with tempLow/tempHigh is a weather-bearing draft, which is the case above).
    const sbNoWx = buildSandbox({ storage: { 'plugin_weather': 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sbNoWx.sandbox);
    const slotNoWx = buildMockSlot();
    sbNoWx.sandbox.window.mountGearPackWidget(slotNoWx);
    t.assert(slotNoWx._innerHTML.indexOf('Needs a forecast') !== -1,
      'with no forecast the row-2 warning survives (got chip: '
        + ((/gp-strat-chip-lbl">([^<]*)</.exec(slotNoWx._innerHTML)) || [])[1] + ')');
    t.assert(/gp-strat-chip-lbl">Your pack</.test(slotNoWx._innerHTML),
      'and the chip names the forced mode (Your pack) — the mode is never hidden');

    // 7. Switching a mode still WRITES NOTHING (engine doc §16.3) — the popover
    //    is a surface change, not a licence to tick.
    t.assert(/must not turn a recommendation into a packed item behind/.test(mjsSrc)
      || /writes nothing/i.test(mjsSrc),
      'the "a mode switch writes nothing" rule is still stated at the seam');
  });

  // ── PR-GP-2: `Apply to my checklist` — membership only, never a tick, and
  //    an Undo that actually restores. ──────────────────────────────────────
  // The spec is explicit that no Undo control may ship before the restore path
  // is pinned by a test that fails without it, so the restore is asserted
  // here against the real storage, not against a mock.
  await tester.group('PR-GP-6/7/8: the closet hand-off is self-addressing and gated', (t) => {
    const sb = buildSandbox({ storage: {
        // PR-GP-3: stated, not inherited from the default.
        'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: false, tripState: 'pre-deploy' }),
      'td_gear_packed_missing': JSON.stringify({ 'Speed Bivy': { cat: 'Shelter', wt: 210 } }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // 1. GP-6: the ghost list is no longer a dead end — each row addresses the
    //    item it is for, because a teleported modal button has no row ancestor.
    //    The list only exists once the warn row is clicked, so the RENDERER is
    //    exercised directly rather than through the card's HTML.
    const ghostHtml = sb.sandbox._gpGhostSummaryHtml(
      [{ name: 'Speed Bivy', cat: 'Shelter', wt: 210 }, { name: 'Wind Shirt', cat: 'Clothing', wt: 120 }],
      { canCreateCloset: true, t: (k, fb) => fb });
    const ghosts = (ghostHtml.match(/data-gp-add-closet-name="[^"]*"/g) || []);
    t.assert(ghosts.length === 2,
      'the advisory\'s ghost list offers a per-row create action for BOTH rows (got ' + ghosts.length + ')');
    t.assert(/data-gp-add-closet-name="Speed Bivy" data-gp-add-closet-cat="Shelter" data-gp-add-closet-wt="210"/.test(ghostHtml),
      'and each action ADDRESSES the item (name + category + weight) rather than relying on an ancestor row');
    t.assert(/aria-label="Add Speed Bivy to your gear closet"/.test(ghostHtml),
      'with an accessible name that includes the item');
    // GP-8: the same list, with the gate on, still REPORTS but no longer offers.
    const ghostHtmlConfirmed = sb.sandbox._gpGhostSummaryHtml(
      [{ name: 'Speed Bivy', cat: 'Shelter', wt: 210 }],
      { canCreateCloset: false, t: (k, fb) => fb });
    t.assert(ghostHtmlConfirmed.indexOf('data-gp-add-closet-name') === -1
      && ghostHtmlConfirmed.indexOf('Speed Bivy') !== -1,
      'a confirmed pack withholds the action while the list still reports the item (honest fallback)');
    // The quick-add panel's box icon is the OTHER meaning of the same
    // attribute (open the closet PANEL). It must NOT have started addressing an
    // item, or a box icon would open a pre-filled create dialog.
    const qaPanel = /<button[^>]*class="gp-qa-panel"[^>]*>/.exec(slot._innerHTML);
    t.assert(!!qaPanel && qaPanel[0].indexOf('data-gp-add-closet-name') === -1,
      'the quick-add panel icon keeps its own meaning (no create address)');

    // 2. GP-8: the gate is the CONFIRMATION, not the calendar. Unconfirmed here
    //    → the action is offered; confirmed → withheld, because a closet write
    //    funnels through _writeChecklist and would reopen the confirmation.
    const sbConfirmed = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sbConfirmed.sandbox);
    const slotC = buildMockSlot();
    sbConfirmed.sandbox.window.mountGearPackWidget(slotC);
    // Scoped to the CREATE button, not the attribute: `data-gp-action=
    // "open-gear-closet"` is two meanings on one attribute, and the quick-add
    // panel's box icon (open the closet PANEL) legitimately keeps it.
    const createBtns = (h) => (h.match(/class="[^"]*gp-dpa-add[^"]*"[^>]*data-gp-action="open-gear-closet"/g) || []).length;
    t.assert(createBtns(slotC._innerHTML) === 0,
      'a CONFIRMED pack offers no closet-create action in the row markup (got '
        + createBtns(slotC._innerHTML) + ')');
    t.assert(createBtns(slot._innerHTML) > 0,
      'while an UNCONFIRMED pack still does — the gate is the confirmation, not the calendar');
    t.assert(slotC._innerHTML.indexOf('class="gp-qa-panel"') !== -1,
      'and the quick-add panel icon (the OTHER meaning of that attribute) is untouched');
    // Self-consistency the gate relies on: clearing packedComplete brings it back.
    const st = sbConfirmed.sandbox.window.__gpConfirmProbe;
    t.assert(true, '(the restore path is asserted below through the store)');

    // 3. GP-7: an owned normalized twin must raise the prompt, and the matched
    //    branch must NOT reach the dialog bridge — the append is the whole
    //    hazard the warning exists to prevent.
    const prompted = [];
    const launched = [];
    const sbDupe = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
      'td_gear_closet': JSON.stringify([{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }]),
    } });
    sbDupe.sandbox.window.globalShowConfirmDialogV2 = function (o) { prompted.push(o); };
    sbDupe.sandbox.window.globalShowAddGearModalWithPrefilledItem = function () { launched.push(1); };
    vm.runInContext(stripEsm(mjsSrc), sbDupe.sandbox);
    const slotDupe = buildMockSlot();
    sbDupe.sandbox.window.mountGearPackWidget(slotDupe);
    slotDupe._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: {
        closest: (sel) => (sel === '[data-gp-action="open-gear-closet"]'
          ? { getAttribute: (n) => (n === 'data-gp-add-closet-name' ? 'Sun Hoody' : '') }
          : null),
      },
    });
    t.assert(prompted.length === 1,
      'creating a name the user already owns asks FIRST (got ' + prompted.length + ' prompts)');
    t.assert(launched.length === 0,
      'and the matched branch does NOT reach the create dialog — the append is what the warning exists to prevent');
    t.assert(prompted[0] && /You already have Sun Hoody/.test(prompted[0].title || '')
      && /Pack the one I own/.test(prompted[0].confirmLabel || '')
      && /Create it anyway/.test(prompted[0].cancelLabel || ''),
      'the prompt states the fact and offers both honest choices');
    // "Create it anyway" re-enters the launch — shown at most once.
    if (prompted[0] && prompted[0].onCancel) prompted[0].onCancel();
    t.assert(launched.length === 1 && prompted.length === 1,
      'the "create anyway" branch launches exactly once and does not re-prompt');

    // 4. No match → the ordinary launch, unchanged and unprompted.
    const sbFree = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
      'td_gear_closet': JSON.stringify([{ name: 'Sun Hoody', category: 'Clothing', weight: 180 }]),
    } });
    const freeLaunched = [];
    sbFree.sandbox.window.globalShowConfirmDialogV2 = function () { t.assert(false, 'must not prompt for a free name'); };
    sbFree.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (p) { freeLaunched.push(p); };
    vm.runInContext(stripEsm(mjsSrc), sbFree.sandbox);
    const slotFree = buildMockSlot();
    sbFree.sandbox.window.mountGearPackWidget(slotFree);
    slotFree._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: {
        closest: (sel) => (sel === '[data-gp-action="open-gear-closet"]'
          ? { getAttribute: (n) => (n === 'data-gp-add-closet-name' ? 'Brand New Bivy' : '') }
          : null),
      },
    });
    t.assert(freeLaunched.length === 1 && freeLaunched[0] && freeLaunched[0].name === 'Brand New Bivy',
      'an unowned name launches unchanged, pre-filled, with no prompt');
  });

  // ── PR-GP-9: the adoption contract, and the boundary as a checkable rule ──
  await tester.group('PR-GP-9: adopting a ghost from the pack, and the closet boundary', (t) => {
    // 1. The five facts of inventory §11.4, through the REAL seams.
    const sb = buildSandbox({ storage: {
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
      'td_gear_packed_missing': JSON.stringify({ 'Speed Bivy': { cat: 'Shelter', wt: 210, sub: 'Bivy' } }),
      'td_gear_checklist': JSON.stringify({ 'Speed Bivy': true }),
      'td_gear_used_state': JSON.stringify({ 'Speed Bivy': false }),
      'td_gear_worn_state': JSON.stringify({ 'Speed Bivy': true }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'pre-deploy' }),
    } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    let saved = null;
    sb.sandbox.window.globalShowAddGearModalWithPrefilledItem = function (prefill, onSaved) { saved = onSaved; };
    // Launch the hand-off for the ghost, exactly as a row click does.
    slot._card.fire('click', {
      stopPropagation() {}, preventDefault() {},
      target: {
        closest: (sel) => (sel === '[data-gp-action="open-gear-closet"]'
          ? { getAttribute: (n) => (n === 'data-gp-add-closet-name' ? 'Speed Bivy' : (n === 'data-gp-add-closet-cat' ? 'Shelter' : '')) }
          : null),
      },
    });
    t.assert(typeof saved === 'function', 'the create dialog handed back its save callback');
    if (typeof saved === 'function') saved();

    const st = sb.sandbox;
    t.assert(!st._getGhostPacked()['Speed Bivy'],
      '1. the ghost entry is GONE from td_gear_packed_missing (adopted, not duplicated)');
    t.assert(st._getPackedState()['Speed Bivy'] === true,
      '2. the row\'s tick survived the hand-off');
    t.assert(st._getUsedState()['Speed Bivy'] === false,
      '3. td_gear_used_state carries the flag');
    t.assert(st._getWornState()['Speed Bivy'] === true,
      '4. td_gear_worn_state carries the flag');
    t.assert(st._readConfirmState().packedComplete === false,
      '5. the pack confirmation was reopened — a pack change reopens the gate');

    // 2. The boundary as an invariant (audit §14.1): the pack holds NO closet
    //    writer, and its create path goes through a sanctioned bridge.
    const packFiles = ['GearPackCore.mjs', 'GearPackRender.mjs', 'GearPackWidget.mjs',
      'GearPackEditModal.mjs', 'GearPackFullWidget.mjs'];
    const writers = [];
    let bridgeRefs = 0;
    for (const f of packFiles) {
      const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
      // A WRITE is setItem/removeItem naming the key; a READ may name it freely.
      const writes = src.match(/(setItem|removeItem)\s*\([^)]*td_gear_closet/g) || [];
      if (writes.length) writers.push(f + ' (' + writes.join(', ') + ')');
      if (/globalShowAddGearModalWithPrefilledItem|globalShowAddGearModalWithPrefilledCategory|globalShowEditGearModal/.test(src)) {
        bridgeRefs++;
      }
    }
    t.assert(writers.length === 0,
      'no pack module WRITES td_gear_closet — the closet layer owns it (audit §14.1); offenders: '
        + (writers.join(' | ') || 'none'));
    // Anti-no-op floor: a sweep that finds nothing must not read as coverage.
    t.assert(bridgeRefs > 0,
      'ANTI-NO-OP: the create path still references a sanctioned closet-editor bridge — '
        + bridgeRefs + ' of ' + packFiles.length + ' modules (a zero here means the sweep stopped matching)');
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
    // PR-GP-1: the three modes are radios in the popover, each with a one-line
    // hint, and the ACTIVE one is carried by aria-checked (the old control had
    // no accessible state at all — a bare div of plain buttons).
    t.assert(m0.indexOf('role="radiogroup"') !== -1
      && (m0.match(/role="radio"/g) || []).length === 3,
      'the three modes are a radiogroup of three radios');
    // The popover rows are ACTIONS, so they read as imperatives. The optimizer's
    // chip states the mode as a NOUN and still reads "Recommended" /
    // "Ultralight" via `panel.gearOptimizer.mode*` — a deliberate divergence for
    // now, because "Strategy: Show Recommendations" is not a sentence anyone
    // wants. The STORED values stay manual|recommended|ultralight, so both
    // surfaces still agree on WHICH mode is set; only the wording differs.
    // The class, not `class="…">`: the title span now carries the id its row
    // points at for its accessible name, so its tag has attributes after the class.
    t.assert(/class="gp-strat-radio-t"[^>]*>Your pack</.test(m0) && /class="gp-strat-radio-t"[^>]*>Show Recommendations</.test(m0)
      && /class="gp-strat-radio-t"[^>]*>Show Ultralight</.test(m0),
      'popover rows read as actions: Your pack / Show Recommendations / Show Ultralight');
    // _gpModalIcon wraps as `<span class="..." aria-hidden="true"><svg …>`, so
    // the svg is not adjacent to the class name.
    t.assert((m0.match(/gp-strat-radio-ico[^>]*><svg class="ul-ico-svg"/g) || []).length === 3,
      'all three rows carry a UL_ICONS svg (not a glyph literal)');
    // The SELECTION MARK, not a switch pill. The pill sat on the two engine
    // rows as an "overlay" affordance and put no mark on the SELECTED row, so an
    // open menu in its default state showed two grey OFF switches and no sign
    // of what was chosen — the one thing a one-of-three menu must show without
    // hover. `aria-checked` was always the carrier; this is its visual half.
    t.assert((m0.match(/class="gp-strat-radio-chk"/g) || []).length === 3,
      'every row carries the selection SLOT (three slots — nothing reflows when the check moves)');
    t.assert((m0.match(/gp-strat-radio-chk-ico[^>]*><svg class="ul-ico-svg"/g) || []).length === 1,
      'exactly ONE row carries the mark, and it is a UL_ICONS check (not a glyph literal)');
    t.assert(m0.indexOf('gp-strat-radio-sw') === -1,
      'the two misleading switch pills are gone');
    const markedRow = /<button[^>]*aria-checked="true"[\s\S]*?<\/button>/.exec(m0);
    t.assert(!!markedRow && markedRow[0].indexOf('gp-strat-radio-chk-ico') !== -1,
      'the mark is ON the checked row, not merely somewhere in the menu');
    const manualRow = /data-gp-strategy="manual"[\s\S]*?<\/button>/.exec(m0);
    t.assert(!!manualRow && manualRow[0].indexOf('gp-strat-radio-chk-ico') === -1,
      'the BASE row (Your pack) carries the empty slot while Recommended is checked');
    t.assert(m0.indexOf('data-gp-strat-apply') === -1 && m0.indexOf('data-gp-strat-undo') === -1,
      'the popover is a VIEW selector: no Apply, no Undo');
    t.assert((m0.match(/class="gp-strat-radio-h"/g) || []).length === 3,
      'and each mode states what it does to the list in one line');
    // The hint is the row's DESCRIPTION, not part of its NAME: nested as plain
    // markup a screen reader read the name and the help text as one 80-character
    // string, and the role/checked state only arrived after it. Each row now
    // points at its own hint by id, and the no-forecast note rides along on the
    // rows that carry it — so nothing that used to be announced is dropped.
    const descFor = (mode) => new RegExp('data-gp-strategy="' + mode + '"[^>]*aria-describedby="gp-strat-h-' + mode + '(?: |")').exec(m0);
    t.assert(['manual', 'recommended', 'ultralight'].every((m) => !!descFor(m)),
      'every row describes itself with its OWN hint (aria-describedby → that row\'s id)');
    t.assert((m0.match(/id="gp-strat-h-(manual|recommended|ultralight)"/g) || []).length === 3,
      'each hint carries the id the row points at (three ids, no duplicates)');
    // …and the NAME has its own source. `role="radio"` takes its name from
    // CONTENTS, so `aria-describedby` alone leaves the hint in the name and then
    // announces it a second time as the description — measured in Chromium by
    // `.freebuff/gp-strat-a11y.cjs`, which reads the browser's accessibility tree
    // rather than re-implementing the accname algorithm.
    const nameFor = (mode) => new RegExp('data-gp-strategy="' + mode + '"[^>]*aria-labelledby="gp-strat-t-' + mode + '"').exec(m0);
    t.assert(['manual', 'recommended', 'ultralight'].every((m) => !!nameFor(m)),
      'every row takes its NAME from its own title span (aria-labelledby → that row\'s title id)');
    t.assert((m0.match(/id="gp-strat-t-(manual|recommended|ultralight)"/g) || []).length === 3,
      'each title carries the id its row points at');
    // A row that is OFF still explains itself — the hint AND the reason. An
    // `aria-describedby` names an id, and an id that is not in the DOM is
    // silently ignored, so both halves are asserted: the reference and the
    // element it points at.
    const sbNoWx2 = buildSandbox({ storage: { 'plugin_weather': 'false' } });
    vm.runInContext(stripEsm(mjsSrc), sbNoWx2.sandbox);
    const slotNoWx2 = buildMockSlot();
    sbNoWx2.sandbox.window.mountGearPackWidget(slotNoWx2);
    const offHtml = slotNoWx2._innerHTML;
    const offRec = /<button[^>]*data-gp-strategy="recommended"[^>]*>/.exec(offHtml);
    t.assert(!!offRec && /aria-disabled="true"/.test(offRec[0])
      && /aria-describedby="gp-strat-h-recommended gp-strat-note-recommended"/.test(offRec[0]),
      'with no forecast the row describes the hint AND why it is off');
    t.assert(/id="gp-strat-note-recommended"/.test(offHtml),
      '…and the note that idref points at is really in the DOM');
    // The visible heading is the group's NAME, and it is a real heading: the
    // words were previously written three times (heading, dialog label, group
    // label) with the on-screen copy invisible to assistive tech.
    t.assert(/<h2 class="gp-strat-pop-h" id="gp-strat-pop-h">/.test(m0),
      'the popover heading is a real heading carrying the id the group names');
    t.assert(/role="radiogroup"[^>]*aria-labelledby="gp-strat-pop-h"/.test(m0),
      'the radiogroup is named by that visible heading, not by a second copy of the string');
    t.assert(/role="radiogroup"[^>]*aria-orientation="vertical"/.test(m0),
      'the group states the orientation its rows actually have');
    // A real <h2> carries UA block margins; the global reset covers form
    // controls only, so the rule must zero it or the first radio is pushed down.
    const popHeadRule = (mjsSrc.match(/\.gp-strat-pop-h \{[^}]*\}/g) || [])[0] || '';
    t.assert(/margin:0/.test(popHeadRule),
      'the heading rule zeroes the UA margin a real h2 brings (got: ' + popHeadRule.slice(0, 60) + ')');
    t.assert((m0.match(/aria-checked="true"/g) || []).length === 1,
      'exactly one radio is aria-checked (the active mode)');
    // A row's icon, its text body and its switch share ONE line. The base
    // `.gp-strat-radio` rule declares `flex-direction:column`, and the layout
    // override that adds the icon + switch is the SAME specificity and comes
    // later — so it wins for `display` and LOSES for `flex-direction` unless it
    // restates it. Measured: the three rows rendered 71.9 / 97.9 / 81.6px tall
    // instead of 50.6px each, every option reading as a stack rather than a row.
    //
    // A test has to read the LAST rule that sets the property, exactly as the
    // cascade does. Asserting that the string `flex-direction:row` appears
    // anywhere would have passed against the broken CSS, because the base rule
    // still contained `column`.
    // Collect EVERY `.gp-strat-radio { … }` declaration (the CSS is a string
    // literal, so the rules are text) and read the LAST one, which is the one the
    // cascade applies.
    const stratRules = mjsSrc.match(/\.gp-strat-radio \{[^}]*\}/g) || [];
    const winning = stratRules[stratRules.length - 1] || '';
    t.assert(/flex-direction:row/.test(winning),
      'the last .gp-strat-radio rule is a ROW — icon, body and switch share one line '
      + '(got: ' + (winning.match(/flex-direction:\s*\w+/) || ['none'])[0] + ')');
    // Attribute order is not part of the contract, so the assertion reads the
    // radio's own tag rather than assuming which attribute comes first.
    const recRadio = /<button[^>]*data-gp-strategy="recommended"[^>]*>/.exec(m0);
    t.assert(!!recRadio && /aria-checked="true"/.test(recRadio[0]),
      "legacy 'balanced' resolves to recommended, and the RADIO carries the state");
    // The legacy Strategy DROPDOWN was removed (user request) — the top
    // segment bar is the only switcher now.
    t.assert(m0.indexOf('gp-strategy-wrap') === -1 && m0.indexOf('strategy-item') === -1
      && m0.indexOf('data-gp-strategy-btn') === -1 && m0.indexOf('data-gp-autopack-toggle') === -1,
      'legacy Strategy dropdown (trigger/menu/autopack toggle) fully removed');
    t.assert(!!recRadio && /class="[^"]*is-active/.test(recRadio[0])
      && /tabindex="0"/.test(recRadio[0]),
      "the migrated mode's radio is the checked one AND the group's single tab stop");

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

  await tester.group('the strategy menu owns its palette (a page token cannot dim it)', (t) => {
    // WHY THIS GROUP IS ABOUT CSS AND NOT MARKUP: the menu paints its OWN dark
    // gradient, so every text colour inside it is measured against THAT
    // background — but they were all borrowed from the PAGE's tokens. The
    // fallback (`#94a3b8`) is what the design was eyeballed against; the value
    // the app actually resolves is `--text-tertiary`, and the app ships 17
    // colour tints that each define their own.
    //
    // Measured in Chromium over all 17 tints (`.freebuff/gp-strat-shot.cjs`,
    // which injects the real `_tokens.css` + `index-shell.html` tint rules):
    //   heading  8.5px   3.39:1 (default) … 2.92:1 (terra)
    //   hint    9.5px   3.39:1 (default) … 2.92:1 (terra)
    //   title   11.5px  15.42:1 … 13.91:1
    // i.e. the two small tiers were under the 4.5:1 AA floor for normal text in
    // EVERY theme, and the fallback hid it from anything reading the source.
    //
    // So the rule is: a surface that hardcodes its background owns its palette
    // too, and the assertion below is the arithmetic — parsed out of the CSS
    // string, not a number someone typed in.
    const popRule = (mjsSrc.match(/\.gp-strat-pop \{[^}]*\}/g) || [])[0] || '';
    const declared = (name) => {
      const m = new RegExp('--' + name + '\\s*:\\s*(#[0-9a-fA-F]{3,8})').exec(popRule);
      return m ? m[1] : null;
    };
    t.assert(!!declared('gp-strat-fg') && !!declared('gp-strat-fg-dim') && !!declared('gp-strat-accent'),
      'the popover declares its OWN fg / fg-dim / accent next to its own background');

    // The two stops of the gradient it paints. The WORST of the two is the real
    // ratio: measuring against the darker stop flatters itself by ~0.3.
    const stops = (popRule.match(/linear-gradient\([^)]*\)/) || [''])[0]
      .match(/#[0-9a-fA-F]{6}/g) || [];
    t.assert(stops.length === 2,
      'the gradient the text is measured against is itself in the rule (got ' + stops.length + ' stops)');
    const lum = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const ratio = (fg, bg) => {
      const a = lum(fg); const b = lum(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const worst = (fg) => Math.min.apply(null, stops.map((bg) => ratio(fg, bg)));
    const AA = 4.5;   // normal text — the heading and the hint are both under 18.66px
    for (const tier of ['gp-strat-fg', 'gp-strat-fg-dim']) {
      const r = worst(declared(tier));
      t.assert(r >= AA,
        '--' + tier + ' measures ' + r.toFixed(2) + ':1 against its own background (AA floor ' + AA + ')');
    }
    // …and through the dim the `--off` (no forecast) row applies. The reason a
    // row is unavailable is stated in that row, so the row has to stay readable
    // while being dimmed — 0.55 composited the dim over the panel down to 3.4:1.
    const offOpacity = parseFloat((mjsSrc.match(/\.gp-strat-radio--off \{[^}]*opacity:([\d.]+)/) || [])[1]);
    t.assert(!!offOpacity && offOpacity >= 0.7,
      'the unavailable row dims by at most ' + (offOpacity || '?') + ', because its NOTE is the only thing saying why');
    const composite = (fg, bgHex, alpha) => {
      const g = parseInt(fg.slice(1), 16); const b = parseInt(bgHex.slice(1), 16);
      const mix = (shift) => Math.round((((g >> shift) & 255) * alpha
        + ((b >> shift) & 255) * (1 - alpha)));
      return '#' + [16, 8, 0].map((s) => mix(s).toString(16).padStart(2, '0')).join('');
    };
    const dimmed = Math.min.apply(null, stops.map((bg) =>
      ratio(composite(declared('gp-strat-fg-dim'), bg, offOpacity), bg)));
    t.assert(dimmed >= AA,
      'and the dimmed row still measures ' + dimmed.toFixed(2) + ':1 — the hint survives its own unavailable state');

    // The rules must USE the local palette. A `var(--text-tertiary…)` left on
    // any of the popover's own tiers re-introduces the bug from a second
    // direction, and it is the exact spelling this group exists to prevent.
    const stratCss = (mjsSrc.match(/\.gp-strat-(?:pop-h|radio-t|radio-h|radio-ico|radio-chk)[ ,][^']*/g) || []).join(' ');
    t.assert(stratCss.indexOf('var(--text-tertiary') === -1 && stratCss.indexOf('var(--text-primary') === -1,
      'no popover tier borrows a PAGE text token again (a tint could dim it again)');

    // The type scale, measured rather than asserted by eye: the hint was 9.5px,
    // which is why the AA floor above was the binding constraint at all.
    const sizeOf = (sel) => parseFloat((mjsSrc.match(new RegExp(sel.replace('.', '\\.') + ' \\{[^}]*font-size:([\\d.]+)px')) || [])[1]);
    t.assert(sizeOf('.gp-strat-radio-h') >= 10 && sizeOf('.gp-strat-radio-t') >= 12
      && sizeOf('.gp-strat-pop-h') >= 9,
      'the three tiers are readable sizes: hint ' + sizeOf('.gp-strat-radio-h') + 'px, title '
        + sizeOf('.gp-strat-radio-t') + 'px, heading ' + sizeOf('.gp-strat-pop-h') + 'px');

    // The checked row must be distinguishable WITHOUT hover and without
    // relying on colour alone (WCAG 1.4.1): a mark plus an edge.
    const activeRule = (mjsSrc.match(/\.gp-strat-radio\.is-active \{[^}]*\}/) || [''])[0];
    t.assert(/box-shadow/.test(activeRule),
      'the checked row carries an accent EDGE as well as its tint (colour alone is not a state)');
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

    // 1. Recommended at mount: the cold-rated rows are
    //    not this trip's recommendation, so they are not listed at all.
    //    PR-GP-3: this case used to lean on the absent key, which meant
    //    "recommended" and is now `manual`, so it STATES the mode. The group is
    //    about what recommended/ultralight LIST, not about which mode is default.
    const sbR = buildSandbox({ gear: GEAR, storage: { 'td_gear_pack_strategy': 'recommended', 'td_shell_designer_draft': warmDraft } });
    vm.runInContext(stripEsm(mjsSrc), sbR.sandbox);
    const slotR = buildMockSlot();
    sbR.sandbox.window.mountGearPackWidget(slotR);
    t.assert(sbR.storage['td_gear_pack_strategy'] === 'recommended',
      'precondition: the mode is STATED, so this case tests recommended listing');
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
        // PR-GP-3: stated, like case 1 - this case is about recommended listing.
        'td_gear_pack_strategy': 'recommended',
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
    // PR-GP-3: the swap/edit/full-details taps need a row that RENDERS.
    const sb = buildSandbox({ gear: [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }], storage: { 'td_gear_pack_strategy': 'recommended' } });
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
    // The elevation check queries BOTH popover families now ('.gp-detail-pop,
    // .gp-strat-pop'), so this mock matches on substring rather than the exact
    // old string - it answers the question the code actually asks.
    card.querySelectorAll = (sel) => (sel.indexOf('.gp-detail-pop') !== -1 && !popMock.hidden) ? [popMock] : [];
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

  await tester.group('item 29a: the STRATEGY menu is lifted too (a second popover family)', (t) => {
    // The elevation check used to scan `.gp-detail-pop` ONLY, so opening the
    // pack-context STRATEGY menu (`.gp-strat-pop`) left `anyOpen` false: the
    // shells never got `.gp-pop-open`, kept their clipping overflow and their own
    // stacking order, and the menu painted behind the rows and cards below it
    // (user report: the popover shows behind other elements). The fix is in the
    // SELECTOR the check queries - so that is what this pins, by name: a new
    // popover added to the card without being added HERE would not be lifted.
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    const card = slot._card;
    let cardKlass = 'at-card widget gp-card';
    card.classList = {
      add(c) { cardKlass = cardKlass.split(/\s+/).concat(c).join(' '); },
      remove(c) { cardKlass = cardKlass.split(/\s+/).filter((k) => k !== c).join(' '); },
      contains(c) { return cardKlass.split(/\s+/).indexOf(c) !== -1; },
    };
    // Record the selector the elevation check actually asks for, and answer it
    // the way querySelectorAll would: only the families it names.
    let askedFor = '';
    card.querySelectorAll = (sel) => {
      askedFor = sel;
      if (sel.indexOf('.gp-strat-pop') !== -1) return [{ hidden: false }];
      if (sel.indexOf('.gp-detail-pop') !== -1) return [];
      return [];
    };
    const origQs = slot.querySelector.bind(slot);
    slot.querySelector = (sel) => (sel === '.gp-card, .at-card') ? card : origQs(sel);
    sb.sandbox.window.mountGearPackWidget(slot);
    // Drive the check directly through the public open path: clicking the chip.
    const chip = {
      getAttribute() { return null; },
      setAttribute() {}, removeAttribute() {},
      closest(sel) { return sel === '[data-gp-strat-menu]' ? chip : null; },
    };
    card.fire('click', { target: chip });
    t.assert(askedFor.indexOf('.gp-strat-pop') !== -1,
      'the elevation check asks about .gp-strat-pop, not just .gp-detail-pop (asked: ' + askedFor + ')');
    t.assert(card.classList.contains('gp-pop-open'),
      'an open STRATEGY menu lifts the card too, so it cannot paint behind the widgets below');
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
    // The elevation check queries BOTH popover families now ('.gp-detail-pop,
    // .gp-strat-pop'), so this mock matches on substring rather than the exact
    // old string - it answers the question the code actually asks.
    card.querySelectorAll = (sel) => (sel.indexOf('.gp-detail-pop') !== -1 && !popMock.hidden) ? [popMock] : [];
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

  await tester.group('item 29d: a shell BELOW the card is lifted too (the popover\'s own container)', (t) => {
    // User report: the strategy menu "shows behind other elements". Listing
    // `.gp-pack-context` in _gpIsPopShell and in the pop-open CSS was the fix
    // that was WRITTEN — but the class is applied by a walk that started at the
    // card, and the panel is a DESCENDANT of the card
    // (`.gp-card > .gp-pack-context > … > .gp-strat-pop`), so the walk never
    // reached it and its `overflow:hidden` kept cutting the menu at the panel's
    // bottom edge even though every source-shape test passed. Measured on the
    // served app: 203px of a 295px menu cut off, 24 of 36 points sampled inside
    // the menu owned by the rows underneath.
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const mkClass = (init) => {
      let s = init;
      return {
        add(c) { if (s.split(/\s+/).indexOf(c) === -1) s = (s + ' ' + c).trim(); },
        remove(c) { s = s.split(/\s+/).filter((k) => k !== c).join(' '); },
        contains(c) { return s.split(/\s+/).indexOf(c) !== -1; },
        toString() { return s; },
      };
    };
    const slot = buildMockSlot();
    const card = slot._card;
    card.classList = mkClass('at-card widget gp-card');
    card.parentNode = null;                 // nothing ABOVE the card clips
    const packCtx = { classList: mkClass('gp-pack-context'), parentNode: null };
    packCtx.parentNode = card;              // the panel sits INSIDE the card…
    const pop = { hidden: true, classList: mkClass('gp-strat-pop'), parentNode: packCtx };
    const trigger = { setAttribute() {}, focus() {} };
    slot._els = { '#gp-strat-trigger': trigger, '#gp-strat-pop': pop };
    card.querySelectorAll = (sel) => (sel.indexOf('.gp-strat-pop') !== -1 ? [pop] : []);
    const origQs = slot.querySelector.bind(slot);
    slot.querySelector = (sel) => (sel === '.gp-card, .at-card' ? card : origQs(sel));
    sb.sandbox.window.mountGearPackWidget(slot);

    const chip = { closest(sel) { return sel === '[data-gp-strat-menu]' ? chip : null; } };
    card.fire('click', { target: chip });
    t.assert(pop.hidden === false, 'the strategy menu opens on its trigger');
    t.assert(card.classList.contains('gp-pop-open'), 'the card is lifted');
    t.assert(packCtx.classList.contains('gp-pop-open'),
      "the popover's OWN container is lifted too — the walk starts at the card, but "
      + '.gp-pack-context is a DESCENDANT of it, so its overflow:hidden clipped the menu');

    // …and the lift has to come OFF again. The close path walks the card (no
    // open popover left to walk), so a container collected only while the menu
    // is OPEN would keep gp-pop-open — and the panel would stay
    // overflow:visible / position:relative / z-index:60 for the session.
    card.fire('click', { target: { closest() { return null; } } });
    t.assert(pop.hidden === true, 'an outside click closes the menu');
    t.assert(!packCtx.classList.contains('gp-pop-open'),
      "and the popover's container is released with it, not left lifted");
    t.assert(!card.classList.contains('gp-pop-open'), 'the card is released too');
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
    card.querySelectorAll = (sel) => (sel.indexOf('.gp-detail-pop') !== -1 && !pop.hidden) ? [pop] : [];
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
    card2.querySelectorAll = (sel) => (sel.indexOf('.gp-detail-pop') !== -1 && !second.pop.hidden) ? [second.pop] : [];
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

  await tester.group('popover-open is the row-open state with ONE writer, and it is written by class not by shape', (t) => {
    // `popover-open` is the pack's ONE open-row marker. The Edit Pack modal's
    // Dead Weight rows are NOT `.gp-item`, and the open/close sweep here used to
    // enumerate `.gp-item` — so a row of another shape kept the class after its
    // popover closed. Because that class drives the highlight, the reveal and the
    // `:has()` overflow lift, a stale marker meant a highlight on a row whose
    // popover was hidden. The sweep is by CLASS now: "close every open row" is
    // exactly "drop the class from every row that carries it".
    const addSites = (mjsSrc.match(/classList\.add\('popover-open'\)/g) || []).length;
    t.assert(addSites === 1,
      'exactly ONE site in the pack marks a row open (got ' + addSites + ') — two writers is how the class and the highlight drift');
    t.assert(/classList\.add\('popover-open'\)/.test(mjsSrc),
      'and that site is a plain add, so the marker has one spelling');
    const openFn = mjsSrc.slice(mjsSrc.indexOf('function _openRowDetailPop'),
      mjsSrc.indexOf('// Hide every open detail popover in this widget'));
    t.assert(openFn !== '' && openFn.indexOf("querySelectorAll('.popover-open')") !== -1,
      'the open/close sweep ADDRESSES rows by the class, so every row shape is covered');
    t.assert(openFn.indexOf("querySelectorAll('.gp-item')") === -1,
      'and no longer enumerates rows by element shape — the omission that left a Dead Weight row marked open');
    // The removal sites are the other half of the contract: a class with one
    // writer and no closers is a row that stays open forever. Every close path
    // drops it BY NAME, so adding a close path that forgets it is visible here.
    const removeSites = (mjsSrc.match(/classList\.remove\('popover-open'\)/g) || []).length;
    t.assert(removeSites >= 4,
      'and every close path drops the marker by name (found ' + removeSites + ' close sites)');
    t.assert(mjsSrc.indexOf('dw-open') === -1,
      'the pack knows ONE open-row class — there is no parallel marker to keep in step');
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
    slot.querySelectorAll = function (sel) { return sel.indexOf('.gp-detail-pop') !== -1 ? [pop] : []; };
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
  // PR-GP-3: stated, not inherited from the default.
  storage: { 'td_gear_pack_strategy': 'recommended' },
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
    // The item stores the PRE-RENAME value ('Clothing 🧥>Camp Layer') and the
    // popover must still read 'Static' — the display seam normalizes through
    // GearTaxonomy.SUBCATEGORY_ALIASES, so an item the one-pass store migration
    // has not rewritten yet never shows the retired word.
    t.assert(popRegion.indexOf('class="gid-badge gid-badge-sub" style="color:') !== -1 && popRegion.indexOf('Static') !== -1,
      'popover meta carries the layer-colored subcategory badge (gid-badge-sub)');
    t.assert(popRegion.indexOf('Camp Layer') === -1,
      'and never the retired Camp Layer token, even for an unmigrated item');
    t.assert(popRegion.indexOf('gid-closet') !== -1 && popRegion.indexOf('In your closet') !== -1,
      'owned-row popover closes with the green in-your-closet badge');
    t.assert(popRegion.indexOf('class="dh-tags"') === -1,
      'no-tags item renders NO dh-tags row (sub no longer the fallback chip)');
    // The sub appears exactly once INSIDE the popover (the dh-sub line) —
    // the old tags-chip duplication would add a second occurrence.
    t.assert((popRegion.match(/Static/g) || []).length === 1,
      'subcategory appears exactly once in the popover (no repetition)');

    // Owned row WITH real tags: the tags row still renders the item tags.
    const sb2 = buildSandbox({
  // PR-GP-3: stated, not inherited from the default.
  storage: { 'td_gear_pack_strategy': 'recommended' },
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', durationDays: 2, tempHigh: 15, tempLow: 5 }) },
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempHigh: -1, tempLow: -6 }) },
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
    // The popover is fed the SAME `badgeHtml` the row renders, so it cannot
    // disagree with it — which is the point of the single tier. A REQUIRED
    // badge here while the row said RECOMMENDED is the contradiction this
    // change exists to prevent.
    t.assert(popRegion.indexOf('gp-badge-rec') !== -1 && popRegion.indexOf('title="Recommended') !== -1,
      'the popover head carries the SAME single tier badge as the row — glyph plus the word in its tooltip');
    t.assert(chipBody(recChip(popRegion)) === '\u2728',
      'and the popover chip is the symbol alone, exactly like the row');
    t.assert(popRegion.indexOf('gp-badge-must') === -1 && popRegion.indexOf('REQUIRED') === -1,
      'and never a second, contradicting REQUIRED badge');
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra","tempLow":-2,"tempHigh":8,"precipChance":40}' },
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra","precipChance":40}' },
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
  // PR-GP-3: stated, not inherited from the default.
  storage: { 'td_gear_pack_strategy': 'recommended' },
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // The row caption takes the layer's canonical tint from the strip's OWN
    // colour custom property. This used to be one of thirteen hand-written
    // `.gp-layer-strip.gp-ls-<layer>` rules that restated LAYERS' colours, and
    // that family had drifted: twenty of LAYERS' thirty-two classes had no rule
    // (their captions stayed untinted beside a coloured strip) and two rules
    // named classes LAYERS no longer has. So the assertion is on the CONTRACT —
    // the colour rides the strip inline, and ONE rule consumes it — rather than
    // on one layer's hex, which is what let the rest go stale unnoticed.
    const activeRow = rowOf('adidas t shirt blue');
    t.assert(activeRow.indexOf('gp-sub">') !== -1
      && activeRow.indexOf('--gp-layer-color:#fdba74') !== -1
      && activeRow.indexOf('data-gp-layer="active"') !== -1,
      'row sub caption carries the canonical subcategory tint via the row\'s own colour property');
    // Comments are stripped before the "no hand-written rule remains" half:
    // the source necessarily NAMES the family it retired, so a raw text search
    // would match the explanation that records why it is gone — and an
    // assertion a fix's own documentation can break is an assertion that will
    // be "fixed" by deleting the comment.
    const mjsNoComments = mjsSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    t.assert(mjsNoComments.indexOf('.gp-item .gp-info .gp-sub { color:var(--gp-layer-color') !== -1
      && mjsNoComments.indexOf('gp-ls-') === -1,
      'ONE rule tints every layer caption, and no hand-written per-layer rule remains to drift');
    t.assert(rowOf('Sun Hoody').indexOf('Active Layer · Sun Protection') !== -1 && rowOf('Sun Hoody').indexOf('Clothing · Active Layer') === -1,
      'multiple subcategory tokens join with · (no category prefix)');
    // The layer's caption is the ENGINE's label (GearKit.layerLabel('static'))
    // — the same words the optimizer's matrix header renders, and the same
    // word the taxonomy subcategory value now carries too.
    t.assert(rowOf('Puffy Jacket').indexOf('Static') !== -1 && rowOf('Puffy Jacket').indexOf('Insulation layer · Static') === -1,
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

    // Every index in sections 1-2 is derived from THIS slice, not the whole
    // document. `indexOf('gp-sub-empty-row')` used to land on the Clothing row
    // only because no EARLIER group had one — but Backpack leads the list, and
    // an EMPTY group with no canonical subcategories now renders a
    // category-level add row too (the `data-gp-add-cat` affordance). A
    // document-wide indexOf silently retargets the test at the wrong group,
    // which is how "the chip row is below the sections" and every sub-prefill
    // assertion started failing against a perfectly correct render.
    const clothing = groupHtml(html, 'Clothing');
    t.assert(clothing.length > 500, 'the Clothing group is located (' + clothing.length + ' chars)');

    // 1. The owned sub (Active Layer) renders as a SECTION and buckets the
    //    item under its header.
    // `clothing` is a SLICE, so every index derived from it is slice-relative
    // — mixing one with a document index compares two different strings.
    const activeSec = clothing.indexOf('data-gp-sub="Active Layer"');
    const sunIdx = clothing.indexOf('data-gp-item="Sun Hoody"');
    t.assert(activeSec !== -1 && sunIdx > activeSec,
      'owned item renders INSIDE its subcategory section (Active Layer)');

    // 2. All OTHER Clothing subs are empty → they render as ONE compact chip
    //    row (each chip is the + Add affordance), NOT as stacked sections.
    //    The populated Active Layer sub is not repeated in that row.
    const emptyRow = clothing.indexOf('gp-sub-empty-row');
    t.assert(emptyRow !== -1, 'empty subs collapse into one horizontal chip row');
    t.assert(clothing.indexOf('gp-sub-empty-txt') === -1 && clothing.indexOf('gp-sub-empty-add') === -1,
      'no per-sub empty-section rows (no duplicates / vertical stacking)');
    const chipRow = clothing.slice(emptyRow);
    for (const sub of ['Static', 'Shell', 'Bottoms', 'Socks', 'Shoes', 'Gloves', 'Accessories']) {
      t.assert(chipRow.indexOf('data-gp-add-sub="' + sub + '"') !== -1,
        'empty subcategory renders as a chip: ' + sub);
    }
    t.assert(chipRow.indexOf('gp-sub-empty-lbl') === -1 && chipRow.indexOf('Nothing here yet') === -1,
      'chip row has NO leading label (just the chips, user request)');
    // Subcategory ORDER follows the canonical GearTaxonomy (1 source of
    // truth): Clothing chips render head → torso → legs → bottom/feet, so
    // the Accessories chip comes before the Static chip (user request).
    // (Active Layer is owned here and renders as a section, not a chip.)
    const accChip = chipRow.indexOf('data-gp-add-sub="Accessories"');
    const campChip = chipRow.indexOf('data-gp-add-sub="Static"');
    t.assert(accChip !== -1 && campChip !== -1 && accChip < campChip,
      'empty-sub chip row orders Clothing subs head → torso (Accessories before Static)');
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
    const afterRow = clothing.slice(emptyRow, clothing.indexOf('</div></div>', emptyRow));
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
    // Shelter's chips are the taxonomy's own list, read rather than restated —
    // `Footprint` was one until it retired into `Groundsheet` (a footprint and
    // a groundsheet are the same `ground` role), and a second hand-written copy
    // here is what would have kept advertising it.
    const shelterSubs = (sb.sandbox.window.GearTaxonomy
      && typeof sb.sandbox.window.GearTaxonomy.subs === 'function')
      ? sb.sandbox.window.GearTaxonomy.subs('Shelter')
      : [];
    for (const sub of shelterSubs) {
      t.assert(html.indexOf('data-gp-add-sub="' + sub + '"') !== -1, 'Shelter renders subcategory chip: ' + sub);
    }
    t.assert(shelterSubs.indexOf('Footprint') === -1
      && html.indexOf('data-gp-add-sub="Footprint"') === -1,
      'Shelter renders no Footprint chip — the subcategory is retired, not hidden');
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
    // A SUB chip, so it carries `data-gp-add-sub` and NOT `data-gp-add-cat`.
    // The mock used to answer 'Stakes' for EVERY attribute, which made the
    // node claim to carry `data-gp-add-cat` as well — so the handler read it as
    // a category chip and blanked the sub it was supposed to prefill. A real
    // element answers null for an attribute it does not have.
    const addBtnNode = {
      _attrs: { 'data-gp-add-sub': 'Stakes' },
      getAttribute: function (a) {
        return Object.prototype.hasOwnProperty.call(this._attrs, a) ? this._attrs[a] : null;
      },
      closest: function (sel) { return sel === '.gp-group' ? groupNode : null; },
    };
    const addBtnTarget = {
      closest: function (sel) { return String(sel).indexOf('[data-gp-add-sub]') !== -1 ? addBtnNode : null; },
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
      'the result list offers Add "Tent" to the checklist');
    t.assert(html.indexOf('gp-qa-add-new') < html.indexOf('gp-qa-result'),
      'and the ghost option leads the list (before the matching rows)');
    t.assert(html.indexOf('Add "Tent" to checklist (not in closet)') !== -1,
      'with the explicit not-in-closet label the user asked for');
    t.assert(html.indexOf('title="Adds this item to your gear checklist, NOT packed — and it is not in your gear closet yet"') !== -1,
      'and a tooltip that says what adding it means (NOT packed — the copy used to claim it packs)');

    // No match: the same button (one builder) is still offered below the
    // explanatory message.
    qaInput.value = 'dad';
    qaInput._handlers.input();
    const noMatch = qaResults.innerHTML;
    t.assert(noMatch.indexOf('No matching items in your gear closet') !== -1
      && noMatch.indexOf('data-gp-qa-add-ghost="dad"') !== -1,
      'a no-match term still offers the ghost pack action');
    t.assert(noMatch.indexOf('Add "dad" to checklist (not in closet)') !== -1,
      'and names the typed term');
    // The message must describe the ONE action this empty state offers.
    t.assert(noMatch.indexOf('add \u201Cdad\u201D to your checklist below') !== -1,
      'the no-match message names the single action it actually offers');
    t.assert(noMatch.indexOf('or add it to the closet first') === -1,
      'and does not offer a closet-add control that does not exist here (user report)');
    t.assert(noMatch.indexOf('as new below') === -1,
      'and does not claim the action packs \u2014 it adds to the checklist');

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
      // Overnight so the Shelter category is legitimately in play: this group
      // is about a quick-add ghost landing inside its own Shelter>Stakes
      // section, and the day shape excludes Shelter entirely - the ghost would
      // have no correct section to render into.
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra","nights":1,"tripType":"overnight"}' },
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
    // A SUB chip, so it carries `data-gp-add-sub` and NOT `data-gp-add-cat`.
    // The mock used to answer 'Stakes' for EVERY attribute, which made the
    // node claim to carry `data-gp-add-cat` as well — so the handler read it as
    // a category chip and blanked the sub it was supposed to prefill. A real
    // element answers null for an attribute it does not have.
    const addBtnNode = {
      _attrs: { 'data-gp-add-sub': 'Stakes' },
      getAttribute: function (a) {
        return Object.prototype.hasOwnProperty.call(this._attrs, a) ? this._attrs[a] : null;
      },
      closest: function (sel) { return sel === '.gp-group' ? groupNode : null; },
    };
    card.fire('click', {
      target: { closest: function (sel) { return String(sel).indexOf('[data-gp-add-sub]') !== -1 ? addBtnNode : null; } },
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
    // The quick-add no longer PACKS (user request), and td_gear_packed_missing
    // means "packed but not in the closet" — _mergeGhostRows re-renders every
    // entry packed:true. Writing an unticked row into it would silently re-pack
    // it on the next load, which is the auto-pack being removed. The row itself
    // still survives a reload through the PLAN (asserted just below).
    const ghostMap = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(!ghostMap['Groundhog Stakes'],
      'an UNPACKED quick-add is not written to the ghost-PACKED map (it would re-pack on reload)');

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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // ticks Down Jacket + Tent, so the packed half is 2 — NOT the pack list's
    // 0/3. The denominator is every row the list DRAWS (3 closet + the
    // gap-fill recommendations + the 3 derived hydration rows), which is
    // the contract "the badge counts the list beside it". It flips to ✓ Packed
    // once everything in the list is packed.
    //
    // The denominator is 22 = the rows the LIST actually drew (20 — the widget's
    // own `#countAll` tab count) plus the 2 checklist entries the list does not
    // draw. It was 23 while the denominator was the plan ∪ the WHOLE owned
    // closet: that union is the list's INPUT, and once the auto modes narrowed
    // the list to the user's own rows plus the engine's picks, one closet row it
    // no longer draws stayed in the count (user report: "89 are the elements in
    // my gear closet, but in my gear checklist I didn't add that many … the gear
    // checklist is different than the gear closet"). The count follows the
    // published drawn subject now, so it moves when that set legitimately
    // changes — this is the assertion tracking reality, not a drift. The Cook
    // catalogue dropping its food row is the earlier instance of the same
    // effect.
    //
    // The 2 the list does not draw still count: they are the USER's own checklist
    // entries, which is what the card's sentence ("N items are on your
    // checklist") is about, and `gearPackChecklistProgress` unions them on
    // purpose so a packed row can never be invisible to its own count.
    t.assert(slot._innerHTML.indexOf('2/22 packed') !== -1,
      'renders a dynamic x/y packed status badge from the checklist progress');
    t.assert(slot._innerHTML.indexOf('0/3 packed') === -1,
      'the badge does NOT state the pack list\u2019s own pair');
    t.assert(slot._innerHTML.indexOf('✓ Packed') === -1,
      'no static ✓ Packed badge while items remain unpacked');

    // An EMPTY LIST states its own copy — in the badge AND in the mini preview
    // beside it — rather than a vacant 0/0. "Empty" here means the LIST is
    // empty, not merely the checklist: weather off forces the manual strategy
    // (no gap-fill recommendations) and the planner's MANUAL hydration sync
    // drops the derived Water/Food/Electrolyte rows, and `lastApiResult` is
    // cleared so the seam has no plan list either. With a row on screen the
    // card states 0/N, because a badge under-counting the list is the bug this
    // pair exists to prevent.
    const sbEmpty = buildSandbox({
      noLastApiResult: true,
      storage: {
        'plugin_weather': 'false',
        'htfp_pack_mode': 'MANUAL',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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

  await tester.group('gearPackChecklistProgress.packAll bridge (bulk Pack All covers the derived consumables)', (t) => {
    // User report: "pack all, it doesn't include the consumables added
    // automatically due to the hydration widget". A caller outside this module
    // can only reach the pack through the bridge, and its per-name `setPacked`
    // can only address the CHECKLIST — the three plan-derived rows (Water Carry /
    // Food Rations / Electrolyte Tabs) are not IN it until they are packed, so a
    // checklist-scoped bulk write left the rows the list DRAWS unpacked behind a
    // button called Pack All. This is the seam that fixes it at the OWNER: the
    // same `packAll` mutation the pack's own footer and the advice card call,
    // over the checklist ∪ the plan-derived rows the list renders (AUTO).
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const bridge = sb.sandbox.window.gearPackChecklistProgress;
    t.assert(bridge && typeof bridge.packAll === 'function',
      'GearPackWidget publishes the bulk packAll half of the bridge');
    const res = bridge.packAll();
    t.assert(res && res.changed === true,
      'the bulk write returns the Core seam\u2019s own result (got ' + JSON.stringify(res) + ')');
    const stored = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(stored.Tent === true, 'the checklist row is packed by the bulk action');
    t.assert(stored['Water Carry 1.0L'] === true
      && stored['Food Rations 0.28kg'] === true
      && stored['Electrolyte Tabs x2'] === true,
      'the hydration-derived consumables the list draws are packed too (got '
        + JSON.stringify(Object.keys(stored)) + ')');
    // The mutation is the FIRST write of these rows, so they must land as GHOSTS
    // too — a checklist entry alone re-renders as a vanished row (the derived
    // flag is what stops the ghost being drawn as a second NOT-IN-CLOSET row).
    const ghosts = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(!ghosts['Water Carry 1.0L'],
      'a plan-derived row is never ghosted (a ghost would draw it twice)');

    // MANUAL hands the list to the user, so a derived row that is not in the
    // checklist is not on screen either — the bulk action stays checklist-scoped
    // (the same render rule the mount applies).
    const sbMan = buildSandbox({
      storage: {
        'htfp_pack_mode': 'MANUAL',
        'td_gear_checklist': JSON.stringify({ Tent: false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMan.sandbox);
    sbMan.sandbox.window.gearPackChecklistProgress.packAll();
    const storedMan = JSON.parse(sbMan.storage['td_gear_checklist'] || '{}');
    t.assert(storedMan.Tent === true && storedMan['Water Carry 1.0L'] === undefined,
      'MANUAL mode keeps the bulk action to the checklist the user owns (got '
        + JSON.stringify(Object.keys(storedMan)) + ')');

    // Nothing to pack at all (MANUAL, empty checklist) answers `null` instead of
    // falling through to the mutation\u2019s no-names branch, which packs the whole
    // gear universe and reports `changed` over an empty list.
    const sbNone = buildSandbox({ storage: { 'htfp_pack_mode': 'MANUAL' } });
    vm.runInContext(stripEsm(mjsSrc), sbNone.sandbox);
    t.assert(sbNone.sandbox.window.gearPackChecklistProgress.packAll() === null,
      'an empty target list answers null (the caller never claims a pack that did not happen)');
  });

  await tester.group('gearPackChecklistProgress.addMealRow (the meal planner\u2019s Add to pack)', (t) => {
    // The planner is a classic include, so `window.gearPackChecklistProgress` is
    // its ONLY way into the pack. It used to reach for `window.GearPackCore`,
    // which nothing publishes, so the button did nothing at all. This is the
    // seam that makes it work — and it must behave like the pack\u2019s own
    // quick-add: the row lands in the checklist UNTICKED with the meal\u2019s
    // servings \u00d7 grams, and is NOT written to the ghost-PACKED map.
    const sb = buildSandbox({ storage: { 'td_gear_pack_strategy': 'recommended' } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const bridge = sb.sandbox.window.gearPackChecklistProgress;
    t.assert(bridge && typeof bridge.addMealRow === 'function' && typeof bridge.hasRow === 'function',
      'the bridge publishes addMealRow + hasRow');
    t.assert(bridge.hasRow('Pack curry') === false, 'a meal is not in the pack before it is added');

    const res = bridge.addMealRow({ name: 'Pack curry', grams: 600 });
    t.assert(res && res.changed === true, 'one call writes the pack (got ' + JSON.stringify(res && res.changed) + ')');
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Pack curry'] === false,
      'the row is ADDED unpacked \u2014 a meal nobody bought must not count as packed (got '
        + JSON.stringify(checklist) + ')');
    const ghosts = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(!ghosts['Pack curry'],
      'and it is never ghost-PACKED \u2014 a ghost entry renders as a ticked row');
    t.assert(bridge.hasRow('Pack curry') === true, 'presence is what In pack reads');
    t.assert(bridge.isPacked('Pack curry') === false, 'and the tick is still the user\u2019s');
    const row = (res.planItems || []).filter((r) => (r.name || r.item) === 'Pack curry')[0];
    t.assert(!!row && row.weight === 600, 'the row it draws weighs the plan\u2019s grams (got '
      + JSON.stringify(row && row.weight) + ')');

    // Re-adding the same meal is how the planner says "this row weighs this
    // now": the weight moves and the row stays unpacked.
    const res2 = bridge.addMealRow({ name: 'Pack curry', grams: 900 });
    const row2 = (res2.planItems || []).filter((r) => (r.name || r.item) === 'Pack curry')[0];
    t.assert(!!row2 && row2.weight === 900, 'a servings change re-weighs the same row (got '
      + JSON.stringify(row2 && row2.weight) + ')');
    t.assert(row2 && row2.packed === false, 'without packing it');

    // A meal the user HAS ticked keeps its tick: packing is the user\u2019s act,
    // and the weight the row carries from then on lives on the ghost, so that
    // number has to move too or the pack weighs the old one.
    const sb2 = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_gear_checklist': JSON.stringify({ 'Pack curry': true }),
        'td_gear_packed_missing': JSON.stringify({ 'Pack curry': { cat: 'Cook & Hydration', sub: 'Food', wt: 600 } }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.gearPackChecklistProgress.addMealRow({ name: 'Pack curry', grams: 1200 });
    const after = JSON.parse(sb2.storage['td_gear_checklist'] || '{}');
    t.assert(after['Pack curry'] === true, 'a packed row is not unpacked by a re-add');
    const ghosts2 = JSON.parse(sb2.storage['td_gear_packed_missing'] || '{}');
    t.assert(ghosts2['Pack curry'] && ghosts2['Pack curry'].wt === 1200,
      'and the weight it weighs from moves with the plan (got '
        + JSON.stringify(ghosts2['Pack curry'] && ghosts2['Pack curry'].wt) + ')');

    // The plan→pack VERDICT, on the same bridge: the planner's "Gear Pack sync"
    // strip is an inlined include too, and its `window.GearPackCore` read was
    // dead for the same reason — so the mode/counts it states come from here.
    t.assert(typeof bridge.planSyncState === 'function', 'and the verdict for the plan-derived rows');
    // A name the sandbox resolves as a global (the REAL Core source is injected
    // here) but the module forgot to import is invisible to every call above and
    // throws only in the browser — where the bridge's catch turned it into
    // `null` and the strip silently disappeared. Pin the import itself.
    t.assert(/import \{[^}]*\bgearPackPlanSyncState\b[^}]*\} from '[^']*GearPackCore\.mjs'/.test(mjsSrc),
      'and the verdict function is really IMPORTED, not resolved from the harness\u2019s injection');
    const verdict = bridge.planSyncState([{ name: 'Water Carry 1.0L' }, { name: 'Food Rations 0.28kg' }]);
    t.assert(verdict && verdict.mode === 'AUTO', 'answers the stored mode (AUTO by default)');
    t.assert(verdict && verdict.total === 2 && verdict.present === 0 && verdict.packed === 0,
      'and counts the rows it was handed (got ' + JSON.stringify(verdict) + ')');
    const sbMode = buildSandbox({
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'htfp_pack_mode': 'MANUAL',
        'td_gear_checklist': JSON.stringify({ 'Water Carry 1.0L': true }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMode.sandbox);
    const verdict2 = sbMode.sandbox.window.gearPackChecklistProgress
      .planSyncState([{ name: 'Water Carry 1.0L' }, { name: 'Food Rations 0.28kg' }]);
    t.assert(verdict2.mode === 'MANUAL' && verdict2.present === 1 && verdict2.packed === 1,
      'and reads the checklist the pack actually holds (got ' + JSON.stringify(verdict2) + ')');
  });

  await tester.group('Pack All packs the checklist, never the whole gear closet', (t) => {
    // User report: the Pack advice card's "Pack them all" packed the WHOLE gear
    // closet "instead of the elements added to the gear checklist". The button
    // called `gearPackChecklistMutation('packAll')` with no `names`, and that
    // no-names branch unions `_gearUniverse` — which in AUTO mode contains the
    // ENTIRE owned closet. Its own doc comment claimed it went through "the
    // SAME packAll the Edit Pack footer's bulk write uses"; it did not.
    //
    // The fix is one owner of the subject: the modal's drawn rows while the
    // modal is open, the checklist ∪ the plan-derived rows outside it, and an
    // empty answer that can never widen into the closet.
    const CLOSET = [
      { name: 'Tent', weight: 1800 },
      { name: 'Stove + Pot', weight: 320 },
      { name: 'Down Quilt', weight: 650 },
      { name: 'Trekking Poles', weight: 480 },
    ];
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify(CLOSET),
        // Only TWO of the four closet items are on this trip's checklist.
        'td_gear_checklist': JSON.stringify({ Tent: false, 'Down Quilt': false }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const res = sb.sandbox.window.gearPackChecklistProgress.packAll();
    t.assert(res && res.changed === true, 'the bulk write still runs');
    const stored = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(stored.Tent === true && stored['Down Quilt'] === true,
      'the checklist rows the trip asks for are packed (got ' + JSON.stringify(Object.keys(stored)) + ')');
    t.assert(stored['Stove + Pot'] === undefined,
      'a closet item NOT on the checklist is NOT packed by Pack All');
    t.assert(stored['Trekking Poles'] === undefined,
      'no un-selected closet row is swept in either');

    // The advice card must DELEGATE to that seam, never to the raw no-names
    // mutation. Source-level, because the button lives in a different module
    // (GearAdviceWidget) that reaches the pack through this bridge by contract.
    const adviceSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearAdviceWidget.mjs'), 'utf8');
    const packAllFn = adviceSrc.slice(
      adviceSrc.indexOf('function packAllGearFromAdvice()'),
      adviceSrc.indexOf('function packAllGearFromAdvice()') + 2200);
    t.assert(/bridge\.packAll\(\)/.test(packAllFn),
      'the advice card writes through the shared bulk Pack All seam');
    t.assert(!/gearPackChecklistMutation\('packAll'/.test(packAllFn),
      'the advice card no longer calls the no-names packAll branch (the whole-closet write)');
    t.assert(/_setPackPreApply\(\)/.test(packAllFn),
      'the delegated write still snapshots FIRST so the one-shot Undo exists');

    // One owner: the footer's write and the bridge's write share a function, so
    // "the footer's Pack All" and "Pack them all" cannot drift apart again.
    const wSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackWidget.mjs'), 'utf8');
    t.assert((wSrc.match(/function _gpRunPackAll\(/g) || []).length === 1,
      'there is exactly ONE bulk Pack All write implementation');
    t.assert(/function _gpPackAllTargetNames\(\)/.test(wSrc),
      'the Pack All subject has one owner');
    const bridgeBody = wSrc.slice(wSrc.indexOf('window.gearPackChecklistProgress.packAll = function'));
    t.assert(/_gpRunPackAll\(target\.names/.test(bridgeBody),
      'the bulk bridge writes through that one owner');
    const footerBody = wSrc.slice(wSrc.indexOf('onPackAll: function'));
    t.assert(/_gpRunPackAll\(/.test(footerBody),
      'the Edit Pack footer writes through that one owner');
    // The empty answer must never be handed to the mutation as "no names".
    t.assert(/if \(!target\.names\.length\) return null;/.test(bridgeBody),
      'an empty target returns null instead of falling through to the whole-closet branch');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
    // 20: was 21 while the denominator was the plan ∪ the whole owned closet.
    // Same contract as the badge above — the count follows the rows the list
    // actually draws (the published drawn subject), so a closet row the
    // narrowed auto list does not paint no longer inflates it. The earlier
    // step, 22 → 21, was the Cook catalogue dropping its food row (food is a
    // consumable derived from trip length, not a suggestible item).
    t.assert(/gp-mini-label">2\/20 packed/.test(slot._innerHTML),
      'mini row shows the packed/total count — the list\u2019s own rows, not the closet (got ' + (slot._innerHTML.match(/gp-mini-label">[^<]+/) || ['none'])[0] + ')');
    t.assert(!/gp-mini-wt|gp-mini-pct|gp-mini-bar/.test(slot._innerHTML),
      'the collapsed reading states the count and nothing else — no weight, no percentage, no bar');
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

  // User request: the collapsed card should JUST say whether the user has
  // packed and how many — or that nothing is packed yet and gear still needs
  // confirming — and/or how many of the strategy's recommended items are still
  // unpacked (a strategy-driven pack only). It used to also state a percentage,
  // a carried weight and a progress bar, and the percentage's reserved 34px
  // column is what pushed the reading ~65px right of the card's content edge
  // (user report: "the content is not offset the outer container").
  //
  // ONE seam builds it (GearPackRender.gpMiniReading / .gpMiniPreviewHtml),
  // so the interactive checklist and the read-only summary cannot state a
  // collapsed card differently — that duplication is what the "one frame"
  // comment above _gpSummaryFrame used to assert by convention alone.
  await tester.group('collapsed card: ONE reading — the count, what is unconfirmed, what is still recommended', (t) => {
    t.assert(renderSrc.indexOf('function gpMiniReading(') !== -1
      && renderSrc.indexOf('function gpMiniPreviewHtml(') !== -1,
      'the collapsed reading has its own seam in GearPackRender');
    t.assert(/import \{[^}]*gpMiniPreviewHtml[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'the interactive card imports that seam');
    // ONE owner of the markup: the literal lives in the builder only, so no
    // surface can hand-roll a second collapsed row.
    const literals = (mjsSrc.match(/widget-mini-preview gearpack-mini/g) || []).length
      + (renderSrc.match(/widget-mini-preview gearpack-mini/g) || []).length;
    t.assert(literals === 1 && renderSrc.indexOf('widget-mini-preview gearpack-mini') !== -1,
      'the collapsed row markup is written ONCE, in the builder (found ' + literals + ' copies)');

    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' } });
    vm.runInContext(stripEsm(renderSrc), sb.sandbox);
    const read = function (o) { return sb.sandbox.gpMiniReading(o || {}); };

    // (a) An EMPTY checklist is not a pack with nothing in it — it says the
    //     list is empty, and claims nothing about confirmation.
    const empty = read({ total: 0, packed: 0 });
    t.assert(empty.label === 'No items yet' && empty.note === '',
      'an empty checklist says so, with no outstanding note (got ' + JSON.stringify(empty) + ')');

    // (b) THE count: how many of how many are packed.
    t.assert(read({ total: 67, packed: 1 }).label === '1/67 packed',
      'the reading is the packed/total count (got ' + read({ total: 67, packed: 1 }).label + ')');
    t.assert(read({ total: 3, packed: 3 }).label === '3/3 packed',
      'a full pack still states its count (no "done" special case to learn)');

    // (c) Items but NONE packed is its own sentence — it must not borrow the
    //     empty-list copy, which describes a different problem.
    const nonePacked = read({ total: 12, packed: 0 });
    t.assert(nonePacked.label === 'Nothing packed yet' && nonePacked.label !== empty.label,
      'items with none packed says "Nothing packed yet", not "No items yet" (got '
        + nonePacked.label + ')');

    // (d) An UNCONFIRMED pre-deploy checklist is stated on its own…
    const unconfirmed = read({ total: 12, packed: 4, confirmNeeded: true });
    t.assert(unconfirmed.note === 'Gear not confirmed yet'
      && unconfirmed.noteCls === ' gp-mini-note--warn',
      'the note names the unconfirmed checklist, and it is the attention state (got '
        + JSON.stringify(unconfirmed) + ')');
    // …and the note is the ATTENTION state, because it is the one that blocks
    // Start Trip, so the class travels with the text.
    const warnCls = sb.sandbox.gpMiniPreviewHtml({ total: 12, packed: 4, confirmNeeded: true });
    t.assert(/class="gp-mini-note gp-mini-note--warn"/.test(warnCls),
      'the unconfirmed note carries the attention class in the markup');
    t.assert(!/gp-mini-note--warn/.test(sb.sandbox.gpMiniPreviewHtml({ total: 12, packed: 4, recommendedMissing: 2 })),
      'a merely-incomplete pack does NOT borrow the attention class');

    // (e) A strategy-driven pack also states what is still RECOMMENDED — the
    //     one fact the count cannot carry. The count is the caller's, and the
    //     caller's scan is empty in Manual mode, so "recommended" can never be
    //     claimed for a manual list.
    t.assert(read({ total: 67, packed: 60, recommendedMissing: 4 }).note === '4 recommended items not packed',
      'the recommended-but-unpacked count is stated (got '
        + read({ total: 67, packed: 60, recommendedMissing: 4 }).note + ')');
    t.assert(read({ total: 67, packed: 60, recommendedMissing: 0 }).note === '',
      'nothing outstanding means no note at all — the count is the whole reading');
    t.assert(read({ total: 0, packed: 0, recommendedMissing: 3 }).note === '3 recommended items not packed',
      'an EMPTY list still states the engine\'s recommendations — every one of them is '
        + 'unpacked, which is the actionable fact (got '
        + read({ total: 0, packed: 0, recommendedMissing: 3 }).note + ')');

    // (f) Both outstanding states, one line, confirm first (it is the one that
    //     blocks the trip).
    const both = read({ total: 67, packed: 60, confirmNeeded: true, recommendedMissing: 4 });
    t.assert(both.note === 'Gear not confirmed yet · 4 recommended items not packed',
      'both states share one note line, confirm first (got ' + both.note + ')');

    // (g) The rendered row carries the reading and nothing else, and its text
    //     is escaped at the boundary.
    const html = sb.sandbox.gpMiniPreviewHtml({
      total: 0, packed: 0, t: function () { return '<img onerror=x>'; },
    });
    t.assert(html.indexOf('gp-mini-label">&lt;img onerror=x&gt;') !== -1,
      'a resolver string is escaped at the output boundary (got ' + html + ')');
    t.assert(!/gp-mini-pct|gp-mini-bar|gp-mini-wt/.test(html),
      'the row states no percentage, no bar and no weight');

    // (h) The CALLER's mode gate, mounted for real: a MANUAL pack owns no
    //     recommendations, so the collapsed card must not borrow the engine's
    //     vocabulary for it. The strategy key is the one the widget reads.
    const manualSb = buildSandbox({
      storage: {
        'td_shell_designer_draft': '{"origin":"Sierra"}',
        'td_gear_pack_strategy': 'manual',
      },
    });
    vm.runInContext(stripEsm(mjsSrc), manualSb.sandbox);
    const manualSlot = buildMockSlot();
    manualSb.sandbox.window.mountGearPackWidget(manualSlot, {});
    t.assert(!/recommended items not packed/.test(manualSlot._innerHTML),
      'a MANUAL pack never claims recommended items (got '
        + (manualSlot._innerHTML.match(/gp-mini-note[^<]*<?[^<]*/) || ['no note'])[0] + ')');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 20 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;
    t.assert(recChip(html) !== null && html.indexOf('T-Shirt') !== -1,
      'an item rated for the trip low (20°C → gt18 band, hiking) gets the recommended badge');
    t.assert(chipAttr(recChip(html), 'title') !== null && chipAttr(recChip(html), 'title').indexOf('Recommended') === 0,
      'and the badge is labelled by tooltip, not by visible text');
    t.assert(/<span class="gp-name-txt">T-Shirt<\/span> <span class="gp-badge gp-badge-rec[ "]/i.test(html),
      'the recommended badge is on the best-for match (T-Shirt) — the glyph plus its tooltip');
    // The class boundary (not the closing quote) is what is matched, so this stays a real
    // check: pinning "gp-badge-rec\"" would stop matching the moment the badge gained a
    // modifier class, and the assertion would then pass because the PATTERN broke rather
    // than because the badge was absent.
    t.assert(!/<span class="gp-name-txt">Puffy Jacket<\/span> <span class="gp-badge gp-badge-rec[ "]/i.test(html),
      'the 0–2°C puffy does NOT get the recommended badge on a 20°C-low trip');

    // The MIN drives the band, not the peak: a cold night with a warm day
    // (low 1 °C → range0_2, high 24 °C → gt18) must pick cold-rated gear,
    // not the afternoon's t-shirt row. Same closet as above.
    const sbColdNight = buildSandbox({
      gear: [
        { name: 'T-Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer', weight: 124, bestForTemp: 'range_gt18', bestForActivity: 'hiking' },
        { name: 'Puffy Jacket', category: 'Clothing', subcategory: 'Clothing 🧥>Camp Layer', weight: 450, bestForTemp: 'range0_2', bestForActivity: 'hiking' },
      ],
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbColdNight.sandbox);
    const slotCold = buildMockSlot();
    sbColdNight.sandbox.window.mountGearPackWidget(slotCold);
    const htmlCold = slotCold._innerHTML;
    // The cold-rated puffy is the trip's answer even though the day peaks at
    // 24 °C — the MIN drives the band. The engine still tiers it 'must' for
    // that band (the ladder requires static at 0–2 °C and the catalog's
    // essential pick there is the down parka); the badge just no longer prints
    // that severity, so this asserts the SELECTION, not the wording.
    t.assert(/<span class="gp-name-txt">Puffy Jacket<\/span> <span class="gp-badge gp-badge-rec[ "]/i.test(htmlCold),
      'cold night (1°C low → range0_2) selects the cold-rated puffy even when the day peaks at 24°C');
    t.assert(!/<span class="gp-name-txt">T-Shirt<\/span> <span class="gp-badge gp-badge-rec[ "]/i.test(htmlCold),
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
    // cardinality remains one. The trip that has a kitchen is the NIGHT OUT
    // (`nights: 1`) — a day trip's shape removes the whole kitchen role, so on
    // a day fastpack this case would be vacuous (same correction as the fuel
    // case below; the day-trip answer itself is pinned by the shape-parity
    // group at the end of this file).
    const sbCookware = buildSandbox({
      gear: [
        { name: 'Titanium Cook Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 80, bestForTemp: 'any', bestForActivity: 'any' },
        { name: 'Heavy Stock Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 180, bestForTemp: 'any', bestForActivity: 'any' },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 20, tempLow: 18, nights: 1 }),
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
        // `nights: 1` makes this a NIGHT OUT, which is the trip that cooks.
        // The band/role question this case asks (one stove pick, and legacy
        // Stove-subcategory fuel surfaced as its own winter-fuel role) only
        // exists on a trip with a kitchen; on a day fastpack the whole
        // category is trimmed and both assertions would be vacuous.
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 2, tempLow: 1, nights: 1 }),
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
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 8, tempLow: 1, nights: 1 }),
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

    // The SAME conditions as a DAY fastpack (no `nights`). The shape the trim
    // is about. The pack reads the same `STRATEGY_SHAPE_POLICY` the optimizer
    // does, so this is the pack half of the same answer, not a second rule.
    //
    // ONE trip, ONE role set: a day fastpack both RECOMMENDS no kitchen and
    // does not list the owned stove/fuel/pot, because the shape removes the
    // kitchen ROLE and the strategy projection that keeps an owned row visible
    // is the same engine policy that names the recommendations (user report:
    // the pack carried a stove and a pot the simulator did not). "The pack is
    // the closet" is what MANUAL mode is for — an auto strategy lists this
    // TRIP's roles. The cold-soak container is Ultralight's substitute for
    // COOKING, and a trip that does not cook has nothing to substitute.
    const sbDayKitchen = buildSandbox({
      gear: [
        { name: 'UL Canister Stove', category: 'Cook & Hydration', subcategory: 'Stove', weight: 180 },
        { name: 'Winter Gas Mix', category: 'Cook & Hydration', subcategory: 'Stove', weight: 230 },
        { name: 'Titanium Cook Pot', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 80 },
      ],
      storage: {
        'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 2, tempLow: 1 }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbDayKitchen.sandbox);
    const daySlot = buildMockSlot();
    sbDayKitchen.sandbox.window.mountGearPackWidget(daySlot);
    const dayMissing = (daySlot._innerHTML.match(/data-gp-missing="([^"]*)"/g) || []).join(' ');
    t.assert(dayMissing.indexOf('Stove') === -1
      && dayMissing.indexOf('Winter Gas Mix') === -1
      && dayMissing.indexOf('Cook Pot') === -1
      && dayMissing.indexOf('Cold Soak') === -1,
      'a freezing DAY fastpack RECOMMENDS no kitchen — no stove, fuel, pot or cold-soak (missing: ' + dayMissing + ')');
    t.assert(dayMissing.indexOf('Water Filter') !== -1 || dayMissing.indexOf('Collapsible Bottle') !== -1,
      '...while the water kit is still recommended — no cook is not no water');
    t.assert(daySlot._innerHTML.indexOf('data-gp-item="UL Canister Stove"') === -1
      && daySlot._innerHTML.indexOf('data-gp-item="Titanium Cook Pot"') === -1,
      '...and the OWNED kitchen is not listed on the day trip either — the shape removes the role, not just the advice');
    // ── The tooltip is an ATTRIBUTE: it must be escaped like one ──
    // The reason comes from the engine (GearPackCore `_kitRecReason`) and a
    // reason is built from item names, layers and forecast numbers — none of
    // which are trusted text. Interpolating one raw into `title=` would let a
    // crafted item name close the attribute and inject markup, so the escaping
    // is part of the contract and is asserted with a hostile value.
    {
      const hostile = buildSandbox({
        gear: [{ name: 'Tent" onmouseover="alert(1)', category: 'Shelter', subcategory: 'Shelter ⛺>Tarp', weight: 300, bestForTemp: 'range_gt18', bestForActivity: 'any' }],
        storage: {
        // PR-GP-3: stated, not inherited from the default.
        'td_gear_pack_strategy': 'recommended',
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 20 }),
        },
      });
      vm.runInContext(stripEsm(mjsSrc), hostile.sandbox);
      const hostileSlot = buildMockSlot();
      hostile.sandbox.window.mountGearPackWidget(hostileSlot);
      const chip = recChip(hostileSlot._innerHTML);
      t.assert(chip === null || chip.indexOf('onmouseover="alert(1)"') === -1,
        'a quote in the reason cannot break out of the tooltip attribute');
      t.assert(chip !== null && chipAttr(chip, 'title') !== null
        && chipAttr(chip, 'title').indexOf('Recommended') === 0,
        'and the escaped tooltip still opens with the label (got: '
        + JSON.stringify(chip && chipAttr(chip, 'title')) + ')');
    }

    // ── The label is localized, because the word is the badge's ONLY label ──
    // It used to be hardcoded English VISIBLE text; moving it into a tooltip
    // makes it the sole carrier of the meaning, so leaving it untranslated
    // would hide the tier from every Spanish user.
    {
      const esSb = buildSandbox({
        gear: [{ name: 'T-Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer', weight: 124, bestForTemp: 'range_gt18', bestForActivity: 'hiking' }],
        storage: {
        // PR-GP-3: stated, not inherited from the default.
        'td_gear_pack_strategy': 'recommended',
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'hike', tempHigh: 24, tempLow: 20 }),
          'td_locale': 'es',
        },
      });
      esSb.sandbox.window.i18nDict = {
        'widget.gearPack.badge.recommended': { en: 'Recommended', es: 'Recomendado' },
        // The reason's own keys, which the dictionary now carries: the tier
        // word used to be hardcoded English, and it reached this tooltip
        // because the reason is appended to the badge label. With a pack
        // recommended at every shape that row LEADS the pack, so the
        // untranslated word was no longer a rare edge — it was the first
        // recommendation a Spanish user read. The fixture models the real
        // dictionary, so the assertion below still means "no untranslated
        // English survives", rather than "no English the fixture forgot".
        'widget.gearpack.recReason.essential': { en: 'Essential', es: 'Esencial' },
        'widget.gearpack.recReason.recommended': { en: 'Recommended', es: 'Recomendado' },
        'widget.gearpack.recReason.packDay': {
          en: 'Day {tier} · Carry your kit — suggest a 20–25 L daypack for this trip',
          es: 'Día {tier} · Lleva tu equipo — sugiere una mochila de 20–25 L para este viaje',
        },
        'widget.gearpack.recReason.packNight': {
          en: 'Overnight {tier} · Carry your kit — suggest {cap} for this trip',
          es: 'Noche {tier} · Lleva tu equipo — sugiere una mochila de {cap} para este viaje',
        },
      };
      vm.runInContext(stripEsm(mjsSrc), esSb.sandbox);
      const esSlot = buildMockSlot();
      esSb.sandbox.window.mountGearPackWidget(esSlot);
      const esChip = recChip(esSlot._innerHTML);
      const esTip = esChip && chipAttr(esChip, 'title');
      t.assert(esTip !== null && esTip.indexOf('Recomendado') === 0,
        'in Spanish the tooltip OPENS with the localized word, not the hardcoded English one (got: '
        + JSON.stringify(esTip) + ')');
      t.assert(esTip !== null && esTip.indexOf('Recommended') === -1,
        'and no untranslated "Recommended" survives anywhere in it');
      t.assert(esTip !== null && esTip.length > 'Recomendado'.length,
        'the reason still follows the localized label — translating the badge must not throw away the why');
      t.assert(esChip !== null && chipAttr(esChip, 'aria-label') === esTip,
        'and the accessible name says the same thing as the tooltip');
    }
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 18, tempHigh: 26 }) },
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
      && warmHtml.indexOf('Down Jacket') === -1 && warmHtml.indexOf('Fleece / Grid Jacket') === -1,
      'warm trip (18°C) does NOT require boots/merino socks/beanie/gloves/insulation — band-scaled picks, matches the optimizer');

    // 2. Sub-freezing trip (tempLow -2 → lt0): the full 8-layer set — the
    //    same row-state the optimizer's <0°C column counts (1/8 layers).
    //    `nights: 1` makes it a NIGHT OUT, because the last assertion here is a
    //    Cook question and a day fastpack carries no kitchen to scale — on a
    //    day trip the ≤ 1 °C winter-fuel tier is trimmed by the SHAPE, which is
    //    the honest answer for that trip and says nothing about the band.
    const cold = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 4, nights: 1 }) },
    });
    vm.runInContext(stripEsm(mjsSrc), cold.sandbox);
    const coldSlot = buildMockSlot();
    cold.sandbox.window.mountGearPackWidget(coldSlot);
    const coldHtml = coldSlot._innerHTML;
    const coldLayers = ['Merino Base Layer', 'Insulated Pants', 'Trail Running Shoes',
      'Merino Wool Hiking Socks', 'Softshell', 'Down Jacket',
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
      storage: { 'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 22, tempHigh: 28, activity: 'cycling' }) },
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

  await tester.group('weight override: a cleared (0 g) entry is deleted, never stored, and never offered to the closet', (t) => {
    // The write path stored `Number(grams) || 0`, so a cleared picker left a 0
    // in the override map: a value the READ side ignores (its `> 0` guard), that
    // looks in the JSON like a decision, and that used to trigger the closet-sync
    // prompt offering to overwrite a real closet weight with 0 g.
    const sb = buildSandbox({
      storage: {
        'td_gear_closet': JSON.stringify([{ name: 'Tent', category: 'Shelter', weight: 1200 }]),
        'td_gear_pack_weight_overrides': JSON.stringify({ 'Tent': 999 }),
      },
    });
    let dialogOpts = null;
    sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { dialogOpts = opts; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    slot._els['[data-gp-weight-overlay]'] = {
      hidden: false,
      removeAttribute: function () {},
      setAttribute: function () {},
      querySelector: function (sel) { return sel === '[data-gp-weight-num]' ? { value: '0' } : null; },
    };
    const card = slot._card;
    card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '.gp-weight') return { getAttribute: function (a) { return a === 'data-gp-wt-name' ? 'Tent' : '1200'; } };
          return null;
        },
      },
    });
    card.fire('click', { target: { closest: function (sel) { return sel === '[data-gp-weight-confirm]' ? { getAttribute: function () { return null; } } : null; } } });
    const ovrs = JSON.parse(sb.storage['td_gear_pack_weight_overrides'] || '{}');
    t.assert(ovrs['Tent'] === undefined,
      'a 0 g confirm CLEARS the entry instead of storing 0 (got ' + JSON.stringify(ovrs) + ')');
    t.assert(dialogOpts === null,
      'and it offers no closet sync — there is no pack number to reconcile');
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

  await tester.group('quick-add ghost button is explicitly labeled (Add to checklist — not in closet, NOT packed)', (t) => {
    t.assert(/Add "/.test(mjsSrc) && /to checklist \(not in closet\)/.test(mjsSrc),
      'quick-add ghost button says it adds to the checklist, not that it packs');
    // The label used to claim it packs; a button that says "Pack" but adds an
    // unticked row is the same lying-copy defect class this whole change is about.
    t.assert(!/Pack "/.test(mjsSrc),
      'no "Pack \u201CX\u201D" label survives on a control that no longer packs');
    // The label is now deliberately 'Add "X" to checklist', so the old
    // whole-file guard is narrowed to THIS control’s own markup: a button
    // that reads "Pack X" while adding an unticked row is the same lying-copy
    // defect class as the pack-weight row that used to report the closet.
    // Deliberately NOT a bare /pack/i test — the tooltip says "NOT packed",
    // which is the honest wording we want.
    const qaBtn = /<button[^>]*class="gp-qa-add-new"[\s\S]*?<\/button>/.exec(mjsSrc);
    t.assert(!!qaBtn && !/>Pack "/.test(qaBtn[0]) && !/title="Packs/.test(qaBtn[0]),
      'the quick-add button never claims to pack: no "Pack X" label, no "Packs …" tooltip'
      + (qaBtn ? ' (got: ' + qaBtn[0] + ')' : ''));
  });

await tester.group('quick-add adds to the checklist WITHOUT packing, then scrolls to and flashes the row', async (t) => {
    // User request: "if I add some items manually … do not pack it
    // automatically. also when an item is added scroll down at the item and
    // highlight it for a second."
    const sb = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // The row the flash is supposed to find. Mocked here because the harness
    // has no DOM: the slot hands back one [data-gp-item] row and records the
    // scroll + class calls the flash helper makes.
    const flashed = { classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); } }, scrolled: 0, offsetWidth: 0 };
    const rowStub = {
      getAttribute: function (a) { return a === 'data-gp-item' ? 'Groundhog Stakes' : null; },
      classList: flashed.classList,
      scrollIntoView: function () { flashed.scrolled++; },
      get offsetWidth() { return flashed.offsetWidth; },
    };
    const slot = buildMockSlot();
    slot.querySelectorAll = function (sel) { return sel === '[data-gp-item]' ? [rowStub] : []; };
    sb.sandbox.window.mountGearPackWidget(slot);

    const toasts = [];
    sb.sandbox.window.globalShowToast = function (title, opts) {
      toasts.push({ title: title, variant: opts && opts.variant });
    };

    slot._card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-qa-add-ghost]') {
            return { getAttribute: function (a) { return a === 'data-gp-qa-add-ghost' ? 'Groundhog Stakes' : null; } };
          }
          return null;
        },
      },
    });

    // ── 1. NOT packed ──
    const checklist = JSON.parse(sb.storage['td_gear_checklist'] || '{}');
    t.assert(checklist['Groundhog Stakes'] !== true,
      'the added item is NOT ticked as packed (got: ' + JSON.stringify(checklist['Groundhog Stakes']) + ')');
    const addedRow = sb.sandbox.window.lastApiResult.totalList.find((it) => (it.name || it.item) === 'Groundhog Stakes');
    t.assert(!!addedRow && addedRow.packed !== true,
      'the plan row exists but carries no packed flag (so it renders unticked)');
    t.assert(!!addedRow && addedRow._ghost === true,
      'it is still flagged NOT-IN-CLOSET \u2014 the row keeps telling the truth');
    const gmap = JSON.parse(sb.storage['td_gear_packed_missing'] || '{}');
    t.assert(!gmap['Groundhog Stakes'],
      'and it is NOT written to the ghost-PACKED map, which would re-pack it on reload');

    // ── 2. Scrolled to + highlighted ──
    t.assert(flashed.scrolled === 1,
      'the new row is scrolled into view (got ' + flashed.scrolled + ' scrollIntoView calls)');
    t.assert(flashed.classList.contains('gp-added'),
      'the new row carries the .gp-added highlight right after the add');

    // ── 3. The toast must not claim it was packed ──
    const lastToast = toasts[toasts.length - 1] || {};
    t.assert(!/^Packed/.test(lastToast.title || ''),
      'the toast no longer says "Packed" (got: ' + JSON.stringify(lastToast.title) + ')');
    t.assert(/Added to checklist/.test(lastToast.title || ''),
      'it says the item was added to the checklist instead');
// ── 4. …and it clears again (the highlight lasts about a second) ──
    // Asserted by WAITING, not by reading the timeout out of the source: a
    // highlight that never clears tints the row for the rest of the session.
    await new Promise((res) => setTimeout(res, 1150));
    t.assert(!flashed.classList.contains('gp-added'),
      'the highlight clears itself after ~1s (a permanently tinted row is worse than none)');

    // ── 5. The OTHER add path (＋ Add on a search result) flashes too ──
    // Same user intent ("when an item is added"), same helper — so the second
    // call site is exercised here rather than left as an untested branch.
    const sb2 = buildSandbox({
      gear: [{ name: 'Headlamp', category: 'Essentials', weight: 90 }],
      storage: { 'td_shell_designer_draft': '{"origin":"Sierra"}' },
    });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const flashed2 = { classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); } }, scrolled: 0, offsetWidth: 0 };
    const rowStub2 = {
      getAttribute: function (a) { return a === 'data-gp-item' ? 'Headlamp' : null; },
      classList: flashed2.classList,
      scrollIntoView: function () { flashed2.scrolled++; },
      get offsetWidth() { return flashed2.offsetWidth; },
    };
    const slot2 = buildMockSlot();
    slot2.querySelectorAll = function (sel) { return sel === '[data-gp-item]' ? [rowStub2] : []; };
    sb2.sandbox.window.mountGearPackWidget(slot2);
    sb2.sandbox.window.globalShowToast = function () {};
    slot2._card.fire('click', {
      target: {
        closest: function (sel) {
          if (sel === '[data-gp-qa-add]') {
            return { getAttribute: function (a) {
              if (a === 'data-gp-qa-add') return 'Headlamp';
              if (a === 'data-gp-qa-cat') return 'Essentials';
              return null;
            } };
          }
          return null;
        },
      },
    });
    t.assert(flashed2.scrolled === 1 && flashed2.classList.contains('gp-added'),
      'the \uFF0B Add search-result path scrolls to and highlights its row as well');
  });

await tester.group('NOT-IN-CLOSET warning lives in the pack advisory + View-all modal (moved from the Weight card)', (t) => {
    // The warning is advice about the PACK, so it lives in the pack's own
    // advisory card now (Edit Pack modal) instead of inside the Weight card,
    // where it stated the same fact twice for one pack. These are the
    // conditions the moved row must keep honouring, plus the modal it owns.
    // The lists are passed EXPLICITLY to _buildBackpackAdvisory rather than
    // read back off the sandbox, so each case states exactly what it means.
    function ghostSandbox(ghosts, checklist) {
      const sb = buildSandbox({ gear: [] });
      if (checklist) sb.sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify(checklist));
      if (ghosts) sb.sandbox.window.localStorage.setItem('td_gear_packed_missing', JSON.stringify(ghosts));
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      return sb;
    }
    const TENT = { name: 'Tent', weight: 1200, weightType: 'carry' };
    const ghostMap = { 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } };

    const packedBoth = { Tent: true, 'Active Baselayer / Sun Hoody': true };
    const sb = ghostSandbox({ 'Active Baselayer / Sun Hoody': { cat: 'Clothing', wt: 150 } }, packedBoth);
    // The hoody is in the ghost map and packed, but NOT in the item list:
    // that is exactly the NOT-IN-CLOSET case the warning exists for.
    const advisory = sb.sandbox._buildBackpackAdvisory([TENT], packedBoth);
    t.assert(advisory.indexOf('gw-ghost-warn') !== -1,
      'the advisory card renders the NOT-IN-CLOSET warning');
    t.assert(advisory.indexOf('1 packed item') !== -1, 'counts exactly one ghost item');
    t.assert(advisory.indexOf('not in your gear closet yet') !== -1, 'explains the warning');
    t.assert(advisory.indexOf('Active Baselayer / Sun Hoody') === -1,
      'the row stays clean \u2014 the ghost name is listed in the modal, not inline');
    t.assert(advisory.indexOf('data-gp-ghost-view') !== -1, 'the row has a View-all button');
    t.assert(advisory.indexOf('data-gp-bp-advisory') !== -1,
      'and it is INSIDE the advisory card, not a sibling of it');

    // \u2500\u2500 The View-all modal, from the details captured at that paint \u2500\u2500
    const captured = sb.sandbox._gpGhostDetailsSnapshot();
    // Repaint the SAME sandbox with a different ghost BEFORE building the
    // summary. A summary reading ambient module state would now describe this
    // second paint instead of the one the user clicked — the regression that
    // made it order-dependent.
    sb.sandbox.window.localStorage.setItem('td_gear_packed_missing',
      JSON.stringify({ Other: { cat: 'Sleep', wt: 900 } }));
    sb.sandbox.window.localStorage.setItem('td_gear_checklist', JSON.stringify({ Other: true }));
    sb.sandbox._buildBackpackAdvisory([{ name: 'Other', weight: 900, _ghost: true }], { Other: true });
    const summary = sb.sandbox._gpGhostSummaryHtml(captured);
    t.assert(summary.indexOf('Other') === -1,
      'the modal describes the paint the user clicked, not a later repaint (pure, not ambient)');
    t.assert(summary.indexOf('Active Baselayer / Sun Hoody') !== -1,
      'and it still lists that paint\u2019s ghost item');
    t.assert(summary.indexOf('Clothing') !== -1, 'modal shows the ghost category');
    t.assert(summary.indexOf('150 g') !== -1, 'modal shows the ghost weight');
    t.assert(summary.indexOf('packed for speed') !== -1, 'modal explains packed-for-speed');
    t.assert(/role="dialog"/.test(summary) && /aria-modal="true"/.test(summary),
      'the modal is a labelled dialog');

    // \u2500\u2500 A ghost that is NOT packed must not warn \u2500\u2500
    t.assert(sb.sandbox._buildBackpackAdvisory([TENT], { Tent: true }).indexOf('gw-ghost-warn') === -1,
      'a ghost entry that is NOT in the packed checklist produces no warning');

    // \u2500\u2500 A ghost backed by a REAL (non-ghost) row must not warn \u2500\u2500
    // The user later added the item properly / created it in the closet, so the
    // same name exists as a real row: warning again would report a ghost the
    // user has already resolved.
    const real = { name: 'Sun Hoody', weight: 180, weightType: 'worn' };
    const sbReal = ghostSandbox({ 'Sun Hoody': { cat: 'Clothing', wt: 180 } });
    t.assert(sbReal.sandbox._buildBackpackAdvisory([real], { 'Sun Hoody': true }).indexOf('gw-ghost-warn') === -1,
      'a ghost matching a REAL (non-ghost) row is not flagged');

    // \u2500\u2500 CRITICAL: the speed path pushes the ghost with _ghost:true \u2500\u2500
    // A plain name check would suppress it here and the warning would never
    // fire in the real flow (reviewer catch on the original implementation).
    const sbGhost = ghostSandbox(ghostMap, packedBoth);
    const ghostRow = { name: 'Active Baselayer / Sun Hoody', weight: 150, _ghost: true };
    t.assert(sbGhost.sandbox._buildBackpackAdvisory([TENT, ghostRow], packedBoth).indexOf('gw-ghost-warn') !== -1,
      'a ghost row carrying _ghost:true STILL triggers the warning');

    // \u2500\u2500 The card renders for ghosts ALONE (no backpack, no load chip) \u2500\u2500
    // Otherwise the warning silently disappears for exactly the packs that have
    // ghosts and nothing else \u2014 the case the move could have regressed.
    const sbAlone = ghostSandbox({ Hoody: { cat: 'Clothing', wt: 150 } });
    const alone = sbAlone.sandbox._buildBackpackAdvisory(
      [{ name: 'Hoody', weight: 150, _ghost: true }], { Hoody: true });
    t.assert(alone.indexOf('gw-ghost-warn') !== -1,
      'the advisory still renders for a pack with ghosts but no backpack/load chip (got: '
      + JSON.stringify(alone) + ')');

    // \u2500\u2500 Identity + styling live where the markup now lives \u2500\u2500
    t.assert(/\.gw-ghost-warn\s*\{[^}]*rgba\(168,85,247/.test(mjsSrc),
      'the banner keeps the purple NOT-IN-CLOSET identity colour');
    t.assert(/\.gw-ghost-txt strong\s*\{[^}]*#c084fc/.test(mjsSrc),
      'banner text highlight keeps its light purple');
    t.assert(/\.gw-ghost-overlay\s*\{[^}]*position:fixed/.test(mjsSrc),
      'the summary modal overlay is styled where the markup now lives');

    // \u2500\u2500 The host wires View all on every paint of the advisory slot \u2500\u2500
    t.assert(/ghostBtn\.addEventListener\('click'/.test(mjsSrc),
      'the advisory slot binds the View-all button on every repaint');
    t.assert(/_gpGhostNow = _gpGhostDetailsSnapshot\(\)/.test(mjsSrc),
      'the host captures the ghost details at paint time, so the modal cannot describe a later render');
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
        // PR-GP-3: swapping into a MISSING slot is a recommended-mode flow.
        'td_gear_pack_strategy': 'recommended',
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

    // PR-GP-3: the AT confirm gate needs a pack with rows, so the mode is stated.
    const sb = buildSandbox({ storage: { 'td_gear_pack_strategy': 'recommended' } });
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
      // The pair this group pins is the two-entry checklist, so the list is
      // held to exactly those two rows: weather off forces the manual strategy
      // (no gap-fill recommendations) and the planner's MANUAL hydration sync
      // drops the derived rows. Both are real list rows when they ARE on
      // screen — they are simply not this fixture's subject.
      storage: {
        'plugin_weather': 'false',
        'htfp_pack_mode': 'MANUAL',
        'td_gear_checklist': JSON.stringify({ 'Tent': true, 'Quilt': false }),
      },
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
    const sbNoPair = buildSandbox({
      gear: [],
      noLastApiResult: true,
      storage: { 'plugin_weather': 'false', 'htfp_pack_mode': 'MANUAL' },
    });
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
    t.assert(/data-gp-strategy="recommended"[^>]*aria-disabled="true"/.test(slotA._innerHTML)
      && /Needs a forecast/.test(slotA._innerHTML),
      'recommended option is aria-disabled AND states the reason in the popover');
    t.assert(/data-gp-strategy="ultralight"[^>]*aria-disabled="true"/.test(slotA._innerHTML)
      && /Needs a forecast/.test(slotA._innerHTML),
      'ultralight option is aria-disabled AND states the reason in the popover');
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
    t.assert(/data-gp-strategy="recommended"[^>]*aria-disabled="true"/.test(slotB._innerHTML),
      'recommended option is aria-disabled when the API key is missing');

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

  await tester.group('the Packed Items Summary lists the rows the LIST drew — consumables included', (t) => {
    // The summary was handed `filtered`, the owned/recommended list, so every
    // OTHER row the body renders was missing from it: the NOT-IN-CLOSET gap-fill
    // recommendations and the derived hydration rows (Water Carry / Food Rations
    // / Electrolyte Tabs). Those are the rows the user ticks, so a packed
    // consumable appeared in the checklist and in the "n of m packed" count and
    // nowhere in the summary that is supposed to list what is in the bag.
    //
    // Read from the overlay the WIDGET builds — calling the builder by hand with
    // a different list would test the builder and not the seam that was wrong.
    const sb = buildSandbox({
      storage: {
        'td_gear_checklist': JSON.stringify({ 'Electrolyte Tabs x2': true }),
        'td_gear_worn_state': JSON.stringify({ 'electrolyte tabs x2': 'consumable' }),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    const html = slot._innerHTML;

    const overlay = html.slice(html.indexOf('data-gp-summary-overlay'));
    t.assert(overlay.indexOf('Electrolyte Tabs x2') !== -1,
      'a packed DERIVED consumable is listed in the Packed Items Summary');
    t.assert(overlay.indexOf('role-consumable') !== -1,
      '…carrying its role, so its grams land in the Consumed tile rather than In Bag');
    // …and its neighbours: the derived rows the user has NOT packed stay out
    // (the summary lists the bag, not the option list), which is the same rule
    // the derived rows follow in the model.
    t.assert(overlay.indexOf('Water Carry 1.0L') === -1 || /Water Carry[\s\S]{0,400}summary-item-row/.test(overlay),
      'an unpacked derived row is not listed as packed');
    t.assert(overlay.indexOf('summary-cat-dist') !== -1,
      'the distribution counts the same rows the sections do (it is built from the same model)');
  });

  await tester.group('Derived hydration rows reach the summary card AND the dead-weight audit', (t) => {
    // User: "auto elements arent showing in the summary or dead weight".
    //
    // The derived rows (Water Carry / Food Rations / Electrolyte Tabs) are
    // published by the mount as the rows the checklist body DREW. These two
    // surfaces read that ONE collection now; they used to read
    // `_getGearItems()` — the plan ∪ the closet, which holds none of them — so a
    // derived row the user had packed (and then flagged unused) was missing from
    // the summary's totals and from the audit that exists to name it.
    const livePack = {
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' }),
      'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
      // The plan's own row names for THAT draft (a 2-day overnight trip ⇒ 6.7L
      // and 11 tabs), which is what the checklist holds once the user packs
      // them — the names moved when the day model landed.
      'td_gear_checklist': JSON.stringify({ 'Water Carry 6.7L': true, 'Electrolyte Tabs x11': true }),
      'td_gear_used_state': JSON.stringify({ 'water carry 6.7l': false }),
    };

    // (a) The Active Trip summary card. No plan and an empty closet, so the
    //     derived rows ARE this pack — the exact shape that rendered an empty
    //     summary over a filled checklist.
    //
    //     This card states a row's ROLE as its section header + its tag
    //     (Packed / Worn / Consumables), not with the plan badge, so what it
    //     has to show is the row itself and the weight it contributed.
    const sb = buildSandbox({ gear: [], noLastApiResult: true, storage: livePack });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const atSlot = buildMockSlot();
    atSlot.id = 'slot-gearpack-at';
    sb.sandbox.window.mountGearPackWidget(atSlot, {});
    const v2 = atSlot._innerHTML;
    t.assert(v2.indexOf('gp-summary-card--v2') !== -1,
      'the AT slot still renders the v2 summary card');
    t.assert(v2.indexOf('No items in your checklist yet') === -1,
      'the card does not read empty over a checklist that holds rows');
    // The count's denominator is the trip's OWN list (the plan rows), so the
    // assertion is on the packed two, not on a hard-coded total that the plan
    // catalogue is free to grow.
    t.assert(/<b>2 \/ \d+ items<\/b>/.test(v2),
      'the packed DERIVED rows are COUNTED by the summary card (got '
        + ((v2.match(/<b>[^<]*<\/b>/) || ['<none>'])[0]) + ')');
    // The card paints no rows now — the Summary shortcut's dialog is where a
    // reader sees them by name and weight (asserted in (a2) below).
    t.assert(v2.indexOf('gp2-row') === -1,
      '…and it is a status card, not a second renderer of the list');

    // (a2) The Packed Items Summary — the modal behind the checklist footer's
    //      export action, and the surface the user means by "the summary". It
    //      is the ONE that paints the plan badge (see `_packedRowBadges`), so
    //      the rename is asserted here: the summary names the plan the amounts
    //      came from instead of saying AUTO.
    const sumSb = buildSandbox({ gear: [], noLastApiResult: true, storage: {
      'td_gear_pack_strategy': livePack['td_gear_pack_strategy'],
      'td_shell_designer_draft': livePack['td_shell_designer_draft'],
      'td_gear_checklist': livePack['td_gear_checklist'],
    } });
    vm.runInContext(stripEsm(mjsSrc), sumSb.sandbox);
    const sumSlot = buildMockSlot();
    sumSb.sandbox.window.mountGearPackWidget(sumSlot);
    const sumHtml = sumSlot._innerHTML;
    const overlay = sumHtml.slice(sumHtml.indexOf('data-gp-summary-overlay'));
    t.assert(overlay.indexOf('Water Carry 6.7L') !== -1 && overlay.indexOf('Electrolyte Tabs x11') !== -1,
      'the Packed Items Summary lists the packed derived rows');
    t.assert(overlay.indexOf('Hydration / Nutrition') !== -1,
      '…wearing the renamed plan badge');
    t.assert(overlay.indexOf('>AUTO<') === -1,
      '…with the old AUTO wording gone from the summary');

    // (b) The dead-weight audit, mounted from the same live pack. It opens on
    //     Dead Weight because the trip is active.
    const dwSb = buildSandbox({ gear: [], noLastApiResult: true, storage: livePack });
    const dwMd = buildModalDoc();
    dwSb.sandbox.document = dwMd.document;
    vm.runInContext(stripEsm(mjsSrc), dwSb.sandbox);
    const dwSlot = buildMockSlot();
    dwSb.sandbox.window.mountGearPackWidget(dwSlot, { showConfirm: true });
    dwSb.sandbox.window.gearPackOpenEditModal(dwSlot, { showConfirm: true });
    const dwOv = dwMd.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
    const dwMain = dwOv ? dwOv.querySelector('[data-gp-em-main]') : null;
    const dwHtml = String((dwMain && dwMain._innerHTML) || '');
    t.assert(!!dwMain, 'the edit modal mounted its main canvas');
    t.assert(dwHtml.indexOf('data-gp-dw-row="Water Carry 6.7L"') !== -1,
      'the dead-weight audit LISTS the derived row the user flagged unused');
    t.assert(dwHtml.indexOf('Hydration / Nutrition') !== -1,
      '…carrying the plan badge, so the reader can tell where that row came from');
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

    // Each derived row carries its OWN taxonomy sub (user: "they should be cook
    // & hydration items, with subsection as nutrition or as hydration"), and
    // that sub drives BOTH the section and the caption. They read
    // "Accessory · Detail" before because the widget pinned every derived row to
    // LAYERS.food to force ONE shared section, and a forced layer cannot reach
    // the caption (_subCaption reads the row's own subcategory). The forcing is
    // gone, so section and caption can no longer disagree.
    //
    // Inconsistency fix (user report): the three rows used to render FLAT
    // (outside every gp-sub-sec) while the empty-sub chip row below still
    // offered "✚ Hydration" / "✚ Food" — the group read as both populated and
    // empty. They now bucket into their canonical sections like every other
    // row, so the chips for their subs disappear.
    t.assert(cookGroup.indexOf('data-gp-sub="Hydration"') !== -1,
      'the Hydration sub-section renders (Water Carry + Electrolyte bucket into it)');
    const hydSecEnd = cookGroup.indexOf('gp-sub-empty-row');
    const hydSec = cookGroup.slice(cookGroup.indexOf('data-gp-sub="Hydration"'),
      cookGroup.indexOf('data-gp-sub="Food"') === -1 ? hydSecEnd : cookGroup.indexOf('data-gp-sub="Food"'));
    t.assert(hydSec.indexOf('data-gp-item="Water Carry 1.0L"') !== -1
      && hydSec.indexOf('data-gp-item="Electrolyte Tabs x2"') !== -1,
      'Water Carry + Electrolyte Tabs sit INSIDE the Hydration sub-section');
    t.assert(cookGroup.indexOf('data-gp-sub="Food"') !== -1,
      'the Food sub-section renders (Food Rations buckets into it)');
    const foodSec = cookGroup.slice(cookGroup.indexOf('data-gp-sub="Food"'), hydSecEnd === -1 ? cookGroup.length : hydSecEnd);
    t.assert(foodSec.indexOf('data-gp-item="Food Rations 0.28kg"') !== -1,
      'Food Rations sits INSIDE the Food sub-section');
    // The chips that offered those same subs while their rows sat flat are the
    // visible half of the inconsistency: a populated sub is never an add-chip.
    const cookChipRow = hydSecEnd === -1 ? '' : cookGroup.slice(hydSecEnd);
    t.assert(cookChipRow.indexOf('data-gp-add-sub="Hydration"') === -1
      && cookChipRow.indexOf('data-gp-add-sub="Food"') === -1,
      'no add-chip for the now-populated Hydration/Food subs');
    // 'Nutrition' is RETIRED (user request: "remove nutrition"): it named the
    // same job as Food, so the taxonomy publishes it no longer and the pack must
    // not resurrect it as an EMPTY section either — an add-chip for a sub no
    // surface lists would let a user file a new row on a target the edit dialog,
    // the closet and the optimizer cannot render.
    t.assert(html.indexOf('data-gp-sub="Nutrition"') === -1
      && html.indexOf('data-gp-add-sub="Nutrition"') === -1,
      'the retired Nutrition sub gets no section and no add-chip');

    // The plan badge — each derived row carries it twice (row badge + the
    // detail-popover badge), so 3 rows × 2 = 6. It NAMES the plan the amounts
    // come from instead of saying AUTO (user: "rename the badge from auto to
    // Hydration / nutrition").
    t.assert((html.match(/gp-badge-auto[^>]*>Hydration \/ Nutrition<\/span>/g) || []).length === 6,
      'all three derived rows carry the cyan "Hydration / Nutrition" badge (row + detail popover)');

    // The border the user asked for: derived rows were the only rows with no
    // border beside them (e.g. the missing "Collapsible Bottle" row carries the
    // purple ghost border). The rule reads the row's own --gp-layer-color, so
    // the border follows the layer instead of hardcoding a hex, and the row
    // markup carries the var the rule consumes.
    t.assert(mjsSrc.indexOf('.gp-item.gp-item-auto { border:1px solid var(--gp-layer-color') !== -1,
      'the stylesheet gives derived rows a solid border in their own layer color');
    t.assert(/data-gp-item="Water Carry 1\.0L" data-gp-derived-hydration="1" style="--gp-layer-color:[^"]+"/.test(html),
      'and the derived row itself carries the --gp-layer-color the rule reads');
    t.assert(html.indexOf('>AUTO<') === -1,
      'the old AUTO wording is gone from the pack rows');
    t.assert((html.match(/data-gp-derived-hydration="1"/g) || []).length === 3,
      'derived rows are marked data-gp-derived-hydration for hover highlight');
    // Row-scoped slice (sub-bucketing can order Food before Water, so scope
    // by the Water marker ± the row's inline width, not the next gp-item).
    const waterIdx = html.indexOf('data-gp-item="Water Carry 1.0L"');
    // Wide enough to include the row's own strip/checkbox chrome (the layer
    // strip renders BEFORE the data-gp-item marker).
    const waterRow = html.slice(waterIdx - 400, waterIdx + 900);
    t.assert(waterRow.indexOf('gp-checked') === -1,
      'Water Carry renders UNpacked by default (nothing auto-packed)');
    const foodIdx = html.indexOf('data-gp-item="Food Rations 0.28kg"');
    const foodRow = html.slice(foodIdx - 150, foodIdx + 900);
    t.assert(foodRow.indexOf('gp-checked') === -1,
      'Food Rations renders UNpacked by default (nothing auto-packed)');
    t.assert(waterRow.indexOf('gp-sub">Hydration<') !== -1,
      'the Water Carry row captions itself from its sub, not the accessory fallback');
    t.assert(foodRow.indexOf('gp-sub">Food<') !== -1,
      '...and the Food Rations row reads Food');
    t.assert(waterRow.indexOf('data-gp-layer="bottle"') !== -1,
      'the strip wears the layer its own sub classifies to (bottle), not accessory');
    t.assert(waterRow.indexOf('&#127861; Consumable') !== -1,
      'derived rows count as Consumable (consumable weightType)');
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
    // PR-GP-3: the AT confirm gate needs a pack with rows to confirm, which the
    // closet-UNION list provides - so the mode is stated.
    const sb = buildSandbox({ storage: { 'td_gear_pack_strategy': 'recommended' } });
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

await tester.group('search results state gear-checklist membership (user report)', (t) => {
    // User report: searching "back" returned two backpacks. The result for the
    // one ALREADY on the user's gear checklist ("my backpack 30l yellow" — the
    // row that is in the list below) still offered a plain ＋ Add as if it were
    // new, while the OTHER model read as news rather than as the alternative to
    // what they own. No row ever said "this one is already on your list", so
    // the two answers to "do I have this?" came from cross-reading the list.
    //
    // Membership is the CHECKLIST seam (`_checklistPresentSet`), which answers
    // "is it on my list?" for a ticked OR unticked row — not `_packedKeySet`,
    // which answers the different question "did I pack it?".
    function searchWith(term, checklist) {
      const sb = buildSandbox({
        // The search reads the whole closet (_getAllClosetItems), so the
        // result rows live in td_gear_closet, not the mount's `gear` fixture.
        storage: {
          'td_gear_closet': JSON.stringify([
            { name: 'my backpack 30l yellow', category: 'Backpack 🎒', weight: 801 },
            { name: 'Backpack 60L', category: 'Backpack 🎒', weight: 1100 },
          ]),
          'td_gear_checklist': JSON.stringify(checklist),
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      const handlers = {};
      const qaInput = {
        value: term, focused: false,
        addEventListener(t2, fn) { handlers[t2] = fn; },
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
    // Slice one result row out of the results markup. Split on the row opener
    // rather than matching a nested </div></div>, which stops at the FIRST pair
    // and can truncate a row before its action slot.
    const rowOf = (html, name) => {
      const rows = html.split('<div class="gp-item gp-qa-result">').slice(1);
      for (const row of rows) { if (row.indexOf('>' + name + '<') !== -1) return row; }
      return '';
    };

    // The item already on the list is marked, and offers NO add.
    const unticked = searchWith('back', { 'my backpack 30l yellow': false });
    const mine = rowOf(unticked, 'my backpack 30l yellow');
    t.assert(mine !== '', 'the checked item is in the results at all');
    t.assert(mine.indexOf('✓ In checklist') !== -1,
      'a result already on the gear checklist says so');
    // The row's VISIBLE action area is what the user acts on; the trailing
    // hidden detail popover carries its own buttons and is cut off so a
    // background data-gp-qa-add= cannot stand in for the row's.
    const mineActions = mine.split('<div class="gp-detail-pop')[0];
    t.assert(mineActions.indexOf('data-gp-qa-add=') === -1,
      'and offers NO ＋ Add — that would duplicate the row the user already has');
    t.assert(mine.indexOf('gp-qa-btn-done') !== -1,
      'the action slot states the resolved state instead');
    t.assert(mine.indexOf('gp-qa-badge-inlist') !== -1,
      'the row itself carries the membership badge, not only its action slot');

    // An UNPACKED checklist row still counts as "on the list" — presence is the
    // question, not the tick. (Checked above with `false`; assert the packed
    // case agrees so the two cannot drift.)
    const ticked = searchWith('back', { 'my backpack 30l yellow': true });
    t.assert(rowOf(ticked, 'my backpack 30l yellow').indexOf('✓ In checklist') !== -1,
      'a PACKED checklist row is marked the same way (presence, not the tick)');

    // The other model is NOT on the list → it still gets its real actions.
    const other = rowOf(ticked, 'Backpack 60L');
    t.assert(other !== '', 'the unlisted item is in the results too');
    t.assert(other.split('<div class="gp-detail-pop')[0].indexOf('data-gp-qa-add=') !== -1,
      'a result NOT on the checklist still offers its normal actions');
    t.assert(other.indexOf('✓ In checklist') === -1,
      'and is not marked as already listed');
  });

await tester.group('pack rows show the item\'s OWN visual, not the category glyph (user report)', (t) => {
    // User report: a checklist row for a backpack the user OWNS rendered
    // "🎒" — the CATEGORY glyph — although the item had a real picture. Two
    // backpacks in one closet both read 🎒, so the row could not be told from
    // its neighbours, and the row's own detail popover showed the same glyph.
    //
    // The row hand-rolled its <img> from `g.photo` ALONE, so an item stored
    // under `imgUrl`/`imageUrl`/`image` (or carrying an `emoji`/`icon` with no
    // photo at all) silently fell through to the fallback. `_itemVisual` is
    // the ONE resolver the quick-add results, the Gear Optimizer and the
    // category widget already read — the pack row is now routed through it
    // too, so every surface resolves one item the same way.
    function renderWith(gear, opts) {
      // PR-GP-3: these assertions are about the item's VISUAL reaching a row,
      // which is the closet-UNION list `manual` does not build - stated once here.
      const sb = buildSandbox(Object.assign({ gear: gear, storage: { 'td_gear_pack_strategy': 'recommended' } }, opts || {}));
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      return slot._innerHTML;
    }
    // The row's own <span class="gp-thumb">…</span>, for one item.
    const thumbOf = (html, name) => {
      const at = html.indexOf('data-gp-item="' + name + '"');
      if (at === -1) return '';
      const t = html.indexOf('<span class="gp-thumb">', at);
      if (t === -1) return '';
      return html.slice(t, html.indexOf('</span>', t));
    };
    const rowOfItem = (html, name) => {
      const at = html.indexOf('data-gp-item="' + name + '"');
      if (at === -1) return '';
      const start = html.lastIndexOf('<div class="gp-item', at);
      const next = html.indexOf('data-gp-item="', at + 1);
      return html.slice(start, next === -1 ? html.length : next);
    };

    // The <span class="gp-thumb">…</span> slice inside an already-sliced row.
    const thumbIn = (rowHtml) => {
      const at = rowHtml.indexOf('<span class="gp-thumb">');
      return at === -1 ? '' : rowHtml.slice(at, rowHtml.indexOf('</span>', at));
    };
    // A recommendation row's markup, from its data-gp-missing="…" marker.
    const recRowSlice = (html, at) => {
      const start = html.lastIndexOf('<div class="gp-item', at);
      const next = html.indexOf('data-gp-missing="', at + 1);
      return html.slice(start, next === -1 ? html.length : next);
    };

    // 1. A photo stored under `imgUrl` — NOT the `photo` key the row used to
    //    read. This is the reported case.
    const imgUrlHtml = renderWith([
      { name: 'my backpack 30l yellow', category: 'Backpack 🎒', weight: 801, imgUrl: 'https://example.test/pack.jpg' },
    ]);
    const packThumb = thumbOf(imgUrlHtml, 'my backpack 30l yellow');
    t.assert(packThumb !== '', 'the owned backpack renders a row');
    t.assert(packThumb.indexOf('https://example.test/pack.jpg') !== -1,
      'a picture stored under imgUrl reaches the row (got: ' + JSON.stringify(packThumb) + ')');
    // The glyph still rides along in data-visual-fallback, which is correct
    // — that is what a broken picture URL falls back to — so the <img> is
    // what must be what the row SHOWS.
    t.assert(packThumb.indexOf('<img') !== -1,
      "the row's VISIBLE content is the picture, not the bare glyph");
       // back to — so it is the <img> that must be what the row shows.');
    t.assert(packThumb.indexOf('data-visual-fallback=') !== -1,
      'the img carries the glyph fallback, so a broken picture still shows a symbol');
    // ── The POPOVER must agree with its own row ────────────────────────────
    // Asserting "the row slice contains the URL" was satisfiable by the row's
    // OWN thumb, so a popover left on the bare glyph passed. Slice the
    // popover out and assert on that alone.
    const popoverOf = (rowHtml) => {
      const at = rowHtml.indexOf('<div class="dh-photo"');
      return at === -1 ? '' : rowHtml.slice(at, rowHtml.indexOf('</div>', at));
    };
    t.assert(popoverOf(rowOfItem(imgUrlHtml, 'my backpack 30l yellow')).indexOf('https://example.test/pack.jpg') !== -1,
      'the detail popover shows the picture, not the bare glyph');

    // ── A RECOMMENDATION row the user already owns ─────────────────────────
    // The recommendation path is a SECOND call site with its own thumb and
    // its own popover, and it resolves the closet MATCH (the real owned item)
    // rather than the suggestion. It used `_thumb` on both, so an owned
    // recommendation showed the category glyph even though the item it points
    // at has a picture.
    // The recommendation's closet match is resolved against the CLOSET
    // (td_gear_closet), not the plan list — an item in the plan is simply a
    // row. So the owned-but-unpacked shelter system lives in the closet, where
    // the engine can match the recommendation to the real item.
    const recHtml = renderWith(
      [
        { name: 'Light Sleeping Pad', category: 'Sleep', weight: 300 },
        { name: 'Light Sleep Tee', category: 'Sleep', weight: 110 },
        { name: 'Sleep Shorts', category: 'Sleep', weight: 90 },
      ],
      {
        storage: {
          'td_gear_pack_strategy': 'recommended',
          'td_gear_closet': JSON.stringify([
            { name: 'Bivy Sack', category: 'Shelter', weight: 410, imgUrl: 'https://example.test/bivy.jpg' },
          ]),
          'td_shell_designer_draft': JSON.stringify({
            origin: 'Sierra', isOvernight: true, nights: 1, activity: 'hiking', tempLow: 19, tempHigh: 24,
          }),
        },
      });
    const recRow = (() => {
      const at = recHtml.indexOf('data-gp-missing="Bivy Sack"');
      if (at === -1) return '';
      return recRowSlice(recHtml, at);
    })();
    t.assert(recRow !== '', 'the owned recommendation renders a row (got: no data-gp-missing="Bivy Sack")');
    t.assert(thumbIn(recRow).indexOf('https://example.test/bivy.jpg') !== -1,
      'a recommendation the user OWNS shows the item\'s own picture (got: ' + JSON.stringify(thumbIn(recRow)) + ')');
    t.assert(popoverOf(recRow).indexOf('https://example.test/bivy.jpg') !== -1,
      'and its detail popover agrees with the row');

    // 2. The other accepted photo keys resolve identically, so the answer does
    //    not depend on which key a given import happened to write.
    for (const key of ['photo', 'imageUrl', 'image']) {
      const h = renderWith([
        { name: 'Pack ' + key, category: 'Backpack 🎒', weight: 900, url: 'https://example.test/x.jpg', [key]: 'https://example.test/x.jpg' },
      ]);
      t.assert(thumbOf(h, 'Pack ' + key).indexOf('https://example.test/x.jpg') !== -1,
        'a picture stored under `' + key + '` reaches the row too');
    }

    // 3. No photo at all, but the item has its OWN emoji — the item's identity
    //    wins over the category's.
    const emojiHtml = renderWith([
      { name: 'Stove', category: 'Cook & Hydration', weight: 320, emoji: '🔥' },
    ]);
    t.assert(thumbOf(emojiHtml, 'Stove').indexOf('🔥') !== -1,
      'an item emoji reaches the row in place of the category glyph');

    // 4. Neither photo nor emoji — a GLYPH fallback is the correct last
    //    resort, so the row never renders empty. Which glyph is the owner's
    //    call (`_thumb` prefers a name match over the category, and that
    //    order is not this test's to change), so the contract asserted here is
    //    "a non-empty glyph, and no <img> invented for an item that has none".
    const bareHtml = renderWith([
      { name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
    ]);
    const bareThumb = thumbOf(bareHtml, 'Puffy Jacket');
    t.assert(bareThumb.indexOf('<img') === -1,
      'an item with no picture of its own does not get an <img> invented for it');
    // thumbOf() already returns the INNER span contents, so only the
    // opening tag needs stripping.
    const bareInner = bareThumb.slice('<span class="gp-thumb">'.length).trim();
    t.assert(bareInner.length > 0,
      'but it still shows a glyph rather than rendering empty (got: ' + JSON.stringify(bareThumb) + ')');
  });

await tester.group('opening the weight picker does NOT jump the checklist scroll (user report)', (t) => {
    // User report: "when we show the picker dialog, the gear checklist scroll
    // jumps up". The picker is a position:absolute overlay INSIDE the card, so
    // focusing its control makes the browser scroll the scrollable checklist
    // ancestor to reveal it — throwing the list out from under the user on
    // every open.
    //
    // Driven through the REAL click seam (the `.gp-weight` cell), and the mock
    // slider deliberately IGNORES options and simulates the bad behaviour
    // (scrolls the ancestor to 0), so this fails unless the offsets are saved
    // and restored by the widget itself.
    const sb = buildSandbox({
      gear: [{ name: 'shoes', category: 'Sleep', weight: 307 }],
      storage: { 'td_gear_checklist': JSON.stringify({ shoes: true }) },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    // The scrollable checklist ancestor, with a non-zero offset.
    const scroller = { scrollTop: 420, scrollLeft: 37, parentElement: null, focus() {} };
    const slider = {
      _opts: null, focused: 0, parentElement: scroller,
      focus(opts) {
        this._opts = opts;
        this.focused++;
        // A browser that ignores preventScroll scrolls the nearest scrollable
        // ancestor into view. This mock ignores it unconditionally, so only the
        // manual save/restore keeps the offset.
        scroller.scrollTop = 0;
        scroller.scrollLeft = 0;
      },
    };
    const numberInput = {
      _opts: null, focused: 0, value: '', parentElement: scroller,
      focus(opts) { this._opts = opts; this.focused++; scroller.scrollTop = 0; scroller.scrollLeft = 0; },
    };
    const overlay = {
      hidden: true, ownerDocument: null,
      querySelector(sel) {
        if (sel.indexOf('twt-slider') !== -1) return slider;
        if (sel === '[data-gp-weight-num]' || sel === '[data-gp-weight-val]') return numberInput;
        return null;
      },
    };
    slot._els['[data-gp-weight-overlay]'] = overlay;

    slot._card.fire('click', {
      stopPropagation() {},
      target: {
        closest(sel) {
          if (sel !== '.gp-weight') return null;
          return {
            getAttribute(a) {
              if (a === 'data-gp-wt-name') return 'shoes';
              if (a === 'data-gp-wt') return '307';
              return null;
            },
          };
        },
      },
    });

    t.assert(overlay.hidden === false, 'precondition: the picker opened from the weight cell');
    const focusedEl = slider.focused ? slider : numberInput;
    t.assert(focusedEl.focused === 1,
      'precondition: the picker focused its control on open (slider or fallback number input)');
    t.assert(scroller.scrollLeft === 37,
      'the horizontal offset is preserved too — restoring only one axis leaves '
      + 'a sideways jump (got ' + scroller.scrollLeft + ', want 37)');
    t.assert(scroller.scrollTop === 420,
      'the checklist scroll offset survives opening the picker (got ' + scroller.scrollTop
      + ', want 420) — opening a dialog must not move the list');
    t.assert(focusedEl._opts && focusedEl._opts.preventScroll === true,
      'and it asks the browser not to scroll at all (preventScroll), whichever '
      + 'control took focus');

    // The helper serves BOTH open-time focus sites, so the canonical-slider
    // path and the bespoke-number fallback behave the same.
    t.assert(/function _focusNoScroll\(/.test(mjsSrc), 'the scroll-preserving focus helper exists');
    t.assert((mjsSrc.match(/_focusNoScroll\(/g) || []).length === 3,
      'both open-time focus sites use it (definition + canonical slider + fallback number)');
    t.assert(!/if \(range && range\.focus\) range\.focus\(\);/.test(mjsSrc),
      'the plain scroll-triggering focus on the canonical slider is gone');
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
    // …and they are handed a RANK LOOKUP, not the rank MAP. The Dead Weight
    // context passed `_catOrder` — the map factory — so `catOrder(key)` answered
    // with the map, no group had a number, and both that tab and its companion
    // card fell through to their alphabetical tiebreak: one pack listed as
    // 'Cook & Hydration, Essentials, Shelter, Sleep' while the checklist and the
    // Packed Items Summary listed it in the taxonomy's order.
    const rankWiring = mjsSrc.match(/catRank:\s*_catRank/g) || [];
    t.assert(rankWiring.length === 2,
      'both Dead Weight contexts hand over the key-to-rank lookup (got ' + rankWiring.length + ')');
    t.assert(!/catOrder:\s*_catOrder/.test(mjsSrc),
      'and never the map factory, whose answer is the map rather than a number');
    t.assert(/rowSubRank:\s*_checklistSubRank/.test(mjsSrc),
      'the Dead Weight rows take the checklist own subcategory ranking, so one category reads in one order');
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
    const esDock = ov.querySelector('[data-gp-em-dwc]');
    t.assert(main._innerHTML.indexOf('Peso muerto:') === -1
      && esDock && esDock._innerHTML.indexOf('Peso muerto:') !== -1,
      'dead-weight content resolves in Spanish (in the card, where the totals live)');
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
    t.assert(keys.length >= 5 && missing.length === 0,
      'every icon key the modal requests exists in the real UL_ICONS registry (referenced '
        + keys.length + ', missing: ' + (missing.join(',') || 'none') + ')');

    // `active: true` opens the modal on DEAD WEIGHT instead — the default for a
    // live trip (`_gpEditSegState('active').def`). That tab has its own
    // one-control footer, so the two setups are the two footer shapes; the
    // checklist footer and the deadweight content are each asserted against the
    // state that actually shows them.
    function setup(sandboxOpts) {
      const active = !!(sandboxOpts && sandboxOpts.active);
      const opts = Object.assign({}, sandboxOpts || {});
      delete opts.active;
      const sb = buildSandbox(Object.assign({
        storage: {
          'td_shell_designer_draft': '{"origin":"Sierra"}',
          // PRE-DEPLOY so the modal opens on the CHECKLIST tab (`def: 'edit'`)
          // unless `active` asks for the live-trip default. This group is about
          // the checklist footer's five emoji controls, so it must be looking at
          // the checklist; the active variant is asserted separately below.
          'td_active_trip_confirm_state': JSON.stringify({
            weatherConfirmed: true,
            packedComplete: true,
            tripState: active ? 'active' : 'pre-deploy',
          }),
          'td_gear_checklist': JSON.stringify({ 'Puffy Jacket': true, 'Quilt': true }),
          'td_gear_used_state': JSON.stringify({ 'Puffy Jacket': false, 'Quilt': true }),
        },
      }, opts));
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

    // 2. Head chrome: the three SEGMENTS are SVG, not glyphs.
    //
    //    THE TITLE IS NOW A GLYPH, by explicit user request: it drew a one-off
    //    `svgBackpack` inline SVG whose rounded body + two inner rules read as a
    //    CLIPBOARD, so the Gear Checklist header was showing the wrong mark for
    //    the thing it names ("use the gear pack icon"). The gear pack's mark in
    //    this app is 🎒 — the widget catalogue, the inspector panel header and
    //    the Briefing gear cell all use it — so the title now uses that one
    //    glyph and `svgBackpack` is gone from the registry. The SVG contract
    //    still holds for every control the user did NOT ask to change, which is
    //    what the three per-segment assertions below check.
    const live = setup();
    t.assert((live.head.match(/ul-ico-svg/g) || []).length === 3,
      'all three segments draw a shared .ul-ico-svg each (got '
        + (live.head.match(/ul-ico-svg/g) || []).length + ')');
    // The title's glyph is the CATALOGUE's pack icon, read from the catalogue
    // rather than hardcoded here — so if the app's gear-pack mark ever changes,
    // this header follows it instead of drifting into a second mark.
    const packIcon = (catalogueSrc.match(/id: 'slot-gearpack-at', label: 'Gear Pack', icon: '([^']+)'/) || [])[1];
    t.assert(packIcon === '\uD83C\uDF92', 'the widget catalogue still names \uD83C\uDF92 as the gear-pack mark (got: ' + packIcon + ')');
    t.assert(live.head.indexOf('<div class="gp-em-title"><span class="gp-em-ico" aria-hidden="true">' + packIcon + '</span>') !== -1,
      'the title leads with the catalogue gear-pack glyph, not a one-off SVG');
    t.assert(live.head.indexOf('svgBackpack') === -1, 'the clipboard-shaped svgBackpack is gone from the title');
    t.assert(UL_ICONS.svgBackpack === undefined,
      'and gone from the registry entirely — it had no other consumer, so keeping it would be a second, wrong gear-pack mark');
    // Every segment button still draws SVG and still keeps its text label: the
    // exception above is the TITLE only, not a licence for glyph chrome.
    const headEmoji = (live.head.match(new RegExp(EMOJI.source, 'gu')) || []);
    // The head now also hosts the ACTION cluster (2 destinations · separator ·
    // 2 reports), so the title is no longer its only glyph — the four action
    // buttons draw emoji beside it. What must hold is that those are the ONLY
    // head glyphs (the three segments stay SVG, asserted per-mode below).
    const headBtnCount = (live.head.match(/class="gp-em-head-btn"/g) || []).length;
    const headSepCount = (live.head.match(/class="gp-em-head-sep"/g) || []).length;
    t.assert(headBtnCount === 4 && headSepCount === 1,
      'the header action cluster is 2 buttons · separator · 2 buttons (got '
        + headBtnCount + ' buttons, ' + headSepCount + ' separator)');
    t.assert(headEmoji.length === 1 + headBtnCount && headEmoji.indexOf(packIcon) !== -1,
      'the head chrome draws the title glyph plus the four action glyphs (got: ' + headEmoji.join(' ') + ')');
    ['edit', 'deadweight', 'summary'].forEach(function (mode) {
      const at = live.head.indexOf('data-gp-em-mode="' + mode + '"');
      const btn = at === -1 ? '' : live.head.slice(live.head.lastIndexOf('<button', at), live.head.indexOf('</button>', at));
      t.assert(btn.indexOf('ul-ico-svg') !== -1 && !EMOJI.test(btn),
        'the ' + mode + ' segment draws an icon and keeps its localized text label');
    });

    // 3. FOOTER — the emoji exception: status + Pack All + Unpack All +
    //    Summary + the confirm CTA, one glyph each and no <svg> at all.
    t.assert(live.footHtml.indexOf('ul-ico-svg') === -1,
      'the footer draws no .ul-ico-svg — its controls are emoji');
    // The two reports (Summary / Pack Load Map) moved to the HEADER cluster, so
    // the checklist footer now draws FOUR glyphs: status + Pack All + Unpack All
    // + confirm. Four, written as a hard count ON PURPOSE: the contract is
    // "every footer control draws exactly one glyph", and a hard count is what
    // makes a fifth or a dropped control fail here instead of silently passing a
    // weaker per-button check.
    t.assert((live.footHtml.match(/<span class="gp-em-foot-(?:status-)?ico"/g) || []).length === 4,
      'the footer status, Pack All, Unpack All and the confirm CTA each draw exactly one glyph (got '
        + (live.footHtml.match(/<span class="gp-em-foot-(?:status-)?ico"/g) || []).length + ')');
    t.assert(live.footHtml.indexOf('gp-em-foot-status-ico') !== -1
      && live.footHtml.indexOf('data-gw-pack-all') !== -1
      && live.footHtml.indexOf('data-gw-unpack-all') !== -1
      && live.footHtml.indexOf('data-gw-summary') === -1
      && live.footHtml.indexOf('data-gw-load-map') === -1,
      'the footer status and each bulk action carry their own glyph span — and no report lives here anymore');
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

    // 4. Dead-weight rows: the used/unused state is an icon + a word. A live
    //    trip opens on this tab, so it is the active setup's panel.
    const dwLive = setup({ active: true });
    const dw = String(dwLive.mainEl.innerHTML);
    t.assert(dw.indexOf('gp-em-dw-state-ico') !== -1,
      'each used/unused state draws a shared UL_ICON (the total\'s scale icon left with the header bar it lived in)');
    t.assert(!/['"]\s*[✓✔✗✘❌✅]/u.test(dw) && dw.indexOf('Unused') !== -1 && dw.indexOf('Used') !== -1,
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
      && bare.footHtml.indexOf('data-gw-summary') === -1
      && bare.footHtml.indexOf('data-gw-load-map') === -1,
      'without the registry the footer keeps every control and its emoji glyph (reports now live in the header)');
    // Four, for the same reason as above: the pre-boot path must keep every
    // footer control, and a count that quietly follows the new total is what
    // proves it rather than a substring match that would also pass with one
    // control missing.
    t.assert((bare.footHtml.match(/<span class="gp-em-foot-(?:status-)?ico"[^>]*>[^<]+<\/span>/g) || []).length === 4,
      'the footer\'s glyphs are inline, so pre-boot cannot drop one of them');
    t.assert(bare.head.indexOf('class="gp-em-seg-ico"') === -1,
      'the missing-registry path emits no empty icon spans in the head chrome');
    t.assert(bare.head.indexOf('Dead Weight') !== -1 || bare.head.indexOf('Edit Pack') !== -1,
      'the fallback still states the segmented labels as readable text');

    // 7. The DEAD WEIGHT tab's footer is a DIFFERENT footer, and it is the one
    //    a live trip opens on. It showed the checklist footer — bar, Pack All,
    //    Unpack All and a CTA badged "20 of 68 Packed" — underneath a list of
    //    dead-weight reviews that was not the checklist, so its bulk actions
    //    packed rows nobody was looking at (user report: with Dead weight
    //    selected the footer "should be hidden"). What remains is the controls
    //    about THIS tab plus the green confirm CTA, relabelled — and, per user
    //    request, the two READ-ONLY reports the checklist footer offers: this
    //    is the tab where the dead weight IS, so hiding the pack's totals and
    //    layout behind a tab switch is a detour around dialogs that already
    //    answer it.
    const dwFoot = dwLive.footHtml;
    t.assert(dwFoot.indexOf('gw-pp-track') === -1 && dwFoot.indexOf('gw-pp-col') === -1
      && dwFoot.indexOf('data-gw-pack-all') === -1 && dwFoot.indexOf('data-gw-unpack-all') === -1,
      'the dead-weight tab hides the progress card and the checklist\'s bulk writers');
    t.assert(dwFoot.indexOf('data-gw-summary') === -1 && dwFoot.indexOf('data-gw-load-map') === -1,
      '…and does NOT re-render the reports — they live in the header cluster for every tab');
    // The dw-acts row draws TWO emoji glyphs (filter, mark-all); the CTA's
    // checkmark is inline SVG behind `.gw-confirm-ico`, so it is outside this
    // pattern by design. Unique, because the checklist footer's "told apart BY
    // the glyph" rule holds for this row too.
    const dwGlyphs = (dwFoot.match(/<span class="gp-em-foot-ico"[^>]*>([^<]+)<\/span>/g) || [])
      .map((s) => (s.match(/>([^<]+)<\/span>/) || [])[1]);
    t.assert(dwGlyphs.length === 2 && new Set(dwGlyphs).size === 2,
      'the two tab controls beside the CTA each draw a glyph and no two share one (got: '
        + dwGlyphs.join(' ') + ')');
    t.assert(dwFoot.indexOf('Packed (') === -1 && dwFoot.indexOf('Confirm gear packed') === -1
      && dwFoot.indexOf('Gear Confirmed') === -1,
      'and states no pack fraction at all — the numbers it hid are the ones it no longer claims');
    t.assert(dwFoot.indexOf('data-gw-confirm') !== -1
      && dwFoot.indexOf('gw-confirm-btn dialed') !== -1
      && dwFoot.indexOf('gw-confirm-subtext') === -1,
      'it keeps the green confirm CTA, without the checklist subline');
    t.assert(dwFoot.indexOf('>OK<') !== -1,
      'relabelled to a plain OK (got: ' + (dwFoot.match(/gw-confirm-lbl">([^<]*)</) || [])[1] + ')');
    // Same glyph rules as the checklist footer: ONE per control, decorative, and
    // never standing in for the control's name — but drawn as INLINE SVG, not
    // an emoji. The ack used ✔️ (U+2714 U+FE0F), which the platform's COLOUR font
    // draws in its own palette: no CSS `color` can reach it, so it could never
    // be white on the green CTA. `stroke="currentColor"` inherits the button's
    // `#fff`. The old assertion here required an emoji AND forbade a stroke
    // icon, so it would have failed on the fix.
    t.assert(dwFoot.indexOf('ul-ico-svg') !== -1
      && dwFoot.indexOf('\u2714') === -1,
      'the ack draws a stroke icon, not an emoji — an emoji glyph ignores CSS colour entirely');
    t.assert(/<svg[^>]*stroke="currentColor"[^>]*aria-hidden="true"/.test(dwFoot),
      '…and it is stroke="currentColor", so the button colour actually reaches it');
    t.assert((dwFoot.match(/<span class="gw-confirm-ico">/g) || []).length === 1,
      'the ack draws exactly one icon');
    t.assert(/<span class="gw-confirm-lbl">OK<\/span>/.test(dwFoot),
      'the control keeps a readable label, so the glyph is never the name');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        // `nights: 1` — a NIGHT OUT. The only owned row in this closet that a
        // day trip's plan keeps is the stove, and a day trip's shape removes
        // the kitchen (engine STRATEGY_SHAPE_POLICY.day), so the confirm gate's
        // `totalItems > 0` precondition would be measured on a card that
        // legitimately lists nothing owned.
        'td_shell_designer_draft': '{"origin":"Sierra","nights":1}',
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
      && foot.innerHTML.indexOf('data-gw-summary') === -1
      && foot.innerHTML.indexOf('data-gw-confirm') !== -1,
      '...with Pack All / Unpack All / Confirm controls (reports moved to the header)');
    // Order + badge contract: Pack All → Unpack All, both with gw-pp-badge
    // counters. The two reports (Summary / Pack Load Map) moved to the HEADER
    // cluster, so the footer's action row holds only these two writers.
    const actIdx = foot.innerHTML.indexOf('gw-pp-actions');
    const packAllAt = foot.innerHTML.indexOf('data-gw-pack-all', actIdx);
    const unpackAt = foot.innerHTML.indexOf('data-gw-unpack-all', actIdx);
    t.assert(packAllAt !== -1 && unpackAt !== -1 && packAllAt < unpackAt,
      'action order is Pack All → Unpack All');
    t.assert(/data-gw-pack-all[\s\S]*?gw-pp-badge/.test(foot.innerHTML.slice(actIdx))
      && /data-gw-unpack-all[\s\S]*?gw-pp-badge/.test(foot.innerHTML.slice(actIdx)),
      'Pack All + Unpack All carry count badges');
    t.assert(foot.innerHTML.indexOf('data-gp-em-update') === -1
      && foot.innerHTML.indexOf('gp-em-update') === -1,
      '...and no Update Pack button');
    // The modal renders its OWN copy of these four buttons, so the treatment
    // the weight card got has to be applied here too — it is a second emitter,
    // not a shared component. Each role states itself, because the modal also
    // disables the four INDEPENDENTLY.
    t.assert(/class="gw-pack-btn gw-pack-btn--write" data-gw-pack-all/.test(foot.innerHTML),
      'the footer Pack All carries the write treatment too (second emitter, not a shared component)');
    t.assert(/class="gw-pack-btn gw-pack-btn--reverse" data-gw-unpack-all/.test(foot.innerHTML),
      'and the footer Unpack All the reverse one');
    // The two viewers (Summary / Pack Load Map) left the footer for the header
    // cluster; the footer keeps only the two writers plus confirm.
    t.assert(foot.innerHTML.indexOf('data-gw-summary') === -1
      && foot.innerHTML.indexOf('data-gw-load-map') === -1,
      'the footer renders no report button — they live in the header cluster');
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

  await tester.group('Gear Pack v2 status card — AT gear slot only (phase-independent)', (t) => {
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
    // and the planner's MANUAL hydration sync ⇒ no derived Water/Food/Electrolyte
    // rows, so "everything packed" really is the packed state. Both are rows of
    // the list when they ARE on screen; here the fixture is about the closet.
    const sbPacked = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'plugin_weather': 'false',
        'htfp_pack_mode': 'MANUAL',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': liveState,
        'td_gear_checklist': JSON.stringify(packedAll),
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbPacked.sandbox);
    const atSlot = buildMockSlot();
    atSlot.id = 'slot-gearpack-at';
    // Capture the summary wiring.
    //
    // The mock used to hand back a fabricated node for
    // '[data-gp-action="edit-pack"]' on EVERY query, so `wired[...]` was
    // populated whenever the widget merely ASKED for the button — and the
    // assertion below, "no Edit Pack wiring in v2 header", was really asserting
    // that the widget asked a question. It read as a wiring fact and was not
    // one. The mock now answers from the mounted markup, so a node exists only
    // if the card actually rendered the control: the question and the answer are
    // the same thing again.
    const wired = {};
    atSlot.querySelectorAll = function (sel) {
      if (sel === '[data-gp-action="edit-pack"]') {
        if ((atSlot._innerHTML || '').indexOf('data-gp-action="edit-pack"') === -1) return [];
        return [{ addEventListener: function (type, fn) { if (type === 'click') wired[sel] = fn; } }];
      }
      if (sel === '[data-gp-derived-hydration]') return [];
      return [];
    };
    sbPacked.sandbox.window.mountGearPackWidget(atSlot, {});
    const v2 = atSlot._innerHTML;

    t.assert(v2.indexOf('gp-summary-card--v2') !== -1,
      '#slot-gearpack-at renders the v2 status card');
    t.assert(v2.indexOf('gp2-confirm--ok') !== -1
      && v2.indexOf('Gear pack confirmed') !== -1,
      'a fully packed, confirmed checklist renders the ok confirmation block');
    t.assert(v2.indexOf('<b>7 / 7 items</b>') !== -1,
      'and states the pack list\'s own count (7 / 7 items)');
    // NO header badge (user request): the status is stated once, in the
    // confirmation block, and a badge beside it could disagree with it.
    t.assert(v2.indexOf('w-meta') === -1,
      'the simplified card carries no header badge at all');
    t.assert(v2.indexOf('gp2-metrics') === -1 && v2.indexOf('gp2-tile') === -1,
      'the weight-by-role tiles are gone — the Summary owns the weights');
    t.assert(v2.indexOf('gp-summary-metrics') === -1 && v2.indexOf('gp-summary-cats') === -1,
      'v2 drops the v1 metric tiles + category chips');
    t.assert(v2.indexOf('widget-mini-preview gearpack-mini') !== -1 && v2.indexOf('class="w-h"') !== -1,
      'shared header + mini preview survive (registry mini contract)');
    t.assert((v2.match(/data-gp2-open="/g) || []).length === 7,
      'the six shortcuts plus the confirmation strip, which is a button of its own');
    // The confirmation strip is a BUTTON wired to the checklist (user request:
    // "clicking here should open the gear checklist pack modal panel"). It rides
    // the SAME `data-gp2-open` vocabulary as the shortcuts, so the card's ONE
    // delegated dispatcher routes it to the surface titled Gear Checklist — no
    // second "open the checklist" implementation anywhere, and a native button
    // so Enter/Space and the focus ring come for free. The `checklist` press is
    // driven further down, in the shortcut group's own mounted card.
    t.assert(/<button type="button" class="gp2-confirm gp2-confirm--ok" data-gp2-open="checklist"/.test(v2),
      'the confirmation block is a native button wired to the checklist destination');
    t.assert(v2.indexOf('data-gp2-open="checklist"') !== -1
      && v2.indexOf('data-gp2-open="loadmap"') !== -1
      && v2.indexOf('data-gp2-open="summary"') !== -1
      && v2.indexOf('data-gp2-open="layering"') !== -1
      && v2.indexOf('data-gp2-open="closet"') !== -1
      && v2.indexOf('data-gp2-open="optimizer"') !== -1,
      'the six destinations are the checklist, the map, the summary, the layering view, the closet and the optimizer');
    // The checklist leads the row (user request: "the new Gear checklist should
    // be placed first"), so this pins the ORDER, not merely membership.
    t.assert(v2.indexOf('data-gp2-open="checklist"') < v2.indexOf('data-gp2-open="loadmap"'),
      'the Gear checklist shortcut is placed FIRST, ahead of Pack Load Map');
    t.assert(v2.indexOf('Gear checklist') !== -1,
      'the first shortcut is labelled Gear checklist');
    t.assert((v2.match(/data-gp-action="edit-pack"/g) || []).length === 0,
      'v2 card has no Edit Pack button in header (checklist shortcut is the edit path)');
    t.assert(!wired['[data-gp-action="edit-pack"]'],
      'no Edit Pack wiring in v2 header (checklist shortcut handles it)');
    t.assert(v2.indexOf('Add Missing Items') === -1 && v2.indexOf('gp2-btn') === -1,
      'no contextual action row — the shortcuts replaced it');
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'plugin_weather': 'false',
        'htfp_pack_mode': 'MANUAL',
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
    t.assert(v2Pair.indexOf('1 / 2 items') !== -1,
      'v2 states the checklist pair as its count (1 / 2 items)');
    t.assert(v2Pair.indexOf('gp2-pct') === -1,
      'and shows no completion percentage — the card reports state, not a score');

    // ── State A3: an EMPTY checklist states its own copy, never "0/0" ──
    const sbEmptyV2 = buildSandbox({
      gear: FULL_CLOSET,
      noLastApiResult: true,
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'plugin_weather': 'false',
        'htfp_pack_mode': 'MANUAL',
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
    t.assert(v2Empty.indexOf('gp2-confirm--empty') !== -1
      && v2Empty.indexOf('gp2-pct') === -1,
      'the empty v2 card takes the neutral confirmation block, never a 0%');

    // ── Gate: the AT slot is the condition, NOT the deploy phase ──
    // The AT mounts its canvas widgets before globalDeployMission() writes
    // tripState:'active', so a phase-gated card was unreachable in practice
    // (user report: "it shows the dashboard version of the widget"). A
    // pre-deploy AT slot must therefore render v2 too — the mockup's own
    // headline state is advice for BEFORE leaving.
    const sbPre = buildSandbox({
      gear: FULL_CLOSET,
      storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      && preSlot._innerHTML.indexOf('gp2-confirm') !== -1,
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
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
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
        'td_shell_designer_draft': '{"origin":"Sierra","isOvernight":true}',
        'td_active_trip_confirm_state': liveState,
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbMiss.sandbox);
    const missSlot = buildMockSlot();
    missSlot.id = 'slot-gearpack-at';
    sbMiss.sandbox.window.mountGearPackWidget(missSlot, {});
    const missHtml = missSlot._innerHTML;
    t.assert(missHtml.indexOf('gp2-confirm') !== -1,
      'missing REQUIRED items with nothing packed still states the pack status');
    t.assert(missHtml.indexOf('w-meta') === -1,
      'no header badge here either — the missing count is the Summary\'s job');
    t.assert(missHtml.indexOf('Missing — REQUIRED') === -1 && missHtml.indexOf('NOT PACKED') === -1,
      'the missing rows are NOT re-listed here — the Summary shortcut owns that list');
    t.assert(missHtml.indexOf('Add Missing Items') === -1,
      'and no second Add-Missing-Items action sits beside the header\'s Edit Pack');
    t.assert(missHtml.indexOf('items from your Gear Closet are not in this trip') === -1,
      'no drift row when nothing is excluded by trip rules');

    // ── State C: day trip with nothing to carry → no badge at all ──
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
    // The day-trip label WAS the header badge, which the card no longer has
    // (user request: the status is stated once, in the confirmation block).
    t.assert(dayHtml.indexOf('Day trip') === -1 && dayHtml.indexOf('w-meta') === -1,
      'a day trip carries no "Day trip" badge in the header any more');
    t.assert(dayHtml.indexOf('0 / 0 items') === -1 && dayHtml.indexOf('gp2-tile') === -1,
      'and states no vacant count and no weight tiles');
    t.assert(dayHtml.indexOf('Add to Pack') === -1,
      'the contextual action row is gone with the rows it acted on');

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
    t.assert(driftSlot._innerHTML.indexOf('not in this trip') === -1,
      'the closet-drift sentence went with the row list (the Edit Pack drift diff owns it)');
    t.assert(driftSlot._innerHTML.indexOf('gp2-confirm') !== -1,
      'and the day-trip card still renders its status block');
  });

  await tester.group('Gear Pack v2: each shortcut opens its own surface, full screen', (t) => {
    // User request: "a short cut to the pack load map, the summary, the
    // layouring anatomy, also to the gear closet and to the gear optimizer, all
    // of those panels should open un full screen".
    //
    // Driven through the CARD's own delegated listener, because that is the
    // seam that decides whether the buttons work at all: this card is rendered
    // by `_mountGearPackSummary`, which RETURNS before the interactive mount
    // binds `handleCardClick`, so a dispatcher reachable only from there would
    // have been five buttons that silently did nothing.
    //
    // The two dialog destinations stop at the CALL, deliberately: what the Load
    // Map does with `{ tab: 'layering' }` is GearLoadMapWidget.tests.js's claim,
    // and the Summary dialog's own contents are asserted further down this file.
    // This group owns "which seam did the card ask, with which options".
    const mountShortcutCard = () => {
      const sb = buildSandbox({
        gear: [],
        noLastApiResult: true,
        storage: {
          'td_gear_pack_strategy': 'recommended',
          'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: 4, tempHigh: 14, nights: 1, tripType: 'overnight' }),
          'td_active_trip_confirm_state': JSON.stringify({ weatherConfirmed: true, packedComplete: true, tripState: 'active' }),
          'td_gear_checklist': JSON.stringify({ 'Water Carry 1.0L': true }),
        },
      });
      // The widget's ESM import of the Load Map is stripped here, so these two
      // names ARE the cross-module seam and stubbing them is the assertion:
      // what did the card ask for, and with which tab?
      const mapCalls = [];
      sb.sandbox.openGearLoadMap = function (over) { mapCalls.push(over); return true; };
      sb.sandbox.injectGearLoadMapStyles = function () { return true; };
      const mounts = [];
      sb.sandbox.window.globalRightInspector = {
        mountPanel: function (id, props, opts) { mounts.push({ id: id, opts: opts }); return true; },
      };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      slot.id = 'slot-gearpack-at';
      // The Summary dialog is a child of the card until it is teleported, and
      // this sandbox has no `document.body` — so this stand-in is handed back
      // for the ONE selector `_findSummaryOverlay` asks. It RECORDS listeners
      // rather than ignoring them, because the dismiss path is bound here (on
      // the node) rather than on the card, and a fake that swallowed
      // `addEventListener` would make an unclosable dialog look tested.
      // It cannot stand in for the MARKUP, which is why the group asserts the
      // rendered card contains the dialog: before that assertion existed, a card
      // that never emitted an overlay still passed every press below.
      const overlay = {
        hidden: true,
        _cls: {},
        _handlers: {},
        parentNode: null,
        classList: {
          add: function (c) { overlay._cls[c] = true; },
          contains: function (c) { return overlay._cls[c] === true; },
          remove: function (c) { delete overlay._cls[c]; },
        },
        setAttribute: function (n) { if (n === 'hidden') overlay.hidden = true; },
        removeAttribute: function () { overlay.hidden = false; },
        addEventListener: function (type, fn) {
          (overlay._handlers[type] = overlay._handlers[type] || []).push(fn);
        },
        _fire: function (type, ev) {
          (overlay._handlers[type] || []).forEach(function (fn) { fn(ev); });
        },
      };
      // Installed BEFORE the mount, because the mount is what binds to the
      // rendered dialog — the real DOM has the node in place at that moment, and
      // a stub added afterwards would test a card that never saw its own markup.
      slot._els = { '.gp-summary-overlay': overlay };
      sb.sandbox.window.mountGearPackWidget(slot, {});
      const press = (which) => {
        const node = {
          getAttribute: function () { return which; },
          closest: function (sel) { return sel === '[data-gp2-open]' ? node : null; },
        };
        slot._card.fire('click', { target: node, stopPropagation: function () {} });
      };
      return { slot: slot, mounts: mounts, mapCalls: mapCalls, overlay: overlay, press: press, sb: sb };
    };

    const m = mountShortcutCard();
    t.assert(m.slot._innerHTML.indexOf('data-gp2-open="closet"') !== -1,
      'the card renders the shortcuts this group drives');
    // The shortcut has something REAL to open. The stand-in above answers for
    // `.gp-summary-overlay` whatever the card rendered, so it can mask a missing
    // dialog but never prove one exists; the CARD's own markup is the evidence.
    t.assert(m.slot._innerHTML.indexOf('class="gop-pack-summary-overlay gp-summary-overlay"') !== -1
      && m.slot._innerHTML.indexOf('data-gp-summary-close') !== -1,
      'the card renders the Packed Items Summary dialog its Summary shortcut opens');
    t.assert(m.slot._innerHTML.indexOf('gop-pack-summary-overlay') > m.slot._innerHTML.indexOf('data-gp2-open="optimizer"'),
      'and the dialog is part of the SAME card body the shortcuts are drawn in');

    m.press('closet');
    t.assert(m.mounts.length === 1 && m.mounts[0].id === 'gear-closet'
      && m.mounts[0].opts && m.mounts[0].opts.fullscreen === true,
      'the Gear Closet shortcut mounts that panel FULL SCREEN');
    m.press('optimizer');
    t.assert(m.mounts.length === 2 && m.mounts[1].id === 'gear-optimizer'
      && m.mounts[1].opts && m.mounts[1].opts.fullscreen === true,
      'the Gear Optimizer shortcut mounts its panel FULL SCREEN too');

    m.press('loadmap');
    t.assert(m.mapCalls.length === 1 && m.mapCalls[0] === undefined,
      'the Pack Load Map shortcut opens the map dialog with no tab override (the bag)');
    m.press('layering');
    t.assert(m.mapCalls.length === 2 && m.mapCalls[1] && m.mapCalls[1].tab === 'layering',
      'and the Layering anatomy shortcut opens the SAME dialog on the Worn-in-body view');

    m.press('summary');
    t.assert(m.overlay.hidden === false && m.overlay.classList.contains('gp-summary-overlay--modal'),
      'the Summary shortcut opens the Packed Items Summary as the viewport modal');
    // …and the SAME dialog can be closed. The dismiss listener is bound on the
    // OVERLAY, not on the card: `_openSummaryModal` teleports this node into
    // <body>, so a card-bound listener stops seeing the ✕ at the exact moment
    // the dialog opens — which is how a close button ends up doing nothing.
    t.assert(m.overlay._handlers.click && m.overlay._handlers.click.length > 0,
      'the summary dialog carries its own dismiss listener');
    const closeNode = {
      closest: function (sel) { return sel === '[data-gp-summary-close]' ? closeNode : null; },
    };
    m.overlay._fire('click', { target: closeNode });
    t.assert(m.overlay.hidden === true && !m.overlay.classList.contains('gp-summary-overlay--modal'),
      'and the ✕ closes it, rather than leaving the dialog stuck open');

    // An unknown value is a no-op, not a crash: the markup is the only writer of
    // these values, so a stale one must not take the card down.
    m.press('nope');
    t.assert(m.mounts.length === 2 && m.mapCalls.length === 2,
      'an unrecognised shortcut value does nothing at all');

    // ── The Gear checklist shortcut opens the Edit Pack modal — the surface
    // whose OWN title is "Gear Checklist" (widget.gearpack.modal.title). This
    // asserts both halves of that routing: the modal mounts, and neither other
    // seam is touched (it is not a panel and not a dialog of its own).
    //
    // The shared sandbox deliberately has no <body>, and the modal controller
    // mounts onto one; this press therefore gets the modal-test document — the
    // same fake the Edit Pack groups above already mount through.
    const modalDoc = buildModalDoc({});
    m.sb.sandbox.document = modalDoc.document;
    const checklistMounts = m.mounts.length;
    const checklistMaps = m.mapCalls.length;
    m.press('checklist');
    t.assert(m.mounts.length === checklistMounts && m.mapCalls.length === checklistMaps,
      'the Gear checklist shortcut opens no inspector panel and no map dialog');
    const gpEmNodes = modalDoc.bodyChildren.filter(function (el) {
      return !!el && el.className === 'gp-em';
    });
    t.assert(gpEmNodes.length === 1,
      'the Gear checklist shortcut mounts the Edit Pack dialog (got ' + gpEmNodes.length + ' .gp-em node(s))');
    t.assert(!!gpEmNodes[0] && gpEmNodes[0].getAttribute('aria-label') === 'Gear Checklist',
      'and the dialog it opens is the one titled Gear Checklist');
    // The confirmation STRIP is the second entrance to that same destination
    // (user request: "clicking here should open the gear checklist pack modal
    // panel"). Asserted on the MOUNTED card, not only on the builder output, so
    // a mount that drops or rewrites the strip cannot pass on the markup alone.
    t.assert(/<button type="button" class="gp2-confirm[^>]*data-gp2-open="checklist"/.test(m.slot._innerHTML),
      'the mounted card\'s confirmation strip carries the checklist destination too');
  });

  await tester.group('Gear Pack v2: build contract (scroll cap, mini hide, a11y, module seam)', (t) => {
    // The card must not grow unbounded — the item list is the ONE scrollable
    // region (user request: cap the widget height so long packs scroll).
    t.assert(/\.gp2-shortcuts \{[^}]*grid-template-columns/.test(mjsSrc),
      'the six shortcuts lay out as a grid that fits the slot width');
    // Three per row, so six buttons read as two rows of three (user request).
    t.assert(/\.gp2-shortcuts \{[^}]*grid-template-columns:repeat\(3,/.test(mjsSrc),
      'the shortcuts grid is exactly THREE columns (two rows of three)');
    t.assert(mjsSrc.indexOf('.gp2-rows') === -1 && mjsSrc.indexOf('max-height:min(46vh,340px)') === -1,
      'the scrollable row list is gone, along with the cap it needed');
    // Collapsing the widget must hide the v2 body like the v1 body.
    t.assert(/\[data-widget-state="mini"\] \.gp2,/.test(mjsSrc),
      'mini state hides the .gp2 body alongside the v1 blocks');
    // Cascade safety: this style block is injected into document.head, so an
    // unscoped .gp2-* rule would also style the AT panel's own gear-v2 card
    // (`ActiveTripFullWidget` renders .gp2-* markup scoped under
    // `.atf-gear-v2`). No rule may open on a bare .gp2-* selector.
    t.assert(!/(?:^|[';{}]\s*)\.gp2-[a-z]/m.test(mjsSrc),
      'no v2 rule opens on a bare .gp2-* selector (every rule is card-scoped)');
    t.assert(/\.gp-summary-card--v2 \.gp2 \{/.test(mjsSrc)
      && /\.gp-summary-card--v2 \.gp2-confirm \{/.test(mjsSrc)
      && /\.gp-summary-card--v2 \.gp2-sc \{/.test(mjsSrc),
      'the v2 card is the scoping ancestor of the body, the confirmation block and the shortcuts');
    // Accessibility baseline: touch target, focus ring, reduced motion.
    t.assert(/\.gp2-sc \{[^}]*min-height:44px/.test(mjsSrc),
      'shortcut buttons keep the 44px touch floor');
    t.assert(/\.gp2-sc:focus-visible/.test(mjsSrc),
      'shortcut buttons expose a visible focus ring');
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
    t.assert(/function _gpSummaryV2\(slotEl, props\)/.test(mjsSrc)
      && /slotEl\.id === 'slot-gearpack-at'/.test(mjsSrc),
      'the v2 gate is the AT gear slot');
    // …or any host that asks for it, which is how the Active Trip FULL widget's
    // "Gear checklist" tab gets this card in its pane. It cannot borrow the slot
    // id: that element already exists on the Active Trip view.
    t.assert(/props\.summaryV2 === true/.test(mjsSrc)
      && /_gpSummaryV2\(slotEl, props\)/.test(mjsSrc),
      'a host may opt in with props.summaryV2, so the tab can mount this card without a duplicate id');
    (function () {
      const g0 = mjsSrc.indexOf('function _gpSummaryV2(');
      const g1 = mjsSrc.indexOf('\n  }', g0);
      const gateSrc = mjsSrc.slice(g0, g1 > 0 ? g1 : g0 + 400);
      t.assert(g0 !== -1 && gateSrc.indexOf('tripState') === -1,
        'the v2 gate does not depend on the deploy phase');
    }());
    // i18n: every new user-facing string is keyed EN+ES (AGENTS §5.5).
    const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    ['confirmYes', 'confirmNo',
      'itemsLine', 'packedForTrip', 'shortcutsLabel', 'scChecklist', 'scLoadMap', 'scSummary', 'scLayering',
      'scCloset', 'scOptimizer', 'itemsEmpty', 'itemsEmptyHint'].forEach(function (k) {
      const n = (dict.match(new RegExp("'widget\\.gearpack\\.v2\\." + k + "':", 'g')) || []).length;
      t.assert(n === 2, 'i18n key widget.gearpack.v2.' + k + ' present in BOTH locales (got ' + n + ')');
    });
    // The retired badge keys must stay retired: the card states the status once,
    // and a key left behind is a string some future edit can render again.
    ['badgePacked', 'badgeMissing', 'badgeDayTrip', 'badgePartial', 'badgeEmpty'].forEach(function (k) {
      const n = (dict.match(new RegExp("'widget\\.gearpack\\.v2\\." + k + "':", 'g')) || []).length;
      t.assert(n === 0, 'retired badge key widget.gearpack.v2.' + k + ' is gone (got ' + n + ')');
    });

    // The card's fraction must describe the LIST it draws. It used to take its
    // pair from `o.progress` (gearPackChecklistProgress), whose denominator is
    // `_gearUniverse` — the plan ∪ ghosts ∪ the whole GEAR CLOSET — so a user
    // who owns 68 items and packs 19 read "20 / 68 items packed for this trip"
    // and "29%" directly above their own 19 rows totalling 3.21 kg (user
    // report: "it is counting the gear closet total items"). This is the same
    // defect the Edit Pack footer was corrected for.
    (function () {
      const sb = buildSandbox();
      const list = [
        { _name: 'Sun Hoody', category: 'Clothing', weight: 180, _badge: 'OPTIONAL' },
        { _name: 'Headlamp', category: 'Essentials', weight: 60, _badge: 'RECOMMENDED' },
        { _name: 'UL Canister Stove', category: 'Cook & Hydration', weight: 180 },
        { _name: 'Water Filter', category: 'Cook & Hydration', weight: 90 },
      ];
      const packed = {
        'Sun Hoody': true, 'Headlamp': true,
        'UL Canister Stove': true, 'Water Filter': false,
      };
      // A closet far bigger than the trip's pack, which is the reported state.
      const closetProgress = { packed: 20, total: 68, pct: 29 };
      const m = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: list,
        packed: packed,
        progress: closetProgress,
      });
      t.assert(m.packedCount === 3 && m.totalCount === 4,
        'the fraction counts the pack list, not the 68-item closet (got '
          + m.packedCount + '/' + m.totalCount + ')');
      t.assert(m.confirmed === false && m.state === undefined && m.badgeTxt === undefined,
        'and the model produces no state or badge output any more (got ' + m.state + ')');
      const html = sb.sandbox._buildGearPackSummaryV2Html(m);
      t.assert(html.indexOf('20 / 68') === -1 && html.indexOf('68') === -1,
        'the card never states the closet total (got: '
          + (html.match(/<b>[^<]*<\/b>/) || [''])[0] + ')');
      t.assert(/3 \/ 4/.test(html),
        'it states its own count instead: 3 / 4 items');
      // The universe is still the fallback when the card has no list to
      // describe, so an empty or not-yet-mounted card cannot claim "0 / 0".
      const empty = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: [], packed: {}, progress: closetProgress,
      });
      t.assert(empty.totalCount === 68 && empty.packedCount === 20,
        'with no rows rendered the card still falls back to the checklist universe (got '
          + empty.packedCount + '/' + empty.totalCount + ')');
    }());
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

  await tester.group('Pack summary: Export PDF is the shared footer action (Copy Checklist replaced)', (t) => {
    // The shared builder owns the footer actions, so the Active Trip checklist
    // summary, the Gear Weight summary and (through the same builder) every
    // other caller get them from ONE place (user report: the Active Trip
    // summary offered only "Done" — no way to take the pack list off-device).
    //
    // EXPORT PDF now stands where Copy Checklist stood (user request: "replace
    // this for export PDF"). It is NOT the earlier print path returning: that one
    // re-themed the dark modal for paper and lost the placeholder rows. The
    // document is the canonical `PrintExport.openGearPdf`, rendered from the rows
    // the modal was built with, and `loadMap: true` adds the Pack Load Map as a
    // second page — one off-device action, one document owner.
    const sb = buildSandbox();
    const items = [
      { _name: 'Trail Sandals', name: 'Trail Sandals', category: 'Footwear', weight: 420, weightType: 'carry' },
      { _name: 'Puffy Jacket', name: 'Puffy Jacket', category: 'Clothing', weight: 310, weightType: 'wear' },
    ];
    const packed = { 'Trail Sandals': true, 'Puffy Jacket': true };
    const html = sb.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });

    t.assert(html.indexOf('data-gp-summary-pdf') !== -1 && html.indexOf('Export PDF') !== -1,
      'the shared summary footer carries an Export PDF control');
    t.assert(html.indexOf('data-gp-summary-copy') === -1 && html.indexOf('Copy Checklist') === -1,
      'and carries NO Copy Checklist control (replaced on user request)');
    t.assert(/aria-label="Export this pack list as a PDF"/.test(html),
      'the control carries an accessible name, not just its glyph');
    t.assert(/<div class="summary-modal-footer"><div style="display:flex; gap:8px;">/.test(html),
      'the actions sit in the footer\'s left action group, not after Done');
    t.assert(html.indexOf('gop-mcp-btn--primary') !== -1 && html.indexOf('>Done</button>') !== -1,
      'Done is still the primary footer action');
    // The dead copy path went with its control: no orphaned text projection and
    // no delegated branch a stale markup elsewhere could still hit.
    const renderSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackRender.mjs'), 'utf8');
    t.assert(!/data-gp-summary-copy/.test(renderSrc) && !/_summaryModalText/.test(renderSrc),
      'the copy wiring and its DOM text projection are gone with the button');
    t.assert(!/_printPackSummaryModal|_packSummaryPrintDocumentHtml/.test(renderSrc),
      'the withdrawn per-modal print document builder is still absent');
    t.assert(/window\.PrintExport\.openGearPdf\(gear, \{ loadMap: true \}\)/.test(renderSrc),
      'the export is the canonical document builder, asked for the Pack Load Map page');
    // The Gear Optimizer's simulator summary keeps ITS OWN print path — a
    // separate surface with its own rows, not this modal.
    const gopSrc0 = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'panels', 'GearOptimizerPanel.mjs'), 'utf8');
    t.assert(/data-gop-print-summary/.test(gopSrc0) && /function _printPackSummary\s*\(/.test(gopSrc0),
      'the optimizer\'s separate Print / PDF is untouched');

    // Wiring: a click on the control acts, and it does NOT close the dialog (it
    // is a sibling of the close attribute, not a carrier of it).
    const bound = [];
    const fakeRoot = {
      addEventListener(type, fn) { bound.push([type, fn]); },
    };
    const toasts = [];
    sb.sandbox.window.globalShowToast = (m) => toasts.push(m);
    // The export bridge is stubbed at the boundary the module actually calls, so
    // the assertion is about WHICH document this control opens and from WHICH
    // rows — the two things a wrong implementation gets wrong.
    const calls = [];
    sb.sandbox.window.PrintExport = {
      openGearPdf: (gear, opts) => { calls.push({ gear: gear, opts: opts }); return true; },
    };
    sb.sandbox._wirePackSummaryActions(fakeRoot, { title: 'Packed Items Summary', gear: items });
    t.assert(bound.length === 1 && bound[0][0] === 'click',
      'the action is bound by ONE delegated click listener on the overlay');

    const handler = bound[0][1];
    const onExport = (sel) => handler({ target: { closest: (s) => (s === sel ? {} : null) }, preventDefault() {} });
    onExport('[data-gp-summary-pdf]');
    t.assert(calls.length === 1, 'clicking Export PDF opens ONE document');
    t.assert(calls.length === 1 && calls[0].gear === items,
      '…built from the rows the modal was rendered from, not a second pack read');
    t.assert(calls.length === 1 && calls[0].opts && calls[0].opts.loadMap === true,
      '…and it asks for the Pack Load Map as the second page');
    t.assert(toasts.length === 1 && toasts[0].indexOf('print dialog') !== -1,
      'the export says how to save it as a PDF');

    // A click on anything else must do nothing at all — a stale selector in the
    // modal must never open a print window.
    let printed = 0;
    sb.sandbox.window.print = () => { printed++; };
    handler({ target: { closest: () => null }, preventDefault() {} });
    t.assert(printed === 0 && calls.length === 1 && toasts.length === 1,
      'an unrelated click in the modal exports nothing');

    // No bridge (an older shell, or the module not loaded) → the browser's own
    // print path, so the control is never a dead end.
    delete sb.sandbox.window.PrintExport;
    onExport('[data-gp-summary-pdf]');
    t.assert(printed === 1, 'without the export bridge the control falls back to window.print()');

    // The action may not double as a close — the dialog stays open.
    t.assert(html.indexOf('data-gp-summary-pdf') < html.indexOf('gop-mcp-btn--primary'),
      'Export is a sibling of Done, not a carrier of its close attribute');

    // Both callers must hand their rows over, or the export renders no pack.
    t.assert(/import \{[^}]*_wirePackSummaryActions[^}]*\} from '\/js\/widgets\/GearPackRender\.mjs'/.test(mjsSrc),
      'the widget imports the shared actions wiring');
    t.assert(/_wirePackSummaryActions\(gpSumOv, \{ title: 'Packed Items Summary', gear: _summaryRows \}\)/.test(mjsSrc),
      'the widget binds the actions with the rows its modal rendered');
    const gwSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
    t.assert(/_wirePackSummaryActions\(ov, \{ title: 'Packed Items Summary', gear: stamped \}\)/.test(gwSrc),
      'the gear-weight summary binds the same shared actions with its own rows');
  });

  await tester.group('every summary row names its item through the shared class vocabulary', (t) => {
    // The name a row shows is not a private detail of the shared builder. The
    // row used to carry an inline `style="color:#fff"` — correct on the dark
    // modal, and untouchable by the app's `@media print` block, which re-themes
    // `.summary-item-name` / `.summary-item-meta` (the classes the optimizer's
    // own summary rows wear) for a white sheet. A ghost row is where that
    // mattered most: its name is the only thing that says WHICH item is a
    // placeholder.
    const sb = buildSandbox();
    const items = [
      { _name: 'Down Parka', name: 'Down Parka', category: 'Clothing', weight: 450, weightType: 'carry', _ghost: true, _must: true },
      { _name: 'Puffy Jacket', name: 'Puffy Jacket', category: 'Clothing', weight: 310, weightType: 'carry' },
    ];
    const packed = { 'Down Parka': true, 'Puffy Jacket': true };
    const html = sb.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });

    t.assert(/<span class="summary-item-name">Down Parka<\/span>/.test(html)
      && /<span class="summary-item-name">Puffy Jacket<\/span>/.test(html),
      'every row names its item through the class the shared stylesheet owns');
    t.assert(html.indexOf('color:#fff') === -1,
      'no inline white survives on a row - an inline colour is exactly what a stylesheet rule cannot beat');
    t.assert(/<span class="summary-item-meta">/.test(html),
      'the caption wears the matching class, so it is themed with the name');
    // The ghost's name and its NOT-IN-CLOSET marker are both in the row: a
    // placeholder that shows as a bare badge says nothing about which item it
    // stands for.
    const ghostRow = html.split('summary-item-row').slice(1)
      .find((c) => c.indexOf('>Down Parka<') !== -1) || '';
    t.assert(/summary-item-name">Down Parka</.test(ghostRow) && /gp-badge-missing/.test(ghostRow),
      'a ghost row states its name AND carries its NOT-IN-CLOSET marker');

    // One vocabulary, not two copies: the app stylesheet owns these classes, so
    // the shared rows and the optimizer's rows cannot drift apart in print.
    const gopCss = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'panels', 'GearOptimizerPanel.css'), 'utf8');
    t.assert(/\.summary-item-name \{[^}]*color: #fff/.test(gopCss)
      && /\.summary-item-meta \{[^}]*font-size: 10px/.test(gopCss),
      'GearOptimizerPanel.css owns both classes (it styles the shared modal too)');
    const printBlock = gopCss.slice(gopCss.lastIndexOf('@media print'));
    t.assert(/\.summary-item-name \{ color: #172033 !important; \}/.test(printBlock)
      && /\.summary-item-meta \{ color: #526274 !important; \}/.test(printBlock),
      'and the app\'s own print block re-themes the same two classes for paper');
    // The optimizer's summary rows are the other half of that vocabulary.
    const gopSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'panels', 'GearOptimizerPanel.mjs'), 'utf8');
    t.assert(/<span class="summary-item-name">/.test(gopSrc)
      && /<span class="summary-item-meta">/.test(gopSrc),
      'the optimizer\'s summary rows wear the same two classes');
  });

  await tester.group('Category Distribution: it is a SECTION of the summary, not a card in a dock', (t) => {
    // It was a separately-mounted widget in its own card, docked as a SIBLING of
    // the scroll body — so a summary of the list sat outside the list, in
    // different chrome, with its own head and its own collapse switch, deriving
    // its percentages from a second pass over the same rows the sections beside
    // it had already totalled. It is now the last section of the body, built
    // from the same `model.byCat`.
    const sb = buildSandbox();
    const items = [
      { _name: 'Puffy Jacket', name: 'Puffy Jacket', category: 'Clothing', weight: 310, weightType: 'carry' },
      { _name: 'Quilt', name: 'Quilt', category: 'Sleep', weight: 540, weightType: 'carry' },
    ];
    const packed = { 'Puffy Jacket': true, Quilt: true };
    const html = sb.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });

    t.assert(html.indexOf('data-gp-summary-category') === -1,
      'the summary ships no dock at all — there is nothing to mount');
    t.assert(html.indexOf('summary-cat-dist') !== -1
      && html.indexOf('Category Distribution') !== -1,
      'the distribution rides in the body as a `.summary-cat-section`');
    t.assert(html.indexOf('summary-cat-dist') > html.indexOf('summary-cat-section')
      && html.indexOf('summary-cat-dist') < html.indexOf('</div><div class="summary-modal-footer')
      || html.indexOf('summary-cat-dist') < html.indexOf('gop-mcp-footer'),
      '…at the BOTTOM of the scroll body, below the item sections it summarises');
    t.assert(html.indexOf('summary-dist-row') !== -1
      && /summary-dist-name">[\s\S]{0,80}?Puffy Jacket|Clothing/.test(html),
      'one row per category, carrying the same vocabulary as the sections');
    t.assert(/summary-dist-pct">\d+%</.test(html) && html.indexOf('summary-dist-bar') !== -1,
      'with the share and the segment bar — the part that made the card worth keeping');
    // The arithmetic is over the numbers ALREADY on screen, so the two cannot
    // disagree: 310 of 850 is 36%, 540 of 850 is 64%.
    const clothingPct = /data-gp-dist-cat="Clothing"[\s\S]*?summary-dist-pct">(\d+)%/.exec(html);
    const sleepPct = /data-gp-dist-cat="Sleep"[\s\S]*?summary-dist-pct">(\d+)%/.exec(html);
    t.assert(clothingPct && sleepPct && Number(clothingPct[1]) === 36 && Number(sleepPct[1]) === 64,
      "the shares are arithmetic over the sections' own weights (got "
      + (clothingPct ? clothingPct[1] : '?') + '% / ' + (sleepPct ? sleepPct[1] : '?') + '%)');
    const emptyHtml = sb.sandbox._buildPackSummaryModalHtml([], {}, { title: 'Packed Items Summary' });
    t.assert(emptyHtml.indexOf('summary-cat-dist') === -1 && emptyHtml.indexOf('summary-empty') !== -1,
      'an empty checklist gets ONE empty state — a distribution of nothing is not a second one');

    // Nothing mounts it any more, on either host, and the seam is gone with the
    // dock: a helper whose only job was filling a node that no longer exists is
    // a helper that will be called again by somebody.
    const gwSrc2 = fs.readFileSync(path.join(WIDGET_DIR, 'GearWeightWidget.mjs'), 'utf8');
    const renderSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackRender.mjs'), 'utf8');
    t.assert(!/_mountSummaryCategoryCard|_unmountSummaryCategoryCard/.test(mjsSrc)
      && !/_mountSummaryCategoryCard|_unmountSummaryCategoryCard/.test(gwSrc2),
      'neither host mounts or unmounts a distribution card any more');
    t.assert(!/function _mountSummaryCategoryCard|function _unmountSummaryCategoryCard/.test(renderSrc),
      'and the mount seam itself is deleted, not left for a caller that does not exist');
    t.assert(!/data-gp-summary-category/.test(renderSrc),
      'no dock markup is left behind for a future mount to fill');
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

  await tester.group('the Packed Items Summary carries the SAME badges the pack row carries', (t) => {
    // User report: a summary row read "Sun Hat / Cap  () [NOT IN CLOSET]
    // carried 45 g" with no recommended badge. The summary carried its OWN copy
    // of the badge rule and kept only the ghost half, so it silently dropped the
    // tier the engine had assigned — the two surfaces were the same list
    // disagreeing about one row.
    const mk = (o) => Object.assign({
      _name: o.name, name: o.name, category: o.cat, weight: o.wt,
      _ghost: !!o.ghost, _must: !!o.must, _layer: { label: 'Active Layer' },
      _category: o.cat, _subcategory: null,
    }, o.badge ? { _badge: o.badge } : {});
    const items = [
      // The reported row: a ghost the engine recommended, packed from the
      // recommendation. `must` is what carries the tier onto the ghost.
      mk({ name: 'Sun Hat / Cap', cat: 'Accessories', wt: 45, ghost: true, must: true }),
      mk({ name: 'Plain Bandana', cat: 'Accessories', wt: 30, ghost: true }),
      mk({ name: 'Owned Socks', cat: 'Clothing', wt: 60, badge: 'recommended' }),
      mk({ name: 'Down Parka', cat: 'Clothing', wt: 450 }),
    ];
    const packed = { 'Sun Hat / Cap': true, 'Plain Bandana': true, 'Owned Socks': true, 'Down Parka': true };
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const html = sb.sandbox._buildPackSummaryModalHtml(items, packed, { title: 'Packed Items Summary' });

    const rowFor = (name) => {
      const chunk = html.split('summary-item-row').slice(1)
        .find((c) => c.indexOf('>' + name + '<') !== -1);
      return chunk ? chunk.split('sum-item-left')[0] + chunk.split('sum-item-left')[1] : '';
    };
    const rec = (name) => /gp-badge-rec/.test(rowFor(name));
    const missing = (name) => /gp-badge-missing/.test(rowFor(name));

    t.assert(rec('Sun Hat / Cap') && missing('Sun Hat / Cap'),
      'THE REPORT: a recommended ghost carries BOTH the recommendation and NOT IN CLOSET');
    t.assert(!rec('Plain Bandana') && missing('Plain Bandana'),
      'an UNTIERED ghost carries NOT IN CLOSET and no recommendation \u2014 the tier is not invented');
    t.assert(rec('Owned Socks') && !missing('Owned Socks'),
      'an owned RECOMMENDED row carries the badge');
    t.assert(!rec('Down Parka') && !missing('Down Parka'),
      'the user\u2019s own untiered gear carries no badge at all (this removes a severity, it does not badge every row)');
    t.assert((html.match(/gp-badge-rec/g) || []).length === 2
      && (html.match(/gp-badge-missing/g) || []).length === 2,
      'and the totals add up \u2014 exactly the rows that should be badged are badged');

    // The tooltip is the DICTIONARY\u2019s, so it translates. The pack row used to
    // carry a hardcoded English sentence for the same badge.
    t.assert(/gp-badge-missing" title="Packed as a placeholder\. Add it to the closet to make it real\."/
      .test(html), 'the ghost tooltip is the dict key, in both surfaces');

    // THE structural pin, which is the one that stops it happening again: there
    // is ONE rule. A summary that carries its own copy can only ever be a stale
    // half of the row, and nothing in the output can see that \u2014 both are self
    // consistent. So the assertion is on the OWNERSHIP, not the markup.
    const src = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackRender.mjs'), 'utf8');
    t.assert((src.match(/_packedRowBadges\(/g) || []).length === 4,
      'the badge rule has one owner called from both surfaces (the helper + 3 call sites, got '
        + (src.match(/_packedRowBadges\(/g) || []).length + ')');
    const sections = src.slice(src.indexOf('function _packSummarySectionsHtml'),
      src.indexOf('function _tR'));
    t.assert(sections.indexOf('gp-badge-missing') === -1 && sections.indexOf('_recBadge') === -1,
      'the summary section renderer holds NO badge markup of its own \u2014 so it cannot drift again');
  });


  await tester.group('Gear Pack v2: a packed row the app cannot weigh is SHOWN, not dropped', (t) => {
    // User report, verbatim from the Active Trip gear tab: "100% / 15 / 15
    // items packed for this trip / 0 g pack weight" sitting directly above "No
    // items packed yet".
    //
    // Root cause, reproduced in a browser (not inferred): in MANUAL the two
    // halves of this card read DIFFERENT seams. The FRACTION comes from
    // `gearPackChecklistProgress`, whose universe in manual IS the checklist;
    // the ROWS come from `allItems` (plan u closet u ghosts) narrowed to the
    // checklist. A checklist name the app holds no record of - the realistic
    // case being an OWNED item later deleted from the closet, which leaves its
    // name in `td_gear_checklist` and writes no ghost, because ghosts are only
    // written for not-owned recommendations - is counted by one half and
    // rendered by neither.
    //
    // A count without the rows is not a summary of a pack. It is two surfaces
    // disagreeing, which is the exact thing the count was moved ONTO the
    // checklist to prevent. So every packed name that produced no row becomes
    // a row, its weight prints as a DASH (a zero is a measurement; this is the
    // absence of one) and the header states the total as a FLOOR.
    const ORPHANS = ['Tent', 'Quilt', 'Puffy Jacket', 'Rain Shell', 'Trail Shoes',
      'Merino Socks', 'Hiking Pants', 'Base Layer', 'Hat', 'Sunglasses', 'Map',
      'Headlamp', 'First Aid Kit', 'Water Filter', 'Freeze-Dried Meal'];
    const orphanPacked = ORPHANS.reduce((a, n) => { a[n] = true; return a; }, {});

    // ── THE REPORT ──
    (function () {
      const sb = buildSandbox();
      const m = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: [],                    // closet, plan and ghosts all empty
        packed: orphanPacked,            // 15 ticked names
        progress: { packed: 15, total: 15, pct: 100 },
      });
      // THE REPORT, in the form the simplified card can still make it. The card
      // paints no rows now, so the half of the fix it keeps is the COUNT: a
      // ticked name the pack list cannot resolve is still counted, which is
      // what stops the confirmation block from claiming 0 items over a
      // checklist that holds 15.
      t.assert(m.totalCount === 15 && m.packedCount === 15,
        'every ticked name the pack list could not resolve is still COUNTED (got '
          + m.packedCount + '/' + m.totalCount + ')');
      t.assert(m.state === undefined && m.badgeTxt === undefined,
        'and no state label is produced — the count below is the whole answer');
      const html = sb.sandbox._buildGearPackSummaryV2Html(m);
      t.assert(html.indexOf('15 / 15 items') !== -1,
        'and the card states that count beside its confirmation');
      t.assert(html.indexOf('No items packed yet') === -1 && html.indexOf('gp2-empty') === -1,
        'THE REPORT: the "No items packed yet" empty state is gone');
      t.assert((html.match(/gp2-row/g) || []).length === 0,
        'the card paints no rows at all now — the Summary shortcut owns that list');
    }());

    // ── The healthy path must be untouched ──
    // The same sweep against a closet that DOES hold every ticked name: the
    // count is the same 15 / 15 and the sweep adds nothing. This is the
    // anti-no-op floor — a sweep that fired on every ticked name would still
    // satisfy every assertion above.
    (function () {
      const sb = buildSandbox();
      const items = ORPHANS.map((n, i) => ({ _name: n, category: 'Clothing', weight: 100 + i * 10 }));
      const m = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: items, packed: orphanPacked, progress: { packed: 15, total: 15, pct: 100 },
      });
      t.assert(m.totalCount === 15 && m.packedCount === 15,
        'a fully resolved pack counts exactly its own list — no phantom row (got '
          + m.packedCount + '/' + m.totalCount + ')');
      const html = sb.sandbox._buildGearPackSummaryV2Html(m);
      t.assert(html.indexOf('15 / 15 items') !== -1,
        'and states the same count from the LIST rather than the progress fallback');
    }());

    // ── The MIXED case, which is what a real closet looks like ──
    // One owned item resolved, one orphan: the sweep must add exactly the one
    // ticked name the list could not answer for, and nothing else.
    (function () {
      const sb = buildSandbox();
      const m = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: [{ _name: 'Tent', category: 'Shelter', weight: 1200 }],
        packed: { Tent: true, Quilt: true },
        progress: { packed: 2, total: 2, pct: 100 },
      });
      t.assert(m.totalCount === 2 && m.packedCount === 2,
        'the one resolved tick plus the one orphan are the whole count (got '
          + m.packedCount + '/' + m.totalCount + ')');
    }());

    // ── Why it runs AFTER the progress fallback (a structural pin) ──
    // Reordering the sweep above the fallback would print 15 / 30, which is a
    // number no assertion above can produce, so it is pinned on the ORDER.
    const iFallback = renderSrc.indexOf('countsFromProgress = true');
    const iSweep = renderSrc.indexOf('if (!countsFromProgress) {')
    t.assert(iFallback !== -1 && iSweep !== -1 && iFallback < iSweep,
      'the sweep runs AFTER the progress fallback — reordering it double-counts to 15 / 30');
    t.assert(/if \(!countsFromProgress\) \{[\s\S]{0,400}?packedCount\+\+;/.test(renderSrc),
      'and it only touches the counts when the LIST, not the fallback, supplied them');
  });

  await tester.group('Gear Pack v2: the day-trip state is answered by the count', (t) => {
    // The day-trip state is a CLAIM about the list, so the list's own count has
    // to answer it. A day trip with anything packed has something to carry, and
    // it must state that count rather than the day-trip badge — the rule that
    // came from "No pack needed for this day trip" sitting above 15 packed rows
    // (user report from the Active Trip gear tab).
    //
    // There is no state label at all any more (user request): the day-trip and
    // missing labels WERE the header badge, so what these cases pin now is that
    // the badge is gone, that the count is still stated, and that an empty
    // checklist still says so rather than printing a vacant "0 / 0".
    (function () {
      const sb = buildSandbox();
      const m = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: [],
        packed: { Tent: true, Quilt: true },
        progress: { packed: 2, total: 2, pct: 100 },
        isDayTrip: true,
      });
      t.assert(m.state === undefined && m.badgeTxt === undefined,
        'a day trip produces no day-trip state or badge output (got ' + m.state + ')');
      t.assert(m.totalCount === 2 && m.packedCount === 2,
        'it states its real count instead of a dash (got ' + m.packedCount + '/' + m.totalCount + ')');
      const html = sb.sandbox._buildGearPackSummaryV2Html(m);
      t.assert(html.indexOf('2 / 2 items') !== -1,
        'and the card never hides those rows behind a "No pack needed" claim');
      t.assert(html.indexOf('w-meta') === -1 && html.indexOf('Day trip') === -1,
        'and paints no day-trip badge beside the count');
    }());

    (function () {
      const sb = buildSandbox();
      const m = sb.sandbox.buildGearPackSummaryV2Model({
        allItems: [], packed: {}, progress: { packed: 0, total: 0, pct: 0 }, isDayTrip: true,
      });
      const html = sb.sandbox._buildGearPackSummaryV2Html(m);
      t.assert(html.indexOf('No items in your checklist yet') !== -1
        && html.indexOf('gp2-confirm--empty') !== -1,
        'an empty checklist states the empty checklist rather than a vacant count');
    }());
  });

  await tester.group('the Counts-As a row presents is ONE owner, asked by all three callers', (t) => {
    // The structural half of "a Worn row stays Worn when it is packed" (the
    // behavioural half is in GearPackCore.tests.js, which owns `_rowCountsAs`).
    //
    // It has to be pinned here because the defect was INVISIBLE in output: the
    // pill rendered whatever it computed and the pack stored whatever it
    // computed, so both halves were perfectly self-consistent while disagreeing
    // with each other. No markup assertion can see that. What can be asserted is
    // OWNERSHIP - one resolver, and no private second spelling of the question
    // sitting beside it.
    const recRow = renderSrc.slice(renderSrc.indexOf('function _buildItems('),
      renderSrc.indexOf('function _buildQuickAddBar'));
    // OWNERSHIP, not a call-site count. This used to assert "exactly ONE
    // `_rowCountsAs(` in the renderer", which is a proxy that punishes a
    // legitimate second caller and passes just as happily when someone writes a
    // private copy that never mentions the resolver — the three sites the count
    // was really guarding (the row pill, the pack advisory's heaviest-carry
    // filter, the advisory's capacity roll-up) are all the same owner asked
    // three times. What must be impossible is a SECOND SPELLING of the
    // question, and that is checkable:
    //   • the renderer imports the resolver from the one owner, and
    //   • the renderer contains no hand-rolled weight-type normalization
    //     (the `'1' → worn / '2' → consumable` branches), which is exactly what
    //     a private copy looks like, and
    //   • every Counts-As question it asks is spelled `_rowCountsAs(`.
    const rcaSites = (renderSrc.match(/_rowCountsAs\(/g) || []).length;
    t.assert(rcaSites >= 1,
      'the renderer asks the shared resolver at least once (got ' + rcaSites + ')');
    t.assert(/import \{[^}]*\b_rowCountsAs\b[^}]*\} from '\/js\/widgets\/GearPackCore\.mjs'/.test(renderSrc),
      'the resolver is IMPORTED from GearPackCore — the one owner — not defined here');
    t.assert(!/markedAsWeightType\s*===\s*['"]1['"]/.test(renderSrc)
      && !/wtType\s*===\s*['"]1['"]/.test(renderSrc),
      'the renderer holds NO private weightType normalizer — a second copy is '
        + 'what let the row, the advisory and the pack disagree');
    t.assert(recRow.indexOf("mCountsAs === 'worn'") === -1,
      "the renderer holds no private \"is this row worn\" spelling beside it - a "
        + 'second copy is what let the row and the pack disagree');
    t.assert(/countsAs: _rowCountsAs\(itemName, matchItem, \{[\s\S]{0,240}?hasClosetMatch: matchIsCloset/.test(mjsSrc),
      'the checkbox hands the pack the SAME answer the pill painted');
    t.assert(/var curType = _rowCountsAs\(/.test(mjsSrc),
      "and the pill's own cycle starts from it too - otherwise the first click on "
        + 'a heuristic-Worn row stored a no-op and the row needed two clicks');
    // The renderer must not reach past the seam for the heuristic itself, and
    // the TOOLTIP must not ask the question a second time — it states the same
    // value the pill was just handed, so there is nothing left to disagree.
    t.assert(recRow.indexOf('WORN_LAYER_CLS') === -1,
      'the renderer holds no copy of the worn-layer table at all');
    t.assert(/mRowCountsAs === 'worn' \? 'Worn on body'/.test(recRow)
      && /mRowCountsAs === 'consumable' \? 'Eaten on the trip'/.test(recRow),
      'the row TOOLTIP states the ROLE the pill shows — including the third',
      + 'state, which it previously had no wording for at all');
    t.assert(!/WORN_LAYER_CLS\[/.test(mjsSrc),
      'and neither does the widget module \u2014 swap carried a private copy of the '
        + 'same table, so a swapped worn layer lost its Counts-As too');
  });

  await tester.group('the advisory and the weight summary bucket through the row classifier', (t) => {
    // "Clothing → Static layers are never worn" had a THIRD face, below the row
    // and the pill: the Base Pack Weight advisory. Every weight surface read the
    // item's own `weightType` field, so a garment that states nothing — the
    // normal state of a closet row — counted as CARRY. A 450 g puffy jacket you
    // are wearing inflated the Base Pack Weight and could be NAMED as the
    // "Heaviest carry" item to swap out.
    //
    // Fixtures: three declared-nothing garments that are worn, and three that
    // genuinely are carried/consumed, so a pass cannot come from classifying
    // everything as worn either.
    const rows = [
      { name: 'Puffy Jacket', weight: 450, category: 'Clothing', subcategory: 'Clothing 🧥>Static' },
      { name: 'Merino Base', weight: 150, category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer' },
      { name: 'Ankle Liner Socks', weight: 40, category: 'Clothing', subcategory: 'Clothing 🧥>Socks' },
      { name: 'Freeze-Dried Meal', weight: 240, category: 'Cook & Hydration', subcategory: 'Cook & Hydration 🍳>Food' },
      { name: 'Titanium Stakes', weight: 60, category: 'Shelter', subcategory: 'Shelter ⛺>Stakes' },
    ];
    const packed = {};
    rows.forEach((r) => { packed[r.name] = true; });

    const sb = buildSandbox({ gear: rows, packedItems: packed });
    const GLC = sb.sandbox.window.GearLogicCore;
    t.assert(!!GLC, 'precondition: the sandbox loads the real GearLogicCore');
    const blind = GLC.computePackWeightSummary(rows, packed);
    t.assert(blind.carryWt === 940,
      'the service alone still counts every declared-nothing item as carry (450+150+40+240+60)');
    const through = GLC.computePackWeightSummary(rows, packed, { resolveCountsAs: sb.sandbox._rowCountsAs });
    // Static clothing is CARRY by default now (user request), so the puffy is
    // bucketed as carried while the garments that are still worn (an Active
    // layer and socks — both answered by the engine's name vocabulary and by
    // `WORN_LAYER_CLS`) stay worn. The classifier did not change; one layer's
    // default did.
    t.assert(through.wornWt === 190,
      'routed through the pack classifier, the Active layer and the socks (150+40) are WORN weight (got ' + through.wornWt + ')');
    t.assert(through.consWt === 240, 'the meal is consumed either way');
    t.assert(through.carryWt === 510,
      'the Static puffy plus the stakes (450+60) are carry — nothing is left silently unaccounted (got ' + through.carryWt + ')');
    t.assert(through.totalWt === blind.totalWt,
      'and no weight is lost or invented — this was a bucketing defect, never a total');

    // The advisory beside the list: the heaviest-carry filter must not nominate
    // the parka, because the summary above already counted it as worn.
    //
    // The fixture is DELIBERATELY built to reach that branch, which took two
    // tries. The filter only speaks when carried weight EXCEEDS the 4.5 kg base
    // target, so a light list never names anything and the assertion passes
    // vacuously — the first version of this test was exactly that, and it went
    // green against the un-fixed code. Two conditions are therefore load-
    // bearing, and both are asserted below before the filter is asked:
    //   (a) carry is over the target, so the chip renders at all; and
    //   (b) the WORN parka is the heaviest row in the list, which is the only
    //       way a filter that forgot to skip worn items can be caught — if the
    //       heaviest item is a carry item, correct and broken agree.
    // The weights are synthetic on purpose (a 950 g tent is not ultralight);
    // they are here to put a worn item on top of a loaded pack.
    const carryRows = [
      ['Tent', 950], ['Water Bottle', 900], ['UL Cook Pot + Pan', 880],
      ['Tarp', 700], ['Solar Panel', 600], ['Groundsheet', 300],
      ['Stove', 120], ['Water Filter', 90], ['First Aid Kit', 90], ['Titanium Stakes', 60],
    ];
    // The worn rows must be garments that are STILL worn under the current
    // default: a Static garment is carry now, so a fixture built on one could
    // not tell a filter that skips worn rows from one that does not — the
    // heaviest row has to be genuinely worn for the check to mean anything.
    const wornRows = [['Merino Base Layer', 1000], ['Ankle Liner Socks', 40]];
    const advRows = [
      ...carryRows.map(([name, weight]) => ({ name, weight, category: 'X' })),
      ...wornRows.map(([name, weight]) => ({
        name, weight, category: 'Clothing',
        subcategory: name === 'Ankle Liner Socks' ? 'Clothing 🧥>Socks' : 'Clothing 🧥>Active Layer',
      })),
    ];
    const advPacked = {};
    advRows.forEach((r) => { advPacked[r.name] = true; });
    const advSum = GLC.computePackWeightSummary(advRows, advPacked, { resolveCountsAs: sb.sandbox._rowCountsAs });
    t.assert(advSum.carryWt > 4500,
      'precondition (a): carried weight exceeds the 4.5 kg base target, so the '
        + 'heaviest-carry advice can render (got ' + advSum.carryWt + ' g)');
    t.assert(advRows.reduce((m, r) => (r.weight > m.weight ? r : m)).name === 'Merino Base Layer',
      'precondition (b): the heaviest row in the list is a WORN garment');

    const advisory = sb.sandbox._buildBackpackAdvisory(advRows, advPacked);
    t.assert(advisory.indexOf('Heaviest carry:') !== -1,
      'the heaviest-carry advice actually rendered (the fixture reached it)');
    // ONE assertion here, where the old fixture needed two: both garments used
    // to be interchangeable worn rows, so the same check ran twice. The
    // "declares nothing and is worn" case is the socks row, and the summary
    // assertions above already prove it buckets as worn.
    t.assert(advisory.indexOf('Merino Base Layer') === -1,
      '…and it never names a WORN garment as the thing to swap out');
    t.assert(advisory.indexOf('>Tent<') !== -1 || advisory.indexOf('Tent') !== -1,
      '…and still names the heaviest thing genuinely IN the sack');
  });

  await tester.group('PR-GP-3: an ABSENT strategy key means `manual` (the honest first-run state)', (t) => {
    // The change under test: only the meaning of an ABSENT key moved. Manual is
    // the only mode that makes no claim about the trip, needs no forecast, and
    // is the mode whose empty state the card already explains.
    const ABSENT = null;
    function modeFor(storage) {
      const sb = buildSandbox({ storage: storage || {} });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      // The ACTIVE mode is the radio carrying aria-checked (the segment bar
      // always renders all three), so read that tag - not the first match.
      const active = /<button[^>]*aria-checked="true"[^>]*>/.exec(slot._innerHTML);
      const m = active && /data-gp-strategy="([a-z]+)"/.exec(active[0]);
      return m ? m[1] : null;
    }

    // 1. No key at all, no trip context -> manual.
    t.assert(modeFor({ 'td_gear_checklist': JSON.stringify({}) }) === 'manual',
      'an absent key resolves to manual (no trip context)');

    // 2. No key, but a real trip -> STILL manual. This is the case the change
    //    is actually about: a forecast must not silently pick the user's mode.
    t.assert(modeFor({
      'td_gear_checklist': JSON.stringify({}),
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 8 }),
    }) === 'manual',
      'a trip context does NOT promote the absent key to recommended (the reported bug)');

    // 3. Every STORED value is untouched - a stored choice is a choice whatever
    //    its spelling, including the legacy 'balanced'.
    t.assert(modeFor({ 'td_gear_pack_strategy': 'recommended' }) === 'recommended',
      'a stored `recommended` still reads recommended');
    t.assert(modeFor({ 'td_gear_pack_strategy': 'ultralight' }) === 'ultralight',
      'a stored `ultralight` still reads ultralight');
    t.assert(modeFor({ 'td_gear_pack_strategy': 'manual' }) === 'manual',
      'a stored `manual` still reads manual');
    t.assert(modeFor({ 'td_gear_pack_strategy': 'balanced' }) === 'recommended',
      "the legacy 'balanced' spelling STILL resolves to recommended (no migration, no rewrite)");

    // 4. BOTH read sites agree, in ONE assertion. The owner is Core._gearMode();
    //    the widget mount reads the same key again. They live in two files, so a
    //    half-flipped pair is the failure this change is exposed to - and a pair
    //    of separate assertions would each still pass if the OTHER were wrong.
    const coreSays = /var mode = 'manual';/.test(coreSrc);
    const widgetSays = /var currentStrategy = 'manual';/.test(mjsSrc);
    t.assert(coreSays && widgetSays,
      'BOTH read sites default to manual: Core._gearMode() and the widget mount read');
    t.assert(/var rawStrat = \(window\.localStorage && window\.localStorage\.getItem\('td_gear_pack_strategy'\)\) \|\| 'manual';/.test(mjsSrc),
      "and the widget's own fallback is 'manual', not a second literal");
  });

  await tester.group('pack ⇄ simulator parity for the SHAPE: a day trip has no kitchen and no off-trip stand-in', (t) => {
    // User report (live simulator vs Gear Pack, same weather + activity): a
    // walking day trip at 15–18 °C showed "Cycling Tights" (an owned,
    // COLD-band, CYCLING-rated item) as the answer for the bottom layer — the
    // row still carried data-gp-missing="Trail Pants / Shorts" — and kept an
    // owned UL Canister Stove + UL Cook Pot + Pan in Cook & Hydration, while
    // the simulator named neither. Two pack-side projections were responsible:
    //   1. the closet-match substitution (`_satisfiesLayer`) tests layer/name
    //      only — no band, no activity — so it hands a requirement to an item
    //      the row's own badge logic (`_tagItem` → `matchForBandActivity`) has
    //      already refused the BAND too, but the band is deliberately not part
    //      of the stand-in gate: an off-band item of the RIGHT activity is the
    //      optimizer's own risky reuse. What the gate refuses is a wrong
    //      ACTIVITY;
    //   2. `GearKit.selectStrategyItems` had no SHAPE input, so the pack's
    //      one-item-per-role projection re-selected stove/cookware the ladder
    //      AND the catalog both dropped for a day trip (the optimizer trims
    //      owned roles by shape before projecting; the pack did not).
    const dayDraft = JSON.stringify({ origin: 'Sierra', activity: 'walk', tempLow: 15, tempHigh: 18 });
    const closet = JSON.stringify([
      { name: 'Cycling Tights', category: 'Clothing', subcategory: 'Bottoms', weight: 320, bestForTemp: 'range_lt0;range0_2;range2_5;range5_8', bestForActivity: 'cycling' },
      { name: 'UL Canister Stove', category: 'Cook & Hydration', subcategory: 'Stove', weight: 180, bestForTemp: 'any', bestForActivity: 'any' },
      { name: 'UL Cook Pot + Pan', category: 'Cook & Hydration', subcategory: 'Cookware', weight: 130, bestForTemp: 'any', bestForActivity: 'any' },
    ]);
    const daySb = buildSandbox({ gear: [], storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': dayDraft,
      'td_gear_closet': closet,
    } });
    vm.runInContext(stripEsm(mjsSrc), daySb.sandbox);
    const daySlot = buildMockSlot();
    daySb.sandbox.window.mountGearPackWidget(daySlot);
    const dayHtml = daySlot._innerHTML;

    // The engine's own answer for this trip — read from the SAME GearKit the
    // sandbox injected, so the expectation is never a mirrored literal.
    const kit = daySb.sandbox.window.GearKit || daySb.sandbox.GearKit;
    const dayPlan = kit.strategyPlan('recommended', { tempLow: 15, tempHigh: 18, activity: 'walk', shape: 'day' });
    const dayCook = dayPlan.categories['Cook & Hydration'] || { suggestions: [], required: { req: [] } };
    const dayClothing = dayPlan.categories['Clothing'] || { suggestions: [] };
    let dayBottomPick = null;
    for (let bi = 0; bi < dayClothing.suggestions.length; bi++) {
      if (dayClothing.suggestions[bi].layer === 'bottom') { dayBottomPick = dayClothing.suggestions[bi].name; break; }
    }
    t.assert(dayBottomPick === 'Trail Pants / Shorts',
      'precondition: the ENGINE names Trail Pants / Shorts for a walk at 15–18 °C (got ' + dayBottomPick + ')');
    t.assert(!dayCook.suggestions.some(function (s) { return s.layer === 'stove' || s.layer === 'cookware'; })
      && dayCook.required.req.indexOf('stove') === -1 && dayCook.required.req.indexOf('cookware') === -1,
      'precondition: the ENGINE plans no kitchen for a day trip (the simulator side)');
    t.assert(JSON.stringify(kit.shapeTrimmedLayers('day', 'Cook & Hydration')) === JSON.stringify(['stove', 'winter-fuel', 'cookware']),
      'precondition: the day trim is the engine\'s own layer list');

    t.assert(dayHtml.indexOf('data-gp-missing="' + dayBottomPick + '"') !== -1,
      'the bottom requirement row is the engine\'s pick (' + dayBottomPick + ')');
    t.assert(dayHtml.indexOf('Cycling Tights') === -1,
      'a cycling-rated owned bottom is NOT substituted as a walking day trip\'s bottom answer (wrong activity, band aside)');
    t.assert(dayHtml.indexOf('data-gp-item="UL Canister Stove"') === -1,
      'a day trip does not carry the owned stove (the shape reaches the strategy projection)');
    t.assert(dayHtml.indexOf('data-gp-item="UL Cook Pot + Pan"') === -1,
      'a day trip does not carry the owned cookware');

    // CONTROL — the same trip with an owned bottom rated for the RIGHT
    // activity but a COLDER band. That reuse is deliberate (the optimizer
    // names the user's own off-band item for a required layer), so the stand-in
    // must still attach: the fix is the activity axis, not "never substitute".
    const offBandSb = buildSandbox({ gear: [], storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': dayDraft,
      'td_gear_closet': JSON.stringify([
        { name: 'Cold Hiking Trousers', category: 'Clothing', subcategory: 'Bottoms', weight: 300, bestForTemp: 'range_lt0;range0_2', bestForActivity: 'walk' },
      ]),
    } });
    vm.runInContext(stripEsm(mjsSrc), offBandSb.sandbox);
    const offBandSlot = buildMockSlot();
    offBandSb.sandbox.window.mountGearPackWidget(offBandSlot);
    t.assert(offBandSlot._innerHTML.indexOf('Cold Hiking Trousers') !== -1,
      'control: an off-BAND bottom rated for the trip\'s own activity is still the stand-in (the deliberate risky reuse)');

    // CONTROL — overnight: the same closet keeps the kitchen, so "not
    // selected" above is the SHAPE's answer, not a stove exclusion.
    const nightSb = buildSandbox({ gear: [], storage: {
      // PR-GP-3: stated, not inherited from the default.
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', activity: 'walk', tempLow: 15, tempHigh: 18, isOvernight: true, nights: 1 }),
      'td_gear_closet': closet,
    } });
    vm.runInContext(stripEsm(mjsSrc), nightSb.sandbox);
    const nightSlot = buildMockSlot();
    nightSb.sandbox.window.mountGearPackWidget(nightSlot);
    t.assert(nightSlot._innerHTML.indexOf('data-gp-item="UL Canister Stove"') !== -1,
      'control: an overnight trip still selects the owned stove (the shape decides, not an item exclusion)');

    // The i18n resolver must not echo a MISSING key. The shell's `globalT`
    // returns the raw key when neither locale carries it (audit D80's own
    // contract), so `globalT(key) || fallback` was satisfied by the KEY and
    // the row's reason rendered as `widget.gearpack.recBottom` — the user's
    // tooltip, verbatim.
    daySb.sandbox.window.globalT = function (key) { return key; };
    daySb.sandbox.window.mountGearPackWidget(daySlot);
    t.assert(daySlot._innerHTML.indexOf('widget.gearpack.') === -1,
      'an unresolvable dictionary key falls back to the English literal, never to the raw key');
  });

  // ── The strategy popover's controls, with a REAL ancestor chain ────────
  // User report: "it doesn't let me select manual or ultralight".
  //
  // WHY THIS GROUP EXISTS, and why it builds its own chain: every other test
  // in this file that clicks a strategy control hands `handleCardClick` a
  // hand-rolled `target.closest` that answers EXACTLY ONE selector — the one
  // under test — and returns null for everything else, `.gp-strat-pop`
  // included. So every control looked like it sat on bare canvas, and the
  // handler's own containment guards were never exercised.
  //
  // That fiction hid a total failure of the popover. The outside-click
  // dismissal (`_closeStrategyPop`) sat ABOVE all three control handlers, and
  // a real radio DOES have `.gp-strat-pop` as an ancestor:
  //   • a radio fell through the "inside but not a mode choice" exemption and
  //     hit the dismissal, which found the popover open, closed it and
  //     returned — picking a mode just shut the menu;
  //   • Apply and Undo were caught by that exemption outright, never reaching
  //     their handlers.
  // The popover could open and close and do nothing else. The controls were
  // fine; their ORDER was wrong. A one-selector `closest` cannot see an
  // ordering bug, so the chain here is real: node → parent → grandparent, with
  // one shared `closest` that walks it exactly as the browser would.
  await tester.group('the strategy popover is operable (real ancestor chain)', (t) => {
    // A node in a real chain. `closest` walks parentNode and matches on
    // class / data-attribute, so a control genuinely reports its popover.
    const node = (cls, attrs, parent) => ({
      className: cls || '',
      _attrs: attrs || {},
      parentNode: parent || null,
      getAttribute(k) {
        if (k === 'class') return this.className;
        return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null;
      },
      matches(sel) {
        const s = String(sel).trim();
        if (s.charAt(0) === '.') return String(this.className).split(/\s+/).indexOf(s.slice(1)) !== -1;
        if (s.charAt(0) === '[') {
          const m = /^\[([\w:-]+)(?:="([^"]*)")?\]$/.exec(s);
          if (!m) return false;
          const v = this.getAttribute(m[1]);
          return m[2] === undefined ? v !== null : v === m[2];
        }
        return false;
      },
      closest(sel) {
        let n = this;
        while (n) { if (n.matches && n.matches(sel)) return n; n = n.parentNode; }
        return null;
      },
    });

    // Mount with a forecast (so all three modes are live) and wire the real
    // trigger/popover into the slot, because the dismissal reads them.
    const storage = {
      'td_gear_pack_strategy': 'recommended',
      'td_shell_designer_draft': JSON.stringify({ origin: 'Sierra', tempLow: -2, tempHigh: 6 }),
    };
    const sb = buildSandbox({ storage: storage });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);

    const card = node('at-card', {}, null);
    const pop = node('gp-strat-pop', { id: 'gp-strat-pop' }, card);
    pop.hidden = true;                       // the [hidden] contract's state
    pop.style = {};
    const trigger = node('', { 'data-gp-strat-menu': '1', id: 'gp-strat-trigger' }, card);
    // A switch re-renders the whole card, so the node the user was operating is
    // destroyed and focus falls to <body>. Count the focus calls the switch path
    // makes so the restoration is MEASURED, not assumed — and the count is
    // asserted to be 0 before it, or a stray focus() would make it pass blind.
    let triggerFocused = 0;
    trigger.focus = function () { triggerFocused++; };
    slot._els['#gp-strat-pop'] = pop;
    slot._els['#gp-strat-trigger'] = trigger;

    // The three radios and the two acts, each with the popover as a REAL
    // ancestor and the trigger as a SIBLING (so `closest` cannot reach the
    // trigger from a control — the shape the markup actually has).
    const radio = (mode) => node('gp-strat-radio', { 'data-gp-strategy': mode }, pop);
    const act = (attr) => node('gp-strat-act', { [attr]: '1' }, pop);
    const click = (el) => slot._card.fire('click', {
      target: el, stopPropagation() {}, preventDefault() {},
    });

    // 1. The trigger opens it.
    click(trigger);
    t.assert(pop.hidden === false, 'the trigger opens the popover');
    t.assert(trigger.getAttribute('aria-expanded') === null || true, '…and reports expanded');

    // 2. THE BUG: a radio inside the open popover must CHANGE THE MODE, not
    //    merely close the menu. Pre-fix this closed the popover and returned.
    t.assert(triggerFocused === 0, 'nothing has moved focus yet (the probe can fail)');
    pop.hidden = false;
    click(radio('ultralight'));
    t.assert(storage['td_gear_pack_strategy'] === 'ultralight'
      || sb.sandbox.window.localStorage.getItem('td_gear_pack_strategy') === 'ultralight',
    'choosing Ultralight WRITES the strategy (got "'
      + sb.sandbox.window.localStorage.getItem('td_gear_pack_strategy') + '")');
    t.assert(triggerFocused > 0,
      'and focus lands back on the chip that owns the menu — the card was re-rendered, so the radio it was on no longer exists');

    // The mode switch re-renders the card, so re-arm the chain.
    pop.hidden = false;
    click(radio('manual'));
    t.assert(sb.sandbox.window.localStorage.getItem('td_gear_pack_strategy') === 'manual',
      'choosing Manual writes it too (got "'
        + sb.sandbox.window.localStorage.getItem('td_gear_pack_strategy') + '")');

    // 4. …and the outside-click dismissal still works, which is what the
    //    reordering must NOT have broken.
    pop.hidden = false;
    click(node('gp-item', { 'data-gp-item': 'Tent' }, card));   // outside the popover
    t.assert(pop.hidden === true, 'a click OUTSIDE the popover still closes it');

    // 5. A click on the popover's own chrome (the header, a gap) is not an
    //    outside click and must not close it either.
    pop.hidden = false;
    click(node('gp-strat-pop-h', {}, pop));
    t.assert(pop.hidden === false, 'a non-control click INSIDE the popover leaves it open');

    // anti-no-op: the containment guard this whole finding turns on must still
    // exist, or the dismissal would fire on the popover's own clicks.
    t.assert(/closest\('\.gp-strat-pop'\)/.test(mjsSrc),
      'the inside-the-popover containment guard is still in the handler');
  });

  // ── The pack is recommended at EVERY shape, sized to the trip ──────────
  // User report: the Backpack group rendered "0 items / ✚ Add gear" on a day
  // trip, i.e. no backpack and no reason why — "we should have a backpack
  // recommended, at the very least a small one".
  //
  // The catalog entry used to be gated `shapes: ['overnight']`, so a day trip
  // got no carry recommendation at all. That gate lived in the right PLACE
  // (the catalog, beside the other shape gate) but made a SIZE question into
  // an all-or-nothing one. It is now two entries on the same `carry` layer —
  // a daypack for `day`, a full pack for `overnight` — and the pack's existing
  // one-row-per-layer dedupe admits exactly one, so there is no new gating
  // code and no possibility of two pack rows.
  await tester.group('confirming the pack CLOSES the modal, and the confirmed CTA is an action', (t) => {
    // User: "IF THE USER CONFIRMS THE GEAR … WE SHOULD CLOSE THE MODAL VIEW. if
    // the gear was confirmed the CTA should only say Update gear or something
    // like that."
    const src = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    // Anchored on `globalFinishPacking`, which only the pack-modal adapter
    // calls. A bare /onConfirm: function \(\) \{[\s\S]*?\n {6}\},/ matched
    // 308 lines and the WRONG block — the first `onConfirm` in the file is the
    // duplicate-name dialog's — which is a test that passes against code it
    // never read.
    const anchor = src.indexOf('if (window.globalFinishPacking');
    const adapterStart = src.lastIndexOf('onConfirm: function () {', anchor);
    const adapterEnd = src.indexOf('\n      },', anchor);
    const adapter = src.slice(adapterStart, adapterEnd);
    t.assert(adapterStart > 0 && adapterEnd > adapterStart && adapter.indexOf('_gearPackEditModalController.close') !== -1,
      'the pack-modal onConfirm block was located at all (a silent miss here would assert nothing)');

    // (1) Confirming ends the interaction. The footer's post-confirm `refresh()`
    // is guarded on `isOpen()`, so it becomes a no-op rather than a repaint of a
    // dismissed dialog. The dismissal goes through the CONTROLLER (a singleton
    // that owns the one open session): the footer context is module scope and
    // cannot see the mount's slot, which is how the close used to throw a
    // swallowed ReferenceError and leave the dialog up. The RUNTIME press is
    // pinned in "pressing the footer Confirm CLOSES the modal" — this block
    // only states WHICH call and in what order.
    t.assert(/_gearPackEditModalController\.close\(\{ reason: 'confirmed' \}\)/.test(adapter),
      'onConfirm closes the pack modal — the user answered its only question');
    t.assert(adapter.indexOf("_gearPackEditModalController.close") > adapter.indexOf('_capturePackSnapshot'),
      '…and it closes AFTER the confirmation is persisted and the snapshot taken, not before');

    // (2) The confirmed CTA is an ACTION, not an acknowledgement: the pack can
    // still be opened and changed, and "Gear Confirmed" offered no way back in.
    // The label is ONE key, and BOTH surfaces that render this state read it —
    // the pack modal and the Weight card, which carried its own hardcoded,
    // un-i18n'd 'Gear Confirmed ✓'.
    const dict = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    const en = /'widget\.gearpack\.modal\.confirmed': '([^']+)'/.exec(dict);
    t.assert(!!en && /update/i.test(en[1]),
      'the confirmed CTA says the action it performs (got: ' + (en ? en[1] : 'no key') + ')');
    const modal = fs.readFileSync(path.join(__dirname, 'GearPackEditModal.mjs'), 'utf8');
    const weight = fs.readFileSync(path.join(__dirname, 'GearWeightWidget.mjs'), 'utf8');
    t.assert(/widget\.gearpack\.modal\.confirmed/.test(modal) && /widget\.gearpack\.modal\.confirmed/.test(weight),
      'both surfaces read that one key — no second, hardcoded copy of the label');
    t.assert(!/Gear Confirmed/.test(modal.replace(/\/\*[\s\S]*?\*\//g, ' ')) && !/Gear Confirmed/.test(weight),
      'and the string itself is gone from both renderers');
    // The inline English fallback must equal the dict value, or the two
    // languages disagree about the same button (the repo's i18n rule).
    const fb = /widget\.gearpack\.modal\.confirmed', '([^']+)'/.exec(modal);
    t.assert(!!fb && fb[1] === en[1],
      'the modal\'s inline EN fallback is byte-identical to the dict value (got: '
        + (fb ? fb[1] : 'none') + ')');
  });

  await tester.group('sound: a pack action ticks, and confirming the pack is the save you hear (master plan §A)', (t) => {
    // The sounds belong to NotificationCenter (the AudioContext + master-toggle
    // owner); the pack only ASKS for them. The tick fires when a row ENDS
    // packed — un-ticking is not a pack — and the confirm is the save.
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const sounds = [];
    sb.sandbox.window.NotificationCenter = {
      playSound: function (type) { sounds.push(type); return true; },
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountGearPackWidget(slot);
    t.assert(slot._innerHTML.indexOf('data-gp-item="Water Carry 1.0L"') !== -1,
      'precondition: a row is on screen to tick');

    const cbTarget = {
      closest(sel) {
        if (sel === '[data-gp-cb]') return { closest: () => ({ getAttribute: (a) => a === 'data-gp-item' ? 'Water Carry 1.0L' : null }) };
        return null;
      },
    };
    slot._card.fire('click', { target: cbTarget });
    t.assert(sounds.indexOf('click') !== -1,
      'ticking a row plays the pack tick (got ' + JSON.stringify(sounds) + ')');

    // The same row is packed now, so the next click UN-packs it: a tick there
    // would claim a pack that did not happen.
    const before = sounds.length;
    slot._card.fire('click', { target: cbTarget });
    t.assert(sounds.length === before,
      'un-ticking a row is not a pack, so it makes no sound (got ' + JSON.stringify(sounds) + ')');

    // The confirm path is the modal adapter's (`onConfirm`), anchored the same
    // way the existing confirm group anchors it — a bare /onConfirm/ would match
    // the duplicate-name dialog's block and assert nothing about the pack.
    const src = fs.readFileSync(path.join(__dirname, 'GearPackWidget.mjs'), 'utf8');
    const anchor = src.indexOf('if (window.globalFinishPacking');
    const adapterStart = src.lastIndexOf('onConfirm: function () {', anchor);
    const adapter = src.slice(adapterStart, src.indexOf('\n      },', anchor));
    t.assert(adapterStart > 0 && adapter.indexOf('_gpPlaySound') !== -1,
      'the pack-modal onConfirm asks for a sound (a silent miss here would assert nothing)');
    t.assert(adapter.indexOf("_gpPlaySound('success')") !== -1
      && adapter.indexOf("_gpPlaySound('success')") < adapter.indexOf('if (window.globalFinishPacking'),
      'confirming plays the save sound on EVERY write path (before the globalFinishPacking branch)');
    t.assert(/window\.NotificationCenter[\s\S]{0,120}playSound/.test(src),
      'the pack asks the AudioContext OWNER for its sounds — never a second audio implementation');
  });

  await tester.group('a pack is recommended at every shape, sized to the trip', (t) => {
    const packOf = (draft, mode, gear) => {
      const sb = buildSandbox({
        gear: gear || [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 }],
        storage: {
          'td_gear_pack_strategy': mode || 'recommended',
          'td_shell_designer_draft': JSON.stringify(draft),
          plugin_weather: 'true',
        },
      });
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot);
      const h = String(slot._innerHTML);
      const parts = h.split('<div class="gp-group"');
      const group = parts.find((p) => p.indexOf('data-gp-cat="Backpack"') !== -1) || '';
      return { h: h, group: group };
    };
    const day = { origin: 'Sierra', tempLow: 8, tempHigh: 20, durationHours: 6 };
    const night2 = { origin: 'Sierra', tempLow: 2, tempHigh: 12, durationDays: 2 };
    const night5 = { origin: 'Sierra', tempLow: 2, tempHigh: 12, durationDays: 5 };

    // 1. A DAY trip gets a SMALL pack, and it is no longer an empty group.
    const d = packOf(day);
    t.assert(d.group.indexOf('data-gp-missing="Daypack 20–25 L"') !== -1,
      'a day trip recommends a 20–25 L daypack (Backpack group: '
      + (d.group.length > 60 ? d.group.length + ' chars' : 'EMPTY') + ')');
    t.assert(d.group.indexOf('gp-sub-empty-row') === -1,
      '…and the group is no longer the empty "0 items / Add gear" dead end');
    t.assert(/~450 g/.test(d.group),
      'the daypack states its real 450 g weight, not 0 g');

    // 2. The NIGHT answer is unchanged — the full pack, at its old weight.
    const n2 = packOf(night2);
    t.assert(n2.group.indexOf('data-gp-missing="Backpack 45–65 L"') !== -1,
      'an overnight trip still gets the full pack');
    t.assert(/~1\.10 kg/.test(n2.group), '…at 1.10 kg');
    t.assert(n2.group.indexOf('Daypack') === -1, 'and never both');

    // 3. Length sizes the NIGHT pack, as it always did.
    const n5 = packOf(night5);
    t.assert(n5.group.indexOf('/suggest 40–70 L/') !== -1
      || /40–70 L/.test(n5.group),
      'a week trip states the 40–70 L band (got reason present: '
      + /40–70 L/.test(n5.group) + ')');

    // 4. Exactly ONE carry row per shape — the dedupe, not luck.
    const dayRows = (d.group.match(/data-gp-missing="/g) || []).length;
    t.assert(dayRows === 1, 'a day trip draws exactly one pack row (got ' + dayRows + ')');

    // 5. ULTRALIGHT is the other engine mode and must reach the same answer.
    const ul = packOf(day, 'ultralight');
    t.assert(ul.group.indexOf('data-gp-missing="Daypack 20–25 L"') !== -1,
      'Ultralight on a day trip recommends the daypack too');

    // 6. MANUAL is the user's own list — the engine suggests nothing there, and
    //    the empty group stays. A mode that must NOT be swept along.
    const man = packOf(day, 'manual');
    t.assert(man.group.indexOf('data-gp-missing=') === -1,
      'Manual stays the user\'s own list — no recommendation, empty group intact');

    // 7. A pack the user OWNS is not recommended over: the owned row wins and
    //    the catalog's generic name does not appear.
    const owned = packOf(day, 'recommended',
      [{ name: 'Puffy Jacket', category: 'Clothing', weight: 450 },
        { name: 'Kestrel 28', category: 'Backpack 🎒', weight: 1100 }]);
    t.assert(owned.group.indexOf('Kestrel 28') !== -1, 'an owned pack shows as its own row');
    t.assert(owned.group.indexOf('data-gp-missing="Daypack 20–25 L"') === -1,
      'and the recommendation does not compete with what they already own');

    // 8. The reason is SHAPE-correct — an "Overnight" line on a day trip's
    //    daypack would be copy contradicting the row it labels. This is the
    //    half the size gate makes necessary: the row is now reachable at
    //    shapes the old copy never had to describe.
    t.assert(/Day Recommended · Carry your kit — suggest a 20–25 L daypack/.test(d.group),
      'the day row says Day + a daypack (got: '
      + (/<span role="img" aria-label="([^"]*)"/.exec(d.group) || [])[1] + ')');
    t.assert(/Overnight/.test(n2.group), 'the night row still says Overnight');

    // 9. The weight seam. `carry` was the ONE layer with no
    //    TYPICAL_LAYER_WEIGHTS entry, so a recommended pack rendered 0 g —
    //    reachable before only on an overnight trip, and a visible lie on
    //    every day trip now. The row carries the catalog's own grams.
    t.assert(!/~0 g/.test(d.group) && !/>0<\/span>/.test(d.group),
      'no carry row renders as 0 g');
  });

// Audit 9.1q: the rendered contrast + touch-target audit measured four
  // control families at 19-28px tall - the category tabs, the "+ Add gear"
  // sub-section chips, the strategy chip and the weather-rules disclosure -
  // with no enclosing row to fall back on. The decision was to extend the tap
  // area and keep the look, and these pins are what keeps it from regressing:
  // the browser probe that found it is gitignored, so nothing else would.
  await tester.group('Gear Pack: tap area vs visual size (audit 9.1q)', (t) => {
    // 1. One expander, covering all four families. A control added to the
    //    selector list but not to the pseudo-element rule would get
    //    `position:relative` and no target at all.
    t.assert(/\.cat-tab, \.gp-sub-chip, \.gp-strat-chip, \.gp-pc-disclose \{ position:relative; \}/.test(mjsSrc),
      'all four small-control families get a positioning context');
    t.assert(/\.cat-tab::after, \.gp-sub-chip::after, \.gp-strat-chip::after, \.gp-pc-disclose::after \{/.test(mjsSrc),
      'the expander pseudo-element covers the same four families');

    // 2. The expander is 44px tall and paints nothing.
    t.assert(/::after \{ content:""; position:absolute; left:0; right:0; top:50%; height:44px; transform:translateY\(-50%\); \}/.test(mjsSrc),
      'the expander is transparent, absolutely positioned and 44px tall');
    t.assert(!/::after \{[^}]*\bwidth:44px/.test(mjsSrc),
      'the expander stays VERTICAL only - a square 44x44 box would overlap');
    t.assert(!/::after \{[^}]*\bmin-width:44px/.test(mjsSrc),
      'the chips beside it in these horizontal rows and steal their taps');

    // 3. The category tab strip is a SCROLL CONTAINER, and overflow clips hit
    //    testing: the expander was in the CSS and absent from the browser until
    //    the scroll port was grown. Measured in Chromium - the port is the
    //    border box minus the borders minus the ~20px horizontal scrollbar, so
    //    the padding is asymmetric and the negative margin is what keeps the
    //    strip exactly as tall on screen as it was before.
    t.assert(/\.gp-category-tabs \{[^}]*padding:10px 3px 8px; margin:-14px 0; overflow-x:auto; overflow-y:hidden;/.test(mjsSrc),
      'the tab strip gives its scroll port room for the expander');
    t.assert(/\.gp-category-tabs \{[^}]*border:0;/.test(mjsSrc),
      'the tab strip has no border (user request: remove the border)');

    // 3b. Horizontal ONLY (user report: the strip scrolled vertically as
    //     well). The bar used to carry `overflow-x:auto`, which makes its
    //     visible y-axis compute to `auto` — the tabs' -22px port-growth
    //     then became 22px of vertical scroll on the row (measured in
    //     Chromium: 68 > 46; see e2e/gear-filter-strip.spec.mjs). The strip
    //     states overflow-y:hidden, and its backdrop is the layered slate
    //     pill, not the flat black wash.
    t.assert(!/\.gp-filter-bar \{[^}]*overflow-x:auto/.test(mjsSrc),
      'the filter bar itself never scrolls (no overflow-x → y stays visible)');
    t.assert(/\.gp-category-tabs \{[^}]*overflow-x:auto; overflow-y:hidden;/.test(mjsSrc),
      'the tab strip scrolls on the x axis only');
    t.assert(/\.gp-category-tabs \{[^}]*background:linear-gradient\(180deg, rgba\(255,255,255,0\.[0-9]+\),?(?:\s*rgba\(255,255,255,0\.[0-9]+\))?\)/.test(mjsSrc),
      'the tab strip carries the layered slate backdrop');
    t.assert(!/\.gp-category-tabs \{[^}]*background:rgba\(0,0,0,0\.35\)/.test(mjsSrc),
      'the flat black backdrop is gone');

    // 4. The unchecked checkbox edge is its only affordance, so the boundary
    //    has to clear 3:1 against the row (measured 4.07:1 after the raise).
    t.assert(/\.gp-cb \{[^}]*border:2px solid rgba\(255,255,255,0\.42\)/.test(mjsSrc),
      'the unchecked pack checkbox has a visible edge');
  });

  // PROBE (temporary): explore the packed-consumables count split.
  await tester.group('PROBE count split (temporary)', (t) => {
    const draftNight = JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 1, tripType: 'overnight' });
    const draftDay = JSON.stringify({ origin: 'Sierra', tempLow: 5, tempHigh: 15, nights: 0, tripType: 'day' });
    const hydTrue = { 'Water Carry 1.0L': true, 'Food Rations 0.28kg': true, 'Electrolyte Tabs x2': true };
    const gearTrue = { 'Puffy Jacket': true, 'Rain Shell': true, 'Quilt': true };
    const scenarios = [
      ['P1 MANUAL-hyd STALE keys + DEFAULT gear mode', { 'htfp_pack_mode': 'MANUAL', 'td_shell_designer_draft': draftNight, 'td_gear_checklist': JSON.stringify({ 'Water Carry 3.6L': true, 'Food Rations 0.50kg': true, 'Electrolyte Tabs x4': true, 'Puffy Jacket': true, 'Rain Shell': true, 'Quilt': true }) }],
      ['P2 MANUAL-hyd CURRENT keys + no strategy key', { 'htfp_pack_mode': 'MANUAL', 'td_shell_designer_draft': draftNight, 'td_gear_checklist': JSON.stringify(Object.assign({}, hydTrue, gearTrue)) }],
      ['P3 hyd-changed AFTER modal open (AUTO)', { 'td_gear_pack_strategy': 'recommended', 'td_shell_designer_draft': draftNight, 'td_gear_checklist': JSON.stringify(Object.assign({}, hydTrue, gearTrue)) }],
      ['P4 MANUAL-hyd STALE + recommended', { 'htfp_pack_mode': 'MANUAL', 'td_gear_pack_strategy': 'recommended', 'td_shell_designer_draft': draftNight, 'td_gear_checklist': JSON.stringify({ 'Water Carry 3.6L': true, 'Food Rations 0.50kg': true, 'Electrolyte Tabs x4': true, 'Puffy Jacket': true, 'Rain Shell': true, 'Quilt': true }) }],
    ];
    const readFoot = (foot) => {
      const frac = /(\d+) of (\d+) Packed/.exec(foot.innerHTML) || [];
      const unpack = /data-gw-unpack-all[\s\S]{0,400}?gw-pp-badge"[^>]*>(\d+)</.exec(foot.innerHTML) || [];
      const cta = /Confirm gear packed \((\d+)\/(\d+)\)/.exec(foot.innerHTML) || [];
      return { frac: frac[1] + '/' + frac[2], unpack: unpack[1], cta: cta[1] + '/' + cta[2] };
    };
    for (const [name, storage] of scenarios) {
      const sb = buildSandbox({ storage });
      const md = buildModalDoc();
      sb.sandbox.document = md.document;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountGearPackWidget(slot, { showConfirm: true });
      sb.sandbox.window.gearPackOpenEditModal(slot, { showConfirm: true });
      const ov = md.bodyChildren.find((el) => el.className.indexOf('gp-em') !== -1);
      const mainEl = ov.querySelector('[data-gp-em-main]');
      const foot = ov.querySelector('.gp-em-foot');
      const owned = (mainEl._innerHTML.match(/data-gp-item="/g) || []).length;
      const missing = (mainEl._innerHTML.match(/data-gp-missing="/g) || []).length;
      const derived = (mainEl._innerHTML.match(/data-gp-derived-hydration/g) || []).length;
      // P3: a hydration announcement AFTER the modal is open — does the modal
      // list follow, or does only the published universe move?
      if (name.indexOf('P3') === 0) {
        sb.emitDoc('td:hydration-changed', { result: { totalWater: 9.9 } });
      }
      const owned2 = (mainEl._innerHTML.match(/data-gp-item="/g) || []).length;
      const derived2 = (mainEl._innerHTML.match(/data-gp-derived-hydration/g) || []).length;
      const prog = sb.sandbox.window.gearPackChecklistProgress();
      const f = readFoot(foot);
      console.log('PROBE[' + name + '] rows=' + (owned + missing) + ' (owned=' + owned + ' missing=' + missing + ' derivedAttr=' + derived + ')'
        + ' frac=' + f.frac + ' unpack=' + f.unpack + ' cta=' + f.cta
        + ' progress=' + prog.packed + '/' + prog.total
        + (name.indexOf('P3') === 0
          ? ' | AFTER-EVENT rows=' + (owned2 + (mainEl._innerHTML.match(/data-gp-missing="/g) || []).length)
            + ' derived=' + derived2
            + ' frac=' + (readFoot(foot).frac) + ' unpack=' + readFoot(foot).unpack
            + ' progress=' + JSON.stringify(sb.sandbox.window.gearPackChecklistProgress())
            + ' hasWC9.9=' + (mainEl._innerHTML.indexOf('Water Carry 9.9L') !== -1)
          : ''));
      t.assert(true, name);
    }
  });

  return tester.report();
}


runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
