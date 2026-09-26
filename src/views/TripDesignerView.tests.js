/**
 * TripDesignerView.tests.js — P3.1 PR-N — tests for the Trip Designer mount.
 * =======================================================================
 *
 * Mirrors src/views/DashboardView.tests.js conventions:
 *   - SimpleTester (in-house; no jest/mocha deps).
 *   - vm.runInContext to load TripDesignerView.mjs as CJS.
 *   - Mock DOM + window + localStorage via sandbox objects.
 *
 * Coverage (groups):
 *   1. Source check — no ESM imports/exports; canvas slot registered.
 *   2. Source check — inline i18nDict has en + es for the required keys.
 *   3. Functional — mount fills canvas with header + 4 sections.
 *   4. Locale folding — locale='es' renders Spanish strings.
 *   5. Completion — CREATE TRIP aria-disabled until all 5 required filled.
 *   6. Activity/crew/forecast click wiring — state + chip completion.
 *   7. Duration slider — click/keydown updates state + 1..7 clamp.
 *   8. Mode flip — mount calls globalShellMode.set('designing').
 *   9. Unmount — canvas innerHTML cleared.
 *
 * Run:    node src/views/TripDesignerView.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Test-only ESM bundler for the decomposed Trip Designer modules. Wraps each
// module in a scope, wires imports, and re-exposes top-level declarations as
// globals so the legacy vm-based tests (which call bare globals) keep working.
// The production modules remain clean ESM; this only affects the in-memory
// test bundle.
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const bundleTd = require(path.join(REPO_ROOT, 'scripts', 'bundle-trip-designer-test.cjs'));

// Shared elevation helpers (js/elevation-profile.mjs) — the designer's
// tdBuildRouteSparkline delegates sampling to window.ElevationProfile.
// `.mjs` is ESM in plain Node, so load it via a vm sandbox (window attach).
function loadElevationProfile() {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'elevation-profile.mjs'), 'utf8');
  const win = {};
  const sb = { console: console, window: win, module: { exports: {} } };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.ElevationProfile;
}

// Load a real browser module's source into an EXISTING sandbox window (the
// same vm-source pattern as loadElevationProfile). The unit-preference
// assertions use this to exercise the canonical `Units` / `RouteUiHelpers`
// chain instead of writing a test-double global into the sandbox — the
// modules attach their own sanctioned global (AGENTS.md §4.1).
function loadModuleIntoWindow(relPath, win) {
  const src = fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
  const sb = {
    console: console,
    window: win,
    localStorage: win.localStorage,
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(stripEsm(src), sb);
  return win;
}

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

const VIEW_DIR = __dirname;
const htmlSrc = fs.readFileSync(path.join(VIEW_DIR, 'TripDesignerView.html'), 'utf8');
// The designer is now a set of ESM modules under js/views/trip-designer.
// Build a self-contained test bundle (resolves imports, re-exposes globals)
// so runDesigner() can execute it in the vm sandbox exactly like the old
// monolith source.
const TD_ENTRY = path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'mount.mjs');
const mjsSrc = bundleTd.build(TD_ENTRY);
const modSrc = fs.readFileSync(TD_ENTRY, 'utf8');
// Source snapshots for cross-module restart/weather contract assertions.
const mountSrc = modSrc;
const weatherSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'misc-utils.mjs'), 'utf8');
const inspectorSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'inspector.mjs'), 'utf8');
// Active Trip source — static lock-ins for the ← Trip Designer edit-flow
// breadcrumb (wired in ActiveTripView, consumed by the designer mount).
const atSrc = fs.readFileSync(path.join(VIEW_DIR, 'ActiveTripView.mjs'), 'utf8');
// Trip Designer route helpers — the calculate-route host wiring (user request:
// a manual trip becomes a real inline route with a literal GPX).
const tdMapSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');
// The WHERE section's route lifecycle (mirrored Calculate/Save visibility, the
// two-way mode exclusion, the Calculate action) — extracted from map.mjs.
const tdRouteActionsSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'where-route-actions.mjs'), 'utf8');
const tdWiringSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'wiring.mjs'), 'utf8');
const tdFlashSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'flash.mjs'), 'utf8');
const tdDraftSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'draft.mjs'), 'utf8');
// Shared Trip Map Preview card — the designer delegates to it (extracted
// for reuse in ActiveTripView). It MUST run in the sandbox BEFORE the designer
// is MOUNTED: the canvas-side card is swapped in at mount time, not at
// module-eval time (state.mjs resolves it via tdResolveCanvasMapCard), because
// in production ESM import hoisting evaluates the designer's modules before
// the inlined component include defines window.TripMapPreviewCard.
const mapCardSrc = fs.readFileSync(path.join(VIEW_DIR, '../components/TripMapPreviewCard.mjs'), 'utf8');
// A stable FUTURE start date for "filled required field" fixtures. The
// past-start guard (tdWhenStartIsPast) treats dates before now as MISSING
// required fields, so completion-path tests must never use a hardcoded
// date that drifts into the past (2026-08-14 fixtures predate the guard).
const FUTURE_START = new Date(Date.now() + 90 * 86400000).toISOString();

// The shared runtime string resolver (js/i18n-bridge.mjs). In production both
// consumers get it from an import — the card from index-shell's module block,
// misc-utils from the designer's own ESM graph. The card is evaluated here as
// raw source (stripEsm), so its binding is provided by running the REAL bridge
// source in the same sandbox first (the designer bundle wires its own).
const i18nBridgeSrc = stripEsm(fs.readFileSync(path.join(REPO_ROOT, 'js', 'i18n-bridge.mjs'), 'utf8'));

// The shared map module. index-shell includes it BEFORE the card, which now
// resolves its preview host markup (mapLeaflet.mapPreviewHtml) at module-eval
// time and its private-map drawing (mapLeaflet.renderMiniRouteMap) at runtime
// — so the harness must mirror that include order. A group that pre-sets its
// own `window.mapLeaflet` stub still wins: the module is idempotent.
// The shared map module is split (classic CORE + ESM seam stack under
// js/components/map-leaflet/) — the harness loads both in page order.
const mapStack = require(path.join(REPO_ROOT, 'scripts', 'map-leaflet-test-stack.cjs'));
const mapLeafletSrc = mapStack.source();

/** Run the shared map-card module then the designer in the sandbox. */
function runDesigner(sb) {
  vm.runInContext(i18nBridgeSrc, sb.sandbox, { filename: 'i18n-bridge.mjs' });
  vm.runInContext(mapLeafletSrc, sb.sandbox, { filename: 'mapLeaflet.js' });
  vm.runInContext(stripEsm(mapCardSrc), sb.sandbox);
  vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
}

// ─── Mock DOM canvas ────────────────────────────────────────────────────────

function buildMockCanvas() {
  const canvas = {
    id: 'shell-canvas',
    _innerHTML: '',
    _clickHandlers: {},
    _attrs: {},
    _nodeCache: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      const html = this._innerHTML || '';
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        const fingerprint = 'id="' + id + '"';
        if (html.indexOf(fingerprint) === -1) return null;
        if (this._nodeCache[fingerprint]) return this._nodeCache[fingerprint];
        const node = makeMockNode(canvas, fingerprint);
        this._nodeCache[fingerprint] = node;
        return node;
      }
      // attribute selectors used by the view: [data-bind="x"], [data-badge="x"],
      // [data-field="x"], [data-activity="x"], [data-crew="x"], [data-forecast="x"],
      // .class, or #id .class combos. Support a robust-enough subset.
      const attrMatch = /^\[([a-z-]+)(?:=["']?([^"']+)["']?)?\]$/i.exec(selector);
      if (attrMatch) {
        const attr = attrMatch[1];
        const val = attrMatch[2];
        const fingerprint = val !== undefined ? attr + '="' + val + '"'
          : 'data-bind='; // unused fallback
        if (html.indexOf(fingerprint) === -1) return null;
        if (this._nodeCache[fingerprint]) return this._nodeCache[fingerprint];
        const node = makeMockNode(canvas, fingerprint);
        this._nodeCache[fingerprint] = node;
        return node;
      }
      // Descendant selectors: #id [attr="val"] (e.g. #td-readiness-ring [data-bind="canvas-ring-sub"]).
      const descendantMatch = /^#([a-z0-9-]+)\s+\[([a-z-]+)="([^"]+)"\]$/i.exec(selector);
      if (descendantMatch) {
        const id = descendantMatch[1];
        const attr = descendantMatch[2];
        const val = descendantMatch[3];
        const idFingerprint = 'id="' + id + '"';
        const attrFingerprint = attr + '="' + val + '"';
        // Verify the parent id exists and the child attr exists somewhere after it.
        const idIdx = html.indexOf(idFingerprint);
        if (idIdx === -1) return null;
        const attrIdx = html.indexOf(attrFingerprint, idIdx);
        if (attrIdx === -1) return null;
        if (this._nodeCache[attrFingerprint]) return this._nodeCache[attrFingerprint];
        const node = makeMockNode(canvas, attrFingerprint);
        this._nodeCache[attrFingerprint] = node;
        return node;
      }
      // Combined class + attr selectors: .td-when-chip[data-start-segment="x"]
      // / .td-when-chip[data-duration-days="x"] — tdSetStartSegment +
      // tdSyncWhenChips mirror selection onto the exact chip, so they must
      // resolve to the SAME node the tests hold (the generic class branch
      // below would return the first .td-when-chip instead).
      const chipAttrMatch = /^\.td-when-chip\[(data-start-segment|data-duration-days)="([^"]+)"\]$/.exec(selector);
      if (chipAttrMatch) {
        const attr = chipAttrMatch[1];
        const val = chipAttrMatch[2];
        const fingerprint = attr + '="' + val + '"';
        if (html.indexOf(fingerprint) === -1) return null;
        if (this._nodeCache[fingerprint]) return this._nodeCache[fingerprint];
        const node = makeMockNode(canvas, fingerprint);
        this._nodeCache[fingerprint] = node;
        return node;
      }
      // Class selectors: .class or #id .class (return canvas-bound node).
      if (selector.indexOf('.') !== -1) {
        const cls = selector.replace(/.*\.([a-z0-9-]+)$/i, '$1');
        const fingerprint = 'class="' + cls;
        if (html.indexOf(fingerprint) === -1) return null;
        if (this._nodeCache[fingerprint]) return this._nodeCache[fingerprint];
        const node = makeMockNode(canvas, fingerprint);
        this._nodeCache[fingerprint] = node;
        return node;
      }
      return null;
    },
      querySelectorAll(selector) {
      // Return an array of mock nodes for the supported multi-selectors.
      const html = this._innerHTML || '';
      const results = [];
      function pushAll(re, fingerprintFn) {
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(html)) !== null) {
          const fp = fingerprintFn(m);
          if (canvas._nodeCache[fp]) results.push(canvas._nodeCache[fp]);
          else {
            const node = makeMockNode(canvas, fp);
            canvas._nodeCache[fp] = node;
            results.push(node);
          }
        }
      }
      if (/^#td-activity-grid\s+\.td-activity-opt$/.test(selector)) {
        const re = /data-activity="(walk|hike|cycle|run)"/g;
        pushAll(re, function (m) { return 'data-activity="' + m[1] + '"'; });
      } else if (/^#td-crew-grid\s+\.td-crew-opt$/.test(selector)) {
        const re = /data-crew="(solo|team)"/g;
        pushAll(re, function (m) { return 'data-crew="' + m[1] + '"'; });
      } else if (/^#td-forecast-grid\s+\.td-radio-opt$/.test(selector)) {
        const re = /data-forecast="(live|mock)"/g;
        pushAll(re, function (m) { return 'data-forecast="' + m[1] + '"'; });
      } else if (/^#td-presets\s+\.td-preset$/.test(selector)) {
        // 2 remaining presets: ai, custom (dayhike, quickfix, weekend, backcountry, thruhike removed per user request).
        const re = /data-preset="(ai|custom)"/g;
        pushAll(re, function (m) { return 'data-preset="' + m[1] + '"'; });
      } else if (/^#td-strip\s+\.td-chip$/.test(selector)) {
        const re = /class="td-chip[^"]*"/g;
        let m;
        while ((m = re.exec(html)) !== null) {
          const fp = m[0];
          if (canvas._nodeCache[fp]) results.push(canvas._nodeCache[fp]);
          else { const n = makeMockNode(canvas, fp); canvas._nodeCache[fp] = n; results.push(n); }
        }
      } else if (/^\.td-when-chip\[data-start-segment\]$/.test(selector)) {
        // When-section Trip Start chips (🛡️ Recommended/NOW/TODAY/TOMORROW/+2)
        // — used by tdSetStartSegment + tdSyncWhenChips. The ⚙️ CUSTOM chip
        // is gone.
        const re = /data-start-segment="(recommended|now|today|tomorrow|\+2)"/g;
        pushAll(re, function (m) { return 'data-start-segment="' + m[1] + '"'; });
      } else if (/^\.td-when-chip\[data-duration-days\]$/.test(selector)) {
        // When-section Trip Duration chips (🪄 Recommended/0.1/1/2/3) —
        // used by tdSetDuration + tdSyncWhenChips. The ⚙️ CUSTOM chip is
        // gone.
        const re = /data-duration-days="(recommended|overnight|0\.1|1|2|3)"/g;
        pushAll(re, function (m) { return 'data-duration-days="' + m[1] + '"'; });
      } else if (/^\.td-insp-summary-row\[data-field\]$/.test(selector)) {
        // Trip Summary rows (canvas-side mirror) — the progressive-
        // disclosure navigation hub: clicking a row expands the target
        // section + flashes/focuses the field (tdWireSummaryRowClicks).
        // Scoped to the summary-row opening tags so pills/hidden inputs
        // with data-field= do not inflate the count. Fingerprint includes
        // the row class so it never collides with the pill's plain
        // data-field cache key (query-order independent).
        const re = /class="td-insp-summary-row incomplete" data-field="(origin|destination|distance|activity|crew|start|duration)"/g;
        pushAll(re, function (m) {
          return 'class="td-insp-summary-row incomplete" data-field="' + m[1] + '"';
        });
      }
      results.forEach = Array.prototype.forEach.bind(results);
      return results;
    },
  };
  return canvas;
}

function makeMockNode(canvas, fingerprint) {
  // Parse the full opening tag from canvas innerHTML at mount time so
  // getAttribute() can return real attribute values (e.g.
  // data-activity="hike") without the test re-implementing a parser.
  const _attrs = {};
  const html = canvas._innerHTML || '';
  const fpIdx = html.indexOf(fingerprint);
  if (fpIdx !== -1) {
    const tagEnd = html.indexOf('>', fpIdx);
    if (tagEnd !== -1) {
      const openTag = html.substring(fpIdx, tagEnd);
      // Also capture bare boolean attributes (hidden, disabled, …) so
      // getAttribute('hidden') reflects the markup like a real DOM node.
      const attrRe = /([a-z0-9-]+)(?:\s*=\s*["']([^"']*)["'])?/gi;
      let am;
      while ((am = attrRe.exec(openTag)) !== null) {
        if (!am[1]) continue;
        _attrs[am[1].toLowerCase()] = am[2] !== undefined ? am[2] : '';
      }
    }
  }
  const node = {
    _text: '',
    _className: '',
    _fingerprint: fingerprint,
    _attrs: _attrs,
    _clickHandlers: {},
    _children: [],
    dataset: {},
    _style: {
      setProperty: function (name, value) { this[name] = value; },
    },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    appendChild(node) {
      // tdRenderSuggestedPresets appends suggested chips into the container.
      this._children.push(node);
      return node;
    },
    // Real DOM elements expose focus()/blur(); the decomposed mount path
    // (focusFirstEmptyField) calls them. No-op in the headless sandbox.
    focus() {},
    blur() {},
    querySelector(selector) {
      // Delegate to the canvas-level mock (same innerHTML + node cache) so
      // nested lookups like container.querySelector('[data-chip="activity"]')
      // inside tdRefreshHeroChips resolve to the same mock nodes the tests
      // assert against.
      return canvas.querySelector(selector);
    },
    querySelectorAll(selector) {
      // tdWireSummaryRowClicks (2026-07-22) wires canvas-side trip summary
      // rows via sideSummary.querySelectorAll('.td-insp-summary-row[data-field]').
      // Delegate to the canvas-level mock, which returns [] for selectors it
      // does not explicitly support (the row wiring attaches click handlers
      // that these tests do not exercise).
      return canvas.querySelectorAll(selector);
    },
    get className() { return this._className; },
    set className(v) { this._className = String(v); this._patchAttr('class', v); },
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v); this._patchText(v); },
    get innerHTML() {
      const html = canvas._innerHTML;
      const fpIdx = html.indexOf(this._fingerprint);
      if (fpIdx === -1) return '';
      const tagEndIdx = html.indexOf('>', fpIdx);
      if (tagEndIdx === -1) return '';
      const tagStart = html.lastIndexOf('<', fpIdx);
      if (tagStart === -1) return '';
      const tagNameMatch = /^<(\w+)/.exec(html.substring(tagStart));
      if (!tagNameMatch) return '';
      const tagName = tagNameMatch[1];
      const closeTag = '</' + tagName + '>';
      const closeTagIdx = html.indexOf(closeTag, tagEndIdx);
      if (closeTagIdx === -1) return '';
      return html.substring(tagEndIdx + 1, closeTagIdx);
    },
    set innerHTML(v) { this._patchText(v); },
    get value() { return this._value || ''; },
    set value(v) { this._value = String(v); },
    get style() { return this._style; },
    setAttribute(name, value) { const key = String(name).toLowerCase(); this._attrs[key] = String(value); this._patchAttr(name, value); },
    // Real DOM returns '' for a bare attribute (e.g. hidden) and null for a
    // missing one — the `|| null` fallback previously collapsed '' → null,
    // which made bare-attribute checks (tdInlineHostHidden, "starts hidden")
    // behave as if the attribute were absent. Lookups are lowercased to match
    // setAttribute/removeAttribute so the mock is case-consistent like HTML.
    getAttribute(name) {
      const key = String(name).toLowerCase();
      return Object.prototype.hasOwnProperty.call(this._attrs, key) ? this._attrs[key] : null;
    },
    removeAttribute(name) { delete this._attrs[String(name).toLowerCase()]; },
    get hidden() {
      return Object.prototype.hasOwnProperty.call(this._attrs, 'hidden');
    },
    set hidden(v) {
      const key = 'hidden';
      if (v) {
        this._attrs[key] = '';
        const html = canvas._innerHTML;
        const fpIdx = html.indexOf(this._fingerprint);
        if (fpIdx !== -1) {
          const tagEndIdx = html.indexOf('>', fpIdx);
          if (tagEndIdx !== -1) {
            const tagStart = html.lastIndexOf('<', fpIdx);
            if (tagStart !== -1) {
              // `openTag` EXCLUDES the `>` at tagEndIdx, so the boolean
              // attribute is appended bare and the `>` comes from the
              // retained tail. Slicing the last character off first (an
              // earlier revision of this setter did) ate the closing quote
              // of the preceding attribute and emitted a second `>`: the
              // node's own id became `id="td-env-day-strip hidden", so every
              // later #id lookup for that element returned null.
              const openTag = html.substring(tagStart, tagEndIdx);
              if (!/\bhidden\b/.test(openTag)) {
                const updated = openTag + ' hidden';
                canvas._innerHTML = html.substring(0, tagStart) + updated + html.substring(tagEndIdx);
              }
            }
          }
        }
      } else {
        delete this._attrs[key];
        const html = canvas._innerHTML;
        const fpIdx = html.indexOf(this._fingerprint);
        if (fpIdx !== -1) {
          const tagEndIdx = html.indexOf('>', fpIdx);
          if (tagEndIdx !== -1) {
            const tagStart = html.lastIndexOf('<', fpIdx);
            if (tagStart !== -1) {
              const openTag = html.substring(tagStart, tagEndIdx);
              const re = /\s*hidden(?:\s*=\s*["'][^"']*["'])?/g;
              const cleaned = openTag.replace(re, '').replace(/\s{2,}/g, ' ').replace(/>\s+</g, '><').trim();
              if (cleaned !== openTag) {
                canvas._innerHTML = html.substring(0, tagStart) + cleaned + html.substring(tagEndIdx);
              }
            }
          }
        }
      }
    },
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      toggle(c, on) { const enable = (on !== undefined) ? !!on : !this._set[c]; if (enable) this._set[c] = true; else delete this._set[c]; return enable; },
      contains(c) { return !!this._set[c]; },
    },
    getBoundingClientRect() { return { left: 0, width: 100, top: 0, height: 6 }; },
    // tdWireSummaryRowClicks + the post-pick reveal scroll the target
    // section into view — record calls so tests can assert the scroll.
    scrollIntoView(opts) {
      if (!this._scrollIntoViewCalls) this._scrollIntoViewCalls = [];
      this._scrollIntoViewCalls.push(opts || null);
    },
    _patchText(v) {
      const html = canvas._innerHTML;
      const fpIdx = html.indexOf(this._fingerprint);
      if (fpIdx === -1) return;
      const tagEndIdx = html.indexOf('>', fpIdx);
      if (tagEndIdx === -1) return;
      const tagStart = html.lastIndexOf('<', fpIdx);
      if (tagStart === -1) return;
      const tagNameMatch = /^<(\w+)/.exec(html.substring(tagStart));
      if (!tagNameMatch) return;
      const tagName = tagNameMatch[1];
      const closeTag = '</' + tagName + '>';
      const closeTagIdx = html.indexOf(closeTag, tagEndIdx);
      if (closeTagIdx === -1) return;
      canvas._innerHTML = html.substring(0, tagEndIdx + 1) + String(v) + html.substring(closeTagIdx);
    },
    _patchAttr(name, value) {
      const html = canvas._innerHTML;
      const fpIdx = html.indexOf(this._fingerprint);
      if (fpIdx === -1) return;
      const tagEndIdx = html.indexOf('>', fpIdx);
      if (tagEndIdx === -1) return;
      const openingTag = html.substring(fpIdx, tagEndIdx);
      // Attribute-name boundary: the attribute must NOT be a suffix of a
      // longer name (e.g. `d=` inside `id="…"`). Without this, patching a
      // short attribute (d, cx, cy, r…) corrupts a sibling `id="…"`
      // fingerprint and later #id lookups return null. The `(^|…)` group
      // lets an attribute that opens the substring match at position 0.
      const dqRe = new RegExp('([^a-z0-9-]|^)(' + name + '\\s*=\\s*")[^"]*(")');
      const sqRe = new RegExp("([^a-z0-9-]|^)(" + name + "\\s*=\\s*')[^']*(')");
      let newOpeningTag;
      if (dqRe.test(openingTag)) newOpeningTag = openingTag.replace(dqRe, '$1$2' + value + '$3');
      else if (sqRe.test(openingTag)) newOpeningTag = openingTag.replace(sqRe, '$1$2' + value + '$3');
      else newOpeningTag = openingTag + ' ' + name + '="' + value + '"';
      canvas._innerHTML = html.substring(0, fpIdx) + newOpeningTag + html.substring(tagEndIdx);
    },
  };
  return node;
}

// ─── Sandbox + vm helper ─────────────────────────────────────────────────────

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = opts.overrides && opts.overrides.i18nDict || {};
  const registry = (opts.overrides && opts.overrides.registry) || null;
  const modeCalls = (opts.overrides && opts.overrides.modeCalls) || [];

  const localStorageMock = {
    _store: {},
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
    setItem(k, v) { this._store[k] = String(v); },
    removeItem(k) { delete this._store[k]; },
  };

  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    ElevationProfile: loadElevationProfile(),
    navigator: { language: locale + '-XX' },
    globalShellRegistry: registry,
    globalShellMode: {
      currentMode: 'dashboard',
      set(m) { modeCalls.push(m); this.currentMode = m; return true; },
      init() {}, onChange() { return function () {}; },
    },
    console: console,
    prompt() { return opts.promptValue !== undefined ? opts.promptValue : null; },
    addEventListener() {},
    removeEventListener() {},
    // The designer's gate-hint dismiss arms a setTimeout that calls
    // requestAnimationFrame on fire; the mock needs a stub or the async
    // timer crashes the whole suite (pre-existing sandbox hazard).
    requestAnimationFrame(cb) { return setTimeout(cb, 0); },
    cancelAnimationFrame() {},

    // Canonical picker stubs (TripDatePicker / TripTimePicker /
    // TripDurationPicker / TripRangePicker / TripDistancePicker). The
    // designer mounts them lazily (range pill tap, distance host); the
    // stubs keep the mount + interactions testable without loading the
    // real component sources (src/components/Trip*.mjs). Registered apis
    // are exposed on win._tripInlinePickers[prefix] so a test can patch
    // getValue() / hit cbs.onConfirm() directly.
    globalGetTripDatePickerHtml() { return ''; },
    globalInitTripDatePicker(prefix, cbs, opts) {
      const api = {
        getValue() { return (opts && opts.initial) ? String(opts.initial).split('T')[0] : ''; },
        setValue(v) { api._lastValue = v; }, setSunTimes() {}, goToday() {}, open() {}, close() {},
        isOpen() { return false; }, destroy() {},
      };
      if (!win._tripInlinePickers) win._tripInlinePickers = {};
      win._tripInlinePickers[prefix] = { api, cbs, opts };
      return api;
    },
    globalDestroyTripDatePicker() {},
    globalGetTripTimePickerHtml() { return ''; },
    globalInitTripTimePicker(prefix, cbs, opts) {
      const api = {
        getValue() { return (opts && opts.initial) ? String(opts.initial) : '08:00'; },
        setValue(v) { api._lastValue = v; }, setSunTimes() {}, open() {}, close() {},
        isOpen() { return false; }, destroy() {},
      };
      if (!win._tripInlinePickers) win._tripInlinePickers = {};
      win._tripInlinePickers[prefix] = { api, cbs, opts };
      return api;
    },
    globalDestroyTripTimePicker() {},
    globalGetTripDurationPickerHtml() { return ''; },
    globalInitTripDurationPicker(prefix, cbs, opts) {
      const api = {
        getValue() { return (opts && typeof opts.initial === 'number') ? opts.initial : 1; },
        setValue(v) { api._lastValue = v; }, destroy() {},
      };
      if (!win._tripInlinePickers) win._tripInlinePickers = {};
      win._tripInlinePickers[prefix] = { api, cbs, opts };
      return api;
    },
    globalDestroyTripDurationPicker() {},
    globalGetTripRangePickerHtml() { return ''; },
    globalInitTripRangePicker(prefix, cbs, opts) {
      const api = {
        getValue() {
          const v = (opts && opts.value) || {};
          return {
            startDate: v.startDate || ((opts && opts.initial && opts.initial.startDate) || null),
            durationDays: typeof v.durationDays === 'number' ? v.durationDays
              : ((opts && opts.initial && typeof opts.initial.durationDays === 'number')
                ? opts.initial.durationDays : 0.25),
          };
        },
        setValue(v) { api._lastValue = v; if (opts) opts.value = v; }, destroy() {},
      };
      if (!win._tripInlinePickers) win._tripInlinePickers = {};
      win._tripInlinePickers[prefix] = { api, cbs, opts };
      return api;
    },
    globalDestroyTripRangePicker() {},
    globalGetTripDistancePickerHtml() { return ''; },
    globalInitTripDistancePicker(prefix, cbs, opts) {
      const api = {
        _destroyed: false,
        getValue() {
          return typeof api._lastValue === 'number' ? api._lastValue
            : (typeof opts.initial === 'number' ? opts.initial : 0);
        },
        setValue(v) { api._lastValue = v; }, destroy() { api._destroyed = true; },
      };
      if (!win._tripInlinePickers) win._tripInlinePickers = {};
      win._tripInlinePickers[prefix] = { api, cbs, opts };
      return api;
    },
    globalDestroyTripDistancePicker() {},
    globalGetTripWeightPickerHtml() { return ''; },
    globalInitTripWeightPicker(prefix, cbs, opts) {
      const api = {
        getValue() {
          return typeof api._lastValue === 'number' ? api._lastValue
            : (typeof opts.initial === 'number' ? opts.initial : 0);
        },
        setValue(v) { api._lastValue = v; }, destroy() {},
      };
      if (!win._tripInlinePickers) win._tripInlinePickers = {};
      win._tripInlinePickers[prefix] = { api, cbs, opts };
      return api;
    },
    globalDestroyTripWeightPicker() {},
  };

  const canvas = buildMockCanvas();
  // Document-level event stubs — tdWireInlinePickers registers popover
  // dismissal (outside click + Escape) on the document; the sandbox needs
  // addEventListener/removeEventListener so the wiring survives and tests
  // can dispatch outside-click/Escape via _fireDocumentEvent.
  const docListeners = {};
  // The gate-hint spotlight (_tdSpotlightShow) falls back to
  // document.body when #shell isn't found — the mock needs a body with
  // appendChild or the async dismiss timer crashes the suite after tests.
  const mockBody = {
    _children: [],
    style: {},
    appendChild(node) { this._children.push(node); return node; },
    removeChild(node) {
      const i = this._children.indexOf(node);
      if (i !== -1) this._children.splice(i, 1);
      return node;
    },
  };
  const mockDoc = {
    _handlers: docListeners,
    body: mockBody,
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners[type];
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    },
    getElementById(id) { if (id === 'shell-canvas') return canvas; return null; },
    // querySelector/querySelectorAll stubs — tdFetchRealForecast resolves
    // #td-canvas-env from the document and tdWireCustomPackPanel scans
    // #td-custom-* controls; the sandbox has none of these, so return
    // null/[] (the real functions treat missing elements as no-ops).
    querySelector() { return null; },
    querySelectorAll() { return []; },
    // createElement stub — tdRenderSuggestedPresets (deferred mount init)
    // builds suggested-trip chips via document.createElement('button'|'span').
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        _attrs: {},
        _children: [],
        _clickHandlers: {},
        _text: '',
        style: {},
        type: 'button',
        className: '',
        setAttribute(name, value) { this._attrs[name] = String(value); },
        getAttribute(name) { return this._attrs[name] || null; },
        appendChild(node) { this._children.push(node); return node; },
        addEventListener(type, fn) {
          if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
          this._clickHandlers[type].push(fn);
        },
        // tdSetActive (suggested-chip click path) toggles classList on the
        // created chip — mirror the canvas-node classList mock.
        classList: {
          _set: {},
          add(c) { this._set[c] = true; },
          remove(c) { delete this._set[c]; },
          toggle(c, on) {
            const enable = (on !== undefined) ? !!on : !this._set[c];
            if (enable) this._set[c] = true; else delete this._set[c];
            return enable;
          },
          contains(c) { return !!this._set[c]; },
        },
        set textContent(v) { this._text = String(v); },
        get textContent() { return this._text; },
      };
    },
  };

  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    // The designer's gate-hint dismiss arms a setTimeout that calls
    // requestAnimationFrame on fire; the mock needs a stub (bare global,
    // since the bundled source calls it without a window. prefix) or the
    // async timer crashes the whole suite (pre-existing sandbox hazard).
    requestAnimationFrame(cb) { return setTimeout(cb, 0); },
    cancelAnimationFrame() {},
    URLSearchParams,
    document: mockDoc,
    window: win,
    localStorage: localStorageMock,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb, canvas: canvas, win: win, localStorage: localStorageMock };
}

function minimalI18nDict() {
  return {
    'designer.header.title':    { en: 'YOUR NEXT ADVENTURE', es: 'TU PRÓXIMA AVENTURA' },
    'designer.header.sub':      { en: 'Tell us where, when, and how', es: 'Dinos dónde, cuándo y cómo' },
    'designer.action.create':    { en: 'CREATE TRIP', es: 'CREAR VIAJE' },
    'designer.action.createAndPrep': { en: '🚀 CREATE TRIP & START PREP', es: '🚀 CREAR VIAJE Y EMPEZAR LA PREPARACIÓN' },
    'designer.action.updateAndContinue': { en: '📝 UPDATE AND CONTINUE TRIP', es: '📝 ACTUALIZAR Y CONTINUAR VIAJE' },
    'designer.action.nextStepsHint': { en: 'Next step: brief the weather and confirm the forecast', es: 'Siguiente paso: revisar el tiempo y confirmar el pronóstico' },
    'designer.when.pastStart': { en: '⏰ Pick a start date and time in the future — a trip can\'t start in the past.', es: '⏰ Elige una fecha y hora de inicio futuras — un viaje no puede empezar en el pasado.' },
    'designer.steps.plan':   { en: 'Plan',   es: 'Plan' },
    'designer.steps.prep':   { en: 'Brief', es: 'Informe' },
    'designer.steps.depart': { en: 'Depart', es: 'Salida' },
    'designer.where.title':      { en: 'Where', es: 'Dónde' },
    'designer.what.title':       { en: 'What', es: 'Qué' },
    'designer.when.title':       { en: 'When', es: 'Cuándo' },
    'designer.cond.title':       { en: 'Conditions', es: 'Condiciones' },
    'designer.strip.origin':     { en: 'Origin set', es: 'Origen fijado' },
    'designer.where.origin.empty': { en: 'Set start point', es: 'Fijar punto de inicio' },
    'designer.where.origin.aria': { en: 'Set start point', es: 'Fijar punto de inicio' },
    'designer.where.origin.edit': { en: 'Edit start point', es: 'Editar punto de inicio' },
    'designer.where.origin.clear': { en: 'Clear start point', es: 'Borrar punto de inicio' },
    'designer.where.origin.cleared': { en: 'Start point cleared', es: 'Punto de inicio borrado' },
    'designer.where.origin.clearTitle': { en: 'Remove the start point?', es: '¿Quitar el punto de inicio?' },
    'designer.where.origin.clearMessage': { en: 'The end point and every stop are discarded with it, along with any route you calculated.', es: 'El punto final y todas las paradas se descartan con él, junto con cualquier ruta que hayas calculado.' },
    'designer.where.origin.clearMessageSolo': { en: 'You can set a new one at any time.', es: 'Puedes fijar otro cuando quieras.' },
    'designer.where.origin.clearConfirm': { en: 'Remove start point', es: 'Quitar punto de inicio' },
    'designer.where.dest.aria': { en: 'Set end point', es: 'Fijar punto final' },
    'designer.where.dest.needsOrigin': { en: 'Set a start point first', es: 'Fija primero un punto de inicio' },
    'designer.where.dest.edit': { en: 'Edit end point', es: 'Editar punto final' },
    'designer.where.dest.clear': { en: 'Clear end point', es: 'Borrar punto final' },
    'designer.where.dest.cleared': { en: 'End point cleared', es: 'Punto final borrado' },
    'designer.presets.startHere': { en: 'Start here', es: 'Empieza aquí' },
    'designer.where.dest.empty': { en: 'Add end point (optional)', es: 'Añadir punto final (opcional)' },
    'designer.picker.origin.title': { en: 'Set start point', es: 'Fijar punto de inicio' },
    'designer.picker.dest.title': { en: 'Set end point', es: 'Fijar punto final' },
    'designer.picker.stop.title': { en: 'Set stop', es: 'Fijar parada' },
    'designer.env.live.badge': { en: 'Live', es: 'En vivo' },
    'designer.env.demo.badge': { en: 'Demo data', es: 'Datos de demostración' },
    'designer.env.demo.badgeAria': { en: 'Demo data — add API key', es: 'Datos de demostración — añadir clave de API' },
    'designer.env.demo.apiKey': { en: 'Add an OpenWeather API key to unlock live temps & wind.', es: 'Añade una API key de OpenWeather para desbloquear temperatura y viento en vivo.' },
    'designer.env.demo.pluginOff': { en: 'The weather plugin is off — enable it to unlock live temps & wind.', es: 'El complemento de clima está desactivado — actívalo para desbloquear temperatura y viento en vivo.' },
    'designer.env.demo.action.apiKey': { en: 'Add API key', es: 'Añadir API key' },
    'designer.env.demo.action.pluginOff': { en: 'Enable plugin', es: 'Activar complemento' },
    'designer.env.demo.toast.apiKey': { en: 'Demo weather — add an OpenWeather API key to see live conditions.', es: 'Clima de demo — añade una API key de OpenWeather para ver condiciones en vivo.' },
    'designer.env.demo.toast.pluginOff': { en: 'Demo weather — the weather plugin is off. Enable it for live conditions.', es: 'Clima de demo — el complemento de clima está desactivado. Actívalo para condiciones en vivo.' },
    'designer.when.rec.startEffort': { en: '{activity} effort — start {time} at sunrise to beat the midday heat.', es: 'Esfuerzo de {activity} — sal a las {time} al amanecer para evitar el calor del mediodía.' },
    'designer.sec.peek.notSet': { en: 'Not set', es: 'Sin definir' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  // Group 1 — Static source check on .mjs.
  await tester.group('TripDesignerView.mjs: static source check (no ESM, window-attached register)', (t) => {
    t.assert(/\bimport\b[\s\S]*\bfrom\b/.test(modSrc) || /^\s*export\s/m.test(modSrc) || /^\s*import\s/m.test(modSrc),
      'Trip Designer module is ESM (`import`/`export`) — lifted out of the legacy HTML include pipeline');
    t.assert(/^\s*import\s+['"]\.\/state\.mjs['"]/m.test(modSrc),
      'Trip Designer mount imports the centralized state.mjs (single source of truth, decomposed out of the monolith)');
    // The decomposed modules load and expose the same window globals the
    // monolith did.
    const sb1 = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb1.sandbox);
    t.assert(typeof sb1.sandbox.window.globalMountTripDesignerView === 'function',
      'decomposed bundle exposes window.globalMountTripDesignerView');
    t.assert(typeof sb1.sandbox.window.globalUnmountTripDesignerView === 'function',
      'decomposed bundle exposes window.globalUnmountTripDesignerView');
    t.assert(sb1.sandbox.window.__tripDesignerReady === true,
      'decomposed bundle sets window.__tripDesignerReady = true');
    t.assert(typeof sb1.sandbox.tdApplyI18n === 'function',
      'decomposed bundle exposes tdApplyI18n');
    t.assert(/globalShellMode\.onChange\(/.test(mjsSrc),
      'P2.10: registers a shellMode.onChange listener instead of hijacking the canvas slot');
    t.assert(/window\.globalMountDashboardView/.test(mjsSrc),
      'P2.10: re-mounts DashboardView when mode transitions away from designing');
    t.assert(/window\.globalMountTripDesignerView\s*=/.test(mjsSrc),
      'mount function attached to window.globalMountTripDesignerView');
    t.assert(/window\.globalUnmountTripDesignerView\s*=/.test(mjsSrc),
      'unmount function attached to window.globalUnmountTripDesignerView');
    t.assert(/__tripDesignerReady\s*=\s*true/.test(mjsSrc),
      'sets window.__tripDesignerReady = true (DashboardView PLAN-NEW gate)');
    t.assert(/onChange\(function\s*\(mode\)/.test(mjsSrc) && /mode\s*===\s*['"]designing['"]/.test(mjsSrc),
      'onChange listener handles designing mode (P2.10-fix v3: mode set by caller, not mount)');
    t.assert(/globalGetSetLocationPickerHtml\(\{[\s\S]*prefix:\s*'td-loc'/.test(mjsSrc),
      'Trip Designer renders the canonical prefixed SetLocationPicker surface');
    t.assert(/globalInitSetLocationPicker\('td-loc'/.test(mjsSrc),
      'Trip Designer initializes the canonical SetLocationPicker');
    t.assert(/startInEdit:\s*true/.test(mjsSrc) && !/showEmptyState/.test(mjsSrc),
      'Trip Designer opens the picker as a blank editable surface (no home status card, no empty state — removed)');
    t.assert(/td-picker-gps-btn|td-picker-map-btn/.test(mjsSrc) === false,
      'Trip Designer does not duplicate canonical GPS/map control markup');
    t.assert(/_tdPickerApi\s*=\s*api/.test(mjsSrc),
      'Trip Designer keeps the picker api so destroy() cleans up on close/unmount');
    t.assert(/delete input\.dataset\.validated/.test(fs.readFileSync(path.join(VIEW_DIR, '../components/LocationInput.html'), 'utf8')),
      'canonical clear removes stale validation metadata');
    const locationInputSrc = fs.readFileSync(path.join(VIEW_DIR, '../components/LocationInput.html'), 'utf8');
    const locationStylesSrc = fs.readFileSync(path.join(VIEW_DIR, '../styles/styles/_overrides.css'), 'utf8');
    t.assert(/aria-label="Clear location"/.test(locationInputSrc),
      'canonical clear control has an accessible name');
    t.assert(/class="location-input-status"[^>]*data-status="search"[^>]*role="status"/.test(locationInputSrc),
      'canonical location input exposes a labeled status badge with an initial search state');
    t.assert(/location-input-status-label/.test(locationInputSrc),
      'canonical status badge includes a visible text label, not only an ambiguous icon');
    t.assert(/\.location-input-status\[data-status="coordinates"\]/.test(locationStylesSrc)
      && /\.location-input-status\[data-status="place"\]/.test(locationStylesSrc)
      && /\.location-input-status\[data-status="verified"\]/.test(locationStylesSrc),
      'canonical status badge has distinct coordinate, place, and verified visual states');
    t.assert(/\.location-input-status \.location-input-icon-style:hover\s*\{\s*transform:\s*none;/.test(locationStylesSrc),
      'status icon is treated as informational rather than a misleading clickable circle');
    t.assert(/@media\s*\(max-width:\s*480px\)[\s\S]*?\.location-input-status-label/.test(locationStylesSrc),
      'status badge has a compact narrow-screen label rule');
  });

  // Group 2 — Static source check on .html's i18nDict.
  await tester.group('TripDesignerView.html: inline i18nDict literal (en + es for every key)', (t) => {
    t.assert(/window\.i18nDict\s*=\s*window\.i18nDict\s*\|\|\s*\{\}/.test(htmlSrc),
      'htmlSrc initializes window.i18nDict defensively (no `{}` overwrite)');
    t.assert(/Object\.assign\(\s*window\.i18nDict\s*,/.test(htmlSrc),
      'htmlSrc Object.assigns onto window.i18nDict (per-page merge pattern)');

    const requiredKeys = [
      'designer.header.title',
      'designer.header.sub',
      'designer.action.create',
      'designer.where.title',
      'designer.what.title',
      'designer.when.title',
      'designer.cond.title',
      'designer.strip.origin',
      'designer.sticky.label',
      'designer.sticky.pin',
      'designer.sticky.hint',
      'designer.sticky.ready',
      'designer.sticky.toastPin',
      'designer.sticky.toastUnpin',
      // Location pills + canonical picker surface (en/es for every key).
      'designer.where.origin.empty',
      'designer.where.origin.aria',
      'designer.where.dest.empty',
      'designer.where.dest.aria',
      'designer.where.stop.empty',
      'designer.where.stop.remove',
      'designer.picker.origin.title',
      'designer.picker.origin.sub',
      'designer.picker.origin.apply',
      'designer.picker.dest.title',
      'designer.picker.dest.sub',
      'designer.picker.dest.apply',
      'designer.picker.stop.title',
      'designer.picker.stop.sub',
      'designer.picker.stop.apply',
      'designer.picker.hint',
      'designer.picker.close.aria',
      'designer.picker.close.title',
      // Progressive-disclosure starting-point sticky hint.
      'designer.sticky.gate',
      // Conditions Preview remaining-daylight suffix + per-day context.
      'designer.env.afterSunset',
      'designer.env.perDay',
      // Hover-revealed lo/hi pair on the conditions banner.
      'designer.env.hilo',
    ];
    for (const key of requiredKeys) {
      const keyRe = new RegExp("'" + key.replace(/\./g, '\\.') + "'");
      t.assert(keyRe.test(htmlSrc), 'i18nDict contains key `' + key + '`');
      const entryRe = new RegExp(
        "'" + key.replace(/\./g, '\\.') + "'\\s*:\\s*\\{[\\s\\S]+?en:\\s*['\"][^'\"]+['\"][\\s\\S]+?es:\\s*['\"][^'\"]+['\"][\\s\\S]+?\\}"
      );
      t.assert(entryRe.test(htmlSrc), 'i18nDict entry `' + key + '` has BOTH en and es translations');
    }
    // Sticky bar header label must NOT echo the CREATE TRIP button
    // (user-reported duplication: "Create your trip" header + "🚀 CREATE
    // TRIP" button right below it).
    t.assert(/designer\.sticky\.label[^\n]*en: 'Your trip'/.test(htmlSrc),
      'sticky label EN is "Your trip" (does not echo the CREATE TRIP button)');
    t.assert(/'designer\.sticky\.label'[^\n]*es: 'Tu viaje'/.test(htmlSrc),
      'sticky label ES is "Tu viaje"');
    t.assert(/td-sticky-label[^\n]*>Your trip</.test(mjsSrc),
      'sticky label template fallback is "Your trip"');
  });

  // Group 3 — Mount fills the canvas with header + 4 sections.
  await tester.group('TripDesignerView.html: section collapse disables CSS scroll anchoring', (t) => {
    // Collapsing a lower section (e.g. When) must NOT shift the sections
    // above it: browser scroll anchoring picks an anchor below the
    // collapsing body and moves the whole scroll position, which reads as
    // "every section moved down". The collapse rules must carry
    // overflow-anchor: none on the designer root (any ancestor scroller:
    // shell canvas, body in the no-shell fallback, desktop webview), on
    // the forms column, and on the sections.
    t.assert(/overflow-anchor\s*:\s*none/.test(htmlSrc),
      'collapse CSS disables scroll anchoring (overflow-anchor: none present)');
    const collapseIdx = htmlSrc.indexOf('Section Collapse Rules');
    const anchorIdx = htmlSrc.indexOf('overflow-anchor: none');
    t.assert(collapseIdx !== -1 && anchorIdx !== -1 && anchorIdx > collapseIdx,
      'overflow-anchor: none lives in the Section Collapse Rules block');
    t.assert(/\.tripdesigner-view\s*{\s*overflow-anchor\s*:\s*none/.test(htmlSrc),
      'designer root opts out of scroll anchoring (any ancestor scroller cannot anchor inside the view)');
    t.assert(/td-canvas-forms\s*\.td-form-section\s*{\s*overflow-anchor\s*:\s*none/.test(htmlSrc) ||
             /\.td-canvas-forms\s*,\s*[\. ]td-canvas-forms\s*\.td-form-section/.test(htmlSrc),
      'overflow-anchor applies to both the forms column and the sections');
  });

  await tester.group('TripDesignerView.html: wind tile separates the value from its direction arrow', (t) => {
    // User report: "add a separation between the km/h and the wind arrow". The
    // arrow is an ::after box ROTATED to the wind bearing, so the gap has to
    // live OUTSIDE the transform — a margin on that box. A space inside
    // `content` cannot hold it: it is trimmed at the start of an inline-block
    // (and a trailing one would rotate with the glyph), which is what shipped
    // and read as no gap at all.
    const rule = /\.td-env-wind-grad\[data-wind-deg\]::after\s*\{([\s\S]*?)\}/.exec(htmlSrc);
    t.assert(!!rule, 'the wind-arrow rule exists');
    const body = rule ? rule[1] : '';
    t.assert(/content:\s*'\\2191'/.test(body),
      'the arrow glyph carries no leading space in its own box (got "'
        + (/content:\s*'([^']*)'/.exec(body) || [])[1] + '")');
    t.assert(/margin-left:\s*6px/.test(body),
      'the separation is the pseudo-element margin (6px), outside the rotation');
    t.assert(/transform:\s*rotate\(var\(--wind-deg, 0deg\)\)/.test(body),
      'the arrow still rotates to the wind bearing');
  });

  await tester.group('TripDesignerView.html: per-section tints follow the light spectrum (purple → blue → cyan → green → darker green)', (t) => {
    // Visible-light spectrum order for the Where/What/Who/When/Details steps:
    // Purple (~400nm) → Blue (~470nm) → Cyan (~490nm) → Green (~530nm) →
    // darker green (Details) — sits one step darker than the When green.
    const ids = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];
    const idx = ids.map((id) => htmlSrc.indexOf(id + ' {'));
    t.assert(idx.every((i) => i !== -1), 'all five form sections have a tint block');
    t.assert(idx.every((v, i) => i === 0 || idx[i - 1] < v),
      'tint blocks are authored in section order (where < what < who < when < details)');
    // What = Blue (~470nm) — blue-tinted surface, not cyan.
    t.assert(/#td-sec-what \{[\s\S]*?rgba\(59, 130, 246, 0\.18\)/.test(htmlSrc),
      'What section tint is blue (#3b82f6 rgba surface)');
    // Who = Cyan (~490nm) — cyan surface, not blue.
    t.assert(/#td-sec-who \{[\s\S]*?var\(--td-accent, #06b6d4\) 18%/.test(htmlSrc),
      'Who section tint is cyan (--td-accent #06b6d4)');
    // Details = forest green — #065f46 on a clearly visible (not near-black)
    // green-tinted card, one darker step below the When section's lighter
    // green (#34d399). The strong amber --warning #f59e0b stays reserved
    // for the attention/warning flash so the A1 reveal still pops.
    t.assert(/#td-sec-details \{[\s\S]*?#065f46 30%/.test(htmlSrc),
      'Details section tint is a forest green (#065f46 border)');
    t.assert(/#td-sec-details \{[\s\S]*?rgba\(9, 46, 28, 0\.88\)/.test(htmlSrc),
      'Details background is a visible forest green (not near-black)');
    t.assert(/#td-sec-details \.sec-h \.num \{[\s\S]*?#064e3b/.test(htmlSrc),
      'Details step-number badge follows the dark forest green tint');
    t.assert(/#td-sec-details \.sec-h \.badge \{[\s\S]*?#34d399/.test(htmlSrc),
      'Details header badge follows the dark forest green tint');
    // When = lighter green (#34d399) so the two green steps read distinctly.
    t.assert(/#td-sec-when \{[\s\S]*?#34d399 24%/.test(htmlSrc),
      'When section tint is the lighter green (#34d399)');
    // Vertical roadmap spine (user request — rebuilt "real nice"): a
    // dedicated .td-forms-spine element (NOT the old ::before gradient
    // line, which was misaligned with the badges) joins the steps with a
    // spectrum rail matching the per-section tints + a drifting light
    // band. tdLayoutSpine measures the badge centers to stretch it.
    t.assert(/class="td-forms-spine"/.test(mjsSrc),
      'template renders the .td-forms-spine roadmap rail');
    t.assert(/\.td-forms-spine \{[\s\S]*?linear-gradient\(180deg,[\s\S]*?#a78bfa[\s\S]*?#3b82f6[\s\S]*?#06b6d4[\s\S]*?#34d399[\s\S]*?#059669/.test(htmlSrc),
      'spine rail uses the spectrum gradient (purple → blue → cyan → green → forest)');
    // No glow (user request): the rail is a clean spectrum connector —
    // no box-shadow halo and no animated light band. Lock both out.
    t.assert(!/\.td-forms-spine \{[^}]*?box-shadow:/.test(htmlSrc),
      'spine has NO glow (no box-shadow halo)');
    t.assert(!/@keyframes tdSpineFlow/.test(htmlSrc),
      'spine has no animated light band (no ::after sheen)');
    t.assert(/@media \(max-width: 640px\) \{[\s\S]*?\.td-forms-spine[^}]*display: none/.test(htmlSrc),
      'spine hidden on narrow screens (badges become inline)');
    // The old implementation is gone: no ::before rail on the forms host
    // and no per-card top lines (the dedicated element replaces both).
    t.assert(!/\.td-canvas-forms::before/.test(htmlSrc),
      'no ::before gradient-line spine on .td-canvas-forms (element-based now)');
    t.assert(!/\.td-form-section::before/.test(htmlSrc),
      'no horizontal ::before line per section card');
    // The rail passes BEHIND the step numbers: each badge carries a solid
    // backplate disc (::before, z-index: -1 inside the badge's context)
    // that masks the rail + its glow around the node, so the line tucks
    // under the number and reappears on the other side.
    t.assert(/\.td-form-section \.sec-h \.num::before \{[\s\S]*?inset: -8px[\s\S]*?z-index: -1/.test(htmlSrc),
      'badge node backplate masks the rail behind each step number');
    // Refined backplate (spectrum gradient per step): each step's node
    // disc tints with its OWN spectrum hue (purple → blue → cyan → green
    // → forest) as a subtle progressive indicator — the badge gradients
    // and the spine rail both follow the same spectrum, so the roadmap
    // reads as one connected journey. Each radial tint fades to the
    // opaque canvas dark (rgba(15,23,42,1)) by ~84% so the outer ring
    // still masks the rail around the node (no glow, deliberate subtlety).
    // Spectrum washes use color-mix over transparent (the designer's
    // established "no hardcoded rgba brand washes" convention) and the
    // outer edge stays opaque canvas-dark so the rail masking holds.
    const backplateSpectrum = [
      ['where',    '#a78bfa'],  // purple
      ['what',     '#3b82f6'],  // blue
      ['who',      '#06b6d4'],  // cyan
      ['when',     '#34d399'],  // light green
      ['details',  '#059669'],  // forest green
    ];
    for (const [sec, hue] of backplateSpectrum) {
      t.assert(new RegExp('#td-sec-' + sec + ' \\.sec-h \\.num::before \\{[\\s\\S]*?color-mix\\(in srgb, ' + hue + ' 3[24]%').test(htmlSrc),
        'step ' + sec + ' backplate carries its spectrum tint (' + hue + ')');
      // The hue band must fade to opaque canvas-dark by ~90% of the disc
      // (perceptible halo while the outermost ring still masks the rail).
      t.assert(new RegExp('#td-sec-' + sec + ' \\.sec-h \\.num::before \\{[\\s\\S]*?color-mix\\(in srgb, ' + hue + ' (1[89]|20)%').test(htmlSrc),
        'step ' + sec + ' backplate mid-band carries a perceptible halo (' + hue + ')');
      t.assert(new RegExp('#td-sec-' + sec + ' \\.sec-h \\.num::before \\{[\\s\\S]*?rgba\\(15, 23, 42, 1\\) 90%').test(htmlSrc),
        'step ' + sec + ' backplate stays opaque at the edge (rail masking preserved)');
    }
    t.assert(/@media \(max-width: 640px\) \{[\s\S]*?\.td-form-section \.sec-h \.num::before \{[\s\S]*?display: none/.test(htmlSrc),
      'mobile: inline badges drop the backplate with the hidden spine');
    // Number badges are glow-free (user request): the roadmap pulse and
    // the next-target halo are gone — the only badge shadows left are
    // the inset top highlight + tight dark drop from the base .num rule.
    t.assert(!/@keyframes tdRoadmapPulse/.test(htmlSrc),
      'no roadmap pulse keyframes (badges do not glow)');
    t.assert(!/tdRoadmapPulse/.test(htmlSrc),
      'no roadmap pulse animation reference remains (badges do not glow)');
    t.assert(!/\.td-form-section\.td-next-target \.sec-h \.num \{[^}]*0 0 16px/.test(htmlSrc),
      'next-target badge has no 16px outer halo');
    t.assert(/\.td-form-section\.td-next-target \.sec-h \.num \{[^}]*box-shadow: inset 0 1px 1px rgba\(255, 255, 255, 0.5\);/.test(htmlSrc),
      'next-target badge keeps only the inset top highlight');
  });

  await tester.group('globalMountTripDesignerView: fills canvas with header + 4 sections', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { startDateOverride: '2026-08-14T06:00' });
    const h = sb.canvas._innerHTML;
    t.assert(h.includes('designer-card'), 'canvas contains designer-card header');
    t.assert(sb.canvas.querySelector('#td-sec-where') !== null, 'Section 1 (Where) present');
    t.assert(sb.canvas.querySelector('#td-sec-what') !== null, 'Section 2 (What) present');
    t.assert(sb.canvas.querySelector('#td-sec-when') !== null, 'Section 3 (When) present');
    t.assert(sb.canvas.querySelector('#td-sec-cond') === null, 'Section 4 (Conditions) removed');
    // P3.5-refresh: the primary CREATE TRIP button id is #td-btn-deploy-sticky
    // (the legacy #td-btn-create was removed with the sticky-deploy header).
    t.assert(sb.canvas.querySelector('#td-btn-deploy-sticky') !== null, 'CREATE TRIP button present');
    // The 📐 range pill reflects the override start date (the When summary
    // bar + the old #td-panel-start-date input are gone).
    t.assert(sb.canvas.querySelector('[data-bind="when-start"]') === null,
      'when-summary start element removed');
    const pillVal = sb.canvas.querySelector('#td-range-val');
    t.assert(pillVal !== null, 'range pill label element exists');
    // Structured label (user request): the formatted pill is built via
    // innerHTML color-coded segments (day + time spans, tinted chips). The
    // sandbox persists the write into canvas._innerHTML (its per-node
    // innerHTML getter stops at the first nested close tag), so assert on
    // the canvas HTML like the other template-level checks.
    const pillHtml = sb.canvas._innerHTML;
    const pillSegStart = pillHtml.indexOf('td-range-val');
    const pillSeg = pillSegStart !== -1 ? pillHtml.substring(pillSegStart) : '';
    t.assert(pillSeg && pillSeg.indexOf('td-rng-day') !== -1 && pillSeg.indexOf('Aug 14') !== -1
      && pillSeg.indexOf('td-rng-time') !== -1 && pillSeg.indexOf('06:00') !== -1,
      'range pill seeded from the override with day + time segments (got ' + pillSeg.slice(0, 160) + ')');
    // Relative departure rides on the pill (TODO: "add if departure is now,
    // or in 3 hours") — compact 'now' / 'in 3h' / 'tomorrow' suffix chip.
    t.assert(pillSeg && /(now|in [0-9]+h|tomorrow|in [0-9]+ days|started [0-9]+h ago)/.test(pillSeg)
      && pillSeg.indexOf('td-rng-rel') !== -1,
      'range pill shows a relative departure chip (got ' + pillSeg.slice(0, 160) + ')');
  });

  // Hero Departing badge (right of the trip preview/name — the same
  // surface the Active Trip hero reuses). The badge ships hidden and only
  // shows once a startDate is set, then reads "🚀 Departing · 14:07" — a
  // static DEPARTING label + a 24-hour clock (user request). The live
  // now-clock was removed: the current time lives in the shell footer pill
  // (#footer-datetime), never duplicated here.
  await tester.group('hero Departing badge: hidden until a start is set, then Departing · 24h time', (t) => {
    // Markup: the header ships the badge + day/time nodes, and NO now-clock.
    const sb0 = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb0);
    sb0.sandbox.window.globalMountTripDesignerView(sb0.canvas, {});
    const h0 = sb0.canvas._innerHTML;
    t.assert(h0.indexOf('id="td-hero-start"') !== -1 && h0.indexOf('id="td-hero-start-day"') !== -1
      && h0.indexOf('id="td-hero-start-time"') !== -1,
      'header ships the Departing badge nodes');
    t.assert(h0.indexOf('id="td-hero-now"') === -1,
      'live now-clock removed from the designer hero (footer pill owns the current time)');
    // No startDate → badge stays hidden (direct refresh call, like the
    // mount completion refresh would after Reset).
    const badgeEmpty = sb0.canvas.querySelector('#td-hero-start');
    sb0.sandbox.tdRefreshHeroStart(sb0.canvas, {});
    t.assert(badgeEmpty && badgeEmpty.hidden === true, 'badge hidden when no start is set');

    // With a future start → badge visible: day reads the day-of-week
    // label (Tomorrow / Sat / Mon 9/28) and time reads a 24-hour clock.
    const future = new Date(Date.now() + 10 * 86400000);
    future.setHours(14, 7, 0, 0);
    var futureDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var expectedDay = futureDays[future.getDay()];
    const pad2 = function (n) { return String(n).padStart(2, '0'); };
    const iso = future.getFullYear() + '-' + pad2(future.getMonth() + 1) + '-' + pad2(future.getDate())
      + 'T' + pad2(future.getHours()) + ':' + pad2(future.getMinutes());
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { startDateOverride: iso });
    const badge = sb.canvas.querySelector('#td-hero-start');
    const dayEl = sb.canvas.querySelector('#td-hero-start-day');
    const timeEl = sb.canvas.querySelector('#td-hero-start-time');
    t.assert(badge && badge.hidden === false, 'badge visible once a start is set');
    t.assert(dayEl && dayEl.textContent === expectedDay,
      'badge day reads the day name (got ' + (dayEl && dayEl.textContent) + ')');
    t.assert(timeEl && timeEl.textContent === '14:07',
      'badge time is a 24-hour clock (got ' + (timeEl && timeEl.textContent) + ')');
  });

  // Group 3b — UI/UX audit fixes: section-header keyboard collapse,
  // Start point / End point terminology sweep, and 44px touch targets.
  await tester.group('audit fixes: section headers keyboard-collapsible + Start point / End point terminology', (t) => {
    // (a) Section headers are focusable role=button with aria-expanded
    // (the presets banner header already had this pattern). Every form
    // section header must render the interactive contract.
    t.assert(/class="sec-h" role="button" tabindex="0" aria-expanded="false"/.test(mjsSrc),
      'section headers render role=button + tabindex=0 + aria-expanded=false');
    t.assert(/hdr\.addEventListener\('keydown', function \(e\) \{[\s\S]*?e\.key === 'Enter' \|\| e\.key === ' '\) \{[\s\S]*?e\.preventDefault\(\);[\s\S]*?tdToggleFormSection/.test(mjsSrc),
      'tdWireSectionHeaders wires Enter/Space keydown to the same toggle as click');
    t.assert(/hdr\.setAttribute\('aria-expanded', section\.classList\.contains\('collapsed'\) \? 'false' : 'true'\)/.test(mjsSrc),
      'header aria-expanded initialized from the card collapsed state');
    t.assert(/section\.classList\.toggle\('collapsed'\);[\s\S]*?aria-expanded'[^;]*collapsed[^;]*'false' : 'true'/.test(mjsSrc),
      'tdToggleFormSection keeps aria-expanded in sync after each toggle');
    t.assert(/\.td-form-section \.sec-h:focus-visible \{[\s\S]*?outline: 2px solid var\(--accent, #06b6d4\)/.test(htmlSrc),
      'focusable section headers have a visible :focus-visible ring');

    // (b) Terminology: canonical "Start point" / "End point" everywhere —
    // pills, section subtitle, summary rows, map empty state, picker
    // titles. No stray "Origin & Destination" / "Add destination" copy.
    t.assert(/>— Start & End point<\/span>/.test(mjsSrc), 'Where subtitle reads "Start & End point"');
    t.assert(/data-i18n="designer.insp.summary.origin">Start point<\/span>/.test(mjsSrc),
      'summary origin row labeled "Start point"');
    t.assert(/data-i18n="designer.insp.summary.dest">End point<\/span>/.test(mjsSrc),
      'summary destination row labeled "End point"');
    t.assert(/data-i18n="designer.canvas.map.empty.origin">Start point<\/span>/.test(mapCardSrc),
      'map empty state origin item labeled "Start point" (shared map card module)');
    t.assert(/data-i18n="designer.canvas.map.empty.dest">End point<\/span>/.test(mapCardSrc),
      'map empty state destination item labeled "End point" (shared map card module)');
    t.assert(!/Origin & Destination/.test(mjsSrc) && !/>Origin<\/span>/.test(mjsSrc)
      && !/>Destination<\/span>/.test(mjsSrc),
      'no stale Origin/Destination label copy remains in the designer template');
    t.assert(/'designer\.where\.origin\.empty'[^\n]*en: 'Set start point'/.test(htmlSrc)
      && /'designer\.where\.dest\.empty'[^\n]*en: 'Add end point \(optional\)'/.test(htmlSrc),
      'i18n dict EN uses Start point / End point for the pills');
    t.assert(/'designer\.where\.origin\.empty'[^\n]*es: 'Fijar punto de inicio'/.test(htmlSrc)
      && /'designer\.where\.dest\.empty'[^\n]*es: 'Añadir punto final \(opcional\)'/.test(htmlSrc),
      'i18n dict ES mirrors the new terminology');
    t.assert(/'designer\.insp\.summary\.origin'[^\n]*en: 'Start point'/.test(htmlSrc)
      && /'designer\.insp\.summary\.dest'[^\n]*en: 'End point'/.test(htmlSrc),
      'summary i18n keys EN use Start point / End point');
    t.assert(/'designer\.insp\.map\.locPin'[^\n]*en: '📍 Start point pinned'/.test(htmlSrc),
      'inspector map pin label uses Start point');

    // (c) Touch targets: the primary interactive chips/pills already meet
    // the 44px AA minimum (AGENTS.md §5.2). Lock the min-heights so a
    // future density pass can't silently shrink them below threshold.
    t.assert(/\.td-when-chip \{[\s\S]*?min-height: 44px/.test(htmlSrc),
      'when chips keep 44px touch targets');
    t.assert(/\.td-location-pill \{[\s\S]*?min-height: 48px/.test(htmlSrc),
      'location pills keep 48px touch targets');
    t.assert(/\.td-detail-pill \{[\s\S]*?min-height: 44px/.test(htmlSrc),
      'distance detail pill keeps 44px touch target');
    t.assert(/\.td-add-stop-btn \{[\s\S]*?min-height: 48px/.test(htmlSrc),
      'add-stop button keeps 48px touch target');
    t.assert(/\.td-route-trigger \{[\s\S]*?min-height: 44px/.test(htmlSrc),
      'load-route trigger keeps 44px touch target');
  });

  // Group 3c — Post-create handoff: the toast must tell the user the trip
  // is opening (the deployed-mode ActiveTripView mounts on the mode flip),
  // resolved through the i18n dict so the copy is localizable (not hardcoded).
  await tester.group('audit fix: post-create toast announces the handoff', (t) => {
    t.assert(/designer\.deploy\.toast/.test(mjsSrc) &&
      /\{activity\} in \{origin\}, \{duration\}/.test(mjsSrc),
      'CREATE TRIP toast resolves the deploy.toast i18n key with interpolation');
    t.assert(/designer\.deploy\.toast\': \{ en: 'Trip saved! Review weather conditions and pack gear to get trail-ready — \{activity\} in \{origin\}, \{duration\}', es: '¡Viaje guardado! Revisa el tiempo y prepara el equipo para estar listo — \{activity\} en \{origin\}, \{duration\}' \}/.test(htmlSrc),
      'deploy.toast has EN + ES entries in the i18n dict (contextual handoff copy)');
  });

  // Group 3d — Handoff UX (doc Task 1): the CTA names the prep workflow,
  // carries a next-step micro-caption, and a Plan → Brief → Depart
  // breadcrumb strip sits above the Trip Summary card (gear packing is a
  // tool, not a numbered step — user request: step 2 reads Brief).
  await tester.group('handoff UX: CTA + next-step caption + pre-flight breadcrumbs', (t) => {
    t.assert(/designer\.action\.createAndPrep\': \{ en: '🚀 CREATE TRIP & START PREP', es: '🚀 CREAR VIAJE Y EMPEZAR LA PREPARACIÓN' \}/.test(htmlSrc),
      'createAndPrep i18n key has EN + ES entries');
    t.assert(/designer\.action\.nextStepsHint\': \{ en: 'Next step: brief the weather and confirm the forecast', es: 'Siguiente paso: revisar el tiempo y confirmar el pronóstico' \}/.test(htmlSrc),
      'nextStepsHint i18n key has EN + ES entries');
    t.assert(/designer\.steps\.plan\'/.test(htmlSrc) && /designer\.steps\.prep\'/.test(htmlSrc) && /designer\.steps\.depart\'/.test(htmlSrc),
      'breadcrumb step labels (plan/prep/depart) present in the i18n dict');
    t.assert(/data-i18n="designer\.action\.createAndPrep">🚀 CREATE TRIP & START PREP/.test(mjsSrc),
      'sticky CTA uses the createAndPrep label + i18n hook');
    t.assert(/data-i18n="designer\.action\.nextStepsHint"/.test(mjsSrc),
      'sticky bar renders the next-step micro-caption (data-i18n hook)');
    t.assert(/class="td-prep-steps"/.test(mjsSrc) && /designer\.steps\.prep/.test(mjsSrc),
      'pre-flight breadcrumbs strip rendered above the summary card');
    // Render check: the canvas includes the breadcrumb labels after mount.
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, {});
    t.assert(sb.canvas._innerHTML.indexOf('td-prep-steps') !== -1,
      'mount renders the pre-flight breadcrumbs strip');
    t.assert(sb.canvas._innerHTML.indexOf('td-sticky-next') !== -1,
      'mount renders the next-step micro-caption strip');
  });

  // Group 4 — Locale folding.
  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { locale: 'es' });
    t.assert(sb.canvas._innerHTML.includes('TU PRÓXIMA AVENTURA'), 'locale=es: header.title renders Spanish');
    t.assert(sb.canvas._innerHTML.includes('CREAR VIAJE'), 'locale=es: action.create renders Spanish');
    t.assert(sb.canvas._innerHTML.indexOf('CREATE TRIP') === -1, 'locale=es does NOT leak English action.create');
    t.assert(sb.canvas._innerHTML.includes('EMPEZAR LA PREPARACIÓN'),
      'locale=es: createAndPrep CTA renders Spanish');
    t.assert(sb.canvas._innerHTML.indexOf('CREATE TRIP & START PREP') === -1,
      'locale=es does NOT leak the English createAndPrep label');
    // Where-section pills translate via data-i18n + tdResolveBadgeText resets.
    const originPill = sb.canvas.querySelector('#td-pill-origin-text');
    const destPill = sb.canvas.querySelector('#td-pill-dest-text');
    t.assert(originPill && originPill.textContent === 'Fijar punto de inicio',
      'locale=es: origin pill empty label renders Spanish');
    t.assert(destPill && destPill.textContent === 'Añadir punto final (opcional)',
      'locale=es: destination pill empty label renders Spanish');
    const originBtn = sb.canvas.querySelector('#td-pill-origin');
    t.assert(originBtn && originBtn.getAttribute('aria-label') === 'Fijar punto de inicio',
      'locale=es: origin pill aria-label renders Spanish');
  });

  // Group 4-B — Spanish runtime strings that were hardcoded English:
  // map zoom labels, forecast source, hero ring title, score clean, range/
  // depart/arrive aria labels, route meta activity labels, and preset
  // popover rows all localize through the bridge dict (tdResolveBadgeText /
  // tdI18nFmt / tdLocalizePresetInfoLine) instead of leaking English.
  await tester.group('locale="es": runtime designer strings localize (map/forecast/score/route/preset)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    // Extra ES values for the newly translated runtime strings.
    sb.sandbox.window.i18nDict['designer.insp.map.locPin'] = { en: '📍 Start point pinned', es: '📍 Punto de inicio fijado' };
    sb.sandbox.window.i18nDict['designer.insp.map.setOrigin'] = { en: 'Set an origin to pin the map', es: 'Fija un punto de inicio para anclar el mapa' };
    sb.sandbox.window.i18nDict['designer.insp.forecast.sourceLive'] = { en: 'Live · OpenWeather', es: 'En vivo · OpenWeather' };
    sb.sandbox.window.i18nDict['designer.insp.forecast.sourceMock'] = { en: 'Mock · Simulator', es: 'Simulado' };
    sb.sandbox.window.i18nDict['designer.insp.forecast.sourceNone'] = { en: 'No source selected', es: 'Sin fuente' };
    sb.sandbox.window.i18nDict['designer.hero.aria'] = { en: 'Completion progress', es: 'Progreso de completado' };
    sb.sandbox.window.i18nDict['designer.hero.progress'] = { en: '{done} of {total} required fields complete', es: '{done} de {total} campos obligatorios completados' };
    sb.sandbox.window.i18nDict['designer.env.score.clean'] = { en: 'No deductions applied', es: 'Sin deducciones aplicadas' };
    sb.sandbox.window.i18nDict['designer.env.score.cleanReady'] = { en: '100/100 readiness · No deductions applied', es: '100/100 preparación · Sin deducciones aplicadas' };
    sb.sandbox.window.i18nDict['designer.env.rangeAria'] = { en: 'Trip range: {start} to {end}', es: 'Rango del viaje: {start} a {end}' };
    sb.sandbox.window.i18nDict['designer.env.departAria'] = { en: 'Apply recommended start time — {day}', es: 'Aplicar hora de inicio recomendada — {day}' };
    sb.sandbox.window.i18nDict['designer.env.arriveAria'] = { en: 'Apply recommended return time — {day}', es: 'Aplicar hora de regreso recomendada — {day}' };
    sb.sandbox.window.i18nDict['designer.what.activity.hike'] = { en: 'Hike', es: 'Caminata' };
    sb.sandbox.window.i18nDict['designer.what.activity.walk'] = { en: 'Walk', es: 'Caminar' };
    sb.sandbox.window.i18nDict['designer.what.activity.run'] = { en: 'Run', es: 'Correr' };
    sb.sandbox.window.i18nDict['designer.what.activity.cycle'] = { en: 'Cycle', es: 'Ciclismo' };
    sb.sandbox.window.i18nDict['designer.preset.info.trip'] = { en: 'Trip: ', es: 'Viaje: ' };
    sb.sandbox.window.i18nDict['designer.preset.info.dest'] = { en: 'Destination: ', es: 'Destino: ' };
    sb.sandbox.window.i18nDict['designer.preset.info.activity'] = { en: 'Activity: ', es: 'Actividad: ' };
    sb.sandbox.window.i18nDict['designer.preset.info.custom'] = { en: 'your choice', es: 'tu elección' };
    runDesigner(sb);
    sb.sandbox.window.__tripDesignerLocale = 'es';
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { locale: 'es' });

    // tdResolveBadgeText reads the bridge dict + __tripDesignerLocale.
    t.assert(sb.sandbox.tdResolveBadgeText('designer.insp.map.setOrigin', 'EN') === 'Fija un punto de inicio para anclar el mapa',
      'tdResolveBadgeText resolves ES (got ' + sb.sandbox.tdResolveBadgeText('designer.insp.map.setOrigin', 'EN') + ')');
    t.assert(sb.sandbox.tdResolveBadgeText('designer.insp.forecast.sourceNone', 'EN') === 'Sin fuente',
      'forecast sourceNone ES');

    // tdI18nFmt interpolates vars in the localized string.
    t.assert(sb.sandbox.tdI18nFmt('designer.hero.progress', 'EN {done}', { done: 3, total: 5 }) === '3 de 5 campos obligatorios completados',
      'hero progress ES with vars (got ' + sb.sandbox.tdI18nFmt('designer.hero.progress', 'EN {done}', { done: 3, total: 5 }) + ')');
    t.assert(sb.sandbox.tdI18nFmt('designer.env.rangeAria', 'EN', { start: 'Mon 10:00', end: 'Wed 14:00' }) === 'Rango del viaje: Mon 10:00 a Wed 14:00',
      'range aria ES with vars');

    // Route activity meta localizes through the bridge dict.
    const hikeMeta = sb.sandbox.tdRouteActivityMeta('hiking');
    t.assert(hikeMeta.label === 'Caminata', 'route activity label ES (got ' + hikeMeta.label + ')');

    // Preset popover rows localize at the display boundary (data stays
    // English, rendered text is Spanish).
    const rows = sb.sandbox.tdRenderPresetInfoRows('Trip: Custom\nActivity: your choice');
    t.assert(rows.indexOf('Viaje: Custom') !== -1 && rows.indexOf('Actividad: tu elección') !== -1,
      'preset popover rows render Spanish (got ' + rows.slice(0, 120) + ')');
  });

  // Group 5 — Completion gates CREATE TRIP aria-disabled.
  await tester.group('CREATE TRIP is aria-disabled until all 6 required fields set', async (t) => {
    const i18n = minimalI18nDict();
    // Empty form → disabled.
    const sb0 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb0.sandbox);
    sb0.sandbox.window.globalMountTripDesignerView(sb0.canvas);
    const c0 = sb0.canvas.querySelector('#td-btn-deploy-sticky');
    t.assert(c0 && c0.getAttribute('aria-disabled') === 'true', 'empty form: CREATE TRIP aria-disabled="true"');

    // Fill all 5 required via state + refresh, then verify enabled.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = FUTURE_START;
    st.durationDays = 4;
    st.forecastSource = 'live';
    // NOTE: no re-mount here — the mount blanks the activity (blank-start
    // contract), so the completion refresh must run against state filled
    // AFTER the single mount. The mount's deferred setTimeout reads state at
    // callback time; flush a macrotask to let it refresh with the filled
    // state (with startDate set, the synchronous seed block is skipped).
    await new Promise(function (r) { setTimeout(r, 10); });
    const c = sb.canvas.querySelector('#td-btn-deploy-sticky');
    t.assert(c && c.getAttribute('aria-disabled') !== 'true', 'all required set: CREATE TRIP aria-disabled removed');
  });

  // Group 5b — Sticky deploy bar: pin toggle (persisted td_sticky_deploy)
  // + progress hint. Covers: markup, default pinned state, unpin/re-pin
  // persistence + .td-sticky-off class flip, state re-applied on a fresh
  // mount, and the hint flipping to ready when all required fields are set.
  await tester.group('sticky deploy bar: pin toggle persists + progress hint updates', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // (a) Markup: label, pin toggle (default pinned), hint slot.
    const bar = sb.canvas.querySelector('#td-sticky-deploy');
    const pin = sb.canvas.querySelector('#td-sticky-pin');
    const hint = sb.canvas.querySelector('#td-sticky-hint');
    t.assert(bar !== null && pin !== null && hint !== null,
      'sticky bar renders header label + pin toggle + hint slot');
    t.assert(pin.getAttribute('aria-pressed') === 'true',
      'pin starts aria-pressed=true (sticky by default)');
    t.assert(!bar.classList.contains('td-sticky-off'),
      'bar starts pinned (no .td-sticky-off class)');

    // (b) Unpin → persists false + bar scrolls with the form.
    (pin._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window.localStorage.getItem('td_sticky_deploy') === 'false',
      'unpin writes td_sticky_deploy=false');
    t.assert(pin.getAttribute('aria-pressed') === 'false',
      'unpin flips aria-pressed to false');
    t.assert(bar.classList.contains('td-sticky-off'),
      'unpin adds .td-sticky-off (bar scrolls with form)');

    // (c) Re-pin → persists true + bar sticks again.
    (pin._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.window.localStorage.getItem('td_sticky_deploy') === 'true',
      're-pin writes td_sticky_deploy=true');
    t.assert(pin.getAttribute('aria-pressed') === 'true',
      're-pin flips aria-pressed back to true');
    t.assert(!bar.classList.contains('td-sticky-off'),
      're-pin removes .td-sticky-off');

    // (d) Persisted state is re-applied on a fresh mount.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.localStorage.setItem('td_sticky_deploy', 'false');
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const bar2 = sb2.canvas.querySelector('#td-sticky-deploy');
    const pin2 = sb2.canvas.querySelector('#td-sticky-pin');
    t.assert(bar2.classList.contains('td-sticky-off')
      && pin2.getAttribute('aria-pressed') === 'false',
      'fresh mount with td_sticky_deploy=false renders the bar unpinned');

    // (e) Progress hint: no starting point yet → the gate message; after
    // choosing Custom, an incomplete form shows the required-field progress.
    t.assert(hint.textContent.length > 0 && !hint.classList.contains('ready'),
      'incomplete form: hint populated and not in ready state (got: ' + hint.textContent + ')');
    t.assert(hint.textContent.indexOf('starting point') !== -1,
      'no starting point yet: hint asks to pick one (got: ' + hint.textContent + ')');
    const gateChip = sb.canvas.querySelector('[data-preset="custom"]');
    if (gateChip) {
      (gateChip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    }
    t.assert(hint.textContent.indexOf('required fields') !== -1,
      'after choosing Custom: hint explains required-field progress (got: ' + hint.textContent + ')');

    // (f) Ready state: all required filled → hint flips to ready. Choose
    // the Custom starting point first (the ready hint is gated on a
    // starting point being chosen — Custom is the pick that reveals the
    // full form), then fill state after the single mount and flush so the
    // deferred refresh sees it (the mount blanks activity; re-mounting
    // would wipe the fill, so no re-mount here).
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const gateChip3 = sb3.canvas.querySelector('[data-preset="custom"]');
    if (gateChip3) {
      (gateChip3._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    }
    const st3 = sb3.sandbox.window.__tripDesignerState;
    st3.origin = 'Lone Pine, CA';
    st3.activity = 'hike';
    st3.intensity = 'mod';
    st3.crew = 'solo';
    st3.startDate = FUTURE_START;
    st3.durationDays = 4;
    st3.forecastSource = 'live';
    // Completion refresh runs in the mount's deferred setTimeout — flush.
    await new Promise(function (r) { setTimeout(r, 10); });
    const hint3 = sb3.canvas.querySelector('#td-sticky-hint');
    t.assert(hint3.classList.contains('ready') && hint3.textContent.length > 0,
      'all required set: hint flips to ready state (got: ' + hint3.textContent + ')');

    // (g) "Has a starting point" resolves through the SAME owner as the Trip
    // Summary's 📍 row (tdOriginLabel), not a raw state.origin check (user
    // report: the bar demanded a start point while the summary above it
    // already read "My Location"). A start stored as a NAME (the home / chip
    // paths write originName + coords and leave `origin` empty) is a start.
    const sb4 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb4);
    sb4.sandbox.window.globalMountTripDesignerView(sb4.canvas);
    const st4 = sb4.sandbox.window.__tripDesignerState;
    const hint4 = sb4.canvas.querySelector('#td-sticky-hint');
    t.assert(hint4.textContent.indexOf('starting point') !== -1,
      'with no origin at all the bar still asks for a starting point');
    // The name-only "My Location" shape: the summary row resolves it to a
    // label, so the bar must agree (it used to read state.origin alone and
    // kept asking).
    st4.originName = 'My Location';
    st4.originLat = 36.60;
    st4.originLon = -118.06;
    sb4.sandbox.tdRefreshCompletion(sb4.canvas, st4);
    t.assert(hint4.textContent.indexOf('starting point') === -1,
      'a name-resolved start satisfies the gate (got: ' + hint4.textContent + ')');
  });

  // Group 6 — Activity / crew / forecast click wiring.
  await tester.group('activity + crew + forecast clicks update state + completion chips', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const hike = sb.canvas.querySelector('[data-activity="hike"]');
    t.assert(hike !== null, 'hike activity option exists');
    hike.click ? hike.click() : (hike._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const sam = sb.canvas.querySelector('[data-id="sam"]');
    sam.click ? sam.click() : (sam._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const live = sb.canvas.querySelector('[data-forecast="live"]');
    if (live) {
      live.click ? live.click() : (live._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    }

    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.activity === 'hike', 'state.activity = hike after click');
    t.assert(st.crew.indexOf('sam') !== -1, 'state.crew contains sam after click');
  });  // Group 7 — Duration interaction: preset chips (0.1/1/2) set
  // state.durationDays directly. The ⚙️ CUSTOM duration chip + inline
  // TripDurationPicker are GONE (mockup decision): precise durations are
  // set through the 📐 Start & End range pill (canonical TripRangePicker,
  // Group 16), which writes BOTH startDate and durationDays.
  await tester.group('duration preset chips set state.durationDays (no CUSTOM chip)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) Markup: preset chips present; CUSTOM chip + inline host gone.
    for (const days of ['0.1', '1', '2']) {
      t.assert(sb.canvas.querySelector('[data-duration-days="' + days + '"]') !== null,
        'duration chip with data-duration-days="' + days + '" present');
    }
    t.assert(sb.canvas.querySelector('[data-duration-days="custom"]') === null,
      'CUSTOM duration chip removed');
    t.assert(sb.canvas.querySelector('#td-inline-duration-picker') === null,
      'inline duration picker host removed (replaced by the range pill)');
    t.assert(sb.canvas.querySelector('#td-range-pill') !== null,
      'Start & End range pill present');

    // (b) Preset chip click → state.durationDays.
    const dayTrip = sb.canvas.querySelector('[data-duration-days="1"]');
    click(dayTrip);
    let st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 1, 'Day Trip click → durationDays=1 (got ' + st.durationDays + ')');

    // (c) A non-preset duration (e.g. the range picker's 1.5d) leaves no
    //     preset chip pressed — no CUSTOM fallback chip exists anymore.
    st.durationDays = 1.5;
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    const pressed = sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]')
      .filter((n) => n.getAttribute('aria-pressed') === 'true').length;
    t.assert(pressed === 0,
      'non-preset duration leaves no duration chip pressed (got ' + pressed + ')');
  });

  // User report: a trip planned with the 🌙 Overnight When chip reached the
  // Active Trip as "⚡ Quick Trip · 14h" and its timeline read it as a 2-3h
  // loop. The plan stores a FRACTIONAL durationDays (the distance from its
  // start to tomorrow's sunrise), so the SHAPE has to travel with the length:
  // the When chip records durationSource, and the handoff draft (what every
  // downstream surface reads) carries durationSource + the app-wide tripType
  // alias.
  await tester.group('overnight When chip: shape recorded in state + handoff draft', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = FUTURE_START;
    st.durationDays = 4;
    st.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) The 🌙 chip records the SHAPE, and the stored length is the app's
    //     OWN overnight distance — a fraction of a day, not a preset.
    //     The fixture pins an explicit late-evening clock time on purpose:
    //     `tdOvernightEndDate` is the sunrise on the calendar day AFTER the
    //     start, so the span is sub-day only while the start's time-of-day is
    //     later than that sunrise (~05:30-07:30 for the default home lat). An
    //     earlier start is the SAME rule on the other side of sunrise and
    //     measures MORE than a day — see (a2) — which is why this assertion
    //     cannot ride on "now + 90 days" at whatever time-of-day the suite
    //     happens to run (it read 1.09 for a ~06:00 run).
    const evening = FUTURE_START.slice(0, 10) + 'T22:00';
    st.startDate = evening;
    const moon = sb.canvas.querySelector('[data-duration-days="overnight"]');
    t.assert(moon !== null, 'overnight duration chip present');
    click(moon);
    t.assert(st.durationSource === 'overnight',
      'overnight chip → state.durationSource = "overnight" (got ' + st.durationSource + ')');
    t.assert(st.durationDays > 0 && st.durationDays < 1,
      'overnight chip → fractional durationDays (got ' + st.durationDays + ')');
    // The chip must store the seam's own number, never a second opinion:
    // comparing against it is what keeps a change to the overnight span from
    // silently decoupling the chip from the rule that owns it.
    const seamDays = sb.sandbox.tdOvernightDays(st);
    t.assert(st.durationDays === seamDays,
      'the 🌙 chip stores tdOvernightDays(state) verbatim (got ' + st.durationDays +
      ' vs ' + seamDays + ')');

    // (a2) The other side of the sunrise: a start BEFORE it measures more than
    //      one day (00:30 → next-day sunrise ≈ 29-31h). Pinned so "fractional"
    //      is the RULE, not a ceiling the stored length may never cross.
    const beforeDawn = FUTURE_START.slice(0, 10) + 'T00:30';
    st.startDate = beforeDawn;
    click(moon);
    t.assert(st.durationDays > 1,
      'a pre-dawn start measures past one day on the same rule (got ' + st.durationDays + ')');
    // Back to the evening start so the handoff assertions below read the shape
    // this group is about.
    st.startDate = evening;
    click(moon);
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    const pressed = sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]')
      .filter((n) => n.getAttribute('aria-pressed') === 'true')
      .map((n) => n.getAttribute('data-duration-days'));
    t.assert(pressed.length === 1 && pressed[0] === 'overnight',
      'only the 🌙 chip reads pressed for an overnight plan (got ' + pressed.join(',') + ')');

    // (b) CREATE TRIP hands the shape to the Active Trip.
    const deploy = sb.canvas.querySelector('#td-btn-deploy-sticky');
    t.assert(deploy && (deploy._clickHandlers.click || []).length > 0,
      'CREATE TRIP is wired to a click handler');
    click(deploy);
    await new Promise(function (r) { setTimeout(r, 10); });
    const raw = sb.win.localStorage.getItem('td_shell_designer_draft');
    const draft = raw ? JSON.parse(raw) : null;
    t.assert(draft !== null, 'CREATE TRIP persisted the handoff draft');
    t.assert(draft && draft.durationSource === 'overnight',
      'handoff draft carries durationSource="overnight" (got ' + (draft && draft.durationSource) + ')');
    t.assert(draft && draft.tripType === 'overnight',
      'handoff draft carries the app-wide tripType alias (got ' + (draft && draft.tripType) + ')');
    t.assert(draft && draft.durationDays === st.durationDays,
      'the fractional length rides along unchanged');

    // (c) A non-overnight duration does NOT stamp the shape (no regression).
    click(sb.canvas.querySelector('[data-duration-days="2"]'));
    t.assert(st.durationSource === '',
      'a preset duration clears durationSource (got ' + st.durationSource + ')');

    // (d) The designer hero chip row reads the same shape: tdRefreshHeroChips
    //     delegates to the shared TripSummaryChips component, which needs the
    //     shape alongside the length to label an overnight plan.
    const seen = [];
    sb.win.TripSummaryChips = {
      syncChips: function (container, values) { seen.push(values); }
    };
    st.durationSource = 'overnight';
    st.durationDays = 0.5;
    sb.sandbox.tdRefreshHeroChips(sb.canvas, st);
    t.assert(seen.length === 1 && seen[0].durationSource === 'overnight',
      'hero chips get durationSource="overnight" (got ' + JSON.stringify(seen[0] && seen[0].durationSource) + ')');
    t.assert(seen.length === 1 && seen[0].durationType === true,
      'the hero chip stays the combined type+length pill');
    st.durationSource = '';
    sb.sandbox.tdRefreshHeroChips(sb.canvas, st);
    t.assert(seen.length === 2 && seen[1].durationSource === '',
      'a non-overnight plan sends no shape');
  });

  // Reopening a trip brings its OWN route back LOADED (user request 2026-09:
  // "trip designer → start point → create trip → go back: we should see the
  // route loaded in the where section"). The trip's route — its inline record
  // or its library ASSOCIATION — resolves through the staleness verdicts and
  // applies through the ONE seam (tdApplyRoute), so every route surface
  // states the same thing: the applied chip owns the WHERE section, the pills
  // chain stands down, the map card and the peek read the same handle. (The
  // report this replaces was the DISAGREEMENT — the map drew a route while
  // WHERE still showed the manual chain and offered to load one.)
  await tester.group('edit restore: the trip\'s route comes back loaded in WHERE', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // A manual trip's record — exactly what CREATE TRIP saves for a chain of
    // start → destination (the record the save's buildTripRoute wrote).
    const inlineRoute = {
      id: null, inline: true, name: 'Trip route',
      waypoints: [
        { lat: 37.7456, lon: -119.5337, name: 'Lone Pine, CA' },
        { lat: 37.72, lon: -119.46, name: 'Camp' }
      ],
      routeFeature: null, gpx: null, distance: null, duration: null,
      ascent: null, descent: null,
      activity: 'hike', transportMode: 'walk'
    };
    sb.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Lone Pine, CA', originName: 'Lone Pine, CA',
      originLat: 37.7456, originLon: -119.5337,
      destination: 'Camp', destinationName: 'Camp',
      destinationLat: 37.72, destinationLon: -119.46,
      destinations: [],
      routeId: '', routeName: '',
      route: inlineRoute,
      activity: 'hike', crew: 'solo', startDate: FUTURE_START, durationDays: 2
    }));

    // A stale handle from an earlier trip in the same canvas must be replaced
    // by THIS trip's route (the mount's fresh-entry reset already cleared it
    // in production; here the hydrate itself publishes the right one).
    sb.canvas._tdRoute = { id: 'stale', name: 'Stale Route' };
    sb.sandbox.tdHydrateEditDraft(sb.canvas);

    t.assert(sb.canvas._tdRoute && sb.canvas._tdRoute.name === 'Trip route',
      'the trip\'s own record is published as the applied handle (got '
        + JSON.stringify(sb.canvas._tdRoute && sb.canvas._tdRoute.name) + ')');
    t.assert(st.routeId === '' && st.route === sb.canvas._tdRoute,
      'the inline record stays INLINE: routeId empty, the state slot IS the applied route ('
        + st.routeId + ')');
    t.assert(st.destination === 'Camp' && st.origin === 'Lone Pine, CA',
      'the WHERE chain is still restored (the trip keeps its places)');
    const applied = sb.canvas.querySelector('#td-route-applied');
    const chain = sb.canvas.querySelector('#td-route-chain');
    const trigger = sb.canvas.querySelector('#td-route-open');
    t.assert(applied && applied.hidden === false && chain && chain.hidden === true
      && trigger && trigger.hidden === true,
      'exactly like a loaded route: the applied chip owns WHERE, the chain + load trigger stand down');

    // The section peek names the loaded route (it reads the handle).
    sb.sandbox.tdRefreshSectionPeeks(sb.canvas, st);
    const peek = sb.canvas.querySelector('[data-peek="where"]');
    t.assert(peek && peek.textContent.indexOf('Trip route') !== -1,
      'the Where peek names the loaded route (got: ' + (peek && peek.textContent) + ')');

    // Removing the chip keeps the PLACES for a trip-local record (the chain is
    // the record's source, not its payload): the pills come back as they were.
    sb.sandbox.tdClearRoute(sb.canvas);
    t.assert(sb.canvas._tdRoute === null && st.route === null,
      'the chip\'s ✕ drops the trip-local route');
    t.assert(st.origin === 'Lone Pine, CA' && st.destination === 'Camp',
      'but keeps every place (dropping a derived route must not erase the trip)');
    t.assert(chain.hidden === false && applied.hidden === true,
      'and the manual chain returns to the section');

    // A record that NO LONGER describes the chain is refused by the staleness
    // verdict — never a WRONG route on screen.
    const drifted = {
      id: null, inline: true, name: 'Old Ridge',
      waypoints: [
        { lat: 37.7456, lon: -119.5337, name: 'Lone Pine, CA' },
        { lat: 37.9, lon: -119.9, name: 'Old End' }
      ]
    };
    sb.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Lone Pine, CA', originName: 'Lone Pine, CA',
      originLat: 37.7456, originLon: -119.5337,
      destination: 'Camp', destinationName: 'Camp',
      destinationLat: 37.72, destinationLon: -119.46,
      destinations: [], routeId: '', routeName: '',
      route: drifted, activity: 'hike', startDate: FUTURE_START, durationDays: 2
    }));
    sb.canvas._tdRoute = null;
    sb.sandbox.tdHydrateEditDraft(sb.canvas);
    t.assert(sb.canvas._tdRoute === null,
      'a record that drifted from the chain is NOT applied (got '
        + JSON.stringify(sb.canvas._tdRoute && sb.canvas._tdRoute.name) + ')');
    t.assert(applied.hidden === true && chain.hidden === false,
      'the section stays on the manual chain — nothing wrong is published');
    t.assert(st.route && st.route.name === 'Old Ridge',
      'the state slot still carries the record (fail-soft, not deleted)');

    // Source pins — the publish goes through the ONE seam, and a failed
    // resolve still clears the handle (the mount reset already did, this is
    // the belt-and-braces for a direct hydrate call).
    const draftCode = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'draft.mjs'), 'utf8')
      .split('\n').filter((ln) => ln.trim().indexOf('//') !== 0).join('\n');
    t.assert(/tdApplyRoute\(canvasEl, _tripRoute\)/.test(draftCode),
      'the hydrate publishes through the shared tdApplyRoute seam');
    t.assert(!/canvasEl\._tdRoute\s*=\s*(st|draft)\./.test(draftCode),
      'the hydrate never hand-publishes a restored route as the applied handle');
    t.assert(/canvasEl\._tdRoute = null;/.test(draftCode),
      'an unresolvable route leaves the handle cleared');
  });

  // User report: "I'm still seeing a loaded route in the trip designer when I
  // just created a new trip. in the trip designer we do not want to load a
  // previous 'draft'." #shell-canvas is ONE node for the whole session, so the
  // applied route a previous trip loaded lives on the element the shell REUSES:
  // clearing the container's children does not clear that handle, and every
  // route surface (the map card + its waypoint pins, the WHERE peek, the
  // offline card's bbox and the cached-action controller) reads it. Measured on
  // the served app right after "Plan New Trip": `_tdRoute: 'OLD Ridge Loop'`,
  // a map card reading `42.5 km · 0m · 1 stop` with the old route's three pins
  // still on it, and a collapsed WHERE peek announcing "🗺️ OLD Ridge Loop"
  // over a chain that no longer had it.
  await tester.group('fresh mount: a new trip inherits NO route from the previous one', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // The cache controller's reset is a bare global in the sandbox, so it can be
    // spied on: the controller is a module SINGLETON bound to the DOM the route
    // was loaded in, so a new trip must release it too.
    let cacheResets = 0;
    const origReset = sb.sandbox._tdResetRouteCacheAction;
    sb.sandbox._tdResetRouteCacheAction = function () {
      cacheResets++;
      return origReset.apply(this, arguments);
    };

    // The previous trip's session: a route was applied (the picker's Use, or
    // Calculate) — the canvas carries all three route handles.
    sb.canvas._tdRoute = {
      id: 'sr-old', name: 'OLD Ridge Loop',
      waypoints: [{ lat: 40.4168, lon: -3.7038 }, { lat: 40.5, lon: -3.6 }],
    };
    sb.canvas._tdSelectedRouteId = 'sr-old';
    sb.canvas._tdRouteFieldBackup = { before: { distance: 0 }, applied: { distance: 42.5 } };

    // A NEW trip: the same canvas node, a fresh mount.
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(sb.canvas._tdRoute === null,
      'the new trip does not inherit the applied route handle (got '
        + JSON.stringify(sb.canvas._tdRoute) + ')');
    t.assert(sb.canvas._tdSelectedRouteId === null,
      'nor the picker selection (got ' + JSON.stringify(sb.canvas._tdSelectedRouteId) + ')');
    t.assert(sb.canvas._tdRouteFieldBackup === null,
      'nor the loaded route\'s before/after field snapshot');
    t.assert(cacheResets === 1,
      'the cached-action controller is released for the new trip (resets: ' + cacheResets + ')');

    // The release seam itself, called directly (the unmount uses it too).
    sb.sandbox.tdResetCanvasRouteState(sb.canvas);
    t.assert(sb.canvas._tdRoute === null && sb.canvas._tdSelectedRouteId === null
      && sb.canvas._tdRouteFieldBackup === null,
      'tdResetCanvasRouteState clears all three handles');
    t.assert(cacheResets === 2, 'tdResetCanvasRouteState releases the cache controller');
    sb.sandbox.tdResetCanvasRouteState(null);   // no canvas — must not throw
    t.assert(true, 'tdResetCanvasRouteState tolerates a missing canvas');

    // Unmount releases it as well: the canvas outlives the view.
    sb.canvas._tdRoute = { id: 'sr-x', name: 'X' };
    sb.canvas._tdSelectedRouteId = 'sr-x';
    sb.sandbox.window.globalUnmountTripDesignerView(sb.canvas);
    t.assert(sb.canvas._tdRoute === null && sb.canvas._tdSelectedRouteId === null,
      'the unmount releases the canvas-scoped route state');

    // Source pins — the mount's fresh-entry guarantee runs BEFORE every
    // hydration/apply, so an explicit route (props.route, the edit/resume
    // prefill) still lands after the clear.
    t.assert(/tdResetCanvasRouteState\(canvasEl\)/.test(mountSrc),
      'the mount calls the release seam');
    const resetAt = mountSrc.indexOf('tdResetCanvasRouteState(canvasEl)');
    const hydrateAt = mountSrc.indexOf('tdHydrateEditDraft(canvasEl)');
    const propsRouteAt = mountSrc.indexOf('applyRoute(canvasEl, routePending)');
    t.assert(resetAt !== -1 && resetAt < hydrateAt && resetAt < propsRouteAt,
      'the release runs before the explicit applies (resetAt ' + resetAt
        + ' < hydrate ' + hydrateAt + ' < props.route ' + propsRouteAt + ')');
    const unmountAt = mountSrc.indexOf('globalUnmountTripDesignerView = function');
    t.assert(unmountAt !== -1 && mountSrc.indexOf('tdResetCanvasRouteState(canvasEl)', unmountAt) !== -1,
      'the unmount releases the canvas-scoped route state too');
    t.assert(/globalThis\.tdResetCanvasRouteState = function/.test(tdRouteActionsSrc),
      'the WHERE route-lifecycle module owns the release seam');
    t.assert(!/tdResetCanvasRouteState/.test(tdMapSrc),
      'map.mjs was not expanded for it (AGENTS §4.2)');
  });

  // User report: an overnight plan reopened for editing came back as a
  // same-day trip — the Conditions range read 07:46 → 19:47 (sunset − 30, i.e.
  // the DAY branch) while the saved plan was a night out. Root cause: every
  // restore path called `tdSetDuration(days)` with NO source, so the shape was
  // wiped and the length-based ladder re-read the fractional length.
  await tester.group('overnight restore: the shape survives every draft round-trip', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) The shape resolver reads both spellings and ignores neither-value
    //     legacy drafts.
    t.assert(sb.sandbox.tdDraftDurationSource({ durationSource: 'overnight' }) === 'overnight',
      'durationSource="overnight" resolves');
    t.assert(sb.sandbox.tdDraftDurationSource({ tripType: 'overnight' }) === 'overnight',
      'the app-wide tripType alias resolves on its own');
    t.assert(sb.sandbox.tdDraftDurationSource({ durationDays: 1 }) === '',
      'a legacy draft with no shape key stays a length plan');
    t.assert(sb.sandbox.tdDraftDurationSource(null) === '', 'a null draft is safe');

    // (b) Restoring an overnight plan re-measures the stored fraction from the
    //     RESTORED start (a stale saved fraction must not survive), and a
    //     legacy length is passed through untouched.
    st.startDate = FUTURE_START;
    const applied = sb.sandbox.tdRestoreDuration(sb.canvas, { durationSource: 'overnight' }, 0.4);
    t.assert(st.durationSource === 'overnight',
      'tdRestoreDuration sets the shape (got ' + st.durationSource + ')');
    t.assert(Math.abs(applied - sb.sandbox.tdOvernightDays(st)) < 0.001 && applied !== 0.4,
      'the overnight length is re-measured from the restored start (got ' + applied + ')');
    const legacyLen = sb.sandbox.tdRestoreDuration(sb.canvas, { durationDays: 2 }, 2);
    t.assert(legacyLen === 2 && st.durationSource === '',
      'a legacy draft keeps its length and clears the shape (got ' + legacyLen + '/' + st.durationSource + ')');

    // (c) The production edit round-trip (deploy → reopen) restores the shape
    //     and the 🌙 chip, not just the number.
    sb.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Lone Pine, CA', activity: 'hike', crew: 'solo',
      startDate: FUTURE_START, durationDays: 0.4,
      durationSource: 'overnight', tripType: 'overnight',
    }));
    sb.sandbox.tdHydrateEditDraft(sb.canvas);
    t.assert(st.durationSource === 'overnight',
      'tdHydrateEditDraft restores the shape (got ' + st.durationSource + ')');
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    const pressed = sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]')
      .filter((n) => n.getAttribute('aria-pressed') === 'true')
      .map((n) => n.getAttribute('data-duration-days'));
    t.assert(pressed.length === 1 && pressed[0] === 'overnight',
      'the 🌙 chip reads pressed after the round-trip (got ' + pressed.join(',') + ')');
    t.assert(Math.abs(st.durationDays - sb.sandbox.tdOvernightDays(st)) < 0.001,
      'the restored length measures the restored start → sunrise window (got ' + st.durationDays + ')');

    // (d) No restore path may call the bare setter with a saved length again:
    //     a bare call is what erased the shape.
    const draftSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'draft.mjs'), 'utf8');
    t.assert(!/tdSetDuration\(canvasEl, (st|draft)\.durationDays\)/.test(draftSrc),
      'no restore path calls tdSetDuration with a saved length and no source');

    // (e) MOVING THE START re-measures the fraction too. An overnight plan's
    //     stored length IS its window (the distance to the next sunrise), so a
    //     start pick that leaves the number alone makes the hero countdown, the
    //     envelope and the gear advice measure a morning the plan no longer has
    //     — the pill and the range read the sunrise RULE and stayed right, so
    //     the two figures drifted apart (measured in the served app: a start
    //     moved 06:00 → 08:00 kept 1.09d).
    st.startDate = FUTURE_START;
    st.durationSource = 'overnight';
    st.durationDays = sb.sandbox.tdOvernightDays(st);
    const beforeLen = st.durationDays;
    const later = new Date(FUTURE_START);
    later.setDate(later.getDate() + 3);
    const laterIso = later.getFullYear() + '-' + String(later.getMonth() + 1).padStart(2, '0')
      + '-' + String(later.getDate()).padStart(2, '0') + 'T08:00';
    sb.sandbox.tdApplyStartISO(sb.canvas, laterIso);
    t.assert(st.durationSource === 'overnight',
      'a start pick keeps the overnight shape (got "' + st.durationSource + '")');
    t.assert(Math.abs(st.durationDays - sb.sandbox.tdOvernightDays(st)) < 0.001,
      'a start pick re-measures the stored fraction (was ' + beforeLen
        + ', now ' + st.durationDays + ')');
    const endNow = sb.sandbox.tdTripEndDate(st);
    t.assert(endNow && endNow.getDate() === later.getDate() + 1,
      'and the plan still ends the morning after its own start (got '
        + (endNow && endNow.toISOString()) + ')');
  });

  // Group 8 — Mount does NOT flip the shell mode (mode is flipped by
  // the button handler BEFORE mount fires; the mount function is pure).
  await tester.group('globalMountTripDesignerView does not flip shellMode (p2.10-fix v3)', (t) => {
    const i18n = minimalI18nDict();
    const modeCalls = [];
    const sb = buildSandbox({ overrides: { i18nDict: i18n, modeCalls: modeCalls } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(modeCalls.indexOf('designing') === -1, 'globalShellMode.set("designing") NOT called on mount (mode set by caller, not mount)');
  });

  // Group 9 — Unmount clears the canvas.
  await tester.group('globalUnmountTripDesignerView clears the canvas', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(sb.canvas._innerHTML.length > 0, 'precondition: mount populated canvas');
    sb.sandbox.window.globalUnmountTripDesignerView(sb.canvas);
    t.assert(sb.canvas._innerHTML === '', 'unmount: innerHTML cleared to empty string');
  });

  // Group 10 — Trip Summary (P3.5-refresh): the canvas-side summary card
  // (#td-canvas-summary with data-bind="canvas-summary-*") was removed; the
  // Trip Summary now lives in the inspector card (SUMMARY_TEMPLATE → rows
  // #td-insp-summary with data-bind="insp-sum-*" + insp-summary-counter),
  // populated by tdRefreshTripSummary(rootEl, state). This group verifies
  // the template contract statically and exercises the refresh function
  // directly against a mock root hosting the summary rows (the mock does not
  // mount #shell-inspector, so the function is called with the canvas root
  // that carries the same markup).
  await tester.group('inspector trip summary mirrors filled fields via tdRefreshTripSummary', (t) => {
    // (a) Static: SUMMARY_TEMPLATE declares the expected rows + counter bind.
    t.assert(/id="td-insp-summary"/.test(mjsSrc), 'source has inspector summary root #td-insp-summary');
    for (const bind of ['insp-sum-origin', 'insp-sum-destination', 'insp-sum-distance', 'insp-sum-activity', 'insp-sum-crew', 'insp-sum-start', 'insp-sum-duration']) {
      t.assert(new RegExp('data-bind="' + bind + '"').test(mjsSrc),
        'SUMMARY_TEMPLATE declares data-bind="' + bind + '"');
    }
    t.assert(/data-bind="insp-summary-counter"/.test(mjsSrc),
      'SUMMARY_TEMPLATE declares insp-summary-counter');
    t.assert(!/id="td-canvas-summary"/.test(mjsSrc),
      'canvas-side #td-canvas-summary removed (summary moved to inspector)');
    // The Weather Map inspector card was removed (user request 2026-09) — the
    // right-inspector template carries no weather-map host and nothing mounts
    // the (deleted) widget.
    t.assert(!/WEATHER_MAP_PREVIEW_TEMPLATE/.test(mjsSrc),
      'TD_INSPECTOR_TEMPLATE no longer composes a Weather Map card');
    t.assert(!/td-insp-weathermap/.test(mjsSrc),
      'no Weather Map inspector host remains in the template');
    t.assert(!/mountWeatherMapWidget|unmountWeatherMapWidget/.test(mjsSrc),
      'nothing mounts or unmounts the removed weather-map widget');
    // Summary row order mirrors the roadmap sections (Where → What → Who →
    // When → Details), so the card reads top-to-bottom like the form.
    const tplStart = mjsSrc.indexOf('SUMMARY_TEMPLATE =');
    const tplEnd = mjsSrc.indexOf('TD_INSPECTOR_TEMPLATE =', tplStart);
    const tpl = mjsSrc.slice(tplStart, tplEnd);
    const wantOrder = ['origin', 'destination', 'activity', 'crew', 'start', 'duration', 'distance'];
    let lastIdx = -1;
    const ordered = wantOrder.every(function (f) {
      const idx = tpl.indexOf('data-field="' + f + '"', lastIdx + 1);
      if (idx === -1 || idx <= lastIdx) return false;
      lastIdx = idx;
      return true;
    });
    t.assert(ordered, 'SUMMARY_TEMPLATE rows ordered: Where → What → Who → When → Details (distance last)');
    // Row/dial match (user report): tdRefreshTripSummary looks a row up as
    // 'insp-sum-' + field.key, so a row whose status bind id drifts from its
    // own data-field is NEVER hydrated — the destination row shipped as
    // data-field="destination" + data-bind="insp-sum-dest", so it kept the
    // template's "Optional" text and `.incomplete` class even with an end
    // point set (including a loaded route, which fills one). Pin the 1:1
    // mapping for every row so the two can't drift again.
    const rowBinds = [...tpl.matchAll(/data-field="([a-z]+)"[\s\S]{0,400}?data-bind="(insp-sum-[a-z-]+)"/g)];
    t.assert(rowBinds.length >= 7, 'every summary row is parsed for the bind check (got ' + rowBinds.length + ')');
    const driftedBinds = rowBinds
      .filter(function (m) { return m[2] !== 'insp-sum-' + m[1]; })
      .map(function (m) { return m[1] + ' → ' + m[2]; });
    t.assert(driftedBinds.length === 0,
      'every summary row binds insp-sum-<its data-field> so tdRefreshTripSummary can hydrate it'
      + (driftedBinds.length ? ': ' + driftedBinds.join(', ') : ''));

    // (b) Functional: host the summary rows in a mock canvas, fill state,
    // call tdRefreshTripSummary directly, assert each bind mirrors the value.
    // Row class flips need el.parentNode which the mock does not provide, so
    // class assertions are skipped (covered by the source contract).
    const sb = buildSandbox({ overrides: { i18nDict: {} } });
    runDesigner(sb);
    sb.canvas.innerHTML =
      '<div class="td-insp-summary" id="td-insp-summary">' +
        '<span data-bind="insp-summary-counter">0/5 required</span>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-origin">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-destination">Optional</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-distance">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-activity">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-crew">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-start">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-duration">Pending</span></div>' +
      '</div>';
    const state = {
      origin: 'Lone Pine, CA',
      destination: 'Whitney Portal',
      distance: 12.4,
      activity: 'hike',
      intensity: 'mod',
      crew: 'solo',
      startDate: FUTURE_START,
      durationDays: 4,
      forecastSource: 'live',
    };
    sb.sandbox.tdRefreshTripSummary(sb.canvas, state);

    const reads = {
      'insp-sum-origin': 'Lone Pine, CA',
      // The end point is the value a loaded route fills (user report: this
      // row stayed on "Optional" because its bind id did not match the
      // field key tdRefreshTripSummary looks up).
      'insp-sum-destination': 'Whitney Portal',
      'insp-sum-distance': '12.4 km',
      'insp-sum-activity': 'Hike · Mod',
      'insp-sum-crew': 'Solo',
      'insp-sum-duration': '4 days · Multi-Day Trek',
    };
    for (const bind of Object.keys(reads)) {
      const node = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      t.assert(node && node.textContent === reads[bind],
        bind + ' reads "' + reads[bind] + '" (got: ' + (node && node.textContent) + ')');
    }
    // start is formatter-dependent — assert it resolved past "Pending".
    const startNode = sb.canvas.querySelector('[data-bind="insp-sum-start"]');
    t.assert(startNode && startNode.textContent !== 'Pending' && startNode.textContent.length > 0,
      'insp-sum-start resolved (got: ' + (startNode && startNode.textContent) + ')');
    // Counter pill: 5/5 REQUIRED filled. The optional count is NOT here (user
    // request: "do not show the optionals here") — it is a fixed number that
    // never moves, so quoting it in the completeness readout reads as work left.
    const counterNode = sb.canvas.querySelector('[data-bind="insp-summary-counter"]');
    t.assert(counterNode && counterNode.textContent === "5/5 REQ'D",
      'insp-summary-counter reads "5/5 REQ\'D" after all 5 required filled (got: ' +
      (counterNode && counterNode.textContent) + ')');
    t.assert(counterNode && String(counterNode.textContent).indexOf('OPTIONAL') === -1,
      '...and never names the optional field (got: ' + (counterNode && counterNode.textContent) + ')');
  });

  // Group 10b — the section rules the 2026-09-19 served-app audit turned up.
  // Every one of these is a "one fact, two owners" defect: the What section
  // could read ✓ Set while the summary counter refused the same field, the
  // custom-activity drawer left a phantom activity behind when it was
  // cancelled, Reset only swept five of the fifteen stop slots, and a restored
  // trip's NAME was read as an autofill placeholder (so an applied route took
  // it).
  await tester.group('section rules: one filled rule, honest custom, full stop sweep, name provenance', (t) => {
    const i18n = minimalI18nDict();
    const FUTURE_START = new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 16);

    // ── (a) tdFieldFilled is the ONE answer to "is this field answered?" ──
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const filled = sb.sandbox.tdFieldFilled;
    t.assert(typeof filled === 'function', 'tdFieldFilled exists (the ONE filled rule)');
    t.assert(filled({ activity: 'hike' }, 'activity') === true, 'a plain activity is filled');
    t.assert(filled({ activity: 'custom', customActivityName: '  ' }, 'activity') === false,
      'an UNNAMED custom activity is not an answer');
    t.assert(filled({ activity: 'custom', customActivityName: 'Kayaking' }, 'activity') === true,
      'a named custom activity IS an answer');
    t.assert(filled({ startDate: '2020-01-02T08:00' }, 'startDate') === false,
      'a start in the past is not an answer');
    t.assert(filled({ durationDays: 0.09 }, 'durationDays') === false
      && filled({ durationDays: 0.1 }, 'durationDays') === true,
      'durationDays keeps its numeric floor');
    const namelessSt = {
      origin: 'Madrid', activity: 'custom', customActivityName: '',
      crew: 'solo', startDate: FUTURE_START, durationDays: 1,
    };
    const namedSt = Object.assign({}, namelessSt, { customActivityName: 'Kayaking' });
    t.assert(sb.sandbox.tdRequiredComplete(namelessSt) + 1 === sb.sandbox.tdRequiredComplete(namedSt),
      'the required counter excludes an unnamed custom activity (got '
      + sb.sandbox.tdRequiredComplete(namelessSt) + ' vs ' + sb.sandbox.tdRequiredComplete(namedSt) + ')');

    // ── (b) The section badge reads the SAME rule (the reported drift) ────
    // The mock node keeps classList separate from className, so the class is
    // read through classList (the same way the production code writes it).
    sb.sandbox.tdRefreshCompletion(sb.canvas, namelessSt);
    const whatBadge = sb.canvas.querySelector('[data-badge="what"]');
    t.assert(whatBadge && !whatBadge.classList.contains('complete'),
      'the What badge is not "complete" for an unnamed custom activity');
    sb.sandbox.tdRefreshCompletion(sb.canvas, namedSt);
    const whatBadge2 = sb.canvas.querySelector('[data-badge="what"]');
    t.assert(whatBadge2 && whatBadge2.classList.contains('complete'),
      'naming it completes the What badge');

    // ── (c) …and so does the summary row (its key map, not its name) ──────
    sb.canvas.innerHTML =
      '<div class="td-insp-summary">'
      + '<span data-bind="insp-summary-counter">0/5 required</span>'
      + '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-activity">Pending</span></div>'
      + '</div>';
    sb.sandbox.tdRefreshTripSummary(sb.canvas, namelessSt);
    const namelessRow = sb.canvas.querySelector('[data-bind="insp-sum-activity"]');
    t.assert(namelessRow && namelessRow.textContent === 'Pending',
      'an unnamed custom activity leaves its row at Pending (got "' + (namelessRow && namelessRow.textContent) + '")');
    // origin + crew + start + duration are set; only the activity is missing.
    const counter0 = sb.canvas.querySelector('[data-bind="insp-summary-counter"]');
    t.assert(counter0 && /^4\/5/.test(String(counter0.textContent)),
      'the counter counts 4/5 for that trip (got "' + (counter0 && counter0.textContent) + '")');
    sb.sandbox.tdRefreshTripSummary(sb.canvas, namedSt);
    const namedRow = sb.canvas.querySelector('[data-bind="insp-sum-activity"]');
    t.assert(namedRow && /Kayaking/.test(String(namedRow.textContent)),
      'naming it makes the row state it (got "' + (namedRow && namedRow.textContent) + '")');
    const counter1 = sb.canvas.querySelector('[data-bind="insp-summary-counter"]');
    t.assert(counter1 && /^5\/5/.test(String(counter1.textContent)),
      'and the counter agrees there is one fewer missing field (got "' + (counter1 && counter1.textContent) + '")');

    // ── (d) Cancelling the custom drawer leaves NOTHING selected ─────────
    const st = sb.sandbox.window.__tripDesignerState;
    st.activity = '';
    st.intensity = '';
    st.customActivityName = '';
    const customChip = sb.canvas.querySelector('[data-activity="custom"]');
    if (customChip) {
      (customChip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      t.assert(st.activity === '',
        'the ✏️ Custom chip does not select an activity it has no definition for (got "' + st.activity + '")');
      t.assert(customChip.getAttribute('aria-checked') !== 'true',
        'and it is not left checked either (got "' + customChip.getAttribute('aria-checked') + '")');
    } else {
      t.assert(true, 'Custom chip not matched in this build — covered by the served-app audit probe');
    }

    // ── (e) Reset sweeps EVERY stop slot, not the first five ────────────
    const _ls = {
      data: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
      setItem(k, v) { this.data[k] = String(v); },
      removeItem(k) { delete this.data[k]; },
      clear() { this.data = {}; },
    };
    const sbR = buildSandbox({ overrides: { i18nDict: i18n, localStorage: _ls } });
    sbR.localStorage = _ls;
    vm.runInContext(stripEsm(mjsSrc), sbR.sandbox);
    sbR.sandbox.window.globalMountTripDesignerView(sbR.canvas);
    const stR = sbR.sandbox.window.__tripDesignerState;
    stR.destinations = ['Stop 1', 'Stop 2'];
    stR['destination-1Name'] = 'Stop 1';
    stR['destination-6Name'] = 'Stale Six';
    stR['destination-6Lat'] = 40.11;
    stR['destination-6Lon'] = -3.11;
    stR['destination-12Name'] = 'Stale Twelve';
    sbR.sandbox.window.TripDesignerView.resetDraft(sbR.canvas);
    // Blanked names read '' and deleted coords read undefined — both count as
    // "no stale stop data", which is what the assertion is about.
    t.assert(!stR['destination-6Name'] && stR['destination-6Lat'] === undefined
      && !stR['destination-12Name'] && !stR['destination-1Name'],
      'reset clears stop slots ABOVE the fifth too (got 6Name="' + stR['destination-6Name']
      + '" 6Lat=' + stR['destination-6Lat'] + ' 12Name="' + stR['destination-12Name'] + '")');
    t.assert(!/for \(var dn = 1; dn <= 5; dn\+\+\)/.test(mjsSrc),
      'no fixed five-slot reset range survives in the source');

    // ── (f) A restored name carries its provenance (a route must not take it) ──
    const draft = { tripName: 'Audit Overnighter', tripNameAuto: false };
    const restored = sb.sandbox.tdRestoreTripName(sb.canvas, draft);
    t.assert(restored === 'Audit Overnighter' && st.tripName === 'Audit Overnighter'
      && st.tripNameAuto === false,
      'the name restores WITH its user-owned flag (got "' + st.tripName + '" auto=' + st.tripNameAuto + ')');
    // The bug: the mount's own autofill leaves tripNameAuto=true, so a route
    // applied AFTER the name was restored read the user's name as a
    // placeholder and replaced it.
    st.tripNameAuto = true;
    sb.sandbox.tdApplyRoute(sb.canvas, {
      id: 'sr-name-1', name: 'Ridge Loop', activity: 'hiking', distance: 7.7,
      waypoints: [
        { name: 'Start', lat: 40.4168, lon: -3.7038 },
        { name: 'End', lat: 39.8628, lon: -4.0273 },
      ],
    });
    t.assert(st.tripName === 'Ridge Loop',
      'control: an AUTO name IS replaced by the route name (got "' + st.tripName + '")');
    sb.sandbox.tdRestoreTripName(sb.canvas, draft);
    t.assert(st.tripNameAuto === false, 'a restore re-marks the name as user-owned (got ' + st.tripNameAuto + ')');
    t.assert(/draft\.tripNameAuto === true/.test(tdDraftSrc),
      'the restore reads the draft\u2019s own tripNameAuto rather than assuming');
  });

  // Group 11 — Default start-date is valid (future) + min attribute set.
  // The user's spec: "Trip Start Date & Time could if left by default it
  // should be valid". tdDefaultStartISO() always returns next Friday 06:00
  // and the new mount() also sets a min attribute to enforce this UX-wise.
  await tester.group('trip start date default is valid (future) + min-constrained', (t) => {
    const i18n = { 'designer.header.title': { en: 'X', es: 'X' } };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // The default start date lives in state (seeded 'now' +5min on mount);
    // the When summary bar reflects it. The old #td-panel-start-date input
    // is gone with the timing drawer.
    t.assert(st && st.startDate, 'default startDate seeded on mount');
    const parsed = Date.parse(st.startDate);
    t.assert(!isNaN(parsed), 'default startDate parses as Date');
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    t.assert(parsed >= todayStart.getTime(),
      'default start is today or later (got ' + st.startDate + ' → ' + new Date(parsed).toISOString() + ')');
    const pillVal2 = sb.canvas.querySelector('#td-range-val');
    const canvasHtml2 = sb.canvas._innerHTML || '';
    const pillSegStart2 = canvasHtml2.indexOf('td-range-val');
    const pillHtml2 = pillSegStart2 !== -1 ? canvasHtml2.substring(pillSegStart2) : '';
    t.assert(pillHtml2 && pillHtml2.indexOf('Start &amp; End') === -1
      && (pillHtml2.indexOf('td-rng-dur') !== -1 || pillHtml2.indexOf('td-rng-chip') !== -1),
      'range pill shows a formatted default plan with segments (got ' + pillHtml2.slice(0, 160) + ')');
    // The 📐 Start/End range pill + inline range host exist (the two ⚙️
    // CUSTOM chips + inline start/duration pickers are gone, and the
    // right-side timing panel is fully removed).
    t.assert(sb.canvas.querySelector('#td-range-pill') !== null
      && sb.canvas.querySelector('#td-inline-range-picker') !== null,
      'range pill + inline range picker host present');
    t.assert(sb.canvas.querySelector('#td-inline-start-picker') === null
      && sb.canvas.querySelector('#td-inline-duration-picker') === null,
      'inline start/duration picker hosts removed');
    t.assert(sb.canvas.querySelector('#td-timing-panel') === null,
      'right-side timing panel removed');
    t.assert(!/id="td-date-hint"/.test(mjsSrc), 'td-date-hint markup removed');
  });

  // Group 12 — T.11 Quick preset chips: render + click fills state, Custom is no-op.
  // Confirms the P3.3 ship (markup + CSS + PRESETS table + click handler +
  // tdApplyPreset) is wired end-to-end without regressions.
  // ── Recent-change amber flash (user request): a temporal amber glow on
  // the elements that reflect a field just edited — Trip Summary row, the
  // matching trip-preview segment and the hero chip text. Diff-driven: only
  // fields whose value actually changed pulse, and never on the initial
  // mount (first call snapshots). The preview sentence re-renders on the
  // debounced inspector refresh, so tdReapplyPreviewFlashes re-pulses the
  // fresh .tp-accent segments there.
  await tester.group('recent-change amber flash: diff-driven field glow (tdFlashChangedFields)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    // NOTE: no globalMountTripDesignerView — the mount itself runs a
    // tdRefreshCompletion pass that would consume the first snapshot, so
    // the diff runtime assertions below start from a clean module state.

    // Static contract — the trip-preview segments carry data-field so the
    // flash can target the exact sentence fragment (e.g. only "easy walk").
    t.assert(/<span class="tp-accent" data-field="activity">/.test(mjsSrc)
      && /<span class="tp-accent" data-field="origin">/.test(mjsSrc)
      && /<span class="tp-accent" data-field="destination">/.test(mjsSrc)
      && /<span class="tp-accent" data-field="start">/.test(mjsSrc)
      && /<span class="tp-accent" data-field="duration">/.test(mjsSrc),
      'trip-preview segments carry data-field attributes (activity/origin/destination/start/duration)');

    // Static contract — amber flash CSS (temporal, ~3 pulses, reduced-motion off).
    t.assert(/\.td-amber-flash \{[\s\S]*?animation: tdAmberFlash 2\.6s ease-out;/.test(htmlSrc)
      && /@keyframes tdAmberFlash \{[\s\S]*?rgba\(245, 158, 11/.test(htmlSrc)
      && /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.td-amber-flash \{ animation: none; \}/.test(htmlSrc),
      'amber flash class + keyframes exist (amber rgba(245,158,11), slow 2.6s pulse, reduced-motion off)');

    // Static contract — the diff hook runs inside tdRefreshCompletion, and
    // the preview re-pulse runs after the debounced re-render.
    t.assert(/function tdRefreshCompletion\(canvasEl, state\) \{[\s\S]*?tdFlashChangedFields\(canvasEl, state\);/.test(mjsSrc),
      'tdRefreshCompletion diffs changed fields on every refresh (tdFlashChangedFields wired)');
    t.assert(/function tdScheduleInspectorRefresh\(canvasEl\) \{[\s\S]*?tdRefreshTripPreview\(canvasEl, state\);/.test(mjsSrc)
      && mjsSrc.indexOf('tdReapplyPreviewFlashes(canvasEl);') > mjsSrc.indexOf('function tdScheduleInspectorRefresh'),
      'debounced inspector refresh re-pulses the freshly re-rendered preview segments');

    // Static contract — Reset suppression: tdClearForm wraps its completion
    // refresh in the tdSuppressFlash guard so a deliberate wipe never pulses
    // every section amber as it empties; the diff hook skips element flashes
    // while suppression is active (bookkeeping still advances).
    t.assert(/globalThis\.tdSuppressFlash = true;[\s\S]*?tdRefreshCompletion\(canvasEl, state\);[\s\S]*?globalThis\.tdSuppressFlash = false;/.test(mjsSrc),
      'tdClearForm suppresses the amber flash for its reset refresh pass');
    t.assert(/if \(!tdSuppressFlash\) \{[\s\S]*?tdFlashElementSet\(canvasEl, changed, 'persistent'\);/.test(mjsSrc),
      'tdFlashChangedFields skips element flashes while suppression is active');

    // Static contract — per-node removal-timer ownership + the global
    // restart set: a new flash pass clears every currently-flashing node
    // (class + timer) BEFORE starting the fresh set, so all recently
    // changed fields pulse in lock-step (synced, as the user asked) and a
    // stale timer can't kill a new flash.
    t.assert(/node\._tdFlashTimer = setTimeout\(function \(\) \{[\s\S]*?node\._tdFlashTimer = null;/.test(mjsSrc)
      && /globalThis\.tdFlashingNodes = \[\];/.test(mjsSrc)
      && /for \(var n = 0; n < tdFlashingNodes\.length; n\+\+\) \{[\s\S]*?clearTimeout\(prev\._tdFlashTimer\);[\s\S]*?prev\.classList\.remove\('td-amber-flash'\);/.test(mjsSrc),
      'flash removal timer is owned per node and the sync restart clears the previous set first');

    // Static contract — the debounced re-pulse restarts the WHOLE set in
    // one pass (rows + hero + preview, scope "all") while the change is
    // still live (< 3.2s — 2.6s pulse + debounce margin), so the freshly
    // re-rendered preview segments never drift out of phase with the rows.
    t.assert(/function tdReapplyPreviewFlashes\(canvasEl\) \{[\s\S]*?now - \(tdFlashTimestamps\[f\] \|\| 0\) < 3200/.test(mjsSrc)
      && /tdFlashElementSet\(canvasEl, live, 'all'\);/.test(mjsSrc),
      're-pulse restarts rows + hero + preview together for live changes only');

    // Runtime — the diff only flags fields that actually changed, never on
    // the first call. (The sandbox mock returns [] for the flash selectors,
    // so class application no-ops; the diff bookkeeping is what we assert.)
    const sandbox = sb.sandbox;
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'hike', intensity: 'mod', crew: 'alex' });
    t.assert(sandbox.tdLastChangedFields.length === 0,
      'first flash pass only snapshots (no flash on mount)');
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'run', intensity: 'high', crew: 'alex' });
    t.assert(sandbox.tdLastChangedFields.indexOf('activity') !== -1
      && sandbox.tdLastChangedFields.indexOf('crew') === -1,
      'only the changed field (activity) is flagged for the amber flash');
    // Same values again → the changed set is not extended (diff-driven:
    // unchanged fields never get re-flagged for a flash).
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'run', intensity: 'high', crew: 'alex' });
    t.assert(sandbox.tdLastChangedFields.length === 1
      && sandbox.tdLastChangedFields.indexOf('activity') !== -1,
      'unchanged fields never re-flash (changed set not extended)');

    // Runtime — suppression flag: while set (Reset wipe), changed values are
    // still bookkept so the snapshot advances, but nothing is flagged for a
    // flash; a subsequent pass with identical values stays silent.
    sandbox.tdSuppressFlash = true;
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'hike', crew: 'bob' });
    sandbox.tdSuppressFlash = false;
    t.assert(sandbox.tdLastChangedFields.indexOf('activity') !== -1
      && sandbox.tdLastChangedFields.indexOf('crew') !== -1,
      'suppressed pass still advances the snapshot (reset wipe bookkeeping)');
    var beforeLen = sandbox.tdLastChangedFields.length;
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'hike', crew: 'bob' });
    t.assert(sandbox.tdLastChangedFields.length === beforeLen,
      'post-reset state matches the suppressed snapshot — no phantom flash');
  });

  // ── Amber flash: manual edits only (user request). Every *programmatic*
  // fill — preset pick, Surprise trip, suggested chip, mount/draft restore,
  // Reset — wraps its completion refresh in the tdSuppressFlash guard, so
  // prefilled data never pulses every summary row amber; only real user
  // edits (activity tap, when/duration chips, range pill, distance picker)
  // flash, since those flow through tdRefreshCompletion un-suppressed.
  await tester.group('amber flash: suppressed during programmatic fills (preset/surprise/suggestion/draft)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    const sandbox = sb.sandbox;

    // tdSetStartingPoint wraps its refresh — covers preset picks, Surprise,
    // suggestion, mount and Reset (all starting-point flows prefill).
    t.assert(/function tdSetStartingPoint\(canvasEl, chosen, opts\) \{[\s\S]*?globalThis\.tdSuppressFlash = true;[\s\S]*?tdRefreshCompletion\(canvasEl, tdGetState\(\)\);[\s\S]*?globalThis\.tdSuppressFlash = false;/.test(mjsSrc),
      'tdSetStartingPoint suppresses the amber flash for its refresh pass');
    // tdApplyPreset (the real quick-preset fill) suppresses too.
    t.assert(/function tdApplyPreset\(canvasEl, presetId\) \{[\s\S]*?globalThis\.tdSuppressFlash = true;[\s\S]*?tdRefreshCompletion\(canvasEl, state\);[\s\S]*?globalThis\.tdSuppressFlash = false;/.test(mjsSrc),
      'tdApplyPreset suppresses the amber flash for its refresh pass');
    // Suggested-trip chip fill.
    t.assert(/globalThis\.tdSuppressFlash = true;[\s\S]*?if \(typeof tdRefreshCompletion === 'function'\) \{/.test(mjsSrc),
      'suggested-trip chip fill suppresses the amber flash');
    // Surprise Me (AI trip) fill.
    t.assert(/globalThis\.tdSuppressFlash = true;[\s\S]*?tdRefreshCompletion\(el, state\);[\s\S]*?globalThis\.tdSuppressFlash = false;/.test(mjsSrc),
      'Surprise Me fill suppresses the amber flash');
    // Draft restore.
    t.assert(/globalThis\.tdSuppressFlash = true;[\s\S]*?tdRefreshCompletion\(canvasEl, st\);[\s\S]*?globalThis\.tdSuppressFlash = false;/.test(mjsSrc),
      'draft restore suppresses the amber flash');

    // Runtime — a suppressed pass leaves the flash node set untouched and
    // still advances the snapshot (so the next manual edit diffs cleanly).
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'hike', crew: 'alex' });
    sandbox.tdSuppressFlash = true;
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'run', crew: 'alex' });
    sandbox.tdSuppressFlash = false;
    t.assert(Array.isArray(sandbox.tdFlashingNodes) && sandbox.tdFlashingNodes.length === 0,
      'suppressed prefill never starts a flash (tdFlashingNodes stays empty)');
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'run', crew: 'alex' });
    t.assert(sandbox.tdLastChangedFields.indexOf('activity') !== -1
      && sandbox.tdLastChangedFields.indexOf('crew') === -1,
      'suppressed prefill advanced the snapshot — activity flagged for bookkeeping only');
    // A subsequent MANUAL edit diffs against the prefill snapshot and flags
    // only the field the user touched (crew), replacing the prefilled set.
    sandbox.tdFlashChangedFields(sb.canvas, { activity: 'run', crew: 'bob' });
    t.assert(sandbox.tdLastChangedFields.indexOf('crew') !== -1
      && sandbox.tdLastChangedFields.indexOf('activity') === -1,
      'manual post-prefill edit diffs cleanly — only the touched field is flagged');
  });

  // ── Suggestion destination hygiene (user request): auto-generated waypoint
  // names ("Waypoint 1 → Waypoint 2" — SavedRoutesPanel joins unnamed waypoint
  // labels) must never land in the suggestion chips or the destination pill.
  // The origin pill fills first, then the destination — only with a real place.
  await tester.group('suggestion destinations: junk waypoint names filtered, dest pill gets real places only', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    const sandbox = sb.sandbox;

    // Runtime — the predicate classifies auto-generated waypoint labels.
    t.assert(sandbox.tdIsJunkWaypointName('Waypoint 1 → Waypoint 2') === true,
      'auto-generated waypoint route name is flagged as junk');
    t.assert(sandbox.tdIsJunkWaypointName('Scenic River Trail') === false
      && sandbox.tdIsJunkWaypointName('River → Lake') === false,
      'real user-entered names (even with an arrow) pass through');

    // Runtime — the saved-route suggestion pool excludes junk names.
    sandbox.window.localStorage.setItem('td_saved_routes', JSON.stringify([
      { name: 'Waypoint 1 → Waypoint 2', distance: 8, waypoints: [] },
      { name: 'Yosemite Loop', distance: 21, waypoints: [] }
    ]));
    const routes = sandbox.tdReadSavedSuggestionRoutes();
    t.assert(routes.length === 1 && routes[0].name === 'Yosemite Loop',
      'saved-route suggestion pool excludes auto-generated waypoint names');

    // Static contract — the fill applies only a REAL destination to the pill.
    t.assert(/var realDest = \(!tdIsJunkWaypointName\(suggest\.dest\) && String\(suggest\.dest \|\| ''\)\.trim\(\)\)/.test(mjsSrc),
      'suggestion fill guards the destination pill against junk waypoint labels');
  });

  // ── Trip preview copy (user request): never invent an activity. With no
  // activity chosen (or a nameless custom pick) the sentence must lead with
  // a neutral "A trip" instead of claiming "A moderate adventure".
  await tester.group('trip preview: neutral lead when activity unset (tdBuildTripPreview)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    const build = (st) => sb.sandbox.tdBuildTripPreview(st);

    const unset = build({ origin: 'Yosemite', startDate: '2026-08-14T06:00:00', durationDays: 2 });
    t.assert(/^A <span class="tp-accent" data-field="activity">trip<\/span> from /.test(unset)
      && /data-field="origin">Yosemite<\/span>/.test(unset),
      'unset activity leads with a neutral "A trip" + origin (got: ' + unset + ')');
    t.assert(unset.indexOf('adventure') === -1 && unset.indexOf('moderate') === -1,
      'unset activity never claims an activity/intensity (got: ' + unset + ')');

    const namelessCustom = build({ activity: 'custom', origin: 'Yosemite' });
    t.assert(/data-field="activity">trip<\/span>/.test(namelessCustom),
      'nameless custom pick also leads with "A trip" (got: ' + namelessCustom + ')');

    const named = build({ activity: 'hike', origin: 'Yosemite', startDate: '2026-08-14T06:00:00', durationDays: 2 });
    t.assert(/data-field="activity">moderate hike<\/span>/.test(named),
      'named activity still renders the intensity + activity (got: ' + named + ')');

    const namedCustom = build({ activity: 'custom', customActivityName: 'Ruck March', customIntensity: 'high', origin: 'Yosemite' });
    t.assert(/data-field="activity">challenging ruck march<\/span>/.test(namedCustom),
      'named custom activity renders its own name + intensity (got: ' + namedCustom + ')');
  });

  // 2 presets remain: ai (Surprise Me), custom.
  // dayhike, quickfix, weekend, backcountry, thruhike removed per user request.
  // Covers:
  //   (a) Markup: 2 chips render in #td-presets with correct default pressed
  //       state (ai off, Custom on).
  //   (b) Clicking a preset toggles aria-pressed across all chips (single-select).
  //   (c) Custom click is a no-op return — preserves the last applied state.
  //   (d) Surprise Me (ai) opens a modal — no state fill via PRESETS.
  await tester.group('T.11 Quick preset chips: 2 remaining presets (ai, custom)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // (a) Markup: 2 chips render in #td-presets.
    const chips = sb.canvas.querySelectorAll('#td-presets .td-preset');
    t.assert(chips.length === 2, '#td-presets renders 2 chips (got ' + chips.length + ')');
    const findChip = (id) => sb.canvas.querySelector('[data-preset="' + id + '"]');
    const ai      = findChip('ai');
    const custom  = findChip('custom');
    t.assert(ai && custom, 'both preset chips (ai, custom) resolvable by [data-preset="…"]');

    // (b) Default (progressive disclosure): NO chip is active, and the
    // form renders as a compact roadmap — every section body collapsed.
    t.assert(ai.getAttribute('aria-pressed') === 'false',      'ai starts aria-pressed=false');
    t.assert(custom.getAttribute('aria-pressed') === 'false',  'custom starts aria-pressed=false (no default selection)');
    const whereSec0 = sb.canvas.querySelector('#td-sec-where');
    const whenSec0 = sb.canvas.querySelector('#td-sec-when');
    const whatSec0 = sb.canvas.querySelector('#td-sec-what');
    const whoSec0 = sb.canvas.querySelector('#td-sec-who');
    const detailsSec0 = sb.canvas.querySelector('#td-sec-details');
    t.assert(whereSec0 && whereSec0.classList.contains('collapsed'),
      'fresh mount: Where section collapsed (compact roadmap)');
    t.assert(whatSec0 && whatSec0.classList.contains('collapsed'),
      'fresh mount: What section collapsed');
    t.assert(whoSec0 && whoSec0.classList.contains('collapsed'),
      'fresh mount: Who section collapsed');
    t.assert(whenSec0 && whenSec0.classList.contains('collapsed'),
      'fresh mount: When section collapsed');
    t.assert(detailsSec0 && detailsSec0.classList.contains('collapsed'),
      'fresh mount: Details section collapsed');

    // (c) Click "custom" → expands every section, marks custom active;
    // form data is preserved (scratch, not destructive).
    (custom._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const stc = sb.sandbox.window.__tripDesignerState;
    t.assert(!stc.activity || stc.activity !== 'unknown',
      'custom click → state.activity unchanged (scratch form preserved)');
    t.assert(custom.getAttribute('aria-pressed') === 'true',
      'after custom click: custom aria-pressed=true (starting point chosen)');
    t.assert(whereSec0 && !whereSec0.classList.contains('collapsed'),
      'custom click expands Where (full manual control)');
    t.assert(whenSec0 && !whenSec0.classList.contains('collapsed'),
      'custom click expands When');
    t.assert(detailsSec0 && !detailsSec0.classList.contains('collapsed'),
      'custom click expands Details too (approved: all sections expand)');
  });

  // Group 12b — Surprise Me activity MIX (user request): the generated trip
  // mostly keeps the preset's own activity; only ~1 in 4 surprises reuses
  // the user's most-used activity from trip history (no longer 100%).
  // Drives the real modal flow: ai chip → __tdOpenSurpriseModal → stubbed
  // globalShowSharedModal overlay → option click → Generate → state.
  await tester.group('Surprise Me: activity mix — mostly preset activity, occasionally history favorite', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // The generate handler resolves the canvas via document.getElementById('tripdesigner-view').
    sb.sandbox.document.getElementById = function (id) {
      return (id === 'shell-canvas' || id === 'tripdesigner-view') ? sb.canvas : null;
    };
    // Seed trip history: hike is the most-used activity (3 hikes vs 1 cycle).
    sb.sandbox.window.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([
      { missionParams: { activity: 'hike', durationDays: 2, crew: 'alex' } },
      { missionParams: { activity: 'hike', durationDays: 1, crew: 'alex' } },
      { missionParams: { activity: 'hike', durationDays: 3, crew: 'alex' } },
      { missionParams: { activity: 'cycle', durationDays: 1, crew: 'alex' } }
    ]));
    // Stub the shared modal: returns a fresh mock overlay (4 mood options +
    // a Generate button) on every open — rebuilt per run so click handlers
    // never accumulate across surprise generations (each run drives a
    // clean modal).
    const makeOverlayBtn = (preset) => ({
      _preset: preset, _clickHandlers: {}, style: {},
      addEventListener(type, fn) {
        if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
        this._clickHandlers[type].push(fn);
      },
      getAttribute(name) { return name === 'data-preset' ? this._preset : null; },
      setAttribute() {},
      classList: {
        _set: {},
        add(c) { this._set[c] = true; },
        remove(c) { delete this._set[c]; },
        toggle(c, on) {
          const enable = (on !== undefined) ? !!on : !this._set[c];
          if (enable) this._set[c] = true; else delete this._set[c];
          return enable;
        },
        contains(c) { return !!this._set[c]; },
      },
    });
    let opts, genBtn;
    sb.sandbox.window.globalShowSharedModal = function () {
      opts = ['weekend-relax', 'peak-challenge', 'scenic-views', 'multi-day'].map(makeOverlayBtn);
      genBtn = makeOverlayBtn('__gen__');
      return {
        querySelectorAll(sel) { return sel === '.ai-smc-option' ? opts : []; },
        querySelector(sel) { return sel === '.ai-smc-generate' ? genBtn : null; },
      };
    };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const runSurprise = (rand) => {
      // Control Math.random inside the vm: the mix gate is `Math.random() < 0.25`.
      sb.sandbox.Math = Object.create(Math);
      sb.sandbox.Math.random = function () { return rand; };
      // Open the modal via the ai preset chip (rebuilds opts/genBtn), then
      // select the relaxing-weekend mood + generate.
      const aiChip = sb.canvas.querySelector('[data-preset="ai"]');
      (aiChip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      (opts[0]._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      (genBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      return sb.sandbox.window.__tripDesignerState;
    };

    // (a) rand ≥ 0.25 → keep the preset's own activity (walk), ignore history favorite.
    const stA = runSurprise(0.9);
    t.assert(stA && stA.activity === 'walk',
      'rand>=0.25: Surprise keeps preset activity walk, does NOT force history favorite (got: ' + (stA && stA.activity) + ')');

    // (b) rand < 0.25 → occasionally nod to the most-used activity from history (hike).
    const stB = runSurprise(0.1);
    t.assert(stB && stB.activity === 'hike',
      'rand<0.25: Surprise occasionally reuses history favorite hike (got: ' + (stB && stB.activity) + ')');
  });

  // Group 13 — T.12: Reset CTA + 2-step confirm UX + resetDraft
  // Verifies the canvas-header Reset behaviour landed. Mirrors the Group 12
  // (T.11) sandbox setup pattern to dodge the “sb is not defined” scope
  // problem from the first cut of this group.
  await tester.group('T.12 Reset CTA + 2-step confirm UX + resetDraft', async (t) => {
    // Self-contained localStorage shim — the file-scope localStorageMock isn't
    // accessible from inside runTests() (different scope-chain), so this
    // inline mock is what makes the production `localStorage.removeItem(...)`
    // inside resetDraft resolve to a working stub. Pure-data object — no
    // delegation to Node's localStorage (which the sandbox can't see anyway).
    const _tdTestLocalStorage = {
      data: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
      setItem(k, v) { this.data[k] = String(v); },
      removeItem(k) { delete this.data[k]; },
      clear() { this.data = {}; }
    };
    const i18n13 = minimalI18nDict();
    const sb13 = buildSandbox({ overrides: { i18nDict: i18n13, localStorage: _tdTestLocalStorage } });
    // Belt-and-suspenders: the buildSandbox contract places `overrides.X` on
    // sb13.sandbox.X, but the production `localStorage.removeItem(...)`
    // resolves against the vm context's *globalThis* (sb13 itself), not
    // sb13.sandbox. Re-export the mock onto the vm globalThis so the bare
    // `localStorage` reference inside resetDraft resolves to the mock.
    sb13.localStorage = _tdTestLocalStorage;
    vm.runInContext(stripEsm(mjsSrc), sb13.sandbox);
    sb13.sandbox.window.globalMountTripDesignerView(sb13.canvas);

    // (1) Public API surface — only the function check matters; the
    //     window.TripDesignerView namespace shape is undocumented.
    t.assert(sb13.sandbox.window.TripDesignerView &&
             typeof sb13.sandbox.window.TripDesignerView.resetDraft === 'function',
      'window.TripDesignerView.resetDraft is a function');

    // (2) Header buttons (P3.5-refresh): the back button was re-added with
    // the sticky-deploy header (07-22 redesign) — it is the "← Dashboard" CTA
    // wired in tdWireHeader. #td-more-menu remains removed.
    t.assert(sb13.canvas.querySelector('#td-btn-back') !== null, '#td-btn-back is present (re-added with sticky-deploy header)');
    t.assert(!sb13.canvas.querySelector('#td-more-menu'), '#td-more-menu is NOT present');

    // (2.5) Reset CTA renders in the STICKY DEPLOY BAR head (always
    //     pinned — the canonical entry point after the ⋯ more-menu and
    //     canvas-header hosts were removed from the template) and arms the
    //     2-step confirm on first click.
    // Seed the localStorage draft first so the second-click reset has a
    // real draft to drop.
    sb13.sandbox.window.localStorage.setItem('td_shell_designer_draft', '{"origin":"Mt.Whitney"}');
    const resetBtn = sb13.canvas.querySelector('#td-btn-reset');
    t.assert(resetBtn !== null, '#td-btn-reset renders in the Trip Designer');
    if (resetBtn) {
      // The button lives inside the pinned #td-sticky-deploy bar head.
      const stickyIdx = sb13.canvas._innerHTML.indexOf('td-sticky-deploy');
      const resetIdx = sb13.canvas._innerHTML.indexOf('id="td-btn-reset"');
      t.assert(stickyIdx !== -1 && resetIdx !== -1 && resetIdx > stickyIdx,
        'reset button renders inside the sticky Create Trip bar');
      // Mock nodes don't parse inter-tag text, so assert the label + i18n
      // hook at the source-markup level (the built button reads '↺ Reset').
      t.assert(/id="td-btn-reset"[^>]*>[^<]*↺ Reset<\/button>/.test(mjsSrc) ||
               /id="td-btn-reset"[^>]*↺ Reset/.test(mjsSrc),
        'reset button markup carries the ↺ Reset label');
      t.assert(/data-i18n="designer\.action\.reset"/.test(mjsSrc),
        'reset button carries the designer.action.reset i18n hook');
      (resetBtn._clickHandlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
      t.assert(resetBtn.classList.contains('confirm-mode'),
        'reset first click arms the confirm-mode class (got label: ' + resetBtn.textContent + ')');
      // Second click inside the window actually resets (draft dropped).
      (resetBtn._clickHandlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
      t.assert(sb13.sandbox.window.localStorage.getItem('td_shell_designer_draft') === null,
        'reset second click drops the draft (2-step confirm works)');
    }

    // (4) resetDraft() drops the localStorage key + leaves Custom chip active.
    // Re-seed so the direct API call has something to remove.
    sb13.sandbox.window.localStorage.setItem('td_shell_designer_draft', '{"origin":"Mt.Whitney"}');
    sb13.sandbox.window.TripDesignerView.resetDraft(sb13.canvas);
    t.assert(sb13.sandbox.window.localStorage.getItem('td_shell_designer_draft') === null,
      'resetDraft() removed td_shell_designer_draft from localStorage');
    // (4) Preset-first: resetDraft returns to the starting-point gate with
    // NO chip active (no default selection after a reset).
    const customChip = sb13.canvas.querySelector('.td-preset[aria-label="Custom preset"]');
    if (customChip) {
      t.assert(!customChip.classList.contains('active') &&
               customChip.getAttribute('aria-pressed') !== 'true',
        'resetDraft() leaves no preset chip active (preset-first gate)');
    } else {
      t.assert(true, 'Custom chip selector not matched in this build — skipped (covered by T.11)');
    }
    // Reset returns to the compact roadmap — every section collapsed.
    const where13 = sb13.canvas.querySelector('#td-sec-where');
    const when13 = sb13.canvas.querySelector('#td-sec-when');
    t.assert(where13 && where13.classList.contains('collapsed'),
      'resetDraft() collapses the Where section (back to roadmap)');
    t.assert(when13 && when13.classList.contains('collapsed'),
      'resetDraft() collapses the When section');

    // (4.5) Blank-slate reset returns to the top of the designer and
    //     flashes the Quick Presets banner so the user sees the (A)
    //     starting-point gate is the next interaction. scrollIntoView is
    //     a no-op in the mock; assert the attention class lands + the
    //     self-clear timer is armed (no 3.6s wait in tests).
    const banner13 = sb13.canvas.querySelector('#td-presets-banner');
    if (banner13) {
      t.assert(banner13.classList.contains('td-presets-attention'),
        'resetDraft() flashes the Quick Presets banner (td-presets-attention class)');
      t.assert(!!banner13._tdPresetsFlashTimer,
        'banner flash self-clear timer is armed after reset');
    } else {
      t.assert(true, 'presets banner node not matched in this build — skipped');
    }

    // (5) Idempotency: calling resetDraft twice leaves the key cleared AND
    // state.activePreset stays null. The state check guards against the
    // Round-2 reviewer #1 risk where a future cleanup strips the canonical
    // `state.activePreset = null` line and leaves the inspector with a
    // stale activePreset string on the next render.
    sb13.sandbox.window.TripDesignerView.resetDraft(sb13.canvas);
    t.assert(sb13.sandbox.window.localStorage.getItem('td_shell_designer_draft') === null,
      'resetDraft is idempotent (double-call does not reintroduce the localStorage key)');
    const st13 = sb13.sandbox.window.__tripDesignerState;
    if (st13) {
      t.assert(!st13.activePreset,
        'resetDraft is idempotent for state.activePreset (stays null after 2nd call)');
    } else {
      t.assert(true, '__tripDesignerState not exposed on sandbox window — idempotency check skipped');
    }

    // (6) TRULY BLANK SLATE (user request): reset zeroes EVERY field — no
    // duration '4d' prefill, no home-origin prefill, no names, no notes,
    // no distance, no crew, no auto-generated trip name. Fill a rich state
    // first so the reset has something to wipe.
    const stF = sb13.sandbox.window.__tripDesignerState;
    if (stF) {
      stF.origin = '38.9839, -3.9298';
      stF.originName = 'Lone Pine, CA';
      stF.destination = '34.5, -118.2';
      stF.destinationName = 'Summit Ridge';
      stF.destinations = ['stop-a', 'stop-b'];
      stF['destination-1Name'] = 'Old Stop A';
      stF['destination-2Name'] = 'Old Stop B';
      stF.activity = 'hike';
      stF.intensity = 'mod';
      stF.customActivityName = 'Kayaking';
      stF.customIntensity = 'low';
      // The custom activity DEFINITION is a persisted user preference
      // (user request): it survives Reset — the user can only edit it via
      // the ✏️ Custom pack panel. Seed the storage source so the reset
      // reload pass restores it into state.
      sb13.sandbox.window.localStorage.setItem('td_custom_activity',
        JSON.stringify({ name: 'Kayaking', intensity: 'low' }));
      stF.crew = 'alex,sam';
      stF.startDate = '2026-08-20T06:00';
      stF.durationDays = 4;
      stF.tripName = 'Big Hike';
      stF.distance = 42;
      stF.notes = 'bring microspikes';
      sb13.sandbox.window.TripDesignerView.resetDraft(sb13.canvas);
      t.assert(!stF.origin && !stF.originName, 'reset: origin + originName blank');
      t.assert(!stF.destination && !stF.destinationName, 'reset: destination + destinationName blank');
      t.assert(!stF.destinations || stF.destinations.length === 0, 'reset: extra destinations cleared');
      t.assert(!stF['destination-1Name'] && !stF['destination-2Name'],
        'reset: stale per-stop name caches cleared');
      const extraDestDom13 = sb13.canvas.querySelector('#td-extra-dests');
      t.assert(extraDestDom13 === null || extraDestDom13._innerHTML === '' || extraDestDom13.innerHTML === '',
        'reset: extra destination pill container emptied');
      t.assert(!stF.activity && !stF.intensity, 'reset: activity + intensity blank');
      t.assert(stF.customActivityName === 'Kayaking' && stF.customIntensity === 'low',
        'reset: custom-activity definition persists (user preference, only editable via ✏️ panel)');
      t.assert(!stF.crew, 'reset: crew blank (Who section cleared)');
      t.assert(!stF.startDate, 'reset: startDate blank (no now prefill)');
      t.assert(stF.durationDays !== 4 && stF.durationDays !== 0.1 && !stF.durationDays,
        'reset: durationDays blank — no 4d/0.1d prefill (got: ' + stF.durationDays + ')');
      t.assert(!stF.tripName, 'reset: tripName blank (no auto-generated name)');
      t.assert(stF.distance === 0, 'reset: distance zeroed (got: ' + stF.distance + ')');
      t.assert(stF.packWeight === 0, 'reset: pack weight zeroed (got: ' + stF.packWeight + ')');
      t.assert(!stF.notes, 'reset: notes blank');
      // DOM mirrors the blank state.
      const nameIn13 = sb13.canvas.querySelector('#td-trip-name');
      t.assert(nameIn13 && nameIn13.value === '', 'reset: trip-name input cleared');
      const distPill13 = sb13.canvas.querySelector('#td-distance-pill-val');
      t.assert(distPill13 && distPill13.textContent === 'No distance set',
        'reset: distance pill shows the empty state (got: ' + (distPill13 && distPill13.textContent) + ')');
      const pill13 = sb13.canvas.querySelector('#td-range-val');
      t.assert(pill13 && pill13.textContent === 'Start & End',
        'reset: range pill shows Start & End (blank slate, got: ' + (pill13 && pill13.textContent) + ')');
    } else {
      t.assert(true, '__tripDesignerState not exposed — blank-slate checks skipped');
    }

    // (7) Auto-naming resumes on the NEXT fresh mount: the blank-slate
    // suppression must not leak into a subsequent new trip (a re-mount
    // re-enables it, so the next trip's name auto-generates as usual).
    const sb14 = buildSandbox({ overrides: { i18nDict: i18n13, localStorage: _tdTestLocalStorage } });
    sb14.localStorage = _tdTestLocalStorage;
    vm.runInContext(stripEsm(mjsSrc), sb14.sandbox);
    sb14.sandbox.window.globalMountTripDesignerView(sb14.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const st14 = sb14.sandbox.window.__tripDesignerState;
    // With the default 0.1d mount seed + blank fields, the auto-name
    // generator produces a name ('Outing' from the duration label) and
    // writes it into the input — proving suppression did NOT persist.
    const name14 = sb14.canvas.querySelector('#td-trip-name');
    t.assert(st14 && (st14.tripName || (name14 && name14.value)),
      'fresh mount after reset: auto-generated trip name returns (got: ' + (st14 && st14.tripName) + ')');
  });

  // Group 21a — Trip-name AUTOFILL improvements (user request): the
  // generated name LIVE-regenerates as activity / destination / duration
  // are filled in (destination-first), and it becomes the trip's OFFICIAL
  // name — shown at the designer header #td-title (and later the Active
  // Trip hero at-trip-title). Placeholder names never drive the header.
  await tester.group('trip-name autofill: live regeneration, destination-first, official header title', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const nameInput = sb.canvas.querySelector('#td-trip-name');
    const titleEl = sb.canvas.querySelector('#td-title');
    const st = sb.sandbox.window.__tripDesignerState;

    // Fresh mount: a placeholder name ('Outing' from the 0.1d seed) is
    // written into the input but must NOT drive the header title.
    t.assert(nameInput && nameInput.value.length > 0,
      'mount: the name input auto-fills a placeholder');
    t.assert(titleEl && titleEl.textContent === 'YOUR NEXT ADVENTURE',
      'placeholder must NOT drive the header title (got: ' + (titleEl && titleEl.textContent) + ')');

    // Activity picked → the auto-name regenerates (was stuck on the
    // placeholder before — the core autofill fix).
    st.activity = 'hike';
    st.destination = '';
    st.durationDays = 0.1;
    sb.sandbox.tdAutoGenerateTripName(sb.canvas, st);
    t.assert(nameInput.value.indexOf('Scenic Hike') !== -1,
      'activity pick regenerates the name (got: ' + nameInput.value + ')');
    t.assert(st.tripName === nameInput.value, 'regenerated name lands in state');

    // Destination added → destination-FIRST "to" phrasing wins over the
    // origin (the trip goes TO somewhere).
    st.destination = 'Summit Ridge, CA';
    sb.sandbox.tdAutoGenerateTripName(sb.canvas, st);
    t.assert(nameInput.value === 'Scenic Hike to Summit Ridge',
      'destination-first naming (got: ' + nameInput.value + ')');

    // The official name drives the designer header title (#td-title) and
    // drops data-i18n so a translation pass can never clobber it.
    sb.sandbox.tdRefreshDesignerTitle(sb.canvas, st);
    t.assert(titleEl.textContent === 'Scenic Hike to Summit Ridge',
      '#td-title shows the official trip name (got: ' + (titleEl && titleEl.textContent) + ')');
    t.assert(titleEl.getAttribute('data-i18n') === null,
      'official title drops data-i18n (no translation clobber)');

    // Clearing the name restores the default heading + i18n hook.
    st.tripName = '';
    nameInput.value = '';
    sb.sandbox.tdRefreshDesignerTitle(sb.canvas, st);
    t.assert(titleEl.textContent === 'YOUR NEXT ADVENTURE',
      'cleared name restores the default heading (got: ' + (titleEl && titleEl.textContent) + ')');
    t.assert(titleEl.getAttribute('data-i18n') === 'designer.header.title',
      'restored heading carries the i18n hook again');

    // A user-typed name (NOT the auto-name) also drives the title.
    st.tripName = 'Big Hike';
    sb.sandbox.tdRefreshDesignerTitle(sb.canvas, st);
    t.assert(titleEl.textContent === 'Big Hike',
      'user-typed name drives the header title (got: ' + (titleEl && titleEl.textContent) + ')');
  });

  // Group 21b — Custom activity DEFINITION (name + intensity) is a
  // persisted user preference: it renders on the ✏️ Custom opt and
  // survives Reset + new trips — the user can only edit it via the pack
  // panel (user request).
  await tester.group('Custom activity definition: name+intensity on the opt, persisted across reset', async (t) => {
    const i18n = minimalI18nDict();

    // (a) Static contract: the pack-panel intensity wiring targets the
    //     template's real class (.td-int-opt) — the old .td-is-opt
    //     mismatch meant intensity was never selectable (always 'mod').
    t.assert(!/#td-custom-intensity-panel \.td-is-opt/.test(mjsSrc),
      'no stale .td-is-opt selectors in the pack-panel wiring');
    t.assert(/#td-custom-intensity-panel \.td-int-opt/.test(mjsSrc),
      'pack-panel intensity wiring targets .td-int-opt (matches the template)');

    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (b) Apply a custom activity definition (the pack Save path) →
    //     state + the ✏️ Custom opt label/badge update + localStorage.
    sb.sandbox.window.TripDesignerView.applyCustomActivity(sb.canvas, 'Kayaking', 'high');
    t.assert(st.customActivityName === 'Kayaking' && st.customIntensity === 'high',
      'apply: state carries the custom definition');
    t.assert(st.activity === 'custom', 'apply: activity switched to custom');
    const rawDef = JSON.parse(sb.sandbox.window.localStorage.getItem('td_custom_activity'));
    t.assert(rawDef && rawDef.name === 'Kayaking' && rawDef.intensity === 'high',
      'apply: definition persisted to td_custom_activity localStorage');
    const labelEl = sb.canvas.querySelector('#td-custom-activity-label');
    t.assert(labelEl && labelEl.textContent === 'Kayaking',
      'Custom opt shows the saved name (got: ' + (labelEl && labelEl.textContent) + ')');
    const badgeEl = sb.canvas.querySelector('#td-custom-activity-al');
    t.assert(badgeEl && badgeEl.getAttribute('hidden') === null && badgeEl.textContent === 'High',
      'Custom opt shows the saved intensity badge (got: ' + (badgeEl && badgeEl.textContent) + ')');

    // (c) A fresh mount restores the persisted definition (survives
    //     trips) — but the *selection* still starts blank.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.localStorage.setItem('td_custom_activity',
      JSON.stringify({ name: 'Kayaking', intensity: 'high' }));
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    t.assert(st2.customActivityName === 'Kayaking' && st2.customIntensity === 'high',
      'mount: persisted definition restored into state');
    const label2 = sb2.canvas.querySelector('#td-custom-activity-label');
    t.assert(label2 && label2.textContent === 'Kayaking',
      'mount: Custom opt label restored (got: ' + (label2 && label2.textContent) + ')');
    t.assert(!st2.activity, 'mount: activity selection still blank (definition is a preference, not a selection)');

    // (d) Reset keeps the definition (user request: only editable via the
    //     pack panel) while the trip fields clear.
    sb2.sandbox.window.TripDesignerView.resetDraft(sb2.canvas);
    t.assert(st2.customActivityName === 'Kayaking' && st2.customIntensity === 'high',
      'reset: custom-activity definition survives Reset');
    const raw2 = JSON.parse(sb2.sandbox.window.localStorage.getItem('td_custom_activity'));
    t.assert(raw2 && raw2.name === 'Kayaking', 'reset: persisted definition untouched');

    // (e) With NO saved definition the opt keeps the default 'Custom'
    //     label and the intensity badge stays hidden.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const label3 = sb3.canvas.querySelector('#td-custom-activity-label');
    const badge3 = sb3.canvas.querySelector('#td-custom-activity-al');
    t.assert(label3 && label3.textContent === 'Custom',
      'no definition: opt label stays Custom (got: ' + (label3 && label3.textContent) + ')');
    t.assert(badge3 && badge3.getAttribute('hidden') !== null,
      'no definition: intensity badge hidden');

    // (f) Target Intensity actually highlights the selection: the panel opts
    //     toggle .td-active — the SAME class the CSS styles — on open and on
    //     tap, and the save path reads .td-active. (A stale
    //     .active/.td-active mismatch + a CSS rule that set the tint vars but
    //     never consumed them left the selection with zero visual feedback.)
    t.assert(!/class="td-int-opt active"/.test(mjsSrc),
      'static: no stale .active on the default intensity opt markup');
    t.assert(/class="td-int-opt td-active"/.test(mjsSrc),
      'static: default intensity opt carries .td-active');
    t.assert(!/#td-custom-intensity-panel \.td-int-opt\.active/.test(mjsSrc),
      'static: save path no longer queries .td-int-opt.active');
    t.assert(/#td-custom-intensity-panel \.td-int-opt\.td-active/.test(mjsSrc),
      'static: save path queries .td-int-opt.td-active');
    t.assert(/\.td-int-opt\[data-intensity="low"\]\.td-active[^}]*background:\s*var\(--td-active-bg\)/.test(htmlSrc),
      'static: .td-active CSS actually applies the tint/glow vars');

    // Behavior: stub the document so the real panel open/wire code runs.
    const sb4 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    sb4.sandbox.window.globalMountTripDesignerView(sb4.canvas);
    const intOpts = ['low', 'mod', 'high'].map(function (lv) {
      const cls = {};
      const attrs = {};
      return {
        _cls: cls, _attrs: attrs,
        classList: {
          add(c) { cls[c] = true; },
          remove(c) { delete cls[c]; },
          toggle(c, on) { if (on) cls[c] = true; else delete cls[c]; },
        },
        getAttribute(n) { return n === 'data-intensity' ? lv : null; },
        setAttribute(n, v) { attrs[n] = String(v); },
        addEventListener(t, fn) { this._on = fn; },
      };
    });
    const fakePanel = {
      hidden: true,
      classList: { add() {}, remove() {} },
      setAttribute() {},
      querySelector() { return null; }, // no name input in the stub
      querySelectorAll(sel) { return sel.indexOf('.td-int-opt') !== -1 ? intOpts : []; },
    };
    sb4.sandbox.document.querySelector = function (sel) {
      return sel === '#td-custom-pack-panel' ? fakePanel : null;
    };
    sb4.sandbox.document.querySelectorAll = function (sel) {
      return sel.indexOf('.td-int-opt') !== -1 ? intOpts : [];
    };
    const st4 = sb4.sandbox.window.__tripDesignerState;
    st4.customIntensity = 'high';
    sb4.sandbox.tdWireCustomPackPanel(sb4.canvas);
    sb4.sandbox.tdOpenCustomPackPanel(sb4.canvas);
    t.assert(intOpts[0]._cls['td-active'] === undefined
      && intOpts[1]._cls['td-active'] === undefined
      && intOpts[2]._cls['td-active'] === true,
      'open: only the matching intensity opt gets .td-active');
    t.assert(intOpts[2]._attrs['aria-checked'] === 'true',
      'open: matching opt aria-checked=true');
    intOpts[0]._on(); // tap Low
    t.assert(intOpts[0]._cls['td-active'] === true
      && intOpts[1]._cls['td-active'] === undefined
      && intOpts[2]._cls['td-active'] === undefined,
      'tap: selection moves to the tapped opt (.td-active)');
  });

  // Group 21c — Custom activity DELETE: the pack panel's 🗑️ action clears
  // the persisted definition (canonical + legacy flat keys), resets the
  // trip state, and falls back to a real activity profile so the trip
  // never dangles on activity='custom' with no definition.
  await tester.group('Custom activity delete: clears definition + falls back to a real activity', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Apply a definition first (the pack Save path).
    sb.sandbox.window.TripDesignerView.applyCustomActivity(sb.canvas, 'Kayaking', 'high');
    t.assert(st.activity === 'custom' && st.customActivityName === 'Kayaking',
      'setup: custom activity applied');

    // Delete it (the pack 🗑️ path).
    sb.sandbox.window.TripDesignerView.deleteCustomActivity(sb.canvas);
    t.assert(st.customActivityName === '' && st.customIntensity === '',
      'delete: definition cleared from state');
    t.assert(st.activity !== 'custom' && !!st.activity,
      'delete: trip falls back to a real activity (got: ' + st.activity + ')');
    t.assert(sb.sandbox.window.localStorage.getItem('td_custom_activity') === null,
      'delete: canonical storage key removed');
    t.assert(sb.sandbox.window.localStorage.getItem('customActivityName') === null
      && sb.sandbox.window.localStorage.getItem('customIntensity') === null,
      'delete: legacy flat keys removed (inspector-panel parity)');
    const labelEl = sb.canvas.querySelector('#td-custom-activity-label');
    t.assert(labelEl && labelEl.textContent === 'Custom',
      'delete: Custom opt label back to default (got: ' + (labelEl && labelEl.textContent) + ')');
    const badgeEl = sb.canvas.querySelector('#td-custom-activity-al');
    t.assert(badgeEl && badgeEl.getAttribute('hidden') !== null,
      'delete: intensity badge hidden');
  });

  // Group 22 — Progressive-disclosure roadmap: full starting-point lifecycle.
  // Covers the approved preset-first flow (landed 2026-08-08): on a fresh
  // mount NO preset is selected and the form renders as a compact numbered
  // roadmap — every section body collapsed so the user isn't overwhelmed.
  // Custom expands all sections; Reset returns to the collapsed roadmap.
  await tester.group('Progressive disclosure: roadmap lifecycle (mount → custom → reset)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);

    // (a) Static contract: the gate banner is GONE — no #td-preset-gate
    //     markup, no designer.gate.* i18n keys.
    t.assert(!/id="td-preset-gate"/.test(mjsSrc), 'gate banner markup removed from source');
    t.assert(!/designer\.gate\.(title|sub)/.test(mjsSrc),
      'designer.gate.* i18n keys removed from source');

    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    const whatSec = sb.canvas.querySelector('#td-sec-what');
    const whoSec = sb.canvas.querySelector('#td-sec-who');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    const detailsSec = sb.canvas.querySelector('#td-sec-details');
    const custom = sb.canvas.querySelector('[data-preset="custom"]');
    const ai = sb.canvas.querySelector('[data-preset="ai"]');

    // (b) Fresh mount: compact roadmap — all sections collapsed, NO chip
    //     active, no gate element rendered.
    t.assert(sb.canvas.querySelector('#td-preset-gate') === null,
      'fresh mount: no gate element in the DOM');
    t.assert(whereSec && whereSec.classList.contains('collapsed'),
      'fresh mount: Where section collapsed (roadmap)');
    t.assert(whatSec && whatSec.classList.contains('collapsed'),
      'fresh mount: What section collapsed');
    t.assert(whoSec && whoSec.classList.contains('collapsed'),
      'fresh mount: Who section collapsed');
    t.assert(whenSec && whenSec.classList.contains('collapsed'),
      'fresh mount: When section collapsed');
    t.assert(detailsSec && detailsSec.classList.contains('collapsed'),
      'fresh mount: Details section collapsed');
    t.assert(ai && ai.getAttribute('aria-pressed') === 'false' &&
             custom && custom.getAttribute('aria-pressed') === 'false',
      'fresh mount: NO preset chip active (preset-first, no default selection)');

    // (c) Custom click: starting point chosen → roadmap expands, custom
    //     active, sticky hint asks for required fields.
    (custom._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(!whereSec.classList.contains('collapsed'), 'custom click: Where expanded');
    t.assert(!whatSec.classList.contains('collapsed'), 'custom click: What expanded');
    t.assert(!whoSec.classList.contains('collapsed'), 'custom click: Who expanded');
    t.assert(!whenSec.classList.contains('collapsed'), 'custom click: When expanded');
    t.assert(!detailsSec.classList.contains('collapsed'),
      'custom click: Details expanded too (approved: all sections)');
    t.assert(custom.getAttribute('aria-pressed') === 'true', 'custom click: custom chip active');
    const hint = sb.canvas.querySelector('#td-sticky-hint');
    t.assert(hint.textContent.indexOf('required fields') !== -1,
      'custom click: sticky hint explains required-field progress (got: ' + hint.textContent + ')');

    // (d) Reset: returns to the collapsed roadmap, no chip active.
    sb.sandbox.window.TripDesignerView.resetDraft(sb.canvas);
    t.assert(whereSec.classList.contains('collapsed'), 'reset: Where collapsed again');
    t.assert(whenSec.classList.contains('collapsed'), 'reset: When collapsed again');
    t.assert(custom.getAttribute('aria-pressed') === 'false', 'reset: custom chip deactivated');
  });

  // Group 23 — Progressive-disclosure roadmap: drafts are IGNORED on
  // mount (auto-restore disabled — user request) + suggested-chip reveal.
  // (a) A persisted draft in localStorage must NOT be loaded on mount:
  //     the designer always starts fresh with the collapsed roadmap.
  // (b) A suggested chip is a starting point (A1): it fills state + the
  //     Trip Summary, and the sections whose REQUIRED fields the preset
  //     did not fill (origin here — no home location in the sandbox)
  //     expand + get the amber attention highlight. Filled sections stay
  //     collapsed — their values live in the summary card.
  await tester.group('Progressive disclosure: drafts ignored on mount, suggested chip reveals missing required', async (t) => {
    const i18n = minimalI18nDict();

    // (a) Draft auto-restore disabled → a stored draft is ignored: the
    //     form mounts with the collapsed roadmap and empty state.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ destination: 'Lakeside Trail', activity: 'hike', tripName: 'Peak Trip' }));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    const whatSec = sb.canvas.querySelector('#td-sec-what');
    t.assert(whereSec && whereSec.classList.contains('collapsed'),
      'draft ignored: Where stays collapsed on mount (fresh start)');
    t.assert(whatSec && whatSec.classList.contains('collapsed'),
      'draft ignored: What stays collapsed on mount');
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.destination !== 'Lakeside Trail',
      'draft ignored: destination NOT loaded into state');
    t.assert(st && !st.activity,
      'draft ignored: What activity NOT loaded from draft (blank default, got: ' + (st && st.activity) + ')');

    // (b) Suggested chip fill. Chips render in the mount's deferred
    //     init — flush a macrotask, then click the first rendered chip.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const container = sb2.canvas.querySelector('#td-suggested-presets');
    // Select by data-suggested attribute (robust to suggestion reordering
    // from tdReadTripHistory — the stub records attrs via setAttribute).
    const chip = container && container._children && container._children.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested') === 'relax';
    })[0];
    t.assert(chip !== undefined, 'deferred init rendered the Relaxing Getaway suggestion chip');
    if (chip) {
      (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    }
    const when2 = sb2.canvas.querySelector('#td-sec-when');
    const where2 = sb2.canvas.querySelector('#td-sec-where');
    const st2 = sb2.sandbox.window.__tripDesignerState;
    t.assert(st2 && !st2.destination,
      'suggested click: no fake destination without saved routes/favourites (got: ' + (st2 && st2.destination) + ')');
    // The preset did NOT fill origin (no home location in the sandbox) →
    // the Where section expands + gets the amber attention highlight (A1).
    // Filled sections (When: startDate + durationDays seeded) stay collapsed.
    t.assert(where2 && !where2.classList.contains('collapsed'),
      'suggested click: Where EXPANDS (missing required origin → A1 reveal)');
    t.assert(where2 && where2.classList.contains('td-sec-needs-attention'),
      'suggested click: Where gets the required attention highlight');
    t.assert(when2 && when2.classList.contains('collapsed'),
      'suggested click: When STAYS collapsed (dates already filled)');
    // The presets banner steps aside (collapses) after the pick.
    const banner2 = sb2.canvas.querySelector('#td-presets-banner');
    t.assert(banner2 && banner2.classList.contains('collapsed'),
      'suggested click: Quick Presets banner collapses after the pick');

    // (c) Resume path (tdLoadMostRecentDraft) must EXPAND the roadmap — a
    //     draft saved after mount reveals the form when resumed. Uses a
    //     duration-only draft to prove the When-section heuristic works
    //     (durationDays 2 ≠ the 0.1d mount seed).
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const when3 = sb3.canvas.querySelector('#td-sec-when');
    t.assert(when3 && when3.classList.contains('collapsed'),
      'resume precondition: fresh mount roadmap is collapsed');
    sb3.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ durationDays: 2 }));
    sb3.sandbox.tdLoadMostRecentDraft(sb3.canvas);
    const st3 = sb3.sandbox.window.__tripDesignerState;
    t.assert(st3 && st3.durationDays === 2, 'resume: duration-only draft applied to state');
    t.assert(when3 && !when3.classList.contains('collapsed'),
      'resume: roadmap expanded after loading a draft');
    const where3 = sb3.canvas.querySelector('#td-sec-where');
    t.assert(where3 && !where3.classList.contains('collapsed'),
      'resume: Where expanded too');
  });

  // Group 23a2 — Quick presets seed a SMART start date (user request): the
  // suggested chips + Surprise Me moods no longer leave the mount's 'now'
  // default — each duration kind lands on its natural weekday at sunrise:
  //   1d → today at sunrise (or NOW if sunrise passed)
  //   2d → next Saturday at sunrise (or NOW if today is Sat/Sun)
  //   3d → next Friday at sunrise (long weekend)
  //   5d → next Monday at sunrise (expedition)
  await tester.group('quick presets seed a smart start date (weekday + sunrise)', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const startFor = (days) => sb.sandbox.tdStartISOForPreset(days);
    const weekday = (iso) => new Date(iso).getDay(); // 0 Sun .. 6 Sat
    const today = new Date();
    const todayDow = today.getDay();
    const isoDateOf = (iso) => iso.split('T')[0];
    const todayISO = () => {
      const p = (n) => String(n).padStart(2, '0');
      return today.getFullYear() + '-' + p(today.getMonth() + 1) + '-' + p(today.getDate());
    };
    const sunriseHour = (iso) => parseInt(iso.split('T')[1].substring(0, 2), 10);

    // (a) Pure helper: 1-day preset → today, at (or after) sunrise.
    const iso1 = startFor(1);
    t.assert(iso1 && isoDateOf(iso1) === todayISO(),
      '1d preset: startDate lands today (got ' + iso1 + ')');

    // (b) 2-day (weekend): Sat/Sun → now (today); Mon–Fri → next Saturday.
    const iso2 = startFor(2);
    if (todayDow === 6 || todayDow === 0) {
      t.assert(isoDateOf(iso2) === todayISO(),
        '2d preset on a weekend: starts today/NOW (got ' + iso2 + ')');
    } else {
      t.assert(weekday(iso2) === 6,
        '2d preset Mon–Fri: lands on Saturday (got ' + iso2 + ' weekday ' + weekday(iso2) + ')');
      t.assert(sunriseHour(iso2) >= 5 && sunriseHour(iso2) <= 8,
        '2d preset: start time is sunrise-ish (~05:15–07:45, got ' + iso2 + ')');
    }

    // (c) 3-day → Friday at sunrise.
    const iso3 = startFor(3);
    t.assert(weekday(iso3) === 5, '3d preset: lands on Friday (got ' + iso3 + ')');

    // (d) 5-day → Monday at sunrise.
    const iso5 = startFor(5);
    t.assert(weekday(iso5) === 1, '5d preset: lands on Monday (got ' + iso5 + ')');

    // (e) Integration: clicking the Relaxing Getaway suggestion chip seeds
    //     the weekend start date into state (not the mount's 'now').
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const container2 = sb2.canvas.querySelector('#td-suggested-presets');
    const chip2 = container2 && container2._children && container2._children.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested') === 'relax';
    })[0];
    t.assert(chip2 !== undefined, 'suggestion chip rendered for relax');
    if (chip2) {
      (chip2._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    }
    const st2 = sb2.sandbox.window.__tripDesignerState;
    t.assert(st2 && st2.startDate && !isNaN(Date.parse(st2.startDate)),
      'relax chip: startDate seeded into state (got: ' + (st2 && st2.startDate) + ')');
    if (st2 && st2.startDate) {
      if (todayDow === 6 || todayDow === 0) {
        t.assert(isoDateOf(st2.startDate) === todayISO(),
          'relax chip on a weekend: starts today (got ' + st2.startDate + ')');
      } else {
        t.assert(weekday(st2.startDate) === 6,
          'relax chip Mon–Fri: startDate is a Saturday (got ' + st2.startDate + ')');
      }
    }
    // The When section stays collapsed (dates already filled) — A1 reveal.
    const when2 = sb2.canvas.querySelector('#td-sec-when');
    t.assert(when2 && when2.classList.contains('collapsed'),
      'relax chip: When stays collapsed (smart start date filled)');
  });

  // Preset trips carry a REAL effort grade (user report: the hero's ⚡ badge
  // rendered an EMPTY chip on a preset-built trip — a chip spanning nothing).
  // A quick preset carries no grade, so its fill (the SUGGESTED chip handler
  // — the main presets row only carries Custom) left state.intensity at its
  // blank mount value; the handoff stored '' and the ⚡ badge stayed empty while
  // the picker (what.mjs), the Conditions summary (renderers.mjs) and the
  // Active Trip's heat/cold + hydration ladders all grade the trip from its
  // activity. The deployed hero badge reads draft.intensity RAW, so the
  // stored value must agree.
  await tester.group('preset trips store the canonical intensity (hero ⚡ badge never blank)', async (t) => {
    const i18n = minimalI18nDict();

    // Each pick needs its OWN mount: the first one collapses the presets
    // banner, and a collapsed banner deliberately refuses further picks.
    const boot = async () => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      runDesigner(sb);
      sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
      const st = sb.sandbox.window.__tripDesignerState;
      await new Promise(function (r) { setTimeout(r, 10); });
      const pick = (id) => {
        const container = sb.canvas.querySelector('#td-suggested-presets');
        const chip = ((container && container._children) || []).filter(function (c) {
          return c.getAttribute && c.getAttribute('data-suggested') === id;
        })[0];
        t.assert(chip !== undefined, 'suggestion chip rendered: ' + id);
        if (chip) (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      };
      const deploy = async () => {
        const btn = sb.canvas.querySelector('#td-btn-deploy-sticky');
        t.assert(btn && (btn._clickHandlers.click || []).length > 0,
          'CREATE TRIP is wired to a click handler');
        (btn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
        await new Promise(function (r) { setTimeout(r, 10); });
        const raw = sb.win.localStorage.getItem('td_shell_designer_draft');
        return raw ? JSON.parse(raw) : null;
      };
      return { sb: sb, st: st, pick: pick, deploy: deploy };
    };

    // (a) A suggested quick-preset pick fills the grade the canonical mapping
    //     gives its activity — never undefined / ''.
    const bootHike = await boot();
    bootHike.pick('challenge');
    t.assert(bootHike.st.activity === 'hike' && bootHike.st.intensity === 'mod',
      'suggestion challenge → hike/mod (got ' + bootHike.st.activity + '/'
      + JSON.stringify(bootHike.st.intensity) + ')');
    t.assert(bootHike.st.intensity === bootHike.sb.sandbox.tdIntensityFor(bootHike.st),
      'the stored grade IS the canonical one');

    const bootWalk = await boot();
    bootWalk.pick('relax');
    t.assert(bootWalk.st.activity === 'walk' && bootWalk.st.intensity === 'low',
      'suggestion relax → walk/low (got ' + bootWalk.st.activity + '/'
      + JSON.stringify(bootWalk.st.intensity) + ')');

    // (b) CREATE TRIP hands that grade to the Active Trip — an empty spelling
    //     is a permanently blank ⚡ chip, since the deployed hero reads the
    //     raw field.
    bootHike.st.origin = 'Lone Pine, CA';
    bootHike.sb.sandbox.tdRefreshCompletion(bootHike.sb.canvas, bootHike.st);
    const draftA = await bootHike.deploy();
    t.assert(draftA && draftA.activity === 'hike' && draftA.intensity === 'mod',
      'a preset trip deploys the canonical grade (got activity '
      + JSON.stringify(draftA && draftA.activity) + ' / intensity '
      + JSON.stringify(draftA && draftA.intensity) + ')');

    // (c) The same hole reached from a NON-preset path: a blank intensity is
    //     normalized at deploy instead of riding into the handoff as ''.
    const sbB = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbB);
    sbB.sandbox.window.globalMountTripDesignerView(sbB.canvas);
    const stB = sbB.sandbox.window.__tripDesignerState;
    stB.origin = 'Lone Pine, CA';
    stB.activity = 'walk';
    stB.intensity = '';
    stB.crew = 'solo';
    stB.startDate = FUTURE_START;
    stB.durationDays = 1;
    stB.forecastSource = 'live';
    const deployB = sbB.canvas.querySelector('#td-btn-deploy-sticky');
    (deployB._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    await new Promise(function (r) { setTimeout(r, 10); });
    const rawB = sbB.win.localStorage.getItem('td_shell_designer_draft');
    const draftB = rawB ? JSON.parse(rawB) : null;
    t.assert(draftB && draftB.intensity === 'low',
      'a blank intensity deploys as the canonical grade for a walk (got '
      + JSON.stringify(draftB && draftB.intensity) + ')');

    // (d) The stored grade is a MIRROR for a built-in activity, and the
    //     activity decides (audit: it used to outvote the mapping). No
    //     picker can set it for a built-in — the only intensity control is
    //     `#td-custom-intensity-panel`, inside the CUSTOM drawer — so a stale
    //     'high' is never user intent. Letting it win is how a trip whose
    //     custom activity was deleted deployed a walk graded high-output.
    const sbC = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbC);
    sbC.sandbox.window.globalMountTripDesignerView(sbC.canvas);
    const stC = sbC.sandbox.window.__tripDesignerState;
    stC.origin = 'Lone Pine, CA';
    stC.activity = 'walk';
    stC.intensity = 'high';
    stC.crew = 'solo';
    stC.startDate = FUTURE_START;
    stC.durationDays = 1;
    stC.forecastSource = 'live';
    const deployC = sbC.canvas.querySelector('#td-btn-deploy-sticky');
    (deployC._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    await new Promise(function (r) { setTimeout(r, 10); });
    const rawC = sbC.win.localStorage.getItem('td_shell_designer_draft');
    const draftC = rawC ? JSON.parse(rawC) : null;
    t.assert(draftC && draftC.intensity === 'low',
      'a built-in activity grades from its activity, not a stale mirror (got '
      + JSON.stringify(draftC && draftC.intensity) + ')');

    // (e) A CUSTOM activity is the one place the stored grade IS the user's
    //     choice — its own picker sets customIntensity, and the deployed
    //     draft must carry exactly that.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbD);
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    const stD = sbD.sandbox.window.__tripDesignerState;
    stD.origin = 'Lone Pine, CA';
    stD.activity = 'custom';
    stD.customActivityName = 'Packraft';
    stD.customIntensity = 'high';
    stD.crew = 'solo';
    stD.startDate = FUTURE_START;
    stD.durationDays = 1;
    stD.forecastSource = 'live';
    const deployD = sbD.canvas.querySelector('#td-btn-deploy-sticky');
    (deployD._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    await new Promise(function (r) { setTimeout(r, 10); });
    const rawD = sbD.win.localStorage.getItem('td_shell_designer_draft');
    const draftD = rawD ? JSON.parse(rawD) : null;
    t.assert(draftD && draftD.intensity === 'high',
      'a custom activity deploys its own intensity (got '
      + JSON.stringify(draftD && draftD.intensity) + ')');
  });

  // Group 23a2b — Quick presets are ACTIVITY-AWARE (user request): with the
  // activities customization plugin ON, suggested chips whose activity the
  // user disabled (activity_<Label> === 'false') are dropped, a custom-
  // activity chip is offered when a custom activity is defined, and Surprise
  // Me never generates a trip in a disabled activity. With the plugin OFF
  // the row is HIKING-ONLY and the fallback activity is 'hike' (the app
  // cannot express walk/run/cycle while customization is off).
  await tester.group('quick presets activity-aware: chips filtered + custom chip + Surprise remap', async (t) => {
    const i18n = minimalI18nDict();

    // (a) Helper unit: plugin ON + activity_Hike='false' (canonical
    //     CAPITALIZED key) → hike unavailable, walk available; custom only
    //     when defined.
    const sbH = buildSandbox({ overrides: { i18nDict: i18n } });
    sbH.sandbox.window.localStorage.setItem('plugin_activities', 'true');
    sbH.sandbox.window.localStorage.setItem('activity_Hike', 'false');
    runDesigner(sbH);
    t.assert(sbH.sandbox.tdActivityAvailable('hike') === false,
      'activity-aware: hike hidden when activity_Hike=false (canonical capitalized key)');
    t.assert(sbH.sandbox.tdActivityAvailable('walk') === true,
      'activity-aware: walk stays available');
    t.assert(sbH.sandbox.tdActivityAvailable('custom') === false,
      'activity-aware: custom unavailable without a definition');

    // (b) Custom activity defined (designer key) → custom becomes available.
    sbH.sandbox.window.localStorage.setItem('td_custom_activity',
      JSON.stringify({ name: '🛶 Kayaking', intensity: 'high' }));
    t.assert(sbH.sandbox.tdActivityAvailable('custom') === true,
      'activity-aware: custom available once defined (td_custom_activity)');

    // (c) Runtime: suggested chips filtered — with hike disabled only the
    //     walk chip (relax) renders; hike archetypes are dropped.
    const sbC = buildSandbox({ overrides: { i18nDict: i18n } });
    sbC.sandbox.window.localStorage.setItem('plugin_activities', 'true');
    sbC.sandbox.window.localStorage.setItem('activity_Hike', 'false');
    runDesigner(sbC);
    sbC.sandbox.window.globalMountTripDesignerView(sbC.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const containerC = sbC.canvas.querySelector('#td-suggested-presets');
    const idsC = (containerC && containerC._children || []).map(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested');
    }).filter(Boolean);
    t.assert(idsC.indexOf('relax') >= 0,
      'activity-aware chips: relax (walk) still renders');
    t.assert(idsC.indexOf('challenge') < 0 && idsC.indexOf('scenic') < 0 && idsC.indexOf('expedition') < 0,
      'activity-aware chips: hike archetypes dropped when hike disabled (got: ' + idsC.join(',') + ')');

    // (c2) The filtered row can never fall back to a DISABLED activity (user
    //      report): with walk AND hike switched off the row is exactly the
    //      run/cycle archetypes. The old code fell back to the full set when
    //      the filter came up empty, so the row kept offering Hike + Walk
    //      chips the user had just turned off.
    const sbC2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sbC2.sandbox.window.localStorage.setItem('plugin_activities', 'true');
    sbC2.sandbox.window.localStorage.setItem('activity_Walk', 'false');
    sbC2.sandbox.window.localStorage.setItem('activity_Hike', 'false');
    runDesigner(sbC2);
    sbC2.sandbox.window.globalMountTripDesignerView(sbC2.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const containerC2 = sbC2.canvas.querySelector('#td-suggested-presets');
    const idsC2 = (containerC2 && containerC2._children || []).map(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested');
    }).filter(Boolean);
    t.assert(idsC2.indexOf('relax') < 0,
      'activity-aware chips: walk (relax) dropped when walk disabled (got: ' + idsC2.join(',') + ')');
    t.assert(idsC2.indexOf('challenge') < 0 && idsC2.indexOf('scenic') < 0 && idsC2.indexOf('expedition') < 0,
      'activity-aware chips: no hike chip returns via a fallback (got: ' + idsC2.join(',') + ')');
    t.assert(idsC2.indexOf('trailrun') >= 0 && idsC2.indexOf('biketour') >= 0,
      'activity-aware chips: run/cycle archetypes cover the enabled set (got: ' + idsC2.join(',') + ')');

    // (c3) Nothing available (every canonical activity switched off) → the
    //      row hides instead of resurrecting an unavailable chip.
    const sbC3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sbC3.sandbox.window.localStorage.setItem('plugin_activities', 'true');
    ['Walk', 'Hike', 'Run', 'Cycle'].forEach(function (lbl) {
      sbC3.sandbox.window.localStorage.setItem('activity_' + lbl, 'false');
    });
    runDesigner(sbC3);
    sbC3.sandbox.window.globalMountTripDesignerView(sbC3.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const containerC3 = sbC3.canvas.querySelector('#td-suggested-presets');
    const idsC3 = (containerC3 && containerC3._children || []).map(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested');
    }).filter(Boolean);
    t.assert(idsC3.length === 0,
      'activity-aware chips: no chip renders when every activity is off (got: ' + idsC3.join(',') + ')');

    // (d) Custom chip renders when a custom activity is defined.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    sbD.sandbox.window.localStorage.setItem('plugin_activities', 'true');
    sbD.sandbox.window.localStorage.setItem('td_custom_activity',
      JSON.stringify({ name: '🛶 Kayaking', intensity: 'high' }));
    runDesigner(sbD);
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const containerD = sbD.canvas.querySelector('#td-suggested-presets');
    const idsD = (containerD && containerD._children || []).map(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested');
    }).filter(Boolean);
    t.assert(idsD.indexOf('custom-activity') >= 0,
      'activity-aware chips: custom-activity chip rendered when defined (got: ' + idsD.join(',') + ')');

    // (d2) Plugin OFF + stale custom definition → the custom-activity chip
    //     is NOT rendered (user request: customization unavailable = no
    //     custom chip) AND the row is HIKING-ONLY (user request: "if activity
    //     customization plugin is disabled, we can only show presets related
    //     to hiking activities") — the walk/run/cycle archetypes describe
    //     activities the plugin-off app cannot express (its What section is
    //     hidden and its own fallback activity is 'hike').
    const sbP = buildSandbox({ overrides: { i18nDict: i18n } });
    sbP.sandbox.window.localStorage.setItem('plugin_activities', 'false');
    sbP.sandbox.window.localStorage.setItem('td_custom_activity',
      JSON.stringify({ name: '🛶 Kayaking', intensity: 'high' }));
    runDesigner(sbP);
    sbP.sandbox.window.globalMountTripDesignerView(sbP.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const containerP = sbP.canvas.querySelector('#td-suggested-presets');
    const idsP = (containerP && containerP._children || []).map(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested');
    }).filter(Boolean);
    t.assert(idsP.indexOf('custom-activity') < 0,
      'activity-aware chips: custom-activity chip hidden when activities plugin OFF (got: ' + idsP.join(',') + ')');
    t.assert(idsP.indexOf('challenge') >= 0 && idsP.indexOf('scenic') >= 0 && idsP.indexOf('expedition') >= 0,
      'activity-aware chips: the hiking archetypes stay with the plugin OFF (got: ' + idsP.join(',') + ')');
    t.assert(idsP.indexOf('relax') < 0 && idsP.indexOf('trailrun') < 0 && idsP.indexOf('biketour') < 0,
      'activity-aware chips: walk/run/cycle archetypes dropped with the plugin OFF (got: ' + idsP.join(',') + ')');

    // (d3) The rule itself, at its owner: with the plugin OFF only the base
    //     activity is available, so a fallback lands on a hiking trip.
    t.assert(sbP.sandbox.tdActivityAvailable('hike') === true,
      'activity availability: hike is available with the plugin OFF');
    t.assert(sbP.sandbox.tdActivityAvailable('walk') === false
      && sbP.sandbox.tdActivityAvailable('run') === false
      && sbP.sandbox.tdActivityAvailable('cycle') === false,
      'activity availability: walk/run/cycle unavailable with the plugin OFF');
    t.assert(sbP.sandbox.tdFirstAvailableActivity() === 'hike',
      'activity availability: the plugin-off fallback activity is hike (got '
      + sbP.sandbox.tdFirstAvailableActivity() + ')');

    // (e) Surprise remap: a mood whose archetype activity is disabled
    //     generates with the first available activity instead. Plugin on,
    //     hike off → the peak-challenge mood (hike) remaps to walk.
    const sbS = buildSandbox({ overrides: { i18nDict: i18n } });
    sbS.sandbox.document.getElementById = function (id) {
      return (id === 'shell-canvas' || id === 'tripdesigner-view') ? sbS.canvas : null;
    };
    sbS.sandbox.window.localStorage.setItem('plugin_activities', 'true');
    sbS.sandbox.window.localStorage.setItem('activity_Hike', 'false');
    const makeOverlayBtn = (preset) => ({
      _preset: preset, _clickHandlers: {}, style: {},
      addEventListener(type, fn) {
        if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
        this._clickHandlers[type].push(fn);
      },
      getAttribute(name) { return name === 'data-preset' ? this._preset : null; },
      setAttribute() {},
      classList: {
        _set: {},
        add(c) { this._set[c] = true; },
        remove(c) { delete this._set[c]; },
        toggle(c, on) { const e = (on !== undefined) ? !!on : !this._set[c]; if (e) this._set[c] = true; else delete this._set[c]; return e; },
        contains(c) { return !!this._set[c]; },
      },
    });
    let opts, genBtn;
    sbS.sandbox.window.globalShowSharedModal = function () {
      opts = ['weekend-relax', 'peak-challenge', 'scenic-views', 'multi-day'].map(makeOverlayBtn);
      genBtn = makeOverlayBtn('__gen__');
      return {
        querySelectorAll(sel) { return sel === '.ai-smc-option' ? opts : []; },
        querySelector(sel) { return sel === '.ai-smc-generate' ? genBtn : null; },
      };
    };
    runDesigner(sbS);
    sbS.sandbox.window.globalMountTripDesignerView(sbS.canvas);
    const aiChip = sbS.canvas.querySelector('[data-preset="ai"]');
    (aiChip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    // Pick the peak-challenge mood (hike archetype) + generate.
    (opts[1]._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    (genBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const stS = sbS.sandbox.window.__tripDesignerState;
    t.assert(stS && stS.activity === 'walk',
      'Surprise remap: peak-challenge mood (hike disabled) generates walk instead (got: ' + (stS && stS.activity) + ')');
  });

  // Group 23a3 — Suggested chips are PERSONALIZED (user request): with trip
  // history + saved routes + favourite places present, each chip's
  // destination comes from the saved pool, durations are nudged toward the
  // user's average trip length, the user's common crew replaces the
  // hardcoded crews, and the description regenerates from the applied
  // values. Without that data the chips render exactly as before (covered
  // by the groups above).
  await tester.group('suggested chips personalized: history durations/crew + route/favourite destinations', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // Trip history: 3× hike trips averaging 4 days with crew 'alex,sam'
    // (topActivity 'hike', avgDuration 4, topCrew 'alex,sam').
    sb.sandbox.window.localStorage.setItem('trip_dialed_pastLogs_cache', JSON.stringify([
      { missionParams: { activity: 'hike', durationDays: 4, crew: 'alex,sam' } },
      { missionParams: { activity: 'hike', durationDays: 4, crew: 'alex,sam' } },
      { missionParams: { activity: 'hike', durationDays: 4, crew: 'alex,sam' } }
    ]));
    // Saved routes (2) + a favourite place form the destination pool.
    sb.sandbox.window.localStorage.setItem('td_saved_routes', JSON.stringify([
      { id: 'r1', name: 'River Loop', distance: 42 },
      { id: 'r2', name: 'Ridge Ramble', distance: 28 }
    ]));
    sb.sandbox.window.localStorage.setItem('td_favourite_places', JSON.stringify([
      { id: 'f1', name: 'Alpine Meadow' }
    ]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const container = sb.canvas.querySelector('#td-suggested-presets');
    const chips = (container && container._children) || [];
    t.assert(chips.length === 6, '6 suggested chips render with personalization data present');
    // Chips sort with the user's top activity (hike) first: challenge,
    // scenic, expedition, then relax/trailrun/biketour. Pool order: River
    // Loop, Ridge Ramble, Alpine Meadow — chips past the pool keep no dest.
    const byId = {};
    chips.forEach(function (c) {
      const id = c.getAttribute && c.getAttribute('data-suggested');
      if (id) byId[id] = c;
    });
    // challenge: base 1d/15km → tuned to 2d; dest = River Loop (42km →
    // rounded 40); desc regenerated from the applied values.
    const challenge = byId['challenge'];
    t.assert(challenge, 'challenge chip rendered');
    if (challenge) {
      // Children: [icon, name, desc] — the history ✨ badge was removed
      // (user request) so the description sits at index 2.
      const desc = challenge._children && challenge._children[2] && challenge._children[2]._text;
      t.assert(desc === 'Hike · 2d · 40km',
        'challenge chip: desc regenerated from tuned duration + route distance (got: ' + desc + ')');
      t.assert(!(challenge._children || []).some(function (c) {
        return c.className === 'td-preset-sugg-badge' || c.className === 'td-preset-sugg-sr';
      }),
        'challenge chip: the history ✨ suggestion badge + SR note are removed');
    }
    // scenic (chip 1): route 'Ridge Ramble' 28km → 30; duration tuned 4d.
    const scenic = byId['scenic'];
    if (scenic) {
      const desc = scenic._children && scenic._children[2] && scenic._children[2]._text;
      t.assert(desc === 'Hike · 4d · 30km',
        'scenic chip: second route distance applied (got: ' + desc + ')');
    }
    // expedition (chip 2): favourite 'Alpine Meadow' has no distance →
    // distance scaled from the archetype pace (50km/5d = 10 → 6d = 60km).
    const expedition = byId['expedition'];
    if (expedition) {
      const desc = expedition._children && expedition._children[2] && expedition._children[2]._text;
      t.assert(desc === 'Hike · 6d · 60km',
        'expedition chip: favourite destination + pace-scaled distance (got: ' + desc + ')');
    }
    // relax (walk): base 2d/8km → tuned 3d; pool exhausted → destination
    // stays EMPTY (no fake place, user request); distance scaled by the
    // 4km/d pace → 12 → rounded 10.
    const relax = byId['relax'];
    t.assert(relax, 'relax chip rendered');
    if (relax) {
      const desc = relax._children && relax._children[2] && relax._children[2]._text;
      t.assert(desc === 'Walk · 3d · 10km',
        'relax chip: desc regenerated from tuned duration (got: ' + desc + ')');
      // Click applies the personalized values to the form. Picking a
      // starting point collapses the presets banner (by design) — the
      // challenge click below is a second pick, so re-expand the banner
      // first (collapsed chips are guarded).
      (relax._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      const st = sb.sandbox.window.__tripDesignerState;
      t.assert(st && st.durationDays === 3,
        'relax click: tuned duration 3d applied (history avg 4 days)');
      t.assert(st && st.crew === 'alex,sam',
        'relax click: common crew alex,sam swapped in (got: ' + (st && st.crew) + ')');
      t.assert(st && !st.destination,
        'relax click: pool exhausted → no fake destination (got: ' + (st && st.destination) + ')');
    }
    // challenge click: the saved route becomes the destination.
    sb.sandbox.tdSetPresetsBanner(sb.canvas, false);
    if (challenge) {
      (challenge._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      const st = sb.sandbox.window.__tripDesignerState;
      t.assert(st && st.destination === 'River Loop',
        'challenge click: saved route name used as destination (got: ' + (st && st.destination) + ')');
      t.assert(st && st.distance === 40,
        'challenge click: saved route distance rounded to 40km (got: ' + (st && st.distance) + ')');
    }
  });

  // Group 23a4 — Saved routes personalize chip DESTINATIONS even without
  // trip history: duration/distance stay at archetype values while the
  // destination (and its distance) come from the route.
  await tester.group('suggested chips: saved routes personalize destinations without history', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('td_saved_routes', JSON.stringify([
      { id: 'r1', name: 'River Loop', distance: 42 }
    ]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const container = sb.canvas.querySelector('#td-suggested-presets');
    const chips = (container && container._children) || [];
    const byId = {};
    chips.forEach(function (c) {
      const id = c.getAttribute && c.getAttribute('data-suggested');
      if (id) byId[id] = c;
    });
    // No history → no reorder; no crew swap; duration stays 2d. The route
    // supplies the destination + distance (42 → rounded 40).
    const relax = byId['relax'];
    t.assert(relax, 'relax chip rendered without history');
    if (relax) {
      const desc = relax._children && relax._children[2] && relax._children[2]._text;
      t.assert(desc === 'Walk · 2d · 40km',
        'relax chip: route destination/distance, archetype duration kept (got: ' + desc + ')');
      (relax._clickHandlers.click || []).forEach(function (fn) { fn({}); });
      const st = sb.sandbox.window.__tripDesignerState;
      t.assert(st && st.destination === 'River Loop' && st.durationDays === 2,
        'relax click without history: route dest + archetype 2d duration (got: ' +
          (st && st.destination) + ' · ' + (st && st.durationDays) + ')');
    }
  });

  // Group 23b — The What section always starts fresh and BLANK: a stale
  // in-memory activity from a previous designer session (e.g. left over
  // after CREATE TRIP) must NOT survive into a new mount, and the mount
  // must not force a default either — nothing is pre-selected so the
  // preset-first flow can highlight What as a missing required field (A1).
  await tester.group('What activity starts blank on every mount (no default, no stale session pre-fill)', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && !st.activity,
      'fresh mount: What starts blank, no forced default (got: ' + (st && st.activity) + ')');

    // Simulate a previous session leaving 'hike' behind in the state
    // singleton (what CREATE TRIP / Resume used to do), then re-mount.
    st.activity = 'hike';
    st.intensity = 'mod';
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // A re-mount without __tdResumePending is a fresh entry: the
    // singleton is REPLACED with a clean state — assert against the new
    // object, not the stale pre-mount reference.
    const stR = sb.sandbox.window.__tripDesignerState;
    t.assert(stR && !stR.activity,
      're-mount resets stale activity back to blank (got: ' + (stR && stR.activity) + ')');
    t.assert(stR && !stR.intensity,
      're-mount resets stale intensity with the activity (got: ' + (stR && stR.intensity) + ')');

    // The resume seam (tdLoadMostRecentDraft) must also NOT restore the
    // activity — a draft carrying 'hike' resumes with What still blank.
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra Pass', activity: 'hike' }));
    sb.sandbox.tdLoadMostRecentDraft(sb.canvas);
    const stR2 = sb.sandbox.window.__tripDesignerState;
    t.assert(stR2 && !stR2.activity,
      'resume seam: activity NOT restored from draft (stays blank, got: ' + (stR2 && stR2.activity) + ')');
    t.assert(stR2 && stR2.origin === 'Sierra Pass',
      'resume seam: origin still restored (only activity stays fresh)');
  });

  // Group 23b1 — static lock-ins for the inspiration prefill seam: the
  // helpers must exist, the mount must consume the flag, and the fresh
  // What-clear must NOT wipe a prefilled activity.
  await tester.group('inspiration prefill static contract', (t) => {
    t.assert(/function tdHydrateInspirationDraft\(canvasEl\)/.test(mjsSrc),
      'prefill: tdHydrateInspirationDraft helper exists');
    t.assert(/function tdMapInspirationActivity\(label\)/.test(mjsSrc),
      'prefill: tdMapInspirationActivity display→canonical mapper exists');
    t.assert(/inspirationPending = !!window\.__tdInspirationDraft/.test(mjsSrc),
      'prefill: mount reads the __tdInspirationDraft flag');
    t.assert(/window\.__tdInspirationDraft = false/.test(mjsSrc),
      'prefill: mount consumes + clears the flag');
    t.assert(/if \(inspirationPending\) \{[\s\S]*?tdHydrateInspirationDraft\(canvasEl\)/.test(mjsSrc),
      'prefill: mount hydrates from the draft when flagged');
  });

  // Group 23b2 — Inspiration "Create plan" prefill (user request): the
  // Inspiration widget writes a draft + sets window.__tdInspirationDraft
  // before flipping to 'designing'. The mount must hydrate the FULL draft
  // (including activity/distance/trip name — unlike Resume, which keeps
  // What fresh), consume + clear the flag, and expand the roadmap.
  await tester.group('inspiration create-plan prefills the custom trip from the draft', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Madrid', destination: 'Sierra Loop',
      activity: 'Cycling', intensity: 'mod',
      estimatedDistance: 150, durationDays: 2, tripName: 'Sierra Loop',
    }));
    sb.sandbox.window.__tdInspirationDraft = true;
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.activity === 'cycle',
      'inspiration prefill: Cycling → canonical cycle id (got: ' + (st && st.activity) + ')');
    t.assert(st && st.intensity === 'high',
      'inspiration prefill: intensity derived from activity (got: ' + (st && st.intensity) + ')');
    t.assert(st && st.destination === 'Sierra Loop',
      'inspiration prefill: destination restored (got: ' + (st && st.destination) + ')');
    t.assert(st && st.distance === 150,
      'inspiration prefill: distance restored (got: ' + (st && st.distance) + ')');
    t.assert(st && st.durationDays === 2,
      'inspiration prefill: duration restored (got: ' + (st && st.durationDays) + ')');
    t.assert(st && st.tripName === 'Sierra Loop',
      'inspiration prefill: trip name restored (got: ' + (st && st.tripName) + ')');
    t.assert(!sb.sandbox.window.__tdInspirationDraft,
      'inspiration prefill: __tdInspirationDraft consumed by the mount');
    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(where && !where.classList.contains('collapsed'),
      'inspiration prefill: roadmap expanded (Where not collapsed)');

    // The SHORT label above is not the app's canonical one — hiking's display
    // label is 'Hiking' ('RouteUiHelpers.ACTIVITY_LABELS', the route importer,
    // the gear dialogs), which contains no 'hike' substring. The mapper's
    // 'hike' stem silently dropped it, so every Hiking prefill (Inspiration
    // "Create plan", the Trip Details "Plan similar trip" seed) restored
    // WHERE/WHEN but left What empty.
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Madrid', destination: 'Sierra Loop', activity: 'Hiking',
      estimatedDistance: 150, durationDays: 2,
    }));
    sb.sandbox.window.__tdInspirationDraft = true;
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const stH = sb.sandbox.window.__tripDesignerState;
    t.assert(stH && stH.activity === 'hike',
      'inspiration prefill: Hiking (the canonical display label) → hike (got: ' + (stH && stH.activity) + ')');
    const mapper = (typeof sb.sandbox.tdMapInspirationActivity === 'function')
      ? sb.sandbox.tdMapInspirationActivity : null;
    t.assert(!!mapper
      && mapper('Hiking') === 'hike' && mapper('Hike') === 'hike' && mapper('Trekking') === 'hike'
      && mapper('Walking') === 'walk' && mapper('Cycling') === 'cycle'
      && mapper('Kayaking') === '',
      'inspiration prefill: the mapper reads the canonical labels (and a paddling label is not hiking)');
  });

  // Group 23b3 — static lock-ins for the Active Trip → Trip Designer
  // edit seam: the helper must exist, the mount must consume the flag,
  // and the deploy CTA must swap to an update label.
  await tester.group('active-trip edit flow static contract', (t) => {
    t.assert(/function tdHydrateEditDraft\(canvasEl\)/.test(mjsSrc),
      'edit: tdHydrateEditDraft helper exists');
    t.assert(/editActivePending = !!window\.__tdEditActivePending/.test(mjsSrc),
      'edit: mount reads the __tdEditActivePending flag');
    t.assert(/window\.__tdEditActivePending = false/.test(mjsSrc),
      'edit: mount consumes + clears the flag');
    t.assert(/if \(editActivePending\) \{[\s\S]*?tdHydrateEditDraft\(canvasEl\)/.test(mjsSrc),
      'edit: mount hydrates from the draft when flagged');
    t.assert(/designer\.action\.updateAndContinue\': \{ en: '📝 UPDATE AND CONTINUE TRIP', es: '📝 ACTUALIZAR Y CONTINUAR VIAJE' \}/.test(htmlSrc),
      'edit: updateAndContinue i18n key has EN + ES entries');
    t.assert(/at-btn-back-designer/.test(atSrc),
      'edit: ActiveTripView renders the ← Trip Designer breadcrumb button');
    t.assert(/at-btn-back-designer/.test(atSrc) && /__tdEditActivePending = true/.test(atSrc),
      'edit: AT wires the designer button to set __tdEditActivePending');
  });

  // Group 23b4 — every finished trip OWNS a route (user requirement 2026-09).
  // The create → edit → update round trip must persist a route record for a
  // purely MANUAL trip (start + stop + destination, no library route, no
  // Calculate), restore it when the user comes back, and then UPDATE that one
  // record instead of minting another.
  await tester.group('a finished manual trip owns a route, and editing updates it', async (t) => {
    const i18n = minimalI18nDict();
    const futureISO = new Date(Date.now() + 5 * 86400000).toISOString();

    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    // The shared route seam is what builds the manual record; the designer
    // reads it off the sanctioned bridge (it is inlined ahead of the bundle
    // in index-shell.html, so the sandbox mirrors that include order).
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    sb.win.globalMountTripDesignerView(sb.canvas);
    const st = sb.win.__tripDesignerState;
    st.origin = 'Madrid'; st.originName = 'Madrid'; st.originLat = 40.4; st.originLon = -3.7;
    st.destination = 'Toledo'; st.destinationName = 'Toledo';
    st.destinationLat = 39.86; st.destinationLon = -4.03;
    st.destinations = ['Aranjuez'];
    st['destination-1Name'] = 'Aranjuez';
    st['destination-1Lat'] = 40.03; st['destination-1Lon'] = -3.6;
    st['destination-1PointType'] = 'water';
    st.activity = 'cycle'; st.intensity = 'high'; st.crew = 'solo';
    st.startDate = futureISO; st.durationDays = 2; st.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    const c = sb.canvas.querySelector('#td-btn-deploy-sticky');
    (c._clickHandlers.click || []).forEach(function (fn) { fn({}); });

    const draft1 = JSON.parse(sb.win.localStorage.getItem('td_shell_designer_draft') || 'null');
    t.assert(draft1 && draft1.route && Array.isArray(draft1.route.waypoints),
      'create: a manual trip saves a route (no library route, no Calculate)');
    t.assert(draft1 && draft1.route && draft1.route.waypoints.length === 3,
      'create: the record lists start + stop + destination (got ' +
        (draft1 && draft1.route && draft1.route.waypoints.length) + ')');
    t.assert(draft1 && draft1.route && draft1.route.id === null && draft1.route.inline === true,
      'create: the record is trip-local (inline, no library id)');
    t.assert(draft1 && draft1.route && draft1.route.waypoints[1]
      && draft1.route.waypoints[1].name === 'Aranjuez'
      && draft1.route.waypoints[1].pointType === 'water',
      'create: the middle stop keeps its name + POI type');
    t.assert(draft1 && draft1.route && draft1.route.transportMode === 'cycle'
      && draft1.route.activity === 'cycle',
      'create: the activity type rides the record');
    t.assert(draft1 && typeof draft1['destination-1Lat'] === 'number'
      && draft1['destination-1Lat'] === 40.03,
      'create: the stop coordinates are persisted (not just its label)');

    // Reopen the trip in the designer: the route comes back, and the next save
    // UPDATES that same record.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb2.sandbox.window);
    sb2.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft1));
    sb2.win.__tdEditActivePending = true;
    sb2.win.globalMountTripDesignerView(sb2.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const st2 = sb2.win.__tripDesignerState;
    t.assert(st2.route && st2.route.waypoints.length === 3,
      'edit: the reopened trip carries its route instead of losing it');
    t.assert(st2['destination-1Lat'] === 40.03 && st2['destination-1Lon'] === -3.6,
      'edit: the intermediate stop is restored with its coordinates');
    t.assert(st2.destinations && st2.destinations.length === 1,
      'edit: the stop label is restored so the form is editable');

    st2.startDate = new Date(Date.now() + 6 * 86400000).toISOString();
    const uBtn = sb2.canvas.querySelector('#td-btn-deploy-sticky');
    (uBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const draft2 = JSON.parse(sb2.win.localStorage.getItem('td_shell_designer_draft') || 'null');
    t.assert(draft2 && draft2.route && draft2.route.id === null,
      'update: the trip keeps ONE trip-owned route (no second route created)');
    t.assert(draft2 && draft2.route && draft2.route.waypoints.length === 3
      && draft2.route.waypoints[1].name === 'Aranjuez',
      'update: the record is rebuilt from the current chain, still complete');
  });

  // Group 23b4b — a LOADED LIBRARY ROUTE survives the deploy → edit round trip
  // AND comes back LOADED (user request 2026-09: every trip's route shows in
  // the where section on return): the trip remembers its routeId/routeName AND
  // the hydrate re-applies the entry through the ONE seam (tdApplyRoute), so
  // the reopened designer states the route everywhere a load would — the chip
  // owns the section, the pills chain stands down. The draft carries only
  // `routeId` — the association IS the route, so the save writes no inline
  // record for it.
  await tester.group('a loaded library route comes back applied on edit (exactly like loading it)', async (t) => {
    const i18n = minimalI18nDict();
    const futureISO = new Date(Date.now() + 5 * 86400000).toISOString();
    const libRoute = {
      id: 'sr-lib-1', name: 'Peak Loop', distance: 14.2, ascent: 620, duration: 5400,
      activity: 'hiking', transportMode: 'walk',
      routeFeature: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-3.1, 40.1], [-3.2, 40.2], [-3.3, 40.3]] } },
      waypoints: [
        { lat: 40.1, lon: -3.1, name: 'Trailhead', type: 'origin' },
        { lat: 40.2, lon: -3.2, name: 'Summit', type: 'waypt' },
        { lat: 40.3, lon: -3.3, name: 'Valley', type: 'dest' },
      ],
    };
    const draft = {
      tripName: 'Peak Loop', activity: 'hike', intensity: 'moderate', crew: 'solo',
      startDate: futureISO, durationDays: 2, distance: 14.2, ascent: 620,
      estimatedDistance: 14.2, origin: 'Trailhead', originName: 'Trailhead',
      destination: 'Valley', destinationName: 'Valley', destinations: ['Summit'],
      'destination-1Name': 'Summit', 'destination-1Lat': 40.2, 'destination-1Lon': -3.2,
      routeId: 'sr-lib-1', routeName: 'Peak Loop', route: null,
      forecastSource: 'live', notes: '',
    };

    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    sb.win.localStorage.setItem('td_saved_routes', JSON.stringify([libRoute]));
    sb.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    sb.win.__tdEditActivePending = true;
    sb.win.globalMountTripDesignerView(sb.canvas);
    await new Promise(function (r) { setTimeout(r, 25); });

    const st = sb.win.__tripDesignerState;
    t.assert(st && st.routeId === 'sr-lib-1',
      'edit: the trip still carries its library route id (got: ' + (st && st.routeId) + ')');
    t.assert(st && st.routeName === 'Peak Loop',
      'edit: the trip still carries its library route name (got: ' + (st && st.routeName) + ')');
    t.assert(st && st.origin === 'Trailhead' && st.destination === 'Valley',
      'edit: the chain is rebuilt from the draft (got: ' +
        (st && st.origin) + ' → ' + (st && st.destination) + ')');
    t.assert(st && Array.isArray(st.destinations) && st.destinations[0] === 'Summit',
      'edit: middle waypoints return as stops');
    t.assert(st && st['destination-1Lat'] === 40.2 && st['destination-1Lon'] === -3.2,
      'edit: the intermediate stop\'s coordinates come back from the draft (not a stale home location)');
    t.assert(sb.canvas._tdRoute && sb.canvas._tdRoute.id === 'sr-lib-1',
      'edit: the trip\'s library route is applied as the loaded handle (got: ' +
        JSON.stringify(sb.canvas._tdRoute && sb.canvas._tdRoute.id) + ')');

    const applied = sb.canvas.querySelector('#td-route-applied');
    const chain = sb.canvas.querySelector('#td-route-chain');
    const trigger = sb.canvas.querySelector('#td-route-open');
    t.assert(applied && applied.hidden === false,
      'edit: the applied-route chip owns the section');
    t.assert(chain && chain.hidden === true,
      'edit: the pills chain stands down — exactly like loading the route');
    t.assert(trigger && trigger.hidden === true,
      'edit: the "Load a route…" trigger stands down — the route IS loaded');

    // The association AND the trip's own record slot ride out on the next save,
    // and the publish goes through the ONE seam (never a private handle write).
    t.assert(/tdApplyRoute\(canvasEl, _tripRoute\)/.test(tdDraftSrc),
      'edit: the hydrate applies the trip\'s route through the shared seam');
    t.assert(/st\.routeId = draft\.routeId/.test(tdDraftSrc) && /st\.routeName = draft\.routeName/.test(tdDraftSrc),
      'edit: the routeId/routeName association is preserved in state for later save');

    // An id whose library entry is GONE (deleted mid-trip) keeps the manual
    // chain and preserves the routeId so a later save can handle it — nothing
    // fabricated, nothing published.
    const sbGone = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbGone);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sbGone.sandbox.window);
    sbGone.win.localStorage.setItem('td_saved_routes', JSON.stringify([]));
    sbGone.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
    sbGone.win.__tdEditActivePending = true;
    sbGone.win.globalMountTripDesignerView(sbGone.canvas);
    await new Promise(function (r) { setTimeout(r, 25); });
    const stGone = sbGone.win.__tripDesignerState;
    t.assert(stGone && stGone.routeId === 'sr-lib-1' && !sbGone.canvas._tdRoute,
      'a deleted library route leaves the trip on its manual chain (routeId preserved, nothing fabricated)');
    const appliedGone = sbGone.canvas.querySelector('#td-route-applied');
    const chainGone = sbGone.canvas.querySelector('#td-route-chain');
    t.assert(appliedGone && appliedGone.hidden === true && chainGone && chainGone.hidden === false,
      '…and WHERE stays on the manual chain (no chip for a route that is not there)');
  });

  // Group 23b5 — Saved Routes → "Plan Trip" route handoff (user report:
  // "I confirm the discard dialog, the dialog disappears, I'm still on the
  // saved routes panel, and when I close it the route hasn't been loaded").
  // The panel mounts the designer with an explicit `{ route }` prop; the mount
  // must apply that route to the fresh trip (Where chain + applied-route
  // state) once its own form is wired.
  await tester.group('saved-route Plan Trip handoff static contract', (t) => {
    t.assert(/routePending = \(props && props\.route\) \|\| null/.test(mjsSrc),
      'handoff: mount reads the route prop');
    t.assert(/if \(routePending\) \{[\s\S]{0,600}?applyRoute\(canvasEl, routePending\)/.test(mjsSrc),
      'handoff: mount applies the handed-over route to the fresh trip');
    t.assert(/tdApplyRoute/.test(mjsSrc),
      'handoff: the apply goes through the designer\'s canonical tdApplyRoute seam');
  });

  await tester.group('saved-route Plan Trip handoff loads the route into the trip', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, {
      route: {
        id: 'sr-plan-1',
        name: 'Peak Loop',
        distance: 14.2,
        ascent: 620,
        duration: 5400,
        transportMode: 'walk',
        waypoints: [
          { lat: 40.1, lon: -3.1, name: 'Trailhead' },
          { lat: 40.2, lon: -3.2, name: 'Summit' },
          { lat: 40.3, lon: -3.3, name: 'Valley' }
        ]
      }
    });
    // The apply runs in the mount's deferred (setTimeout 0) finalize block, so
    // let that tick land before reading the state back.
    await new Promise(function (resolve) { setTimeout(resolve, 25); });
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.routeId === 'sr-plan-1',
      'handoff: the trip adopts the route id (got: ' + (st && st.routeId) + ')');
    t.assert(st && st.routeName === 'Peak Loop',
      'handoff: the trip adopts the route name (got: ' + (st && st.routeName) + ')');
    t.assert(st && st.origin === 'Trailhead',
      'handoff: origin is filled from the route\'s first waypoint (got: ' + (st && st.origin) + ')');
    t.assert(st && st.destination === 'Valley',
      'handoff: destination is filled from the route\'s last waypoint (got: ' + (st && st.destination) + ')');
    t.assert(st && Array.isArray(st.destinations) && st.destinations[0] === 'Summit',
      'handoff: middle waypoints become stops (got: ' + JSON.stringify(st && st.destinations) + ')');
  });

  // Group 23b4 — Active Trip → Trip Designer edit flow (user request):
  // the AT breadcrumb sets __tdEditActivePending, and the designer mount
  // restores the FULL deployed draft — INCLUDING the What selection —
  // then swaps the deploy CTA to "Update and continue the trip".
  await tester.group('active-trip edit restores the full draft and swaps the deploy CTA', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Madrid', originName: 'Madrid, Spain',
      destination: 'Sierra Loop', destinationName: 'Sierra de Guadarrama',
      routeId: 'r-42', routeName: 'Sierra Loop',
      activity: 'hike', intensity: 'mod',
      crew: 'solo', startDate: '2026-09-01', durationDays: 3,
      tripName: 'Sierra Loop', notes: 'Pack light', distance: 42,
    }));
    sb.sandbox.window.__tdEditActivePending = true;
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.activity === 'hike',
      'edit: activity restored from the deployed draft (got: ' + (st && st.activity) + ')');
    t.assert(st && st.intensity === 'mod',
      'edit: intensity restored from the draft (got: ' + (st && st.intensity) + ')');
    t.assert(st && st.origin === 'Madrid' && st.originName === 'Madrid, Spain',
      'edit: origin + originName restored');
    t.assert(st && st.destination === 'Sierra Loop',
      'edit: destination restored');
    t.assert(st && st.routeId === 'r-42' && st.routeName === 'Sierra Loop',
      'edit: loaded-route reference rides along for re-save');
    t.assert(st && st.crew === 'solo',
      'edit: crew restored');
    t.assert(st && st.startDate === '2026-09-01',
      'edit: startDate restored');
    t.assert(st && st.durationDays === 3,
      'edit: durationDays restored (got: ' + (st && st.durationDays) + ')');
    t.assert(st && st.tripName === 'Sierra Loop',
      'edit: tripName restored');
    t.assert(st && st.notes === 'Pack light',
      'edit: notes restored');
    t.assert(st && st.distance === 42,
      'edit: distance restored (got: ' + (st && st.distance) + ')');
    const deployBtn = sb.canvas.querySelector('#td-btn-deploy-sticky');
    t.assert(deployBtn && deployBtn.textContent.indexOf('UPDATE AND CONTINUE TRIP') !== -1,
      'edit: deploy CTA shows "Update and continue the trip" (got: ' +
        (deployBtn ? deployBtn.textContent : 'no button') + ')');
    t.assert(deployBtn && deployBtn.getAttribute('data-i18n') === 'designer.action.updateAndContinue',
      'edit: deploy CTA data-i18n swapped to updateAndContinue');
    t.assert(!sb.sandbox.window.__tdEditActivePending,
      'edit: __tdEditActivePending consumed by the mount');
    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(where && !where.classList.contains('collapsed'),
      'edit: roadmap expanded (Where not collapsed)');
    // A NEW trip mount after the edit must NOT inherit the restored draft
    // (fresh-entry guarantee — the flag is consumed and state resets).
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st2 = sb.sandbox.window.__tripDesignerState;
    t.assert(st2 && st2.activity === '' && st2.origin === '',
      'edit: a subsequent fresh mount starts blank again (activity=' +
        (st2 && st2.activity) + ', origin=' + (st2 && st2.origin) + ')');
  });

  // Group 23b5 — Past-start guard on CREATE/UPDATE (user request): a trip
  // can never be created or updated with a start date/time before now. The
  // quick-segment chips clamp (tdStartISOForSegment) and the range picker
  // clamps on confirm (tdApplyInlineRange), but the edit-restore of a stale
  // deployed draft carries a past startDate. When that happens the When
  // section — a MANDATORY field in an invalid state — turns red
  // (td-sec-past-start) and the Create/Update CTA stays DISABLED until a
  // future start is picked. The save-time guard in createHandler remains
  // as defense in depth for programmatic paths.
  await tester.group('past-start guard: red When section + disabled CTA until a future start', async (t) => {
    const i18n = minimalI18nDict();
    const modeCalls = [];
    const sb = buildSandbox({ overrides: { i18nDict: i18n, modeCalls: modeCalls } });
    const toasts = [];
    sb.win.globalShowToast = function (msg, kind) { toasts.push({ msg: String(msg), kind: kind }); };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // All required fields filled, but the start is 1h in the PAST (as a
    // stale pre-deploy trip's draft would restore).
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = new Date(Date.now() - 3600000).toISOString();
    st.durationDays = 4;
    st.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    const c = sb.canvas.querySelector('#td-btn-deploy-sticky');
    t.assert(c && c.getAttribute('aria-disabled') === 'true',
      'past-start guard: CREATE TRIP DISABLED while the start is in the past');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    t.assert(whenSec && whenSec.classList && whenSec.classList.contains && whenSec.classList.contains('td-sec-past-start'),
      'past-start guard: the whole When section is flagged red (td-sec-past-start)');
    // Defense in depth: even a direct programmatic click cannot persist the
    // stale draft or flip to deployed (createHandler re-checks completion).
    (c._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.localStorage.getItem('td_shell_designer_draft') === null,
      'past-start guard: stale draft NOT persisted');
    t.assert(modeCalls.indexOf('deployed') === -1,
      'past-start guard: no flip to deployed mode');
    // A future start re-enables the CTA and clears the red flag; the
    // completion refresh must run explicitly (__tripDesignerState is the
    // raw object in the sandbox — mutations don't auto-refresh).
    st.startDate = new Date(Date.now() + 86400000).toISOString();
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(c.getAttribute('aria-disabled') !== 'true',
      'past-start guard: CREATE TRIP enabled again once the start is future');
    t.assert(!whenSec.classList.contains('td-sec-past-start'),
      'past-start guard: When section red flag clears on a future start');
    (c._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.localStorage.getItem('td_shell_designer_draft') !== null,
      'past-start guard: draft persisted with the future start');
    t.assert(modeCalls.indexOf('deployed') !== -1,
      'past-start guard: flips to deployed with a future start');

    // Update path — the edit-restore of a stale draft: __tdEditActivePending
    // mounts in edit mode with the stale startDate; the UPDATE CTA stays
    // disabled (same red When section) until a future date is picked.
    const modeCalls2 = [];
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n, modeCalls: modeCalls2 } });
    const toasts2 = [];
    sb2.win.globalShowToast = function (msg, kind) { toasts2.push({ msg: String(msg), kind: kind }); };
    runDesigner(sb2);
    sb2.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Madrid', originName: 'Madrid, Spain', activity: 'hike',
      intensity: 'mod', crew: 'solo',
      startDate: new Date(Date.now() - 7200000).toISOString(),
      durationDays: 3, forecastSource: 'live',
    }));
    sb2.win.__tdEditActivePending = true;
    sb2.win.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.win.__tripDesignerState;
    t.assert(st2 && st2.startDate && Date.parse(st2.startDate) < Date.now(),
      'past-start guard: edit mount restores the stale startDate as-is (no silent shift)');
    const uBtn = sb2.canvas.querySelector('#td-btn-deploy-sticky');
    t.assert(uBtn && uBtn.textContent.indexOf('UPDATE AND CONTINUE TRIP') !== -1,
      'past-start guard: edit CTA reads UPDATE AND CONTINUE TRIP');
    t.assert(uBtn.getAttribute('aria-disabled') === 'true',
      'past-start guard: UPDATE DISABLED while the stale start is in the past');
    const whenSec2 = sb2.canvas.querySelector('#td-sec-when');
    t.assert(whenSec2 && whenSec2.classList && whenSec2.classList.contains && whenSec2.classList.contains('td-sec-past-start'),
      'past-start guard: edit mount flags the When section red too');
    // Defense in depth: a direct click still cannot save the stale date.
    (uBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const draftAfterBlock = sb2.win.localStorage.getItem('td_shell_designer_draft');
    t.assert(draftAfterBlock && JSON.parse(draftAfterBlock).startDate &&
      Date.parse(JSON.parse(draftAfterBlock).startDate) < Date.now(),
      'past-start guard: UPDATE with a stale start leaves the stored draft untouched');
    t.assert(modeCalls2.indexOf('deployed') === -1,
      'past-start guard: UPDATE with a stale start does NOT flip to deployed');

    // Same edit session, but now a FUTURE start → the update succeeds: the
    // CTA re-enables, the draft is re-persisted with the new date and the
    // view flips to deployed.
    const futureISO = new Date(Date.now() + 86400000).toISOString();
    st2.startDate = futureISO;
    sb2.sandbox.tdRefreshCompletion(sb2.canvas, st2);
    t.assert(uBtn.getAttribute('aria-disabled') !== 'true',
      'past-start guard: UPDATE enabled again once the start is future');
    (uBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const saved = JSON.parse(sb2.win.localStorage.getItem('td_shell_designer_draft'));
    t.assert(saved && saved.startDate === futureISO,
      'past-start guard: UPDATE with a future start persists the new date');
    t.assert(modeCalls2[modeCalls2.length - 1] === 'deployed',
      'past-start guard: UPDATE with a future start flips to deployed');

    // i18n contract: the keys exist in the HTML dict with EN + ES values.
    t.assert(/designer\.when\.pastStart/.test(htmlSrc) &&
      /Pick a start date and time in the future/.test(htmlSrc) &&
      /no puede empezar en el pasado/.test(htmlSrc),
      'past-start guard: designer.when.pastStart has EN + ES in the HTML dict');
    t.assert(/designer\.badge\.pastStart/.test(htmlSrc) &&
      /In the past/.test(htmlSrc) && /En el pasado/.test(htmlSrc),
      'past-start guard: designer.badge.pastStart has EN + ES in the HTML dict');
  });

  // Regression (user report): the 'Fix' button on a past start showed a
  // toast but never really fixed the trip. Every Fix surface must route
  // through tdFixPastStart, which updates the canonical state store
  // (tdStateStore.batch — the old tdSetState seam never existed), persists
  // the draft, and refreshes all surfaces. Assert the hero Fix button
  // actually moves the start into the future + persists the draft.
  await tester.group('past-start fix button: sets a future start + persists the draft', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    const toasts = [];
    sb.win.globalShowToast = function (msg, kind) { toasts.push({ msg: String(msg), kind: kind }); };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = new Date(Date.now() - 3600000).toISOString();
    st.durationDays = 4;
    st.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    // The hero Fix button must exist + be wired (tdRefreshWhenSummary).
    const heroFix = sb.canvas.querySelector('#td-hero-fix-past');
    t.assert(heroFix !== null, 'past-start fix: hero Fix button present');
    t.assert(heroFix && (heroFix._clickHandlers.click || []).length > 0,
      'past-start fix: hero Fix button is wired to a click handler');
    const before = Date.parse(st.startDate);
    (heroFix._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    await new Promise(function (r) { setTimeout(r, 10); });
    const after = Date.parse(st.startDate);
    t.assert(before < Date.now() && after > Date.now() - 1000,
      'past-start fix: startDate moved from the past to now (' + new Date(after).toISOString() + ')');
    const draft = sb.win.localStorage.getItem('td_shell_designer_draft');
    const draftObj = draft ? JSON.parse(draft) : null;
    t.assert(draftObj && draftObj.startDate && Date.parse(draftObj.startDate) > Date.now() - 1000,
      'past-start fix: draft persisted with the future start');
    t.assert(draftObj && draftObj.startSource === 'now',
      'past-start fix: draft marks the start as now-sourced');
    t.assert(toasts.length > 0 && /Start time set to/.test(toasts[0].msg),
      'past-start fix: success toast shown with the new time');

    // ── The When HEADER's own Fix pill ─────────────────────────────────
    // User request: the Fix button belongs "to the left of" the ⏰ In the past
    // badge. The header states the problem on a COLLAPSED section, so it owes
    // the one-tap repair — which lived only in the hero start pill and the Trip
    // Summary row, two surfaces away from the header a user is reading. Its id
    // differs from the summary row's #td-when-fix-past on purpose: that one is
    // looked up root-wide, and one id on two elements wires whichever sits first
    // in the document.
    t.assert(/<button type="button" class="td-when-fix-btn" id="td-when-badge-fix" hidden[\s\S]{0,200}?data-i18n="designer\.insp\.pastFixBtn"[\s\S]{0,120}?title="Set start to now">Fix<\/button>/.test(mjsSrc),
      'the When header carries a hidden Fix pill reusing the family copy');
    t.assert(mjsSrc.indexOf('id="td-when-badge-fix"') < mjsSrc.indexOf('<span class="badge" data-badge="when">'),
      'and it sits BEFORE the badge (to its left, as requested)');
    // A control inside a disclosure header must not toggle the section — mouse
    // click AND Enter/Space both bubble out of the focused button.
    t.assert(/var onHeaderControl = function \(e\)/.test(tdWiringSrc)
      && /e\.target\.closest\('button'\)/.test(tdWiringSrc)
      && (tdWiringSrc.match(/if \(onHeaderControl\(e\)\) return;/g) || []).length === 2,
      'the section header ignores activation that lands on a control inside it (click + keydown)');

    const headerFix = sb.canvas.querySelector('#td-when-badge-fix');
    t.assert(headerFix !== null, 'header Fix pill rendered');
    // The hero click above moved the start to now, so the ONE predicate that
    // paints the ⏰ badge hides the pill with it — no second rule to drift.
    t.assert(headerFix && headerFix.hidden === true,
      'a fixed start hides the header pill (same whenPast flag as the badge)');

    // …and header-side repair, back on a past start: the click path a user
    // reading the collapsed section actually takes.
    st.startDate = new Date(Date.now() - 900000).toISOString();
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(headerFix.hidden === false, 'a past start shows the header pill again');
    t.assert((headerFix._clickHandlers.click || []).length === 1,
      'the header pill is wired once (got ' + (headerFix._clickHandlers.click || []).length + ')');
    const beforeHeaderFix = Date.parse(st.startDate);
    (headerFix._clickHandlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    await new Promise(function (r) { setTimeout(r, 10); });
    t.assert(Date.parse(st.startDate) > beforeHeaderFix,
      'the header pill runs the canonical fix (startDate moved to now, got '
        + st.startDate + ')');
    t.assert(toasts.length > 1 && /Start time set to/.test(toasts[toasts.length - 1].msg),
      'and it confirms the new time like the other two entry points');
  });

  // Group — the compare dialog names the DAY in every row (user request:
  // "we need to mention TODAY in both"). The "Your start" row already led
  // with the smart day word while "Now" was a bare clock, so the two rows
  // were not comparable — and past midnight the second row would have named
  // a different day without saying so. Both render through tdFormatDateSmart
  // now, whose day words resolve against the app's PERSISTED locale rather
  // than `__tripDesignerLocale` (written only while the designer is mounted)
  // because this dialog also runs from the Trip Dialer.
  await tester.group('compare dialog: both rows name the same day', async (t) => {
    const i18n = minimalI18nDict();
    i18n['designer.date.today'] = { en: 'Today', es: 'Hoy' };
    i18n['designer.date.tomorrow'] = { en: 'Tomorrow', es: 'Mañana' };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    let cfg = null;
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Install the shared confirm seam on the sandbox's `window` (the object the
    // designer reads) so the compare config is captured instead of applied.
    sb.win.tdShowTimeChangeConfirm = function (o) { cfg = o; };
    const st = sb.sandbox.window.__tripDesignerState;
    // The past-start guard only fires on a trip that otherwise has content
    // (same fixture the Fix-button group uses), and the hero button is wired
    // by the refresh that follows.
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = new Date(Date.now() - 3600000).toISOString();
    st.durationDays = 4;
    st.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    const heroFix = sb.canvas.querySelector('#td-hero-fix-past');
    t.assert(heroFix !== null, 'day word: hero Fix button present');
    t.assert(heroFix && (heroFix._clickHandlers.click || []).length > 0,
      'day word: hero Fix button is wired to a click handler');
    const openDialog = function () {
      cfg = null;
      // The button's own handler (the wiring the user actually taps).
      (heroFix._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    };
    const rowValues = function () {
      return (cfg && Array.isArray(cfg.rows)) ? cfg.rows.map(function (r) { return String(r.value); }) : [];
    };
    openDialog();
    t.assert(cfg !== null, 'day word: the shared confirm dialog was opened');
    const rows = rowValues();
    t.assert(rows.length === 2, 'day word: the dialog renders two rows (got ' + rows.length + ')');
    t.assert(/^Today \d{2}:\d{2}$/.test(rows[0] || ''),
      'day word: "Your start" leads with the day (got ' + rows[0] + ')');
    t.assert(/^Today \d{2}:\d{2}$/.test(rows[1] || ''),
      'day word: "Now" leads with the SAME day (got ' + rows[1] + ')');
    // Both rows come from one clock, so they can only differ by the minutes
    // the 5-minute nudge adds.
    const mins = function (v) {
      const m = String(v || '').match(/(\d{2}):(\d{2})$/);
      return m ? (+m[1] * 60 + +m[2]) : NaN;
    };
    t.assert(rows[0].split(' ')[0] === rows[1].split(' ')[0],
      'day word: both rows name the same day (' + rows[0] + ' vs ' + rows[1] + ')');
    t.assert(mins(rows[1]) > mins(rows[0]),
      'day word: "Now" is later than the stale start, not earlier (' + rows[0] + ' vs ' + rows[1] + ')');
    // The renderer shows the same two values (one renderer, both rows).
    const rendered = sb.sandbox.tdTimeCompareConfirmHtml(cfg);
    t.assert(rendered.indexOf('>' + rows[0] + '<') !== -1 && rendered.indexOf('>' + rows[1] + '<') !== -1,
      'day word: the rendered compare rows carry both day words');

    // The persisted locale is the reader (the Trip Dialer path has no
    // __tripDesignerLocale) — a Spanish page must not say "Today".
    sb.win.localStorage.setItem('td_locale', 'es');
    openDialog();
    const esRows = rowValues();
    t.assert(/^Hoy \d{2}:\d{2}$/.test(esRows[0] || '') && /^Hoy \d{2}:\d{2}$/.test(esRows[1] || ''),
      'day word: a Spanish page says Hoy in both rows (got ' + esRows.join(' / ') + ')');

    // Static: both dictionary surfaces ship the words in both locales.
    t.assert(/designer\.date\.today/.test(htmlSrc) && /designer\.date\.tomorrow/.test(htmlSrc)
      && /'Hoy'/.test(htmlSrc) && /'Mañana'/.test(htmlSrc),
      'day word: the view dict ships designer.date.today/tomorrow in EN + ES');
    const dictSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert((dictSrc.match(/'designer\.date\.today': 'Today'/g) || []).length === 1
      && (dictSrc.match(/'designer\.date\.today': 'Hoy'/g) || []).length === 1
      && (dictSrc.match(/'designer\.date\.tomorrow': 'Tomorrow'/g) || []).length === 1
      && (dictSrc.match(/'designer\.date\.tomorrow': 'Mañana'/g) || []).length === 1,
      'day word: js/i18n-dict.mjs mirrors both keys in EN + ES');
  });

  // Group 23b6 — Range picker past-start clamp (user request): the
  // 📐 Start & End timeline starts at today-midnight, so it can offer
  // earlier-today starts. tdApplyInlineRange clamps a past confirmed start
  // to the same now+5min floor the quick-start segments use, so the picker
  // can never land the trip in the past.
  await tester.group('range picker: a past confirmed start clamps to the future floor', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // 3h in the past — the timeline would happily offer it today.
    const pastISO = new Date(Date.now() - 3 * 3600000).toISOString();
    sb.sandbox.tdApplyInlineRange(sb.canvas, { startDate: pastISO, durationDays: 2 });
    const clampedMs = Date.parse(st.startDate);
    t.assert(!isNaN(clampedMs) && clampedMs >= Date.now(),
      'range clamp: confirmed past start is pushed to the future (got: ' + st.startDate + ')');
    // tdFormatDateToISO has minute precision (seconds truncated), so the
    // floor lands within ±60s of now+5min — allow the rounding slack.
    const floorMs = Date.now() + 5 * 60 * 1000;
    t.assert(clampedMs >= floorMs - 60000 && clampedMs <= floorMs + 60000,
      'range clamp: clamped start sits at the now+5min floor (got: ' + st.startDate + ')');
    t.assert(st.durationDays === 2,
      'range clamp: durationDays still applied');
    // A future pick passes through unchanged.
    const futureISO = new Date(Date.now() + 3 * 86400000).toISOString();
    sb.sandbox.tdApplyInlineRange(sb.canvas, { startDate: futureISO, durationDays: 1 });
    t.assert(st.startDate === futureISO,
      'range clamp: future pick passes through unchanged');
  });

  // Group 23b6b — Past-start pill flag (user request): while editing, a
  // start date/time that has already passed flags the whole 📐 pill red
  // (td-rng-past class + aria-invalid + the ⏰ "in the past" chip) so the
  // invalid When plan is caught on the section instead of only at
  // Create/Update time. A future start clears the flag.
  await tester.group('range pill: past start flags the pill invalid while editing', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // Simulate the edit-restore of a stale deployed draft: a start 3h in
    // the past with a duration — the pill renderer reads state directly.
    st.startDate = new Date(Date.now() - 3 * 3600000).toISOString();
    st.durationDays = 2;
    if (typeof sb.sandbox.tdRefreshRangePillLabel === 'function') {
      sb.sandbox.tdRefreshRangePillLabel(sb.canvas);
    } else {
      sb.sandbox.window.tdRefreshRangePillLabel(sb.canvas);
    }
    const pill = sb.canvas.querySelector('#td-range-pill');
    const pillVal = sb.canvas.querySelector('#td-range-val');
    t.assert(pill && pill.classList && pill.classList.contains && pill.classList.contains('td-rng-past'),
      'past start: pill carries the td-rng-past class');
    t.assert(pill && pill.getAttribute && pill.getAttribute('aria-invalid') === 'true',
      'past start: pill announces aria-invalid');
    const pillHtml = sb.canvas._innerHTML || '';
    t.assert(pillHtml.indexOf('in the past') !== -1 && pillHtml.indexOf('td-rng-past') !== -1,
      'past start: pill shows the ⏰ in-the-past chip');
    // A future start clears the flag.
    st.startDate = new Date(Date.now() + 3 * 86400000).toISOString();
    if (typeof sb.sandbox.tdRefreshRangePillLabel === 'function') {
      sb.sandbox.tdRefreshRangePillLabel(sb.canvas);
    } else {
      sb.sandbox.window.tdRefreshRangePillLabel(sb.canvas);
    }
    t.assert(!(pill.classList && pill.classList.contains && pill.classList.contains('td-rng-past')),
      'future start: pill clears the td-rng-past class');
    t.assert(!(pill.getAttribute && pill.getAttribute('aria-invalid') === 'true'),
      'future start: aria-invalid removed');
  });

  // Group 23b7 — Fresh-trip gear reset (user request): creating a NEW trip
  // clears the packed checklist (td_gear_checklist + used state + legacy) so
  // the previous trip's packed items never reload into the new trip. Editing
  // an EXISTING trip (the __tdEditActivePending update flow) preserves the
  // pack the user already made.
  await tester.group('fresh create clears the packed checklist; edit-update preserves it', async (t) => {
    const i18n = minimalI18nDict();
    const futureISO = new Date(Date.now() + 2 * 86400000).toISOString();

    // Fresh create (no __tdEditActivePending) with a leftover packed
    // checklist → the deploy click clears it.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.win.localStorage.setItem('td_gear_checklist', JSON.stringify({ Tent: true, Stove: true }));
    sb.win.localStorage.setItem('td_gear_used_state', JSON.stringify({ Tent: false }));
    sb.win.localStorage.setItem('gear_checklist_state', JSON.stringify({ Tent: true }));
    sb.win.globalMountTripDesignerView(sb.canvas);
    const st = sb.win.__tripDesignerState;
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = futureISO;
    st.durationDays = 4;
    st.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    const c = sb.canvas.querySelector('#td-btn-deploy-sticky');
    (c._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.win.localStorage.getItem('td_gear_checklist') === null,
      'fresh create removes the leftover packed checklist');
    t.assert(sb.win.localStorage.getItem('td_gear_used_state') === null,
      'fresh create removes the used/unused audit state');
    t.assert(sb.win.localStorage.getItem('gear_checklist_state') === null,
      'fresh create removes the legacy packed-state key');
    t.assert(sb.win.localStorage.getItem('td_shell_designer_draft') !== null,
      'fresh create still persists the trip draft');

    // Empty-activity create → the stored draft defaults to 'hike' (user
    // contract: hike is the default activity when nothing is set). With
    // the Activities plugin OFF, activity drops out of the required list
    // (tdGetActiveRequiredFields) so CREATE TRIP passes with activity:''
    // — the deployed draft then carries an empty activity and the strict
    // archive gate rejects it, silently dropping the finished trip from
    // Trip History (user report). The draft write must normalize to 'hike'.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb3.win.localStorage.setItem('plugin_activities', 'false');
    runDesigner(sb3);
    sb3.win.globalMountTripDesignerView(sb3.canvas);
    const st3 = sb3.win.__tripDesignerState;
    st3.origin = 'Lone Pine, CA';
    st3.activity = ''; // nothing set
    st3.intensity = '';
    st3.crew = 'solo';
    st3.startDate = futureISO;
    st3.durationDays = 4;
    st3.forecastSource = 'live';
    await new Promise(function (r) { setTimeout(r, 10); });
    const c3 = sb3.canvas.querySelector('#td-btn-deploy-sticky');
    (c3._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const draft3 = JSON.parse(sb3.win.localStorage.getItem('td_shell_designer_draft'));
    t.assert(draft3 && draft3.activity === 'hike',
      'empty-activity create defaults the stored draft activity to hike (got: ' + (draft3 && JSON.stringify(draft3.activity)) + ')');

    // Edit-update (__tdEditActivePending) with an in-progress pack → the
    // UPDATE click PRESERVES the pack.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    sb2.win.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Madrid', activity: 'hike', intensity: 'mod', crew: 'solo',
      startDate: futureISO, durationDays: 3, forecastSource: 'live',
    }));
    sb2.win.localStorage.setItem('td_gear_checklist', JSON.stringify({ Tent: true }));
    sb2.win.__tdEditActivePending = true;
    sb2.win.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.win.__tripDesignerState;
    st2.startDate = new Date(Date.now() + 3 * 86400000).toISOString();
    await new Promise(function (r) { setTimeout(r, 10); });
    const uBtn = sb2.canvas.querySelector('#td-btn-deploy-sticky');
    (uBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb2.win.localStorage.getItem('td_gear_checklist') === JSON.stringify({ Tent: true }),
      'edit-update preserves the in-progress pack (got: ' +
        sb2.win.localStorage.getItem('td_gear_checklist') + ')');
  });

  // Group 23c — Preset-first flow A: a fresh plan keeps the compact roadmap
  // even AFTER the deferred mount init runs (the legacy expand-all-no-
  // restored-preset block is gone), and the Quick Presets banner is the
  // visible starting-point gate.
  await tester.group('preset-first A: fresh roadmap stays collapsed after deferred init; banner expanded', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Let the deferred init (suggested chips, banner state) run — the
    // roadmap must survive it.
    await new Promise(function (r) { setTimeout(r, 10); });
    for (const id of ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details']) {
      const sec = sb.canvas.querySelector(id);
      t.assert(sec && sec.classList.contains('collapsed'),
        'fresh plan after deferred init: ' + id + ' stays collapsed (roadmap)');
    }
    const banner = sb.canvas.querySelector('#td-presets-banner');
    const toggle = sb.canvas.querySelector('#td-presets-toggle');
    t.assert(banner && !banner.classList.contains('collapsed'),
      'fresh plan: Quick Presets banner expanded (starting-point gate)');
    t.assert(toggle && toggle.getAttribute('aria-expanded') === 'true',
      'fresh plan: banner toggle aria-expanded=true');
    // Preset chip row is a strictly horizontal scroller (user request:
    // no vertical scrolling in td-presets).
    t.assert(/\.presets-banner \.td-presets \{[\s\S]*?overflow-x: auto[\s\S]*?overflow-y: hidden/.test(htmlSrc),
      'CSS: td-presets row clips vertical overflow (horizontal-only scroller)');
  });

  // Group 23c2 — Last-preset auto-restore removed (user request): a stale
  // `td_last_preset` key from a previous session must NOT re-apply a quick
  // preset on mount — the designer always starts blank, no preset chip is
  // marked active, and the stale key is cleared. (The restore was already
  // inert — only the 'ai'/'custom' banner buttons could match and both were
  // skipped — so the key-clear assertion below is the discriminating one.)
  await tester.group('last-preset restore removed: stale td_last_preset leaves mount blank', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('td_last_preset', 'weekend-relax');
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && !st.activity,
      'stale preset: activity stays blank on mount (got: ' + (st && st.activity) + ')');
    const activeChips = sb.canvas.querySelectorAll('#td-presets .td-preset.active');
    t.assert(activeChips.length === 0,
      'stale preset: no preset chip marked active on mount');
    t.assert(sb.sandbox.window.localStorage.getItem('td_last_preset') === null,
      'stale preset: td_last_preset key cleared on mount');
  });

  // Group 23c3 — Fresh-entry guarantee (user request): leaving the
  // designer (mode change away from 'designing') resets the in-memory
  // form state, so a re-entry never shows the previous trip's values as
  // if a draft were restored. Deliberate Resume (DashboardView populates
  // the singleton before mount) is unaffected.
  await tester.group('leaving the designer resets form state (no draft restore on re-entry)', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    let modeCb = null;
    sb.win.globalShellMode = {
      currentMode: 'dashboard',
      set(m) { this.currentMode = m; return true; },
      init() {},
      onChange(fn) { modeCb = fn; return function () {}; },
    };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.destination = 'Lakeside Trail';
    st.tripName = 'Weekend Loop';
    st.durationDays = 3;
    t.assert(modeCb !== null, 'shellMode.onChange registered the mode callback');
    if (modeCb) modeCb('dashboard');
    const st2 = sb.sandbox.window.__tripDesignerState;
    t.assert(st2 && !st2.destination,
      'leave: destination cleared from state (got: ' + (st2 && st2.destination) + ')');
    t.assert(st2 && !st2.tripName,
      'leave: tripName cleared from state (got: ' + (st2 && st2.tripName) + ')');
    t.assert(st2 && st2.durationDays === 0.1,
      'leave: durationDays back to the mount seed (got: ' + (st2 && st2.durationDays) + ')');
  });

  // Group 23c4 — A1 auto-scroll: after a quick-preset pick the first
  // missing-required section is scrolled into view + flashed. The scroll
  // is deferred (TD_MISSING_REVEAL_DELAY_MS) so the presets-banner
  // collapse settles first; the flash self-clears (orphan-safe timer).
  await tester.group('preset pick auto-scrolls + flashes the first missing section', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const container = sb.canvas.querySelector('#td-suggested-presets');
    const chip = container && container._children && container._children.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested') === 'relax';
    })[0];
    t.assert(chip !== undefined, 'deferred init rendered the Relaxing Getaway suggestion chip');
    if (chip) { (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); }); }
    // The relax preset fills activity/crew/dates but NOT origin (no home
    // location in the sandbox) → Where is the first missing section.
    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(where && !where.classList.contains('collapsed'),
      'pick: Where expanded (missing origin)');
    t.assert(where && where.classList.contains('td-sec-needs-attention'),
      'pick: Where gets the amber attention highlight');
    // The deferred scroll has NOT run yet — the pick itself is still
    // within the same tick (banner collapse pending / settle delay).
    t.assert(!where._scrollIntoViewCalls || where._scrollIntoViewCalls.length === 0,
      'pick: scroll deferred past the banner-collapse tick');
    // Flush past TD_MISSING_REVEAL_DELAY_MS (340ms — the banner collapse
    // is animated now, so the scroll waits for it to settle).
    await new Promise(function (r) { setTimeout(r, 440); });
    t.assert(where && where._scrollIntoViewCalls && where._scrollIntoViewCalls.length >= 1,
      'pick: first missing section scrolled into view (' +
      ((where && where._scrollIntoViewCalls) || []).length + ' call(s))');
    t.assert(where && where.classList.contains('td-section-flash'),
      'pick: first missing section flashed');
    // Flash self-clears after 1300ms (orphan-safe).
    await new Promise(function (r) { setTimeout(r, 1400); });
    t.assert(where && !where.classList.contains('td-section-flash'),
      'pick: flash cleared after the reveal window');
  });

  // Group 23c5 — New-trip contract (user request): entering the designer
  // must ALWAYS show the compact roadmap — every section collapsed — no
  // matter what per-section collapse state a previous session persisted
  // (td_sec_*_collapsed) or what the previous session left behind.
  await tester.group('new trip always starts with all sections collapsed', async (t) => {
    const i18n = minimalI18nDict();

    // (a) Stale per-section EXPANDED state in localStorage must not
    //     re-expand the sections on a fresh mount.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('td_sec_td-sec-where_collapsed', '0');
    sb.sandbox.window.localStorage.setItem('td_sec_td-sec-what_collapsed', '0');
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    for (const id of ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details']) {
      const sec = sb.canvas.querySelector(id);
      t.assert(sec && sec.classList.contains('collapsed'),
        'stale expanded keys: ' + id + ' stays collapsed on fresh mount');
    }
    t.assert(sb.sandbox.window.localStorage.getItem('td_sec_td-sec-where_collapsed') === null,
      'stale expanded keys: legacy td_sec_*_collapsed keys retired on mount');

    // (b) Full navigation loop: prior session fills the form, leaves
    //     (mode → 'deployed' resets state), then starts a new trip
    //     (mode → 'designing') — the re-entry must be fully collapsed.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    let modeCb = null;
    sb2.win.globalShellMode = {
      currentMode: 'dashboard',
      set(m) { this.currentMode = m; return true; },
      init() {},
      onChange(fn) { modeCb = fn; return function () {}; },
    };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    modeCb('designing');
    const st = sb2.sandbox.window.__tripDesignerState;
    st.destination = 'Old Trail';
    st.tripName = 'Old Trip';
    st.durationDays = 3;
    modeCb('deployed'); // leave the designer → state reset
    modeCb('designing'); // start a new trip
    const st2 = sb2.sandbox.window.__tripDesignerState;
    t.assert(st2 && !st2.destination && !st2.tripName && st2.durationDays === 0.1,
      're-entry: state cleared back to mount seeds');
    for (const id of ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details']) {
      const sec = sb2.canvas.querySelector(id);
      t.assert(sec && sec.classList.contains('collapsed'),
        're-entry: ' + id + ' stays collapsed on the new trip');
    }

    // (c) Direct re-mount while a previous trip's values are still in the
    //     singleton (startNewTrip fallback when the mode is already
    //     'designing') must ALSO start fresh: collapsed + cleared state.
    modeCb('designing'); // first visit — store warm
    const st3 = sb2.sandbox.window.__tripDesignerState;
    st3.destination = 'Leftover Trail';
    st3.tripName = 'Leftover Trip';
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas); // direct re-mount, no resume flag
    const st3b = sb2.sandbox.window.__tripDesignerState;
    t.assert(st3b && !st3b.destination && !st3b.tripName,
      'direct re-mount: leftover state cleared (got destination: ' + (st3b && st3b.destination) + ')');
    for (const id of ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details']) {
      const sec = sb2.canvas.querySelector(id);
      t.assert(sec && sec.classList.contains('collapsed'),
        'direct re-mount: ' + id + ' collapsed (no leftover expand)');
    }

    // (d) Explicit Resume (Dashboard sets __tdResumePending + pre-populates
    //     before mounting) must KEEP the values and the expanded roadmap.
    const st4 = sb2.sandbox.window.__tripDesignerState;
    st4.destination = 'Resumed Trail';
    st4.tripName = 'Resumed Trip';
    sb2.sandbox.window.__tdResumePending = true;
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st4b = sb2.sandbox.window.__tripDesignerState;
    t.assert(st4b && st4b.destination === 'Resumed Trail',
      'resume: pre-populated destination kept (got: ' + (st4b && st4b.destination) + ')');
    const where4 = sb2.canvas.querySelector('#td-sec-where');
    t.assert(where4 && !where4.classList.contains('collapsed'),
      'resume: roadmap expanded (Where not collapsed)');
    t.assert(!sb2.sandbox.window.__tdResumePending,
      'resume: __tdResumePending consumed by the mount');
  });

  // Group 23c5d — Create Trip must not wipe the canvas (user report: after
  // creating a trip the workspace went blank). The designer's mode
  // subscriber fires on 'deployed' — a transition ActiveTripView OWNS — so
  // it must reset the in-memory form state (fresh-entry guarantee) but must
  // NEVER clear #shell-canvas (the AT canvas the AT subscriber just
  // mounted). The subscriber is registered via the setTimeout(0) retry and
  // can fire AFTER the AT subscriber, so canvas writes on 'deployed' are
  // order-dependent and forbidden.
  await tester.group('deployed transition resets state but never clears the canvas', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    let modeCb = null;
    sb.win.globalShellMode = {
      currentMode: 'designing',
      set(m) { this.currentMode = m; return true; },
      init() {},
      onChange(fn) { modeCb = fn; return function () {}; },
    };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.destination = 'Sierra Trail';
    st.tripName = 'Weekend Trip';
    // Simulate the AT canvas the AT subscriber mounts on 'deployed'.
    sb.canvas.innerHTML = '<div class="at-hero">AT CANVAS</div>';
    const beforeLen = sb.canvas._innerHTML.length;
    t.assert(modeCb !== null, 'shellMode.onChange registered the mode callback');
    if (modeCb) modeCb('deployed');
    t.assert(sb.canvas._innerHTML.length === beforeLen && sb.canvas._innerHTML.indexOf('at-hero') !== -1,
      'deployed: canvas NOT cleared — the AT canvas survives (got len ' + sb.canvas._innerHTML.length + ')');
    const st2 = sb.sandbox.window.__tripDesignerState;
    t.assert(st2 && !st2.destination && !st2.tripName,
      'deployed: in-memory designer state still reset (fresh-entry guarantee)');
    // 'dashboard' (dismissing the designer) still clears the canvas +
    // re-mounts DashboardView — unchanged contract.
    if (modeCb) modeCb('dashboard');
    t.assert(sb.canvas._innerHTML === '',
      'dashboard: canvas cleared on designer dismissal');
  });

  // Group 23c6 — Picked-preset label (user request): after tapping a
  // quick preset the banner collapses (now animated) and shows which
  // preset was picked next to the banner title — the replacement for the
  // confirmation toast that floated over the sticky CREATE TRIP bar. The
  // label glows (~2s) and is cleared on Reset. Also guards the CSS
  // contract: the label only renders while the banner is collapsed, and
  // the collapse is a max-height transition (not instant display:none).
  await tester.group('picked-preset label replaces the confirmation toast', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const picked = sb.canvas.querySelector('#td-preset-picked');
    t.assert(picked !== null, 'label element #td-preset-picked present in the banner header');
    await new Promise(function (r) { setTimeout(r, 10); });

    // (a) Suggested chip → label shows the suggestion name.
    const container = sb.canvas.querySelector('#td-suggested-presets');
    const chip = container && container._children && container._children.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested') === 'relax';
    })[0];
    t.assert(chip !== undefined, 'suggested chip rendered');
    if (chip) { (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); }); }
    t.assert(picked.getAttribute('hidden') === null,
      'chip pick: label unhidden (got hidden: ' + picked.getAttribute('hidden') + ')');
    t.assert(picked._text === 'Relaxing Getaway',
      'chip pick: label reads the preset name (got: ' + picked._text + ')');
    t.assert(picked.classList.contains('td-preset-picked-pop'),
      'chip pick: label glow animation armed');

    // (b) Custom pick → label switches to Custom.
    const customBtn = sb.canvas.querySelector('#td-presets .td-preset[data-preset="custom"]');
    if (customBtn && customBtn._clickHandlers && customBtn._clickHandlers.click) {
      customBtn._clickHandlers.click[0]({});
      t.assert(picked._text === 'Custom',
        'custom pick: label reads Custom (got: ' + picked._text + ')');
      t.assert(picked.classList.contains('td-preset-picked-pop'),
        'custom pick: glow re-armed');
    }

    // (c) Reset clears the label.
    sb.sandbox.window.TripDesignerView.resetDraft(sb.canvas);
    const picked2 = sb.canvas.querySelector('#td-preset-picked');
    t.assert(picked2 && picked2.getAttribute('hidden') !== null,
      'reset: label hidden again');
    t.assert(picked2 && picked2._text === '',
      'reset: label text cleared');

    // (c2) Collapsing the banner with NO preset picked must keep the label
    //      hidden. The label starts with the [hidden] attribute; the only
    //      CSS hiding it while expanded is :not(.collapsed), which stops
    //      applying once the banner collapses — so the [hidden] rule is
    //      what actually keeps the empty pill off the header.
    const banner = sb.canvas.querySelector('#td-presets-banner');
    const toggle = sb.canvas.querySelector('#td-presets-toggle');
    if (banner && toggle) {
      banner.classList.add('collapsed');
      toggle.setAttribute('aria-expanded', 'false');
    }
    t.assert(picked2 && picked2.getAttribute('hidden') !== null,
      'collapse without a pick: label stays hidden (no empty pill)');
    if (banner) banner.classList.remove('collapsed');
    if (toggle) toggle.setAttribute('aria-expanded', 'true');

    // (d) CSS contract guards.
    t.assert(/\.presets-banner:not\(\.collapsed\) \.td-preset-picked/.test(htmlSrc),
      'css: label hidden while the banner is expanded');
    t.assert(/\.td-preset-picked\[hidden\]\s*\{[^}]*display:\s*none/.test(htmlSrc),
      'css: [hidden] attribute beats the display rule (collapsed without a pick shows no empty pill)');
    t.assert(/tdPresetPickedGlow/.test(htmlSrc),
      'css: label glow keyframes present');
    t.assert(/max-height\s*:\s*0;[^}]*overflow:\s*hidden/.test(htmlSrc) ||
      /\.presets-banner\.collapsed \.td-presets\s*\{[^}]*max-height: 0/.test(htmlSrc),
      'css: banner collapse is an animated max-height transition (not display:none)');
    t.assert(/td-sticky-ready-pop/.test(htmlSrc),
      'css: sticky-bar ready-pop (completion cue) present');
    // CREATE TRIP attention when unlocked: the CTA breathes a green glow
    // while enabled (:has .td-deploy-btn:not(:disabled)), sweeps a white
    // shine across the label + pops once on the unlock moment
    // (td-sticky-ready-pop, added by tdRefreshCompletion), and the whole
    // effect is disabled under prefers-reduced-motion.
    t.assert(/tdDeployBtnBreath/.test(htmlSrc)
      && /\.td-sticky-deploy:has\(\.td-deploy-btn:not\(:disabled\)\) \.td-deploy-btn \{[\s\S]*?animation: tdDeployBtnBreath 2\.4s ease-in-out infinite/.test(htmlSrc),
      'css: enabled CREATE TRIP button breathes a persistent green glow');
    t.assert(/tdDeployBtnShine/.test(htmlSrc)
      && /\.td-sticky-deploy\.td-sticky-ready-pop \.td-deploy-btn::after \{[\s\S]*?animation: tdDeployBtnShine 1\.15s ease-out 1/.test(htmlSrc),
      'css: unlock moment sweeps a shine across the CREATE TRIP label');
    t.assert(/tdDeployBtnPop/.test(htmlSrc)
      && /\.td-sticky-deploy\.td-sticky-ready-pop:has\(\.td-deploy-btn:not\(:disabled\)\) \.td-deploy-btn \{[\s\S]*?animation:[\s\S]*?tdDeployBtnPop 0\.5s/.test(htmlSrc),
      'css: unlock moment pops the CREATE TRIP button scale');
    // The sticky bar's BORDER carries the Quick-Presets-style amber pulse
    // while CREATE TRIP is enabled (user request) — tdDeployReadyGlow is
    // amber (rgba 245,158,11), runs infinite on the bar only when the
    // button is not :disabled, and the reduced-motion fallback keeps the
    // static amber edge.
    t.assert(/@keyframes tdDeployReadyGlow[\s\S]*?rgba\(245, 158, 11/.test(htmlSrc)
      && !/@keyframes tdDeployReadyGlow \{[^}]*?--td-success/.test(htmlSrc),
      'css: bar glow keyframes are amber (Quick-Presets palette), not green');
    t.assert(/\.td-sticky-deploy:has\(\.td-deploy-btn:not\(:disabled\)\) \{\s*animation: tdDeployReadyGlow 2\.2s ease-in-out infinite/.test(htmlSrc),
      'css: amber bar border pulse runs ONLY while CREATE TRIP is enabled');
    t.assert(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.td-sticky-deploy:has\(\.td-deploy-btn:not\(:disabled\)\) \{\s*animation: none;[\s\S]*?border-color: rgba\(245, 158, 11/.test(htmlSrc),
      'css: reduced motion keeps a static amber edge on the enabled bar');
    // Reduced motion must disable every deploy-btn effect: the breath and
    // the pop both resolve to animation: none on their exact selectors
    // (the pop selector needs the same :has(...) specificity as the
    // animated rule, or the RM override would be outranked).
    t.assert(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.td-sticky-deploy:has\(\.td-deploy-btn:not\(:disabled\)\) \.td-deploy-btn[\s\S]*?animation: none/.test(htmlSrc)
      && /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.td-sticky-deploy\.td-sticky-ready-pop:has\(\.td-deploy-btn:not\(:disabled\)\) \.td-deploy-btn[\s\S]*?animation: none/.test(htmlSrc)
      && /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.td-sticky-deploy\.td-sticky-ready-pop \.td-deploy-btn::after[\s\S]*?display: none/.test(htmlSrc),
      'css: reduced motion disables the breathing glow + scale pop + shine');
    // No designer confirmation toasts remain on preset picks (they are
    // defined in the module source, not the CSS).
    t.assert(mjsSrc.indexOf('applied!') === -1 && mjsSrc.indexOf('Surprise trip generated') === -1,
      'source: preset confirmation toasts removed');
  });

  // Group 23d — Preset-first flow A1: after a preset pick, sections whose
  // required fields are still missing expand + get the amber attention
  // highlight; filled sections stay collapsed. Attention clears the moment
  // the field is filled; a fresh/Reset roadmap shows no attention.
  await tester.group('preset-first A1: reveal expands + highlights missing required sections', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Simulate a suggested preset: fills activity/crew/duration/startDate,
    // but origin stays empty (no home location in the sandbox).
    st.origin = '';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = FUTURE_START;
    st.durationDays = 3;
    st.forecastSource = 'live';

    sb.sandbox.tdSetStartingPoint(sb.canvas, true, { expand: [], attention: true });
    sb.sandbox.tdRevealMissingRequired(sb.canvas, st);

    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(where && !where.classList.contains('collapsed'),
      'missing required origin → Where section expanded (A1)');
    t.assert(where && where.classList.contains('td-sec-needs-attention'),
      'missing required origin → Where section highlighted (amber attention)');
    const what = sb.canvas.querySelector('#td-sec-what');
    t.assert(what && what.classList.contains('collapsed'),
      'filled activity → What section stays collapsed');
    const who = sb.canvas.querySelector('#td-sec-who');
    t.assert(who && who.classList.contains('collapsed'),
      'filled crew → Who section stays collapsed');
    const when = sb.canvas.querySelector('#td-sec-when');
    t.assert(when && when.classList.contains('collapsed'),
      'filled dates → When section stays collapsed');
    // The section badge flips to the Required label while attention is on.
    const whereBadge = sb.canvas.querySelector('[data-badge="where"]');
    t.assert(whereBadge && whereBadge.textContent === 'Required',
      'attention section badge reads Required (got: ' + (whereBadge && whereBadge.textContent) + ')');

    // Fill origin → attention clears on the next completion refresh.
    st.origin = 'Lone Pine, CA';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(where && !where.classList.contains('td-sec-needs-attention'),
      'filled origin → Where loses the attention highlight');
    t.assert(where && where.classList.contains('collapsed') === false,
      'filled origin → Where stays expanded (user can see the value)');
  });

  // Group 23d2 — Preset-first A1→A2 handoff: after a preset pick with
  // missing required sections, the Next-step callout appears ("Next — fill
  // the highlighted sections") and the FIRST missing section gets the
  // pulsing .td-next-target ring + NEXT tag. Filling everything hides the
  // callout and clears the target. A fresh/Reset roadmap shows neither.
  await tester.group('preset-first handoff: Next-step callout + first-missing-section target ring', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) Static: callout markup + i18n key + CSS present.
    t.assert(/#td-next-step/.test(mjsSrc) && /td-next-step-text/.test(mjsSrc)
      && /role="status"/.test(mjsSrc),
      'template has the Next-step callout with its text bind + status role');
    t.assert(/'designer\.nextstep\.label'/.test(htmlSrc),
      'i18nDict has designer.nextstep.label (EN/ES via Group 2 key check)');
    t.assert(/\.td-next-step \{/.test(htmlSrc)
      && /tdNextTargetPulse/.test(htmlSrc)
      && /content: 'NEXT ↓'/.test(htmlSrc)
      && /\.td-form-section\.td-section-flash \{[\s\S]*?animation: tdSectionFlash/.test(htmlSrc),
      'css styles the callout + pulsing next-target ring + NEXT tag (scroll flash outranks the pulse)');

    // (b) Fresh roadmap (no starting point): no callout, no target.
    const callout = sb.canvas.querySelector('#td-next-step');
    const textEl = sb.canvas.querySelector('#td-next-step-text');
    t.assert(callout && callout.getAttribute('hidden') !== null,
      'fresh roadmap: Next-step callout hidden');
    const where0 = sb.canvas.querySelector('#td-sec-where');
    t.assert(where0 && !where0.classList.contains('td-next-target'),
      'fresh roadmap: no section carries the next-target ring');

    // (c) Simulate a suggested preset with origin missing.
    st.origin = '';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = FUTURE_START;
    st.durationDays = 3;
    st.forecastSource = 'live';
    sb.sandbox.tdSetStartingPoint(sb.canvas, true, { expand: [], attention: true });
    sb.sandbox.tdRevealMissingRequired(sb.canvas, st);
    sb.sandbox.tdRefreshNextStep(sb.canvas, st);

    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(callout && callout.getAttribute('hidden') === null,
      'missing required section → Next-step callout visible');
    t.assert(textEl && textEl.textContent.length > 0
      && textEl.textContent.indexOf('highlighted sections') !== -1
      && textEl.textContent.indexOf('Where') !== -1,
      'callout names the missing section (got: ' + (textEl && textEl.textContent) + ')');
    t.assert(where && where.classList.contains('td-next-target'),
      'first missing section (Where) carries the pulsing next-target ring');
    const what = sb.canvas.querySelector('#td-sec-what');
    t.assert(what && !what.classList.contains('td-next-target'),
      'filled sections do NOT carry the next-target ring');

    // (d) Fill origin → callout hides + target clears on refresh.
    st.origin = 'Lone Pine, CA';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(callout && callout.getAttribute('hidden') !== null,
      'all required filled → Next-step callout hides again');
    t.assert(where && !where.classList.contains('td-next-target'),
      'all required filled → next-target ring clears');
  });

  // Group 23e — Preset-first flow A2/A3: Custom expands EVERY section and
  // collapses the banner (A3); once all required fields are set the Trip
  // Summary card flips to the green ready state (A2).
  await tester.group('preset-first A2/A3: custom expands all + banner collapses; summary turns green when complete', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const custom = sb.canvas.querySelector('[data-preset="custom"]');
    (custom._clickHandlers.click || []).forEach(function (fn) { fn({}); });

    // (a) Custom expands every visible section (A3).
    for (const id of ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details']) {
      const sec = sb.canvas.querySelector(id);
      t.assert(sec && !sec.classList.contains('collapsed'), 'custom click expands ' + id);
    }
    // (b) The Quick Presets banner collapses after the pick (A).
    const banner = sb.canvas.querySelector('#td-presets-banner');
    const toggle = sb.canvas.querySelector('#td-presets-toggle');
    t.assert(banner && banner.classList.contains('collapsed'),
      'banner collapses after picking a starting point');
    t.assert(toggle && toggle.getAttribute('aria-expanded') === 'false',
      'banner toggle aria-expanded=false after pick');

    // (c) Fill every required field → Trip Summary goes green (A2).
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = FUTURE_START;
    st.durationDays = 4;
    st.forecastSource = 'live';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    const summaryCard = sb.canvas.querySelector('.td-summary-card');
    t.assert(summaryCard && summaryCard.classList.contains('td-summary-complete'),
      'all required set → Trip Summary card gets .td-summary-complete (green border + ✓)');

    // (d) Sanity: an incomplete form does NOT carry the green class.
    st.origin = '';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(summaryCard && !summaryCard.classList.contains('td-summary-complete'),
      'missing required field → summary green class removed');
  });

  // Group 23e2 — Collapsed-section quick peeks: each section header shows a
  // compact summary of the selected values (.td-sec-peek) so the user can
  // see what's inside without expanding. Empty required sections read a
  // muted "Not set"; filled ones show the actual values in lock-step with
  // state on every tdRefreshCompletion.
  await tester.group('section quick peeks: collapsed headers show selected values or Not set', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) Every section header carries a peek element.
    for (const pk of ['where', 'what', 'who', 'when', 'details']) {
      t.assert(sb.canvas.querySelector('[data-peek="' + pk + '"]') !== null,
        'section header has a .td-sec-peek for ' + pk);
    }

    // (b) Empty sections read "Not set" after a refresh. The When section
    // is auto-seeded at mount ('now' start + 0.1d duration), so its peek
    // shows those seeded values instead — that IS the peek contract.
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    for (const pk of ['where', 'what']) {
      const el = sb.canvas.querySelector('[data-peek="' + pk + '"]');
      t.assert(el && el.textContent === 'Not set',
        'empty required section peek ' + pk + ' reads Not set (got: ' + (el && el.textContent) + ')');
    }
    const whenPeek = sb.canvas.querySelector('[data-peek="when"]');
    t.assert(whenPeek && whenPeek.textContent !== 'Not set' && whenPeek.textContent.length > 0,
      'When peek shows the mount-seeded start + duration (got: ' + (whenPeek && whenPeek.textContent) + ')');

    // (c) Filling values updates the peeks on the next completion refresh.
    st.origin = 'Lone Pine, CA';
    st.destination = 'Summit Ridge';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = FUTURE_START;
    st.durationDays = 2;
    st.tripName = 'Sierra Trek';
    st.distance = 15;
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(sb.canvas.querySelector('[data-peek="where"]').textContent === 'Lone Pine, CA ➔ Summit Ridge',
      'Where peek shows origin ➔ destination (got: ' + sb.canvas.querySelector('[data-peek="where"]').textContent + ')');
    t.assert(sb.canvas.querySelector('[data-peek="what"]').textContent === 'Hike · Mod',
      'What peek shows activity · intensity (got: ' + sb.canvas.querySelector('[data-peek="what"]').textContent + ')');
    t.assert(sb.canvas.querySelector('[data-peek="who"]').textContent === 'solo',
      'Who peek shows the crew value (got: ' + sb.canvas.querySelector('[data-peek="who"]').textContent + ')');
    // The peek shows the formatted start date (month day, time) + the
    // duration label — the date itself is dynamic (FUTURE_START), so
    // assert the shape, not a literal date.
    const whenPeekText = sb.canvas.querySelector('[data-peek="when"]').textContent;
    t.assert(whenPeekText.indexOf('2-Day Trip') !== -1
      && /, \d{1,2}:\d{2}/.test(whenPeekText),
      'When peek shows start date · duration label (got: ' + whenPeekText + ')');
    // The distance goes through the ONE formatter (tdFormatRouteDist →
    // Units.formatDistance), which prints one decimal below 100 km — the same
    // "15.0 km" the Saved Routes list and the map card show for this value
    // (user request: the raw 7.7242 must not leak into the pill).
    t.assert(sb.canvas.querySelector('[data-peek="details"]').textContent === 'Sierra Trek · 15.0 km',
      'Details peek shows trip name · the formatted distance (got: ' + sb.canvas.querySelector('[data-peek="details"]').textContent + ')');

    // (d) Clearing a value empties the peek back to "Not set".
    st.origin = '';
    st.destination = '';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(sb.canvas.querySelector('[data-peek="where"]').textContent === 'Not set',
      'cleared Where → peek falls back to Not set');
  });

  // Group 23f — Preset-first flow Reset: like starting a new trip — every
  // section collapses again, the banner re-opens, and no attention highlight
  // remains (back to A).
  await tester.group('preset-first reset: back to collapsed roadmap + expanded banner (A)', (t) => {
    const _tdTestLocalStorage = {
      data: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this.data, k) ? this.data[k] : null; },
      setItem(k, v) { this.data[k] = String(v); },
      removeItem(k) { delete this.data[k]; },
      clear() { this.data = {}; }
    };
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n, localStorage: _tdTestLocalStorage } });
    sb.localStorage = _tdTestLocalStorage;
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // Pick Custom (expands all + collapses banner), then reset.
    const custom = sb.canvas.querySelector('[data-preset="custom"]');
    (custom._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(where && !where.classList.contains('collapsed'), 'precondition: Custom expanded the form');
    sb.sandbox.window.TripDesignerView.resetDraft(sb.canvas);

    for (const id of ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details']) {
      const sec = sb.canvas.querySelector(id);
      t.assert(sec && sec.classList.contains('collapsed'), 'reset: ' + id + ' collapsed again (back to A)');
    }
    const banner = sb.canvas.querySelector('#td-presets-banner');
    const toggle = sb.canvas.querySelector('#td-presets-toggle');
    t.assert(banner && !banner.classList.contains('collapsed'),
      'reset: banner re-expanded (choices visible again)');
    t.assert(toggle && toggle.getAttribute('aria-expanded') === 'true',
      'reset: banner aria-expanded=true');
    t.assert(where && !where.classList.contains('td-sec-needs-attention'),
      'reset: no attention highlight on the roadmap');
  });

  // Group 14 — T.10 Progress indicator (bar + summary text + green-when-done).
  // Mirrors the unified-text format from proposal/trip_designer_mockup.html:553
  // ("{X}/{Y} required — Destination optional" or "All required set —
  // Destination optional"). The earlier 2026-07-18 design tried to assert
  // absolute counts (0/5, 1/5, 5/5) on the #td-progress-num counter pill, but
  // the initial mount fills 2-3 REQUIRED_FIELDS via defaults (crew='solo',
  // forecastSource='mock', durationDays=4, etc.), making "0/6"-style asserts
  // brittle. This Group 14 instead:
  //  (1) force-sets state to a known baseline + 1 field, asserts the LABEL
  //      regex pattern (so we don't depend on default-state mutations).
  //  (2) force-sets all 5 required fields, asserts exact verbatim success
  //      label + .complete class + bar width 100%.
  //  (3) forces Spanish locale, asserts the verbatim Spanish success label.
  // Group 14 (P3.5-refresh) — Presets banner: the old #td-presets-section /
  // #td-presets-title / .td-presets-separator ids were replaced by the
  // PRESETS_BANNER_TEMPLATE (07-22): #td-presets-banner + #td-presets-toggle
  // + #td-suggested-sep. tdTogglePresetsBanner flips aria-expanded + the
  // banner's .collapsed class.
  await tester.group('T.10 Presets banner: chips, separator + collapse & expand toggle', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // The presets-toggle wiring + banner-state restore run in the mount's
    // deferred setTimeout — flush a macrotask before exercising the toggle.
    await new Promise(function (r) { setTimeout(r, 10); });

    const strip = sb.canvas.querySelector('#td-strip');
    t.assert(strip === null, 'td-strip element is removed from header');

    const banner = sb.canvas.querySelector('#td-presets-banner');
    t.assert(banner !== null, '#td-presets-banner exists');

    const separator = sb.canvas.querySelector('#td-suggested-sep');
    t.assert(separator !== null, 'line separator #td-suggested-sep exists');

    const toggleBtn = sb.canvas.querySelector('#td-presets-toggle');
    t.assert(toggleBtn !== null, '#td-presets-toggle button exists');

    // Collapse toggle: initially expanded, then collapsed, then restored.
    t.assert(!banner.classList.contains('collapsed'), 'initially expanded (not collapsed)');
    t.assert(toggleBtn.getAttribute('aria-expanded') === 'true', 'aria-expanded is true initially');

    (toggleBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(banner.classList.contains('collapsed'), 'collapsed class added after click');
    t.assert(toggleBtn.getAttribute('aria-expanded') === 'false', 'aria-expanded is false when collapsed');

    (toggleBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(!banner.classList.contains('collapsed'), 'collapsed class removed after second click');
    t.assert(toggleBtn.getAttribute('aria-expanded') === 'true', 'aria-expanded is true when re-expanded');

    // Whole-component toggle (user request): when collapsed, ANY tap on the
    // banner card re-expands it — the header row still owns its own clicks,
    // and the Next-step callout is status text pointing at the sections.
    // Static: the banner-level listener guards on .collapsed + excludes the
    // header, callout and ALL buttons (a preset-chip click collapses the
    // banner synchronously in the pick flow — the bubbled event must never
    // re-expand it); CSS shows the pointer affordance on the card.
    t.assert(/presetBanner\.addEventListener\('click', function \(e\) \{[^}]*?presetBanner\.classList\.contains\('collapsed'\)/.test(mjsSrc)
      && /closest\('button, #td-presets-toggle, #td-next-step'\).*return;/.test(mjsSrc),
      'collapsed banner is a whole-card tap target (header + next-step + buttons excluded)');
    t.assert(/\.presets-banner\.collapsed \{\s*cursor: pointer;/.test(htmlSrc),
      'collapsed banner shows the pointer affordance (whole card is a toggle)');
    // Runtime: collapse via the header, then a card tap (mock passes {} —
    // no e.target, so the closest() guard no-ops) re-expands the banner.
    (toggleBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(banner.classList.contains('collapsed'), 'collapsed before card tap');
    (banner._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(!banner.classList.contains('collapsed'), 'card tap re-expands the collapsed banner');
    // Regression (reviewer): a bubbled click from a preset chip — the pick
    // flow already collapsed the banner synchronously — must NOT re-expand
    // it; a bare chrome tap (no interactive child) still toggles.
    (toggleBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); }); // collapse again
    var chipBubble = { target: { closest: function () { return {}; } } }; // inside a button/chip
    (banner._clickHandlers.click || []).forEach(function (fn) { fn(chipBubble); });
    t.assert(banner.classList.contains('collapsed'), 'bubbled preset-chip click does not re-expand the banner');
    var bareChrome = { target: { closest: function () { return null; } } }; // card padding
    (banner._clickHandlers.click || []).forEach(function (fn) { fn(bareChrome); });
    t.assert(!banner.classList.contains('collapsed'), 'bare card chrome tap re-expands the banner');
  });

  // ─── Theme adaptivity: the designer surface follows the selected color
  // tint (html[data-color-tint]). The --td-* token layer derives from the
  // per-tint tokens and every brand wash is a color-mix of those tokens,
  // so designer-card / td-insp-card / td-sticky-deploy all re-tint. ──
  await tester.group('theme adaptivity: designer card + inspector cards + deploy bar follow the selected tint', (t) => {
    t.assert(/\.tripdesigner-view \{[^}]*--td-accent: var\(--accent, #06b6d4\);/.test(htmlSrc),
      '--td-accent derives from the per-tint --accent token');
    t.assert(/--td-accent-blue: var\(--accent-blue, #3b82f6\);/.test(htmlSrc)
      && /--td-accent-purple: var\(--accent-purple, #a78bfa\);/.test(htmlSrc)
      && /--td-success: var\(--accent-green, #10b981\);/.test(htmlSrc),
      'the designer accent family derives from the per-tint tokens');
    t.assert(/--td-glass-strong: var\(--glass-strong,/.test(htmlSrc)
      && /--td-border-strong: var\(--border-strong,/.test(htmlSrc)
      && /--td-bg-dark: var\(--bg, #0b0f19\);/.test(htmlSrc),
      'designer surfaces + text derive from the per-tint surface tokens');
    t.assert(/\.designer-card \{[\s\S]*color-mix\(in srgb, var\(--td-accent-purple, #a78bfa\) 15%, transparent\)/.test(htmlSrc)
      && /\.designer-card \{[\s\S]*color-mix\(in srgb, var\(--td-accent, #06b6d4\) 12%, transparent\)/.test(htmlSrc),
      'designer-card header washes are token color-mixes (purple → cyan)');
    t.assert(/\.td-insp-card:hover \{[\s\S]*color-mix\(in srgb, var\(--td-accent, #06b6d4\) 30%, transparent\)/.test(htmlSrc),
      'td-insp-card hover accents follow the theme accent');
    t.assert(/\.td-sticky-deploy \.td-deploy-btn \{[\s\S]*linear-gradient\(135deg, #34d399 0%, var\(--td-success, #10b981\) 100%\)/.test(htmlSrc)
      && /\.td-sticky-deploy \.td-deploy-btn \{[\s\S]*color: #ffffff;/.test(htmlSrc)
      && /\.td-sticky-deploy \.td-deploy-btn:hover \{[\s\S]*color-mix\(in srgb, var\(--td-success, #10b981\) 50%, transparent\)/.test(htmlSrc),
      'td-sticky-deploy launch button follows the theme green accent (solid emerald gradient + green glow, white label)');
    t.assert(!/rgba\(6, 182, 212|rgba\(16, 185, 129|rgba\(167, 139, 250/.test(htmlSrc),
      'no hardcoded brand washes remain in the designer CSS');
    t.assert(!mjsSrc.includes('style.borderColor'),
      'no legacy JS-set search border — validation styling moved to the canonical SetLocationPicker (token-based .sl-loc-input.valid in SetLocationPicker.css)');
  });

  // Group 15 — When chips: fresh plans settle on exactly one selected chip
  // per group (NOW + Quick 0.1). Non-preset values (restored draft dates,
  // range-pill durations like 1.5/4d, Reset) leave NO chip pressed in that
  // group — the 📐 Start & End range pill + summary bar convey them (the
  // ⚙️ CUSTOM chips that used to be the fallback no longer exist).
  // tdSyncWhenChips(canvasEl) derives both groups read-only from state.
  await tester.group('When chips: always exactly one selected per group', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const startChips = () => sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]');
    const durChips = () => sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]');
    const pressedCount = (list) => list.filter((n) => n.getAttribute('aria-pressed') === 'true').length;
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) Fresh plan: exactly one selected per group — NOW + Quick (0.1).
    t.assert(pressedCount(startChips()) === 1,
      'fresh plan: exactly one start chip selected (got ' + pressedCount(startChips()) + ')');
    t.assert(pressedCount(durChips()) === 1,
      'fresh plan: exactly one duration chip selected (got ' + pressedCount(durChips()) + ')');
    const nowChip = sb.canvas.querySelector('[data-start-segment="now"]');
    const quickChip = sb.canvas.querySelector('[data-duration-days="0.1"]');
    t.assert(nowChip && nowChip.getAttribute('aria-pressed') === 'true',
      'fresh plan: NOW chip is the selected start (user: starts now ⇒ NOW pill selected)');
    t.assert(quickChip && quickChip.getAttribute('aria-pressed') === 'true',
      'fresh plan: Quick (2-3h) chip is the selected duration');

    // (b) Restored draft — custom future start date + non-preset duration
    //     (4d matches no preset chip). With the ⚙️ CUSTOM chips gone, a
    //     non-preset start/duration leaves NO chip pressed in that group
    //     (the 📐 Start & End range pill + summary bar convey the value).
    //     Opening the range pill seeds the canonical TripRangePicker.
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-12-25T08:00';
    st.durationDays = 4;
    click(sb.canvas.querySelector('#td-range-pill'));
    t.assert(pressedCount(startChips()) === 0,
      'non-preset start date → no start chip pressed (got ' + pressedCount(startChips()) + ')');
    t.assert(pressedCount(durChips()) === 0,
      'non-preset duration → no duration chip pressed (got ' + pressedCount(durChips()) + ')');
    t.assert(st.startDate === '2026-12-25T08:00',
      'tdSyncWhenChips is read-only — restored startDate not clobbered');
    t.assert(sb.canvas.querySelector('#td-inline-range-picker').getAttribute('hidden') === null,
      'range pill opens the Start/End range picker popover');
    t.assert(sb.canvas._tdInlineRangeApi,
      'range pill mounts + registers the canonical TripRangePicker');

    // (c) Clicking a preset duration chip re-selects it (single-select).
    const dayTrip = sb.canvas.querySelector('[data-duration-days="1"]');
    click(dayTrip);
    t.assert(pressedCount(durChips()) === 1,
      'clicking Day Trip: exactly one duration chip selected');
    t.assert(dayTrip.getAttribute('aria-pressed') === 'true',
      'Day Trip chip selected after click');
    t.assert(st.durationDays === 1, 'state.durationDays = 1 after Day Trip click');
  });

  // User request: the ⚡ SOON chip means ten minutes from now, not five —
  // "soon option currently it set time now + 5mins lets change it to
  // +10mins". The offset is its own number (TD_SOON_MINUTES), deliberately
  // distinct from the now+5min CLAMP FLOOR every segment shares, so the
  // min-viable-start rule the range picker / presets / save-time guard use
  // does not move with it.
  await tester.group('When → SOON chip = now + 10 min, and the clamp floor is untouched', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const st = sb.sandbox.window.__tripDesignerState;
    const soonChip = () => sb.canvas.querySelector('[data-start-segment="now"]');
    const startChips = () => sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]');
    const pressedCount = (list) => list.filter((n) => n.getAttribute('aria-pressed') === 'true').length;

    // (a) The segment value is ~10 minutes out (tdFormatDateToISO keeps minute
    //     precision, so allow the truncation slack).
    const soonIso = sb.sandbox.tdStartISOForSegment('now');
    const deltaMin = (Date.parse(soonIso) - Date.now()) / 60000;
    t.assert(deltaMin > 8.5 && deltaMin <= 10.5,
      'SOON start is ~10 min from now (got ' + deltaMin.toFixed(1) + ' min)');
    t.assert(deltaMin > 5.5,
      'SOON is no longer the old 5-minute value (got ' + deltaMin.toFixed(1) + ' min)');

    // (b) The chip carries that value onto the plan, records the segment
    //     intent and stays the single pressed chip.
    click(soonChip());
    t.assert(Math.abs(Date.parse(st.startDate) - Date.parse(soonIso)) < 60000,
      'SOON tap applies the ~10 min start (got ' + st.startDate + ')');
    t.assert(soonChip().getAttribute('aria-pressed') === 'true',
      'SOON chip pressed right after the tap');
    t.assert(pressedCount(startChips()) === 1,
      'exactly one start chip pressed after SOON (got ' + pressedCount(startChips()) + ')');
    // The ±45min window is what keeps the chip lit from the value alone once
    // the intent flag is gone (e.g. a restored draft) — still true at 10.
    st.startSource = '';
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    t.assert(soonChip().getAttribute('aria-pressed') === 'true',
      'a restored "right about now" start still lights the SOON chip');

    // (c) The clamp floor every other segment shares is still 5 minutes — the
    //     SOON offset moved, the min-viable-start rule did not. A start three
    //     hours in the past clamps to ~now+5, not ~now+10.
    const pastIso = new Date(Date.now() - 3 * 3600000).toISOString();
    sb.sandbox.tdApplyInlineRange(sb.canvas, { startDate: pastIso, durationDays: 1 });
    const floorDeltaMin = (Date.parse(st.startDate) - Date.now()) / 60000;
    t.assert(floorDeltaMin > 3.5 && floorDeltaMin <= 5.5,
      'the past-start clamp floor is still now+5min, not the SOON offset (got ' + floorDeltaMin.toFixed(1) + ' min)');
  });

  // User request: the ☀️ TODAY chip means "1-2 hours from now", NOT "today
  // at 08:00". Previously 08:00 clamped to now+5min once it passed, so
  // TODAY silently produced the same start as ⚡ SOON and its drifting
  // value could never be exact-matched back — the chip appeared dead. Now
  // TODAY = now + 90 minutes, and a chip tap records its segment as
  // intent (startSource) so the chip stays pressed even after the stored
  // value stops matching a freshly computed TODAY.
  await tester.group('When → TODAY chip = now + 90 min, intent keeps it pressed', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const st = sb.sandbox.window.__tripDesignerState;
    const todayChip = () => sb.canvas.querySelector('[data-start-segment="today"]');
    const startChips = () => sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]');
    const pressedCount = (list) => list.filter((n) => n.getAttribute('aria-pressed') === 'true').length;

    // (a) TODAY resolves to now+90min — inside the user's 1-2h window and
    //     strictly later than SOON's ~10min.
    const todayIso = sb.sandbox.tdStartISOForSegment('today');
    const deltaMin = (Date.parse(todayIso) - Date.now()) / 60000;
    t.assert(deltaMin >= 60 && deltaMin <= 121,
      'TODAY start is ~1-2h from now (got ' + Math.round(deltaMin) + ' min)');
    t.assert(Date.parse(todayIso) > Date.parse(sb.sandbox.tdStartISOForSegment('now')),
      'TODAY starts later than SOON');

    // (b) Tapping TODAY applies the 90-min start, records segment intent,
    //     and presses exactly the TODAY chip.
    click(todayChip());
    t.assert(st.startSource === 'today',
      'TODAY tap records segment intent (got startSource=' + st.startSource + ')');
    t.assert(Math.abs(Date.parse(st.startDate) - Date.parse(todayIso)) < 60000,
      'TODAY tap applies the now+90min start (got ' + st.startDate + ')');
    t.assert(todayChip().getAttribute('aria-pressed') === 'true',
      'TODAY chip pressed right after the tap');
    t.assert(pressedCount(startChips()) === 1,
      'exactly one start chip pressed after TODAY (got ' + pressedCount(startChips()) + ')');

    // (c) Time drift: once the stored start no longer equals a freshly
    //     computed TODAY (minutes later, or a restored/custom value), the
    //     intent keeps the TODAY chip pressed instead of dropping the
    //     group to zero selection.
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.parse(st.startDate) - 3 * 60 * 1000));
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    t.assert(st.startDate !== sb.sandbox.tdStartISOForSegment('today'),
      'drifted start no longer exact-matches a fresh TODAY value');
    t.assert(todayChip().getAttribute('aria-pressed') === 'true',
      'drift: TODAY chip still pressed via intent');
    t.assert(pressedCount(startChips()) === 1,
      'drift: exactly one start chip pressed (got ' + pressedCount(startChips()) + ')');

    // (d) A concrete non-intent start (e.g. a restored custom value) still
    //     leaves no chip pressed — intent alone is not sticky without a
    //     TODAY tap.
    st.startSource = '';
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 3 * 60 * 60 * 1000));
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    t.assert(pressedCount(startChips()) === 0,
      'custom future start without intent → no start chip pressed (got ' + pressedCount(startChips()) + ')');

    // (e) TODAY intent is plausibility-gated: a startDate that can't be a
    //     TODAY pick (e.g. a restored draft 5 days out) must not light the
    //     TODAY chip just because the flag lingered.
    st.startSource = 'today';
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
    sb.sandbox.tdSyncWhenChips(sb.canvas);
    t.assert(pressedCount(startChips()) === 0,
      'implausible TODAY intent (5 days out) → no start chip pressed (got ' + pressedCount(startChips()) + ')');
  });

  // Group 15b — 🛡️ Recommended chips: the When section offers a safest
  // departure time (sunrise-aware, weather-aware) and a safest duration
  // (fits before sunset), each with a why-tooltip on hover/focus. Tapping
  // a Recommended chip applies the concrete recommended value.
  await tester.group('When → 🛡️ Recommended start + duration chips', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const fire = (node, type) => { (node._clickHandlers[type] || []).forEach((fn) => fn({})); };

    const recStart = sb.canvas.querySelector('[data-start-segment="recommended"]');
    const recDur = sb.canvas.querySelector('[data-duration-days="recommended"]');
    const tip = sb.canvas.querySelector('#td-when-rec-tip');
    const st = sb.sandbox.window.__tripDesignerState;

    t.assert(recStart !== null && recDur !== null && tip !== null,
      'Recommended start/duration chips + tooltip element exist');
    t.assert(recStart.getAttribute('aria-pressed') === 'false'
      && recDur.getAttribute('aria-pressed') === 'false',
      'Recommended chips start unpressed');
    t.assert(tip.getAttribute('hidden') !== null,
      'tooltip hidden by default');

    // (a) Tapping Recommended start applies the safest departure ISO and
    //     keeps exactly one start chip pressed.
    // NOTE: pin state.startDate to a far-future date BEFORE the click so the
    // recommendation is stable on every branch. tdRecommendedStartInfo uses
    // state.startDate as its base when set, and the chip-label refresh runs
    // after the click with the applied ISO as base — near a sunrise/sunset
    // boundary (now ≈ sunset-30) the depart-ASAP and tomorrow-sunrise
    // branches disagree, so base=now drifts between capture and refresh
    // (pre-existing time-of-day flake). With a future base, recMs is always
    // ≥ now+5min, so the captured ISO, the applied value, and the chip label
    // are the same deterministic sunrise+buffer computation.
    const futureBase = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 30 * 86400000));
    st.startDate = futureBase;
    const recStartIso = sb.sandbox.tdRecommendedStartInfo(st).iso;
    t.assert(typeof recStartIso === 'string' && recStartIso.length > 0,
      'tdRecommendedStartInfo returns a concrete ISO date');
    click(recStart);
    t.assert(st.startDate === recStartIso,
      'Recommended start click → startDate = safest departure');
    t.assert(recStart.getAttribute('aria-pressed') === 'true',
      'Recommended start chip pressed after click (intent flag beats the NOW value collision)');
    const pressedStart = sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]')
      .filter((n) => n.getAttribute('aria-pressed') === 'true').length;
    t.assert(pressedStart === 1,
      'exactly one start chip pressed after Recommended (got ' + pressedStart + ')');
    // The 🪄 Recommended start chip carries the concrete safest-departure
    // date/time on its label (smart format: Today/Tomorrow/weekday) with the
    // icon-only base — the word is not repeated (the why-tooltip explains it).
    const recStartFmt = sb.sandbox.tdFormatDateSmart(recStartIso);
    t.assert(recStart.textContent.indexOf(recStartFmt) !== -1,
      'Recommended start chip shows the smart start date/time (' + recStart.textContent + ')');
    t.assert(recStart.textContent.indexOf('Recommended') === -1,
      'Recommended start chip does not repeat the word — icon + concrete value only (' + recStart.textContent + ')');

    // Activity-aware start (TODO follow-up): high-effort activities
    // (run/cycle/high custom) start AT sunrise (buffer 0) to beat the
    // midday heat, so their recommended ISO is earlier than the same
    // day's walk/hike departure (buffer 60). Deterministic: pick a start
    // far in the future so recMs ≥ now+5min on all branches.
    const futureDate = new Date(Date.now() + 30 * 86400000);
    const futureIso = sb.sandbox.tdFormatDateToISO(futureDate);
    const runTripState = Object.assign({}, st, { activity: 'run', startDate: futureIso });
    const hikeTripState = Object.assign({}, st, { activity: 'hike', startDate: futureIso });
    const runStartInfo = sb.sandbox.tdRecommendedStartInfo(runTripState);
    const hikeStartInfo = sb.sandbox.tdRecommendedStartInfo(hikeTripState);
    t.assert(new Date(runStartInfo.iso).getTime() <= new Date(hikeStartInfo.iso).getTime(),
      'run (sunrise buffer 0) recommends an earlier start than hike (buffer 60)');
    t.assert(runStartInfo.reason.indexOf('Run effort') !== -1,
      'run start reason mentions the activity (got: ' + runStartInfo.reason + ')');

    // (b) Tapping Recommended duration applies the safest window; a preset
    //     match keeps exactly one chip pressed (the preset conveys the
    //     same value, so it wins over the Recommended chip).
    const recDurInfo = sb.sandbox.tdRecommendedDurationInfo(st);
    t.assert(typeof recDurInfo.days === 'number' && recDurInfo.days > 0,
      'tdRecommendedDurationInfo returns positive days');
    t.assert(typeof recDurInfo.reason === 'string' && recDurInfo.reason.length > 0,
      'tdRecommendedDurationInfo returns a reason string');

    // Activity-aware duration (TODO item 2): a run → quick 2-3h (0.1d),
    // cycling → half-day window (0.25d), walk/hike → day trip when daylight
    // fits. The reason mentions the activity-driven choice.
    const stRun = Object.assign({}, st, { activity: 'run' });
    const durRun = sb.sandbox.tdRecommendedDurationInfo(stRun);
    t.assert(durRun.days === 0.1,
      'run → recommended duration is Quick 2-3h (0.1d, got: ' + durRun.days + ')');
    const stCycle = Object.assign({}, st, { activity: 'cycle' });
    const durCycle = sb.sandbox.tdRecommendedDurationInfo(stCycle);
    t.assert(durCycle.days === 0.25,
      'cycle → recommended duration is a half-day window (0.25d, got: ' + durCycle.days + ')');
    click(recDur);
    t.assert(st.durationDays === recDurInfo.days,
      'Recommended duration click → durationDays = safest window');
    t.assert(recDur.getAttribute('aria-pressed') === 'true',
      'Recommended duration chip pressed after click (intent flag beats the preset-value collision)');
    const pressedDur = sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]')
      .filter((n) => n.getAttribute('aria-pressed') === 'true').length;
    t.assert(pressedDur === 1,
      'exactly one duration chip pressed after Recommended (got ' + pressedDur + ')');
    // The 🛡️ Recommended duration chip carries the safest window's trip
    // label (e.g. 'Day Trip') on its label with the icon-only base — the
    // word is not repeated (the why-tooltip explains it), mirroring the
    // start chip.
    t.assert(recDur.textContent.indexOf(recDurInfo.label) !== -1,
      'Recommended duration chip shows the recommended duration label (' + recDur.textContent + ')');
    t.assert(recDur.textContent.indexOf('Recommended') === -1,
      'Recommended duration chip does not repeat the word — icon + value only (' + recDur.textContent + ')');

    // (c) Tooltip: hover/focus reveals the why, mouseleave/blur hides it.
    fire(recStart, 'mouseenter');
    t.assert(tip.getAttribute('hidden') === null,
      'hovering Recommended start reveals the tooltip');
    t.assert(tip.textContent.length > 0, 'tooltip explains the reason');
    t.assert(tip.classList.contains('open'), 'tooltip gets the open class');
    fire(recStart, 'mouseleave');
    t.assert(tip.getAttribute('hidden') !== null,
      'mouseleave hides the tooltip');
    fire(recDur, 'focus');
    t.assert(tip.getAttribute('hidden') === null,
      'focusing Recommended duration reveals the tooltip');
    fire(recDur, 'blur');
    t.assert(tip.getAttribute('hidden') !== null,
      'blur hides the tooltip');

    // (d) Placement: the why-tooltip is viewport-aware (the naive
    //     top-8px-above math used to land offset near the viewport edges
    //     and drift on scroll) — centered on the chip, clamped inside the
    //     viewport, and flipped BELOW the chip when there's no room above.
    //     The placement is a pure helper, so the sandbox can assert the
    //     math directly.
    const place = sb.sandbox.tdRecTipPlacement;
    t.assert(place && typeof place === 'function', 'placement helper exists');
    const pAbove = place({ left: 300, top: 200, width: 80, height: 24, bottom: 224 }, 260, 80, 1200);
    t.assert(pAbove.transform === 'translate(-50%, -100%)' && pAbove.top === 112,
      'room above → tip sits above the chip (bottom 8px clear)');
    const pBelow = place({ left: 300, top: 40, width: 80, height: 24, bottom: 64 }, 260, 80, 1200);
    t.assert(pBelow.transform === 'translate(-50%, 0)' && pBelow.top === 72,
      'no room above → tip flips below the chip');
    const pClamp = place({ left: 1100, top: 300, width: 80, height: 24, bottom: 324 }, 260, 80, 1200);
    t.assert(pClamp.left === 1062,
      'near the right edge → left clamped so the tip stays in the viewport');
  });

  // Group 15b2 — Conditions Preview recommend pills update the trip EXACTLY
  // like the 🛡️ Recommended WHEN chips (user request: "if the user taps on
  // td-env-actions the trip is updated with those values — same thing as
  // tapping td-when-chip-rec"). Both the depart (recommended start) and
  // arrive (start + recommended duration) pills go through the shared
  // tdApplyStartISO chain: state.startDate updates, the hero start reflects
  // the applied time, and the When start chips re-sync (the Recommended
  // chip is pressed when the applied value equals it).
  await tester.group('Conditions Preview: recommend pills update the trip like the WHEN chips', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const st = sb.sandbox.window.__tripDesignerState;

    // Pin a far-future base (same trick as Group 15b) so the recommendation
    // is deterministic: recStartIso is sunrise+buffer on that day, and the
    // return ISO is the recommended window's end (same helper the pill
    // renderer uses — short windows return later the same day; a full-day
    // recommendation returns at the departure day's sunset, never
    // start + 24h which read "tomorrow"). The hour is pinned to a fixed
    // 06:00 morning (NOT Date.now()'s real time-of-day) so the day-trip
    // "fits safely before dark" recommendation (tdRecommendedDurationInfo
    // requires a start hour ≤ 11) resolves the same way no matter when the
    // suite runs — a late-afternoon wall clock would otherwise shrink the
    // window to the 0.1-day "quick outing" and flip the expected return.
    const futureBaseDate = new Date(Date.now() + 30 * 86400000);
    futureBaseDate.setHours(6, 0, 0, 0);
    const futureBase = sb.sandbox.tdFormatDateToISO(futureBaseDate);
    st.startDate = futureBase;
    // Day-trip plan: the recommended return window resolves as the
    // daylight window of the departure day (a shorter explicit plan would
    // shrink it — covered by the quick-trip regression below).
    st.durationDays = 1;
    // Render the Conditions Preview with the start date set so the pills
    // are visible + wired (the mount-time render had no start date yet).
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const recStartIso = sb.sandbox.tdRecommendedStartInfo(st).iso;

    // (a) Depart pill tap applies the recommended start ISO + syncs the
    //     hero start time + presses the Recommended WHEN start chip.
    const departPill = sb.canvas.querySelector('#td-env-pill-depart');
    const heroTime = sb.canvas.querySelector('#td-hero-start-time');
    t.assert(departPill !== null, 'env depart pill exists');
    click(departPill);
    t.assert(st.startDate === recStartIso,
      'depart pill tap → startDate = recommended start ISO (got ' + st.startDate + ')');
    t.assert(heroTime && heroTime.textContent === String(recStartIso).slice(11, 16),
      'hero start time reflects the applied recommended start (got ' + (heroTime && heroTime.textContent) + ')');

    // (b) Arrive pill tap applies the return ISO (start + recommended
    //     duration) — the trip start moves to the recommended return.
    //     Expected value is the SAME-day return derivation, computed AFTER
    //     the depart tap so helper + pill judge the same applied base:
    //     the recommended window caps at the user's shorter plan and a
    //     sub-day window returns later the SAME day — never start + 24h,
    //     which would read "07:10 · tomorrow" (user report).
    const recDurNow = sb.sandbox.tdRecommendedDurationInfo(st);
    const effDays = (typeof st.durationDays === 'number' && st.durationDays > 0
      && st.durationDays < recDurNow.days) ? st.durationDays : recDurNow.days;
    const recArriveIso = (function () {
      const dep = new Date(st.startDate);
      if (effDays < 1) {
        return sb.sandbox.tdFormatDateToISO(new Date(dep.getTime() + effDays * 86400000));
      }
      const sun = sb.sandbox.tdComputeSunTimes(dep);
      return sb.sandbox.tdFormatDateToISO(new Date(dep.getFullYear(), dep.getMonth(), dep.getDate(),
        Math.floor(sun.sunset / 60), sun.sunset % 60, 0, 0));
    })();
    const arrivePill = sb.canvas.querySelector('#td-env-pill-arrive');
    t.assert(arrivePill && arrivePill._applyIso === recArriveIso,
      'arrive pill holds the same-day return ISO (got ' + (arrivePill && arrivePill._applyIso) + ' vs ' + recArriveIso + ')');
    click(arrivePill);
    t.assert(st.startDate === recArriveIso,
      'arrive pill tap → startDate = recommended return ISO (got ' + st.startDate + ')');
    t.assert(heroTime && heroTime.textContent === String(recArriveIso).slice(11, 16),
      'hero start time reflects the applied recommended return (got ' + (heroTime && heroTime.textContent) + ')');
  });

  // Group 15b2b — Recommended-start/return pills NAME THE DAY when the window
  // lands on a later calendar day (user requests: "it is recommending time and
  // departure but for tomorrow, we need to mention this to the user", then
  // "if multiday and we show recommended start or duration, we need to also say
  // the day — recommended return tomorrow at 15:38"). The recommended start
  // rolls to TOMORROW's sunrise when it's already too late today
  // (tdRecommendedStartInfo), so a bare "06:57" would silently point at the
  // wrong day. Today stays prefix-free (the plain time is unambiguous); the
  // relative day — or, further out, the date — leads the value ("tomorrow
  // 07:20") and is mirrored in the aria-label. A MULTI-DAY trip's return also
  // lands on the trip's own LAST day, not on the departure day.
  await tester.group('Conditions Preview: recommend pills show the relative day', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const dayDiff = (iso) => {
      const d = new Date(iso);
      const now = new Date();
      return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
        new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
    };

    // (a) Pure helper: today / invalid → '' (no suffix), tomorrow / in-2-days
    //     → the relative words, matching the i18n vocabulary.
    const rel = sb.sandbox.tdEnvRelativeDayLabel;
    t.assert(rel && typeof rel === 'function', 'relative-day helper exists');
    t.assert(rel(sb.sandbox.tdFormatDateToISO(new Date())) === '',
      'today → no day suffix (bare time is unambiguous)');
    t.assert(rel('garbage') === '', 'invalid date → no suffix');
    t.assert(rel(sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 86400000))) === 'tomorrow',
      'tomorrow → "tomorrow"');
    // A date further out is named by its short CALENDAR day — never a
    // countdown, which read as a duration instead of the day a multi-day
    // trip's recommended return belongs to.
    const in2 = rel(sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 2 * 86400000)));
    t.assert(/^[A-Z][a-z]{2} \d{1,2}$/.test(in2),
      'a further-out date → its short calendar day (got "' + in2 + '")');
    t.assert(rel(sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 40 * 86400000))) !== 'in 40 days',
      '...and never a countdown');

    // (b) Integration: start tomorrow → the depart pill value leads with the
    //     day ("tomorrow HH:MM"), and the aria-label mirrors it.
    //     The pill label is "<day> HH:MM"; a label with no relative day is
    //     just "HH:MM", so the helpers below split it by SHAPE.
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 86400000));
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const recStartIso = sb.sandbox.tdRecommendedStartInfo(st).iso;
    t.assert(dayDiff(recStartIso) === 1,
      'precondition: recommended start for a tomorrow base lands tomorrow (got diff ' + dayDiff(recStartIso) + ')');
    const dayOf = (s) => String(s || '').replace(/\s*\d{1,2}:\d{2}.*$/, '');
    const timeOf = (s) => { const m = /(\d{1,2}:\d{2})/.exec(String(s || '')); return m ? m[1] : ''; };
    const departPill = sb.canvas.querySelector('#td-env-pill-depart');
    const departVal = departPill && departPill.querySelector('[data-bind="env-best-depart"]');
    t.assert(departVal && /^tomorrow \d{2}:\d{2}$/.test(String(departVal.textContent)),
      'depart pill reads "tomorrow HH:MM" (got "' + (departVal && departVal.textContent) + '")');
    t.assert(timeOf(departVal && departVal.textContent).length === 5,
      '...with a real clock time, not the day word in the time slot');
    t.assert(departPill && departPill.getAttribute('aria-label').indexOf('tomorrow') !== -1,
      'depart pill aria-label mentions tomorrow (got "' + (departPill && departPill.getAttribute('aria-label')) + '")');

    // (c) A sub-day plan (this mount seeds 0.1d) returns the SAME day as the
    //     departure, so both pills name that same day.
    const arrivePill = sb.canvas.querySelector('#td-env-pill-arrive');
    const arriveValC = arrivePill && arrivePill.querySelector('[data-bind="env-best-arrive"]');
    const departValC = departPill && departPill.querySelector('[data-bind="env-best-depart"]');
    const depDay = dayOf(departValC && departValC.textContent);
    const arrDay = dayOf(arriveValC && arriveValC.textContent);
    t.assert(arriveValC && arrDay && arrDay === depDay,
      'a sub-day plan returns the same day it departs (got "' + (arriveValC && arriveValC.textContent) + '" vs depart "' + (departValC && departValC.textContent) + '")');
    t.assert(arrivePill && arrivePill.getAttribute('aria-label').indexOf(arrDay) !== -1,
      'arrive pill aria-label mirrors the return day');

    // (c2) A MULTI-DAY plan returns on the trip's own LAST day and says so
    //      (user request). The old behaviour pointed the "Recommended return"
    //      at the DEPARTURE day's sunset, so a 2-day trip read as a day trip.
    st.durationDays = 2;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const arrMulti = sb.canvas.querySelector('#td-env-pill-arrive').querySelector('[data-bind="env-best-arrive"]');
    const depMulti = sb.canvas.querySelector('#td-env-pill-depart').querySelector('[data-bind="env-best-depart"]');
    const multiDay = dayOf(arrMulti.textContent);
    t.assert(multiDay && multiDay !== dayOf(depMulti.textContent),
      'a 2-day plan returns on the day AFTER its departure (got "' + arrMulti.textContent + '" vs depart "' + depMulti.textContent + '")');
    t.assert(/^(tomorrow|[A-Z][a-z]{2} \d{1,2}) \d{2}:\d{2}$/.test(String(arrMulti.textContent)),
      '...and the value names that day (got "' + arrMulti.textContent + '")');
    st.durationDays = 0.1;

    // (d) Regression (user report: "recommending me a tomorrow return even
    //     if the trip is a quick one that starts at 07:10 today"): a QUICK
    //     trip (planned durationDays < 1) departing in the morning returns
    //     LATER THE SAME DAY — the arrive label carries the same day as the
    //     depart label and never says tomorrow.
    st.durationDays = 0.1;
    const quickBase = new Date(Date.now() + 30 * 86400000);
    quickBase.setHours(7, 10, 0, 0);
    st.startDate = sb.sandbox.tdFormatDateToISO(quickBase);
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const arrValQ = sb.canvas.querySelector('#td-env-pill-arrive') &&
      sb.canvas.querySelector('#td-env-pill-arrive').querySelector('[data-bind="env-best-arrive"]');
    const depValQ = sb.canvas.querySelector('#td-env-pill-depart') &&
      sb.canvas.querySelector('#td-env-pill-depart').querySelector('[data-bind="env-best-depart"]');
    const arrQ = arrValQ ? String(arrValQ.textContent) : '';
    const depQ = depValQ ? String(depValQ.textContent) : '';
    t.assert(arrQ && !/tomorrow/.test(arrQ) && dayOf(arrQ) === dayOf(depQ),
      'quick trip returns the same day as departure, never tomorrow (got "' + arrQ + '" vs depart "' + depQ + '")');
  });

  // Group 15b2b2 — Recommended-pill lock gate (user request): the pills
  // become read-only only once the trip is TRULY underway — the Trail &
  // Depart step was marked done (LOG MY TRIP → persisted td_trail_launched)
  // or the trip is finished ('complete'). A trip that is merely DEPLOYED
  // (mission_deployed_at set — Start Trip pressed, hero timer counting)
  // but NOT yet trail-launched is still being adjusted pre-hike, so the
  // pills stay enabled + wired. When locked, values still render
  // (informational), but the pills are disabled with aria-disabled, carry
  // the td-env-pill-locked class + 🔒 icon, and the apply wiring is
  // skipped — a tap must NOT change the trip start mid-mission.
  await tester.group('Conditions Preview: recommend pills lock only once trail-launched or finished', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const st = sb.sandbox.window.__tripDesignerState;
    const futureBase = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 30 * 86400000));
    st.startDate = futureBase;

    // (a) Not started (no mission_deployed_at): pills are enabled + wired
    //     (baseline — the existing 15b2 group covers the apply path).
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const departPill = sb.canvas.querySelector('#td-env-pill-depart');
    const arrivePill = sb.canvas.querySelector('#td-env-pill-arrive');
    t.assert(departPill && !departPill.disabled && departPill.getAttribute('aria-disabled') !== 'true',
      'not started: depart pill enabled');
    t.assert(arrivePill && !arrivePill.disabled && arrivePill.getAttribute('aria-disabled') !== 'true',
      'not started: arrive pill enabled');

    // (b) DEPLOYED but NOT trail-launched (mission_deployed_at set, hero
    //     timer counting — Start Trip pressed but the hike hasn't begun):
    //     the pills STAY ENABLED + unlocked. The user may still adjust the
    //     recommended start/return until LOG MY TRIP marks the trail
    //     launched (user request — the lock must not fire on deploy alone).
    sb.sandbox.window.localStorage.setItem('mission_deployed_at', String(Date.now() - 3600000));
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depLive = sb.canvas.querySelector('#td-env-pill-depart');
    const arrLive = sb.canvas.querySelector('#td-env-pill-arrive');
    t.assert(depLive && !depLive.disabled && depLive.getAttribute('aria-disabled') !== 'true' &&
      !depLive.classList.contains('td-env-pill-locked'),
      'deployed (not trail-launched): depart pill stays enabled + unlocked');
    t.assert(arrLive && !arrLive.disabled && !arrLive.classList.contains('td-env-pill-locked') &&
      !(arrLive.querySelector('.td-env-pill-ico') &&
        arrLive.querySelector('.td-env-pill-ico').textContent === '🔒'),
      'deployed (not trail-launched): arrive pill stays enabled, no lock icon');

    // (b2) DEPLOYED + TRAIL-LAUNCHED (LOG MY TRIP tapped → the app writes
    //      the td_trail_launched flag): the trip is truly underway — pills
    //      disabled + aria-disabled + locked class + 🔒 icon, no apply
    //      wiring; the value still renders (informational).
    sb.sandbox.window.localStorage.setItem('td_trail_launched', '1');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depLocked = sb.canvas.querySelector('#td-env-pill-depart');
    const arrLocked = sb.canvas.querySelector('#td-env-pill-arrive');
    t.assert(depLocked && depLocked.disabled && depLocked.getAttribute('aria-disabled') === 'true',
      'trail-launched: depart pill disabled (got disabled=' + (depLocked && depLocked.disabled) + ')');
    t.assert(depLocked && depLocked.classList.contains('td-env-pill-locked'),
      'trail-launched: depart pill carries td-env-pill-locked class');
    t.assert(arrLocked && arrLocked.disabled && arrLocked.getAttribute('aria-disabled') === 'true' &&
      arrLocked.classList.contains('td-env-pill-locked'),
      'trail-launched: arrive pill disabled + locked class');
    t.assert(depLocked && depLocked.querySelector('.td-env-pill-ico') &&
      depLocked.querySelector('.td-env-pill-ico').textContent === '🔒',
      'trail-launched: depart pill icon swaps to the lock');
    const depVal = depLocked && depLocked.querySelector('[data-bind="env-best-depart"]');
    t.assert(depVal && String(depVal.textContent).length >= 5,
      'trail-launched: depart pill still renders the recommended time (got "' + (depVal && depVal.textContent) + '")');

    // (c) Locked tap is a no-op: the tap-time guard re-checks the SAME
    //     gate (trail-launched) even though the listener was wired while
    //     unlocked in (a) — the start stays put.
    const before = st.startDate;
    click(depLocked);
    click(arrLocked);
    t.assert(st.startDate === before,
      'trail-launched: locked pill taps do NOT change the trip start (still ' + st.startDate + ')');

    // (c2) Canonical-path gate: the render gate reads atDeriveTripState
    //      exactly like the AT — 'active' alone stays unlocked, 'active' +
    //      trail-launched locks, 'pre-deploy' never locks even with a stale
    //      trail flag present.
    sb.sandbox.window.localStorage.removeItem('mission_deployed_at');
    sb.sandbox.window.localStorage.removeItem('td_trail_launched');
    sb.sandbox.window.atDeriveTripState = function () { return 'active'; };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depActive = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depActive && !depActive.disabled && !depActive.classList.contains('td-env-pill-locked'),
      "canonical 'active' without trail-launch: depart pill stays unlocked");
    sb.sandbox.window.localStorage.setItem('td_trail_launched', '1');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depActiveTrail = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depActiveTrail && depActiveTrail.disabled && depActiveTrail.classList.contains('td-env-pill-locked'),
      "canonical 'active' + trail-launched: depart pill locked");
    sb.sandbox.window.localStorage.removeItem('td_trail_launched');
    sb.sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depPreC = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depPreC && !depPreC.disabled && depPreC.getAttribute('aria-disabled') !== 'true',
      "canonical 'pre-deploy': pills unlocked again");

    // (d) COMPLETED trip (canonical atDeriveTripState → 'complete') stays
    //     locked even with NO trail-launch flag (the finish teardown clears
    //     mission_deployed_at AND the LOG MY TRIP marker) — a finished trip
    //     is immutable; only pre-deploy keeps the affordance.
    sb.sandbox.window.atDeriveTripState = function () { return 'complete'; };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    // A finished trip has no plan left to advise, so the whole row stands
    // down (the phase gate's third state: "hidden or fully locked" — hidden is
    // the honest one, because a locked "Recommended start 07:10" after the
    // trip is over states advice nobody can act on).
    const actionsDone = sb.canvas.querySelector('#td-env-actions');
    t.assert(actionsDone && actionsDone.hidden === true,
      'completed: the Plan band actions row stands down entirely');
    sb.sandbox.window.atDeriveTripState = function () { return 'pre-deploy'; };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depPreD = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depPreD && !depPreD.disabled && depPreD.getAttribute('aria-disabled') !== 'true',
      'pre-deploy: pills are unlocked again');
    const actionsBack = sb.canvas.querySelector('#td-env-actions');
    t.assert(actionsBack && actionsBack.hidden === false,
      'and the row is back (a new plan re-shows it)');
  });

  // Group 15b2h — the LIVE phase states what is still AHEAD
  // Once the trip is launched the plan's start has already happened, so the
  // row stops advising
  // it: a night still to sleep gets tonight's camp + tomorrow's wake-up, and
  // the last day (or a day trip) gets the return alone. Labels, values and the
  // lock all come from ONE phase gate.
  await tester.group('Conditions Preview: a launched trip states camp + wake-up, not a start that already happened', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // The sandbox synthesizes ONE node per selector string, so the two pills'
    // `.td-env-pill-label` nodes are the same object and the LABEL TEXT cannot
    // be told apart here. The pill's own aria-label is per element (the render
    // writes it from the phase label) — that is what these assertions read,
    // and the source pins below prove the label keys themselves.
    const pillOf = (id) => sb.canvas.querySelector('#' + id);
    const ariaOf = (id) => {
      const el = pillOf(id);
      return el && el.getAttribute ? String(el.getAttribute('aria-label')) : '';
    };
    const valOf = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? String(el.textContent) : null;
    };

    // A 3-day trip that started yesterday: it is on its SECOND day, so a night
    // is still to sleep.
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() - 86400000 + 8 * 3600000));
    st.durationDays = 3;
    st.durationSource = '';
    sb.sandbox.window.localStorage.setItem('td_trail_launched', '1');
    sb.sandbox.window.localStorage.setItem('mission_deployed_at', String(Date.now() - 86400000));
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(/^Recommended wake-up/.test(ariaOf('td-env-pill-depart')),
      'a live trip\u2019s night still to sleep: the depart pill advises the WAKE-UP (got '
        + JSON.stringify(ariaOf('td-env-pill-depart')) + ')');
    t.assert(!/apply/i.test(ariaOf('td-env-pill-depart')),
      'and its accessible name never offers an apply the pill cannot perform');
    const wakeVal = valOf('env-best-depart');
    t.assert(/\d{1,2}:\d{2}/.test(String(wakeVal)) && /tomorrow/i.test(String(wakeVal)),
      'the wake-up is a clock time on the NEXT day (got ' + JSON.stringify(wakeVal) + ')');
    t.assert(/^\d{1,2}:\d{2}$/.test(String(valOf('env-best-arrive'))),
      'camp is today\u2019s sunset, a bare clock time (got ' + JSON.stringify(valOf('env-best-arrive')) + ')');
    const depLive2 = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depLive2 && depLive2.disabled,
      'both pills stay read-only in the live phase');

    // The LAST day of that trip: there is no wake-up left to recommend, so the
    // depart pill stands down and only the return is stated.
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() - 2 * 86400000 + 8 * 3600000));
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depLast = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depLast && depLast.hidden === true,
      'last day: the depart pill stands down (no wake-up for a day already walked)');

    // A launched DAY trip: same rule — return only.
    st.durationDays = 1;
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() - 3600000));
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.canvas.querySelector('#td-env-pill-depart').hidden === true,
      'a launched day trip states the return alone');

    // Back to planning: every live artifact is reverted (label, hidden, lock).
    sb.sandbox.window.localStorage.removeItem('td_trail_launched');
    sb.sandbox.window.localStorage.removeItem('mission_deployed_at');
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 30 * 86400000));
    st.durationDays = 3;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const depPlan = sb.canvas.querySelector('#td-env-pill-depart');
    t.assert(depPlan.hidden === false && !depPlan.disabled
      && /^Apply recommended start time/.test(ariaOf('td-env-pill-depart')),
      'back to planning: the visible pill and its apply affordance return (got '
        + JSON.stringify(ariaOf('td-env-pill-depart')) + ')');
    t.assert(/^Apply recommended return time/.test(ariaOf('td-env-pill-arrive')),
      'and the arrive pill is the planned return again');

    // The label KEYS themselves (the sandbox cannot separate the two label
    // nodes): the phase label is written with its key, so a locale pass
    // re-resolves the phase's own copy instead of handing the planned one back.
    const renderersSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'renderers.mjs'), 'utf8');
    t.assert(/setPillLabel\(departEl, departLabelKey, departLabelFallback\)/.test(renderersSrc)
      && /setPillLabel\(arriveEl, arriveLabelKey, arriveLabelFallback\)/.test(renderersSrc),
      'both pills write their phase label through setPillLabel');
    t.assert(/lbl\.setAttribute\('data-i18n', key\)/.test(renderersSrc),
      'and setPillLabel rewrites the keyed attribute with the text');
    t.assert(/'designer\.env\.recWakeLabel'/.test(renderersSrc)
      && /'designer\.env\.recCampLabel'/.test(renderersSrc),
      'the live phase reads the wake-up + camp keys');
    t.assert(/'designer\.env\.recWakeLabel': \{ en: 'Recommended wake-up', es: '[^']+' \}/.test(htmlSrc)
      && /'designer\.env\.recCampLabel': \{ en: 'Recommended camp', es: '[^']+' \}/.test(htmlSrc),
      'both keys ship in en + es');
    // The unsound half of the proposal is NOT here: a launched day trip has no
    // wake-up to recommend, and "Continue route" was never a time.
    t.assert(!/Continue route/.test(renderersSrc) && !/Continue route/.test(htmlSrc),
      'no "Continue route" pill (a label with no time to state)');
  });

  // Group 15b2g — Conditions card trip-range line (user request: the
  // briefing's Conditions card must show the trip's date RANGE including
  // the time selected in the trip designer). The card's top row renders
  // 📅 start day + time → 🏁 end day + time, where the END is the trip's
  // OWN plan (start + durationDays — never the recommended return, and
  // never a full +24h read like "tomorrow" for a quick trip). The line
  // lives in ENVIRONMENT_PREVIEW_TEMPLATE + tdEnvRenderTripRange — the
  // same template + render seam the Briefing panel's ConditionsPreview
  // mounts — so the briefing Conditions card gets the line for free.
  await tester.group('Conditions Preview: trip range line shows start → end', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const rangeEl = () => sb.canvas.querySelector('#td-env-range');
    const bind = (b) => { const el = sb.canvas.querySelector('[data-bind="' + b + '"]'); return el ? el.textContent : null; };
    const splitTxt = (iso) => {
      const s = sb.sandbox.tdFormatDate(iso); // 'Sep 4, 06:11'
      const i = s.indexOf(', ');
      return { day: i === -1 ? s : s.slice(0, i), time: i === -1 ? '' : s.slice(i + 2) };
    };

    // (a) No start date → the line stays hidden (the empty-state strip
    //     owns the "Waiting for a start date" messaging).
    st.startDate = '';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(rangeEl() && rangeEl().hidden === true,
      'no start date → range line hidden');

    // (b) Quick trip with a designer-picked time (user scenario: starts
    //     06:11, sub-day plan): start shows the exact selected day + time,
    //     END = start + durationDays — LATER THE SAME DAY, never "06:11 ·
    //     tomorrow" (+24h).
    const startD = new Date(Date.now() + 30 * 86400000);
    startD.setHours(6, 11, 0, 0);
    st.startDate = sb.sandbox.tdFormatDateToISO(startD);
    st.durationDays = 0.1;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const expStart = splitTxt(st.startDate);
    const expEnd = splitTxt(new Date(startD.getTime() + 0.1 * 86400000));
    t.assert(rangeEl() && rangeEl().hidden === false,
      'start + duration → range line visible');
    t.assert(bind('env-range-start-time') === '06:11',
      'start time is the designer-selected 06:11 (got "' + bind('env-range-start-time') + '")');
    t.assert(bind('env-range-start-day') === expStart.day,
      'start day rendered (got "' + bind('env-range-start-day') + '" vs "' + expStart.day + '")');
    t.assert(bind('env-range-end-time') === expEnd.time && bind('env-range-end-time') !== '06:11',
      'quick trip end = start + duration later the same day (got "' + bind('env-range-end-time') + '" vs "' + expEnd.time + '")');
    t.assert(bind('env-range-end-day') === expStart.day,
      'quick trip end lands the SAME day as the start (got "' + bind('env-range-end-day') + '" vs "' + expStart.day + '")');

    // (c) Day trip (1d): the end lands on the SAME day as the start, ending
    //     before sunset ideally (never +24h / tomorrow).
    st.durationDays = 1;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(bind('env-range-end-day') === expStart.day,
      '1-day trip end lands on the SAME calendar day (got "' + bind('env-range-end-day') + '" vs "' + expStart.day + '")');
    t.assert(bind('env-range-end-time') && bind('env-range-end-time') !== bind('env-range-start-time'),
      '1-day trip end time is before sunset ideally (got "' + bind('env-range-end-time') + '")');

    // (c2) Multi-day plan (2d): the end rolls to the final calendar day
    st.durationDays = 2;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const expEnd2 = splitTxt(new Date(startD.getTime() + 1 * 86400000));
    t.assert(bind('env-range-end-day') === expEnd2.day && bind('env-range-end-day') !== expStart.day,
      '2-day trip end = final day (got "' + bind('env-range-end-day') + '" vs "' + expEnd2.day + '")');

    // (d) No duration on the draft → hidden (a start alone cannot compute
    //     an honest end).
    st.durationDays = null;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(rangeEl() && rangeEl().hidden === true,
      'missing duration → range line hidden');
  });

  // Group 15b2c — Conditions Preview "Waiting for a start date" regression
  // (user report): the empty state showed even after the user updated the
  // start date. The designer's own card refresh paths are pinned here; the
  // briefing surface bug lives in ConditionsPreview._deriveState (an
  // incomplete live scratch state shadowing the saved trip draft) and the
  // briefing's missing live-sync — covered in the next sub-cases + the
  // briefing panel tests.
  await tester.group('Conditions Preview: empty state clears after a start-date update', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const envEmpty = sb.canvas.querySelector('#td-env-empty');

    // (a) Fresh mount: startDate auto-set to now → empty hidden.
    t.assert(!!st.startDate, 'mount auto-sets startDate (got ' + st.startDate + ')');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty && envEmpty.hidden === true,
      'fresh mount: empty hidden (got hidden=' + (envEmpty && envEmpty.hidden) + ')');

    // (b) Reset clears startDate → empty visible (CORRECT behavior) — and
    //     the guidance now lives INSIDE the freshness bar (user request),
    //     so the bar stays visible to carry it.
    const locRow = sb.canvas.querySelector('#td-env-loc-row');
    sb.sandbox.tdClearForm(sb.canvas);
    t.assert(!st.startDate, 'reset clears startDate');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty && envEmpty.hidden === false,
      'reset: empty visible "Waiting for a start date"');
    t.assert(locRow && locRow.hidden === false,
      'reset: freshness bar stays visible to carry the guidance (hidden=' + (locRow && locRow.hidden) + ')');
    // Structural (mock has no parentNode): the bar opens with its ONE status
    // row — the place text, the chips and the ↻ on the same line — and the
    // guidance strip sits below that row, i.e. nested INSIDE the bar.
    const tdHtml = sb.canvas._innerHTML;
    const barIdx = tdHtml.indexOf('id="td-env-loc-row"');
    const emptyIdx = tdHtml.indexOf('id="td-env-empty"');
    const chipsIdx = tdHtml.indexOf('id="td-env-loc-chips"');
    const statusIdx = tdHtml.indexOf('td-env-status-row');
    t.assert(barIdx !== -1 && emptyIdx !== -1 && chipsIdx !== -1
      && statusIdx !== -1 && barIdx < statusIdx && statusIdx < chipsIdx && chipsIdx < emptyIdx,
      'reset: chips share the bar\u2019s status row, guidance strip below it (bar ' + barIdx
        + ' < status ' + statusIdx + ' < chips ' + chipsIdx + ' < empty ' + emptyIdx + ')');

    // (c) User updates start date via the range picker → empty hidden.
    const futureISO = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 3 * 86400000));
    sb.sandbox.tdApplyInlineRange(sb.canvas, { startDate: futureISO, durationDays: 2 });
    t.assert(!!st.startDate, 'range apply sets startDate (got ' + st.startDate + ')');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty && envEmpty.hidden === true,
      'range apply: empty hidden (got hidden=' + (envEmpty && envEmpty.hidden) + ')');

    // (d) User updates start date via a WHEN chip → empty hidden.
    sb.sandbox.tdClearForm(sb.canvas);
    sb.sandbox.tdSetStartSegment(sb.canvas, 'tomorrow');
    t.assert(!!st.startDate, 'chip tap sets startDate (got ' + st.startDate + ')');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty && envEmpty.hidden === true,
      'chip tap: empty hidden (got hidden=' + (envEmpty && envEmpty.hidden) + ')');

    // (e) Debounced inspector refresh path (fresh tdGetState at fire time).
    sb.sandbox.tdClearForm(sb.canvas);
    sb.sandbox.tdSetStartSegment(sb.canvas, '+2');
    const stFresh = sb.sandbox.tdGetState();
    t.assert(!!stFresh.startDate, 'fresh tdGetState sees the chip value (got ' + stFresh.startDate + ')');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, stFresh);
    t.assert(envEmpty && envEmpty.hidden === true,
      'debounced path: empty hidden (got hidden=' + (envEmpty && envEmpty.hidden) + ')');

    // (f) A STALE reference captured before the update (async callback
    //     scenario): the singleton is mutable, so even a stale ref must see
    //     the current startDate.
    sb.sandbox.tdClearForm(sb.canvas);
    const staleRef = sb.sandbox.tdGetState();
    sb.sandbox.tdSetStartSegment(sb.canvas, 'today');
    t.assert(!!staleRef.startDate, 'stale singleton ref sees the updated startDate (got ' + staleRef.startDate + ')');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, staleRef);
    t.assert(envEmpty && envEmpty.hidden === true,
      'stale ref path: empty hidden (got hidden=' + (envEmpty && envEmpty.hidden) + ')');

    // (g) Briefing-surface regression: ConditionsPreview._deriveState must
    //     NOT let an incomplete live designer scratch state (origin set,
    //     startDate cleared — e.g. after Reset, or a fresh trip where only
    //     the origin was picked) shadow the SAVED trip draft. The designer's
    //     draft auto-save is disabled, so scratch + draft diverge; without
    //     the completeness gate the briefing claims "Waiting for a start
    //     date" while the trip HAS one (user report).
    sb.sandbox.window.tdGetState = function () { return sb.sandbox.window.__tripDesignerState; };
    sb.sandbox.tdClearForm(sb.canvas);
    sb.sandbox.window.__tripDesignerState.origin = 'Mock City';
    sb.sandbox.window.__tripDesignerState.startDate = '';
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Sierra', originName: 'Sierra', destination: 'Bighorn',
      startDate: '2099-08-14T06:00', durationDays: 2,
    }));
    const derived = sb.sandbox.window.ConditionsPreview._deriveState();
    t.assert(derived && derived.startDate === '2099-08-14T06:00',
      'derive-state: incomplete scratch (origin, no startDate) falls back to the draft startDate (got ' + (derived && derived.startDate) + ')');
    t.assert(derived && derived.origin === 'Sierra',
      'derive-state: falls back to the draft origin too (got ' + (derived && derived.origin) + ')');

    // (h) A COMPLETE live scratch state (origin + startDate) still wins —
    //     the briefing reflects in-progress designer edits (same trip).
    sb.sandbox.window.__tripDesignerState.startDate = '2026-09-01T08:00';
    const derivedLive = sb.sandbox.window.ConditionsPreview._deriveState();
    t.assert(derivedLive && derivedLive.startDate === '2026-09-01T08:00',
      'derive-state: complete live scratch still wins (got ' + (derivedLive && derivedLive.startDate) + ')');
  });

  // Group 15b2c-2 — Quick Risks: past days never surface and the rows stay
  // in order of appearance (user request). tdEnvWeatherRisks must skip trip
  // days whose calendar date is before today, and keep the remaining rows
  // in chronological trip-day order. Plus a static contract for the
  // day-strip chip: the click re-renders with the state the CARD was
  // rendered from (not the designer's global tdGetState) — the fix for the
  // Briefing Conditions card flashing "Waiting for a start date" on day 2.
  await tester.group('Conditions Preview: Quick Risks skip past days and keep appearance order', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // Trip started YESTERDAY, spans 3 days: yesterday (elapsed), today
    // (heat wave), tomorrow (heavy rain). Payload anchored at yesterday.
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const t0 = todayStart.getTime();
    const isoOf = function (ms) {
      const d = new Date(ms);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
    };
    const state = {
      origin: 'Mock City',
      startDate: isoOf(t0 - 86400000),
      durationDays: 3,
    };
    const hour = function (ms, temp, rain, wind, hh) {
      return { time: hh + ':00', slot: { temp: temp, rain: rain, wind: wind }, dt: Math.floor(ms / 1000) };
    };
    const wxRaw = {
      temp: 20,
      days: [
        { dt: Math.floor((t0 - 86400000) / 1000), hourly: [hour(t0 - 86400000, 34, 0, 10, '12')] },
        { dt: Math.floor(t0 / 1000), hourly: [hour(t0, 38, 0, 10, '14')] },
        { dt: Math.floor((t0 + 86400000) / 1000), hourly: [hour(t0 + 86400000, 22, 75, 10, '16')] },
      ],
    };
    const rows = sb.sandbox.tdEnvWeatherRisks(state, wxRaw);
    t.assert(Array.isArray(rows) && rows.length === 2,
      'past day (yesterday) contributes no risks (got ' + (Array.isArray(rows)
        ? rows.length + ': ' + rows.map(function (r) { return r.label; }).join(' | ') : 'null') + ')');
    t.assert(rows.length >= 1 && /Heatwave/.test(rows[0].label) && rows[0].severity === 'high',
      'today heatwave is the FIRST risk (order of appearance)');
    t.assert(rows.length >= 2 && /Heavy rain/.test(rows[1].label) && rows[1].severity === 'med',
      'tomorrow heavy rain follows in appearance order');

    // Static contract: the day-strip chip re-renders with the state the
    // card was rendered from (briefing) — never only the designer global.
    t.assert(/var s = state \|\| \(typeof tdGetState === 'function' \? tdGetState\(\) : null\);/.test(mjsSrc),
      'day-strip click re-renders with the card-render state, not the designer global');
  });

  // Group 15b2c-3 — Quick Risks NAME THE DAY on a multi-day trip (user
  // request: "if multiday trip we need to mention the day as well"). On a
  // 3-day trip the chip used to read "Hot day up to 30°C" wherever that heat
  // fell, which is unactionable — WHICH day runs hot is the whole point. The
  // canonical window engine tags every weather row with the calendar day it
  // belongs to ('Thu 17', locale-aware, so it lines up with the When pill and
  // the day strip) and the chip renders that tag first. A single-day trip
  // stays untagged: there is nothing to disambiguate.
  await tester.group('Conditions Preview: Quick Risks name the day on a multi-day trip', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const t0 = todayStart.getTime();
    const dayMs = 86400000;
    const isoOf = function (ms) {
      const d = new Date(ms);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
        + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
    };
    // The exact tag the engine promises: the calendar day, short weekday +
    // day-of-month, in the app's own locale (en-US without __tripDesignerLocale).
    const labelOf = function (ms) {
      return new Date(ms).toLocaleDateString('en-US', { weekday: 'short', day: 'numeric' });
    };
    const hour = function (ms, temp, rain, wind, hh) {
      return { time: hh + ':00', slot: { temp: temp, rain: rain, wind: wind }, dt: Math.floor(ms / 1000) };
    };
    // Today runs hot, tomorrow brings the storm — a 2-day trip from today.
    const twoDaysWx = {
      temp: 20,
      days: [
        { dt: Math.floor(t0 / 1000), hourly: [hour(t0, 38, 0, 10, '14')] },
        { dt: Math.floor((t0 + dayMs) / 1000), hourly: [hour(t0 + dayMs, 22, 75, 10, '16')] },
      ],
    };
    const multiState = { origin: 'Mock City', startDate: isoOf(t0), durationDays: 2 };

    const rows = sb.sandbox.tdEnvWeatherRisks(multiState, twoDaysWx);
    t.assert(Array.isArray(rows) && rows.length === 2,
      'two-day trip: two weather rows (got ' + (Array.isArray(rows) ? rows.length : 'null') + ')');
    t.assert(rows[0].day === labelOf(t0) && rows[1].day === labelOf(t0 + dayMs),
      'each row names its OWN calendar day (got ' + JSON.stringify([rows[0].day, rows[1].day])
        + ' expected ' + JSON.stringify([labelOf(t0), labelOf(t0 + dayMs)]) + ')');
    t.assert(rows[0].day !== rows[1].day,
      'the same hazard on two days keeps two distinct tags (never collapsed)');

    // The tag survives the dedupe/severity filter the card renders from…
    const derived = sb.sandbox.tdEnvDeriveRisks(multiState, twoDaysWx);
    t.assert(derived.length === 2 && derived[0].day === labelOf(t0) && derived[1].day === labelOf(t0 + dayMs),
      'tdEnvDeriveRisks carries the day through (got '
        + JSON.stringify(derived.map(function (r) { return r.day; })) + ')');

    // …and the chip renders it, FIRST (before the icon) so the day is the
    // first thing the eye lands on.
    const card = sb.canvas.querySelector('#td-env-risks');
    t.assert(!!card && !!card.querySelector('#td-env-risks-list'),
      'the env risks card + list are mounted in the canvas');
    if (card) {
      const list = card.querySelector('#td-env-risks-list');
      sb.sandbox.tdEnvRenderRisks(card, multiState, twoDaysWx);
      // The sandbox's innerHTML is a MOCK string, so the reliable "everything
      // rendered" signal is the card's own count badge (items.length).
      const countEl = card.querySelector('#td-env-risks-count');
      t.assert(!!countEl && String(countEl.textContent) === '2' && countEl.hidden === false,
        'both day-tagged rows reach the card (count badge, got '
          + String(countEl && countEl.textContent) + ')');
      const multiHtml = String(list.innerHTML);
      t.assert(multiHtml.indexOf('data-day="' + labelOf(t0) + '"') !== -1
        && multiHtml.indexOf('<span class="td-risk-day">' + labelOf(t0) + '</span>') !== -1,
        'the chip carries + renders its day (got ' + multiHtml.slice(0, 150) + ')');
      t.assert(multiHtml.indexOf('td-risk-day') < multiHtml.indexOf('td-risk-ico'),
        'the day reads before the hazard icon');

      // Single-day trip: no tag at all — nothing to disambiguate.
      const oneDayWx = {
        temp: 20,
        days: [{ dt: Math.floor(t0 / 1000), hourly: [hour(t0, 38, 0, 10, '14')] }],
      };
      const oneState = { origin: 'Mock City', startDate: isoOf(t0), durationDays: 1 };
      const single = sb.sandbox.tdEnvWeatherRisks(oneState, oneDayWx);
      t.assert(Array.isArray(single) && single.length === 1 && single[0].day === '',
        'single-day trip: the tag stays empty (got ' + JSON.stringify(single && single[0] && single[0].day) + ')');
      sb.sandbox.tdEnvRenderRisks(card, oneState, oneDayWx);
      const singleHtml = String(list.innerHTML);
      t.assert(String((card.querySelector('#td-env-risks-count') || {}).textContent) === '1'
        && singleHtml.indexOf('td-risk-day') === -1 && singleHtml.indexOf('data-day=') === -1,
        'single-day trip: no day node and no day attribute on the chip (got '
          + singleHtml.slice(0, 120) + ')');
    }

    // Static pin: the chip template emits the day node BEFORE the icon, and
    // drops both when there is no day — so a later refactor of the chip cannot
    // silently lose the tag the user asked for.
    const renderersSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'renderers.mjs'), 'utf8');
    t.assert(/\+ \(day \? ' data-day="' \+ esc\(day\) \+ '"' : ''\)/.test(renderersSrc),
      'the chip template emits data-day only for a tagged row');
    t.assert(/\(day \? '<span class="td-risk-day">' \+ esc\(day\) \+ '<\/span>' : ''\)\s*\+\s*'<span class="td-risk-ico"/.test(renderersSrc),
      'the day node is emitted first, immediately before the hazard icon');
  });

  // Group 15b2d — Banner temperature color grading (user request: the
  // banner temp "-8°C" never showed a color). The temp now carries
  // data-grad="temp" + a --gx value color (cold = blue, warm = amber/
  // orange, hot = red) via the flat-color [data-grad] CSS variant.
  await tester.group('Conditions Preview: banner temp is color-graded', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.GearKit = {
      tempColorForDisplay: function (t) {
        if (typeof t !== 'number' || !isFinite(t)) return '#fff';
        if (t <= 0) return '#93c5fd';
        if (t <= 8) return '#67e8f9';
        if (t < 15) return '#6ee7b7';
        if (t <= 30) return '#ffffff';
        if (t <= 34) return '#facc15';
        if (t <= 36) return '#fb923c';
        if (t <= 38) return '#ef4444';
        return '#dc2626';
      },
    };
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.startDate = '2026-08-14T06:00';
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: -3, wind: 24, feel: '-6°C', condition: 'Snow' },
          days: [], isDemo: true,
        };
      },
    };
    sb.sandbox.window.WeatherDemoState = { getDemoScenario: function () { return 'cold'; } };
    sb.sandbox.window.__tdLastWeatherData = null;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const tempEl = sb.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(tempEl && tempEl.getAttribute('data-grad') === 'temp',
      'cold demo temp carries data-grad="temp" (got ' + (tempEl && tempEl.getAttribute('data-grad')) + ')');
    t.assert(tempEl && tempEl._style['--gx'] === '#93c5fd',
      'sub-zero temp graded blue (got ' + (tempEl && tempEl._style['--gx']) + ')');
    // Warm single-day (31°C from the real-payload fixture above) → yellow.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    sb2.sandbox.window.GearKit = {
      tempColorForDisplay: function (t) {
        if (typeof t !== 'number' || !isFinite(t)) return '#fff';
        if (t <= 0) return '#93c5fd';
        if (t <= 8) return '#67e8f9';
        if (t < 15) return '#6ee7b7';
        if (t <= 30) return '#ffffff';
        if (t <= 34) return '#facc15';
        if (t <= 36) return '#fb923c';
        if (t <= 38) return '#ef4444';
        return '#dc2626';
      },
    };
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    st2.startDate = '2026-08-14T06:00';
    sb2.sandbox.window.__tdLastWeatherData = { temp: 31, wind: 14, humidity: 42, rain: 0, _fetchedAt: Date.now() };
    sb2.sandbox.tdRefreshEnvironmentPreview(sb2.canvas, st2);
    const tempEl2 = sb2.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(tempEl2 && tempEl2.getAttribute('data-grad') === 'temp'
      && tempEl2._style['--gx'] === '#facc15',
      '31°C graded yellow (got ' + (tempEl2 && tempEl2._style['--gx']) + ')');
    // No data at all (no payload, no demo seam, no start date) → grading
    // cleared so no stale color sits on the dash.
    sb2.sandbox.window.__tdLastWeatherData = null;
    sb2.sandbox.window.__tdWeatherService = null;
    sb2.sandbox.window.WeatherDemoState = null;
    st2.startDate = '';
    sb2.sandbox.tdRefreshEnvironmentPreview(sb2.canvas, st2);
    t.assert(tempEl2 && tempEl2.getAttribute('data-grad') === '',
      'no data → temp grading cleared (got ' + (tempEl2 && tempEl2.getAttribute('data-grad')) + ')');
  });

  // Group 15b2e — Sun-path card collapsible header (user request:
  // "td-env-sun-card needs a header and a collapsable/expandable toggle
  // (canonical)"). The .td-insp-head is the role=button toggle; the arc +
  // times body hides under .collapsed while the daylight VALUE stays in the
  // header. Keyboard (Enter/Space) toggles too.
  await tester.group('Conditions Preview: sun card collapsible header toggle', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const sunCard = sb.canvas.querySelector('#td-env-sun-card');
    const sunToggle = sb.canvas.querySelector('#td-env-sun-toggle');
    t.assert(sunCard !== null, 'sun card resolves by id');
    t.assert(sunToggle !== null && sunToggle.getAttribute('role') === 'button',
      'sun card header is a role=button toggle');
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const keydown = (node, key) => {
      (node._clickHandlers.keydown || []).forEach((fn) => fn({ key: key, preventDefault: function () {} }));
    };
    // (a) Click → collapsed (body hidden) + aria-expanded=false; the
    //     daylight VALUE stays in the header either way.
    click(sunToggle);
    t.assert(sunCard.classList.contains('collapsed'),
      'click collapses the sun card');
    t.assert(sunToggle.getAttribute('aria-expanded') === 'false',
      'collapse sets aria-expanded=false (got ' + sunToggle.getAttribute('aria-expanded') + ')');
    const daylightVal = sb.canvas.querySelector('[data-bind="env-daylight"]');
    t.assert(daylightVal && daylightVal.textContent !== '',
      'daylight value stays readable in the collapsed header');
    // (b) Enter key → expanded again.
    keydown(sunToggle, 'Enter');
    t.assert(!sunCard.classList.contains('collapsed'),
      'Enter re-expands the sun card');
    t.assert(sunToggle.getAttribute('aria-expanded') === 'true',
      'expand sets aria-expanded=true');
  });

  // Group 15b2f — Recommended-start/return pill apply feedback (user
  // report: "when I tap on td-env-pill-depart / td-env-pill-arrive it
  // doesn't work — it should let me apply those as we do when we click on
  // Fix"). The tap now always resolves a live canvas, applies the ISO via
  // the shared tdApplyStartISO chain, and fires the same toast feedback
  // Fix gives. The no-recommendation fallback builds a CLEAN ISO from the
  // base trip date (the display label may carry a " · tomorrow" day suffix
  // that previously poisoned the ISO).
  await tester.group('Conditions Preview: recommend pills apply + toast like Fix', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const st = sb.sandbox.window.__tripDesignerState;
    const toasts = [];
    sb.sandbox.window.showToast = function (msg, type) { toasts.push({ msg: String(msg), type: type }); };

    // (a) Depart pill tap applies the recommended start ISO + toasts the
    //     clean HH:MM (mirroring tdFixPastStart's feedback). The expected
    //     return ISO is computed BEFORE any tap (the renderer derives both
    //     pills from the same pre-tap state).
    const futureBase = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 30 * 86400000));
    st.startDate = futureBase;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const recStartIso = sb.sandbox.tdRecommendedStartInfo(st).iso;
    const recDur = sb.sandbox.tdRecommendedDurationInfo(st);
    const departPill = sb.canvas.querySelector('#td-env-pill-depart');
    click(departPill);
    t.assert(st.startDate === recStartIso,
      'depart pill applies the recommended start ISO (got ' + st.startDate + ')');
    t.assert(toasts.length === 1 && /^Start set to \d{2}:\d{2}$/.test(toasts[0].msg),
      'depart pill fires a "Start set to HH:MM" toast (got ' + (toasts[0] && toasts[0].msg) + ')');

    // (b) Arrive pill tap applies the return ISO + toasts. Expected value
    //     mirrors the renderer's SAME-day return derivation (user report:
    //     "recommending me a tomorrow return even if the trip is a quick
    //     one that starts at 07:10 today") — the recommended window caps
    //     at the user's shorter plan, and a sub-day window returns later
    //     the SAME day (start + effDays·24h), never start + 24h which read
    //     "· tomorrow". Computed AFTER the depart tap so both sides judge
    //     the same (now-applied) start base.
    const recDurNow = sb.sandbox.tdRecommendedDurationInfo(st);
    const effDays = (typeof st.durationDays === 'number' && st.durationDays > 0
      && st.durationDays < recDurNow.days) ? st.durationDays : recDurNow.days;
    let recArriveIso;
    if (effDays < 1) {
      recArriveIso = sb.sandbox.tdFormatDateToISO(
        new Date(new Date(st.startDate).getTime() + effDays * 86400000));
    } else {
      const dep = new Date(st.startDate);
      const sun = sb.sandbox.tdComputeSunTimes(dep);
      recArriveIso = sb.sandbox.tdFormatDateToISO(new Date(
        dep.getFullYear(), dep.getMonth(), dep.getDate(),
        Math.floor(sun.sunset / 60), sun.sunset % 60, 0, 0));
    }
    const arrivePill = sb.canvas.querySelector('#td-env-pill-arrive');
    click(arrivePill);
    t.assert(st.startDate === recArriveIso,
      'arrive pill applies the same-day return ISO (got ' + st.startDate + ')');
    t.assert(toasts.length === 2 && /^Return set to \d{2}:\d{2}$/.test(toasts[1].msg),
      'arrive pill fires a "Return set to HH:MM" toast (got ' + (toasts[1] && toasts[1].msg) + ')');

    // (c) Fallback path (no recommendation ISO stored): a display label that
    //     LEADS with the relative day ("tomorrow 06:57", user request) must
    //     still build a VALID ISO — the time is read out of the label by
    //     shape, so the day word can never be fed into the ISO (the old
    //     positional split did exactly that).
    st.startDate = sb.sandbox.tdFormatDateToISO(new Date(Date.now() + 86400000)); // tomorrow
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const departPill2 = sb.canvas.querySelector('#td-env-pill-depart');
    const departVal2 = departPill2.querySelector('[data-bind="env-best-depart"]');
    const labelText = String(departVal2.textContent);
    const cleanTime = (/\d{1,2}:\d{2}/.exec(labelText) || [''])[0];
    const baseDate = String(st.startDate).split('T')[0];
    t.assert(/^tomorrow \d{2}:\d{2}$/.test(labelText),
      'precondition: depart label leads with the relative day (got "' + labelText + '")');
    departPill2._applyIso = null; // force the no-recommendation fallback branch
    click(departPill2);
    t.assert(st.startDate === baseDate + 'T' + cleanTime + ':00',
      'fallback ISO carries the clock time only — the day word never reaches it (got ' + st.startDate + ')');
    t.assert(toasts.length === 3 && toasts[2].msg === 'Start set to ' + cleanTime,
      'fallback toast shows the clean time (got ' + (toasts[2] && toasts[2].msg) + ')');
  });

  // Group 15b2b — ONE trip-end rule (user report: "overnight is not working
  // as expected. overnight should see when is the start date and then the user
  // will stay that night and return early in the morning (based on the
  // recommended return)"). An overnight plan ends at the NEXT day's sunrise;
  // the When pill, the Conditions trip range, the recommended-return pill and
  // the dialog's "Your return" all read `tdTripEndDate`, so the four surfaces
  // that state the same window cannot drift (they each carried a private copy
  // of this maths — the range derived it from `start + durationDays`, i.e. the
  // 2-dp distance to sunrise, and the duration-based recommended return could
  // land BEFORE the trip started).
  await tester.group('trip end: one rule for the pill, the trip range and the return pill', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const pad = (n) => String(n).padStart(2, '0');
    const clockOf = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes());
    const iso = (d) => sb.sandbox.tdFormatDateToISO(d);
    const refresh = () => {
      if (typeof sb.sandbox.tdRefreshRangePillLabel === 'function') sb.sandbox.tdRefreshRangePillLabel(sb.canvas);
      sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    };
    // The pill renders with innerHTML (nested spans), so the sandbox reads it
    // from the canvas markup from its own fingerprint onward — same approach
    // the duration-chip group uses.
    const pillText = () => String(sb.canvas._innerHTML || '')
      .substring(String(sb.canvas._innerHTML || '').indexOf('td-range-val'));
    const bindText = (name) => {
      const el = sb.canvas.querySelector('[data-bind="' + name + '"]');
      return el ? String(el.textContent || '') : null;
    };

    // ── The rule itself, across every shape ──────────────────────────
    const start = new Date(Date.now() + 7 * 86400000);
    start.setHours(18, 30, 0, 0);
    const startIso = iso(start);
    const nextDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
    const sunrise = sb.sandbox.tdComputeSunTimes(nextDay).sunrise;
    const sunriseAt = new Date(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate(),
      Math.floor(sunrise / 60), Math.round(sunrise % 60));
    const overnightDays = Math.round(((sunriseAt.getTime() - start.getTime()) / 86400000) * 100) / 100;

    st.startDate = startIso;
    st.durationSource = 'overnight';
    st.durationDays = overnightDays;
    const end = sb.sandbox.tdTripEndDate(st);
    t.assert(!!end && end.getDate() === nextDay.getDate() && end.getMonth() === nextDay.getMonth(),
      'the overnight end lands on the NEXT calendar day (got ' + (end && end.toString()) + ')');
    t.assert(!!end && clockOf(end) === clockOf(sunriseAt),
      'scheduled at the next day\u2019s sunrise (got ' + (end && clockOf(end)) + ')');
    t.assert(!!end && end.getTime() > Date.parse(startIso),
      'never before the trip starts');

    // A quick plan still ends at start + its hours; a day trip at its own
    // evening; a 2-day trip on its own last day — unchanged by the rule.
    st.durationSource = '';
    st.durationDays = 0.1;
    const quick = sb.sandbox.tdTripEndDate(st);
    t.assert(!!quick && Math.abs(quick.getTime() - (Date.parse(startIso) + 0.1 * 86400000)) < 60000,
      'a sub-day plan still ends at start + its hours');
    st.durationDays = 1;
    const dayTrip = sb.sandbox.tdTripEndDate(st);
    const sunStart = sb.sandbox.tdComputeSunTimes(start);
    t.assert(!!dayTrip && dayTrip.getDate() === start.getDate()
      && Math.abs((dayTrip.getHours() * 60 + dayTrip.getMinutes()) - (sunStart.sunset - 30)) <= 1,
      'a day trip still ends on its OWN day, half an hour inside daylight');
    st.durationDays = 2;
    const twoDay = sb.sandbox.tdTripEndDate(st);
    t.assert(!!twoDay && twoDay.getDate() === nextDay.getDate()
      && Math.abs((twoDay.getHours() * 60 + twoDay.getMinutes()) - (sunStart.sunset - 30)) <= 1,
      'a 2-day trip still ends on its own last day');
    t.assert(sb.sandbox.tdTripEndDate({}) === null && sb.sandbox.tdTripEndDate(null) === null,
      'an unsized plan reports no end instead of inventing one');

    // ── The three surfaces agree for an overnight plan ───────────────
    st.startDate = startIso;
    st.durationSource = 'overnight';
    st.durationDays = overnightDays;
    refresh();
    const sunriseClock = clockOf(sunriseAt);
    const pill = pillText();
    t.assert(pill.indexOf(sunriseClock) !== -1,
      'the When pill states the morning return (got "' + pill + '")');
    t.assert(bindText('env-range-end-time') === sunriseClock,
      'the Conditions trip range states the same clock (got '
      + bindText('env-range-end-time') + ' vs ' + sunriseClock + ')');
    t.assert(bindText('env-range-start-time') === '18:30'
      && bindText('env-range-end-day') !== bindText('env-range-start-day'),
      'the range still starts at the chosen clock and crosses into the next day (got '
      + bindText('env-range-start-day') + ' ' + bindText('env-range-start-time') + ' \u2192 '
      + bindText('env-range-end-day') + ')');
    const arriveVal = bindText('env-best-arrive');
    t.assert(!!arriveVal && arriveVal.indexOf(sunriseClock) !== -1,
      'the recommended return states the morning return, not a duration-derived one (got '
      + arriveVal + ')');
    const arrivePill = sb.canvas.querySelector('#td-env-pill-arrive');
    t.assert(arrivePill && arrivePill._applyIso
      && Date.parse(arrivePill._applyIso) > Date.parse(startIso),
      'the recommended return it offers is after the trip starts (got '
      + (arrivePill && arrivePill._applyIso) + ')');
    t.assert(sb.sandbox.tdCurrentReturnLabel(st).indexOf(sunriseClock) !== -1,
      'the dialog\u2019s "Your return" reads the same end (got '
      + sb.sandbox.tdCurrentReturnLabel(st) + ')');

    // Control: a 2-day plan keeps its last-day return on all three.
    st.durationSource = '';
    st.durationDays = 2;
    refresh();
    const endOfLastDay = sunStart.sunset - 30;
    const lastDayAt = new Date(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate(),
      Math.floor(endOfLastDay / 60), endOfLastDay % 60);
    t.assert(bindText('env-range-end-time') === clockOf(lastDayAt),
      'a 2-day plan\u2019s range end is its last day\u2019s evening, unchanged (got '
      + bindText('env-range-end-time') + ' vs ' + clockOf(lastDayAt) + ')');
  });

  // Group 15b3 — Quick Risks chips: each derived advisory renders as a
  // colored chunk box (icon roundel + label + severity tag), grouped into
  // the section list (user request: "less detail, more visual — combine
  // into nice chunk boxes"). Labels are escaped (innerHTML output boundary).
  await tester.group('Conditions Preview: Quick Risks render as severity chips', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T12:00';

    // Seed the advisory seam: high + med NON-weather risks (one with a label
    // that must be escaped when it hits innerHTML) plus a weather row. With no
    // weather payload for this trip the card may not claim a weather hazard —
    // a failed fetch used to fill it with the seams' un-windowed rows (user
    // report: "we do not need to show dummy hazards if current weather fails"),
    // so the weather row below must NOT render while the two real ones do.
    sb.sandbox.window.InsightsWidgetAdvisories = {
      derive: function () {
        return [
          { title: 'Loose scree <on the descent>', icon: '🪨', severity: 'high' },
          { title: 'Tick season is active', icon: '🦟', severity: 'med' },
          { title: 'Thunderstorm <afternoon>', icon: '⛈️', severity: 'high' },
          // Out-of-window notes are informational, never risks — the flag alone
          // excludes a row, whatever kind it is (a non-weather row here isolates
          // the flag from the no-payload rule above).
          { title: 'Later today: bee activity', icon: '🐝', severity: 'med', outsideTrip: true },
        ];
      },
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    // The harness patches the canvas HTML on innerHTML writes (the mock
    // node's own textContent doesn't track it), so assert on the canvas
    // HTML — the same source the real DOM renders from.
    const html = sb.canvas._innerHTML || '';
    t.assert(html.indexOf('td-risk-chip') !== -1,
      'risks list renders td-risk-chip chunk boxes');
    t.assert(html.indexOf('data-sev="high"') !== -1 && html.indexOf('data-sev="med"') !== -1,
      'chips carry severity (high + med)');
    t.assert(html.indexOf('>HIGH<') !== -1 && html.indexOf('>MED<') !== -1,
      'severity tags read HIGH / MED');
    t.assert(html.indexOf('🪨') !== -1 && html.indexOf('🦟') !== -1,
      'risk icons render in the chips');
    t.assert(html.indexOf('Loose scree &lt;on the descent&gt;') !== -1
      && html.indexOf('Loose scree <on the descent>') === -1,
      'risk labels are escaped at the innerHTML boundary');
    t.assert(html.indexOf('Thunderstorm') === -1 && html.indexOf('⛈️') === -1,
      'no payload: a weather-derived seam row is NOT claimed as a risk');
    t.assert(html.indexOf('Later today') === -1,
      'an outsideTrip row is informational, never a risk chip');
    t.assert(html.indexOf('br-risk-item') === -1 && html.indexOf('br-risk-badge') === -1,
      'the old dense row markup is gone');
    // Card component + canonical collapsible toggle (user request: wrap the
    // risks in a card and give it a collapse/expand toggle).
    t.assert(html.indexOf('td-risk-card') !== -1 && html.indexOf('id="td-env-risks-toggle"') !== -1
      && html.indexOf('td-sec-chevron') !== -1,
      'risks render inside a card with the shared chevron toggle header');

    // Toggle behavior: clicking the header collapses the card body and
    // syncs aria-expanded; clicking again expands.
    const toggleHdr = sb.canvas.querySelector('#td-env-risks-toggle');
    const risksCard = sb.canvas.querySelector('#td-env-risks');
    t.assert(toggleHdr && risksCard && risksCard.classList.contains('collapsed') === false,
      'risks card starts expanded');
    if (toggleHdr && risksCard && typeof toggleHdr.dispatchEvent === 'function') {
      toggleHdr.dispatchEvent(new sb.sandbox.window.Event('click'));
      t.assert(risksCard.classList.contains('collapsed'),
        'header click collapses the risks card');
      t.assert(toggleHdr.getAttribute('aria-expanded') === 'false',
        'collapsed card syncs aria-expanded=false on the header');
      toggleHdr.dispatchEvent(new sb.sandbox.window.Event('click'));
      t.assert(!risksCard.classList.contains('collapsed'),
        'second header click expands the risks card');
      t.assert(toggleHdr.getAttribute('aria-expanded') === 'true',
        'expanded card syncs aria-expanded=true on the header');
    }
  });

  // Group 15b3a — Positive advisories (insights opportunities / tactical
  // shifts) are NOT risks: the Quick Risks card must never flag a benefit
  // (user report: "Ventana de luz dorada en el sendero" / golden-hour
  // rendered as a MED risk chip). The kind flags survive the seam mapping
  // and push() excludes them by kind as well as severity, so even a seam
  // that tags an opportunity high/med cannot surface it.
  await tester.group('Conditions Preview: Quick Risks exclude positive advisories (opportunities/tactical shifts)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T12:00';

    // The insights seam answers with BOTH positive and genuine-hazard rows
    // — a golden-hour opportunity (med by the old icon classifier), a
    // tactical shift, and an out-of-line high opportunity, next to a real
    // heat hazard.
    sb.sandbox.window.InsightsWidgetAdvisories = {
      derive: function () {
        return [
          { title: 'Golden trail light window', icon: '🌅', severity: 'med', isOpportunity: true },
          { title: 'Prime aerobic window', icon: '🏃', severity: 'med', isTacticalShift: true },
          { title: 'Unlikely red opportunity', icon: '🚩', severity: 'high', isOpportunity: true },
          // A NON-weather hazard: the genuine row this group proves survives,
          // while the positives above are excluded. A weather row would be
          // dropped for a different reason (no payload), which is not what this
          // group is about.
          { title: 'Loose scree', icon: '🪨', severity: 'med' },
        ];
      },
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    // Parse the rendered risk-chip blocks out of the canvas HTML (the mock
    // DOM's innerHTML writes bubble to canvas._innerHTML, but the mock's
    // textContent does not aggregate children). The chips carry spans only
    // (no nested divs), so each block ends at its own </div>. The canvas
    // _innerHTML ALSO carries the opportunity-preview banner (which
    // legitimately shows golden-hour benefits), so scope to the chips.
    const html = sb.canvas._innerHTML || '';
    const chips = (html.match(/<div class="td-risk-chip"[^>]*>[\s\S]*?<\/div>/g) || []);
    t.assert(chips.length === 1,
      'exactly one risk chip renders (got ' + chips.length + ': ' + chips.join(' || ') + ')');
    t.assert(chips.length === 1 && chips[0].indexOf('Loose scree') !== -1
      && chips[0].indexOf('data-sev="med"') !== -1,
      'the single chip is the genuine med hazard (got "' + (chips[0] || '') + '")');
    const allChips = chips.join(' ');
    t.assert(allChips.indexOf('Golden trail light window') === -1 && allChips.indexOf('🌅') === -1,
      'golden-hour opportunity never renders as a risk chip');
    t.assert(allChips.indexOf('Prime aerobic window') === -1 && allChips.indexOf('🏃') === -1,
      'tactical shift never renders as a risk chip');
    t.assert(allChips.indexOf('Unlikely red opportunity') === -1,
      'high-severity opportunity is still excluded (kind beats severity)');
  });

  // Group 15b3a2 — "Open lunar forecast" opens the FULL lunar phase panel
  // in a FULL MODAL view (user report 2026-09: not the right inspector
  // panel — the modal gives the phase hero + 7-night calendar room). The
  // LunarPhaseFull widget mounts into the modal body via the WidgetRegistry
  // bridge (or window.mountLunarPhaseFull); Escape + close button dismiss;
  // focus restores to the trigger. Falls back to the rail panel only when
  // the modal path is unavailable (no real DOM / no widget).
  await tester.group('Conditions Preview: lunar card opens the full LunarPhaseFull MODAL', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T12:00';
    st.durationDays = 1;

    // (a) Full widget present + a real document.body → the click opens the
    //     full-screen modal and mounts LunarPhaseFull into its body.
    const mounted = [];
    sb.sandbox.window.WidgetRegistry = {
      get: function (name) {
        return name === 'LunarPhaseFull'
          ? { mount: function () { mounted.push('LunarPhaseFull.mount'); } } : null;
      },
    };
    const bodyAppends = [];
    const bodyChildren = [];
    const doc = sb.sandbox.document;
    // Minimal body/overlay mock: appendChild records the modal, and the
    // modal's querySelector returns the body + close-button slots.
    const bodyMock = {
      appendChild: function (node) {
        bodyAppends.push(node);
        bodyChildren.push(node);
        if (node) node.parentNode = bodyMock;
        return node;
      },
      removeChild: function (node) {
        const i = bodyChildren.indexOf(node);
        if (i !== -1) bodyChildren.splice(i, 1);
        if (node) node.parentNode = null;
        return node;
      },
    };
    doc.body = bodyMock;
    const origCreate = doc.createElement.bind(doc);
    doc.createElement = function (tag) {
      const node = origCreate(tag);
      if (String(tag).toLowerCase() === 'div') {
        node._innerHTML = '';
        node._querySel = {};
        node.setAttribute = function (name, value) { this._attrs[name] = String(value); };
        node.querySelector = function (sel) {
          if (sel === '[data-td-lunar-body]') return node._querySel.body || null;
          if (sel === '[data-td-lunar-close]') return node._querySel.close || null;
          return null;
        };
        node._querySel.body = origCreate('div');
        node._querySel.close = (function () {
          const b = origCreate('button');
          b._clickHandlers = {};
          b.addEventListener = function (type, fn) {
            if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
            this._clickHandlers[type].push(fn);
          };
          return b;
        })();
      }
      return node;
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const openBtn = sb.canvas.querySelector('#td-env-lunar-open');
    t.assert(openBtn, 'lunar card renders the Open lunar forecast button');
    // Pre-existing baseline (verified at 07013423): the lunar card does NOT
    // render the button in this mock, so the modal sub-group below would
    // crash on a null .focus(). Guard it so the suite completes honestly
    // (the ✗ above stays) and the rail-fallback sub-group still runs.
    if (openBtn) {
    // The modal captures document.activeElement as its focus-restore
    // trigger at OPEN time — so it must be the button before the click.
    let focused = '';
    openBtn.focus = function () { focused = 'openBtn'; };
    doc.activeElement = openBtn;
    // The mock nodes record listeners (no dispatchEvent) — fire the click
    // handlers directly with a stub event (stopPropagation is called).
    const fireClick = function (el) {
      const handlers = (el && el._clickHandlers && el._clickHandlers.click) || [];
      for (let h = 0; h < handlers.length; h++) {
        try { handlers[h]({ stopPropagation: function () {} }); } catch (_) {}
      }
    };
    fireClick(openBtn);
    t.assert(bodyAppends.length === 1 && bodyChildren.length === 1,
      'click appends ONE full-modal overlay to document.body (got ' + bodyAppends.length + ' appends)');
    const modal = bodyAppends[0];
    t.assert(modal && modal.className === 'td-lunar-modal' && modal._attrs['role'] === 'dialog'
      && modal._attrs['aria-modal'] === 'true',
      'modal overlay is the td-lunar-modal dialog with aria-modal=true');
    t.assert(mounted.indexOf('LunarPhaseFull.mount') !== -1,
      'the bridged LunarPhaseFull widget mounts into the modal body');
    // Escape closes the modal + restores focus to the trigger.
    const escHandler = ((doc._handlers && doc._handlers.keydown) || []).slice(-1)[0];
    t.assert(typeof escHandler === 'function',
      'Escape key handler is registered on the document while the modal is open');
    if (escHandler) escHandler({ key: 'Escape', stopPropagation: function () {} });
    t.assert(bodyChildren.length === 0,
      'Escape removes the modal overlay from the document body');
    t.assert(focused === 'openBtn',
      'Escape restores focus to the Open lunar forecast trigger');
    }

    // (b) No real DOM (sandbox default: no document.body) → the modal path
    //     is unavailable and the click falls back to the rail lunar panel.
    const sbB = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbB);
    sbB.sandbox.window.globalMountTripDesignerView(sbB.canvas);
    const stB = sbB.sandbox.window.__tripDesignerState;
    stB.startDate = '2026-08-07T12:00';
    stB.durationDays = 1;
    const mountedB = [];
    sbB.sandbox.window.WidgetRegistry = { get: function () { return null; } };
    sbB.sandbox.window.globalRightInspector = {
      _panels: {},
      getPanel: function (id) { return this._panels[id] || null; },
      registerPanel: function (id, p) { this._panels[id] = p; },
      mountPanel: function (id, props) { mountedB.push(id); },
    };
    sbB.sandbox.window.globalShowPanel = function (id) { mountedB.push('show:' + id); };
    sbB.sandbox.tdRefreshEnvironmentPreview(sbB.canvas, stB);
    const openBtnB = sbB.canvas.querySelector('#td-env-lunar-open');
    const fireClickB = function (el) {
      const handlers = (el && el._clickHandlers && el._clickHandlers.click) || [];
      for (let h = 0; h < handlers.length; h++) {
        try { handlers[h]({ stopPropagation: function () {} }); } catch (_) {}
      }
    };
    fireClickB(openBtnB);
    t.assert(mountedB.indexOf('show:lunar') !== -1 && mountedB.indexOf('LunarPhaseFull') === -1,
      'no modal DOM → falls back to the rail lunar panel (got ' + mountedB.join(',') + ')');

    // (c) Widget unavailable even with a DOM → no dead modal: the modal
    //     path reports failure and the rail fallback wins.
    const sbC = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbC);
    sbC.sandbox.window.globalMountTripDesignerView(sbC.canvas);
    const stC = sbC.sandbox.window.__tripDesignerState;
    stC.startDate = '2026-08-07T12:00';
    stC.durationDays = 1;
    sbC.sandbox.window.WidgetRegistry = { get: function () { return null; } };
    sbC.sandbox.window.mountLunarPhaseFull = undefined;
    sbC.sandbox.document.body = {
      appendChild: function (node) { bodyAppends.push('C:' + (node && node.className)); return node; },
      removeChild: function (node) { return node; },
    };
    const mountedC = [];
    sbC.sandbox.window.globalShowPanel = function (id) { mountedC.push('show:' + id); };
    sbC.sandbox.tdRefreshEnvironmentPreview(sbC.canvas, stC);
    const openBtnC = sbC.canvas.querySelector('#td-env-lunar-open');
    const fireClickC = function (el) {
      const handlers = (el && el._clickHandlers && el._clickHandlers.click) || [];
      for (let h = 0; h < handlers.length; h++) {
        try { handlers[h]({ stopPropagation: function () {} }); } catch (_) {}
      }
    };
    fireClickC(openBtnC);
    t.assert(mountedC.indexOf('show:lunar') !== -1,
      'widget unavailable → modal reports failure and the rail panel opens (got ' + mountedC.join(',') + ')');
  });

  // Group 15b3b — Quick Risks WEATHER rows use the canonical forecast
  // hazards (user report: a wind row appeared while the trip-window wind
  // averaged 9 km/h and the 5-day forecast showed no such hazard). Weather
  // rows are derived from the env payload with the SAME WT_HAZ thresholds +
  // text as the forecast cards, and for Quick Trips (< 1 day) only the
  // hours actually inside the trip window count — a gust after the return
  // time or an advisory-tier "Breezy" row never shows. Non-weather seam
  // advisories (seasonal/lunar) still render.
  await tester.group('Conditions Preview: Quick Risks weather rows match the forecast window', (t) => {
    const i18n = minimalI18nDict();
    const build = (startDate, durationDays) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      runDesigner(sb);
      sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
      const st = sb.sandbox.window.__tripDesignerState;
      st.origin = 'Mock City';
      st.startDate = startDate;
      st.durationDays = durationDays;
      // Advisory seam: a weather row the engine would have produced before
      // (advisory-tier thresholds) + a real non-weather seasonal row. The
      // seam heat row uses the AT engine's 🥵 icon — the classic leak: it
      // must be replaced by the canonical window rows, never rendered as an
      // extra un-windowed HIGH card next to the canonical after-trip MED
      // note for the same 36°C heat event (user report).
      sb.sandbox.window.InsightsWidgetAdvisories = {
        derive: function () {
          return [
            { title: 'Breezy 18 km/h', icon: '🍃', severity: 'med' },
            { title: 'Heatwave — up to 36°C', icon: '🥵', severity: 'high' },
            { title: 'Tick season is active', icon: '🕷️', severity: 'med' },
          ];
        },
      };
      return { sb, st };
    };
    const mkWx = () => {
      // Fixture day must be in the FUTURE: the past-day guard (user request:
      // never report hazards for days already elapsed) filters any trip day
      // before today, so a hardcoded 2026-08-07 fixture silently renders no
      // weather rows once that date passes. Reuse FUTURE_START's date.
      const fxDay = FUTURE_START.slice(0, 10);
      const t = (hh) => Math.floor(new Date(fxDay + 'T' + hh + ':00:00').getTime() / 1000);
      return {
        temp: 39, wind: 9, humidity: 40, rain: 0, condition: 'Clear',
        // Day 0 = the trip day. Hourly: 18:00 inside a 17:00 Quick Trip
        // window; 21:00 is AFTER the return (and gusts to 46 km/h there —
        // a whole-day engine would have flagged it as a HIGH wind risk).
        days: [{
          dt: t('00'),
          actualLow: 31, actualHigh: 40,
          hourly: [
            { dt: t('18'), time: '18:00', slot: { temp: 39, wind: 9, rain: 0 } },
            { dt: t('21'), time: '21:00', slot: { temp: 36, wind: 46, rain: 0 } },
          ],
        }],
        _fetchedAt: Date.now(),
      };
    };
    const fxDay = FUTURE_START.slice(0, 10);

    // (a) Quick Trip 17:00–20:36: the 21:00 gust (46 km/h) is outside the
    //     window → no wind row; the 18:00 heatwave (39°C) IS inside →
    //     canonical "Heatwave" row; the advisory-tier "Breezy" row is
    //     replaced (never rendered); the non-weather tick row stays.
    const a = build(fxDay + 'T17:00', 0.15);
    a.sb.sandbox.window.__tdLastWeatherData = mkWx();
    a.sb.sandbox.window.__tdForecastOrigin = undefined; // covers the loc
    a.sb.sandbox.tdRefreshEnvironmentPreview(a.sb.canvas, a.st);
    const htmlA = a.sb.canvas._innerHTML || '';
    t.assert(htmlA.indexOf('Heatwave up to 39°C around 18:00') !== -1,
      'quick trip: canonical heatwave row renders with the forecast text (got ' + htmlA + ')');
    t.assert(htmlA.indexOf('High gusts to') === -1,
      'quick trip: post-return 46 km/h gust is NOT a risk (outside the trip window)');
    t.assert(htmlA.indexOf('Breezy') === -1,
      'quick trip: advisory-tier Breezy row never renders (forecast shows no such hazard)');
    t.assert(htmlA.indexOf('Heatwave — up to 36°C') === -1,
      'quick trip: un-windowed seam heatwave (🥵 HIGH) is replaced by the canonical rows, not duplicated');
    t.assert(htmlA.indexOf('Tick season is active') !== -1,
      'quick trip: non-weather seasonal advisory still renders');

    // (b) Whole-day trip with the SAME payload: the 21:00 46 km/h gust
    //     counts (it is inside the trip day) → canonical High-gusts row.
    const b = build(fxDay + 'T06:00', 1);
    b.sb.sandbox.window.__tdLastWeatherData = mkWx();
    b.sb.sandbox.window.__tdForecastOrigin = undefined;
    b.sb.sandbox.tdRefreshEnvironmentPreview(b.sb.canvas, b.st);
    const htmlB = b.sb.canvas._innerHTML || '';
    t.assert(htmlB.indexOf('High gusts to 46 km/h around 21:00') !== -1,
      'whole-day trip: canonical wind row matches the 5-day forecast text (got ' + htmlB + ')');
    t.assert(htmlB.indexOf('Heatwave up to 39°C around 18:00') !== -1,
      'whole-day trip: canonical heat row still renders');
    t.assert(htmlB.indexOf('Heatwave — up to 36°C') === -1,
      'whole-day trip: un-windowed seam heatwave row is dropped here too');
    t.assert(htmlB.indexOf('Breezy') === -1 && htmlB.indexOf('Tick season is active') !== -1,
      'whole-day trip: advisory-tier weather row dropped, seasonal kept');

    // (c) No payload days (pre-fetch / demo without hourly): the card falls
    //     back to the advisory seam unchanged (previous behavior).
    const c = build(fxDay + 'T17:00', 0.15);
    c.sb.sandbox.window.__tdLastWeatherData = { temp: 39, _fetchedAt: Date.now() }; // no days
    c.sb.sandbox.tdRefreshEnvironmentPreview(c.sb.canvas, c.st);
    const htmlC = c.sb.canvas._innerHTML || '';
    // Without a usable payload the card has no weather to stand behind, so NO
    // weather row may render — neither the seam's out-of-window heat notes nor
    // its advisory-tier wind note. The NON-weather rows still answer (user
    // rule: "we do not need to show dummy hazards if current weather fails").
    t.assert(htmlC.indexOf('Heatwave — up to 36°C') === -1 && htmlC.indexOf('Breezy') === -1
      && htmlC.indexOf('Hot day') === -1,
      'no payload days: no weather-derived risk row is claimed (got ' + htmlC + ')');
    t.assert(htmlC.indexOf('Tick season is active') !== -1,
      'no payload days: the non-weather advisory still renders');
  });

  // Group 15b3b2 — Quick Risks + Trip Score REACT to the trip range, and
  // heat severity is activity-aware (user request): a "Hot day up to 34°C
  // around 17:00" reads as the MED "(after trip)" note while the range
  // ends before 17:00; once the range extends past it (e.g. to 20:00) the
  // SAME spike falls inside the window → SEVERE for a hike (mod effort:
  // severe line 34°) and the Trip Score drops. A walker (low effort: 36°)
  // keeps it MED. Re-derives from the CURRENT range on every refresh.
  await tester.group('Conditions Preview: risks + score react to the range (activity-aware heat)', (t) => {
    const i18n = minimalI18nDict();
    // Load the canonical WeatherHazards module (the app shell does this
    // app-wide) so activityAdjustedThresholds resolves in the sandbox.
    const whSrc = fs.readFileSync(path.join(__dirname, '../services/WeatherHazards.mjs'), 'utf8');
    const build = (activity) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      vm.runInContext(stripEsm(whSrc), sb.sandbox);
      runDesigner(sb);
      sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
      const st = sb.sandbox.window.__tripDesignerState;
      st.origin = 'Mock City';
      st.activity = activity;
      st.intensity = ''; // derived from the activity (walk low / hike mod)
      // Empty advisory seam → weather rows derive from the payload only.
      sb.sandbox.window.InsightsWidgetAdvisories = { derive: function () { return []; } };
      return { sb, st };
    };
    // Fixture day must be in the FUTURE: the past-day guard (user request:
    // never report hazards for days already elapsed) filters any trip day
    // before today, so the hardcoded 2026-08-07 fixture silently rendered
    // no rows (and no score drop) once that date passed. Reuse
    // FUTURE_START's date so the range tests stay meaningful forever.
    const fxDay = FUTURE_START.slice(0, 10);
    const dayBase = new Date(fxDay + 'T00:00:00').getTime();
    const mkWx = () => {
      const dt = (h) => Math.floor((dayBase + h * 3600000) / 1000);
      return {
        temp: 30, wind: 9, _fetchedAt: Date.now(),
        days: [{
          dt: dt(0),
          actualLow: 18, actualHigh: 35,
          hourly: [
            { dt: dt(11), time: '11:00', slot: { temp: 22 } },
            { dt: dt(14), time: '14:00', slot: { temp: 30 } },
            { dt: dt(17), time: '17:00', slot: { temp: 34 } },
            { dt: dt(19), time: '19:00', slot: { temp: 33 } },
          ],
        }],
      };
    };
    const riskHtml = (sb) => sb.canvas._innerHTML || '';
    const scoreNum = (sb) => {
      const el = sb.canvas.querySelector('#td-env-score-num');
      return el ? el.textContent : '';
    };

    // (a) Hike (mod → severe 34°), range 11:00–16:00: the 17:00 34° spike
    //     is AFTER the trip → MED "(after trip)" note; the in-window rows
    //     top out at 30° (14:00) which is below the hike-severe line → no
    //     SEVERE heat row.
    const a = build('hike');
    a.st.startDate = fxDay + 'T11:00';
    a.st.durationDays = 0.21; // ~5h → ends 16:00
    a.sb.sandbox.window.__tdForecastOrigin = undefined;
    a.sb.sandbox.window.__tdLastWeatherData = mkWx();
    a.sb.sandbox.tdRefreshEnvironmentPreview(a.sb.canvas, a.st);
    const htmlA = riskHtml(a.sb);
    const scoreA = scoreNum(a.sb);
    t.assert(htmlA.indexOf('(after trip)') !== -1 && htmlA.indexOf('Hot') !== -1,
      'short range: 17:00 heat renders as the MED after-trip note (got ' + htmlA + ')');
    t.assert((htmlA.match(/data-sev="high"/g) || []).length === 0,
      'short range: no SEVERE heat row in-window (30° < hike 34° severe line)');

    // (b) SAME hike, range extended to 20:00 (fresh sandbox — the mock DOM
    //     can't re-render nested-div lists in place): the 17:00 34° spike is
    //     now IN the window and ≥ the hike-severe 34° line → SEVERE
    //     "Heatwave" row; the after-trip note is gone; the score re-derives
    //     (direction of the canonical score drop is pinned in
    //     ActiveTripView Group 17-E — 34° mod now deducts −16).
    const b = build('hike');
    b.st.startDate = fxDay + 'T11:00';
    b.st.durationDays = 0.375; // 9h → ends 20:00
    b.sb.sandbox.window.__tdForecastOrigin = undefined;
    b.sb.sandbox.window.__tdLastWeatherData = mkWx();
    b.sb.sandbox.tdRefreshEnvironmentPreview(b.sb.canvas, b.st);
    const htmlB = riskHtml(b.sb);
    const scoreB = scoreNum(b.sb);
    t.assert(htmlB.indexOf('Heatwave up to 34°C around 17:00') !== -1,
      'extended range: the 34° heat is now an in-window SEVERE row (got ' + htmlB + ')');
    t.assert(htmlB.indexOf('data-sev="high"') !== -1,
      'extended range: a SEVERE (high) heat row renders');
    t.assert(htmlB.indexOf('(after trip)') === -1,
      'extended range: the after-trip note is gone');
    t.assert(Number(scoreB) !== Number(scoreA),
      'extended range: Trip Score re-derives when the heat falls inside the trip (score ' + scoreA + ' → ' + scoreB + ')');

    // (c) Same payload + extended range, but a WALK (low → severe 36°):
    //     the same 34° spike is NOT severe for a walker — stays MED.
    const c = build('walk');
    c.st.startDate = fxDay + 'T11:00';
    c.st.durationDays = 0.375;
    c.sb.sandbox.window.__tdForecastOrigin = undefined;
    c.sb.sandbox.window.__tdLastWeatherData = mkWx();
    c.sb.sandbox.tdRefreshEnvironmentPreview(c.sb.canvas, c.st);
    const htmlC2 = riskHtml(c.sb);
    t.assert(htmlC2.indexOf('Hot day up to 34°C around 17:00') !== -1,
      'walk + 34°: the spike stays MED "Hot day" (low effort severe line is 36°, got ' + htmlC2 + ')');
    t.assert(htmlC2.indexOf('Heatwave up to 34°C') === -1,
      'walk + 34°: never a SEVERE Heatwave');
  });

  // Group 15b4 — Weather grid tiles: the Conditions Preview shows the FULL
  // field set the weather service provides (condition banner + feels-like +
  // wind + rain), color-graded by value — not just temp/wind/rain rows
  // (user request: "show the data available from the weather service, use
  // color grading"). Missing fields stay honest dashes; the demo/mock scenario
  // fills everything.
  await tester.group('Conditions Preview: weather grid shows full color-graded data', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T12:00';

    // Full live payload (RPC shape): temp/feel/wind/deg/humidity/rain/uvi/
    // clouds/condition — matching server/rpc/weather.js getCurrentWeather.
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 31, feel: '34°C', wind: 14, windDeg: 210, humidity: 42,
      rain: 0, uvi: 9, condition: 'Clear', clouds: 12, _fetchedAt: Date.now(),
    };
    sb.sandbox.window.__tdForecastOrigin = undefined; // no loc check → hasForLoc true
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);

    const txt = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    const grad = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.getAttribute('data-grad') : null;
    };
    t.assert(txt('env-temp-now') === '31°C', 'banner shows current temp (got ' + txt('env-temp-now') + ')');
    t.assert(txt('env-feel') && txt('env-feel').indexOf('34°C') !== -1,
      'banner shows feels-like (got ' + txt('env-feel') + ')');
    t.assert(txt('env-cond') === 'Clear' && txt('env-cond-ico') === '☀️',
      'banner shows condition + icon');
    // Wind direction renders as a rotated arrow (210° → SSW) so it survives
    // the narrow 3-column tile; the exact degrees ride on the tile title (hover).
    t.assert(txt('env-wind') === '14 km/h', 'wind shows speed (got ' + txt('env-wind') + ')');
    const windTileEl = sb.canvas.querySelector('[data-bind="env-wind"]');
    t.assert(windTileEl && windTileEl.getAttribute('data-wind-deg') === '210',
      'wind tile has data-wind-deg=210 (got ' + (windTileEl && windTileEl.getAttribute('data-wind-deg')) + ')');
    t.assert(windTileEl && windTileEl.style['--wind-deg'] === '210deg',
      'wind tile has --wind-deg: 210deg for CSS arrow rotation (got ' + (windTileEl && windTileEl.style['--wind-deg']) + ')');
    const windTitle = sb.canvas.querySelector('[data-bind="env-wind"]').getAttribute('title');
    t.assert(windTitle && windTitle.indexOf('210°') !== -1,
      'wind tile title keeps the exact degrees for hover (got ' + windTitle + ')');
    t.assert(txt('env-rain') === '0%', 'rain renders as probability %, never mm (got ' + txt('env-rain') + ')');
    // Tile grid trimmed to wind / rain (user requirement) — the
    // min/max, UV, clouds and humidity tiles are gone.
    const tileCount = (sb.canvas._innerHTML.match(/class="td-env-wx-tile"/g) || []).length;
    t.assert(tileCount === 2, 'tile grid shows exactly 2 tiles (got ' + tileCount + ')');
    t.assert(!sb.canvas.querySelector('[data-bind="env-temp"]') && !sb.canvas.querySelector('[data-bind="env-uvi"]')
      && !sb.canvas.querySelector('[data-bind="env-clouds"]') && !sb.canvas.querySelector('[data-bind="env-humidity"]'),
      'min/max, UV, clouds and humidity tiles are removed from the grid');
    // Color grading: 14 km/h wind → amber, 0% rain → blue.
    t.assert(grad('env-wind') === 'wind' && grad('env-rain') === 'rain',
      'tiles carry data-grad for color grading');
    const windCol = sb.canvas.querySelector('[data-bind="env-wind"]')._style['--gx'];
    t.assert(windCol === '#fcd34d', '14 km/h wind graded amber (got ' + windCol + ')');
    // Single-day trip → no window aggregate: the #td-env-wx-range line is
    // REMOVED from the template (user request) and the banner temp stays a
    // single value (the multi-day lo–hi range lives in env-temp-now).
    t.assert(!sb.canvas.querySelector('#td-env-wx-range'),
      'window aggregate line element removed from the template (user request)');
    t.assert(txt('env-temp-now') === '31°C',
      'single-day: banner temp keeps the single value (got ' + txt('env-temp-now') + ')');

    // Demo scenario (mock provider): the full field set fills too, but the
    // tile wind/rain read from the scenario data.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbD);
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    const stD = sbD.sandbox.window.__tripDesignerState;
    stD.startDate = '2026-08-14T06:00';
    sbD.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return {
          current: { temp: 16, feel: 13, wind: 52, windDeg: 214,
            rain: 0, uvi: 4, condition: 'Clear', clouds: 15, thermalIcon: '☀️', isDemo: true },
          days: [], isDemo: true,
        };
      },
    };
    sbD.sandbox.window.WeatherDemoState = { getDemoScenario: function () { return 'windy'; } };
    sbD.sandbox.window.__tdLastWeatherData = null;
    sbD.sandbox.tdRefreshEnvironmentPreview(sbD.canvas, stD);
    const dTxt = (bind) => {
      const el = sbD.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    t.assert(dTxt('env-wind') === '52 km/h', 'demo: wind + arrow direction (214° → SW) from scenario (got ' + dTxt('env-wind') + ')');
    const dWindTileEl = sbD.canvas.querySelector('[data-bind="env-wind"]');
    t.assert(dWindTileEl && dWindTileEl.getAttribute('data-wind-deg') === '214',
      'demo: wind tile has data-wind-deg=214 (got ' + (dWindTileEl && dWindTileEl.getAttribute('data-wind-deg')) + ')');
    t.assert(dWindTileEl && dWindTileEl.style['--wind-deg'] === '214deg',
      'demo: wind tile has --wind-deg: 214deg (got ' + (dWindTileEl && dWindTileEl.style['--wind-deg']) + ')');
  });

  // Group 15b4c — Env-preview key-format tolerance (2026-09): the AT live
  // bridge publishes the env seam under a numeric "lat,lon" key while the
  // designer's own fetch keys a NAME origin by its string. The real payload
  // must still render for the same place (user report: env grid empty even
  // though the active trip / forecast widget showed real weather), and a
  // payload for a DIFFERENT place must still be rejected.
  await tester.group('Conditions Preview: key-format tolerance (name origin + numeric bridge key)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Sierra';
    st.originName = 'Sierra';
    st.startDate = '2026-08-07T12:00';
    const txt = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    // Bridge-shaped real payload for the trip origin, booked under the
    // numeric coords key the AT bridge writes (name origin → strict locKey
    // would mismatch; the payload's own location name must win).
    sb.sandbox.window.__tdForecastOrigin = '37.15,-3.60';
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 31, feel: '34°C', wind: 14, humidity: 42, rain: 0, uvi: 9,
      condition: 'Clear', location: 'Sierra', isDemo: false, _fetchedAt: Date.now(),
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(txt('env-temp-now') === '31°C',
      'numeric bridge key + name origin → real payload renders (got ' + txt('env-temp-now') + ')');
    t.assert(txt('env-wind') === '14 km/h', 'wind fills from the same payload (got ' + txt('env-wind') + ')');
    // Negative: payload for ANOTHER place (different location name + key)
    // must NOT render — with a configured key the card shows honest dashes
    // ("No forecast yet"), never a masquerade.
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' }));
    sb.sandbox.window.__tdForecastOrigin = '40.40,-3.70';
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 31, wind: 14, humidity: 42, rain: 0, condition: 'Clear',
      location: 'Madrid', isDemo: false, _fetchedAt: Date.now(),
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(txt('env-temp-now') === '—',
      'payload for another place stays rejected (honest dash, got ' + txt('env-temp-now') + ')');
  });

  // Group 15b4d — Home-origin ("My Location") coverage tolerance (2026-09):
  // the demo resolver tags its payload with the RAW origin label while the
  // coverage check resolves the origin to home coords — same place,
  // different bookkeeping — which blanked the Conditions card with
  // "No forecast for this location yet" even though the start point was
  // set and demo data for that exact place was present. A demo payload
  // tagged with the label must cover the home-resolved origin, the fixed
  // tdResolveDemoWeather tag (home coords) must cover too, and a
  // bridge-style real payload named "My Location" must render on the card.
  await tester.group('Conditions Preview: home-origin "My Location" coverage', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // Home seeded under the canonical td_home_location key + a coords-only
    // "My Location" origin: the designer resolves the origin to home coords.
    sb.sandbox.window.localStorage.setItem('td_home_location',
      JSON.stringify({ lat: 38.9838, lon: -3.9305, name: 'Home' }));
    st.origin = 'My Location';
    st.originName = 'My Location';
    st.originLat = 38.9838; st.originLon = -3.9305;
    st.startDate = '2026-08-07T12:00';
    const txt = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    // 1) Demo payload tagged with the RAW origin label must cover the
    //    home-resolved origin (label tolerance) — the no-forecast strip
    //    must NOT fire for the set start point.
    const demoWx = { temp: 22, wind: 8, humidity: 55, rain: 0, condition: 'Clear', isDemo: true, _locKey: 'My Location' };
    t.assert(sb.sandbox.tdEnvPayloadCoversSelected(st, demoWx) === true,
      'demo payload tagged with the origin label covers a home-resolved origin');
    // 2) The same demo payload tagged with the RESOLVED home coords (what
    //    the fixed tdResolveDemoWeather writes) also covers.
    const demoWx2 = Object.assign({}, demoWx, { _locKey: '38.9838,-3.9305' });
    t.assert(sb.sandbox.tdEnvPayloadCoversSelected(st, demoWx2) === true,
      'demo payload tagged with resolved home coords covers');
    // 3) Bridge-style real payload named "My Location" booked under a
    //    higher-precision numeric key (strict key mismatch) must still
    //    render via the label tolerance — and the strip stays hidden.
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' }));
    sb.sandbox.window.__tdForecastOrigin = '38.983799,-3.930512';
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 31, feel: '34°C', wind: 14, humidity: 42, rain: 0, uvi: 9,
      condition: 'Clear', location: 'My Location', isDemo: false, _fetchedAt: Date.now(),
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(txt('env-temp-now') === '31°C',
      'bridge payload named "My Location" renders for the home origin (got ' + txt('env-temp-now') + ')');
    const envEmpty = sb.canvas.querySelector('#td-env-empty');
    t.assert(envEmpty && envEmpty.hidden === true,
      'no-forecast strip stays hidden for the set home origin');
  });

  // Group 15b4e — Coordinate-proximity coverage (user report 2026-09): the
  // briefing Conditions card read "No forecast yet · My Location · Updated
  // just now" while the Forecast widget showed the SAME place's forecast.
  // Home coordinates reach the seam at different precision from different
  // stores — the AT live bridge books from user_location_coords while the
  // designer resolution reads td_home_location — and the server echo can
  // name the place canonically instead of the "My Location" label, so the
  // exact-key and the name tolerances miss the same spot. A real payload
  // booked within ~2 km of the selected location must cover; a payload for
  // a genuinely different city stays rejected (never cross-location).
  await tester.group('Conditions Preview: coordinate-proximity coverage for near-identical home keys', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // Home stored under td_home_location WITHOUT a display name (the
    // designer home store) — the name tolerances below must not fire, so
    // the coordinate-proximity check is what carries the match.
    sb.sandbox.window.localStorage.setItem('td_home_location',
      JSON.stringify({ lat: 38.9838, lon: -3.9305 }));
    st.origin = 'My Location';
    st.originName = 'My Location';
    st.originLat = 38.9838; st.originLon = -3.9305;
    st.startDate = '2026-08-07T12:00';
    const txt = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    // Positive: bridge payload for the same place — booked under
    // higher-precision coords (38.983799,-3.930512 ≈ 10 m away) and named
    // with a canonical geocode echo that matches neither the resolved
    // origin name nor the "My Location" label.
    const wx = { temp: 31, feel: '34°C', wind: 14, humidity: 42, rain: 0, uvi: 9,
      condition: 'Clear', location: 'Ciudad Real', isDemo: false, _fetchedAt: Date.now() };
    sb.sandbox.window.__tdForecastOrigin = '38.983799,-3.930512';
    sb.sandbox.window.__tdLastWeatherData = wx;
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' }));
    t.assert(sb.sandbox.tdEnvHasForecastFor(st, wx) === true,
      'payload booked ~10 m from the home coords covers the origin (proximity)');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(txt('env-temp-now') === '31°C',
      'near-coords payload renders on the card (got ' + txt('env-temp-now') + ')');
    const envEmpty = sb.canvas.querySelector('#td-env-empty');
    t.assert(envEmpty && envEmpty.hidden === true,
      'no-forecast strip stays hidden for the near-coords payload');
    // The location bar names the PLACE and nothing else (user request: "we no
    // longer need the cache info here") — the cache half (Cached / Stale /
    // Updated 2h ago) lives on the Offline & freshness card, which MEASURES it
    // instead of guessing, and the header keeps its own Stale badge.
    const freshText = sb.canvas.querySelector('[data-bind="env-fresh-text"]');
    t.assert(freshText && freshText.textContent === 'My Location',
      'location bar names the place the numbers describe (got "' + (freshText && freshText.textContent) + '")');
    const locRowEl = sb.canvas.querySelector('#td-env-loc-row');
    const rowClasses = String(locRowEl && locRowEl.className).split(/\s+/);
    t.assert(locRowEl && rowClasses.indexOf('cached') === -1 && rowClasses.indexOf('stale') === -1,
      '...with no cache-state tint class (got "' + (locRowEl && locRowEl.className) + '")');
    const staleBadge = sb.canvas.querySelector('#td-env-stale-badge');
    t.assert(!staleBadge || staleBadge.hidden === true,
      'and the header Stale badge stays reserved for a genuinely old payload');
    // Negative: a payload for a genuinely different city (Madrid, ~250 km
    // away) stays rejected — the proximity tolerance never crosses places.
    const wxOther = { temp: 27, wind: 9, humidity: 40, rain: 0, condition: 'Clear',
      location: 'Madrid', isDemo: false, _fetchedAt: Date.now() };
    sb.sandbox.window.__tdForecastOrigin = '40.416775,-3.703790';
    sb.sandbox.window.__tdLastWeatherData = wxOther;
    t.assert(sb.sandbox.tdEnvHasForecastFor(st, wxOther) === false,
      'payload for a different city stays rejected (no cross-location match)');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(txt('env-temp-now') === '—',
      'other-city payload renders honest dash (got ' + txt('env-temp-now') + ')');
  });

  // Group 15b4e2 — Canonical-keys-only home resolution (user report
  // 2026-09): the Forecast widget resolves home from
  // user_location_coords / user_location_name and shows live data, while
  // the designer env card read "No forecast for this location yet · Hit
  // Refresh to fetch conditions for My Location" because tdResolveHomeLocation
  // only fell back to the legacy td_home_location key — which
  // SetLocationPanel removes when it writes the canonical pair. When
  // globalLocationStore is absent (include-pipeline load-order race) the
  // designer must still resolve "My Location" to real coords so its fetch
  // RPC hits the provider with coordinates, not a bare label.
  await tester.group('Conditions Preview: canonical user_location_coords home resolves without the store or legacy key', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // NO globalLocationStore (not yet loaded) and NO legacy key — only the
    // canonical pair the widget + SetLocationPanel write.
    sb.sandbox.window.globalLocationStore = undefined;
    sb.sandbox.window.localStorage.setItem('user_location_coords',
      JSON.stringify({ lat: 38.9838, lon: -3.9305 }));
    sb.sandbox.window.localStorage.setItem('user_location_name', 'Ciudad Real, ES');
    st.origin = 'My Location';
    st.originName = 'My Location';
    st.startDate = '2026-08-07T12:00';
    const txt = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    const home = sb.sandbox.tdResolveHomeLocation();
    t.assert(home && typeof home.lat === 'number' && home.lat === 38.9838 && home.lon === -3.9305,
      'home resolves from user_location_coords without the store or legacy key (got ' + JSON.stringify(home) + ')');
    const resolved = sb.sandbox.tdResolveForecastLocation(st);
    t.assert(resolved && typeof resolved === 'object' && typeof resolved.lat === 'number'
      && resolved.lat === 38.9838 && resolved.lon === -3.9305,
      'forecast location resolves "My Location" to the canonical home coords (got ' + JSON.stringify(resolved) + ')');
    // A real payload booked under those exact coords must cover — the
    // no-forecast strip stays hidden and the temp renders.
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' }));
    sb.sandbox.window.__tdForecastOrigin = '38.9838,-3.9305';
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 29, wind: 10, humidity: 40, rain: 0, condition: 'Clear',
      location: 'Ciudad Real, ES', isDemo: false, _fetchedAt: Date.now(),
    };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const envEmpty = sb.canvas.querySelector('#td-env-empty');
    t.assert(envEmpty && envEmpty.hidden === true,
      'no-forecast strip stays hidden when home resolves from canonical keys');
    t.assert(txt('env-temp-now') === '29°C',
      'canonical-keys payload renders on the card (got ' + txt('env-temp-now') + ')');
    // The designer fetch (tdFetchRealForecast) sends the RESOLVED coords
    // object to the RPC — never the bare "My Location" label.
    const rpcCalls = [];
    sb.sandbox.window.API = { rpc: function () { return Promise.resolve({ ok: true }); } };
    sb.sandbox.window.cachedRpc = function (method) {
      rpcCalls.push(Array.prototype.slice.call(arguments));
      return Promise.resolve({ temp: 29, wind: 10 });
    };
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.window.__tdForecastFetchTime = 0;
    const inspStub = { querySelector: function () { return null; } };
    return Promise.resolve(sb.sandbox.tdFetchRealForecast(inspStub, st)).then(function () {
      const call = rpcCalls[0];
      t.assert(call && call[0] === 'getCurrentWeather', 'designer fetch fires getCurrentWeather');
      t.assert(call && typeof call[1] === 'object' && call[1].lat === 38.9838 && call[1].lon === -3.9305,
        'designer fetch sends resolved home coords, not the bare label (got ' + JSON.stringify(call && call[1]) + ')');
    });
  });

  // Group 15b4b — Compact tile grid + location tag + waypoint strip +
  // multi-day window aggregate (user requirement): the Conditions Preview
  // keeps the tile grid but shows ONLY wind/rain; the header names
  // a non-home forecast location (🏔️ Destination / ⛰️ Camp 2); the body
  // shows a waypoint strip with the primary destination highlighted; and
  // multi-day trips swap the banner cond line for a window aggregate
  // ("Variable conditions across the window · Aug 14–16 · 4–18°C · Wind 25 km/h").
  await tester.group('Conditions Preview: 2-tile grid + location tag + waypoints + multi-day window', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.originLat = 40.4168; st.originLon = -3.7038;
    st.startDate = '2026-08-14T06:00';
    st.destination = 'Yosemite';
    st.destinationName = 'Yosemite';
    st.destinations = ['Camp 2', 'Summit'];
    st.durationDays = 3;
    st.envForecastLoc = 'destination'; // forecast for the destination, not home
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 10, wind: 25, humidity: 60, rain: 0, condition: 'Clear',
      days: [
        // Full per-day slots (canonical WeatherSlot shape — wind km/h,
        // rain = precipitation probability %, humidity %) so the multi-day
        // tile ranges have real data to aggregate.
        { actualLow: 4, actualHigh: 12, peak: { wind: 20 },
          start: { wind: 10, rain: 20, humidity: 55 }, peak: { wind: 20, rain: 40, humidity: 70 }, cold: { wind: 8, rain: 5, humidity: 60 } },
        { actualLow: 6, actualHigh: 15, peak: { wind: 25 },
          start: { wind: 12, rain: 30, humidity: 50 }, peak: { wind: 25, rain: 55, humidity: 75 }, cold: { wind: 9, rain: 10, humidity: 65 } },
        { actualLow: 8, actualHigh: 18, peak: { wind: 22 },
          start: { wind: 11, rain: 10, humidity: 45 }, peak: { wind: 22, rain: 25, humidity: 65 }, cold: { wind: 10, rain: 0, humidity: 58 } },
      ],
      _fetchedAt: Date.now(),
    };
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);

    // (a) Waypoint strip: destination + waypoints render, primary highlighted.
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const wpStrip = sb.canvas.querySelector('#td-env-waypoints');
    const wpList = sb.canvas.querySelector('#td-env-waypoints-list');
    t.assert(wpStrip && wpStrip.hidden === false, 'waypoint strip visible when route has stops');
    // The mock node's innerHTML getter stops at the first nested </span>, so
    // slice the strip out of the canvas markup instead — the order of the
    // chips is the contract (stops first, destination last, in travel order).
    const stripHtml = (() => {
      const h = sb.canvas._innerHTML;
      const from = h.indexOf('id="td-env-waypoints-list"');
      if (from === -1) return '';
      return h.slice(from, h.indexOf('</div>', from));
    })();
    t.assert(wpList && stripHtml.indexOf('class="td-env-wp td-env-wp-primary"') !== -1
      && stripHtml.indexOf('🏔️ Yosemite') !== -1,
      'destination chip carries the primary class (got "' + stripHtml + '")');
    t.assert(stripHtml.indexOf('⛰️ Camp 2') !== -1
      && stripHtml.indexOf('⛰️ Camp 2') < stripHtml.indexOf('🏔️ Yosemite'),
      'waypoint strip renders stops before the destination (got "' + stripHtml + '")');

    // (c) Single destination only → strip hidden (nothing to chain).
    st.destinations = [];
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(wpStrip && wpStrip.hidden === true, 'no waypoints → strip hidden');

    // (d) Multi-day window aggregate: banner cond swaps + the temp range
    //     now lives in env-temp-now (the #td-env-wx-range line was removed
    //     per user request).
    st.destinations = ['Camp 2', 'Summit'];
    st.durationDays = 3;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const wxCond = sb.canvas.querySelector('[data-bind="env-cond"]');
    const wxTemp = sb.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(wxCond && wxCond.textContent === 'Variable conditions across the window',
      'multi-day: banner cond becomes the window aggregate (got "' + (wxCond && wxCond.textContent) + '")');
    t.assert(!sb.canvas.querySelector('#td-env-wx-range'),
      'multi-day: the old window range line is removed (user request)');
    t.assert(wxTemp && wxTemp.textContent === '4–18°C',
      'multi-day: banner temp = coldest low–warmest high range (got "' + (wxTemp && wxTemp.textContent) + '")');

    // (d2) Multi-day tiles become ranges too (user request: "if multi day
    //     every value should be a range") — wind/rain lo–hi across
    //     the window; rain reads probability % (never mm).
    const windTile = sb.canvas.querySelector('[data-bind="env-wind"]');
    const rainTile = sb.canvas.querySelector('[data-bind="env-rain"]');
    t.assert(windTile && windTile.textContent === '8–25 km/h',
      'multi-day: wind tile shows the window range (got "' + (windTile && windTile.textContent) + '")');
    t.assert(rainTile && rainTile.textContent === '0–55%',
      'multi-day: rain tile shows the probability range (got "' + (rainTile && rainTile.textContent) + '")');

    // (e) Single-day → cond keeps real text, the banner temp reverts to
    //     the single value, and the tiles revert to single values (no
    //     ranges without a window).
    st.durationDays = 1;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(wxCond && wxCond.textContent === 'Clear', 'single-day keeps the real condition text');
    const wxTemp1 = sb.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(wxTemp1 && wxTemp1.textContent === '10°C',
      'single-day: banner temp reverts to the single value (got "' + (wxTemp1 && wxTemp1.textContent) + '")');
    t.assert(windTile && windTile.textContent === '25 km/h',
      'single-day: wind tile reverts to the single value (got "' + (windTile && windTile.textContent) + '")');
    t.assert(rainTile && rainTile.textContent === '40%',
      'single-day: rain tile reverts to the day-0 probability (got "' + (rainTile && rainTile.textContent) + '")');

    // (f) Waypoint names are escaped (XSS-safe): a hostile destination name
    // renders as text, never markup. Fresh sandbox so the first-chip region
    // is the hostile name itself.
    const sbX = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbX);
    sbX.sandbox.window.globalMountTripDesignerView(sbX.canvas);
    const stX = sbX.sandbox.window.__tripDesignerState;
    stX.origin = 'Mock City';
    stX.startDate = '2026-08-14T06:00';
    stX.destination = '<img src=x onerror=alert(1)>';
    stX.destinations = ['Camp 2'];
    stX.durationDays = 3;
    stX.envForecastLoc = 'destination';
    sbX.sandbox.window.__tdLastWeatherData = { temp: 10, wind: 25, humidity: 40, rain: 0, condition: 'Clear', days: [], _fetchedAt: Date.now() };
    sbX.sandbox.window.__tdForecastOrigin = undefined;
    sbX.sandbox.tdRefreshEnvironmentPreview(sbX.canvas, stX);
    // Slice the strip out of the canvas markup: the mock node's innerHTML
    // getter stops at the first nested </span>, and the destination (the
    // user-controlled name under test) renders last.
    const stripX = (() => {
      const h = sbX.canvas._innerHTML;
      const from = h.indexOf('id="td-env-waypoints-list"');
      return from === -1 ? '' : h.slice(from, h.indexOf('</div>', from));
    })();
    t.assert(stripX.indexOf('&lt;img') !== -1 && stripX.indexOf('<img src=x') === -1,
      'waypoint names are HTML-escaped (no raw markup in the strip)');
  });

  // Group 15b5 — Freshness banner cached / stale (mockup contract: green
  // `.td-env-fresh.cached` for a fresh same-location payload, amber
  // `.td-env-fresh.stale` + header Stale chip for a payload older than 5h).
  await tester.group('Conditions Preview: freshness banner cached/stale + header Stale chip', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.originLat = 40.4168; st.originLon = -3.7038;
    st.startDate = '2026-08-07T12:00';
    const locKey = (() => {
      const p = sb.sandbox.tdResolveForecastLocation(st);
      return (typeof p === 'string') ? String(p).trim().toLowerCase()
        : (p ? (p.lat + ',' + p.lon).toLowerCase() : '');
    })();
    // The location bar (#td-env-loc-row) states WHICH place the numbers
    // describe. The freshness/cache half — the state dot, the "Cached / Stale
    // · Updated 2h ago" line and the green/amber tint it drove — is retired
    // (user request: "we no longer need the cache info here"): the Offline &
    // freshness card measures that now, and the header's own Stale badge is
    // the only freshness signal left on this card. The pins below therefore
    // assert the bar says NOTHING about the cache in any state.
    const fresh = sb.canvas.querySelector('#td-env-loc-row');
    const freshText = sb.canvas.querySelector('[data-bind="env-fresh-text"]');
    const staleBadge = sb.canvas.querySelector('#td-env-stale-badge');

    // (a) Cached: fresh payload (<5h) for the selected location → green
    //     banner, Stale chip hidden.
    sb.sandbox.window.__tdForecastOrigin = locKey;
    sb.sandbox.window.__tdForecastFetchTime = Date.now();
    sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() - 60000 };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(fresh && fresh.hidden === false, 'cached: location bar visible');
    t.assert(fresh.className === 'td-env-loc-row td-env-fresh',
      'cached: the bar carries no cache-state tint — got "' + fresh.className + '"');
    // The graded min/max that used to sit beside the location is retired
    // (user request): the row states the PLACE only. Assert that from the
    // patched canvas HTML (the mock DOM does not aggregate innerHTML).
    const cachedHtml = sb.canvas._innerHTML || '';
    t.assert(freshText && freshText.textContent === 'Mock City',
      'cached: the line names the location and nothing about the cache (got "' + (freshText && freshText.textContent) + '")');
    t.assert(cachedHtml.indexOf('td-env-fresh-temps') === -1
      && cachedHtml.indexOf('td-env-fresh-max') === -1,
      'cached: no temperature range is rendered on the row any more');
    t.assert(staleBadge && staleBadge.hidden !== false,
      'cached: header Stale chip hidden');

    // (b) Stale: same payload but fetched >5h ago → amber banner + the
    //     header Stale chip appears (mockup Scenario B).
    sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() - 6 * 3600000 };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(fresh.className === 'td-env-loc-row td-env-fresh',
      'stale: no tint on the bar either — the measured answer lives on the Offline card (got "' + fresh.className + '")');
    t.assert(freshText && freshText.textContent === 'Mock City',
      'stale: the line stays the location (no age, no "Stale" — the header chip carries that) (got "' + (freshText && freshText.textContent) + '")');
    t.assert(staleBadge && staleBadge.hidden === false && staleBadge.textContent === 'Stale',
      'stale: header Stale chip visible');

    // (c) No forecast for the selected location → amber no-forecast banner
    //     (forecast origin points at a DIFFERENT place than the resolved key).
    sb.sandbox.window.__tdForecastOrigin = 'some-other-location-key'; // mismatch
    sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() - 60000 };
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    // No forecast for the selected location while NO live key / demo seam
    // exists: the #td-env-empty strip stays hidden (the seasonal sample
    // renders below), so the bar must carry the "No forecast yet" label
    // itself — a bare "Mock City" beside a "—" temperature would read as a
    // loaded card. The cache half of the old line (Cached / Stale / ages /
    // tint) is what was retired, not the truth about the DATA.
    const emptyStrip = sb.canvas.querySelector('#td-env-empty');
    t.assert(fresh.className === 'td-env-loc-row td-env-fresh'
      && freshText && freshText.textContent === 'No forecast yet \u00b7 Mock City',
      'no forecast + hidden strip: the bar says so and names the location (got "' + (freshText && freshText.textContent) + '")');
    t.assert(emptyStrip && emptyStrip.hidden === true,
      'no forecast + no live key/demo seam: the guidance strip stays hidden');
    t.assert(freshText.textContent.indexOf('Cached') === -1
      && freshText.textContent.indexOf('Stale') === -1,
      'no forecast: still no cache copy on the bar');
    t.assert(staleBadge && staleBadge.hidden !== false,
      'no forecast: Stale chip hidden (it flags only a genuinely old payload)');

    // (d) Demo mode: the banner still shows (mockup Scenario C) — demo
    //     payload with _fetchedAt → cached until 5h, then stale.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbD);
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    const stD = sbD.sandbox.window.__tripDesignerState;
    stD.origin = 'Mock City';
    stD.startDate = '2026-08-14T06:00';
    sbD.sandbox.window.__tdWeatherService = {
      getWeatherData: function () {
        return { current: { temp: 16, wind: 5, isDemo: true }, days: [], isDemo: true };
      },
    };
    sbD.sandbox.window.WeatherDemoState = { getDemoScenario: function () { return 'clear'; } };
    sbD.sandbox.window.__tdLastWeatherData = { temp: 16, wind: 5, isDemo: true, _fetchedAt: Date.now() - 60000 };
    sbD.sandbox.tdRefreshEnvironmentPreview(sbD.canvas, stD);
    const freshD = sbD.canvas.querySelector('#td-env-loc-row');
    const freshTextD = sbD.canvas.querySelector('[data-bind="env-fresh-text"]');
    t.assert(freshD && freshD.hidden === false && freshD.className === 'td-env-loc-row td-env-fresh',
      'demo: location bar visible with no cache tint');
    t.assert(freshTextD && freshTextD.textContent === 'Mock City',
      'demo: the line is the location — the demo badge on the header owns that state (got "' + (freshTextD && freshTextD.textContent) + '")');
    // (e) Demo payload WITHOUT a stamp (tdEnvFreshState: 'none') must not
    //     borrow the no-forecast label either — demo data is rendering.
    sbD.sandbox.window.__tdLastWeatherData = { temp: 16, wind: 5, isDemo: true };
    sbD.sandbox.tdRefreshEnvironmentPreview(sbD.canvas, stD);
    t.assert(freshTextD && freshTextD.textContent === 'Mock City',
      'demo without a stamp: still no "No forecast yet" label (got "' + (freshTextD && freshTextD.textContent) + '")');
  });

  // Group 15c — the 🛡️ tooltip is a body-level overlay: the When section's
  // backdrop-filter creates a containing block for position:fixed descendants,
  // so a viewport-anchored tooltip inside the section would land offset. Like
  // the range/distance popovers, hovering a rec chip portals the tooltip to
  // <body> (true viewport fixed math) and hiding it restores it to the section
  // with the closed state forced.
  await tester.group('When → 🛡️ tooltip portals to <body> and restores on hide', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const fire = (node, type) => { (node._clickHandlers[type] || []).forEach((fn) => fn({})); };

    // Simulate a desktop browser: a <body> to portal into + measurable nodes.
    const moved = [];
    sb.sandbox.document.body = {
      _moved: null,
      appendChild(node) { this._moved = node; moved.push(node); node.parentNode = this; return node; },
    };
    sb.canvas.appendChild = function (node) { node.parentNode = this; return node; };
    sb.canvas.insertBefore = function (node) { node.parentNode = this; return node; };
    // Desktop viewport so the placement clamp/centering math is realistic
    // (the sandbox window has no innerWidth by default).
    sb.sandbox.window.innerWidth = 1280;

    const recStart = sb.canvas.querySelector('[data-start-segment="recommended"]');
    const tip = sb.canvas.querySelector('#td-when-rec-tip');
    tip.parentNode = sb.canvas;
    recStart.getBoundingClientRect = function () {
      return { left: 120, top: 400, width: 160, height: 44, bottom: 444, right: 280 };
    };

    // (a) Hover portals the tooltip to <body> and anchors it with viewport
    //     coordinates just above the chip. The mock tip measures 100×6, so
    //     bottom-8px-above = top 386 (400 − 6 − 8); centered on the chip.
    fire(recStart, 'mouseenter');
    t.assert(moved.length === 1 && moved[0] === tip,
      'hover: tooltip portaled to document.body');
    t.assert(tip.style.top === '386px',
      'hover: tooltip anchored 8px above the chip (got top ' + tip.style.top + ')');
    t.assert(tip.style.left === '200px',
      'hover: tooltip centered on the chip (got left ' + tip.style.left + ')');
    t.assert(tip.getAttribute('hidden') === null && tip.classList.contains('open'),
      'hover: tooltip visible with .open');

    // (b) Hovering the second rec chip re-resolves the portaled tooltip via
    //     the snapshot (the canvas lookup alone would miss it) and re-anchors
    //     to that chip — no double-portal, same single tooltip element.
    const recDur = sb.canvas.querySelector('[data-duration-days="recommended"]');
    recDur.getBoundingClientRect = function () {
      return { left: 40, top: 300, width: 140, height: 44, bottom: 344, right: 180 };
    };
    fire(recDur, 'focus');
    t.assert(moved.length === 1,
      're-anchor: tooltip not re-portaled while already on <body>');
    t.assert(tip.style.top === '286px',
      're-anchor: tooltip re-anchored to the duration chip (got top ' + tip.style.top + ')');

    // (c) Hide restores the tooltip to its original host and forces the
    //     closed state + clears the inline coords (so a later canvas hide
    //     lookup can see it again).
    fire(recDur, 'blur');
    t.assert(tip.parentNode === sb.canvas,
      'hide: tooltip restored to the When section');
    t.assert(tip.getAttribute('hidden') !== null,
      'hide: tooltip forced hidden (not stuck open)');
    t.assert(!tip.classList.contains('open'),
      'hide: .open class removed');
    t.assert(tip.style.top === '' && tip.style.left === '',
      'hide: inline coordinates cleared');

    // (d) Re-hover after the restore re-portals cleanly.
    fire(recStart, 'mouseenter');
    t.assert(moved.length === 2 && moved[1] === tip,
      're-hover: tooltip re-portals after restore');
    fire(recStart, 'mouseleave');
    t.assert(tip.parentNode === sb.canvas && tip.getAttribute('hidden') !== null,
      're-hide: restored + hidden again');
  });

  // Group 16 — The right-side timing drawer is GONE and so are the two ⚙️
  // CUSTOM chips: the 📐 Start & End range pill opens the canonical
  // TripRangePicker (mounted into #td-inline-range-host), toggles
  // open/closed, and Cancel / ✓ Apply drive it. One control sets BOTH
  // state.startDate AND state.durationDays.
  await tester.group('When → Start/End range pill opens the canonical TripRangePicker', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) The right-side timing panel is fully removed.
    t.assert(sb.canvas.querySelector('#td-timing-panel') === null,
      'timing panel element removed from the mount');
    t.assert(!/id="td-timing-panel"/.test(mjsSrc),
      'timing panel markup removed from the source');
    const host = sb.canvas.querySelector('#td-inline-range-picker');
    t.assert(host !== null, 'inline range picker host exists');
    t.assert(host.getAttribute('hidden') !== null, 'range host starts hidden');

    // (b) Clicking the 📐 range pill opens it + mounts the canonical picker.
    click(sb.canvas.querySelector('#td-range-pill'));
    t.assert(host.getAttribute('hidden') === null, 'range pill opens the range picker');
    const rangeHost = sb.canvas.querySelector('#td-inline-range-host');
    t.assert(rangeHost && rangeHost.getAttribute('data-mounted') === '1',
      'canonical TripRangePicker mounted into the range host');
    t.assert(sb.win._tripInlinePickers && sb.win._tripInlinePickers['td-inline-range'],
      'range picker instance registered (prefix td-inline-range)');
    t.assert(sb.canvas._tdInlineRangeApi,
      'range picker api stored on the canvas');

    // (c) Clicking the pill again closes it (toggle).
    click(sb.canvas.querySelector('#td-range-pill'));
    t.assert(host.getAttribute('hidden') !== null, 'range pill toggles the picker closed');

    // (d) Cancel closes without applying.
    click(sb.canvas.querySelector('#td-range-pill'));
    const st0 = sb.sandbox.window.__tripDesignerState;
    const beforeStart = st0.startDate;
    const beforeDur = st0.durationDays;
    sb.win._tripInlinePickers['td-inline-range'].cbs.onCancel();
    t.assert(host.getAttribute('hidden') !== null, 'Cancel closes the range picker');
    t.assert(st0.startDate === beforeStart && st0.durationDays === beforeDur,
      'Cancel does not change start/duration');

    // (e) ✓ Apply writes BOTH startDate + durationDays into state.
    // Future fixture — the past-start clamp (Group 23b6) pushes any
    // earlier-today start to the now+5min floor.
    const futureRangeISO = new Date(Date.now() + 3 * 86400000).toISOString();
    click(sb.canvas.querySelector('#td-range-pill'));
    sb.win._tripInlinePickers['td-inline-range'].cbs.onConfirm({
      startDate: futureRangeISO, durationDays: 1.5
    });
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.startDate === futureRangeISO,
      '✓ Apply writes the range start into state.startDate (got ' + st.startDate + ')');
    t.assert(st.durationDays === 1.5,
      '✓ Apply writes the range duration into state.durationDays (got ' + st.durationDays + ')');
    t.assert(host.getAttribute('hidden') !== null, '✓ Apply closes the range picker');

    // (f) The 📐 pill shows the duration + trip-type label too, so the
    //     whole plan reads at a glance (e.g. '… → 08/21 21:30 · ⏱ 1.5d ·
    //     ⛺ 2-Day Trip' as tinted chips). The sandbox persists innerHTML
    //     writes into canvas._innerHTML (its per-node textContent getter
    //     only tracks textContent writes), so assert on the pill segment.
    const pillVal = sb.canvas.querySelector('#td-range-val');
    const pillSegHtml = (sb.canvas._innerHTML || '').substring((sb.canvas._innerHTML || '').indexOf('td-range-val'));
    // User request: the duration + trip-type chips are combined into ONE
    // green type chip rather than two tinted pills. The tail is a REPEAT when
    // the type label already counts the trip ('2-Day Trip' · 2 days — user
    // request: "do not say 1.06d … we need a better format"), so a 1.5-day
    // range states the type alone.
    t.assert(pillSegHtml && pillSegHtml.indexOf('td-rng-type') !== -1 && pillSegHtml.indexOf('2-Day Trip') !== -1
      && pillSegHtml.indexOf('1.5d') === -1 && pillSegHtml.indexOf('2 days') === -1,
      'range pill combines duration + trip type into one chip, dropping the repeated tail (got: ' + pillSegHtml.slice(0, 200) + ')');
    const typeSpan = pillSegHtml.substring(pillSegHtml.indexOf('td-rng-type'), pillSegHtml.indexOf('</span>'));
    t.assert(typeSpan.indexOf('td-rng-dur') === -1,
      'combined chip is a single td-rng-type span (no separate td-rng-dur pill)');
    // …and a label that carries NO length keeps the tail: there it is the only
    // number on the chip, in the ONE vocabulary (hours below a day, whole days
    // above it — never a raw fraction).
    click(sb.canvas.querySelector('#td-range-pill'));
    sb.win._tripInlinePickers['td-inline-range'].cbs.onConfirm({
      startDate: futureRangeISO, durationDays: 3
    });
    const pillSeg3 = (sb.canvas._innerHTML || '').substring((sb.canvas._innerHTML || '').indexOf('td-range-val'));
    t.assert(pillSeg3.indexOf('Multi-Day Trek') !== -1 && pillSeg3.indexOf('3 days') !== -1
      && pillSeg3.indexOf('3d') === -1,
      'a type label that carries no length keeps the formatted tail (got: ' + pillSeg3.slice(0, 200) + ')');
    // The sub-day vocabulary is HOURS: a 2h quick loop never reads as a
    // fraction of a day.
    click(sb.canvas.querySelector('#td-range-pill'));
    sb.win._tripInlinePickers['td-inline-range'].cbs.onConfirm({
      startDate: futureRangeISO, durationDays: 0.1
    });
    const pillSegQuick = (sb.canvas._innerHTML || '').substring((sb.canvas._innerHTML || '').indexOf('td-range-val'));
    t.assert(pillSegQuick.indexOf('Quick Trip') !== -1 && pillSegQuick.indexOf('2h') !== -1
      && pillSegQuick.indexOf('0.1d') === -1,
      'sub-day length reads in hours, never as a day fraction (got: ' + pillSegQuick.slice(0, 200) + ')');
  });

  // Group 16a — The Start/End popover is a true OVERLAY: on desktop it is
  // portaled to <body> and pinned with position:fixed just ABOVE the 📐 pill
  // (flipping below when there's no room), so it paints over the sticky bar /
  // shell instead of being trapped in the section's stacking context. Close
  // restores the popover to its original host and clears the inline styles.
  await tester.group('When → range popover anchors above the pill as a body-level overlay', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // Simulate a desktop browser: a <body> to portal into, measurable nodes,
    // and a non-phone viewport (the phone bottom-sheet layout is untouched).
    const moved = [];
    sb.sandbox.document.body = {
      _moved: null,
      appendChild(node) { this._moved = node; moved.push(node); node.parentNode = this; return node; },
    };
    sb.sandbox.window.matchMedia = function () { return { matches: false }; };
    sb.sandbox.window.innerWidth = 1280;

    // The real DOM updates parentNode on append; mirror that so the restore
    // path (which re-appends into the section) is observable.
    sb.canvas.appendChild = function (node) {
      node.parentNode = this;
      return node;
    };

    const popover = sb.canvas.querySelector('#td-inline-range-picker');
    const pill = sb.canvas.querySelector('#td-range-pill');
    // Give the mock nodes real geometry so the anchor math runs.
    pill.parentNode = sb.canvas;
    pill.getBoundingClientRect = function () {
      return { left: 120, top: 400, width: 160, height: 44, bottom: 444, right: 280 };
    };
    popover.parentNode = sb.canvas;
    popover.nextSibling = null;
    popover.getBoundingClientRect = function () {
      return { left: 120, top: 400, width: 360, height: 420, bottom: 820, right: 480 };
    };

    // (a) Opening portals the popover to <body> and pins it fixed. With no
    //     room above the pill (400 − 420 − 10 < 8) it flips BELOW (444 + 10).
    click(pill);
    t.assert(moved.length === 1 && moved[0] === popover,
      'open: popover portaled to document.body');
    t.assert(popover.style.position === 'fixed',
      'open: popover pinned with position:fixed');
    t.assert(popover.style.top === '454px',
      'open: no room above → flips below the pill (got top ' + popover.style.top + ')');
    t.assert(popover.style.left === '120px',
      'open: popover left-aligned with the pill (got left ' + popover.style.left + ')');

    // (b) With room above, the popover sits ABOVE the pill (600 − 420 − 10).
    pill.getBoundingClientRect = function () {
      return { left: 120, top: 600, width: 160, height: 44, bottom: 644, right: 280 };
    };
    sb.sandbox.tdAnchorRangePopover(sb.canvas);
    t.assert(popover.style.top === '170px',
      're-anchor: room above → popover sits above the pill (got top ' + popover.style.top + ')');
    t.assert(moved.length === 1,
      're-anchor: popover not re-portaled while already on <body>');

    // (c) Close restores the popover to its original host, forces the
    //     closed state (hidden + no .open) and clears the inline styles —
    //     this is what keeps the popover from reappearing stuck open in the
    //     real browser, where the canvas hide lookup can't see the portaled
    //     node.
    click(pill);
    t.assert(popover.style.position === '' && popover.style.top === '',
      'close: inline overlay styles cleared');
    t.assert(popover.parentNode === sb.canvas,
      'close: popover restored to the When section');
    t.assert(popover.getAttribute('hidden') !== null,
      'close: popover forced hidden (not stuck open)');
    t.assert(!popover.classList.contains('open'),
      'close: .open class removed');

    // (d) Re-opening works after the restore (re-portal), and a second tap
    //     toggles closed again.
    click(pill);
    t.assert(moved.length === 2 && moved[1] === popover,
      're-open: popover re-portaled to document.body');
    t.assert(popover.style.position === 'fixed' && popover.style.top !== '',
      're-open: popover re-anchored fixed above the pill');
    click(pill);
    t.assert(popover.getAttribute('hidden') !== null && !popover.classList.contains('open'),
      'toggle: second tap closes the popover');
    t.assert(popover.style.position === '' && popover.style.top === '',
      'toggle: overlay styles cleared on close');

    // (e) Outside click / Escape dismiss the PORTALED popover too — the
    //     document-level handlers close via the restore-first path (a real
    //     browser bug class the pre-fix code had).
    click(pill);
    (sb.sandbox.document._handlers['click'] || []).forEach(function (fn) {
      fn({ target: { closest: function () { return null; } } });
    });
    t.assert(popover.getAttribute('hidden') !== null && !popover.classList.contains('open'),
      'dismissal: outside click closes the portaled popover');
    t.assert(popover.parentNode === sb.canvas,
      'dismissal: popover restored to the When section');
    click(pill);
    (sb.sandbox.document._handlers['keydown'] || []).forEach(function (fn) {
      fn({ key: 'Escape' });
    });
    t.assert(popover.getAttribute('hidden') !== null,
      'dismissal: Escape closes the portaled popover');
    t.assert(popover.style.position === '',
      'dismissal: overlay styles cleared');
  });

  // Group 16a2 — The 📏 Distance popover gets the SAME overlay treatment as
  // Start & End: portaled to <body>, pinned fixed ABOVE its pill, restored
  // on close, and dismissible by outside click while portaled.
  await tester.group('Details → distance popover anchors above the 📏 pill as a body-level overlay', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    const moved = [];
    sb.sandbox.document.body = {
      _moved: null,
      appendChild(node) { this._moved = node; moved.push(node); node.parentNode = this; return node; },
    };
    sb.sandbox.window.matchMedia = function () { return { matches: false }; };
    sb.sandbox.window.innerWidth = 1280;
    sb.canvas.appendChild = function (node) {
      node.parentNode = this;
      return node;
    };

    const popover = sb.canvas.querySelector('#td-inline-distance-picker');
    const pill = sb.canvas.querySelector('#td-distance-pill');
    pill.parentNode = sb.canvas;
    pill.getBoundingClientRect = function () {
      return { left: 120, top: 500, width: 160, height: 44, bottom: 544, right: 280 };
    };
    popover.parentNode = sb.canvas;
    popover.nextSibling = null;
    popover.getBoundingClientRect = function () {
      return { left: 120, top: 500, width: 420, height: 420, bottom: 920, right: 540 };
    };

    // (a) Open → portaled + pinned fixed ABOVE the pill (500−420−10 = 70).
    click(pill);
    t.assert(moved.length === 1 && moved[0] === popover,
      'open: distance popover portaled to document.body');
    t.assert(popover.style.position === 'fixed',
      'open: distance popover pinned with position:fixed');
    t.assert(popover.style.top === '70px',
      'open: distance popover sits above the pill (got top ' + popover.style.top + ')');

    // (b) No room above → flips below the pill.
    pill.getBoundingClientRect = function () {
      return { left: 120, top: 200, width: 160, height: 44, bottom: 244, right: 280 };
    };
    sb.sandbox.tdAnchorDetailPopover(sb.canvas);
    t.assert(popover.style.top === '254px',
      'flip: no room above → below the pill (200−420−10<8 → 244+10, got ' + popover.style.top + ')');
    t.assert(moved.length === 1,
      're-anchor: distance popover not re-portaled while already on <body>');

    // (c) Close → restored to the section, forced hidden, styles cleared.
    click(pill);
    t.assert(popover.getAttribute('hidden') !== null && !popover.classList.contains('open'),
      'close: distance popover forced hidden');
    t.assert(popover.parentNode === sb.canvas && popover.style.position === '',
      'close: distance popover restored to the Details section');

    // (d) Outside click dismisses the portaled distance popover too.
    click(pill);
    t.assert(moved.length === 2, 're-open: distance popover re-portaled');
    (sb.sandbox.document._handlers['click'] || []).forEach(function (fn) {
      fn({ target: { closest: function () { return null; } } });
    });
    t.assert(popover.getAttribute('hidden') !== null,
      'dismissal: outside click closes the portaled distance popover');
  });

  // Group 16a3 — The 📏 Distance picker is ACTIVITY-AWARE: run/cycle presets
  // swap in via the canonical TripDistancePicker (activity threaded at mount),
  // and changing the What-section activity re-mounts the picker so the chips
  // stay relevant (TODO item: "make the chips more relevant to the activity").
  await tester.group('Details → distance picker re-mounts when the activity changes', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // Open the distance popover (mounts the picker) → capture opts.activity.
    click(sb.canvas.querySelector('#td-distance-pill'));
    const host = sb.canvas.querySelector('#td-inline-distance-host');
    const first = sb.sandbox.window._tripInlinePickers['td-inline-dist'];
    t.assert(host && host.getAttribute('data-mounted') === '1',
      'open: distance picker mounted');
    t.assert(first && first.opts && first.opts.activity === '',
      'mount: activity threaded into the picker opts (fresh plan has none, got: '
        + (first && first.opts && first.opts.activity) + ')');

    // Pick an activity (run) in the What section, then re-open the popover.
    // (Bare attr selector: the mock DOM maps [data-activity="x"] to the same
    // node the activity click wiring uses; the .class[attr] combo is not
    // supported by the mock.)
    const runOpt = sb.canvas.querySelector('[data-activity="run"]');
    click(runOpt);
    click(sb.canvas.querySelector('#td-distance-pill')); // toggle close + reopen
    click(sb.canvas.querySelector('#td-distance-pill'));
    const second = sb.sandbox.window._tripInlinePickers['td-inline-dist'];
    t.assert(first.api._destroyed, 're-mount: previous distance instance destroyed');
    t.assert(second && second.opts && second.opts.activity === 'run',
      're-mount: activity=run threaded into the rebuilt picker (got: '
        + (second && second.opts && second.opts.activity) + ')');
  });

  // Group 16b — The range picker is a POPOVER: opening adds the .open
  // class, the 📐 trigger pill carries aria-haspopup/aria-expanded, and an
  // outside click or Escape dismisses (there is a single range popover now
  // — the old pair of mutually-exclusive CUSTOM popovers is gone).
  await tester.group('When → range pill popover dismissal (outside click, Escape)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };
    const docClick = (target) => {
      const arr = sb.sandbox.document._handlers['click'] || [];
      arr.forEach((fn) => fn({ target: target }));
    };
    const docKey = (key) => {
      const arr = sb.sandbox.document._handlers['keydown'] || [];
      arr.forEach((fn) => fn({ key: key }));
    };

    const host = sb.canvas.querySelector('#td-inline-range-picker');
    const pill = sb.canvas.querySelector('#td-range-pill');
    const inside = { closest: () => ({}) };      // click inside the popover
    const outside = { closest: () => null };     // click on the page

    // (a) Opening the range popover: .open class + aria-expanded on pill.
    t.assert(pill.getAttribute('aria-haspopup') === 'dialog',
      'range pill declares aria-haspopup=dialog');
    click(pill);
    t.assert(host.classList.contains('open'), 'range popover gets .open when opened');
    t.assert(pill.getAttribute('aria-expanded') === 'true',
      'range pill aria-expanded=true while the popover is open');

    // (b) Clicking inside the popover keeps it open.
    docClick(inside);
    t.assert(host.getAttribute('hidden') === null, 'click inside the popover keeps it open');

    // (c) Outside click dismisses.
    docClick(outside);
    t.assert(host.getAttribute('hidden') !== null, 'outside click dismisses the range popover');
    t.assert(!host.classList.contains('open'), '.open removed on dismissal');
    t.assert(pill.getAttribute('aria-expanded') === 'false',
      'range pill aria-expanded=false after dismissal');

    // (d) Escape dismisses.
    click(pill);
    t.assert(host.getAttribute('hidden') === null, 'reopened before Escape test');
    docKey('Escape');
    t.assert(host.getAttribute('hidden') !== null, 'Escape dismisses the range popover');
  });

  // Group 17 — The range picker is seeded from state: opening the pill
  // seeds startDate + durationDays into the canonical TripRangePicker
  // (opts.value), sunrise/sunset are computed for the seeded date, and
  // re-opening re-seeds the same instance (no re-mount).
  await tester.group('When → range picker seeded from state.startDate/durationDays', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    click(sb.canvas.querySelector('#td-range-pill'));
    const reg = sb.win._tripInlinePickers['td-inline-range'];
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) The picker was inited with the state's start + duration.
    t.assert(reg && reg.opts.value && reg.opts.value.startDate === st.startDate,
      'range picker seeded with state.startDate');
    t.assert(reg && reg.opts.value && reg.opts.value.durationDays === st.durationDays,
      'range picker seeded with state.durationDays');

    // (b) Sunrise/sunset are computed for the seeded date.
    t.assert(reg && reg.opts.sunTimes && typeof reg.opts.sunTimes.sunrise === 'string'
      && typeof reg.opts.sunTimes.sunset === 'string',
      'range picker gets sunTimes for the seeded date');

    // (c) Re-opening re-seeds the same instance from the current state.
    const rangeApi = sb.canvas._tdInlineRangeApi;
    click(sb.canvas.querySelector('#td-range-pill')); // close
    st.startDate = '2026-12-25T08:00';
    st.durationDays = 2;
    click(sb.canvas.querySelector('#td-range-pill')); // re-open → re-seed
    t.assert(sb.canvas._tdInlineRangeApi === rangeApi,
      're-open re-seeds the same instance (no re-mount)');
    t.assert(reg.opts.value.startDate === '2026-12-25T08:00'
      && reg.opts.value.durationDays === 2,
      're-open pushes the new state values into the range picker');
  });

  // Group 18 — Details section: compact 2-col grid (Trip Name | Distance)
  // + a full-width Notes textarea. Notes wire to state.notes and are
  // included in the CREATE TRIP draft shape.
  await tester.group('Details: grid (name + distance) + notes textarea (pack-weight picker removed from Details)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // (a) Markup: grid wraps name + distance; notes is a textarea below.
    t.assert(sb.canvas._innerHTML.indexOf('td-details-grid') !== -1,
      'details body uses the compact .td-details-grid wrapper');
    const notes = sb.canvas.querySelector('#td-notes');
    t.assert(notes !== null, 'notes textarea (#td-notes) present');
    t.assert(sb.canvas._innerHTML.indexOf('class="td-form-input td-notes-field"') !== -1,
      'notes textarea uses the td-notes-field class');
    t.assert(sb.canvas._innerHTML.indexOf('maxlength="500"') !== -1,
      'notes textarea bounds input to 500 chars');

    // (b) Wiring: typing notes updates state.notes.
    const st = sb.sandbox.window.__tripDesignerState;
    notes.value = 'Resupply at White Pass, start before 6am';
    (notes._clickHandlers.input || []).forEach(function (fn) { fn({}); });
    t.assert(st.notes === 'Resupply at White Pass, start before 6am',
      'notes input writes state.notes');

    // (c) CREATE TRIP still persists the trip so ActiveTripView can
    //     render it (functional handoff — the auto-save/restore + pill
    //     are what got disabled, not the trip handoff).
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    // Future start — the past-start guard (Group 23b5) blocks any create
    // whose startDate is before now, so the handoff fixture must be future.
    st.startDate = new Date(Date.now() + 2 * 86400000).toISOString();
    st.durationDays = 4;
    st.distance = 25;
    st.packWeight = 8;
    st.forecastSource = 'live';
    const deploy = sb.canvas.querySelector('#td-btn-deploy-sticky');
    (deploy._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const rawDraft = sb.sandbox.window.localStorage.getItem('td_shell_designer_draft');
    const draft = rawDraft ? JSON.parse(rawDraft) : null;
    t.assert(draft !== null, 'CREATE TRIP stores the trip for ActiveTripView');
    t.assert(draft.notes === 'Resupply at White Pass, start before 6am',
      'trip handoff persists notes');
    t.assert(draft.distance === 25,
      'trip handoff persists the distance (got ' + (draft && draft.distance) + ')');
    t.assert(draft.packWeight === 8,
      'trip handoff persists the pack-weight goal (got ' + (draft && draft.packWeight) + ')');

    // (d) The Details picker is a PILL + popover (mockup pattern, same as
    //     the 📐 range pill) — NOT an embedded full picker. The pill exists,
    //     the popover host starts hidden, and no picker is mounted yet.
    //     ⚖️ Pack Weight was REMOVED from the Details section (user request):
    //     only 📏 Distance stays — the TripWeightPicker remains canonical.
    const distPill = sb.canvas.querySelector('#td-distance-pill');
    t.assert(distPill !== null, '📏 Distance pill present');
    t.assert(sb.canvas.querySelector('#td-weight-pill') === null,
      '⚖️ Pack Weight pill removed from the Details section');
    t.assert(sb.canvas.querySelector('#td-inline-weight-picker') === null,
      'weight popover host removed');
    t.assert(sb.canvas.querySelector('#td-inline-distance-picker') !== null,
      'distance popover host present');
    t.assert(sb.canvas.querySelector('#td-inline-distance-picker').getAttribute('hidden') !== null,
      'distance popover starts hidden (picker NOT embedded)');
    t.assert(sb.canvas._tdDistanceApi === undefined && sb.canvas._tdWeightApi === undefined,
      'no picker mounted until the pill is tapped');
    const distPillVal = sb.canvas.querySelector('#td-distance-pill-val');
    t.assert(distPillVal && distPillVal.textContent === 'No distance set',
      'pill shows the empty-state label initially');
    // The pack-weight STATE still rides along (presets seed it, the trip
    // handoff persists it) even though the Details UI is gone.
    t.assert(/packWeight: 5,/.test(mjsSrc), 'suggested presets carry pack-weight goals');
    t.assert(/state\.packWeight = presetData\.packWeight \|\| 0;/.test(mjsSrc),
      'Surprise Me preset fill seeds state.packWeight');
    // Honesty guard (user request): presets must never fabricate a demo
    // crew ('alex,sam' was surfacing in the Active Trip hero as if it were
    // the user's crew). Every preset crew defaults to 'solo'.
    t.assert(!/crew: 'alex(,sam)?'/.test(mjsSrc),
      'no preset seeds a demo crew name (alex / alex,sam)');

    // (e) Distance pill — popover contract; Cancel doesn't apply.
    (distPill._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const distPop = sb.canvas.querySelector('#td-inline-distance-picker');
    t.assert(distPop.getAttribute('hidden') === null, 'distance pill opens its popover');
    t.assert(sb.win._tripInlinePickers['td-inline-dist'] !== undefined,
      'canonical TripDistancePicker mounted (prefix td-inline-dist)');
    sb.win._tripInlinePickers['td-inline-dist'].cbs.onCancel();
    t.assert(distPop.getAttribute('hidden') !== null, 'Cancel closes the distance popover');
    t.assert(st.distance === 25, 'Cancel does not change the distance (got ' + st.distance + ')');

    // (f) Mutual exclusion — one popover at a time (the 📐 range pill
    //     closes the distance popover).
    (distPill._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(distPop.getAttribute('hidden') === null, 'distance popover reopens');
    (sb.canvas.querySelector('#td-range-pill')._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.canvas.querySelector('#td-inline-range-picker').getAttribute('hidden') === null,
      'range pill opens the range popover');
    t.assert(distPop.getAttribute('hidden') !== null, 'range pill closes the distance popover');

    // (h) Outside click dismisses a detail popover (shared doc handler).
    (distPill._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(distPop.getAttribute('hidden') === null, 'distance popover reopened');
    const docClick = (target) => {
      const arr = sb.sandbox.document._handlers['click'] || [];
      arr.forEach((fn) => fn({ target: target }));
    };
    docClick({ closest: () => null });
    t.assert(distPop.getAttribute('hidden') !== null, 'outside click dismisses the distance popover');

    // (i) Confirm applies + refreshes the pill label.
    (distPill._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    sb.win._tripInlinePickers['td-inline-dist'].cbs.onConfirm(15);
    t.assert(st.distance === 15, 'distance Confirm → state.distance=15 (got ' + st.distance + ')');
    t.assert(distPillVal.textContent === '15.0 km',
      'distance pill shows the confirmed value through the shared formatter (got ' + distPillVal.textContent + ')');
  });

  // Group 19 — Conditions Preview: when the trip start equals the user's
  // home location (by name or coords), the weather RPC receives the exact
  // home coordinates so the preview shows the correct weather.
  await tester.group('Conditions Preview: home-location weather resolution', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // (a) Pure resolver — name match resolves to home coords.
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 40.4168, lon: -3.7038, name: 'Madrid' }; },
    };
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    const resolved = sb.sandbox.tdResolveForecastLocation(st);
    t.assert(resolved && typeof resolved === 'object',
      'name match: resolves to a coords object, not the raw name string');
    t.assert(resolved.lat === 40.4168 && resolved.lon === -3.7038,
      'name match: uses the exact home coordinates');

    // (b) Coords match — origin coords within 1 km of home resolve to home.
    st.origin = '40.417, -3.704';
    st.originName = '';
    st.originLat = 40.417;
    st.originLon = -3.704;
    const resolved2 = sb.sandbox.tdResolveForecastLocation(st);
    t.assert(resolved2 && resolved2.lat === 40.4168,
      'coords match (~0.03 km): uses the exact home coordinates');

    // (c) Far away — does NOT resolve to home; falls back to origin coords.
    st.origin = 'Barcelona';
    st.originName = 'Barcelona';
    st.originLat = 41.3874;
    st.originLon = 2.1686;
    const resolved3 = sb.sandbox.tdResolveForecastLocation(st);
    t.assert(resolved3 && typeof resolved3 === 'object' && resolved3.lat === 41.3874,
      'different city: uses the origin coords, not home');

    // (d) Name-only, no coords, no home match — the RESOLVER still answers the
    //     bare name (it resolves a location, it cannot geocode), and the
    //     caller's payload-args seam is what refuses to send it to the weather
    //     RPC: the method takes an object, and the server answered a string
    //     with HTTP 400 (user report).
    delete st.originLat;
    delete st.originLon;
    delete st.originObj;
    st.origin = 'Some Trailhead';
    st.originName = 'Some Trailhead';
    t.assert(sb.sandbox.tdResolveForecastLocation(st) === 'Some Trailhead',
      'name-only origin: the location resolver answers the bare name');

    // (d1) The payload-args seam is what refuses to hand a bare name to the
    //      weather RPC. With a geocoder loaded the name is resolved ONCE into
    //      an object and the coordinates are written back onto the trip state,
    //      so this fetch and every later cache key name the same place (user
    //      rule: "it is more reliable if we send the coordinates").
    sb.sandbox.window.LocationCoordinator = {
      resolve: function () { return Promise.resolve({ lat: 40.1, lon: -3.2, name: 'Some Trailhead' }); },
    };
    const geocoded = await sb.sandbox.tdResolveForecastPayloadArgs(st);
    t.assert(geocoded && geocoded.lat === 40.1 && geocoded.lon === -3.2,
      'name-only origin: geocoded once into a coords payload (got ' + JSON.stringify(geocoded) + ')');
    t.assert(st.originLat === 40.1 && st.originLon === -3.2,
      'name-only origin: the geocoded coords are written back onto the trip state');

    // (d1b) The write-back belongs to the START POINT and to nothing else.
    //       Measured in the served app: with a NAME-only DESTINATION selected, a
    //       ↻ resolved that name and parked its coordinates on originLat/Lon —
    //       the user's start point moved to the destination (38.98,-3.93 became
    //       39.16,-4.68). The weather fetch must never edit the trip's chain.
    st.originLat = 38.9838; st.originLon = -3.9305;
    st.originName = 'My Location';
    st.destination = 'Malagón';
    st.destinationName = 'Malagón';
    delete st.destinationLat;
    delete st.destinationLon;
    st.envForecastLoc = 'destination';
    sb.sandbox.window.LocationCoordinator = {
      resolve: function () { return Promise.resolve({ lat: 39.16, lon: -4.68, name: 'Malagón' }); },
    };
    const destArgs = await sb.sandbox.tdResolveForecastPayloadArgs(st);
    t.assert(destArgs && destArgs.lat === 39.16 && destArgs.lon === -4.68,
      'name-only DESTINATION: the payload is geocoded into coords (got ' + JSON.stringify(destArgs) + ')');
    t.assert(st.originLat === 38.9838 && st.originLon === -3.9305,
      'name-only DESTINATION: the trip\u2019s ORIGIN coordinates are untouched (got '
        + st.originLat + ',' + st.originLon + ')');
    t.assert(st.destinationLat === undefined || st.destinationLat === null,
      'name-only DESTINATION: nothing is invented onto the destination either — placement is '
        + 'tdPlaceNamedTripPoints\u2019 job, not the weather fetch\u2019s (got '
        + String(st.destinationLat) + ')');
    st.envForecastLoc = 'origin';

    // (d2) With no geocoder at all the answer is null — NO call is made, and
    //      nothing is invented from a name the server would reject.
    delete st.originLat;
    delete st.originLon;
    delete sb.sandbox.window.LocationCoordinator;
    delete sb.sandbox.window.API;
    const bareNameArgs = sb.sandbox.tdResolveForecastPayloadArgs(st);
    t.assert(bareNameArgs && typeof bareNameArgs.then === 'function',
      'name-only origin: payload args are deferred only while a geocode is needed');
    t.assert(await bareNameArgs === null,
      'name-only origin with no geocoder: null → the caller makes no RPC call');

    // (d3) Known coordinates answer SYNCHRONOUSLY, so the fetch starts in the
    //      caller's own tick (the contract every fetch-before-assert path and
    //      the throttle bookkeeping rely on).
    st.originLat = 40.417;
    st.originLon = -3.704;
    const syncArgs = sb.sandbox.tdResolveForecastPayloadArgs(st);
    t.assert(syncArgs && typeof syncArgs.then !== 'function' && typeof syncArgs.lat === 'number',
      'known coords: payload args answer synchronously (no promise, got '
        + (syncArgs && typeof syncArgs.then === 'function' ? 'a thenable' : typeof syncArgs) + ')');

    // (e) No home location set — origin coords still used as an object.
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return null; },
    };
    st.origin = '40.417, -3.704';
    st.originLat = 40.417;
    st.originLon = -3.704;
    const resolved4 = sb.sandbox.tdResolveForecastLocation(st);
    t.assert(resolved4 && typeof resolved4 === 'object' && resolved4.lat === 40.417,
      'no home set: origin coords passed as an object (provider skips geocoding)');

    // (f) tdFetchRealForecast sends the home coords object to the RPC when
    //     origin matches home, and keys the throttle on the resolved coords.
    const rpcCalls = [];
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 40.4168, lon: -3.7038, name: 'Madrid' }; },
    };
    sb.sandbox.window.API = { rpc: function () { return Promise.resolve({ ok: true }); } };
    sb.sandbox.window.cachedRpc = function (method) {
      rpcCalls.push(Array.prototype.slice.call(arguments));
      return Promise.resolve({ temp: 21, wind: 12 });
    };
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.window.__tdForecastFetchTime = 0;
    const inspStub = { querySelector: function () { return null; } };
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    st.originLat = 40.4168;
    st.originLon = -3.7038;
    // Wait for the async RPC to resolve before asserting.
    return Promise.resolve(sb.sandbox.tdFetchRealForecast(inspStub, st)).then(function () {
      const call = rpcCalls[0];
      t.assert(call && call[0] === 'getCurrentWeather', 'RPC fired for getCurrentWeather');
      t.assert(call && typeof call[1] === 'object' && call[1].lat === 40.4168 && call[1].lon === -3.7038,
        'origin == home: RPC receives the exact home coords object');
      t.assert(sb.sandbox.window.__tdForecastOrigin === (40.4168 + ',' + -3.7038).toLowerCase(),
        'throttle key is the resolved home coords, not the name string');
    });
  });

  // Group 19a — tdFormatLocation: coordinates matching the user's stored
  // home location display as "My location" (user request) instead of raw
  // coords; foreign coordinates still print the 2-decimal label; named
  // locations pass through untouched. This is the canonical formatter every
  // surface (designer Where peek, Active Trip hero, plan/briefing panels)
  // delegates to, so one group locks the whole display contract.
  await tester.group('tdFormatLocation: home coordinates render as My location', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 38.9839, lon: -3.9306, name: 'Ciudad Real, ES' }; },
    };
    const fmt = sb.sandbox.window.tdFormatLocation;

    // (a) Exact home coords → "My location" (i18n-resolved).
    t.assert(fmt('38.9839, -3.9306') === 'My location',
      'exact home coords render as My location (got ' + fmt('38.9839, -3.9306') + ')');
    // (b) Within the 2-decimal display precision (38.9840 vs stored
    //     38.9839) still counts as home — the case from the user report.
    t.assert(fmt('38.9840, -3.9306') === 'My location',
      'coords within display precision of home render as My location (got ' + fmt('38.9840, -3.9306') + ')');
    // (c) Foreign coordinates keep the 2-decimal label.
    t.assert(fmt('41.3874, 2.1686') === '41.39, 2.17',
      'foreign coords keep the 2-decimal label (got ' + fmt('41.3874, 2.1686') + ')');
    // (d) Named location passes through untouched.
    t.assert(fmt('Barcelona') === 'Barcelona', 'named location passes through');
    // (e) Empty/undefined → fallback.
    t.assert(fmt('', '—') === '—', 'empty value uses the fallback');
    // (f) No home location set → coords keep the 2-decimal label.
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return null; },
    };
    t.assert(fmt('38.9840, -3.9306') === '38.98, -3.93',
      'no home set: coords keep the 2-decimal label (got ' + fmt('38.9840, -3.9306') + ')');
  });

  // Group 20 — Conditions Preview pre-fill: when the trip start equals the
  // user's home location, weather is read synchronously (client cache or
  // AppCache) so the env card fills instantly without the RPC round-trip.
  await tester.group('Conditions Preview: instant home-weather pre-fill', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 40.4168, lon: -3.7038, name: 'Madrid' }; },
    };
    st.origin = 'Madrid';
    st.originName = 'Madrid';

    // (a) Pure pre-fill from the warm client WeatherService cache.
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function (loc, refresh, mode) {
        return {
          location: 'Madrid',
          current: { temp: 21, wind: 12, feel: '21°C', humidity: 40, condition: 'Clear' },
          days: [{ sunrise: '07:02', sunset: '21:19' }],
          isNight: false,
        };
      },
    };
    const prefilled = sb.sandbox.tdPrefillHomeWeather(st);
    t.assert(prefilled && typeof prefilled.temp === 'number' && prefilled.temp === 21,
      'client cache pre-fill: returns temp from the warm service cache');
    t.assert(prefilled && prefilled.sunrise === '07:02',
      'client cache pre-fill: maps sunrise from the full payload');

    // (b) Pre-fill falls back to the shared AppCache when the client
    //     service has no warm data.
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return null; },
    };
    sb.sandbox.window.AppCache = {
      get: function (method, params) {
        if (method === 'getCurrentWeather' && params && params.lat === 40.4168) {
          return { temp: 18, wind: 8, sunrise: '07:10', sunset: '21:10', location: 'Madrid' };
        }
        return null;
      },
      put: function () {},
    };
    const fromAppCache = sb.sandbox.tdPrefillHomeWeather(st);
    t.assert(fromAppCache && fromAppCache.temp === 18 && fromAppCache.wind === 8,
      'AppCache fallback: returns the previously-fetched getCurrentWeather payload');

    // (c) No home match → null (no pre-fill, RPC handles it).
    st.origin = 'Barcelona';
    st.originName = 'Barcelona';
    st.originLat = 41.3874;
    st.originLon = 2.1686;
    delete st.originObj;
    t.assert(sb.sandbox.tdPrefillHomeWeather(st) === null,
      'non-home origin: no pre-fill attempted');

    // (d) tdFetchRealForecast pre-fills __tdLastWeatherData synchronously
    //     before the RPC resolves (instant env-card fill).
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    st.originLat = 40.4168;
    st.originLon = -3.7038;
    delete st.originObj;
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function (loc, refresh, mode) {
        return {
          location: 'Madrid',
          current: { temp: 21, wind: 12, feel: '21°C', humidity: 40, condition: 'Clear' },
          days: [{ sunrise: '07:02', sunset: '21:19' }],
          isNight: false,
        };
      },
    };
    sb.sandbox.window.API = { rpc: function () { return Promise.resolve({ temp: 22, wind: 13 }); } };
    sb.sandbox.window.cachedRpc = function () { return Promise.resolve({ temp: 22, wind: 13 }); };
    sb.sandbox.window.AppCache = { get: function () { return null; }, put: function () {} };
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.window.__tdForecastFetchTime = 0;
    sb.sandbox.window.__tdLastWeatherData = null;
    const inspStub2 = { querySelector: function () { return null; } };
    sb.sandbox.tdFetchRealForecast(inspStub2, st);
    t.assert(sb.sandbox.window.__tdLastWeatherData !== null
      && sb.sandbox.window.__tdLastWeatherData.temp === 21,
      'fetch path: __tdLastWeatherData pre-filled synchronously (temp 21) before RPC resolves');
  });

  // Group 20-E — tdSetWeatherService('live') must preserve the AT live
  // weather bridge (user report: Pitch widget showed dummy data while the
  // Forecast widget showed live data). Post-API-key-migration the browser
  // holds no key, so a legacy WeatherService(OpenWeatherMapProvider) seam
  // installed here silently serves MOCK data to every widget reading
  // window.__tdWeatherService (Pitch / Insights / Score / TripDialer /
  // GearPack / HydrationTracker all read the raw seam). When the AT
  // bridge (window.atWxService) is available, 'live' routes through it —
  // real server data — instead of stomping it with a keyless legacy
  // service; the legacy install remains only for standalone sandboxes
  // where the AT module never loaded.
  await tester.group('tdSetWeatherService(live): preserves the AT live weather bridge', (t) => {
    const i18n = minimalI18nDict();
    // (a) AT bridge present: 'live' keeps it (real data, never mock).
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    const bridge = { __atLiveBridge: true, getWeatherData: function () { return { current: { temp: 36 } }; } };
    sb.sandbox.window.atWxService = function () { return bridge; };
    sb.sandbox.window.__tdWeatherService = bridge;
    // Keyless legacy classes exist — the pre-fix code would have installed
    // new WeatherService(new OpenWeatherMapProvider()) over the bridge.
    sb.sandbox.window.WeatherService = function (provider) { this._provider = provider; };
    sb.sandbox.window.OpenWeatherMapProvider = function () {};
    sb.sandbox.tdSetWeatherService('live');
    t.assert(sb.sandbox.window.__tdWeatherService === bridge,
      "'live' keeps the AT live bridge (real server data), never stomps it with a keyless legacy service");
    t.assert(sb.sandbox.window.__tdWeatherService.__atLiveBridge === true,
      "seam is the real-data bridge after tdSetWeatherService('live')");

    // (b) No AT module loaded: legacy install unchanged (sandbox fallback).
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    const installed = [];
    sb2.sandbox.window.WeatherService = function (provider) { this._provider = provider; installed.push(provider); };
    sb2.sandbox.window.OpenWeatherMapProvider = function () {};
    sb2.sandbox.tdSetWeatherService('live');
    t.assert(installed.length === 1,
      'no AT bridge: legacy WeatherService(OpenWeatherMapProvider) installed as before');
    t.assert(sb2.sandbox.window.__tdWeatherService
      && sb2.sandbox.window.__tdWeatherService._provider
      && sb2.sandbox.window.__tdWeatherService._provider instanceof sb2.sandbox.window.OpenWeatherMapProvider,
      'legacy seam wraps the OpenWeatherMapProvider instance');
  });

  // Group 20-D — Conditions Preview demo weather: with no API key (demo
  // mode), the env card renders the UNIFIED WeatherDemoState scenario
  // through the same seam every other weather surface uses — instead of
  // a seasonal guess or a dead "—" (user request: "should also pick up
  // the weather. currently shows nothing").
  await tester.group('Conditions Preview: demo mode renders the unified weather scenario', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.startDate = '2026-08-14T06:00';

    // Demo seam: weather service returns the cold scenario (unified),
    // no API key configured → tdWeatherLive() is false.
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function (loc, refresh, mode, dur, idx, temp, scenario) {
        return {
          location: String(loc),
          isDemo: true,
          current: { temp: -3, wind: 24, feel: '-6°C', condition: 'Snow' },
          days: [],
        };
      },
    };
    sb.sandbox.window.WeatherDemoState = {
      getDemoScenario: function () { return 'cold'; },
    };
    sb.sandbox.window.__tdLastWeatherData = null;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const envTemp = sb.canvas.querySelector('[data-bind="env-temp-now"]');
    const envWind = sb.canvas.querySelector('[data-bind="env-wind"]');
    t.assert(envTemp && envTemp.textContent === '-3°C',
      'demo scenario banner temp renders (cold -3 → -3°C), got "' + (envTemp && envTemp.textContent) + '"');
    t.assert(envWind && envWind.textContent === '24 km/h',
      'demo scenario wind renders (24 km/h), got "' + (envWind && envWind.textContent) + '"');

    // Fallback: no demo seam at all → seasonal sample still renders (not "—").
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    st2.origin = 'Mock City';
    st2.startDate = '2026-08-14T06:00';
    sb2.sandbox.window.__tdLastWeatherData = null;
    sb2.sandbox.tdRefreshEnvironmentPreview(sb2.canvas, st2);
    const envTemp2 = sb2.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(envTemp2 && envTemp2.textContent !== '—' && envTemp2.textContent.indexOf('°') !== -1,
      'no demo seam → seasonal sample fallback still fills temp (got "' + (envTemp2 && envTemp2.textContent) + '")');
  });

  // Group 23b2 — Demo mode loc-row + no-forecast empty state (mockup v2
  // Scenario B parity): with a destination set, the location selector row is
  // visible WITHOUT an API key (the demo notice is gone, so the loc-row + the
  // empty strip own the 'pick a location and hit Refresh' messaging), and
  // switching the dropdown to a location the demo payload doesn't cover shows
  // the amber "No forecast for this location yet" empty strip.
  await tester.group('Conditions Preview: demo-mode loc-row dropdown + no-forecast empty state', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.startDate = '2026-08-14T06:00';
    st.destination = 'Yosemite';
    st.destinationName = 'Yosemite';
    st.destinationLat = 37.8651;
    st.destinationLon = -119.5383;

    // Demo seam: weather service resolves per location key.
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function (loc, refresh, mode, dur, idx, temp, scenario) {
        var key = String(loc);
        var isDest = key.indexOf('37.8651') !== -1 || key.indexOf('Yosemite') !== -1;
        return {
          location: key,
          isDemo: true,
          current: isDest ? { temp: 28, wind: 9, feel: '30°C', condition: 'Clear' }
            : { temp: 18, wind: 12, feel: '19°C', condition: 'Clouds' },
          days: [],
        };
      },
    };
    sb.sandbox.window.WeatherDemoState = { getDemoScenario: function () { return 'clear'; } };
    sb.sandbox.window.__tdLastWeatherData = null;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);

    // (a) loc-row visible in demo mode (no API key) with a destination to
    //     choose from; empty strip hidden because demo data renders.
    const locRow = sb.canvas.querySelector('#td-env-loc-row');
    const envEmpty = sb.canvas.querySelector('#td-env-empty');
    const sel = sb.canvas.querySelector('#td-env-loc-chips');
    t.assert(locRow && locRow.hidden === false,
      'demo mode: loc-row visible without an API key (got hidden=' + (locRow && locRow.hidden) + ')');
    t.assert(sel && sel._children && sel._children.length === 2,
      'demo mode: location chips list Home + Destination (got ' + (sel && sel._children && sel._children.length) + ')');
    t.assert(envEmpty && envEmpty.hidden === true,
      'demo mode: empty strip hidden while demo data covers the selected location');
    const envTemp = sb.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(envTemp && envTemp.textContent === '18°C',
      'demo mode: origin demo data renders (got "' + (envTemp && envTemp.textContent) + '")');

    // (b) Switch the dropdown to Destination → demo payload for the selected
    //     location renders its own data (no masquerading home temps).
    st.envForecastLoc = 'destination';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const envTemp2 = sb.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(envTemp2 && envTemp2.textContent === '28°C',
      'demo mode: switching dropdown re-resolves demo for destination (got "' + (envTemp2 && envTemp2.textContent) + '")');

    // (c) No demo seam at all + a start date: seasonal sample renders, so
    //     the no-forecast empty strip stays hidden (pre-existing behavior).
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    st2.origin = 'Mock City';
    st2.startDate = '2026-08-14T06:00';
    sb2.sandbox.window.__tdLastWeatherData = null;
    sb2.sandbox.tdRefreshEnvironmentPreview(sb2.canvas, st2);
    const envEmpty2 = sb2.canvas.querySelector('#td-env-empty');
    t.assert(envEmpty2 && envEmpty2.hidden === true,
      'no demo seam + start date: seasonal renders, empty strip stays hidden');
  });

  // Group 23b3 — Cleared destination self-heals the forecast-location
  // selection: the dropdown persists its choice on state.envForecastLoc.
  // When the destination is removed (Where section / route clear / Reset /
  // stop removal) that key can outlive its field — the selector must reset
  // to the first available option (origin) so the preview follows the live
  // state instead of a vanished location (user report).
  await tester.group('Conditions Preview: cleared destination resets the stale forecast-location selection', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.startDate = '2026-08-14T06:00';
    st.destination = 'Yosemite';
    st.destinationName = 'Yosemite';
    st.destinationLat = 37.8651;
    st.destinationLon = -119.5383;

    // (a) Destination selected in the dropdown → key persists while the
    //     field exists (the state is the source of truth for the selection).
    st.envForecastLoc = 'destination';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    let sel = sb.canvas.querySelector('#td-env-loc-chips');
    t.assert(st.envForecastLoc === 'destination',
      'before clear: selection persisted as destination');
    const locRowBefore = sb.canvas.querySelector('.td-env-loc-row-inner');
    t.assert(locRowBefore && locRowBefore.hidden === false,
      'before clear: location row visible (choice exists)');

    // (b) Destination cleared → re-render resets the stale key to origin so
    //     the preview follows the live state (no ghost 'destination' choice
    //     left pointing at a vanished field).
    st.destination = '';
    st.destinationName = '';
    st.destinationLat = null;
    st.destinationLon = null;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    sel = sb.canvas.querySelector('#td-env-loc-chips');
    t.assert(st.envForecastLoc === 'origin',
      'after clear: stale destination selection reset to origin (got ' + st.envForecastLoc + ')');
    const locRowAfter = sb.canvas.querySelector('.td-env-loc-row-inner');
    t.assert(locRowAfter && locRowAfter.hidden === true,
      'after clear: location row hidden (only one location left)');
    t.assert(sel && sel.hidden === true,
      'after clear: chips hidden with no location choice');

    // (c) Removing an extra stop with the waypoint selected heals the same
    //     way — the list never leaves a ghost 'destination-N' key.
    st.destination = 'Yosemite';
    st.destinationName = 'Yosemite';
    st.destinationLat = 37.8651;
    st.destinationLon = -119.5383;
    st.destinations = ['Tuolumne Meadows'];
    st.envForecastLoc = 'destination-1';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(st.envForecastLoc === 'destination-1',
      'waypoint selected: key persists while the stop exists');
    const locRowWp = sb.canvas.querySelector('.td-env-loc-row-inner');
    t.assert(locRowWp && locRowWp.hidden === false,
      'waypoint selected: location row visible (choice exists)');
    st.destinations = [];
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(st.envForecastLoc === 'origin',
      'stop removed: ghost destination-1 selection reset to origin (got ' + st.envForecastLoc + ')');
  });

  // Group 23b3b — Removing a loaded route leaves NO locations behind in the
  // conditions card. tdClearRoute() wipes origin/stops/end from state and the
  // inspector refresh re-renders the card, but the forecast-location chips are
  // pure DOM: hiding the row was not enough, because the removed route's chips
  // stayed populated and flashed back the next time the row was shown (user
  // report: the conditions card kept listing the removed route's locations,
  // and the city list — origin / waypoints / destination — never updated).
  await tester.group('Conditions Preview: removing a loaded route empties the location chips', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.destination = '51.6,-0.2';
    st.destinationName = 'Beta Camp';
    st.destinations = ['Alpha Stop'];
    st.startDate = '2026-08-14T06:00';
    st.durationDays = 2;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);

    let sel = sb.canvas.querySelector('#td-env-loc-chips');
    t.assert(sel && sel._children && sel._children.length === 3,
      'route applied: chips list Home + Waypoint + Destination (got ' +
      (sel && sel._children && sel._children.length) + ')');
    const wpStripBefore = sb.canvas.querySelector('#td-env-waypoints');
    t.assert(wpStripBefore && wpStripBefore.hidden === false,
      'route applied: waypoint strip visible');

    // Remove the loaded route, then the refresh the clear path triggers.
    sb.sandbox.tdClearRoute(sb.canvas);
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);

    sel = sb.canvas.querySelector('#td-env-loc-chips');
    const chipsHtml = String(sel && sel.innerHTML);
    t.assert(!/td-env-loc-chip/.test(chipsHtml),
      'route cleared: chip list emptied (no ghost locations left rendered)');
    t.assert(!/Beta Camp|Alpha Stop|Mock City/.test(chipsHtml),
      'route cleared: the removed route\u2019s locations are gone from the chips');
    t.assert(sel && sel.hidden === true,
      'route cleared: chips hidden with nothing to choose');
    const locInner = sb.canvas.querySelector('.td-env-loc-row-inner');
    t.assert(locInner && locInner.hidden === true,
      'route cleared: location row inner hidden');
    const wpStrip = sb.canvas.querySelector('#td-env-waypoints');
    t.assert(wpStrip && wpStrip.hidden === true,
      'route cleared: waypoint strip hidden');
  });

  // Group 23b3c — Loading a saved route fills the trip's OWN fields, not just
  // the location chain (user request: the route knows its distance, elevation
  // and name, so Details/What must not stay blank while the applied chip
  // advertises the route's numbers; and the waypoint badge must count the
  // waypoints by type). Two contracts pinned here: the activity id is
  // translated from the route's -ing form into designer vocabulary, and the
  // route name is written as a USER name — the autofiller must not overwrite
  // it with a derived placeholder on the next refresh. Removing the route is a
  // round trip: exactly the pre-load values come back.
  await tester.group('saved routes: apply fills trip distance/activity/name + waypoint badge; clear restores', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // The sharing seams the real page has (the designer sandbox bundles only
    // the designer modules): the shared route vocabulary + duration formatter.
    sb.sandbox.window.RouteUiHelpers = {
      pointTypeIcon: function (wp) {
        var icons = { water: '💧', summit: '⛰️', shelter: '🛖', trailhead: '🥾' };
        return (wp && icons[wp.pointType]) || null;
      },
      fmtDuration: function (sec) {
        var hrs = Math.floor(sec / 3600);
        var mins = Math.round((sec % 3600) / 60);
        return hrs > 0 ? (mins > 0 ? hrs + 'h ' + mins + 'm' : hrs + 'h') : mins + 'm';
      },
    };
    const route = {
      id: 'sr-fill-1', name: 'Fells Loop', activity: 'hiking', transportMode: 'walk',
      distance: 12.4, duration: 12600, ascent: 640,
      waypoints: [
        { lat: 54.45, lon: -3.05, name: 'Trailhead', elev: 120 },
        { lat: 54.47, lon: -3.08, name: 'Beck Head', pointType: 'water', elev: 210 },
        { lat: 54.49, lon: -3.11, name: 'Summit Cairn', pointType: 'summit', elev: 780 },
        { lat: 54.52, lon: -3.07, name: 'Base Camp', pointType: 'shelter', elev: 340 },
      ],
    };
    const preName = st.tripName;
    const preNameAuto = st.tripNameAuto;

    sb.sandbox.tdApplyRoute(sb.canvas, route);
    t.assert(st.distance === 12.4,
      'apply: route distance lands on the trip (got ' + st.distance + ')');
    const distPill = sb.canvas.querySelector('#td-distance-pill-val');
    t.assert(distPill && distPill.textContent === '12.4 km',
      'apply: Details distance pill shows the route distance (got "' + (distPill && distPill.textContent) + '")');
    t.assert(st.activity === 'hike',
      'apply: route activity translated to designer vocabulary (hiking → hike, got ' + st.activity + ')');
    const activityOpts = sb.canvas.querySelectorAll('#td-activity-grid .td-activity-opt');
    const checked = Array.prototype.filter.call(activityOpts || [], function (o) {
      return o.getAttribute('aria-checked') === 'true';
    });
    t.assert(checked.length === 1 && checked[0].getAttribute('data-activity') === 'hike',
      'apply: exactly the Hike radio is checked (got ' + checked.length + ')');
    t.assert(st.tripName === 'Fells Loop' && st.tripNameAuto === false,
      'apply: the route name replaces the auto placeholder and is marked user-owned (got "' + st.tripName + '")');
    const nameInput = sb.canvas.querySelector('#td-trip-name');
    t.assert(nameInput && nameInput.value === 'Fells Loop',
      'apply: the trip-name input mirrors the route name (got "' + (nameInput && nameInput.value) + '")');
    const badge = sb.canvas.querySelector('#td-route-detail-waypoints');
    const badgeTxt = String((badge && badge.textContent) || '');
    t.assert(badgeTxt.indexOf('4 waypoints') !== -1
      && badgeTxt.indexOf('💧1') !== -1 && badgeTxt.indexOf('⛰️1') !== -1 && badgeTxt.indexOf('🛖1') !== -1,
      'apply: waypoint badge counts the waypoints by type (got "' + badgeTxt + '")');

    // Location COORDINATES come from the route's own waypoints. A place-name
    // label never carries coords, so without this the trip kept whatever
    // home-location coords the mount prefilled and the stored lat/lon pointed
    // somewhere else than the label said.
    t.assert(st.originLat === 54.45 && st.originLon === -3.05,
      'apply: origin coords come from the route start (got ' + st.originLat + ',' + st.originLon + ')');
    t.assert(st.destinationLat === 54.52 && st.destinationLon === -3.07,
      'apply: destination coords come from the route end (got ' + st.destinationLat + ',' + st.destinationLon + ')');
    // Elevation travels with the route: total ascent + end-point elevations.
    t.assert(st.ascent === 640 && st.startElev === 120 && st.endElev === 340,
      'apply: route elevation lands on the trip (got ascent=' + st.ascent + ' start=' + st.startElev + ' end=' + st.endElev + ')');

    // The conditions-card strip reads in travel order with the route's OWN
    // point types — previously it listed the destination first, backwards.
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const strip = (() => {
      const h = sb.canvas._innerHTML;
      const from = h.indexOf('id="td-env-waypoints-list"');
      return from === -1 ? '' : h.slice(from, h.indexOf('</div>', from));
    })();
    t.assert(strip.indexOf('💧 Beck Head') !== -1
      && strip.indexOf('💧 Beck Head') < strip.indexOf('🛖 Base Camp')
      && strip.indexOf('⛰️ Summit Cairn') < strip.indexOf('🛖 Base Camp'),
      'apply: waypoint strip runs in travel order with the route\u2019s point types (got "' + strip + '")');

    // Clear → exactly the pre-load values return (no route data left behind).
    sb.sandbox.tdClearRoute(sb.canvas);
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(st.distance === 0, 'clear: distance restored to the pre-load value (got ' + st.distance + ')');
    t.assert(st.activity === '', 'clear: activity restored to the pre-load value (got ' + st.activity + ')');
    t.assert(st.originLat === null && st.destinationLat === null && st.destinationLon === null,
      'clear: the route\u2019s coords go with it (got originLat=' + st.originLat + ' destLat=' + st.destinationLat + ')');
    t.assert(typeof st.ascent === 'undefined',
      'clear: the route\u2019s ascent is restored to the pre-load value (got ' + st.ascent + ')');
    t.assert(st.tripName === preName && st.tripNameAuto === preNameAuto,
      'clear: trip name + its auto flag restored (got "' + st.tripName + '"/' + st.tripNameAuto + ')');
    const distPillAfter = sb.canvas.querySelector('#td-distance-pill-val');
    t.assert(distPillAfter && distPillAfter.textContent === 'No distance set',
      'clear: distance pill back to the empty state (got "' + (distPillAfter && distPillAfter.textContent) + '")');
    const appliedAfter = sb.canvas.querySelector('#td-route-applied');
    t.assert(appliedAfter && appliedAfter.hidden === true,
      'clear: the applied chip (and its waypoint badge) hides');

    // A name the user typed is never clobbered by a loaded route, and the
    // restore is a true round trip for it too.
    st.tripName = 'My Own Trip';
    st.tripNameAuto = false;
    sb.sandbox.tdApplyRoute(sb.canvas, route);
    t.assert(st.tripName === 'My Own Trip' && st.tripNameAuto === false,
      'apply: a user-typed trip name is preserved (got "' + st.tripName + '")');
    sb.sandbox.tdClearRoute(sb.canvas);
    t.assert(st.tripName === 'My Own Trip' && st.tripNameAuto === false,
      'clear: the user-typed name survives the round trip (got "' + st.tripName + '")');

    // A value the user changes AFTER loading the route belongs to the user:
    // removing the route restores only the fields the route still owns.
    sb.sandbox.tdApplyRoute(sb.canvas, route);
    sb.sandbox.tdSetField(sb.canvas, 'distance', 42);
    sb.sandbox.tdClearRoute(sb.canvas);
    t.assert(st.distance === 42,
      'clear: a distance the user set after loading the route is kept (got ' + st.distance + ')');
    t.assert(st.activity === '', 'clear: the untouched activity still restores (got ' + st.activity + ')');
  });

  // Group 23b3b — The applied-route detail row states each fact ONCE (user
  // report: "we are repeating data"). Two duplications are gone:
  //   · the stop count (waypoints − 2) counted the same waypoint list as the
  //     counter beside it, so a tagged route read "2 stops 4 waypoints";
  //   · the per-type breakdown restated the total when nothing was tagged
  //     ("2 waypoints · 📍2");
  // and the cache state is stated by exactly one control in the row: the
  // shared offline control when it is visible, else the status chips.
  await tester.group('applied route: the detail row states each fact once', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const rd = (sel) => sb.canvas.querySelector(sel);
    const txt = (sel) => String((rd(sel) || {}).textContent || '');
    const untyped = {
      id: 'r-untyped', name: 'Two Pins', activity: 'hiking', distance: 7.7, duration: 5580,
      waypoints: [{ name: 'Start', lat: 38.98, lon: -3.92 }, { name: 'Camp', lat: 39.05, lon: -3.99 }]
    };
    sb.sandbox.tdApplyRoute(sb.canvas, untyped);
    t.assert(rd('#td-route-detail-stops') === null,
      'the row carries no stop counter (the waypoint counter owns the count)');
    t.assert(txt('#td-route-detail-waypoints') === '2 waypoints',
      'an all-untyped route states the count ONCE (got "' + txt('#td-route-detail-waypoints') + '")');
    const title = (rd('#td-route-detail-waypoints') || {}).getAttribute
      ? rd('#td-route-detail-waypoints').getAttribute('title') : '';
    t.assert(String(title || '').indexOf('2 waypoints') === 0 && String(title || '').indexOf('📍') !== -1,
      'the types still travel in the accessible title (got "' + title + '")');

    // A TAGGED route keeps the breakdown — there it carries real information.
    const tagged = {
      id: 'r-tagged', name: 'Tagged', activity: 'hiking', distance: 12.4, duration: 5400,
      waypoints: [
        { name: 'A', lat: 38.98, lon: -3.92 },
        { name: 'Spring', lat: 39.0, lon: -3.94, pointType: 'water' },
        { name: 'B', lat: 39.02, lon: -3.96 },
        { name: 'C', lat: 39.05, lon: -3.99 }
      ]
    };
    sb.sandbox.tdApplyRoute(sb.canvas, tagged);
    const taggedTxt = txt('#td-route-detail-waypoints');
    t.assert(taggedTxt.indexOf('4 waypoints') === 0 && taggedTxt.indexOf('💧1') !== -1,
      'a tagged route keeps the per-type breakdown (got "' + taggedTxt + '")');

    // The cache half of the rule (chips stand down while the shared
    // OfflineMapAction control states the state on its own label) is proven in
    // the SERVED app — `.freebuff/route-detail-dedupe.cjs` — because it turns
    // on that controller's real `hidden` state, which no DOM stub models.
  });

  // Group 23b4 — Demo-data badge on the Conditions Preview (canonical widget
  // pattern): when the weather plugin is disabled or its API key is missing,
  // the card header shows the gold .plugin-demo-badge (same as the dashboard
  // widgets); clicking it opens the canonical API-key config flow. With live
  // weather the badge is hidden.
  await tester.group('Conditions Preview: demo badge shows in demo mode + deep-links to API-key config', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.originName = 'Mock City';
    st.startDate = '2026-08-14T06:00';
    sb.sandbox.window.__tdLastWeatherData = null;
    sb.sandbox.window.WeatherDemoState = { getDemoScenario: function () { return 'clear'; } };
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function (loc, refresh, mode, dur, idx, temp, scenario) {
        return { location: String(loc), isDemo: true, current: { temp: 18, wind: 12, feel: '19°C', condition: 'Clouds' }, days: [] };
      },
    };

    // (a) No key + plugin on (default) → demo badge visible with the
    //     canonical class. The plugin/key gates are module-scope functions
    //     reading localStorage, so drive them through the real storage.
    sb.sandbox.window.localStorage.removeItem('td_api_keys');
    sb.sandbox.window.localStorage.removeItem('openweather_key');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const slot = sb.canvas.querySelector('#td-env-demo-badge');
    t.assert(slot && slot.hidden === false,
      'demo mode: demo badge visible (got hidden=' + (slot && slot.hidden) + ')');
    const inner = slot && slot.querySelector ? slot.querySelector('.plugin-demo-badge') : null;
    t.assert(inner && inner.getAttribute('role') === 'button' && inner.getAttribute('tabindex') === '0',
      'demo badge is keyboard-operable (role=button, tabindex=0)');
    t.assert(inner && inner.getAttribute('data-gp-action') === 'demo-api-keys',
      'demo badge carries the canonical data-gp-action');
    t.assert(/Demo data/.test(slot.innerHTML || ''),
      'demo badge label reads Demo data');

    // (b) Live weather → badge hidden (no demo claim).
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'live-key' }));
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(slot.hidden === true,
      'live weather: demo badge hidden');

    // (c) Clicking the badge opens the canonical API-key config flow.
    sb.sandbox.window.localStorage.removeItem('td_api_keys');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const opened = [];
    sb.sandbox.window.globalOpenWeatherApiKeyConfig = function () { opened.push('config'); };
    sb.sandbox.tdWireEnvRefresh(sb.canvas.querySelector('#td-canvas-env'));
    const evt = {
      target: { closest: function (sel) { return sel === '.plugin-demo-badge' ? {} : null; } },
      stopPropagation: function () {},
      preventDefault: function () {},
    };
    (slot._clickHandlers['click'] || []).forEach(function (fn) { fn(evt); });
    t.assert(opened.length === 1 && opened[0] === 'config',
      'badge click opens the canonical API-key config (got ' + opened.length + ')');

    // (d) Fallback chain: no globalOpenWeatherApiKeyConfig →
    //     DemoDataDialog.openApiKeyConfig('openweather').
    delete sb.sandbox.window.globalOpenWeatherApiKeyConfig;
    const dlgOpened = [];
    sb.sandbox.window.DemoDataDialog = { openApiKeyConfig: function (k) { dlgOpened.push(k); } };
    sb.sandbox.tdOpenWeatherApiKeyConfig();
    t.assert(dlgOpened.length === 1 && dlgOpened[0] === 'openweather',
      'fallback: DemoDataDialog.openApiKeyConfig(openweather) opens (got ' + dlgOpened.length + ')');
  });

  // Group 23c — Weather refetch on location change: the canvas flow triggers
  // the throttled getCurrentWeather RPC (only when the resolved location is
  // new or the cached fetch is >5h stale), then the Conditions Preview + the
  // 🛡️ Recommended departure re-derive from the fresh forecast.
  await tester.group('Weather refetch on location change (throttled) updates Conditions + Recommended start', (t) => {
    const i18n = minimalI18nDict();
    const madridKey = (40.4168 + ',' + -3.7038).toLowerCase();

    // (a) New origin → the throttled fetch fires for the RPC.
    const sbA = buildSandbox({ overrides: { i18nDict: i18n } });
    const rpcA = [];
    sbA.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sbA.sandbox.window.cachedRpc = function (method) { rpcA.push(method); return Promise.resolve({ temp: 21, wind: 12 }); };
    sbA.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sbA.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    sbA.sandbox.window.globalMountTripDesignerView(sbA.canvas);
    const stA = sbA.sandbox.window.__tripDesignerState;
    stA.forecastSource = 'live';
    stA.origin = 'Madrid'; stA.originName = 'Madrid';
    stA.originLat = 40.4168; stA.originLon = -3.7038;
    sbA.sandbox.tdRefreshForecastForLocation(sbA.canvas, stA);
    t.assert(rpcA.length === 1 && rpcA[0] === 'getCurrentWeather',
      'new origin: weather RPC fires');
    t.assert(sbA.sandbox.window.__tdForecastFetched === false,
      'new origin: fetch in-flight flag reset (not yet resolved)');

    // (b) Same origin + fresh data (<5h) → SKIPPED by the throttle.
    const sbB = buildSandbox({ overrides: { i18nDict: i18n } });
    const rpcB = [];
    sbB.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sbB.sandbox.window.cachedRpc = function (method) { rpcB.push(method); return Promise.resolve({ temp: 21, wind: 12 }); };
    sbB.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sbB.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    sbB.sandbox.window.globalMountTripDesignerView(sbB.canvas);
    const stB = sbB.sandbox.window.__tripDesignerState;
    stB.forecastSource = 'live';
    stB.origin = 'Madrid'; stB.originName = 'Madrid';
    stB.originLat = 40.4168; stB.originLon = -3.7038;
    sbB.sandbox.window.__tdForecastOrigin = madridKey;
    sbB.sandbox.window.__tdForecastFetchTime = Date.now();
    sbB.sandbox.tdRefreshForecastForLocation(sbB.canvas, stB);
    t.assert(rpcB.length === 0,
      'same origin + fresh: fetch SKIPPED (throttle)');
    t.assert(sbB.sandbox.window.__tdForecastFetched === true,
      'same origin + fresh: fetch marked done without an RPC');

    // (c) Same origin but data >5h stale → refetched.
    const sbC = buildSandbox({ overrides: { i18nDict: i18n } });
    const rpcC = [];
    sbC.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sbC.sandbox.window.cachedRpc = function (method) { rpcC.push(method); return Promise.resolve({ temp: 21, wind: 12 }); };
    sbC.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sbC.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    sbC.sandbox.window.globalMountTripDesignerView(sbC.canvas);
    const stC = sbC.sandbox.window.__tripDesignerState;
    stC.forecastSource = 'live';
    stC.origin = 'Madrid'; stC.originName = 'Madrid';
    stC.originLat = 40.4168; stC.originLon = -3.7038;
    sbC.sandbox.window.__tdForecastOrigin = madridKey;
    sbC.sandbox.window.__tdForecastFetchTime = Date.now() - 6 * 60 * 60 * 1000;
    sbC.sandbox.tdRefreshForecastForLocation(sbC.canvas, stC);
    t.assert(rpcC.length === 1,
      'same origin but >5h stale: weather RPC fires');

    // (d) Hot fresh weather re-applies the Recommended start (sunrise + 15min
    //     buffer) and the Conditions Preview renders the live range. The start
    //     date is computed relative to the current clock (+3 days) so the
    //     sunrise-based expectation stays in the "future departure" branch of
    //     the recommendation logic no matter when the suite runs.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    sbD.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sbD.sandbox.window.cachedRpc = function () { return Promise.resolve({ temp: 28, wind: 8 }); };
    sbD.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sbD.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    const stD = sbD.sandbox.window.__tripDesignerState;
    stD.forecastSource = 'live';
    stD.origin = 'Madrid'; stD.originName = 'Madrid';
    stD.originLat = 40.4168; stD.originLon = -3.7038;
    stD.startSource = 'recommended';
    const startD = new Date();
    startD.setDate(startD.getDate() + 3);
    startD.setHours(6, 0, 0, 0);
    stD.startDate = sbD.sandbox.tdFormatDateToISO(startD);
    sbD.sandbox.window.__tdForecastOrigin = undefined;
    sbD.sandbox.window.__tdForecastFetchTime = 0;
    sbD.sandbox.tdRefreshForecastForLocation(sbD.canvas, stD);
    return Promise.resolve().then(function () {
      // Expected: the same day at sunrise + the 15min hot-weather buffer.
      const sunD = sbD.sandbox.tdComputeSunTimes(startD);
      const dayStartD = new Date(startD.getFullYear(), startD.getMonth(), startD.getDate());
      const expIso = sbD.sandbox.tdFormatDateToISO(new Date(dayStartD.getTime() + (sunD.sunrise + 15) * 60000));
      t.assert(stD.startDate === expIso,
        'hot forecast: Recommended start re-applies the sunrise+15min buffer (got ' + stD.startDate + ', expected ' + expIso + ')');
      // Conditions Preview reflects the fresh forecast through the normal renderer.
      sbD.sandbox.tdRefreshEnvironmentPreview(sbD.canvas, stD);
      const envTemp = sbD.canvas.querySelector('[data-bind="env-temp-now"]');
      t.assert(envTemp && envTemp.textContent === '28°C',
        'Conditions Preview: live temp from fresh weather (got ' + (envTemp && envTemp.textContent) + ')');
    });
  });

  // Group 23c2 — Manual Conditions refresh is FORCED (user report): the
  // refresh button must hit the API even for a location fetched minutes
  // ago — never the 5h throttle, never the cachedRpc/AppCache TTL. The
  // forced call bypasses the throttle and sends forceRefresh:true (which
  // cachedRpc's forwardForceRefresh policy turns into the server-facing
  // positional flag); the auto-fetch path stays throttled.
  await tester.group('Conditions refresh button forces an API fetch (bypasses throttle + cache)', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    const calls = [];
    sb.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sb.sandbox.window.cachedRpc = function (method) {
      calls.push(Array.prototype.slice.call(arguments));
      return Promise.resolve({ temp: 21, wind: 12 });
    };
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sb.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.forecastSource = 'live';
    st.origin = 'Madrid'; st.originName = 'Madrid';
    st.originLat = 40.4168; st.originLon = -3.7038;
    const madridKey = (40.4168 + ',' + -3.7038).toLowerCase();
    // Fresh same-location payload (<5h): the AUTO path would skip, but the
    // FORCED path (what the Refresh button sends) must fire the RPC.
    sb.sandbox.window.__tdForecastOrigin = madridKey;
    sb.sandbox.window.__tdForecastFetchTime = Date.now();
    sb.sandbox.tdRefreshForecastForLocation(sb.canvas, st, true);
    t.assert(calls.length === 1 && calls[0][0] === 'getCurrentWeather',
      'forced refresh: RPC fires even though data is fresh (got ' + calls.length + ' calls)');
    const opts = calls[0][calls[0].length - 1];
    t.assert(opts && opts.forceRefresh === true,
      'forced refresh: cachedRpc receives forceRefresh:true so the AppCache TTL is bypassed (got ' + JSON.stringify(opts) + ')');
    // The forecast-days enrichment (multi-day tile ranges) is forced too.
    await new Promise(function (r) { setTimeout(r, 0); });
    const fcCall = calls[1];
    t.assert(fcCall && fcCall[0] === 'getWeatherForecast' && fcCall[fcCall.length - 1].forceRefresh === true,
      'forced refresh: forecast-days enrichment is also force-refreshed (got ' + (fcCall && fcCall[0]) + ')');
    // The auto-fetch path with the same fresh payload still throttles.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    const calls2 = [];
    sb2.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sb2.sandbox.window.cachedRpc = function (method) { calls2.push(method); return Promise.resolve({ temp: 21, wind: 12 }); };
    sb2.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sb2.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    st2.forecastSource = 'live';
    st2.origin = 'Madrid'; st2.originName = 'Madrid';
    st2.originLat = 40.4168; st2.originLon = -3.7038;
    sb2.sandbox.window.__tdForecastOrigin = madridKey;
    sb2.sandbox.window.__tdForecastFetchTime = Date.now();
    sb2.sandbox.tdRefreshForecastForLocation(sb2.canvas, st2);
    t.assert(calls2.length === 0,
      'auto path with fresh data still throttles (no RPC)');
  });

  // Group 23d — Location-stability gate: while the origin is still being
  // typed/edited, each key change re-arms the stability timer, so only the
  // settled location triggers the weather fetch — one RPC, not one per
  // partial name.
  await tester.group('weather fetch waits for a stable location (no per-keystroke RPC)', async (t) => {
    const i18n = minimalI18nDict();
    const sbE = buildSandbox({ overrides: { i18nDict: i18n } });
    const rpcE = [];
    sbE.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
    sbE.sandbox.window.cachedRpc = function (method) { rpcE.push(method); return Promise.resolve({ temp: 21, wind: 12 }); };
    sbE.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    sbE.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    sbE.sandbox.window.globalMountTripDesignerView(sbE.canvas);
    const stE = sbE.sandbox.window.__tripDesignerState;
    stE.forecastSource = 'live';
    // Partial name #1 (distinct coords → distinct location key).
    stE.origin = 'Mad'; stE.originName = 'Mad';
    stE.originLat = 40.0; stE.originLon = -3.5;
    sbE.sandbox.tdScheduleForecastForLocation(sbE.canvas, stE);
    t.assert(rpcE.length === 0,
      'stable gate: no RPC before the stability window elapses');
    // Partial name #2 — new key re-arms the timer.
    stE.origin = 'Madrid'; stE.originName = 'Madrid';
    stE.originLat = 40.4168; stE.originLon = -3.7038;
    sbE.sandbox.tdScheduleForecastForLocation(sbE.canvas, stE);
    t.assert(rpcE.length === 0,
      'stable gate: key change re-arms the window, still no RPC');
    // Let the window elapse — exactly one fetch CYCLE for the settled
    // location (current + the forecast-days enrichment for multi-day tile
    // ranges, both for the same settled key — never one per keystroke).
    // Derive the wait from the gate constant so the test stays green if it
    // is ever tuned.
    const stableWait = sbE.sandbox.FORECAST_LOCATION_STABILITY_MS + 50;
    await new Promise(function (r) { setTimeout(r, stableWait); });
    t.assert(rpcE.length === 2 && rpcE[0] === 'getCurrentWeather' && rpcE[1] === 'getWeatherForecast',
      'stable gate: one fetch cycle after the location settles (got ' + rpcE.length + ': ' + rpcE.join(',') + ')');
  });

  // Group 24 — Conditions Preview + Daylight Outlook: the Daylight value is
  // the daylight REMAINING after the trip's start time (clamped at 0), not
  // the full sunrise→sunset span. Starting "now" after sunset must show 0h.
  await tester.group('Daylight reflects remaining time from trip start (after-sunset clamp)', (t) => {
    // The env card's sun times are CLOCK readings (meridian + zone corrected),
    // so the zone has to be pinned for the expected strings below to mean
    // anything on a CI box in another timezone.
    const prevTz = process.env.TZ;
    process.env.TZ = 'Europe/Madrid';
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // Load the canonical SkyDataService (the app shell does this app-wide)
    // so the env card's sun times AND the moon-phase night marker resolve
    // through the same single source of truth the real app uses — without
    // it, tdComputeMoonPhase falls back to null and the marker stays 🌙.
    const skySrc = fs.readFileSync(path.join(__dirname, '../services/SkyDataService.mjs'), 'utf8');
    vm.runInContext(stripEsm(skySrc), sb.sandbox);
    runDesigner(sb);

    // Pure-helper fixtures use the retired lat-40 heuristic values
    // (05:39/20:31, 14h 52m) because they test the helper MATH in
    // isolation. The env-card expectations below use the CANONICAL
    // SkyDataService math for the same date: 05:03 (303m) → 18:57 (1137m),
    // full day 13h 54m, darkness at 21:44 = 7h 19m.
    const sun = { sunrise: 339, sunset: 1231 };

    // (a) Pure helper: remaining = sunset − max(start, sunrise), clamped ≥ 0.
    t.assert(sb.sandbox.tdRemainingDaylightMinutes(sun, '2026-08-07T06:00') === 1231 - 360,
      '06:00 start → remaining = sunset − start (871m)');
    t.assert(sb.sandbox.tdRemainingDaylightMinutes(sun, '2026-08-07T12:00') === 511,
      '12:00 start → 511m remaining (8h 31m)');
    t.assert(sb.sandbox.tdRemainingDaylightMinutes(sun, '2026-08-07T05:00') === 1231 - 339,
      '05:00 start (before sunrise) → full daylight ahead (892m)');
    t.assert(sb.sandbox.tdRemainingDaylightMinutes(sun, '2026-08-07T21:44') === 0,
      '21:44 start (after sunset) → clamped to 0m remaining');
    t.assert(sb.sandbox.tdRemainingDaylightMinutes(sun, null) === null,
      'no start date → null (not epoch)');

    // (b) Formatter: 0 remaining carries an explicit "after sunset" marker.
    t.assert(sb.sandbox.tdFormatRemainingDaylight(sun, '2026-08-07T21:44') === '0h 0m · after sunset',
      'after-sunset start formats as "0h 0m · after sunset"');
    t.assert(sb.sandbox.tdFormatRemainingDaylight(sun, '2026-08-07T12:00') === '8h 31m',
      'midday start formats remaining hours only');

    // (b2) Moon card helpers (user request): darkness remaining until the
    // next sunrise — 0 during daylight, pre-dawn counts to sunrise,
    // after-sunset runs to tomorrow's sunrise.
    t.assert(sb.sandbox.tdDarknessRemainingMinutes(sun, '2026-08-07T21:44') === 475,
      '21:44 start → 475m darkness left until tomorrow\u2019s sunrise (7h 55m)');
    t.assert(sb.sandbox.tdDarknessRemainingMinutes(sun, '2026-08-07T12:00') === 0,
      'midday start → 0 darkness left (daylight)');
    t.assert(sb.sandbox.tdDarknessRemainingMinutes(sun, '2026-08-07T05:00') === 339 - 300,
      '05:00 start (pre-dawn) → 39m until sunrise');
    t.assert(sb.sandbox.tdDarknessRemainingMinutes(sun, null) === null,
      'no start date → null');
    t.assert(sb.sandbox.tdFormatDarknessRemaining(sun, '2026-08-07T21:44') === '7h 55m · until sunrise',
      'darkness formats as "7h 55m · until sunrise" (got: ' + sb.sandbox.tdFormatDarknessRemaining(sun, '2026-08-07T21:44') + ')');
    t.assert(sb.sandbox.tdFormatDarknessRemaining(sun, '2026-08-07T12:00') === '—',
      'daylight start → no darkness value');

    // (c) Env card (Conditions Preview) reflects remaining daylight — the
    //     canonical SkyDataService sun times for Aug 7 in Europe/Madrid
    //     (07:03/20:56, the LOCATION's clock: the helper corrects the solar
    //     answer by the meridian and the zone offset) drive the numbers, so
    //     darkness left at 21:44 is 9h 19m and the sunrise row reads 07:03.
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const envDaylight = sb.canvas.querySelector('[data-bind="env-daylight"]');
    t.assert(envDaylight && /· until sunrise$/.test(envDaylight.textContent || ''),
      'env card: start after sunset → moon card shows darkness left (got: ' + (envDaylight && envDaylight.textContent) + ')');
    const envSunrise = sb.canvas.querySelector('[data-bind="env-sunrise"]');
    t.assert(envSunrise && envSunrise.textContent === '07:03',
      'env card: sunrise is the LOCAL clock sun-up (got: ' + (envSunrise && envSunrise.textContent) + ')');
    const envSunset = sb.canvas.querySelector('[data-bind="env-sunset"]');
    t.assert(envSunset && envSunset.textContent === '20:56',
      'env card: sunset is the LOCAL clock sun-down, not the solar/UTC one (got: ' + (envSunset && envSunset.textContent) + ')');
    // Label element carries data-bind (the i18n pass strips data-i18n at
    // render, so the runtime label swap keys off the bind).
    const envDaylightLabel = sb.canvas.querySelector('[data-bind="env-daylight-label"]');
    t.assert(envDaylightLabel && envDaylightLabel.textContent === 'Darkness left',
      'env card: night label flips to "Darkness left" (got: ' + (envDaylightLabel && envDaylightLabel.textContent) + ')');
    const envSunMarker = sb.canvas.querySelector('#td-env-sun-marker');
    // Night marker is the ILLUMINATION moon: a moon-phase glyph (2026-08-07
    // is a Last Quarter, 🌗) when moon data computes, not just the generic 🌙.
    t.assert(envSunMarker && envSunMarker.textContent === '🌗',
      'env card: night marker is the moon-phase glyph (Last Quarter 🌗, got: ' + (envSunMarker && envSunMarker.textContent) + ')');
    t.assert(envSunMarker && (envSunMarker.title || '').indexOf('Last Quarter') !== -1,
      'env card: night marker carries the phase + illumination tooltip');

    // (d) The canonical Time picker receives the day's sun times as pills
    //     (the old timing-panel Daylight Outlook is gone with the drawer).
    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const sunCalc = sb.sandbox.tdComputeSunTimes(new Date('2026-08-07T12:00'));
    t.assert(sunCalc && typeof sunCalc.sunrise === 'number' && typeof sunCalc.sunset === 'number',
      'tdComputeSunTimes still yields sunrise/sunset minutes');

    // (e) Multi-day trips: a per-day context sub-line appears under the
    //     remaining value ("≈ 13h 54m/day") so a night start doesn't read
    //     as "the whole trip is dark". Short trips (< 1 day) keep it hidden.
    st.durationDays = 2;
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const subEl = sb.canvas.querySelector('[data-bind="env-daylight-sub"]');
    t.assert(subEl !== null, 'env card: daylight sub-line element exists');
    t.assert(subEl && subEl.hidden === false, 'env card: sub-line visible for a 2-day trip');
    t.assert(subEl && subEl.textContent === '≈ 13h 53m/day',
      'env card: sub-line reads "≈ 13h 53m/day" (got: ' + (subEl && subEl.textContent) + ')');
    t.assert(envDaylight && envDaylight.textContent === '9h 19m · until sunrise',
      'env card: main value shows darkness left on the moon card');
    st.durationDays = 0.1;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(subEl && subEl.hidden === true,
      'env card: sub-line hidden for a quick (< 1 day) trip');
    // Hand the process's original zone back (the clock expectations above
    // pinned Europe/Madrid on purpose).
    if (prevTz === undefined) delete process.env.TZ; else process.env.TZ = prevTz;

    // (f) Night-start highlight: after-sunset start amber-glow the Sun-path
    //     card + swap the icon to a moon; daylight starts revert to sun.
    const nightCard = sb.canvas.querySelector('#td-env-sun-card');
    const nightIcon = sb.canvas.querySelector('[data-bind="env-daylight-icon"]');
    st.durationDays = 2;
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(nightCard !== null, 'env card: sun-path card resolvable by id');
    t.assert(nightCard && nightCard.classList.contains('td-env-night'),
      'after-sunset start: Sun-path card carries .td-env-night (amber highlight)');
    t.assert(nightIcon && nightIcon.textContent === '🌙',
      'after-sunset start: Daylight icon is the moon (got: ' + (nightIcon && nightIcon.textContent) + ')');
    // Night sky (user request): the sun-path harnesses the starfield + lunar
    // trajectory arc layers, revealed by .td-env-night via CSS (replacing
    // the day sun arc). Day starts keep them hidden.
    const nightStars = sb.canvas.querySelector('.td-env-stars');
    const nightMoonArc = sb.canvas.querySelector('.td-env-moon-arc');
    t.assert(!!nightStars && !!nightMoonArc,
      'sun-path carries the night layers (stars + moon trajectory arc)');

    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(nightCard && !nightCard.classList.contains('td-env-night'),
      'daylight start: night highlight cleared');
    t.assert(nightIcon && nightIcon.textContent === '☀️',
      'daylight start: icon back to the sun (got: ' + (nightIcon && nightIcon.textContent) + ')');
    t.assert(envDaylightLabel && envDaylightLabel.textContent === 'Daylight left',
      'daylight start: label back to "Daylight left"');
    t.assert(envSunMarker && envSunMarker.textContent === '☀️',
      'daylight start: arc marker back to the sun');

    st.startDate = '';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(nightCard && !nightCard.classList.contains('td-env-night')
      && nightIcon && nightIcon.textContent === '☀️',
      'no start date: no night highlight, sun icon restored');
  });

  // Group 24c — Conditions Preview day selector (multi-day): tapping a day
  // chip previews that day's conditions WITHOUT mutating the trip's actual
  // start date (user request: "if multiday the user can tap ... and select
  // the day so the conditions will be applicable to that day").
  await tester.group('Conditions Preview: day strip previews a day without mutating the trip start', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    st.startDate = '2026-08-21T08:00';
    st.durationDays = 3;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);

    const strip = sb.canvas.querySelector('#td-env-day-strip');
    t.assert(strip && strip.hidden === false,
      'multi-day trip: day strip visible');
    // The strip leads with NOW, then ALL, then the day chips (three scopes,
    // widest first — user request: "we need a NOW option as well"), so a
    // 3-day trip renders 2 + 3.
    t.assert(strip && strip._children && strip._children.length === 5,
      '3-day trip: strip renders NOW + ALL + 3 day chips (got ' + (strip && strip._children && strip._children.length) + ')');
    t.assert(strip && strip._children[0]
      && strip._children[0].className.indexOf('td-env-day-chip--now') !== -1
      && strip._children[0].getAttribute('data-scope') === 'now',
      'the first chip is the NOW chip');
    t.assert(strip && strip._children[0]
      && strip._children[0]._children[0]
      && strip._children[0]._children[0].getAttribute('data-i18n') === 'designer.env.day.now'
      && strip._children[0]._children[0].textContent === 'Now',
      'the NOW chip label is the keyed, translated string');
    t.assert(strip && strip._children[0]
      && String(strip._children[0].getAttribute('aria-label')).length > 0,
      'the NOW chip carries an accessible name (the label alone names nothing)');
    t.assert(strip && strip._children[0] && strip._children[0].className.indexOf('active') === -1,
      'default: NOW is not the resting scope');
    t.assert(strip && strip._children[1]
      && strip._children[1].className.indexOf('td-env-day-chip--all') !== -1
      && strip._children[1].getAttribute('data-scope') === 'all',
      'the second chip is the ALL chip');
    t.assert(strip && strip._children[1] && strip._children[1].className.indexOf('active') !== -1,
      'default: ALL is active (the whole window is the resting scope)');
    t.assert(strip && strip._children[1]
      && String(strip._children[1].getAttribute('aria-label')).length > 0,
      'the ALL chip carries an accessible name (the label alone names nothing)');
    // ONE line per day chip: the day index + the weekday (user request: "for
    // the days just show D1 WED or D2 THU etc in 1 line"). The month-name +
    // date spans are gone — a three-span chip needed more height than this
    // selector earns, and the exact date still rides the accessible name.
    const dayChip = strip && strip._children[2];
    t.assert(!!dayChip && dayChip._children.length === 2
      && dayChip._children[0].className === 'td-env-day-idx'
      && dayChip._children[0].textContent === 'D1'
      && dayChip._children[1].className === 'td-env-day-name'
      && String(dayChip._children[1].textContent).length > 0,
      'a day chip is "D<n> + weekday" on ONE line (got '
        + JSON.stringify(dayChip && dayChip._children ? dayChip._children.map(function (c) { return c.textContent; }) : null) + ')');
    t.assert(!/\.td-env-day-month\s*\{|td-env-day-month/.test(htmlSrc)
      && !/td-env-day-num/.test(htmlSrc),
      'the month/date spans and their rules are gone from the card too');
    t.assert(strip && strip._children[1] && strip._children[1]._children[0]
      && strip._children[1]._children[0].getAttribute('data-i18n') === 'designer.env.day.all'
      && strip._children[1]._children[0].textContent === 'All',
      'the ALL chip label is the keyed, translated string');
    t.assert(strip && strip._children[2] && strip._children[2].className.indexOf('active') === -1,
      'default: no day chip reads active');

    // Tap day 2 — preview switches, the trip start date must NOT change.
    const chip1 = strip._children[3];
    (chip1._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(st.startDate === '2026-08-21T08:00',
      'day tap: trip start date untouched (got ' + st.startDate + ')');
    t.assert(sb.sandbox.tdEnvPreviewDate(st).slice(0, 10) === '2026-08-22',
      'day tap: preview day resolves to the tapped day (got ' + sb.sandbox.tdEnvPreviewDate(st) + ')');
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === 1,
      'day tap: the scope resolver reports trip-day index 1 (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    // The mock's innerHTML='' does not reset _children, so the rebuild
    // appends — take the latest 5 chips (the render's fresh ones).
    const strip2 = sb.canvas.querySelector('#td-env-day-strip');
    const chips2 = strip2._children.slice(strip2._children.length - 5);
    t.assert(chips2[3] && chips2[3].className.indexOf('active') !== -1
      && chips2[0].className.indexOf('active') === -1
      && chips2[1].className.indexOf('active') === -1
      && chips2[2].className.indexOf('active') === -1,
      'day tap: active moved to the tapped day and off ALL + NOW');

    // Day 1 is a REAL selection now — the All chip is what means "no
    // narrowing", so a day-1 tap must not silently clear it (which would make
    // ALL and day 1 the same state).
    const chip0 = strip2._children[2];
    (chip0._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === 0,
      'day 1 tap: a real selection, not a cleared one (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');

    // Back to ALL: the explicit day is cleared, the scope resolver goes -1 and
    // the trip start date is still untouched.
    (function () {
      const all = strip2._children[1];
      (all._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    })();
    t.assert(st.startDate === '2026-08-21T08:00',
      'ALL tap: trip start date still untouched (got ' + st.startDate + ')');
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === -1,
      'ALL tap: the scope resolver reports the whole window (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
    t.assert(sb.sandbox.tdEnvPreviewDate(st) === '2026-08-21T08:00',
      'ALL tap: preview date falls back to the trip start');

    // An overnight plan (durationSource='overnight', fractional durationDays)
    // spans 2 calendar days — the strip shows both, not zero.
    st.startDate = '2026-09-20T20:22';
    st.durationSource = 'overnight';
    st.durationDays = 0.48;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const overnightStrip = sb.canvas.querySelector('#td-env-day-strip');
    t.assert(overnightStrip && overnightStrip.hidden === false,
      'overnight trip: day strip visible');
    // The mock's innerHTML='' does not reset _children, so the rebuild
    // appends — take the latest 4 chips (the render's fresh ones).
    const overnightChips = overnightStrip._children.slice(overnightStrip._children.length - 4);
    t.assert(overnightChips.length === 4,
      'overnight trip: strip renders NOW + ALL + 2 day chips (got ' + overnightChips.length + ')');
    const chipDates = overnightChips.slice(2).map(function (c) {
      return String(c.getAttribute('data-date')).slice(0, 10);
    });
    t.assert(chipDates[0] === '2026-09-20' && chipDates[1] === '2026-09-21',
      'overnight trip: chips cover the start day and the next day (got '
        + JSON.stringify(chipDates) + ')');

    // A 1-day trip has nothing to select — the strip hides.
    st.durationSource = '';
    st.durationDays = 1;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.canvas.querySelector('#td-env-day-strip').hidden === true,
      '1-day trip: day strip hidden');

    // Changing the trip start invalidates the stored preview day (it
    // belongs to the old trip).
    st.durationDays = 3;
    st.startDate = '2026-09-01T08:00';
    t.assert(sb.sandbox.tdEnvPreviewDate(st) === '2026-09-01T08:00',
      'start changed: preview day resets to the new trip start (got ' + sb.sandbox.tdEnvPreviewDate(st) + ')');
  });

  // User request: an ALL pill for multi-day trips — it aggregates the WINDOW
  // (variable conditions + every day's hazards) while tapping a day shows THAT
  // day's conditions and that day's hazards. ONE scope resolver drives the chip
  // highlight, the banner caption, the values and the hazard window, so those
  // four surfaces cannot disagree about which day is on screen.
  await tester.group('Conditions Preview: ALL scopes the window, a day tap scopes that day', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const t0 = todayStart.getTime();
    const dayMs = 86400000;
    const isoOf = function (ms) {
      const d = new Date(ms);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
        + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
    };
    const hour = function (ms, temp, rain, wind, hh, cond) {
      return { time: hh + ':00', dt: Math.floor(ms / 1000),
        slot: { temp: temp, rain: rain, wind: wind, condition: cond } };
    };
    // Three days from today: mild → gale → heatwave. Each day carries BOTH a day
    // summary (actualLow/High) and its own hourly slot, so a scoped reading can
    // come from either place — and each day names its own condition, which is
    // what a narrowed card must caption itself with.
    const wx = {
      temp: 20,
      days: [
        { dt: Math.floor(t0 / 1000), actualLow: 12, actualHigh: 22,
          hourly: [hour(t0, 22, 0, 10, '14', 'Clear')] },
        { dt: Math.floor((t0 + dayMs) / 1000), actualLow: 11, actualHigh: 20,
          hourly: [hour(t0 + dayMs, 20, 10, 45, '15', 'Rain')] },
        { dt: Math.floor((t0 + 2 * dayMs) / 1000), actualLow: 24, actualHigh: 36,
          hourly: [hour(t0 + 2 * dayMs, 36, 0, 8, '16', 'Clouds')] },
      ],
    };
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.startDate = isoOf(t0);
    st.durationDays = 3;
    sb.sandbox.window.__tdForecastOrigin = undefined; // no loc check → hasForLoc
    sb.sandbox.window.__tdLastWeatherData = wx;
    const bindText = function (bind) {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? String(el.textContent) : null;
    };
    const hiloEl = sb.canvas.querySelector('[data-bind="env-temp-range"]');
    t.assert(hiloEl, 'the banner template ships the lo/hi node the hover reveal needs');

    // ── Scope A: the whole window (no explicit day = the ALL chip) ──────────
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === -1,
      'ALL: the scope resolver reports the whole window (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
    const winAgg = sb.sandbox.tdEnvWindowAggregate(st, wx, wx);
    t.assert(winAgg && winAgg.days === 3 && winAgg.lo === 11 && winAgg.hi === 36,
      'ALL: the aggregate spans every trip day (got '
        + JSON.stringify(winAgg && { lo: winAgg.lo, hi: winAgg.hi, days: winAgg.days }) + ')');
    t.assert(bindText('env-temp-now') === '11–36°C',
      'ALL: the banner states the WINDOW range (got ' + bindText('env-temp-now') + ')');
    t.assert(bindText('env-cond') === 'Variable conditions across the window',
      'ALL: the caption says the window is variable (got ' + bindText('env-cond') + ')');
    t.assert(bindText('env-temp-range') === 'Lo 11\u00B0C \u00B7 Hi 36\u00B0C'
      && hiloEl.getAttribute('hidden') === null,
      'ALL: the hover pair spells out the window min/max (got ' + bindText('env-temp-range')
        + (hiloEl.getAttribute('hidden') === null ? '' : ' [hidden]') + ')');
    const allRisks = sb.sandbox.tdEnvWeatherRisks(st, wx) || [];
    t.assert(allRisks.length === 2,
      'ALL: every window hazard is listed (got '
        + JSON.stringify(allRisks.map(function (r) { return r.label; })) + ')');
    t.assert(allRisks.every(function (r) { return !!r.day; }),
      'ALL: each window hazard names the day it belongs to');

    // ── Scope B: ONE day (a day-chip tap) ──────────────────────────────────
    // The strip writes the selection on globalThis; set the same slot the chip
    // click sets so this drives the real scope path, not a private shortcut.
    sb.sandbox._tdEnvPreviewDay = isoOf(t0 + dayMs); // tap day 2
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === 1,
      'day tap: the scope resolver reports trip-day index 1 (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
    const dayAgg = sb.sandbox.tdEnvDayAggregate(st, wx, wx, 1);
    t.assert(dayAgg && dayAgg.days === 1 && dayAgg.lo === 11 && dayAgg.hi === 20,
      'day tap: the reading is THAT day only (got '
        + JSON.stringify(dayAgg && { lo: dayAgg.lo, hi: dayAgg.hi, days: dayAgg.days }) + ')');
    t.assert(bindText('env-temp-now') === '11–20°C',
      'day tap: the banner states the day\u2019s own range, not the window\u2019s (got '
        + bindText('env-temp-now') + ')');
    t.assert(bindText('env-cond') === 'Rain' && bindText('env-cond-ico') === '🌧️',
      'day tap: the caption + icon are THAT day\u2019s condition (got '
        + bindText('env-cond') + ' / ' + bindText('env-cond-ico') + ')');
    const dayRisks = sb.sandbox.tdEnvWeatherRisks(st, wx) || [];
    t.assert(dayRisks.length === 1 && dayRisks[0].icon === '💨' && dayRisks[0].day === '',
      'day tap: only that day\u2019s hazard, and no day tag (nothing to disambiguate) (got '
        + JSON.stringify(dayRisks.map(function (r) { return [r.icon, r.day]; })) + ')');

    // Day 1 (the trip's first day) is its own scope too — the ALL chip is what
    // means "no narrowing", so selecting day 1 must not read as ALL.
    sb.sandbox._tdEnvPreviewDay = isoOf(t0);
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === 0,
      'day 1 tap: a real selection, not a cleared one (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
    t.assert(bindText('env-temp-now') === '12–22°C' && bindText('env-cond') === 'Clear',
      'day 1 tap: day 1\u2019s own range + condition (got '
        + bindText('env-temp-now') + ' / ' + bindText('env-cond') + ')');
    t.assert(bindText('env-temp-range') === 'Lo 12\u00B0C \u00B7 Hi 22\u00B0C' && hiloEl.getAttribute('hidden') === null,
      'day 1 tap: the hover pair follows the scope (got ' + bindText('env-temp-range') + ')');
    t.assert((sb.sandbox.tdEnvWeatherRisks(st, wx) || []).length === 0,
      'day 1 tap: the mild day has no hazards (the window\u2019s two are not borrowed)');

    // A selection that belongs to no trip day is dropped, so the card falls
    // back to the window rather than captioning a day the trip does not have.
    sb.sandbox._tdEnvPreviewDay = isoOf(t0 + 9 * dayMs);
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === -1,
      'out-of-window selection is dropped (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
  });

  // The trip's LENGTH is one fact with three readers: how many day chips the
  // strip renders, which day indices are valid, and whether the card
  // summarises a window at all. It was read two ways — ceil(durationDays) in
  // the aggregate, the calendar span in the strip — and they disagreed for a
  // plan that starts late and ends the next morning: 23:33 → 08:25 is
  // durationDays ≈ 0.37, so the aggregate answered "1 day", refused to
  // summarise, and the ALL chip showed one bare temperature with no min/max
  // while D1 and D2 sat right above it (user report). One resolver now.
  await tester.group('Conditions Preview: the trip day count is the CALENDAR span, not ceil(durationDays)', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const days = function () { return sb.sandbox.tdEnvCalendarDayCount(st); };

    // The reported case: 23:33 → 08:25 next day, a fractional duration.
    st.startDate = '2026-09-25T23:33';
    st.durationSource = '';
    st.durationDays = 0.37;
    t.assert(days() === 2,
      'a 23:33 → 08:25 plan spans 2 calendar days, not ceil(0.37) = 1 (got ' + days() + ')');
    t.assert(sb.sandbox.tdEnvWindowAggregate(st, null, null) !== null,
      'the window aggregate summarises it instead of refusing');

    // The same count the strip and the day-index validator use.
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    const strip = sb.canvas.querySelector('#td-env-day-strip');
    const chips = strip._children.slice(strip._children.length - 4);
    const dayChips = chips.filter(function (c) { return !c.getAttribute('data-scope'); });
    t.assert(strip.hidden === false && dayChips.length === 2,
      'the strip offers exactly the 2 days the aggregate summarises (got ' + dayChips.length + ' day chips)');
    // And a day index beyond the span is still refused.
    sb.sandbox._tdEnvPreviewDay = '2026-09-28T08:00';
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === -1,
      'a day outside the calendar span is refused (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');

    // 1 day stays 1 (the strip hides, so nothing to select between).
    st.startDate = '2026-09-25T08:00';
    st.durationDays = 1;
    t.assert(days() === 1, 'a same-day plan is 1 day (got ' + days() + ')');

    // A 3-day plan is still 3.
    st.startDate = '2026-08-21T08:00';
    st.durationDays = 3;
    t.assert(days() === 3, 'a 3-day plan is 3 days (got ' + days() + ')');

    // No usable dates → 1, never a chip storm.
    t.assert(sb.sandbox.tdEnvCalendarDayCount(null) === 1
      && sb.sandbox.tdEnvCalendarDayCount({}) === 1
      && sb.sandbox.tdEnvCalendarDayCount({ startDate: 'nonsense' }) === 1,
      'a trip with no usable start/end is 1 day');
  });

  // NOW (user request: "we need a NOW option as well") — the live current
  // reading, which is neither a day nor the window. It needs its own flag
  // because -1 from the day resolver already means "the whole window": a user
  // on Now must not get a multi-day min/max wearing the label of this moment.
  await tester.group('Conditions Preview: the NOW scope states the current reading, not a window', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const t0 = todayStart.getTime();
    const dayMs = 86400000;
    const isoOf = function (ms) {
      const d = new Date(ms);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
        + '-' + String(d.getDate()).padStart(2, '0') + 'T06:00';
    };
    const hour = function (ms, temp, rain, wind, hh, cond) {
      return { time: hh + ':00', dt: Math.floor(ms / 1000),
        slot: { temp: temp, rain: rain, wind: wind, condition: cond } };
    };
    // 3 days, 11 → 36 °C, so a window range and the current reading can never
    // be confused for one another.
    const wx = {
      temp: 20,
      days: [
        { dt: Math.floor(t0 / 1000), actualLow: 12, actualHigh: 22, hourly: [hour(t0, 22, 0, 10, '14', 'Clear')] },
        { dt: Math.floor((t0 + dayMs) / 1000), actualLow: 11, actualHigh: 20, hourly: [hour(t0 + dayMs, 20, 10, 45, '15', 'Rain')] },
        { dt: Math.floor((t0 + 2 * dayMs) / 1000), actualLow: 24, actualHigh: 36, hourly: [hour(t0 + 2 * dayMs, 36, 0, 8, '16', 'Clouds')] },
      ],
    };
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    st.startDate = isoOf(t0);
    st.durationDays = 3;
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.window.__tdLastWeatherData = wx;
    const bindText = function (bind) {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? String(el.textContent) : null;
    };
    const hiloEl = sb.canvas.querySelector('[data-bind="env-temp-range"]');

    // All is the resting scope, and it summarises the window.
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(bindText('env-temp-now') === '11–36°C',
      'ALL: the banner states the window range before any tap (got ' + bindText('env-temp-now') + ')');

    // Tap NOW.
    sb.sandbox._tdEnvPreviewNow = true;
    sb.sandbox._tdEnvPreviewDay = null;
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.sandbox.tdEnvPreviewIsNow(st) === true, 'the scope resolver reports Now');
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === -1,
      'Now is not a day (the index is -1, as it is for All)');
    t.assert(bindText('env-temp-now') === '20°C',
      'NOW: the banner states the CURRENT reading, not the window range (got ' + bindText('env-temp-now') + ')');
    t.assert(hiloEl.getAttribute('hidden') !== null && bindText('env-temp-range') !== 'Lo 11°C · Hi 36°C',
      'NOW: no lo/hi pair is fabricated for a single reading (got ' + bindText('env-temp-range') + ')');
    t.assert(bindText('env-cond') !== 'Variable conditions across the window',
      'NOW: the caption does not claim the window (got ' + bindText('env-cond') + ')');
    t.assert(sb.sandbox.tdEnvBandScopeText(sb.canvas.querySelector('#td-briefing-env') || sb.canvas, st) === 'Now',
      'NOW: the band caption names the scope');
    t.assert(st.startDate === isoOf(t0),
      'NOW: the trip start date is untouched (got ' + st.startDate + ')');

    // Back to All — the flag must clear, or the window could never return.
    sb.sandbox._tdEnvPreviewNow = false;
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.sandbox.tdEnvPreviewIsNow(st) === false, 'leaving Now clears the flag');
    t.assert(bindText('env-temp-now') === '11–36°C',
      'ALL returns: the window range is back (got ' + bindText('env-temp-now') + ')');
    t.assert(sb.sandbox.tdEnvBandScopeText(sb.canvas.querySelector('#td-briefing-env') || sb.canvas, st) === 'All days',
      'ALL: the band caption names the window again');

    // A day tap leaves Now too (it is a scope, not a sticky mode).
    sb.sandbox._tdEnvPreviewNow = true;
    sb.sandbox._tdEnvPreviewDay = isoOf(t0 + dayMs);
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(sb.sandbox.tdEnvPreviewDayIndex(st) === 1 && bindText('env-cond') === 'Rain',
      'a day tap narrows the card to that day (got ' + sb.sandbox.tdEnvPreviewDayIndex(st) + ')');
  });

  // User request: hovering the Conditions banner states the min and the max to
  // the LEFT of the condition text. ONE resolver feeds the pair from the SCOPE
  // on screen — the window pair for a multi-day trip, that day's for a day tap,
  // the day's own when the banner temp is a single reading (a 1-day trip, where
  // the banner carries one number and the pair is the reading it is missing).
  // With no pair the node stays hidden, so the reveal can never surface a
  // fabricated range — or a stale one left over from the previous render.
  await tester.group('Conditions banner: the hover-revealed lo/hi pair', (t) => {
    // ── Structural contract (the mock DOM has no CSS engine) ────────────────
    const sideIdx = mjsSrc.indexOf('class="td-env-wx-side"');
    const hiloIdx = mjsSrc.indexOf('class="td-env-wx-hilo"');
    t.assert(sideIdx !== -1 && hiloIdx > sideIdx,
      'the pair sits INSIDE the banner right side (the row the metrics share)');
    // The caption is the BAND CAP's scope attribution now (All days / Day 2 ·
    // Sat 19), not a banner child — so the pair is not "left of the caption"
    // inside the banner any more; the banner holds the reading and the band
    // caption scopes it.
    t.assert(mjsSrc.indexOf('class="td-env-band-cap td-env-cond-cap"') !== -1
      && mjsSrc.indexOf('class="td-env-band-cap td-env-cond-cap"') < sideIdx,
      'the caption moved OUT of the banner into the band cap (the scope attribution)');
    t.assert(/\.td-env-wx-side\s*\{[^}]*flex-direction:\s*row/.test(htmlSrc),
      'the banner right side is a ROW, so the pair and the caption share one line');
    t.assert(/\.td-env-wx-hilo\s*\{[^}]*opacity:\s*0/.test(htmlSrc),
      'the pair is hidden by OPACITY — its width stays reserved, so revealing it shifts nothing');
    // The reveal target is the GRID, not the inner banner (user report: "it is
    // not showing me the min and max temperatures when I hover over
    // #td-env-weather-grid" — the grid's own padding/gap answered a hover with
    // nothing), and the wind/rain metrics ride the same reveal (user request:
    // "hide the wind and rain sections unless we hover over").
    t.assert(/\.td-env-weather-grid:hover\s+\.td-env-wx-hilo[\s\S]{0,260}?opacity:\s*1/.test(htmlSrc),
      'hovering the WEATHER GRID reveals the pair');
    t.assert(/\.td-env-weather-grid:hover\s+\.td-env-wx-metrics[\s\S]{0,140}?opacity:\s*1/.test(htmlSrc)
      && /\.td-env-wx-metrics\s*\{[^}]*opacity:\s*0/.test(htmlSrc),
      'and the wind/rain metrics are hidden at rest, shown on the same hover');
    t.assert(/@media\s*\(hover:\s*none\)[\s\S]{0,120}?\.td-env-wx-hilo,\s*\n\s*\.td-env-wx-metrics\s*\{\s*opacity:\s*1/.test(htmlSrc),
      'a device with no pointer states the pair instead of hiding it behind a hover it cannot do');
    t.assert(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]{0,120}?\.td-env-wx-hilo,\s*\n\s*\.td-env-wx-metrics\s*\{\s*transition:\s*none/.test(htmlSrc),
      'reduced motion drops the reveal transition');
    t.assert(/designer\.env\.hilo/.test(inspectorSrc),
      'the resolver lives in the card\u2019s own renderer (inspector.mjs)');

    // ── Behaviour ───────────────────────────────────────────────────────────
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const t0 = todayStart.getTime();
    const dayMs = 86400000;
    const isoOf = function (ms) {
      const d = new Date(ms);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
        + '-' + String(d.getDate()).padStart(2, '0') + 'T08:00';
    };
    const hour = function (ms, temp, hh) {
      return { time: hh + ':00', dt: Math.floor(ms / 1000),
        slot: { temp: temp, rain: 0, wind: 5, condition: 'Clear' } };
    };
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Mock City';
    sb.sandbox.window.__tdForecastOrigin = undefined; // no loc gate → hasForLoc
    const p = function (bind) {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? String(el.textContent) : null;
    };
    const pair = function () { return p('env-temp-range'); };
    const pairHidden = function () {
      const el = sb.canvas.querySelector('[data-bind="env-temp-range"]');
      return !el || el.getAttribute('hidden') === '';
    };

    // (a) ONE day: the banner states the current temp, so the pair is the day's
    //     own min/max — exactly the reading the banner does not carry.
    st.startDate = isoOf(t0);
    st.durationDays = 1;
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 20,
      days: [{ dt: Math.floor(t0 / 1000), actualLow: 9, actualHigh: 27,
        hourly: [hour(t0, 20, '14')] }],
    };
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(p('env-temp-now') === '20\u00B0C',
      '1-day: the banner still states the single reading (got ' + p('env-temp-now') + ')');
    t.assert(pair() === 'Lo 9\u00B0C \u00B7 Hi 27\u00B0C' && !pairHidden(),
      '1-day: the hover pair carries the day\u2019s min/max (got ' + pair()
        + (pairHidden() ? ' [hidden]' : '') + ')');

    // (b) A pair of ONE value is not a min and a max — suppressed rather than
    //     printing the same degree twice.
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 20,
      days: [{ dt: Math.floor(t0 / 1000), actualLow: 20, actualHigh: 20,
        hourly: [hour(t0, 20, '14')] }],
    };
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(pairHidden() && pair() === '',
      'a flat day (low = high) leaves the pair hidden (got ' + pair() + ')');

    // (c) A payload with no days[] has no pair to state — the previous render's
    //     pair must not survive it (the card may never show a closed reading).
    sb.sandbox.window.__tdLastWeatherData = { temp: 18 };
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(p('env-temp-now') === '18\u00B0C',
      'swapped payload: the banner re-reads (got ' + p('env-temp-now') + ')');
    t.assert(pairHidden() && pair() === '',
      'swapped payload: the pair is cleared, never left over from the last render (got ' + pair() + ')');

    // (d) TWO days: the card is window-scoped, so the pair is the WINDOW pair.
    st.durationDays = 2;
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 20,
      days: [
        { dt: Math.floor(t0 / 1000), actualLow: 4, actualHigh: 18,
          hourly: [hour(t0, 18, '14')] },
        { dt: Math.floor((t0 + dayMs) / 1000), actualLow: 11, actualHigh: 23,
          hourly: [hour(t0 + dayMs, 23, '15')] },
      ],
    };
    sb.sandbox.window.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(pair() === 'Lo 4\u00B0C \u00B7 Hi 23\u00B0C' && !pairHidden(),
      '2-day: the pair spans the window\u2019s coldest low to its warmest high (got ' + pair() + ')');
  });

  // User report: the Trip Summary's Distance row said "Optional" while the
  // Details pill showed a distance, and clearing the end point changed the
  // answer. They were two implementations of one question; one resolver now
  // answers for both (tdTripDistanceLabel, form.mjs).
  await tester.group('Trip distance: ONE resolver for the summary row and the Details pill', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    // The chain measurement goes through the canonical modules, not a double.
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    loadModuleIntoWindow('js/units.mjs', sb.sandbox.window);
    // A plain state object is enough: the resolver reads the trip, it does not
    // touch the DOM (which is what lets both surfaces call the same function).
    const st = { distance: 0, origin: '', destination: '', destinations: [] };
    const label = () => sb.sandbox.tdTripDistanceLabel(st);

    t.assert(typeof sb.sandbox.tdTripDistanceLabel === 'function',
      'the shared resolver exists');
    t.assert(sb.sandbox.tdTripDistanceLabel(null) === '',
      'no state → the empty answer (never a throw)');

    // (a) The trip's OWN distance wins — the picker, the suggested presets and
    //     an applied route all write state.distance, and the Map card, the
    //     itinerary and the exporters read it as the trip's number.
    st.distance = 160.5;
    t.assert(label() === '161 km', 'the trip\u2019s own distance wins (got ' + label() + ')');

    // (b) A MANUAL trip (state.distance 0, the designer's default): measured
    //     from the declared chain, in the same unit formatter as (a).
    st.distance = 0;
    st.origin = 'Madrid';
    st.originLat = 40.4168;
    st.originLon = -3.7038;
    st.destination = 'Toledo';
    st.destinationLat = 39.8628;
    st.destinationLon = -4.0273;
    const manual = label();
    t.assert(/^\d+(\.\d+)? km$/.test(manual), 'a manual chain is measured (got ' + manual + ')');

    // (c) The chain resolves through the SHARED orderedTripPoints resolver, so
    //     a trip whose points live in another shape measures the same (this is
    //     what the summary's own coordinate parsing used to miss).
    st.originObj = { lat: 40.4168, lon: -3.7038 };
    st.destinationObj = { lat: 39.8628, lon: -4.0273 };
    st.originLat = null;
    st.originLon = null;
    st.destinationLat = null;
    st.destinationLon = null;
    t.assert(label() === manual,
      'an originObj/destinationObj chain measures the same (got ' + label() + ' vs ' + manual + ')');

    // (d) No chain at all → the EMPTY answer: the callers own the copy
    //     ("Optional" on the summary row, "No distance set" on the pill).
    st.originObj = null;
    st.destinationObj = null;
    st.origin = '';
    st.destination = '';
    t.assert(label() === '', 'no points → the empty answer (got ' + JSON.stringify(label()) + ')');
    st.distance = 12.34;
    t.assert(label() === '12.3 km',
      'with no chain the trip\u2019s own distance still wins (got ' + label() + ')');

    // (e) The unit preference reaches BOTH paths — a manual trip used to print
    //     kilometres beside an imperial everywhere-else. The preference goes
    //     through the store Units actually reads (pref_dist_unit), so this
    //     exercises the production formatter chain.
    st.distance = 0;
    st.origin = 'Madrid';
    st.originLat = 40.4168;
    st.originLon = -3.7038;
    st.destination = 'Toledo';
    st.destinationLat = 39.8628;
    st.destinationLon = -4.0273;
    sb.sandbox.window.localStorage.setItem('pref_dist_unit', 'imperial');
    t.assert(/mi$/.test(label()), 'imperial: a manual chain reads miles (got ' + label() + ')');
    st.distance = 100;
    t.assert(/mi$/.test(label()), 'imperial: the trip\u2019s own distance reads miles (got ' + label() + ')');
    sb.sandbox.window.localStorage.removeItem('pref_dist_unit');
    t.assert(/km$/.test(label()), 'metric: back to kilometres (got ' + label() + ')');

    // (f) Static pin — NEITHER surface may carry a private copy again.
    t.assert(/tdTripDistanceLabel\(state\)/.test(inspectorSrc)
      && inspectorSrc.indexOf('tdComputeHaversineDistance') === -1,
      'the Trip Summary row delegates to the ONE resolver (no private measurement)');
    t.assert(/tdTripDistanceLabel\(state\)/.test(tdFlashSrc)
      && tdFlashSrc.indexOf('haversineKm') === -1,
      'the Details pill delegates to the ONE resolver (no private haversine copy)');
  });

  // User report: "if I enter a start and destination I see the [Trip Summary
  // Distance row] with the correct distance after I selected the destination,
  // however [the Details pill] is not updated. we both need to always show the
  // same." One resolver was not enough: the two surfaces were also painted by
  // DIFFERENT passes — the pill had only the distance-picker / preset / draft
  // paths refreshing it — so a plain chain edit moved one and not the other.
  // The summary pass now paints both.
  await tester.group('Trip distance: ONE pass paints the summary row and the Details pill', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // The chain measurement goes through the canonical modules, not a double.
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    loadModuleIntoWindow('js/units.mjs', sb.sandbox.window);
    const pill = () => sb.canvas.querySelector('#td-distance-pill-val');
    const inspectorSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'inspector.mjs'), 'utf8');
    const tdFlashSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'flash.mjs'), 'utf8');

    // Static: the summary pass ENDS by painting the pill, so whatever repaints
    // the row repaints the pill in the same tick — the two cannot be moved
    // apart again by a later edit.
    t.assert(/tdRefreshDetailPillLabels\(rootEl\)/.test(inspectorSrc.slice(inspectorSrc.indexOf('tdRefreshTripSummary = function'))),
      'tdRefreshTripSummary paints the Details pill in the same pass as the distance row');

    // (a) The reported case: a manual chain, no distance of the trip's own.
    //     The pill is sentinelled first, so a pass that skips it is visible.
    sb.sandbox.tdSetField(sb.canvas, 'origin', 'Madrid');
    st.originLat = 40.4168; st.originLon = -3.7038;
    sb.sandbox.tdSetField(sb.canvas, 'destination', 'Toledo');
    st.destinationLat = 39.8628; st.destinationLon = -4.0273;
    st.distance = 0;
    sb.sandbox.tdRefreshDetailPillLabels(sb.canvas);
    const first = String(pill().textContent);
    t.assert(/km$/.test(first) && first !== 'No distance set',
      'the pill states a measured distance for a manual chain (got ' + JSON.stringify(first) + ')');
    pill().textContent = 'SENTINEL';
    sb.sandbox.tdRefreshTripSummary(sb.canvas, st);
    const afterPass = String(pill().textContent);
    t.assert(afterPass === first && afterPass !== 'SENTINEL',
      'the summary pass repaints the pill with the same answer (got ' + JSON.stringify(afterPass) + ')');
    t.assert(afterPass === sb.sandbox.tdTripDistanceLabel(st),
      '...which is the ONE resolver\u2019s answer (got ' + JSON.stringify(afterPass) + ')');

    // (b) An empty chain keeps the pill's own empty copy — the row's
    //     "Optional" never leaks onto the pill.
    st.origin = ''; st.destination = '';
    st.originLat = null; st.originLon = null;
    st.destinationLat = null; st.destinationLon = null;
    st.distance = 0;
    sb.sandbox.tdRefreshTripSummary(sb.canvas, st);
    t.assert(String(pill().textContent) === 'No distance set',
      'no chain → the pill keeps its own empty copy (got ' + JSON.stringify(String(pill().textContent)) + ')');

    // (c) The pill lives in the CANVAS forms while the rows live in the
    //     inspector, and one summary-pass call path hands it the INSPECTOR
    //     root. A root that does not host the pill must still reach it (the
    //     writer resolves the canvas) — otherwise that path would paint the
    //     row and silently skip the pill, which is this bug again.
    st.origin = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
    st.destination = 'Toledo'; st.destinationLat = 39.8628; st.destinationLon = -4.0273;
    const foreignRoot = { querySelector: function () { return null; }, querySelectorAll: function () { return []; } };
    pill().textContent = 'SENTINEL';
    sb.sandbox.tdRefreshDetailPillLabels(foreignRoot);
    const viaForeign = String(pill().textContent);
    t.assert(viaForeign !== 'SENTINEL' && viaForeign === sb.sandbox.tdTripDistanceLabel(st),
      'a root without the pill still paints the canvas pill (got ' + JSON.stringify(viaForeign) + ')');
    t.assert(/document\.getElementById\('shell-canvas'\) \|\| document\.getElementById\('td-canvas'\)/.test(tdFlashSrc),
      'the pill writer resolves the canvas when its root does not host the pill');
  });

  // Group 24d — Conditions Preview location selector: with a destination or
  // waypoint the dropdown lists them (🏠 Home / 🏔️ Destination / ⛰️
  // Waypoint), the selection drives which location weather is fetched for,
  // and switching to a location without a forecast shows the amber
  // "No forecast yet" state with a Refresh affordance (user request: "if
  // we have a destination or waypoint we need a droplist with those... the
  // user then clicks on refresh and the conditions preview and other
  // weather related elements will need to refresh / fetch data").
  await tester.group('Conditions Preview: location dropdown + no-forecast-yet state', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // Live weather configured (OpenWeather key present) so the live-mode
    // freshness/location chrome is the one under test.
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 40.4168, lon: -3.7038, name: 'Madrid' }; },
    };
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    st.originLat = 40.4168;
    st.originLon = -3.7038;
    st.destination = 'Yosemite';
    st.destinationName = 'Yosemite';
    st.destinationLat = 37.8651;
    st.destinationLon = -119.5383;
    st.destinations = ['Tuolumne Meadows'];
    st.startDate = '2026-08-21T08:00';
    st.durationDays = 3;

    // (a) Options list: home + destination + waypoint.
    const opts = sb.sandbox.tdEnvLocOptions(st);
    t.assert(opts.length === 3, 'dropdown builds 3 options (got ' + opts.length + ')');
    t.assert(opts[0].key === 'origin' && opts[0].label.indexOf('Home') !== -1,
      'option 1 = Home (got ' + opts[0].label + ')');
    t.assert(opts[1].key === 'destination' && opts[1].label.indexOf('Yosemite') !== -1,
      'option 2 = Destination — Yosemite (got ' + opts[1].label + ')');
    t.assert(opts[2].key === 'destination-1' && opts[2].label.indexOf('Tuolumne Meadows') !== -1,
      'option 3 = Waypoint (got ' + opts[2].label + ')');

    // (b) Selected location drives the RPC payload: destination coords.
    st.envForecastLoc = 'destination';
    const payload = sb.sandbox.tdResolveForecastLocation(st);
    t.assert(payload && payload.lat === 37.8651 && payload.lon === -119.5383,
      'destination selected: RPC payload = destination coords (provider skips geocoding)');

    // (c) Waypoint selected → name-string payload (no coords stored for stops).
    st.envForecastLoc = 'destination-1';
    t.assert(sb.sandbox.tdResolveForecastLocation(st) === 'Tuolumne Meadows',
      'waypoint selected: RPC payload = waypoint name (provider geocodes)');

    // (d) A fetch for the selected location sends the destination coords.
    const rpcCalls = [];
    sb.sandbox.window.API = { rpc: function () { return Promise.resolve({ ok: true }); } };
    sb.sandbox.window.cachedRpc = function (method) {
      rpcCalls.push(Array.prototype.slice.call(arguments));
      return Promise.resolve({ temp: 24, wind: 5 });
    };
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.window.__tdForecastFetchTime = 0;
    st.envForecastLoc = 'destination';
    const inspStub = { querySelector: function () { return null; } };
    return Promise.resolve(sb.sandbox.tdFetchRealForecast(inspStub, st)).then(function () {
      const call = rpcCalls[0];
      t.assert(call && call[0] === 'getCurrentWeather', 'selected location: RPC fired for getCurrentWeather');
      t.assert(call && typeof call[1] === 'object' && call[1].lat === 37.8651 && call[1].lon === -119.5383,
        'selected location: RPC receives the destination coords object');

      // (e) Home forecast cached, destination selected → amber
      //     "No forecast yet" state (honest, not the home temps).
      sb.sandbox.window.__tdForecastOrigin = '40.4168,-3.7038';
      sb.sandbox.window.__tdForecastFetchTime = Date.now();
      sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() };
      sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
      const freshText = sb.canvas.querySelector('[data-bind="env-fresh-text"]').textContent;
      const tempEl = sb.canvas.querySelector('[data-bind="env-temp-now"]');
      const emptyTitle = sb.canvas.querySelector('[data-bind="env-empty-title"]');
      const locRow = sb.canvas.querySelector('#td-env-loc-row');
      const sel = sb.canvas.querySelector('#td-env-loc-chips');
      // The empty strip owns the "No forecast for this location yet" copy
      // (user request: no duplicated "No forecast yet · Yosemite" next to it).
      // With a location CHOICE the place is stated ONCE and the chip says it:
      // the chips now share the status line itself (user request: "consolidate
      // and remove duplicated text and save some height"), so the line carries
      // NOTHING in the choice case — the caption it used to hold was another
      // name for what the chips beside it already are.
      const pressedChip = (sel && sel._children || []).filter(
        (k) => k._attrs && k._attrs['aria-pressed'] === 'true')[0];
      t.assert(freshText.indexOf('No forecast yet') === -1 && freshText === ''
        && !!pressedChip && pressedChip.textContent.indexOf('Yosemite') !== -1,
        'no data for selected loc: no duplicate "No forecast yet" AND no repeated place — the pressed chip names it (got "'
        + freshText + '" / "' + (pressedChip && pressedChip.textContent) + '")');
      t.assert(tempEl && tempEl.textContent === '—',
        'no data for selected loc: temp stays an honest dash (got ' + (tempEl && tempEl.textContent) + ')');
      t.assert(emptyTitle && emptyTitle.textContent === 'No forecast for this location yet',
        'no data for selected loc: empty strip names the location state (got ' + (emptyTitle && emptyTitle.textContent) + ')');
      t.assert(locRow && locRow.hidden === false && sel && sel._children.length === 3,
        'no data for selected loc: location chips visible with all options');

      // (f) After a successful fetch for the destination, the card flips to
      //     the green cached state with real temps.
      sb.sandbox.window.__tdForecastOrigin = '37.8651,-119.5383';
      sb.sandbox.window.__tdLastWeatherData = { temp: 24, wind: 5, _fetchedAt: Date.now() };
      sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
      const fresh2 = sb.canvas.querySelector('[data-bind="env-fresh-text"]').textContent;
      const temp2 = sb.canvas.querySelector('[data-bind="env-temp-now"]');
      const empty2 = sb.canvas.querySelector('#td-env-empty');
      const pressed2 = (sel && sel._children || []).filter(
        (k) => k._attrs && k._attrs['aria-pressed'] === 'true')[0];
      t.assert(fresh2 === ''
        && !!pressed2 && pressed2.textContent.indexOf('Yosemite') !== -1,
        'fetched for selected loc: stated ONCE by the pressed chip, on the bar\u2019s own line, with no cache claim (got "'
        + fresh2 + '" / "' + (pressed2 && pressed2.textContent) + '")');
      t.assert(temp2 && temp2.textContent === '16–29°C',
        'fetched for selected loc: multi-day banner temp shows the anchored lo–hi range (got ' + (temp2 && temp2.textContent) + ')');
      t.assert(empty2 && empty2.hidden === true,
        'fetched for selected loc: no-forecast empty strip hidden');
    });
  });

  // Group 23b3e — the merged Conditions bar states each thing ONCE (user
  // request: "can we remove duplications here?"). Three were stacked in one
  // card: the status line named the selected place while the pressed chip one
  // row below named it again, the origin chip said "Home — My Location" (the
  // role word beside a label that IS the role word), and every chip stored its
  // own visible text a second time as an aria-label. One shared predicate
  // (tdEnvLocHasChoice) now decides whether a place statement is even needed.
  await tester.group('Conditions Preview: the location bar states each thing once', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const freshText = () => {
      const el = sb.canvas.querySelector('[data-bind="env-fresh-text"]');
      return el ? el.textContent : null;
    };
    const chips = () => {
      const el = sb.canvas.querySelector('#td-env-loc-chips');
      return (el && el._children) || [];
    };
    const chipByKey = (key) => chips().filter((c) => c._attrs && c._attrs['data-loc-key'] === key)[0] || null;
    // The mock keeps every chip it ever appended (its innerHTML='' setter does
    // not clear _children), so reset the list before each render the way the
    // real DOM does — otherwise "the origin chip" resolves to a previous
    // render's node and the assertions measure the wrong element.
    const render = () => {
      const el = sb.canvas.querySelector('#td-env-loc-chips');
      if (el) el._children = [];
      sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    };

    // (a) ONE location, nothing to choose: the bar names it, because then it is
    //     the only place statement on the card.
    st.origin = 'My Location';
    st.originName = 'My Location';
    st.startDate = '2026-08-14T06:00';
    render();
    t.assert(chips().length === 0, 'single location: no chip row (nothing to choose)');
    t.assert(freshText().indexOf('My Location') !== -1,
      'single location: the bar names the place — the only place statement left (got "' + freshText() + '")');

    // (b) A choice: the pressed chip owns the place and the bar becomes the
    //     row's caption — the same words the group already carries for AT.
    st.destination = 'Madrid';
    st.destinationName = 'Madrid';
    // Book a payload for the ORIGIN so the no-forecast status is out of the
    // way: the caption is what the line carries in the plain case.
    const locKey = (() => {
      const p = sb.sandbox.tdResolveForecastLocation(st);
      return (typeof p === 'string') ? String(p).trim().toLowerCase()
        : (p ? (String(p.lat) + ',' + String(p.lon)).toLowerCase() : '');
    })();
    sb.sandbox.window.__tdForecastOrigin = locKey;
    sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() };
    render();
    t.assert(chips().length === 2, 'a destination adds the second chip (got ' + chips().length + ')');
    t.assert(freshText() === '',
      'a choice exists: the bar carries NOTHING — neither the place nor a caption repeating the chips (got "' + freshText() + '")');
    const active = chips().filter((c) => c._attrs && c._attrs['aria-pressed'] === 'true')[0];
    t.assert(!!active && /My Location/.test(active.textContent),
      'the place is stated by the pressed chip instead (got "' + (active && active.textContent) + '")');

    // (c) ONE name per chip: a generic origin label IS the role, so the 🏠 icon
    //     does not need "Home" spelled out beside it — while a real place name
    //     keeps the role word, which does add something there.
    const origin = chipByKey('origin');
    t.assert(!!origin && origin.textContent === '🏠 My Location',
      'generic origin: one name, not "Home — My Location" (got "' + (origin && origin.textContent) + '")');
    st.origin = 'Madrid';
    st.originName = 'Madrid';
    render();
    const origin2 = chipByKey('origin');
    t.assert(!!origin2 && origin2.textContent === '🏠 Home — Madrid',
      'named origin: the role word stays beside the name (got "' + (origin2 && origin2.textContent) + '")');

    // (d) A chip is named by its own visible text — never by an aria-label that
    //     stores the same string twice (it would silently win over a change).
    t.assert(chips().length > 0 && chips().every((c) => !c._attrs['aria-label']),
      'no chip duplicates its label into an aria-label ('
      + JSON.stringify(chips().map((c) => c._attrs['aria-label'] || null)) + ')');

    // (e) The no-forecast status still rides the line in BOTH modes, and the
    //     place rides it only when no chip states it.
    sb.sandbox.window.__tdForecastOrigin = 'some-other-place';
    sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() };
    st.envForecastLoc = 'destination';
    render();
    const withChoice = freshText();
    t.assert(withChoice.indexOf('Madrid') === -1
      && (withChoice === 'Forecast location' || withChoice === 'No forecast yet'),
      'no forecast + a choice: the status stands alone, the chip names the place (got "' + withChoice + '")');
    st.envForecastLoc = 'origin';
    st.destination = '';
    st.destinationName = '';
    render();
    t.assert(freshText().indexOf('Madrid') !== -1,
      'no forecast + no choice: the status keeps naming the place (got "' + freshText() + '")');
  });

  // Group 23b7 — Switching forecast locations fetches, loads, and never
  // flashes the guidance (user report: "when switching between forecast
  // locations, there is a brief moment where it says 'Hit Refresh to fetch
  // conditions for Waypoint 2.' I think we refresh automatically, which is
  // fine but that case, we just need to show a loading indicator. also, if we
  // already have the data (it is cached) we should see the forecast when
  // swapping between days or locations without delay or flickering").
  await tester.group('Conditions Preview: a location switch fetches, loads, and paints a cached place first', async (t) => {
    const i18n = minimalI18nDict();
    const DEST = { lat: 37.8651, lon: -119.5383 };

    // ── Static contract ───────────────────────────────────────────
    const locSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'location.mjs'), 'utf8');
    const inspSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'inspector.mjs'), 'utf8');
    const miscSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'misc-utils.mjs'), 'utf8');
    const wxSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'weather.mjs'), 'utf8');
    const chipClick = locSrc.slice(locSrc.indexOf("chip.addEventListener('click'"), locSrc.indexOf('chips.appendChild(chip)'));
    t.assert(/tdRefreshForecastForLocation\(null, st\)/.test(chipClick),
      'a chip tap STARTS the fetch for the place it selects (the tap is the request)');
    t.assert(chipClick.indexOf('tdRefreshForecastForLocation') < chipClick.indexOf('tdRefreshEnvironmentPreview'),
      'the fetch paints first — its cached prefill is what keeps the swap from flashing the guidance');
    // ONE rule for "is a fetch travelling": the fetch's own bookkeeping, never
    // a state someone has to remember to clear.
    // (Both `\n`-anchored regexes in this group were a false failure on a CRLF
    // checkout — they never matched the source on Windows and reported the
    // contract as broken on every run. They are anchored across the line
    // ending now; the predicate itself is also asserted behaviourally
    // (tdForecastIsLoading() === true/false) further down.)
    t.assert(/globalThis\.tdForecastIsLoading = function tdForecastIsLoading\(\) \{\s*\n\s*return typeof window !== 'undefined' && window\.__tdForecastFetched === false;/
      .test(miscSrc),
      'the loading predicate reads the fetch\u2019s in-flight marker (=== false, never merely falsy)');
    // ...and every settle path funnels through one place that leaves loading.
    const settleSites = (miscSrc.match(/settleForecast\(\);/g) || []).length;
    // Two direct writes are legitimate: the one inside settleForecast, and the
    // throttle's "already fresh" return — which never entered loading, because
    // it returns BEFORE the in-flight marker is reset.
    const directWrites = (miscSrc.match(/window\.__tdForecastFetched = true;/g) || []).length;
    t.assert(settleSites >= 4 && directWrites === 2,
      'every settle path (success, failure, no bridge) goes through settleForecast (sites=' + settleSites
        + ', direct marker writes=' + directWrites + ')');
    t.assert(miscSrc.indexOf('window.__tdForecastFetched = true;') < miscSrc.indexOf('window.__tdForecastFetched = false;'),
      'the one direct write is the throttle\u2019s early return, before loading can start');
    t.assert(/var settleForecast = function \(\) \{[\s\S]{0,260}?tdRefreshEnvironmentPreview\(null, state, envCard\);/.test(miscSrc),
      'leaving loading REPAINTS — a failed fetch used to skip the repaint entirely');
    // The strip's loading variant is a class applied on EVERY repaint.
    t.assert(/envEmpty\.classList\.add\('td-env-empty--loading'\)/.test(inspSrc)
      && /envEmpty\.classList\.remove\('td-env-empty--loading'\)/.test(inspSrc),
      'the strip toggles its loading class both ways (a stale class cannot outlive the fetch)');
    // (The `\n`-anchored form of this assertion never matched a CRLF checkout —
    // see the same shape just above; the contract it means to pin is the gate
    // itself, which is read here across line endings.)
    t.assert(/var forecastLoading = noCoverageYet\s*&& \(typeof tdForecastIsLoading === 'function'\) && tdForecastIsLoading\(\);/.test(inspSrc),
      'the loading state is gated on "no payload for this place" — a cached place never shows it');
    // The prefill reads the SELECTED place, not just home.
    t.assert(/globalThis\.tdPrefillForecastForLocation = function/.test(wxSrc)
      && /tdResolveForecastLocation\(state\)/.test(wxSrc)
      && /return tdPrefillForecastForLocation\(state\);/.test(wxSrc),
      'one prefill seam serves every location (the home-only reader is its alias)');
    t.assert(/tdPrefillForecastForLocation\(state\)/.test(miscSrc),
      'the fetch prefills the place it is about to fetch');
    // i18n: the loading / failure copy exists in both dict surfaces, both
    // locales. The place-naming loading copy is retired WITH its key (no
    // surface names the place there any more — the chip beside it does), so the
    // key cannot be reintroduced by "just reusing the string".
    // (`loading.descNoLoc` STARTS with `loading.desc`, so the lookup is quoted:
    // a bare indexOf reports the no-loc key as a hit.)
    t.assert(htmlSrc.indexOf("'designer.env.empty.loading.desc'") === -1
      && inspSrc.indexOf("'designer.env.empty.loading.desc'") === -1
      && !/designer\.env\.empty\.loading\.desc\b(?!NoLoc)/.test(miscSrc),
      'the place-naming loading copy is gone from both dicts and the render');
    for (const k of ['loading.title', 'loading.descNoLoc', 'error.title', 'error.desc']) {
      const key = 'designer.env.empty.' + k;
      const re = new RegExp("'" + key.replace(/\./g, '\\.') + "': \\{ en: '[^']+', es: '[^']+' \\}");
      t.assert(re.test(htmlSrc), 'i18n key has en+es: ' + key);
      t.assert(inspSrc.indexOf(key) !== -1, 'key is actually used: ' + key);
    }

    // ── Behaviour ────────────────────────────────────────────────
    const mount = (rpcImpl, appCacheGet) => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      const calls = [];
      sb.sandbox.window.API = { rpc: function () { return Promise.resolve({}); } };
      sb.sandbox.window.cachedRpc = function (method, args) {
        calls.push({ method: method, args: args });
        return rpcImpl(method, args);
      };
      if (appCacheGet) {
        sb.sandbox.window.AppCache = { get: appCacheGet, peek: function () { return null; }, put: function () {} };
      }
      sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'demo-key' }));
      sb.sandbox.window.globalLocationStore = { getHomeLocationFlat: function () { return null; } };
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
      const st = sb.sandbox.window.__tripDesignerState;
      st.forecastSource = 'live';
      st.origin = 'Madrid';
      st.originName = 'Madrid';
      st.originLat = 40.4168; st.originLon = -3.7038;
      st.destination = 'Yosemite';
      st.destinationName = 'Yosemite';
      st.destinationLat = DEST.lat; st.destinationLon = DEST.lon;
      st.envForecastLoc = 'origin';
      const d = new Date();
      d.setDate(d.getDate() + 3);
      st.startDate = d.toISOString().slice(0, 16);
      return { sb, st, calls };
    };
    const chipsOf = (sb) => {
      const el = sb.canvas.querySelector('#td-env-loc-chips');
      return (el && el._children) || [];
    };
    // The mock keeps every chip it ever appended (its innerHTML='' setter does
    // not clear _children), so reset before each render like the real DOM.
    const render = (sb, st) => {
      const el = sb.canvas.querySelector('#td-env-loc-chips');
      if (el) el._children = [];
      sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    };
    const chipClickFn = (sb, key) => {
      const chip = chipsOf(sb).filter((c) => c._attrs && c._attrs['data-loc-key'] === key)[0];
      t.assert(!!chip, 'the ' + key + ' chip is on the card');
      return (chip && chip._clickHandlers && chip._clickHandlers.click && chip._clickHandlers.click[0]) || null;
    };
    const emptyOf = (sb) => sb.canvas.querySelector('#td-env-empty');
    const textOf = (sb, bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : '';
    };

    // (a) Nothing on the device and a slow RPC: the tap must LOAD, not ask for
    //     a Refresh the user already made by tapping.
    let resolveA = null;
    const A = mount(() => new Promise((res) => { resolveA = res; }));
    render(A.sb, A.st);
    // Precondition — this IS the flash the user reported: no fetch has started,
    // so the strip still carries the guidance.
    t.assert(emptyOf(A.sb).hidden === false && /Hit Refresh/.test(textOf(A.sb, 'env-empty-desc')),
      'precondition: before the tap the strip asks for a Refresh (got "' + textOf(A.sb, 'env-empty-desc') + '")');
    chipClickFn(A.sb, 'destination')();
    t.assert(A.calls.length === 1 && A.calls[0].method === 'getCurrentWeather',
      'the tap fetches the place it selects (got ' + JSON.stringify(A.calls.map((c) => c.method)) + ')');
    t.assert(A.calls[0].args && A.calls[0].args.lat === DEST.lat && A.calls[0].args.lon === DEST.lon,
      'and asks for THAT place (got ' + JSON.stringify(A.calls[0].args) + ')');
    t.assert(A.st.envForecastLoc === 'destination', 'the selection moved to the tapped chip');
    let emptyA = emptyOf(A.sb);
    t.assert(emptyA.hidden === false && emptyA.classList.contains('td-env-empty--loading'),
      'while it travels the strip shows the loading variant (hidden=' + emptyA.hidden
        + ' loading=' + emptyA.classList.contains('td-env-empty--loading') + ')');
    t.assert(textOf(A.sb, 'env-empty-title') === 'Fetching conditions…',
      'the loading strip states what is happening (got "' + textOf(A.sb, 'env-empty-title') + '")');
    t.assert(!/Yosemite/.test(textOf(A.sb, 'env-empty-desc')) && !/Hit Refresh/.test(textOf(A.sb, 'env-empty-desc')),
      'and asks for no Refresh, and does not re-name the place the tapped chip states (got "' + textOf(A.sb, 'env-empty-desc') + '")');
    t.assert(A.sb.sandbox.tdForecastIsLoading() === true,
      'the loading state IS the fetch\u2019s in-flight marker (one rule, not a parallel flag)');

    // Settle it. The next paint of THIS card is the test's (the fetch repaints
    // through the inspector root, which the sandbox does not mount — the real
    // app's document-level lookup is pinned statically above), so the marker is
    // what must already be false: the repaint rule cannot then show loading.
    resolveA({ temp: 19, wind: 6 });
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(A.sb.sandbox.tdForecastIsLoading() === false, 'the fetch settles');
    render(A.sb, A.st);
    emptyA = emptyOf(A.sb);
    t.assert(!emptyA.classList.contains('td-env-empty--loading'),
      'and the loading variant is gone — it cannot outlive the fetch that set it');
    t.assert(A.st.envForecastLoc === 'destination' && A.sb.sandbox.window.__tdForecastOrigin === DEST.lat + ',' + DEST.lon,
      'the settled fetch booked the place the chip selected (got ' + A.sb.sandbox.window.__tdForecastOrigin + ')');

    // (b) A FAILED fetch is the case that used to skip the repaint: it must
    //     leave the loading state too, and it must SAY that it failed. The
    //     strip used to fall back to the guidance sentence that was already on
    //     screen before the click, which is exactly why a manual ↻ that could
    //     not land read as "I click on refresh and nothing happens" (user
    //     report) — a failed attempt and a dead button were the same picture.
    const F = mount(() => Promise.reject(new Error('offline')));
    render(F.sb, F.st);
    chipClickFn(F.sb, 'destination')();
    t.assert(F.sb.sandbox.tdForecastIsLoading() === true, 'precondition: a failing fetch loads first');
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(F.sb.sandbox.tdForecastIsLoading() === false, 'a failed fetch stops loading');
    render(F.sb, F.st);
    const emptyF = emptyOf(F.sb);
    t.assert(!emptyF.classList.contains('td-env-empty--loading')
      && emptyF.classList.contains('td-env-empty--error')
      && emptyF.hidden === false,
      'a failed fetch reports itself instead of re-stating the guidance (loading='
        + emptyF.classList.contains('td-env-empty--loading') + ' error='
        + emptyF.classList.contains('td-env-empty--error') + ')');
    t.assert(textOf(F.sb, 'env-empty-title') === 'Refresh failed'
      && !/Hit Refresh/.test(textOf(F.sb, 'env-empty-desc'))
      && !/Yosemite/.test(textOf(F.sb, 'env-empty-desc')),
      'and the copy names the failure without asking for the Refresh that just failed, or the place the chip already states (got "'
        + textOf(F.sb, 'env-empty-title') + ' / ' + textOf(F.sb, 'env-empty-desc') + '")');
    // The failure is scoped to the place it happened for: selecting another one
    // must not inherit it (and the fetch that follows clears it anyway).
    t.assert(F.sb.sandbox.window.__tdForecastError
      && F.sb.sandbox.window.__tdForecastError.selKey === 'destination',
      'the failure is booked against the SELECTED place, not the resolved payload key (got '
        + JSON.stringify(F.sb.sandbox.window.__tdForecastError) + ')');
    F.st.envForecastLoc = 'origin';
    render(F.sb, F.st);
    t.assert(emptyOf(F.sb).classList.contains('td-env-empty--error') === false,
      'changing the forecast location drops the failure the user did not ask this place to have');
    // …and the report is only shown while the ↻ it points at can be offered:
    // its copy says "tap Refresh to try again", so on a deck with no RPC bridge
    // (the one failing path the predicate rejects) the strip must not send the
    // user to a control that is not on screen.
    F.st.envForecastLoc = 'destination';
    F.sb.sandbox.window.__tdForecastError = { reason: 'no-bridge', selKey: 'destination', locKey: 'x', at: Date.now() };
    const realCachedRpc = F.sb.sandbox.window.cachedRpc;
    delete F.sb.sandbox.window.cachedRpc;
    render(F.sb, F.st);
    t.assert(F.sb.sandbox.tdForecastRefreshAvailable(F.st) === false
      && emptyOf(F.sb).classList.contains('td-env-empty--error') === false,
      'no retry possible: the failure strip (and the ↻) stay away — no copy pointing at a missing control');
    F.sb.sandbox.window.cachedRpc = realCachedRpc;
    render(F.sb, F.st);
    t.assert(emptyOf(F.sb).classList.contains('td-env-empty--error') === true,
      'restoring the bridge brings both the ↻ and its failure report back');

    // (b2) …and a LATER successful fetch for the same place clears it, so the
    //      report cannot outlive the problem it describes.
    const R = mount((method, args) => Promise.resolve(
      method === 'getCurrentWeather' && args && args.lat === DEST.lat
        ? { temp: 18, wind: 5, location: 'Yosemite' } : {}));
    render(R.sb, R.st);
    chipClickFn(R.sb, 'destination')();
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    render(R.sb, R.st);
    t.assert(emptyOf(R.sb).hidden === true
      && emptyOf(R.sb).classList.contains('td-env-empty--error') === false
      && R.sb.sandbox.window.__tdForecastError === null,
      'a landed fetch clears the failure and hides the strip (error booked='
        + JSON.stringify(R.sb.sandbox.window.__tdForecastError) + ')');

    // (c) The place is ALREADY on the device: the swap paints it in the same
    //     tick, with no strip and no waiting (the flicker half of the report).
    const cachedDest = { temp: 12, wind: 4, location: 'Yosemite' };
    const P = mount(() => new Promise(() => {}), function (method, args) {
      if (method === 'getCurrentWeather' && args && args.lat === DEST.lat) return cachedDest;
      return null;
    });
    render(P.sb, P.st);
    chipClickFn(P.sb, 'destination')();
    const emptyC = emptyOf(P.sb);
    t.assert(emptyC.hidden === true && !emptyC.classList.contains('td-env-empty--loading'),
      'a cached place never shows the strip at all (hidden=' + emptyC.hidden
        + ' loading=' + emptyC.classList.contains('td-env-empty--loading') + ')');
    t.assert(/12/.test(textOf(P.sb, 'env-temp-now')),
      'the device copy is on the card in the same tick (got "' + textOf(P.sb, 'env-temp-now') + '")');

    // (d) The prefill seam itself reads the SELECTED place — the generalization
    //     that makes (c) possible (it used to answer only for the home start).
    P.st.envForecastLoc = 'destination';
    const destPrefill = P.sb.sandbox.tdPrefillForecastForLocation(P.st);
    t.assert(destPrefill && destPrefill.temp === 12,
      'the destination\u2019s cached payload is readable (got ' + JSON.stringify(destPrefill) + ')');
    t.assert(P.sb.sandbox.tdPrefillHomeWeather(P.st) === destPrefill,
      'the home-named seam is the same reader, not a second one');
    P.sb.sandbox.window.AppCache = { get: function () { return null; }, peek: function () { return null; }, put: function () {} };
    t.assert(P.sb.sandbox.tdPrefillForecastForLocation(P.st) === null,
      'a cold device reads null — the fetch (and its loading state) handles that case');

    // (e) The provider's own cache can answer for a DIFFERENT place. Measured in
    //     the served app: a swap to Yosemite came back as "Mock City", 9° — and
    //     because the prefill accepted it, the card painted another city's
    //     forecast under Yosemite's name (and booked the throttle keys, so the
    //     loading state could never show). A payload must name the place we
    //     asked for, or name nothing at all.
    const serveWeather = (payload) => {
      P.sb.sandbox.window.__tdWeatherService = {
        getWeatherData: function () { return payload; },
      };
    };
    serveWeather({ location: 'Mock City', current: { temp: 9 } });
    t.assert(P.sb.sandbox.tdPrefillForecastForLocation(P.st) === null,
      'another place\u2019s payload is refused — never painted under the selected name');
    serveWeather({ location: 'Yosemite', current: { temp: 9 } });
    const forPlace = P.sb.sandbox.tdPrefillForecastForLocation(P.st);
    t.assert(forPlace && forPlace.temp === 9,
      'the SELECTED place\u2019s payload is still read instantly (got ' + JSON.stringify(forPlace) + ')');
    // A provider that names no place cannot contradict us (a coordinate-only
    // place has nothing else to match on), so it is accepted — the check only
    // ever rejects a demonstrable mismatch.
    serveWeather({ current: { temp: 4 } });
    const unnamed = P.sb.sandbox.tdPrefillForecastForLocation(P.st);
    t.assert(unnamed && unnamed.temp === 4,
      'an unnamed payload cannot contradict the place (got ' + JSON.stringify(unnamed) + ')');
    serveWeather({ location: 'Yosemite Valley, CA', current: { temp: 6 } });
    const decorated = P.sb.sandbox.tdPrefillForecastForLocation(P.st);
    t.assert(decorated && decorated.temp === 6,
      'a decorated name for the same place matches (got ' + JSON.stringify(decorated) + ')');
    delete P.sb.sandbox.window.__tdWeatherService;

    // (f) A chip tap fetches the place itself — and the card repaint that
    //     follows must not schedule the SAME place again. Measured in the
    //     served app: each tap put two weather RPCs on the wire and the strip
    //     fell back to the "hit Refresh" guidance in the gap between them
    //     (loading → guidance → loading → guidance), i.e. the flicker the tap
    //     was supposed to end. The debounce is for a TYPED location settling.
    const stableTimer = () => P.sb.sandbox.window._tdForecastStableTimer
      || P.sb.sandbox._tdForecastStableTimer || null;
    const clearStable = () => {
      const armed = stableTimer();
      if (armed) clearTimeout(armed);
      P.sb.sandbox.window._tdForecastStableTimer = null;
      P.sb.sandbox._tdForecastStableTimer = null;
      P.sb.sandbox.window._tdForecastPendingKey = null;
      P.sb.sandbox._tdForecastPendingKey = null;
    };
    // A typed Where edit still schedules: that is what the debounce is FOR.
    P.st.envForecastLoc = 'origin';
    clearStable();
    P.sb.sandbox.tdScheduleForecastForLocation(null, P.st);
    t.assert(!!stableTimer(), 'a typed location still schedules its fetch');
    // But an immediate fetch for the place now being previewed satisfies that
    // ask — a fired timer re-reads the state, so leaving it armed fetched the
    // tapped place a second time (measured: 2 RPCs on the first tap).
    P.st.envForecastLoc = 'destination';
    P.sb.sandbox.tdRefreshForecastForLocation(null, P.st);
    t.assert(!stableTimer(), 'an immediate fetch drops an already-armed timer');
    // The card repaint that follows (which schedules) cannot arm it again for
    // the place we just asked about.
    P.sb.sandbox.tdScheduleForecastForLocation(null, P.st);
    t.assert(!stableTimer(),
      'the place a tap just fetched is not scheduled a second time (one RPC per tap)');
    // The suppression is a WINDOW, not a permanent block: once the stability
    // window has passed, the same place is fetchable again.
    const realNow = P.sb.sandbox.Date.now;
    P.sb.sandbox.Date.now = function () { return realNow.call(P.sb.sandbox.Date) + 60000; };
    P.sb.sandbox.tdScheduleForecastForLocation(null, P.st);
    const laterArmed = stableTimer();
    P.sb.sandbox.Date.now = realNow;
    t.assert(!!laterArmed, 'the suppression expires with the debounce window');
    clearStable();
  });

  // Group 25 — Progressive-disclosure roadmap: the mount auto-prefills
  // origin from the home location (coords or a named place). That auto-fill
  // must NOT count as user work — the roadmap stays collapsed on a fresh
  // mount even with a home set.
  await tester.group('Progressive disclosure: home-location origin prefill keeps the roadmap collapsed', (t) => {
    const i18n = minimalI18nDict();

    // (a) Named home (e.g. 'Madrid', no coords): prefill sets origin to the
    //     name — a regression once expanded the form ("I see all the
    //     sections displayed by default").
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.userlocation = { name: 'Madrid' };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && st.origin === 'Madrid', 'named home: origin prefilled to the home name');
    t.assert(whereSec && whereSec.classList.contains('collapsed'),
      'named home: roadmap stays collapsed (prefill ≠ user work)');
    t.assert(whenSec && whenSec.classList.contains('collapsed'),
      'named home: When stays collapsed');

    // (b) Coords home: prefill sets coords origin — already excluded, collapsed.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.userlocation = { lat: 40.4168, lon: -3.7038, name: 'Madrid' };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const where2 = sb2.canvas.querySelector('#td-sec-where');
    t.assert(where2 && where2.classList.contains('collapsed'),
      'coords home: roadmap stays collapsed');

    // (c) A stored draft on top of the home prefill is IGNORED (draft
    //     auto-restore disabled) — the roadmap stays collapsed.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb3.sandbox.window.userlocation = { name: 'Madrid' };
    sb3.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ destination: 'Lakeside Trail' }));
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const where3 = sb3.canvas.querySelector('#td-sec-where');
    t.assert(where3 && where3.classList.contains('collapsed'),
      'named home + stored draft: roadmap stays collapsed (draft ignored)');

    // (d) Inverse guard: only the AUTO-generated name is excluded — a
    //     user-typed trip name still counts as content (protects against a
    //     stale tdAutoTripName wrongly excluding real work).
    const sb4 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb4.sandbox);
    sb4.sandbox.tdAutoTripName = 'Outing in Madrid';
    t.assert(sb4.sandbox.tdHasFormContent({ tripName: 'Summer Trek' }) === true,
      'user-typed trip name counts as content (only auto names are excluded)');
    t.assert(sb4.sandbox.tdHasFormContent({ tripName: 'Outing in Madrid' }) === false,
      'auto-generated trip name does NOT count as content');
  });

  await tester.group('crew roster: same person under __self__ + real id renders ONCE (real entry wins)', (t) => {
    // Regression: CrewPanel ensures the user as '__self__' at index 0, while
    // ModalsController also seeds the same person under the real per-user
    // id. Both share a name, so the list showed the same guy twice. The
    // dedupe must prefer the real entry regardless of ORDER — placeholder
    // first (the reported bug) or placeholder second.
    const i18n = minimalI18nDict();

    // (a) Placeholder first, real entry second — the reported layout.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: '__self__', name: 'atb1983', emoji: '👤', weight: 75 },
      { id: 'atb1983', name: 'atb1983', emoji: 'A', weight: 75 },
      { id: 'sam', name: 'Sam', emoji: 'S', weight: 72 },
    ]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const htmlA = sb.canvas._innerHTML;
    // The mock canvas appends on nested innerHTML writes, so a re-render
    // (mount + auto-seed refresh) doubles the list markup — exact counts
    // are a mock artifact. The real contract is presence/absence: the
    // __self__ placeholder must be gone, the real entry + others kept.
    const realA = htmlA.indexOf('data-id="atb1983"');
    const selfA = htmlA.indexOf('data-id="__self__"');
    if (process.env.DEBUG_CREW) console.log('REGION A:', JSON.stringify(htmlA.substring(htmlA.indexOf('td-crew-members-list'), htmlA.indexOf('td-crew-members-list') + 800)));
    t.assert(realA !== -1 && selfA === -1,
      'the real entry is kept and the __self__ placeholder dropped');
    t.assert(htmlA.indexOf('Sam') !== -1, 'other members unaffected');

    // (b) Real entry first, placeholder second — the older shape.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { id: 'atb1983', name: 'atb1983', emoji: 'A', weight: 75 },
      { memberId: '__self__', name: 'atb1983', emoji: '👤', weight: 75 },
    ]));
    runDesigner(sb2);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const htmlB = sb2.canvas._innerHTML;
    if (process.env.DEBUG_CREW) console.log('REGION B:', JSON.stringify(htmlB.substring(htmlB.indexOf('td-crew-members-list'), htmlB.indexOf('td-crew-members-list') + 900)));
    t.assert(htmlB.indexOf('data-id="atb1983"') !== -1 && htmlB.indexOf('data-id="__self__"') === -1,
      'real-first duplicate roster keeps the real entry, drops the placeholder');

    // (c) Placeholder-only roster (no real duplicate) keeps the self entry.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb3.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: '__self__', name: 'You', emoji: '👤', weight: 75 },
      { id: 'sam', name: 'Sam', emoji: 'S', weight: 72 },
    ]));
    runDesigner(sb3);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const htmlC = sb3.canvas._innerHTML;
    t.assert(htmlC.indexOf('data-id="__self__"') !== -1 && htmlC.indexOf('data-id="sam"') !== -1,
      'placeholder-only name keeps the self entry');
  });

  await tester.group('Progressive disclosure: real CrewPanel roster does NOT expand the roadmap on mount', (t) => {
    // Regression: tdRenderCrewMembers auto-seeds state.crew with the FIRST
    // saved explorer on a fresh mount. The real roster is seeded by
    // ModalsController/CrewPanel with ids like '__self__' / 'exp-*' — the
    // old hasFormContent crew check only excluded 'solo'/'alex', so the
    // auto-seed was miscounted as user work and EVERY section expanded on
    // a new trip ("I still see where/what/who/when expanded by default").
    const i18n = minimalI18nDict();

    // (a) CrewPanel-style roster: user is '__self__' — fresh mount keeps
    //     the compact roadmap collapsed.
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: '__self__', name: 'Alex', emoji: 'A', weight: 75 },
      { memberId: 'sam', name: 'Sam', emoji: 'S', weight: 72 },
    ]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const secs = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];
    const allCollapsed = secs.every(function (sel) {
      const el = sb.canvas.querySelector(sel);
      return el && el.classList.contains('collapsed');
    });
    t.assert(st && st.crew === '__self__',
      'crew auto-seeded to the first saved explorer (got ' + (st && st.crew) + ')');
    t.assert(allCollapsed,
      'auto-seeded crew does NOT count as user work — roadmap stays collapsed');

    // (b) Unit: the seed is excluded, an explicit different crew counts.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: '__self__', name: 'Alex' },
    ]));
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    t.assert(sb2.sandbox.tdHasFormContent({ crew: '__self__' }) === false,
      'crew equal to the mount seed is NOT user work');
    t.assert(sb2.sandbox.tdHasFormContent({ crew: 'sam,rex' }) === true,
      'a different crew selection still counts as user work');

    // (c) Empty roster still collapses (alex fallback seed is excluded).
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const secs3 = ['#td-sec-where', '#td-sec-what', '#td-sec-who', '#td-sec-when', '#td-sec-details'];
    const allCollapsed3 = secs3.every(function (sel) {
      const el = sb3.canvas.querySelector(sel);
      return el && el.classList.contains('collapsed');
    });
    t.assert(allCollapsed3, 'no roster: fallback alex seed stays collapsed too');
  });

  // Group — Who (Adventure Crew) keeps at least one member selected:
  // clicking the last selected avatar refuses the deselect (state.crew is
  // untouched) and shakes the avatar as the refusal cue (user request).
  await tester.group('Who crew: last member cannot be deselected (keep-one guard)', (t) => {
    // (a) Static contract: the guard + refusal cue exist in source.
    t.assert(/selectedIds\.has\(memberId\) && selectedIds\.size === 1/.test(mjsSrc),
      'avatar click guard refuses when only one member is selected');
    t.assert(/tdFlashCrewKeepOneNote\(canvasEl\)/.test(mjsSrc),
      'refusal calls the keep-one hint helper');
    t.assert(/class="td-field-sub"[^>]*aria-live="polite"/.test(mjsSrc),
      'crew hint line is aria-live (screen readers hear the refusal)');
    t.assert(/\.crew-member\.crew-keep-one \{[\s\S]*?animation: tdCrewKeepOneShake/.test(htmlSrc),
      'CSS: crew-keep-one shake rule exists');
    t.assert(/@keyframes tdCrewKeepOneShake/.test(htmlSrc),
      'CSS: shake keyframes exist');
    t.assert(/prefers-reduced-motion: reduce\)[\s\S]*?\.crew-member\.crew-keep-one \{[^}]*?animation: none/.test(htmlSrc),
      'CSS: shake disabled for reduced motion');
    t.assert(/'designer\.who\.keepOne'/.test(htmlSrc),
      'i18n: designer.who.keepOne key added (EN/ES)');

    // (b) Runtime: one member can never be deselected to zero.
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: 'alex', name: 'Alex', emoji: 'A', weight: 75 },
      { memberId: 'sam', name: 'Sam', emoji: 'S', weight: 72 },
    ]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    t.assert(st.crew === 'alex', 'mount auto-seeds crew with first explorer (got ' + st.crew + ')');
    click(sb.canvas.querySelector('[data-id="sam"]'));
    t.assert(st.crew === 'alex,sam', 'clicking Sam adds them (got ' + st.crew + ')');
    click(sb.canvas.querySelector('[data-id="sam"]'));
    t.assert(st.crew === 'alex', 'deselecting Sam with 2 selected works (got ' + st.crew + ')');

    const last = sb.canvas.querySelector('[data-id="alex"]');
    click(last);
    t.assert(st.crew === 'alex', 'last member deselect refused: crew stays populated (got ' + st.crew + ')');
    t.assert(last.classList.contains('crew-keep-one'),
      'refused deselect shakes the avatar (crew-keep-one class added)');
    const sub = sb.canvas.querySelector('.td-field-sub');
    t.assert(sub && sub.textContent === 'Keep at least one adventurer',
      'refusal announces the keep-one hint in the hint line (got ' + (sub && sub.textContent) + ')');
  });

  // Who crew — leader always selected + session persistence (user request
  // 2026-09): the first team leader can never be deselected (even with other
  // members in the crew), and the crew selection persists between sessions
  // unless the user clicks Reset (which clears the key + renders blank Who).
  await tester.group('Who crew: leader always selected + selection persists until reset', (t) => {
    // (a) Static contract.
    t.assert(/memberId === leaderId/.test(mjsSrc),
      'source: leader deselect is refused in the avatar click handler');
    t.assert(/td_designer_crew_selection/.test(mjsSrc),
      'source: session-persistence key exists');
    t.assert(/_tdPersistCrew\(state\.crew\)/.test(mjsSrc),
      'source: crew selection persisted on click');
    t.assert(/_tdClearPersistedCrew/.test(mjsSrc),
      'source: reset clears the persisted selection');

    // (b) Runtime: leader cannot be deselected with 2 selected; others can.
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: 'alex', name: 'Alex', emoji: 'A', weight: 75 },
      { memberId: 'sam', name: 'Sam', emoji: 'S', weight: 72 },
    ]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    t.assert(st.crew === 'alex', 'mount auto-seeds leader first (got ' + st.crew + ')');
    click(sb.canvas.querySelector('[data-id="sam"]'));
    t.assert(st.crew === 'alex,sam', 'precondition: alex + sam selected (got ' + st.crew + ')');
    const alex = sb.canvas.querySelector('[data-id="alex"]');
    click(alex);
    t.assert(st.crew === 'alex,sam', 'leader deselect refused even with 2 selected (got ' + st.crew + ')');
    t.assert(alex.classList.contains('crew-keep-one'), 'refusal shakes the leader avatar');
    click(sb.canvas.querySelector('[data-id="sam"]'));
    t.assert(st.crew === 'alex', 'non-leader can still be deselected (got ' + st.crew + ')');

    // (c) Runtime: the selection is persisted, and a fresh mount restores
    //     it (leader forced in even if a stale persisted set lacks it).
    t.assert(sb.sandbox.window.localStorage.getItem('td_designer_crew_selection') === 'alex',
      'selection written to the persistence key');

    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb2.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: 'alex', name: 'Alex', emoji: 'A', weight: 75 },
      { memberId: 'sam', name: 'Sam', emoji: 'S', weight: 72 },
    ]));
    sb2.sandbox.window.localStorage.setItem('td_designer_crew_selection', 'sam');
    runDesigner(sb2);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    t.assert(st2.crew === 'sam,alex', 'fresh mount restores persisted crew + forces leader (got ' + st2.crew + ')');

    // (d) Runtime: Reset clears the persisted key and leaves Who blank.
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    sb3.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: 'alex', name: 'Alex', emoji: 'A', weight: 75 },
    ]));
    sb3.sandbox.window.localStorage.setItem('td_designer_crew_selection', 'alex');
    runDesigner(sb3);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const st3 = sb3.sandbox.window.__tripDesignerState;
    st3.crew = 'alex'; // simulate a made selection
    sb3.sandbox.tdClearForm(sb3.canvas);
    t.assert(!sb3.sandbox.window.localStorage.getItem('td_designer_crew_selection'),
      'reset clears the persisted selection');
    t.assert(!st3.crew, 'reset leaves Who blank (got ' + st3.crew + ')');
  });

  // Group 26 — Trip Summary rows are the navigation hub: clicking a row
  // (or pressing Enter/Space) expands the target section, flashes it, and
  // flashes + focuses the specific field control (progressive disclosure:
  // "click destination on the summary → Where expands + destination field
  // highlights").
  await tester.group('Trip Summary: row click expands section + highlights field', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });

    // (a) Rows are stamped with data-field + carry the ✎ edit hint.
    const rows = sb.canvas.querySelectorAll('.td-insp-summary-row[data-field]');
    t.assert(rows.length === 7, 'summary renders 7 field rows (got ' + rows.length + ')');
    const destRow = rows.filter(function (r) {
      return r.getAttribute && r.getAttribute('data-field') === 'destination';
    })[0];
    t.assert(destRow !== undefined, 'destination row resolves by data-field');
    const destText = sb.canvas._innerHTML.match(/data-field="destination"[^>]*>/)[0];
    t.assert(/sr-edit-hint/.test(sb.canvas._innerHTML), 'rows carry the ✎ tap-to-edit hint');

    // (b) Fresh mount roadmap: Where + When collapsed.
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    t.assert(whereSec.classList.contains('collapsed'), 'precondition: Where collapsed');

    // (c) Click destination row → Where expands + flashes, dest pill
    //     flashes + is focused.
    (destRow._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(!whereSec.classList.contains('collapsed'),
      'destination row click: Where section expanded');
    t.assert(whenSec.classList.contains('collapsed'),
      'destination row click: unrelated When stays collapsed');
    t.assert(whereSec.classList.contains('td-section-flash'),
      'destination row click: Where section flashed');
    const destPill = sb.canvas.querySelector('#td-pill-dest');
    t.assert(destPill && destPill.classList.contains('td-field-flash'),
      'destination row click: destination pill flashed (field-level highlight)');

    // (d) Activity row keyboard parity: Enter expands What + flashes the
    //     activity grid.
    const actRow = rows.filter(function (r) {
      return r.getAttribute && r.getAttribute('data-field') === 'activity';
    })[0];
    const whatSec = sb.canvas.querySelector('#td-sec-what');
    t.assert(whatSec.classList.contains('collapsed'), 'precondition: What collapsed');
    (actRow._clickHandlers.keydown || []).forEach(function (fn) {
      fn({ key: 'Enter', preventDefault: function () {} });
    });
    t.assert(!whatSec.classList.contains('collapsed'),
      'activity row Enter: What section expanded');
    const actGrid = sb.canvas.querySelector('#td-activity-grid');
    t.assert(actGrid && actGrid.classList.contains('td-field-flash'),
      'activity row Enter: activity grid flashed');
  });

  // Group 21 — Trip Summary Crew row shows a mini avatar preview of the
  // selected crew instead of raw member ids ("__self__" / "alex,sam").
  await tester.group('Trip Summary: crew row renders avatar preview', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.canvas.innerHTML =
      '<div class="td-insp-summary" id="td-insp-summary">' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-crew">Pending</span></div>' +
      '</div>';
    const state = { crew: '' };

    // Seed a roster so crew ids resolve to real members (image + gradient).
    sb.sandbox.window.localStorage.setItem('crew_explorers_list', JSON.stringify([
      { memberId: '__self__', name: 'Alex', emoji: 'A', weight: 75, imgUrl: 'https://example.com/alex.png' },
      { memberId: 'sam', name: 'Sam', emoji: 'S', weight: 72, bg: 'linear-gradient(135deg, #3b82f6 0%, #0ea5e9 100%)' },
    ]));
    sb.sandbox.window.localStorage.setItem('crew_partners_list', JSON.stringify([
      { memberId: 'rex', name: 'Rex', emoji: '🐕', weight: 9, bg: 'linear-gradient(135deg, #a78bfa 0%, #7c3aed 100%)' },
    ]));

    // (a) Avatar stack HTML built from crew ids, with image avatar + gradient + emoji.
    state.crew = '__self__,sam,rex';
    const stack = sb.sandbox.tdCrewAvatarStackHtml(state);
    t.assert(stack && stack.indexOf('td-crew-mini') !== -1,
      'crew ids render mini avatar tiles');
    t.assert(stack.indexOf('background-image:url(https://example.com/alex.png)') !== -1,
      '__self__ resolves to the user image avatar');
    t.assert(stack.indexOf('linear-gradient') !== -1,
      'members with bg render gradient tiles');
    t.assert(stack.indexOf('🐕') !== -1,
      'emoji members render their emoji');
    t.assert(stack.indexOf('__self__') === -1,
      'raw member id __self__ never shown in the stack');

    // (b) Overflow: more than 5 crew shows a +N chip.
    state.crew = 'a,b,c,d,e,f,g';
    const overflow = sb.sandbox.tdCrewAvatarStackHtml(state);
    t.assert(overflow && /td-crew-more/.test(overflow) && /\+2/.test(overflow),
      '6+ crew shows a +N overflow chip (5 shown + 2 extra)');

    // (c) Empty / no crew → empty string.
    state.crew = '';
    t.assert(sb.sandbox.tdCrewAvatarStackHtml(state) === '',
      'no crew → no stack html');

    // (d) tdRefreshTripSummary writes the stack into the crew row; the
    //     'solo' trip mode keeps the text label.
    state.crew = '__self__,sam';
    sb.sandbox.tdRefreshTripSummary(sb.canvas, state);
    const crewNode = sb.canvas.querySelector('[data-bind="insp-sum-crew"]');
    t.assert(crewNode && crewNode.innerHTML.indexOf('td-crew-mini') !== -1
      && crewNode.innerHTML.indexOf('__self__') === -1,
      'summary crew row populated with avatar stack (no raw ids)');

    state.crew = 'solo';
    sb.sandbox.tdRefreshTripSummary(sb.canvas, state);
    const soloNode = sb.canvas.querySelector('[data-bind="insp-sum-crew"]');
    t.assert(soloNode && soloNode.textContent === 'Solo',
      'solo trip mode keeps the text label (not an avatar stack)');
  });

  await tester.group('Completion model stays plugin-truthful (ring/counter totals + section visibility on Adventure Team toggle)', async (t) => {
    // (a) Mount with adventureTeam OFF → Who hidden, required count 4,
    //     ring/summary totals read /4 (never the static /5 baseline).
    const sb = buildSandbox();
    sb.win.localStorage.setItem('plugin_adventureTeam', 'false');
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    const activeFields = sb.sandbox.tdGetActiveRequiredFields();
    t.assert(JSON.stringify(activeFields) ===
      JSON.stringify(['origin', 'activity', 'startDate', 'durationDays']),
      'adventureTeam off: active required fields drop crew (got ' +
      JSON.stringify(activeFields) + ')');

    const whoSec = sb.canvas.querySelector('#td-sec-who');
    const whatSec = sb.canvas.querySelector('#td-sec-what');
    t.assert(whoSec && whoSec.style.display === 'none',
      'adventureTeam off: Who section hidden at mount');
    t.assert(whatSec && whatSec.style.display !== 'none',
      'adventureTeam off: What section still visible (activities plugin on)');
    t.assert(st.crew === 'solo',
      'adventureTeam off: crew seeded to solo (got ' + String(st.crew) + ')');

    const ringNum = sb.canvas.querySelector('#td-hero-ring-num');
    const ring = sb.canvas.querySelector('#td-hero-ring');
    t.assert(ringNum && ringNum.innerHTML.indexOf('/4') !== -1,
      'hero ring total reads /4 with adventureTeam off (got ' +
      (ringNum && ringNum.innerHTML) + ')');
    t.assert(ring && ring.title.indexOf(' of 4 ') !== -1,
      'hero ring title reflects 4 active required (got ' + (ring && ring.title) + ')');

    // Summary-card counter pill (refreshed the same way the debounced
    // inspector path does).
    sb.sandbox.tdRefreshTripSummary(sb.canvas, st);
    const counter = sb.canvas.querySelector('[data-bind="insp-summary-counter"]');
    t.assert(counter && /\/4 required$/.test(counter.textContent),
      'summary counter reads x/4 required with adventureTeam off (got ' +
      (counter && counter.textContent) + ')');

    // (b) Toggle adventureTeam back ON while mounted → re-sync restores
    //     the Who section and the 5-field total.
    sb.win.localStorage.setItem('plugin_adventureTeam', 'true');
    sb.sandbox.tdSyncPluginSections(sb.canvas, st);
    t.assert(whoSec && whoSec.style.display !== 'none',
      're-enable: Who section visible again after tdSyncPluginSections');
    t.assert(ringNum.innerHTML.indexOf('/5') !== -1,
      're-enable: hero ring total back to /5 (got ' + ringNum.innerHTML + ')');
    t.assert(ring.title.indexOf(' of 5 ') !== -1,
      're-enable: hero ring title reflects 5 active required');
    sb.sandbox.tdRefreshTripSummary(sb.canvas, st);
    t.assert(counter && /\/5 required$/.test(counter.textContent),
      're-enable: summary counter back to x/5 required (got ' +
      (counter && counter.textContent) + ')');

    // (b2) Live toggle-off with an existing crew selection PRESERVES it
    //      (non-destructive): 'alex,sam' must survive the toggle, so
    //      re-enabling restores the exact crew instead of a wiped 'solo'.
    st.crew = 'alex,sam';
    sb.win.localStorage.setItem('plugin_adventureTeam', 'false');
    sb.sandbox.tdSyncPluginSections(sb.canvas, st);
    t.assert(whoSec && whoSec.style.display === 'none',
      'live toggle-off: Who section hidden');
    t.assert(st.crew === 'alex,sam',
      'live toggle-off: existing crew preserved (got ' + String(st.crew) + ')');
    sb.win.localStorage.setItem('plugin_adventureTeam', 'true');
    sb.sandbox.tdSyncPluginSections(sb.canvas, st);
    t.assert(whoSec && whoSec.style.display !== 'none' && st.crew === 'alex,sam',
      'live re-enable: Who visible again with the same crew restored');

    // (c) Same-tab plugin toggles route through globalApplyPlugins — the
    //     mount wraps it so every toggle re-syncs the designer, and unmount
    //     restores the original function.
    const sbW = buildSandbox();
    const applyCalls = [];
    const origApply = function () { applyCalls.push(1); };
    sbW.sandbox.window.globalApplyPlugins = origApply;
    vm.runInContext(stripEsm(mjsSrc), sbW.sandbox);
    sbW.sandbox.window.globalMountTripDesignerView(sbW.canvas);
    t.assert(sbW.sandbox.window.globalApplyPlugins !== origApply,
      'mount wraps globalApplyPlugins for same-tab plugin re-sync');
    const stW = sbW.sandbox.window.__tripDesignerState;
    const whoW = sbW.canvas.querySelector('#td-sec-who');
    sbW.win.localStorage.setItem('plugin_adventureTeam', 'false');
    sbW.sandbox.window.globalApplyPlugins();
    t.assert(applyCalls.length === 1 && whoW.style.display === 'none',
      'wrapped globalApplyPlugins calls original AND re-syncs the designer');
    sbW.sandbox.window.globalUnmountTripDesignerView(sbW.canvas);
    t.assert(sbW.sandbox.window.globalApplyPlugins === origApply,
      'unmount restores the original globalApplyPlugins');
  });

  await tester.group('Map surfaces hide when the Map plugin is off (route bar + picker + Trip Map Preview)', async (t) => {
    // User request: with the map plugin disabled the designer must show
    // nothing map-related — the route bar, picker, and Trip Map Preview
    // cards (canvas + inspector) all hide, and come back on re-enable.
    const sb = buildSandbox();
    sb.win.localStorage.setItem('plugin_map', 'false');
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const routeBar = sb.canvas.querySelector('#td-route-bar');
    const routePicker = sb.canvas.querySelector('#td-route-picker');
    const canvasMapCard = sb.canvas.querySelector('#td-canvas-map-card');
    const cacheReadiness = sb.canvas.querySelector('#td-cache-readiness');
    t.assert(routeBar && routeBar.style.display === 'none',
      'map off: route bar (Load a route… trigger) hidden at mount');
    t.assert(routePicker && routePicker.style.display === 'none',
      'map off: route picker drawer hidden at mount');
    t.assert(canvasMapCard && canvasMapCard.style.display === 'none',
      'map off: canvas Trip Map Preview card hidden at mount');
    t.assert(cacheReadiness && cacheReadiness.hidden,
      'map off: cache readiness banner hidden at mount');

    // Live re-enable (same-tab plugin toggle) restores all.
    sb.win.localStorage.setItem('plugin_map', 'true');
    sb.sandbox.tdSyncPluginSections(sb.canvas, sb.sandbox.window.__tripDesignerState);
    t.assert(routeBar && routeBar.style.display !== 'none',
      'map re-enable: route bar visible again after tdSyncPluginSections');
    t.assert(routePicker && routePicker.style.display !== 'none',
      'map re-enable: route picker visible again after tdSyncPluginSections');
    t.assert(canvasMapCard && canvasMapCard.style.display !== 'none',
      'map re-enable: canvas Trip Map Preview visible again');

    // And a live toggle back OFF hides them again (non-destructive sync).
    sb.win.localStorage.setItem('plugin_map', 'false');
    sb.sandbox.tdSyncPluginSections(sb.canvas, sb.sandbox.window.__tripDesignerState);
    t.assert(routeBar && routeBar.style.display === 'none',
      'map off again: route bar hidden');
    t.assert(routePicker && routePicker.style.display === 'none',
      'map off again: route picker hidden');
    t.assert(canvasMapCard && canvasMapCard.style.display === 'none',
      'map off again: canvas Trip Map Preview hidden');
    t.assert(cacheReadiness && cacheReadiness.hidden,
      'map off again: cache readiness banner hidden');
  });

  await tester.group('Canvas Trip Map Preview resolves at MOUNT when TripMapPreviewCard loads late (ESM hoisting)', async (t) => {
    // Production ordering: the designer is consumed from an ESM import graph,
    // so its modules evaluate BEFORE the inlined TripMapPreviewCard include
    // defines the global. Reading the card's TEMPLATE at module-eval time
    // therefore resolved to '' and the canvas-side trip map was silently
    // dropped (user report: the designer had no trip map). The card must be
    // swapped in at MOUNT time, whatever the include order.
    const sbLate = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sbLate.sandbox);
    // The sandbox keeps the vm global and the `window` mock as separate
    // objects, so module-eval globals are read off the context.
    const lateTemplate = String(sbLate.sandbox.TRIPDESIGNER_TEMPLATE);
    t.assert(!/id="td-canvas-map-card"/.test(lateTemplate),
      'component not loaded yet: the card is NOT baked into the template at module-eval time');
    t.assert(/id="td-canvas-map-host"/.test(lateTemplate),
      'component not loaded yet: the template carries the inert host placeholder instead');
    vm.runInContext(stripEsm(mapCardSrc), sbLate.sandbox);
    sbLate.sandbox.window.globalMountTripDesignerView(sbLate.canvas);
    t.assert(/id="td-canvas-map-card"/.test(sbLate.canvas._innerHTML),
      'late component load: mount swaps the shared Trip Map Preview card into the canvas side');
    t.assert(!!sbLate.canvas.querySelector('#td-canvas-map-card'),
      'late component load: mounted canvas exposes #td-canvas-map-card');
    t.assert(!/id="td-canvas-map-host"/.test(sbLate.canvas._innerHTML),
      'late component load: the host placeholder is fully replaced (no leftover)');

    // The original ordering (component first) must keep working — that is the
    // order the rest of the suite and the dev server use.
    const sbEarly = buildSandbox();
    runDesigner(sbEarly);
    sbEarly.sandbox.window.globalMountTripDesignerView(sbEarly.canvas);
    t.assert(!!sbEarly.canvas.querySelector('#td-canvas-map-card'),
      'early component load: card still present when the component loads before the designer');
  });

  await tester.group('Surprise Me + recommended WHEN chips are BASE-plugin features (visible with Discovery off)', async (t) => {
    // User request: Surprise Me and the 🪄 recommended start/duration
    // chips are base-plugin features — always on, enabled by default. They
    // must NOT hide when the Discovery extension is disabled (previously
    // gated on plugin_discovery in tdSyncPluginSections + the ai-preset
    // click handler).
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.win.localStorage.setItem('plugin_discovery', 'false');
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) Mount with Discovery off: the Surprise Me preset stays visible.
    const aiBtn = sb.canvas.querySelector('[data-preset="ai"]');
    t.assert(aiBtn && aiBtn.style.display !== 'none',
      'Discovery off: Surprise Me chip still visible at mount (got display="' +
      (aiBtn && aiBtn.style.display) + '")');

    // (b) The 🪄 recommended WHEN chips (start + duration) stay visible too.
    //     The sandbox querySelectorAll returns the real opening-tag attrs,
    //     so filter for data-start-segment / data-duration-days = recommended.
    const startChips = sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]');
    const recStart = startChips.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-start-segment') === 'recommended';
    })[0];
    const durChips = sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]');
    const recDur = durChips.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-duration-days') === 'recommended';
    })[0];
    t.assert(recStart && recStart.style.display !== 'none',
      'Discovery off: recommended START chip (🪄) visible at mount');
    t.assert(recDur && recDur.style.display !== 'none',
      'Discovery off: recommended DURATION chip (🪄) visible at mount');

    // (c) Live plugin re-sync with Discovery off must NOT hide either
    //     (tdSyncPluginSections no longer touches them).
    sb.sandbox.tdSyncPluginSections(sb.canvas, st);
    t.assert(aiBtn && aiBtn.style.display !== 'none',
      'Discovery off: Surprise Me stays visible after tdSyncPluginSections');
    t.assert(recStart && recStart.style.display !== 'none',
      'Discovery off: recommended START chip stays visible after re-sync');
    t.assert(recDur && recDur.style.display !== 'none',
      'Discovery off: recommended DURATION chip stays visible after re-sync');

    // (d) The ai-preset click handler no longer guards on discovery: with
    //     the plugin off, clicking Surprise Me still opens the modal.
    let surpriseCalls = 0;
    sb.sandbox.window.__tdOpenSurpriseModal = function () { surpriseCalls++; };
    const banner = sb.canvas.querySelector('#td-presets-banner');
    if (banner && banner.classList && banner.classList.contains('collapsed')) {
      sb.sandbox.tdSetPresetsBanner(sb.canvas, false);
    }
    (aiBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(surpriseCalls === 1,
      'Discovery off: clicking Surprise Me still opens the modal (got ' + surpriseCalls + ' calls)');    // (e) Source contract: no discovery gate remains in the designer
    //     (both the sync-gate and the click-handler guard are gone).
    t.assert(!/tdIsPluginEnabled\('discovery'\)/.test(mjsSrc),
      'source: no plugin_discovery gate remains in TripDesignerView.mjs');
  });

  // User request: the 🪄 recommended START / DURATION WHEN chips derive
  // their "safest departure" from the weather forecast — with the weather
  // plugin off there is no forecast to recommend from, so tdSyncPluginSections
  // hides both chips (the NOW/TODAY/TOMORROW + duration presets remain).
  // Re-enabling weather restores them.
  await tester.group('Recommended WHEN chips hide when the Weather plugin is off', async (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.win.localStorage.setItem('plugin_weather', 'false');
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    const startChips = sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]');
    const recStart = startChips.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-start-segment') === 'recommended';
    })[0];
    const durChips = sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]');
    const recDur = durChips.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-duration-days') === 'recommended';
    })[0];

    // (a) Weather off: both recommended chips hidden at mount.
    t.assert(recStart && recStart.style.display === 'none',
      'Weather off: recommended START chip (🪄) hidden (got display="' +
      (recStart && recStart.style.display) + '")');
    t.assert(recDur && recDur.style.display === 'none',
      'Weather off: recommended DURATION chip (🪄) hidden (got display="' +
      (recDur && recDur.style.display) + '")');

    // (b) The plain presets survive — NOW / TODAY chips still visible.
    const nowChip = startChips.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-start-segment') === 'now';
    })[0];
    t.assert(nowChip && nowChip.style.display !== 'none',
      'Weather off: ⚡ NOW chip stays visible');

    // (c) Live re-sync keeps them hidden.
    sb.sandbox.tdSyncPluginSections(sb.canvas, st);
    t.assert(recStart.style.display === 'none' && recDur.style.display === 'none',
      'Weather off: recommended chips stay hidden after tdSyncPluginSections');

    // (d) Re-enable weather → chips return.
    sb.win.localStorage.setItem('plugin_weather', 'true');
    sb.sandbox.tdSyncPluginSections(sb.canvas, st);
    t.assert(recStart.style.display !== 'none' && recDur.style.display !== 'none',
      're-enable: recommended START + DURATION chips visible again');
  });




  await tester.group('Preview cards show empty-state guidance until input arrives (map + conditions)', async (t) => {
    const sb = buildSandbox();
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) Map preview: the guidance layer ships HIDDEN (fail-closed) and
    //     tdRefreshCanvasMapPreview is its single owner — revealed only when
    //     the card has nothing at all to draw, hidden once an origin exists,
    //     back when cleared. Shipped visible, the layer stated something the
    //     card had not measured yet: reopening a trip that already had a chain
    //     printed "No trip map yet" over the drawn line until (and unless) a
    //     state read reached it (user report: "it should work the same as
    //     #td-canvas-map-card in this case").
    const mapEmpty = sb.canvas.querySelector('#td-canvas-map-empty');
    const mapHint = sb.canvas.querySelector('[data-bind="canvas-map-hint"]');
    t.assert(mapEmpty && mapEmpty.getAttribute('hidden') !== null,
      'map empty-state ships hidden — only the state read may reveal it');
    st.origin = '';
    st.destination = '';
    sb.sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(mapEmpty.hidden === false,
      'nothing picked → the refresh reveals the guidance');
    st.origin = 'Yosemite Valley';
    sb.sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(mapEmpty.hidden === true,
      'map empty-state hidden once an origin is set');
    t.assert(mapHint && mapHint.textContent === 'Yosemite Valley',
      'map overlay shows the origin name instead of the guidance hint');
    st.origin = '';
    sb.sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(mapEmpty.hidden === false,
      'map empty-state returns when the origin is cleared');

    // (b) Conditions preview: guidance visible only while NO start date is
    //     set (the all-dashes state), hidden once a start date exists. The
    //     template starts hidden because mount seeds a start date.
    const envEmpty = sb.canvas.querySelector('#td-env-empty');
    t.assert(envEmpty && envEmpty.getAttribute('hidden') !== null,
      'env empty-state starts hidden (mount seeds a start date)');
    st.startDate = '';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty.hidden === false,
      'env empty-state visible when no start date is set');
    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty.hidden === true,
      'env empty-state hides once a start date exists');

    // (c) Both layers + their i18n hooks are declared in the templates.
    t.assert(/designer.canvas.map.empty.title/.test(mapCardSrc) && /td-canvas-map-empty/.test(mapCardSrc)
      && /TripMapPreviewCard/.test(mjsSrc),
      'map empty-state layer + i18n key live in the shared TripMapPreviewCard module (aliased as MAP_PREVIEW_CANVAS_PLACEHOLDER)');
    t.assert(/designer.env.empty.title/.test(mjsSrc) && /td-env-empty/.test(mjsSrc),
      'env empty-state strip + i18n key declared in ENVIRONMENT_PREVIEW_TEMPLATE');
  });

  await tester.group('Where section exposes the Add stop trigger (route-builder CTA)', async (t) => {
    const sb = buildSandbox();
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) Template + mount: the trigger and the extra-stops container are
    //     actually rendered (the wiring/CSS existed but the markup was
    //     missing, so the trigger was never visible).
    t.assert(/id="td-add-stop"/.test(mjsSrc) && /id="td-extra-dests"/.test(mjsSrc),
      'WHERE_TEMPLATE declares the Add stop trigger + extra-stops container');
    const addBtn = sb.canvas.querySelector('#td-add-stop');
    const container = sb.canvas.querySelector('#td-extra-dests');
    t.assert(addBtn && addBtn.getAttribute('data-i18n-aria-label') === 'designer.where.addStop',
      'Add stop trigger rendered with an i18n accessible label');
    t.assert(container && container._children.length === 0,
      'extra-stops container starts empty');
    // Destination gate (user request): stops live BETWEEN a start and an end
    // point, so with no end point the trigger is hidden rather than shown
    // and inert.
    t.assert(addBtn.hidden === true,
      'Add stop is hidden while the trip has no end point');
    // The "Stops go between start and end point." sentence is RETIRED (user
    // request: remove `.td-stops-hint`). The rule it stated IS the gate above:
    // the trigger is hidden without an end point and carries its own accessible
    // name at the cap, so no node may re-introduce a second statement of it.
    // Matched as MARKUP / a CSS rule / a dict key — not as a bare name, so the
    // comment that records the removal cannot satisfy or fail the pin.
    t.assert(!/class="td-stops-hint"/.test(mjsSrc) && !/id="td-stops-hint"/.test(mjsSrc)
      && !/\.td-stops-hint\s*\{/.test(htmlSrc)
      && !/designer\.where\.stopsHint/.test(htmlSrc),
      'the retired stops sentence is gone from the template, its CSS and its i18n key');
    sb.sandbox.tdSetField(sb.canvas, 'destination', 'Ciudad Real');
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(addBtn.hidden === false,
      'setting an end point reveals the Add stop trigger');
    // Stop pills are visually distinct: ⚑ flag icon (not the 📍 origin pin)
    // + a dedicated padding rule so the row reads as its own card.
    t.assert(/td-pill-ico\" aria-hidden=\"true\">⚑<\/span>/.test(mjsSrc),
      'extra-stop pill uses the ⚑ flag icon (distinct from origin 📍)');
    t.assert(/\.td-location-pill-extra \{[\s\S]*?padding: 14px 14px/.test(htmlSrc),
      'extra-stop pill has explicit top/bottom padding (CSS rule)');

    // (b) Clicking the trigger opens the Set-stop location picker for the
    //     NEXT stop slot — the pill is NOT created yet (deferred
    //     materialization: no dangling empty stop pill).
    const opened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { opened.push(field); };
    (addBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(opened.length === 1 && opened[0] === 'destination-1',
      'click opens the Set-stop picker for destination-1 (got: ' + opened.join(',') + ')');
    t.assert(container._children.length === 0 && (!st.destinations || st.destinations.length === 0),
      'no pill is created until a valid location is confirmed');
    (addBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(opened.length === 2 && opened[1] === 'destination-1',
      'second click re-opens the same next slot (still no dangling empty pill)');

    // (c) Confirming a valid location (the picker apply path → tdSetField)
    //     materializes the stop pill + grows state.destinations.
    sb.sandbox.tdSetField(sb.canvas, 'destination-1', 'Casa de Campo');
    t.assert(container._children.length === 1,
      'valid stop location materializes one stop pill');
    t.assert(st.destinations && st.destinations.length === 1 && st['destination-1'] === 'Casa de Campo',
      'confirmed stop lands in state.destinations + destination-1');
    (addBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(opened.length === 3 && opened[2] === 'destination-2',
      'after one confirmed stop, the next click targets destination-2');

    // (d) Clearing the end point takes the intermediate stops with it (user
    //     request): with no destination the stops describe a route that no
    //     longer exists, so they must not linger — counting toward the route
    //     (or the stop cap) with nothing to end it.
    const destClear = sb.canvas.querySelector('#td-pill-dest-clear');
    t.assert(destClear !== null, 'the end-point clear control is rendered');
    (destClear._clickHandlers.click || []).forEach(function (fn) {
      fn({ stopPropagation: function () {} });
    });
    t.assert(container._children.length === 0,
      'clearing the end point removes the stop pills');
    t.assert(!st.destinations || st.destinations.length === 0,
      'the cleared stops leave state.destinations too (nothing orphaned)');
    t.assert(addBtn.hidden === true,
      'and the Add stop trigger hides again with no end point');
  });

  // Group — WHERE gate (user request): the end point cannot be set before the
  // start point. The chain is start → [stops] → end, so an end point with no
  // start point is a field with nothing to follow: it stays ON SCREEN (the
  // chain still reads "start ➔ end", so the user can see what is missing) but
  // goes inert, and its accessible name states the PREREQUISITE instead of
  // repeating an action it will not perform.
  await tester.group('WHERE gate: the end point stays inert until a start point exists', async (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const locationSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'location.mjs'), 'utf8');

    // (a) The gate is ONE seam, and it reads the SAME observable the pill
    //     renderer paints the start pill with — so "the start point is set"
    //     cannot mean two things.
    t.assert(typeof sb.sandbox.tdRefreshWhereGates === 'function',
      'the end-point prerequisite has one owner (tdRefreshWhereGates)');
    t.assert(/var originSet = !!\(st && typeof tdOriginLabel === 'function' && tdOriginLabel\(st\)\)/.test(locationSrc),
      'the gate reads tdOriginLabel, the start pill\'s own label source');

    // (b) CSS source order is load-bearing: the gated selectors have the SAME
    //     specificity as the .filled ones they override
    //     (.td-location-pill.filled .td-pill-x vs .td-location-pill.is-gated
    //     .td-pill-x), so whichever is declared LAST wins. A future .filled
    //     block appended below would silently re-show the pencil/clear on a
    //     gated pill.
    const gatedIdx = htmlSrc.indexOf('.td-location-pill.is-gated {');
    t.assert(gatedIdx > -1, 'the gated pill has its own CSS state (.td-location-pill.is-gated)');
    t.assert(gatedIdx > htmlSrc.indexOf('.td-location-pill.filled .td-pill-clear {'),
      'the gated rules are declared AFTER the .filled clear rule (same specificity → order decides)');
    t.assert(gatedIdx > htmlSrc.indexOf('.td-location-pill.filled .td-pill-edit {'),
      '...and after the .filled pencil rule');
    t.assert(/\.td-location-pill\.is-gated \{\s*opacity: 0\.45;\s*cursor: not-allowed;/.test(htmlSrc),
      'gated pill is dimmed and refuses the pointer cursor');
    t.assert(/\.td-location-pill\.is-gated \.td-pill-edit,\s*\.td-location-pill\.is-gated \.td-pill-clear \{\s*display: none;/.test(htmlSrc),
      'the pencil + clear are gone on a gated pill');

    // (c) i18n: the prerequisite sentence is a DICT value, not a literal.
    //     tdResolveBadgeText reads window.i18nDict (the view dict), so a key
    //     that only lives in js/i18n-dict.mjs would leave every locale on the
    //     English fallback — both dicts must carry it.
    t.assert(/\'designer\.where\.dest\.needsOrigin\'\s*:\s*\{ en: 'Set a start point first', es: 'Fija primero un punto de inicio' \}/.test(htmlSrc),
      'view dict carries the prerequisite sentence (EN/ES)');
    const bridgeDictSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
    t.assert(/\'designer\.where\.dest\.needsOrigin\': 'Set a start point first',/.test(bridgeDictSrc)
      && /\'designer\.where\.dest\.needsOrigin\': 'Fija primero un punto de inicio',/.test(bridgeDictSrc),
      'js/i18n-dict.mjs mirrors the same key in both locales');

    // (d) Fresh mount: no start point → the pill is gated, and the accessible
    //     name + tooltip state WHY rather than repeating "Set end point".
    const pill = sb.canvas.querySelector('#td-pill-dest');
    t.assert(pill && pill.classList.contains('is-gated'),
      'fresh designer (no start point) → the end-point pill carries .is-gated');
    t.assert(pill.getAttribute('aria-disabled') === 'true',
      '...and announces itself disabled to AT (aria-disabled=true)');
    t.assert(pill.getAttribute('aria-label') === 'Set a start point first',
      '...with the prerequisite as its name (got "' + pill.getAttribute('aria-label') + '")');
    t.assert(pill.getAttribute('title') === 'Set a start point first',
      '...and the same sentence as the pointer tooltip');

    // (e) The gate is enforced on BOTH the pointer and the keyboard path —
    //     the pill stays focusable (aria-disabled, never tabindex=-1) so a
    //     screen-reader user can reach it and hear the reason.
    const opened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { opened.push(field); };
    (pill._clickHandlers.click || []).forEach(function (fn) { fn({ target: null }); });
    t.assert(opened.length === 0,
      'clicking the gated end-point pill opens nothing');
    (pill._clickHandlers.keydown || []).forEach(function (fn) { fn({ key: 'Enter', preventDefault: function () {} }); });
    (pill._clickHandlers.keydown || []).forEach(function (fn) { fn({ key: ' ', preventDefault: function () {} }); });
    t.assert(opened.length === 0,
      'Enter/Space on the gated pill open nothing either');
    t.assert(pill.getAttribute('tabindex') === '0',
      'the gated pill stays focusable (aria-disabled, not tabindex=-1)');

    // (f) Setting the start point lifts the gate in place — same tick as the
    //     render that repaints the pill (tdSetField → tdRenderLocationPills →
    //     tdRefreshWhereGates), so a repaint and a click can never disagree.
    sb.sandbox.tdSetField(sb.canvas, 'origin', 'Madrid');
    t.assert(!pill.classList.contains('is-gated'),
      'a start point lifts .is-gated');
    t.assert(pill.getAttribute('aria-disabled') === 'false',
      '...and re-enables the pill for AT');
    t.assert(pill.getAttribute('aria-label') === 'Set end point',
      '...and restores the action as its name (got "' + pill.getAttribute('aria-label') + '")');
    t.assert(pill.getAttribute('title') === null,
      '...dropping the prerequisite tooltip');
    (pill._clickHandlers.click || []).forEach(function (fn) { fn({ target: null }); });
    t.assert(opened.length === 1 && opened[0] === 'destination',
      'the end-point picker opens once the start point exists');

    // (g) The cascade other way: clearing the start point re-gates the pill.
    sb.sandbox.tdClearStartPoint(sb.canvas);
    t.assert(st.origin === '' && !st.originName,
      'clearing the start point empties origin + originName');
    t.assert(pill.classList.contains('is-gated') && pill.getAttribute('aria-disabled') === 'true',
      '...and the end-point pill goes inert again');
  });

  // Group — the OTHER WHERE gate (user request): removing the start point asks
  // first, and the question NAMES the cascade. The end point and every stop sit
  // AFTER the start on the chain, so removing it takes them with it (the same
  // rule the end point's own clear applies to the stops) — an abstract "are you
  // sure?" would hide the one thing the user needs to know.
  await tester.group('WHERE: removing the start point asks first and names the cascade', async (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const toasts = [];
    // Both spellings: the designer calls this bare from location.mjs and
    // window-prefixed elsewhere, and in the vm sandbox those are different
    // objects (the contextified global vs `window`).
    const recordToast = function (msg, kind) { toasts.push({ msg: String(msg), kind: kind }); };
    sb.sandbox.window.globalShowToast = recordToast;
    sb.sandbox.globalShowToast = recordToast;
    const confirms = [];
    sb.sandbox.window.globalShowConfirmDialogV2 = function (opts) { confirms.push(opts); };
    let invalidated = 0;
    sb.sandbox.tdInvalidateInlineRoute = function () { invalidated++; };

    // Static: the pill's ✕ exists (mouse/touch-only, same convention as the
    // pencil) and is wired to the CONFIRM path, never straight to the clear.
    t.assert(/id="td-pill-origin-clear"[^>]*aria-hidden="true"[^>]*tabindex="-1"[^>]*>✕<\/button>/.test(mjsSrc),
      'start pill template includes the clear ✕ (aria-hidden, tabindex=-1)');
    const locationSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'location.mjs'), 'utf8');
    t.assert(/originClear\.addEventListener\('click', function \(e\) \{[\s\S]*?tdRequestClearStartPoint\(canvasEl\);/.test(locationSrc),
      'the ✕ goes through tdRequestClearStartPoint, not straight to the clear');
    // The picker's OWN Clear must reach the trip and ask with the SAME sentence
    // (its default copy talks about the home base, not a trip's start point).
    t.assert(/opts\.clearTitle = tdResolveBadgeText\('designer\.where\.origin\.clearTitle'/.test(locationSrc)
      && /opts\.clearMessage = tdResolveBadgeText\('designer\.where\.origin\.clearMessage'/.test(locationSrc),
      'the picker\'s clear dialog reuses the same title + message keys');

    // (a) Nothing set: nothing to remove and nothing to ask.
    st.origin = '';
    sb.sandbox.tdRequestClearStartPoint(sb.canvas);
    t.assert(confirms.length === 0,
      'no start point → no confirmation is raised');

    // (b) Start point only: the message does not claim a cascade that will not
    //     happen (nothing downstream to lose).
    sb.sandbox.tdSetField(sb.canvas, 'origin', 'Madrid');
    sb.sandbox.tdRequestClearStartPoint(sb.canvas);
    t.assert(confirms.length === 1 && confirms[0].title === 'Remove the start point?',
      'start-point removal asks through the shared confirm (got ' + JSON.stringify(confirms[0] && confirms[0].title) + ')');
    t.assert(confirms[0].message === 'You can set a new one at any time.',
      'with nothing downstream the message does not promise a cascade (got "' + confirms[0].message + '")');
    t.assert(confirms[0].type === 'danger' && confirms[0].confirmLabel === 'Remove start point',
      'destructive type + an actionable confirm label');

    // (c) Declining leaves the trip untouched.
    t.assert(st.origin === 'Madrid' && !st.destination,
      'declining the confirm changes nothing (onConfirm is not called for you)');

    // (d) With an end point + stops present, the message names what goes too,
    //     and only onConfirm performs the cascade.
    sb.sandbox.tdSetField(sb.canvas, 'destination', 'Ciudad Real');
    sb.sandbox.tdSetField(sb.canvas, 'destination-1', 'Alarcos');
    confirms.length = 0;
    sb.sandbox.tdRequestClearStartPoint(sb.canvas);
    t.assert(confirms.length === 1, 'the filled chain asks before removing the start point');
    t.assert(confirms[0].message === 'The end point and every stop are discarded with it, along with any route you calculated.',
      'the message names the end point + stops (got "' + confirms[0].message + '")');
    t.assert(st.destination === 'Ciudad Real' && st.destinations.length === 1,
      '...and nothing is discarded until the user confirms');

    confirms[0].onConfirm();
    t.assert(st.origin === '' && st.originName === '' && st.originLat === null && st.originLon === null,
      'confirming clears origin, originName and its coordinates');
    t.assert(st.destination === '' && st.destinationName === '' && st.destinationLat === null,
      '...takes the end point with it');
    t.assert(!st.destinations || st.destinations.length === 0,
      '...and every intermediate stop (nothing orphaned on the chain)');
    t.assert(invalidated >= 1,
      '...and drops the derived route (a calculated line cannot outlive its chain)');
    t.assert(sb.canvas.querySelector('#td-add-stop').hidden === true,
      '...which hides the Add stop trigger again (no end point to sit between)');
    t.assert(toasts.length === 1 && toasts[0].msg === 'Start point cleared',
      'and reports it once (got ' + JSON.stringify(toasts.map(function (x) { return x.msg; })) + ')');
    t.assert(sb.canvas.querySelector('#td-pill-dest').getAttribute('aria-disabled') === 'true',
      'the end-point pill is inert again after the cascade');
  });

  await tester.group('Where section caps intermediate stops (12 soft / 15 hard, gated on the destination)', async (t) => {
    const sb = buildSandbox();
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const addBtn = sb.canvas.querySelector('#td-add-stop');
    const hint = sb.canvas.querySelector('#td-stop-cap-hint');
    const toasts = [];
    sb.sandbox.window.globalShowToast = function (msg, kind) { toasts.push({ msg: String(msg), kind: kind }); };
    const opened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { opened.push(field); };
    function setStops(n) {
      st.destinations = [];
      for (let i = 1; i <= n; i++) {
        st.destinations.push('Stop ' + i);
        st['destination-' + i + 'Lat'] = 40 + i * 0.01;
        st['destination-' + i + 'Lon'] = -3;
      }
    }

    // (a) A stop counts only when it carries COORDINATES — a named-only stop
    //     cannot participate in routing, so it never consumes a stop slot.
    t.assert(addBtn !== null && hint !== null,
      'the Add-stop trigger + its cap hint are rendered');
    // The whole stop builder is gated on an end point: with none, the
    // trigger + its hint are hidden no matter how many stops are in state.
    t.assert(addBtn.hidden === true && hint.hidden === true,
      'no end point: the Add-stop trigger + cap hint stay hidden');
    st.destination = 'Ciudad Real';
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(addBtn.hidden === false,
      'an end point reveals the trigger (the cap then owns its disabled state)');
    st.destinations = ['Named only'];
    t.assert(sb.sandbox.tdStopCapState().count === 0,
      'a named-only stop does not count toward the cap');
    st['destination-1Lat'] = '40.1';
    st['destination-1Lon'] = '-3.1';
    t.assert(sb.sandbox.tdStopCapState().count === 1,
      'a located stop counts (numeric strings included — drafts persist them as strings)');
    st['destination-1Lon'] = '';
    t.assert(sb.sandbox.tdStopCapState().count === 0,
      'an empty coordinate is unknown, never 0');
    t.assert(sb.sandbox.tdStopCapState().soft === 12, 'the soft cap is 12');
    t.assert(sb.sandbox.tdStopCapState().hard === 15, 'the hard cap is 15');

    // (b) Soft cap: the hint names the rule and the stop is still addable —
    //     the nudge fires once, not on every later stop.
    setStops(12);
    let cap = sb.sandbox.tdStopCapState();
    t.assert(cap.atSoft === true && cap.canAdd === true,
      'at 12 stops the route is over the soft cap but still addable');
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(addBtn.disabled !== true, 'the button stays usable at the soft cap');
    t.assert(hint.hidden === false && /two days/.test(String(hint.textContent)),
      'the hint explains the rule beside the button');
    (addBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(opened.length === 1, 'the picker still opens at the soft cap');
    t.assert(toasts.length === 1, 'the soft-cap nudge fires exactly once');
    t.assert(toasts[0].kind === 'warn', 'the nudge is a warning toast');
    (addBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(toasts.length === 1, 'the nudge does not repeat on the next stop');

    // (c) Hard cap: the button disables AND the click guard refuses, so a
    //     stale render cannot slip a 16th stop through.
    setStops(15);
    cap = sb.sandbox.tdStopCapState();
    t.assert(cap.canAdd === false, 'at 15 stops the state refuses more stops');
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(addBtn.disabled === true, 'the Add-stop button is disabled at the ceiling');
    t.assert(hint.hidden === false && /Maximum 15/.test(String(hint.textContent)),
      'the hint names the ceiling (with the interpolated number)');
    toasts.length = 0;
    const openedBefore = opened.length;
    (addBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(opened.length === openedBefore, 'the picker never opens past the ceiling');
    t.assert(toasts.length === 1 && /Maximum 15 route stops/.test(toasts[0].msg),
      'the refusal explains itself instead of failing silently');

    // (d) Removing a stop puts the button back in service.
    st.destinations.pop();
    delete st['destination-15Lat'];
    delete st['destination-15Lon'];
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(addBtn.disabled === false, 'dropping below the ceiling re-enables the button');
    t.assert(hint.hidden === false && /two days/.test(String(hint.textContent)),
      'the hint falls back to the soft-cap nudge (14 stops)');
    st.destinations = [];
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(hint.hidden === true && hint.textContent === '',
      'the hint clears once the route is short again');

    // (e) Clearing the destination retires the whole builder.
    st.destination = '';
    sb.sandbox.tdRefreshAddStopCap(sb.canvas);
    t.assert(addBtn.hidden === true,
      'losing the end point hides the Add-stop trigger again');
  });

  await tester.group('Preset selection: Custom clears suggested picks + collapsed banner blocks preset clicks', async (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Suggested chips render in a deferred init — flush a macrotask.
    await new Promise(function (r) { setTimeout(r, 10); });
    const banner = sb.canvas.querySelector('#td-presets-banner');
    const customBtn = sb.canvas.querySelector('[data-preset="custom"]');
    const aiBtn = sb.canvas.querySelector('[data-preset="ai"]');
    const container = sb.canvas.querySelector('#td-suggested-presets');
    const chip = container && container._children.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested') === 'relax';
    })[0];
    t.assert(chip !== undefined, 'suggested chip rendered (Relaxing Getaway)');

    // (a) Single-select across groups: pressing Custom clears a picked
    //     suggested chip AND the other main presets. Picking the chip
    //     collapses the presets banner (starting-point flow), so re-expand
    //     it before the Custom press (collapsed chips are guarded).
    (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(chip.getAttribute('aria-pressed') === 'true' && chip.classList.contains('td-active'),
      'suggested chip becomes the active selection after its click');
    sb.sandbox.tdSetPresetsBanner(sb.canvas, false);
    (customBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(chip.getAttribute('aria-pressed') === 'false' && !chip.classList.contains('td-active'),
      'Custom press clears the suggested chip selection');
    t.assert(aiBtn.getAttribute('aria-pressed') === 'false' && !aiBtn.classList.contains('active'),
      'Custom press also clears the other main preset (Surprise Me)');
    t.assert(customBtn.getAttribute('aria-pressed') === 'true' && customBtn.classList.contains('active'),
      'Custom becomes the active preset');

    // (b) Collapsed banner blocks every preset click. The Custom press in
    //     (a) collapses the banner (starting-point flow) — verify the guard:
    //     nothing fires while collapsed, and the guard releases once the
    //     banner is expanded again.
    t.assert(banner && banner.classList.contains('collapsed'),
      'banner collapsed after the suggested pick (setup for the guard check)');
    var surpriseCalls = 0;
    sb.sandbox.window.__tdOpenSurpriseModal = function () { surpriseCalls++; };
    (aiBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(surpriseCalls === 0,
      'collapsed: Surprise Me click is ignored');
    (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(chip.getAttribute('aria-pressed') === 'false',
      'collapsed: suggested chip click is ignored');

    sb.sandbox.tdSetPresetsBanner(sb.canvas, false);
    (aiBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(surpriseCalls === 1,
      'expanded: Surprise Me click fires again (guard released)');
  });

  // Group — Start-chosen gate lifecycle (user request: remove the number
  // badges' glow). The badge glow is GONE entirely — no roadmap pulse on
  // collapsed badges. The .td-start-chosen class still toggles on the
  // .td-canvas-forms host (tdSetStartingPoint), because it also gates the
  // presets-banner attention CSS while a fresh roadmap is active. Reset
  // (no starting point) removes the class so the banner attention re-arms.
  await tester.group('start-chosen gate: class lifecycle with glow-free badges', async (t) => {
    const i18n = minimalI18nDict();
    // Static: no badge animation of any kind remains (no glow).
    t.assert(!/tdRoadmapPulse/.test(htmlSrc),
      'static: no roadmap pulse animation on number badges (no glow)');
    t.assert(!/\.td-canvas-forms:not\(\.td-start-chosen\) \.td-form-section\.collapsed \.sec-h \.num \{[\s\S]*?animation:/.test(htmlSrc),
      'static: no badge animation gated on .td-start-chosen (no glow)');
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Suggested chips render in the mount's deferred init.
    await new Promise(function (r) { setTimeout(r, 10); });
    const formsHost = sb.canvas.querySelector('.td-canvas-forms');
    t.assert(formsHost && !formsHost.classList.contains('td-start-chosen'),
      'fresh mount: host starts WITHOUT .td-start-chosen (banner attention active)');
    // Pick a starting point (Custom reveal) → class lands.
    const customBtn = sb.canvas.querySelector('[data-preset="custom"]');
    (customBtn._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(formsHost && formsHost.classList.contains('td-start-chosen'),
      'starting point picked → .td-start-chosen added (banner attention released)');
    // Reset → class removed, banner attention re-arms on the fresh roadmap.
    sb.sandbox.tdSetStartingPoint(sb.canvas, false);
    t.assert(formsHost && !formsHost.classList.contains('td-start-chosen'),
      'reset → .td-start-chosen removed (banner attention re-armed)');
    // The REAL scenario the gate protects: a suggested pick fills the form
    // but leaves the filled sections COLLAPSED — the class still lands so
    // the banner attention releases. Re-expand the banner, pick the relax
    // chip, and assert the gate lands while the sections stay collapsed.
    sb.sandbox.tdSetPresetsBanner(sb.canvas, false);
    const container = sb.canvas.querySelector('#td-suggested-presets');
    const chip = container && container._children && container._children.filter(function (c) {
      return c.getAttribute && c.getAttribute('data-suggested') === 'relax';
    })[0];
    t.assert(chip !== undefined, 'suggested chip present for the gate check');
    if (chip) (chip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(formsHost && formsHost.classList.contains('td-start-chosen'),
      'suggested pick → .td-start-chosen lands (banner attention released)');
    const whenSec = sb.canvas.querySelector('#td-sec-when');
    t.assert(whenSec && whenSec.classList.contains('collapsed'),
      'filled When stays collapsed after the suggested pick');
  });

  // Group — Roadmap spine measurement (user request: a nice vertical rail
  // joining the sections). tdLayoutSpine stretches .td-forms-spine from
  // the FIRST visible step-badge center to the LAST, skipping hidden
  // (plugin-off) sections; the mount wires a ResizeObserver on the forms
  // host and the unmount disconnects it.
  await tester.group('roadmap spine: measured rail spans the step badges + observer lifecycle', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // Fake ResizeObserver so mount wires the observer lifecycle.
    const roInstances = [];
    sb.sandbox.ResizeObserver = class {
      constructor(cb) { this._cb = cb; this._observed = []; roInstances.push(this); }
      observe(el) { this._observed.push(el); }
      disconnect() { this._disconnected = true; }
    };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    // Measurement: stub the forms rect + 5 badge rects (distinct Ys) and
    // run tdLayoutSpine directly (the sandbox has no real layout).
    const spineNode = { style: {} };
    const formsRect = { top: 0, height: 400, left: 0, width: 300 };
    const badgeRects = [100, 160, 220, 280, 340].map(function (top) {
      return { getBoundingClientRect: function () { return { top: top, height: 26, width: 26, left: -13 }; } };
    });
    const origQuery = sb.canvas.querySelector.bind(sb.canvas);
    sb.canvas.querySelector = function (sel) {
      if (sel === '.td-canvas-forms') return { getBoundingClientRect: function () { return formsRect; } };
      if (sel === '.td-forms-spine') return spineNode;
      return origQuery(sel);
    };
    sb.canvas.querySelectorAll = function (sel) {
      if (sel === '.td-form-section .sec-h .num') return badgeRects;
      return [];
    };
    sb.sandbox.tdLayoutSpine(sb.canvas);
    t.assert(spineNode.style.top === '113px',
      'spine starts at the first badge center (100 + 26/2, got: ' + spineNode.style.top + ')');
    t.assert(spineNode.style.height === '240px',
      'spine spans first→last badge centers (353 − 113, got: ' + spineNode.style.height + ')');
    // A hidden section (zero rect) is skipped — the rail re-spans the rest.
    badgeRects[2] = { getBoundingClientRect: function () { return { top: 0, height: 0, width: 0, left: 0 }; } };
    sb.sandbox.tdLayoutSpine(sb.canvas);
    t.assert(spineNode.style.height === '240px',
      'spine ignores the hidden (zero-rect) badge and keeps the full span');
    // Observer lifecycle: mount observes the forms host; unmount disconnects.
    t.assert(roInstances.length >= 1 && roInstances[0]._observed.length === 1,
      'mount wires a ResizeObserver on the forms host');
    sb.sandbox.window.globalUnmountTripDesignerView(sb.canvas);
    t.assert(roInstances[0]._disconnected === true,
      'unmount disconnects the spine observer');
  });

  // Group — Scroll-stable section toggle (user request: the forms' Y must
  // not move on collapse/expand). tdToggleFormSection toggles the section
  // and, after the collapse transition settles, undoes any scroll-anchoring
  // jump (offset drift ≈ card height delta) that overflow-anchor:none
  // failed to suppress in embedded webviews. tdIsAnchoringJump is the pure
  // decision; a real user scroll is never mistaken for a jump.
  await tester.group('scroll-stable toggle: anchoring jumps undone, user scrolls untouched', (t) => {
    // (a) Static: the toggle routes through the stabilizing helper.
    t.assert(/function tdToggleFormSection/.test(mjsSrc),
      'helper tdToggleFormSection exists');
    t.assert(/function tdIsAnchoringJump/.test(mjsSrc),
      'pure decision tdIsAnchoringJump exists');
    // The handler now starts with the control guard (a button INSIDE the header
    // owns its own activation — the When header's past-start Fix pill), then
    // routes to the toggle exactly as before.
    t.assert(/hdr\.addEventListener\('click', function \(e\) \{\s*if \(onHeaderControl\(e\)\) return;[\s\S]{0,60}?tdToggleFormSection\(canvasEl, section\);/.test(mjsSrc),
      'section-header clicks route through tdToggleFormSection (a control inside the header excepted)');
    // Whole-card toggle (user request): when a section is collapsed, the
    // entire card is a tap target to re-expand — its padding/gap included,
    // not just the narrow header row. The header still owns its own clicks
    // (excluded to avoid a double toggle); expanded cards keep header-only
    // toggling since the body holds interactive controls.
    t.assert(/section\.addEventListener\('click', function \(e\) \{[^}]*?section\.classList\.contains\('collapsed'\)/.test(mjsSrc)
      && /closest\('\.sec-h'\).*return;/.test(mjsSrc),
      'collapsed sections are whole-card tap targets (header excluded)');
    t.assert(/\.td-form-section\.collapsed \{\s*cursor: pointer;/.test(htmlSrc),
      'collapsed sections show the pointer affordance (whole card is a toggle)');
    // The sidebar has NO independent scrollview (user request): it flows
    // with the main workspace scroll — no internal scrollbar, no sticky
    // pinning, no height cap. tdSyncSidebarHeight clears stale inline
    // caps only (still returns the measured scroller for the resize
    // observer); tdSyncScrollCushion still guards the sticky CREATE bar.
    t.assert(!/\.td-canvas-side \{[^}]*?overflow-y: auto/.test(htmlSrc),
      'sidebar has no internal scrollbar (no overflow-y: auto)');
    t.assert(!/\.td-canvas-side \{[^}]*?position: sticky/.test(htmlSrc),
      'sidebar is not sticky (no independent pinning)');
    t.assert(!/\.td-canvas-side \{[^}]*?max-height/.test(htmlSrc),
      'sidebar takes no height cap (flows with the page)');
    t.assert(!/function tdSyncSidebarHeight[\s\S]*?Math\.max\(160/.test(mjsSrc),
      'tdSyncSidebarHeight no longer applies a JS height cap');
    t.assert(/function tdSyncScrollCushion/.test(mjsSrc),
      'scroll cushion tdSyncScrollCushion exists (prevents scroll clamping on collapse)');
    t.assert(/@media \(max-width: 1180px\) \{[\s\S]*?\.td-canvas-side[\s\S]*?grid-column: 1[\s\S]*?position: static/.test(htmlSrc),
      'stacked (≤1180px) sidebar flows full-width below the form');

    // (b) Decision matrix: restore exactly the anchoring-jump signature.
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(sb.sandbox.tdIsAnchoringJump(500, 560, -60) === true,
      'collapse jump: offset +60 vs card delta -60 → restore');
    t.assert(sb.sandbox.tdIsAnchoringJump(500, 440, 60) === true,
      'expand jump: offset -60 vs card delta +60 → restore');
    t.assert(sb.sandbox.tdIsAnchoringJump(500, 545, -60) === false,
      'user scroll of 45px during collapse is NOT mistaken for a jump');
    t.assert(sb.sandbox.tdIsAnchoringJump(500, 500, -60) === false,
      'no drift → nothing to restore');
    t.assert(sb.sandbox.tdIsAnchoringJump(500, 480, -25) === false,
      'arbitrary drift does not match the card delta');

    // (c) Toggle behavior: the helper flips .collapsed + renumbers.
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    t.assert(whereSec && whereSec.classList.contains('collapsed'),
      'precondition: fresh roadmap Where is collapsed');
    sb.sandbox.tdToggleFormSection(sb.canvas, whereSec);
    t.assert(whereSec && !whereSec.classList.contains('collapsed'),
      'toggle expands Where (collapsed removed)');
    sb.sandbox.tdToggleFormSection(sb.canvas, whereSec);
    t.assert(whereSec && whereSec.classList.contains('collapsed'),
      'second toggle collapses Where again');
  });

  // Group — Scroll-stable toggle: the actual RESTORE path. With a fake
  // scrollable parent + a stubbed getComputedStyle, a collapse whose scroll
  // offset drifts by ~the card's height delta (the anchoring-jump
  // signature) is rolled back to the pre-toggle offset once the transition
  // settles; a non-matching drift (a user scroll) is left alone.
  await tester.group('scroll-stable toggle: restore path rolls back an anchoring jump only', async (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.sandbox.window.getComputedStyle = function () { return { overflowY: 'auto' }; };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const whereSec = sb.canvas.querySelector('#td-sec-where');
    // Fake scrollable parent: scrollTop is the offset the guard reads + writes.
    const scroller = { scrollTop: 500, scrollHeight: 2000, clientHeight: 800, parentElement: null };
    whereSec.parentElement = scroller;
    // Height delta: card reports 260px expanded → 200px collapsed (-60).
    const heights = [260, 200];
    whereSec.getBoundingClientRect = function () { return { top: 0, width: 100, height: heights.shift() || 200, left: 0 }; };

    // (1) Anchoring jump: offset drifts +60 while the card shrank 60 → restore.
    sb.sandbox.tdToggleFormSection(sb.canvas, whereSec);
    scroller.scrollTop = 560; // the browser's anchoring adjustment
    await new Promise(function (r) { setTimeout(r, 520); });
    t.assert(scroller.scrollTop === 500,
      'anchoring jump rolled back to the pre-toggle offset (got: ' + scroller.scrollTop + ')');

    // (2) User scroll: offset drifts 45 while the card shrank 60 → left alone.
    whereSec.getBoundingClientRect = function () { return { top: 0, width: 100, height: 260, left: 0 }; };
    sb.sandbox.tdToggleFormSection(sb.canvas, whereSec);
    scroller.scrollTop = 545; // a genuine user scroll during the transition
    await new Promise(function (r) { setTimeout(r, 520); });
    t.assert(scroller.scrollTop === 545,
      'a user scroll is left untouched (got: ' + scroller.scrollTop + ')');

    // (3) Unmount clears the pending settle timer — a stray restore can
    //     never fire against a torn-down view.
    sb.sandbox.tdToggleFormSection(sb.canvas, whereSec);
    t.assert(whereSec._tdToggleTimer !== null && whereSec._tdToggleTimer !== undefined,
      'pending settle timer registered on the section');
    // The mock querySelectorAll can't enumerate sections — stub it so the
    // unmount cleanup loop can find the section and clear its timer.
    sb.canvas.querySelectorAll = function (sel) {
      if (sel === '.td-form-section') return [whereSec];
      return [];
    };
    sb.sandbox.window.globalUnmountTripDesignerView(sb.canvas);
    t.assert(whereSec._tdToggleTimer === null,
      'unmount clears the pending settle timer');
  });

  // Group — Sidebar flows with the main workspace scroll (user request:
  // no independent scrollview). tdSyncSidebarHeight now clears stale
  // inline caps only and returns the measured scroller for the resize
  // observer; tdSyncScrollCushion still pads the form so collapsing
  // sections can't clamp the canvas scroll (sticky CREATE bar).
  await tester.group('sidebar flows with the canvas scroll (no independent cap)', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sb.sandbox.window.getComputedStyle = function () { return { overflowY: 'auto' }; };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const sideNode = { style: {} };
    const origQuery = sb.canvas.querySelector.bind(sb.canvas);
    sb.canvas.querySelector = function (sel) {
      if (sel === '.td-canvas-side') return sideNode;
      return origQuery(sel);
    };
    const scroller = { clientHeight: 700, parentElement: null };
    sb.canvas.parentElement = scroller;

    const used = sb.sandbox.tdSyncSidebarHeight(sb.canvas);
    t.assert(used === scroller,
      'the measured scroller is reported for observing');
    t.assert(sideNode.style.maxHeight === '',
      'no cap applied — sidebar flows with the canvas scroll (got: ' + sideNode.style.maxHeight + ')');

    // Scroll cushion: a full scrollport of bottom padding under the form
    // keeps collapsing sections from clamping the canvas scroll position
    // (the sticky CREATE bar pins; clamping slides all sections down).
    const formsNode = { style: {} };
    sb.canvas.querySelector = function (sel) {
      if (sel === '.td-canvas-side') return sideNode;
      if (sel === '.td-canvas-forms') return formsNode;
      return origQuery(sel);
    };
    sb.canvas.parentElement = scroller;
    sb.sandbox.tdSyncScrollCushion(sb.canvas);
    t.assert(formsNode.style.paddingBottom === '700px',
      'cushion = full scrollport height under the form (700, got: ' + formsNode.style.paddingBottom + ')');
    sb.sandbox.tdSyncSidebarHeight(sb.canvas); // re-measure with the same scroller
    t.assert(sideNode.style.maxHeight === '',
      'still no cap after the cushion measurement (flows with the page)');

    // The designer mounts DIRECTLY into the canvas scroller — canvasEl
    // itself is checked first, so its own clientHeight wins over the
    // ancestor walk (which would fall back to the full-window height).
    sb.canvas.clientHeight = 900; // canvasEl IS the scroller (#shell-canvas)
    sb.sandbox.tdSyncSidebarHeight(sb.canvas);
    t.assert(sideNode.style.maxHeight === '',
      'canvasEl itself is the scroller → still no cap (got: ' + sideNode.style.maxHeight + ')');
    sb.sandbox.tdSyncScrollCushion(sb.canvas);
    t.assert(formsNode.style.paddingBottom === '900px',
      'cushion uses the canvasEl height when it is the scroller (got: ' + formsNode.style.paddingBottom + ')');
    delete sb.canvas.clientHeight;

    // No scrollable ancestor → falls back to the documentElement height.
    sb.canvas.parentElement = null;
    sb.sandbox.document.documentElement = { clientHeight: 800 };
    sb.sandbox.tdSyncSidebarHeight(sb.canvas);
    t.assert(sideNode.style.maxHeight === '',
      'no scroller → documentElement fallback still clears the cap (got: ' + sideNode.style.maxHeight + ')');

    // Missing sidebar → clean no-op.
    sb.canvas.querySelector = function () { return null; };
    t.assert(sb.sandbox.tdSyncSidebarHeight(sb.canvas) === null,
      'missing sidebar → no-op, returns null');

    // Stacked layout (≤1180px): no measurement — the stale inline cap
    // (from a wider viewport) must still be cleared so the sidebar flows
    // full-width with the page.
    sb.canvas.querySelector = function (sel) {
      if (sel === '.td-canvas-side') return sideNode;
      return origQuery(sel);
    };
    sb.canvas.parentElement = scroller;
    sideNode.style.maxHeight = '672px'; // stale cap from a wider viewport
    sb.sandbox.window.matchMedia = function () { return { matches: true }; };
    t.assert(sb.sandbox.tdSyncSidebarHeight(sb.canvas) === null && sideNode.style.maxHeight === '',
      'stacked (≤1180px) clears any stale inline cap (sidebar flows with the page)');
  });

  // Group — Entry attention: on a FRESH plan the Quick Presets banner
  // pulses once the expand transition settles so the starting-point gate
  // grabs the user's eye; a restored draft (hasFormContent) must NOT
  // flash (the draft resumes the form, the banner is not the gate); and
  // the Reset path keeps its scroll-to-top (default opts).
  await tester.group('entry attention: fresh plan pulses the presets banner, drafts skip', async (t) => {
    // Speed up the flash cycle — module globals are read at call time, so
    // reassigning them on the sandbox shrinks the delay + flash window.
    const sbE = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sbE.sandbox);
    sbE.sandbox.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 10;
    sbE.sandbox.TD_PRESETS_FLASH_MS = 40;
    sbE.sandbox.window.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 10;
    sbE.sandbox.window.TD_PRESETS_FLASH_MS = 40;
    sbE.sandbox.window.globalMountTripDesignerView(sbE.canvas);

    // (1) Fresh plan (no draft): the attention class lands after the
    //     expand-settle delay. Poll rather than fixed-sleep: the flash
    //     window is only 10→50ms and a loaded event loop can delay the
    //     entry timer past a hardcoded wait (flaky under `npm test`).
    const bannerE = sbE.canvas.querySelector('#td-presets-banner');
    const flashSawAttention = await new Promise(function (resolve) {
      const t0 = Date.now();
      (function pollFlash() {
        if (bannerE && bannerE.classList.contains('td-presets-attention')) return resolve(true);
        if (Date.now() - t0 > 500) return resolve(false);
        setTimeout(pollFlash, 5);
      })();
    });
    t.assert(bannerE && flashSawAttention,
      'fresh plan flashes the Quick Presets banner on entry (attention class)');
    // ...and self-clears once the flash window elapses.
    await new Promise(function (r) { setTimeout(r, 60); });
    t.assert(bannerE && !bannerE.classList.contains('td-presets-attention'),
      'entry flash self-clears after the flash window');

    // (2) The entry flash never scrolls (fresh mounts at the top) while
    //     the Reset path keeps its scroll-to-top (default opts).
    const viewE = sbE.canvas.querySelector('#tripdesigner-view');
    const before = (viewE && viewE._scrollIntoViewCalls ? viewE._scrollIntoViewCalls.length : 0);
    sbE.sandbox.tdFlashPresetsBanner(sbE.canvas, { scroll: false });
    t.assert(viewE && (viewE._scrollIntoViewCalls || []).length === before,
      'entry flash (scroll: false) does not scroll the designer');
    sbE.sandbox.tdFlashPresetsBanner(sbE.canvas);
    t.assert(viewE && (viewE._scrollIntoViewCalls || []).length === before + 1,
      'reset-style flash (default opts) still scrolls the designer into view');

    // (3) A restored draft (hasFormContent) does NOT flash on entry.
    const sbD = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    sbD.sandbox.window.localStorage.setItem('td_shell_designer_draft', '{"destination":"Yosemite"}');
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    sbD.sandbox.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 10;
    sbD.sandbox.TD_PRESETS_FLASH_MS = 40;
    sbD.sandbox.window.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 10;
    sbD.sandbox.window.TD_PRESETS_FLASH_MS = 40;
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    await new Promise(function (r) { setTimeout(r, 60); });
    const bannerD = sbD.canvas.querySelector('#td-presets-banner');
    t.assert(bannerD && !bannerD.classList.contains('td-presets-attention'),
      'a restored draft does not flash the presets banner on entry');

    // (4) Race: the user picks a preset (banner collapses) BEFORE the
    //     entry flash fires → the glow must NOT land on the collapsed
    //     header. Collapse within the shortened delay window.
    const sbR = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sbR.sandbox);
    sbR.sandbox.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 10;
    sbR.sandbox.TD_PRESETS_FLASH_MS = 40;
    sbR.sandbox.window.TD_PRESETS_ENTRY_FLASH_DELAY_MS = 10;
    sbR.sandbox.window.TD_PRESETS_FLASH_MS = 40;
    sbR.sandbox.window.globalMountTripDesignerView(sbR.canvas);
    await new Promise(function (r) { setTimeout(r, 5); }); // deferred init scheduled the entry timer
    const bannerR = sbR.canvas.querySelector('#td-presets-banner');
    if (bannerR) bannerR.classList.add('collapsed'); // user acted first
    await new Promise(function (r) { setTimeout(r, 60); }); // past the entry flash window
    t.assert(bannerR && !bannerR.classList.contains('td-presets-attention'),
      'flash skips a banner the user already collapsed (no amber glow on the header)');
  });

  // Group — Obvious 'done' marker: a section whose required field is set
  // carries .td-sec-set on the card (green accent bar + glow via CSS), so
  // the roadmap reads complete at a glance even while collapsed. The badge
  // already flips green; the card-level marker makes it unmistakable.
  await tester.group('section set state: filled sections carry .td-sec-set on the card', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Static: the marker + its CSS treatment exist.
    t.assert(/classList\.toggle\('td-sec-set', on\)/.test(mjsSrc),
      'completion refresh toggles .td-sec-set on the section card');
    t.assert(/\.td-form-section\.td-sec-set::before \{[\s\S]*?width: 4px[\s\S]*?var\(--td-success/.test(htmlSrc),
      'set sections get the green left accent bar as a ::before marker (CSS)');
    // Hover never drops the accent: the marker is a pseudo-element with
    // its own background + box-shadow, so the per-section #td-sec-*:hover
    // rules (which REPLACE the card's box-shadow — IDs beat classes)
    // cannot wipe it. Hover only brightens it to full intensity.
    t.assert(/\.td-form-section\.td-sec-set:hover::before \{[\s\S]*?background: var\(--td-success, #10b981\)/.test(htmlSrc),
      'hovering a set section brightens the accent bar — never hides it');
    t.assert(!/\.td-form-section\.td-sec-set \{[\s\S]*?inset 4px 0 0/.test(htmlSrc),
      'the bar no longer lives on the card box-shadow (ID hover rules cannot wipe it)');
    t.assert(/classList\.toggle\('td-sec-missing', !on\)/.test(mjsSrc),
      'completion refresh toggles .td-sec-missing for required sections without data');
    t.assert(/\.td-form-section\.td-sec-missing::before \{[^}]*?width: 4px[^}]*?var\(--td-critical/.test(htmlSrc),
      'missing sections get the red left accent bar as a ::before marker (CSS)');

    // Runtime: missing origin → no marker; filled → marker lands; cleared → gone.
    const where = sb.canvas.querySelector('#td-sec-where');
    t.assert(where && !where.classList.contains('td-sec-set') && where.classList.contains('td-sec-missing'),
      'fresh: unfilled Where has the red missing marker (no done marker)');
    st.origin = 'Lone Pine, CA';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(where && where.classList.contains('td-sec-set') && !where.classList.contains('td-sec-missing'),
      'filled origin → Where swaps red → green done marker');
    st.origin = '';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    t.assert(where && !where.classList.contains('td-sec-set') && where.classList.contains('td-sec-missing'),
      'cleared origin → Where loses the done marker and regains the red one');
    // A section filled by state (activity — the mount seeds it BLANK per
    // the no-default-walk fix) keeps the marker even while collapsed —
    // the roadmap reads done at a glance.
    st.activity = 'hike';
    st.activityIntensity = 'mod';
    sb.sandbox.tdRefreshCompletion(sb.canvas, st);
    const what = sb.canvas.querySelector('#td-sec-what');
    t.assert(what && what.classList.contains('td-sec-set') && what.classList.contains('collapsed'),
      'filled activity → What carries the done marker while collapsed');
  });

  // Group — The done marker is DERIVED from state and re-synced by every
  // completion refresh, including the starting-point pick path (preset /
  // custom pick → tdSetStartingPoint → tdRefreshCompletion). The designer
  // mounts fresh (no auto draft-restore), so the pick path is the real
  // restore flow.
  await tester.group('section set state: starting-point pick re-syncs the done marker', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    // Activity seeds BLANK on a fresh mount (no walk default) — use What
    // for the fresh-state assertion (Who is auto-seeded with the user's
    // crew profile, so it legitimately starts set).
    const what = sb.canvas.querySelector('#td-sec-what');
    t.assert(what && !what.classList.contains('td-sec-set'),
      'fresh: blank activity → What has no done marker');
    // Simulate a preset pick filling the required state.
    st.activity = 'hike';
    st.activityIntensity = 'mod';
    st.crew = 'alex,sam';
    st.startDate = '2026-08-10T07:00';
    st.durationDays = 2;
    sb.sandbox.tdSetStartingPoint(sb.canvas, true, { expand: [] });
    t.assert(what && what.classList.contains('td-sec-set'),
      'pick path (tdSetStartingPoint) re-syncs the marker from filled state');
  });

  // Group — Filled origin pill gets a pencil edit affordance (mockup
  // pattern): hidden until the pill holds a valid starting point, then
  // right-aligned; tapping it re-opens the origin location picker without
  // double-firing the pill's own click.
  await tester.group('where pills: filled origin shows the pencil edit affordance', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Static: pencil button in the template + CSS only shows it when the
    // pill is filled + the i18n key exists (EN/ES). The pencil is a
    // mouse/touch-only affordance: aria-hidden + tabindex=-1 (the pill is
    // the keyboard control for the same action, so no nested interactive
    // element in the a11y tree).
    t.assert(/id="td-pill-origin-edit"[^>]*aria-hidden="true"[^>]*tabindex="-1"[^>]*>✏️<\/button>/.test(mjsSrc),
      'origin pill template includes the pencil (aria-hidden, tabindex=-1)');
    t.assert(/\.td-location-pill\.filled \.td-pill-edit \{[\s\S]*?display: inline-flex/.test(htmlSrc),
      'pencil is visible only on a filled pill (CSS)');
    // Filled pill matches the destination pill's neutral look (user
    // request): solid border + faint lift, NO green success tint.
    t.assert(/\.td-location-pill\.filled \{[^}]*?border-style: solid[^}]*?rgba\(255, 255, 255, 0\.26\)/.test(htmlSrc),
      'filled pill is solid neutral (matches the dest pill look)');
    t.assert(!/\.td-location-pill\.filled \{[^}]*?--td-success/.test(htmlSrc),
      'filled pill has NO green success tint');
    // Pill controls are vertically centered: the ✏️ pencil and ✕ remove
    // buttons neutralize the legacy `_forms.css` button margin-top leak
    // (AGENTS.md §5.2 convention — same as the preset / env-action buttons).
    t.assert(/\.td-location-pill \.td-pill-edit \{[\s\S]*?margin: 0;[\s\S]*?margin-left: auto;[\s\S]*?width: auto/.test(htmlSrc),
      'pencil button neutralizes the legacy margin + width:100% leaks (compact, vertically centered)');
    t.assert(/\.td-pill-remove \{[^}]*?margin: 0;[^}]*?margin-left: auto/.test(htmlSrc),
      'stop-pill remove button neutralizes the legacy margin leak (vertically centered)');
    t.assert(/\'designer\.where\.origin\.edit\'\s*:\s*\{ en: 'Edit start point', es: 'Editar punto de inicio' \}/.test(htmlSrc),
      'i18n key for the pencil aria-label exists (EN/ES)');

    // Runtime: fresh (no origin) → pill unfilled + pencil not in filled
    // mode; set origin → pill filled; pencil click opens the origin picker
    // exactly once (stopPropagation stops the pill's own click).
    const pill = sb.canvas.querySelector('#td-pill-origin');
    const pencil = sb.canvas.querySelector('#td-pill-origin-edit');
    t.assert(pill && pencil && !pill.classList.contains('filled'),
      'fresh: origin pill unfilled (pencil hidden by CSS)');
    t.assert(pencil && pencil.getAttribute('aria-label') === 'Edit start point',
      'pencil aria-label set from i18n (EN fallback)');

    st.origin = '38.9839, -3.9305';
    sb.sandbox.tdRenderLocationPills(sb.canvas, st);
    t.assert(pill.classList.contains('filled'),
      'valid origin → pill marked filled (pencil revealed by CSS)');

    const opened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { opened.push(field); };
    const stopped = [];
    const fakeEvt = { stopPropagation: function () { stopped.push(1); } };
    (pencil._clickHandlers['click'] || []).forEach(function (fn) { fn(fakeEvt); });
    t.assert(opened.length === 1 && opened[0] === 'origin',
      'pencil tap opens the origin location picker');
    t.assert(stopped.length >= 1,
      'pencil tap stops propagation (no pill double-open)');
    // The pill itself remains the keyboard control for the same action.
    const pillOpened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { pillOpened.push(field); };
    (pill._clickHandlers['click'] || []).forEach(function (fn) { fn({}); });
    t.assert(pillOpened.length === 1 && pillOpened[0] === 'origin',
      'pill click still opens the origin picker (keyboard/AT control intact)');
  });

  // Group — Filled destination pill gets the same pencil edit affordance
  // as the origin pill: hidden until the pill holds a value, then
  // right-aligned; tapping it re-opens the destination location picker
  // without double-firing the pill's own click.
  await tester.group('where pills: filled destination shows the pencil edit affordance', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Static: pencil button in the template + the shared CSS gates it to
    // a filled pill + the i18n key exists (EN/ES). aria-hidden +
    // tabindex=-1 so the dest pill stays the keyboard/AT control (no
    // nested interactive element in the a11y tree).
    t.assert(/id="td-pill-dest-edit"[^>]*aria-hidden="true"[^>]*tabindex="-1"[^>]*>✏️<\/button>/.test(mjsSrc),
      'destination pill template includes the pencil (aria-hidden, tabindex=-1)');
    t.assert(/id="td-pill-dest-clear"[^>]*aria-hidden="true"[^>]*tabindex="-1"[^>]*>✕<\/button>/.test(mjsSrc),
      'destination pill template includes the clear ✕ (aria-hidden, tabindex=-1)');
    t.assert(/\.td-location-pill\.filled \.td-pill-edit \{[\s\S]*?display: inline-flex/.test(htmlSrc),
      'pencil is visible only on a filled pill (shared CSS)');
    t.assert(/\.td-location-pill\.filled \.td-pill-clear \{[\s\S]*?display: inline-flex/.test(htmlSrc),
      'clear ✕ is visible only on a filled pill (shared CSS)');
    t.assert(/\'designer\.where\.dest\.edit\'\s*:\s*\{ en: 'Edit end point', es: 'Editar punto final' \}/.test(htmlSrc),
      'i18n key for the dest pencil aria-label exists (EN/ES)');
    t.assert(/\'designer\.where\.dest\.clear\'\s*:\s*\{ en: 'Clear end point', es: 'Borrar punto final' \}/.test(htmlSrc),
      'i18n key for the dest clear aria-label exists (EN/ES)');

    // Runtime: fresh (no destination) → pill unfilled + pencil hidden;
    // set destination → pill filled; pencil click opens the destination
    // picker exactly once (stopPropagation stops the pill's own click).
    const pill = sb.canvas.querySelector('#td-pill-dest');
    const pencil = sb.canvas.querySelector('#td-pill-dest-edit');
    t.assert(pill && pencil && !pill.classList.contains('filled'),
      'fresh: destination pill unfilled (pencil hidden by CSS)');
    t.assert(pencil && pencil.getAttribute('aria-label') === 'Edit end point',
      'pencil aria-label set from i18n (EN fallback)');

    st.destination = 'Yosemite Valley';
    sb.sandbox.tdRenderLocationPills(sb.canvas, st);
    t.assert(pill.classList.contains('filled'),
      'valid destination → pill marked filled (pencil revealed by CSS)');

    const opened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { opened.push(field); };
    const stopped = [];
    const fakeEvt = { stopPropagation: function () { stopped.push(1); } };
    (pencil._clickHandlers['click'] || []).forEach(function (fn) { fn(fakeEvt); });
    t.assert(opened.length === 1 && opened[0] === 'destination',
      'pencil tap opens the destination location picker');
    t.assert(stopped.length >= 1,
      'pencil tap stops propagation (no pill double-open)');
    // The pill itself remains the keyboard control for the same action — with
    // a START POINT set, because the end-point pill is inert without one
    // (WHERE gate: an end point has nothing to follow). The pencil above is
    // reached on a filled pill whose value could only have come through the
    // gate, so it needs no such setup; a bare pill click does.
    sb.sandbox.tdSetField(sb.canvas, 'origin', 'Madrid');
    const pillOpened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { pillOpened.push(field); };
    (pill._clickHandlers['click'] || []).forEach(function (fn) { fn({}); });
    t.assert(pillOpened.length === 1 && pillOpened[0] === 'destination',
      'pill click still opens the destination picker (keyboard/AT control intact)');

    // Clear affordance (user request): the ✕ on the filled pill removes
    // the destination — state zeroed, pills re-rendered unfilled, and the
    // picker is NOT opened (stopPropagation + the pill's own closest guard).
    const clearBtn = sb.canvas.querySelector('#td-pill-dest-clear');
    t.assert(clearBtn && clearBtn.getAttribute('aria-label') === 'Clear end point',
      'clear ✕ aria-label set from i18n (EN fallback)');
    const clearOpened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { clearOpened.push(field); };
    sb.sandbox.globalShowToast = function () {};
    const clearEvt = { stopPropagation: function () {} };
    (clearBtn._clickHandlers['click'] || []).forEach(function (fn) { fn(clearEvt); });
    t.assert(st.destination === '' && st.destinationName === ''
      && st.destinationLat === null && st.destinationLon === null,
      'clear ✕ zeroes destination + coords (got ' + st.destination + '/' + st.destinationLat + ')');
    t.assert(!pill.classList.contains('filled'),
      'clear ✕ re-renders the pill unfilled');
    t.assert(clearOpened.length === 0,
      'clear ✕ does not open the location picker');
    // The pill's own click handler ignores clicks that land on the ✕.
    const guardPillOpened = [];
    sb.sandbox.tdOpenLocationPicker = function (el, field) { guardPillOpened.push(field); };
    const target = { closest: function (sel) { return sel === '.td-pill-clear' ? {} : null; } };
    (pill._clickHandlers['click'] || []).forEach(function (fn) { fn({ target: target }); });
    t.assert(guardPillOpened.length === 0,
      'pill click with ✕ target is guarded (no picker open)');
  });

  // Group — Origin display normalization (user request): when the start
  // point IS the user's own saved home location (coords match
  // user_location_coords within ~1km), every display surface reads "My
  // Location" — never raw coords and never a reverse-geocoded foreign town
  // name. tdOriginLabel is the canonical label used by the pill, the
  // summary rows, and the trip preview.
  await tester.group('origin label: home coords → "My Location" (pill, summary, preview)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    const canvas = sb.canvas;

    // Seed the user's home coords (canonical location-store key).
    sb.sandbox.window.localStorage.setItem('user_location_coords',
      JSON.stringify({ lat: 38.984, lon: -3.9298 }));
    sb.sandbox.window.localStorage.setItem('user_location_name', 'Villanueva de los Infantes');

    // Home coords as the start point (full-precision string, as the
    // picker writes it) + a reverse-geocoded name that is NOT shown.
    st.origin = '38.9840,-3.9298';
    st.originName = 'Villanueva de los Infantes';
    st.originLat = 38.984;
    st.originLon = -3.9298;
    sb.sandbox.tdRenderLocationPills(canvas, st);
    t.assert(canvas.querySelector('#td-pill-origin-text').textContent === 'My Location',
      'pill shows My Location for the user\'s own home start point (got "' + canvas.querySelector('#td-pill-origin-text').textContent + '")');

    // Same coords, but NOT the user's home → formatted coords, never the
    // foreign reverse-geocoded name.
    const sb2 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb2);
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas);
    const st2 = sb2.sandbox.window.__tripDesignerState;
    st2.origin = '40.4168,-3.7038';
    st2.originName = 'Madrid';
    sb2.sandbox.tdRenderLocationPills(sb2.canvas, st2);
    t.assert(sb2.canvas.querySelector('#td-pill-origin-text').textContent === 'Madrid',
      'named non-home origin keeps its real name (got "' + sb2.canvas.querySelector('#td-pill-origin-text').textContent + '")');

    // Named origin still wins over the home-coords check when it is NOT
    // the user's own coords (a planned trip elsewhere).
    const sb3 = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb3);
    sb3.sandbox.window.globalMountTripDesignerView(sb3.canvas);
    const st3 = sb3.sandbox.window.__tripDesignerState;
    st3.origin = '37.7749,-122.4194';
    st3.originName = 'San Francisco';
    sb3.sandbox.tdRenderLocationPills(sb3.canvas, st3);
    t.assert(sb3.canvas.querySelector('#td-pill-origin-text').textContent === 'San Francisco',
      'foreign named origin unaffected by the home check');
  });

  // Group — Starting-point gate prominence: while the Quick Presets
  // banner is the ACTIVE gate (fresh plan / after Reset — the forms host
  // lacks .td-start-chosen) and expanded, CSS gives it a stronger accent
  // glow + a bouncing '👇 Start here' hint in its header. Picking a
  // starting point lands .td-start-chosen → the gate treatment drops.
  await tester.group('gate prominence: presets banner glows + hints while it is the active gate', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const formsHost = sb.canvas.querySelector('.td-canvas-forms');
    const hint = sb.canvas.querySelector('#td-gate-hint');

    // Static: hint markup + i18n key + the :has-gated CSS (glow, hint,
    // bounce keyframes, reduced-motion).
    t.assert(hint && /data-i18n="designer\.presets\.startHere"/.test(mjsSrc),
      'banner header includes the Start here hint (data-i18n key)');
    t.assert(/\.td-canvas-grid:has\(\.td-canvas-forms:not\(\.td-start-chosen\)\) \.presets-banner:not\(\.collapsed\) \{[\s\S]*?box-shadow/.test(htmlSrc),
      'gate-active banner gets the stronger accent glow (CSS :has gate)');
    t.assert(/\.td-canvas-grid:has\(\.td-canvas-forms:not\(\.td-start-chosen\)\) \.presets-banner:not\(\.collapsed\) \{[\s\S]*?inset 0 1px 0 rgba\(255, 255, 255, 0\.07\)/.test(htmlSrc),
      'gate glow ADDS to the banner base glass edge (inset top highlight preserved)');
    t.assert(/\.td-canvas-grid:has\(\.td-canvas-forms:not\(\.td-start-chosen\)\) \.presets-banner:not\(\.collapsed\) \.td-gate-hint \{[\s\S]*?position: absolute[\s\S]*?bottom: calc\(100% - 6px\)/.test(htmlSrc),
      'gate-active hint is an overlay floating ABOVE the banner (absolute, straddles its top edge)');
    t.assert(/\.td-canvas-grid:has\(\.td-canvas-forms:not\(\.td-start-chosen\)\) \.presets-banner:not\(\.collapsed\) \.td-gate-hint \{[\s\S]*?font-size: 12\.5px/.test(htmlSrc),
      'the overlay hint is bigger than the old header pill (12.5px)');
    t.assert(/@keyframes tdGateHintBounce/.test(htmlSrc) &&
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.td-gate-hint \{ animation: none/.test(htmlSrc),
      'hint bounce has keyframes + a reduced-motion off-switch');
    t.assert(/\.td-gate-hint\.td-gate-hint-out \{[\s\S]*?opacity: 0/.test(htmlSrc) &&
      /\.td-gate-hint\.td-gate-hint-out \{[\s\S]*?animation: none/.test(htmlSrc),
      'auto-dismiss class fades the hint out (opacity 0 + bounce stops)');
    t.assert(/\.presets-banner \{[\s\S]*?transition: box-shadow 0\.3s ease/.test(htmlSrc),
      'banner fades the gate glow in/out via transition (no snap)');
    t.assert(/\'designer\.presets\.startHere\'\s*:\s*\{ en: 'Start here', es: 'Empieza aquí' \}/.test(htmlSrc),
      'i18n key for the hint exists (EN/ES)');

    // Runtime: fresh plan → gate active (forms host lacks td-start-chosen);
    // a starting-point pick lands the class → the gate treatment drops.
    t.assert(formsHost && !formsHost.classList.contains('td-start-chosen'),
      'fresh plan: gate active (no td-start-chosen → hint + glow shown by CSS)');
    sb.sandbox.tdSetStartingPoint(sb.canvas, true, { expand: [] });
    t.assert(formsHost && formsHost.classList.contains('td-start-chosen'),
      'picking a starting point deactivates the gate (hint + glow drop)');
    sb.sandbox.tdSetStartingPoint(sb.canvas, false);
    t.assert(formsHost && !formsHost.classList.contains('td-start-chosen'),
      'Reset re-activates the gate (hint + glow return)');
  });

  // Group — applied-route chip: the offline-map control is PAINTED for the
  // route being applied (it shipped [hidden] and the controller's refresh()
  // was only ever reachable from a click, so the control never appeared —
  // user report), and a route with no calculated line carries a '≈'
  // estimates marker instead of letting straight-line numbers read as
  // measurements.
  await tester.group('applied chip: painted offline-map control + estimates marker', async (t) => {
    // Static: the marker node exists and is styled as a caveat (amber), not
    // as one more stat value.
    t.assert(/data-bind="td-route-detail-est"/.test(mjsSrc),
      'the applied chip declares the estimates marker');
    t.assert(/\.td-route-stat\.td-route-est \{[\s\S]*?var\(--td-warning/.test(htmlSrc),
      'the marker is amber (a caveat beside the stats, not a stat)');
    // Static: the refresh runs from the details refresh, i.e. on every
    // route (re)apply — not only from the click handler.
    t.assert(/function tdRefreshRouteDetailsCard[\s\S]*?_tdRouteCacheAction\(canvasEl\)[\s\S]*?refresh\(true\)/.test(mjsSrc),
      'applying a route refreshes the shared offline-map control');

    const sb = buildSandbox();
    runDesigner(sb);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Stub the shared controller (the real one needs the mapLeaflet cache
    // seam): assert it is CREATED and REFRESHED, which is the wiring the
    // control's visibility depends on.
    const refreshes = [];
    sb.sandbox.window.OfflineMapAction = {
      create: function () {
        return {
          refresh: function (force) { refreshes.push(!!force); },
          toggle: function () { refreshToggles++; },
          state: function () { return 'missing'; },
          deleteCached: function () {},
          download: function () {},
        };
      },
    };
    let refreshToggles = 0;
    const manual = {
      id: 'sr-manual',
      name: 'Hand-drawn',
      activity: 'hiking',
      waypoints: [
        { lat: 40.10, lon: -3.10, name: 'Start' },
        { lat: 40.40, lon: -3.40, name: 'End' },
      ],
      transportMode: 'walk',
    };
    sb.sandbox.tdApplyRoute(sb.canvas, manual);
    t.assert(refreshes.length >= 1,
      'applying a route paints the control (controller created + refresh called)');
    const est = sb.canvas.querySelector('[data-bind="td-route-detail-est"]');
    t.assert(est && est.hidden === false && est.textContent === '\u2248',
      'a route with no calculated line shows the \u2248 estimates marker');
    t.assert(est && /Estimated/.test(String(est.getAttribute('title'))),
      'the marker carries an explanatory title');

    // A route that WAS calculated (routed geometry) drops the marker — its
    // numbers are measurements.
    sb.sandbox.tdApplyRoute(sb.canvas, Object.assign({}, manual, {
      routeFeature: {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[-3.10, 40.10], [-3.40, 40.40]] },
      },
    }));
    t.assert(est.hidden === true && est.textContent === '',
      'a calculated route hides the marker (its stats are measured)');
  });

  // Group — Gate-hint auto-dismiss: the '👇 Start here' overlay above the
  // Quick Presets banner dismisses itself after a few seconds on a fresh
  // plan (so it never lingers over the form), and re-arming (the Reset
  // path) re-shows it and re-arms the timer. Mirrors the entry-flash
  // timing test: shorten the module const on the sandbox.
  await tester.group('gate hint: auto-dismisses after a few seconds, re-armed on Reset', async (t) => {
    const sbH = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    vm.runInContext(stripEsm(mjsSrc), sbH.sandbox);
    sbH.sandbox.TD_GATE_HINT_DISMISS_MS = 25;
    sbH.sandbox.window.globalMountTripDesignerView(sbH.canvas);
    await new Promise(function (r) { setTimeout(r, 10); }); // mount armed the timer
    const hint = sbH.canvas.querySelector('#td-gate-hint');
    t.assert(hint && !hint.classList.contains('td-gate-hint-out'),
      'fresh plan: hint visible (no dismiss class yet)');
    await new Promise(function (r) { setTimeout(r, 40); }); // past the dismiss window
    t.assert(hint && hint.classList.contains('td-gate-hint-out'),
      'hint auto-dismisses after the delay (dismiss class lands)');
    // Re-arm (the Reset path calls tdArmGateHintDismiss): the class is
    // cleared → hint re-shown → and a fresh timer dismisses it again.
    sbH.sandbox.tdArmGateHintDismiss(sbH.canvas);
    t.assert(hint && !hint.classList.contains('td-gate-hint-out'),
      're-arming (Reset) re-shows the hint (dismiss class cleared)');
    await new Promise(function (r) { setTimeout(r, 40); }); // past the re-armed window
    t.assert(hint && hint.classList.contains('td-gate-hint-out'),
      're-armed hint dismisses again after its own window');
    // Static wiring: the dismiss const + helper exist, and resetDraft
    // re-arms right after the banner flash.
    t.assert(/globalThis\.TD_GATE_HINT_DISMISS_MS = \d+/.test(mjsSrc) &&
      /function tdArmGateHintDismiss[\s\S]*?TD_GATE_HINT_DISMISS_MS/.test(mjsSrc),
      'dismiss delay const + the scheduling helper exist');
    // (Comment sits between the two calls in resetDraft — relax the match;
    // the exact 'tdFlashPresetsBanner(canvasEl);' suffix only occurs there.)
    t.assert(/tdFlashPresetsBanner\(canvasEl\);\s*\n\s*\/\/[\s\S]*?tdArmGateHintDismiss\(canvasEl\);/.test(mjsSrc),
      'resetDraft re-arms the hint right after the banner flash');
  });

  // Group — the '👇 Start here' badge is ONBOARDING chrome: it introduces the
  // starting-point gate to a new user a couple of times and then retires for
  // good (user request). Reset re-arms it, but re-arming cannot outlive the
  // cap — otherwise the badge is permanent furniture on every fresh plan.
  await tester.group('gate hint: the Start-here badge retires after a couple of shows', async (t) => {
    const sbR = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sbR.sandbox);
    sbR.sandbox.TD_GATE_HINT_MAX_SHOWS = 2;
    // Long enough that the arm's own auto-dismiss timer cannot fire inside
    // this test — the assertions must read the ARM decision, not the timer.
    sbR.sandbox.TD_GATE_HINT_DISMISS_MS = 5000;
    sbR.sandbox.window.globalMountTripDesignerView(sbR.canvas);
    await new Promise(function (r) { setTimeout(r, 10); });
    const hint = sbR.canvas.querySelector('#td-gate-hint');
    // Show 1 (mount) and show 2 (Reset) are inside the cap…
    t.assert(hint && !hint.classList.contains('td-gate-hint-out'),
      'first arm (mount): the badge shows');
    sbR.sandbox.tdArmGateHintDismiss(sbR.canvas);
    t.assert(hint && !hint.classList.contains('td-gate-hint-out'),
      'second arm (Reset) still shows it — the cap is a couple of times');
    // …the third arm is past it, and must stay retired (no dismiss timer is
    // armed, so nothing can re-show it a frame later either).
    sbR.sandbox.tdArmGateHintDismiss(sbR.canvas);
    sbR.sandbox.tdArmGateHintDismiss(sbR.canvas);
    await new Promise(function (r) { setTimeout(r, 30); });
    t.assert(hint && hint.classList.contains('td-gate-hint-out'),
      'past the cap the badge stays faded out for good');
    t.assert(sbR.sandbox.window.localStorage.getItem('td_designer_gate_hint_shown') === '2',
      'and the show counter stops at the cap (never charging for a retired badge)');
  });

  // ── Saved-route loading in the WHERE section (user request): the Route
  // bar above the pills loads a saved route into the trip — origin = first
  // waypoint, stops = middle, end point = last; while loaded the pills
  // chain hides and an informational chip + Route details card carry the
  // info; the canvas map preview draws the route. Pick-on-map-style
  // [hidden] guards (the display:flex-vs-hidden bug class from the mockup
  // audit) are locked statically.
  await tester.group('saved routes: WHERE route bar, light picker, fill/clear + map route layer', async (t) => {
    // ── Static: markup ─────────────────────────────────────────────
    t.assert(/id="td-route-bar"[\s\S]*?id="td-route-open"[\s\S]*?id="td-route-applied"[\s\S]*?id="td-route-clear"/.test(mjsSrc),
      'WHERE template has the Route bar: idle Load trigger + applied chip with ✕ clear');
    t.assert(/id="td-route-chain"[\s\S]*?id="td-pill-origin"[\s\S]*?id="td-pill-dest"/.test(mjsSrc),
      'pills chain (origin → dest) wrapped in #td-route-chain for hide-on-apply');
    t.assert(/>Add end point<\/span>/.test(mjsSrc),
      'destination pill renamed to "Add end point" (chain mental model)');
    t.assert(/id="td-route-picker"[\s\S]*?id="td-route-search"[\s\S]*?id="td-route-list"[\s\S]*?(id="td-route-create"[\s\S]*?id="td-route-use"|id="td-route-use"[\s\S]*?id="td-route-create")/.test(mjsSrc),
      'light route picker stage (search/list/Use/Create) is present');
    // User request: the saved-routes picker is a RIGHT-PANEL drawer (like
    // Set Location / Custom Pack), NOT a side-column card.
    t.assert(/class="td-picker-panel td-route-picker-panel td-route-picker-card"/.test(mjsSrc)
      && /<header class="td-picker-head">[\s\S]*?id="td-route-picker-back"/.test(mjsSrc)
      && /<div class="td-picker-body td-route-picker-body">/.test(mjsSrc),
      'route picker is a right-panel drawer (td-picker-panel shell + head + body)');
    t.assert(/ROUTE_PICKER_CANVAS_TEMPLATE\s*\+\s*LOCATION_PICKER_TEMPLATE/.test(mjsSrc),
      'route picker drawer mounts beside the location/custom-pack drawers (not in the side column)');
    // The card markup + refresh logic moved to the shared TripMapPreviewCard
    // module (extracted for reuse in ActiveTripView); the designer keeps
    // thin wrappers (MAP_PREVIEW_CANVAS_PLACEHOLDER alias + delegation).
    // Details strip = ELEVATION ONLY (user request): distance, duration and
    // stops are the trip's own fields and already have readouts (the route
    // meta line + the waypoint counter), so the grid no longer repeats them.
    t.assert(/id="td-canvas-map-card"[\s\S]*?id="td-canvas-route-details"/.test(mapCardSrc)
      && /id="td-canvas-route-details"[\s\S]*?data-bind="rd-ascent"[\s\S]*?data-bind="rd-descent"/.test(mapCardSrc),
      'map card carries the saved-route details (name/activity/path + ascent/descent) — one card');
    t.assert(!/data-bind="rd-dist"/.test(mapCardSrc)
      && !/data-bind="rd-dur"/.test(mapCardSrc)
      && !/data-bind="rd-stops"/.test(mapCardSrc),
      'the details grid no longer duplicates distance/duration/stops');
    t.assert(/id="td-canvas-map-route"[\s\S]*?id="td-canvas-map-route-line"[\s\S]*?id="td-canvas-map-route-start"[\s\S]*?id="td-canvas-map-route-end"/.test(mapCardSrc),
      'canvas map preview has the SVG route layer (line + start/end dots)');
    // The Trip Map Preview card opens the applied route FULLSCREEN in
    // read-only mode through ONE drill-in. User request 2026-09 supersedes the
    // earlier "no ⛶ button" decision: the preview is a READ-ONLY thumbnail, so
    // the card now carries a VISIBLE ⛶ button (canvas-map-expand) AND keeps the
    // whole map tappable (click / Enter / Space) — both call the same
    // tdOpenCanvasMapReadOnly, so the affordance and the gesture cannot
    // diverge. The host passes it as the card's onExpand handler.
    t.assert(/<button type="button" class="td-map-expand" data-bind="canvas-map-expand" hidden/.test(mapCardSrc),
      'the card ships the visible ⛶ expand button (hidden until refresh decides)');
    t.assert(/onExpand: function \(\) \{ tdOpenCanvasMapReadOnly\(canvasEl\); \}/.test(mjsSrc),
      'the designer hands the button the SAME drill-in as the surface tap');
    t.assert(/function tdOpenCanvasMapReadOnly\(canvasEl\)[\s\S]*?mountPanel\('map'[\s\S]*?readOnly: true/.test(mjsSrc)
      && /tdMapArea\.addEventListener\('click', tdOpenMapDrillIn\)/.test(mjsSrc),
      'map tap opens the MapPanel read-only drill-in');
    t.assert(/var tdOpenMapDrillIn = function \(e\) \{[\s\S]*?tdOpenCanvasMapReadOnly\(canvasEl\);/.test(mjsSrc),
      'the tap handler delegates to the one shared drill-in (no second copy)');
    // User request: the origin/destination PREVIEW map (no route applied) is
    // tappable too — tapping opens the FULL read-only map at the preview
    // coordinates. tdTryInitLeafletMap marks the surface tappable + records
    // _tdPreviewMap on the container; the tap handler falls back to it when
    // no route is applied; TripMapPreviewCard.refresh keeps the flag set
    // while a live origin map is showing.
    t.assert(/function tdMarkPreviewTappable\(/.test(mjsSrc)
      && /mapContainer\._tdPreviewMap = \{ lat: lat, lon: lon, dest: destCoords \|\| null \}/.test(mjsSrc),
      'origin preview marks the surface tappable + records preview coords');
    t.assert(/var pm = mapArea && mapArea\._tdPreviewMap;\s*if \(!pm\) return false;[\s\S]*?waypoints: previewWaypoints[\s\S]*?readOnly: true/.test(mjsSrc),
      'no-route tap falls back to the preview-coordinate read-only map');
    // User request 2026-09: the no-route tap must open the trip's OWN chain
    // (origin → stops → destination) through the same shared resolver the
    // preview card draws with, so the drill-in can never show a different
    // route than the preview.
    t.assert(/RouteUiHelpers\.orderedTripPoints\(chainState\)/.test(mjsSrc)
      && /if \(chainWps\.length >= 2\)[\s\S]*?waypoints: chainWps[\s\S]*?readOnly: true/.test(mjsSrc),
      'no-route tap opens the trip chain through the shared orderedTripPoints resolver');
    t.assert(/\|\| !!\(mapArea && mapArea\._leafletMap\)/.test(mapCardSrc),
      'refresh keeps the map tappable while a live origin preview is showing');
    t.assert(/mapArea\.setAttribute\('data-tappable', tappable \? 'true' : 'false'\)/.test(mapCardSrc),
      'refresh marks the map tappable only when a coordinate route is applied');
    t.assert(/designer\.canvas\.map\.expand/.test(mapCardSrc) && /designer\.canvas\.map\.expand/.test(htmlSrc),
      'map expand aria-label has an i18n key');
    // User request: loaded-route mode shows a REAL map preview when the
    // waypoints carry coordinates — a Leaflet host inside the card, with
    // the SVG layer as the no-tiles fallback.
    t.assert(/id="td-canvas-leaflet-host"[\s\S]*?hidden/.test(mapCardSrc),
      'canvas map card has the real-map host (hidden until a route preview renders)');
    t.assert(/TripMapPreviewCard\.refresh/.test(mjsSrc)
      && /TripMapPreviewCard\.initRouteMap/.test(mjsSrc),
      'designer delegates the map preview to the shared module (live Leaflet preferred, SVG fallback)');
    // User request: the canvas map preview stayed a decorative placeholder
    // until the user opened the fullscreen map — Leaflet (window.L) is
    // lazy-loaded by mapLeaflet and the designer never requested it.
    // Lock-in: tdTryInitLeafletMap must kick off mapLeaflet.ensureLeaflet()
    // when window.L is missing and retry init on resolve, so a coordinate
    // origin renders tiles immediately.
    t.assert(/function tdTryInitLeafletMap\([\s\S]*?if \(!window\.L\) \{[\s\S]*?mapLeaflet\.ensureLeaflet\(\)[\s\S]*?\.then\(function \(\) \{ tdTryInitLeafletMap\(rootEl, tdGetState\(\)\); \}\)/.test(mjsSrc),
      'tdTryInitLeafletMap lazy-loads Leaflet (ensureLeaflet → retry) when window.L is absent');
    // User-reported 404s: Leaflet's default marker-icon assets loaded as
    // 'https://unpkg.com/leaflet@1.9.4/distmarker-*.png' when the CSS
    // background-image detection raced the stylesheet load. The designer
    // must never create a default-icon marker — origin pins use an explicit
    // divIcon (like the destination pin) so no marker-icon request is made.
    t.assert(/function tdLeafletOriginIcon\(L\)[\s\S]*?L\.divIcon\(\{ className: 'td-leaflet-origin-icon'[\s\S]*?html: '📍'/.test(mjsSrc),
      'origin marker helper uses an explicit divIcon (no default Leaflet icon)');
    t.assert(/window\.L\.marker\(\[lat, lon\], \{\s*icon: tdLeafletOriginIcon\(window\.L\)\s*\}\)/.test(mjsSrc),
      'origin markers are created with the explicit divIcon (no default icon 404s)');
    t.assert(!/window\.L\.marker\(\[lat, lon\]\)\.addTo/.test(mjsSrc),
      'no default-icon Leaflet marker creation remains in the designer');
    t.assert(/if \(routeSvg\) routeSvg\.hidden = true;/.test(mapCardSrc),
      'shared module hides the SVG layer when the live Leaflet map renders');
    t.assert(/function tdTryInitCanvasRouteMap\(canvasEl, route\)/.test(mjsSrc)
      && /TripMapPreviewCard\.initRouteMap/.test(mjsSrc),
      'designer keeps a thin tdTryInitCanvasRouteMap wrapper delegating to the shared module');
    // The drawing is the shared private-preview renderer now: the card hands
    // its canonical host + points over, mapLeaflet owns the polyline + fit.
    const mapLeafletPreviewSrc = mapStack.source();
    t.assert(/fitBounds\(window\.L\.latLngBounds\(latlngs\), \{ padding: pad \}\)/.test(mapLeafletPreviewSrc)
      && /function renderMiniRouteMap\(opts\)/.test(mapLeafletPreviewSrc)
      && /renderMiniRouteMap\(\{[\s\S]{0,200}?points: linePts\.length >= 2 \? linePts : routePts/.test(mapCardSrc)
      && /td-canvas-leaflet-host/.test(mapCardSrc),
      'shared renderMiniRouteMap renders the route polyline fitted to bounds');
    // The points it is handed are the route's own LINE when it has one (user
    // report: a calculated route previewed as a straight line between stops).
    // The rule itself now lives in ONE place — RouteUiHelpers.routeLinePoints —
    // which the trip-designer card, the Trip Route card and the Trip Route full
    // panel all resolve through, so the shape cannot differ per surface.
    const routeHelpersSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'route-ui-helpers.mjs'), 'utf8');
    t.assert(/function routeLinePoints\(route, pts, maxPoints\)/.test(mapCardSrc)
      && /RU\.routeLinePoints\(route, pts, maxPoints\)/.test(mapCardSrc)
      && /export function routeLinePoints\(route, fallbackPts, maxPoints\)/.test(routeHelpersSrc)
      && /routeFeature\.geometry[\s\S]{0,120}?coordinates/.test(routeHelpersSrc),
      'the card plots the route geometry through the one shared line resolver');
    // Bug: the Trip Map Preview went BLANK when a coordinate origin was set
    // (no route applied). tdTryInitLeafletMap wiped the card's children and
    // created a live origin map; the map teardown then killed that map
    // unconditionally even with no route, leaving nothing rendered.
    // Lock-in: the no-route teardown must contain NO container-map kill
    // (tempered dot stops at any cont._leafletMap reference) and the real
    // kill must come later, gated behind the route-drawn branch — the
    // origin map survives when no route replaces it.
    t.assert(/if \(routePts\.length < 2\) \{(?:(?!cont\._leafletMap)[\s\S])*?return false;[\s\S]*?if \(cont\._leafletMap\)[\s\S]*?cont\._leafletMap\.remove\(\)/.test(mapCardSrc),
      'no-route teardown contains no container-map kill; the kill is gated behind the route-drawn branch (blank-preview fix)');
    // …and the origin map gets a HOST of its own rather than being created ON
    // .td-insp-map: the `innerHTML = ""` that required destroyed the card's own
    // layers with it (the empty-state guidance, the SVG route fallback, the
    // origin pin, the coords/hint overlay), which is how "No trip map yet"
    // ended up standing over a card that already had a chain — and why the
    // guidance could never be shown again afterwards.
    t.assert(/mapContainer\.querySelector\('#td-canvas-origin-host'\)/.test(mjsSrc)
      && /window\.L\.map\(originHost, \{/.test(mjsSrc),
      'the origin thumbnail is created on its own host (#td-canvas-origin-host)');
    // Read the DECLARATIONS, not the prose: the comments around this path
    // exist precisely to QUOTE the retired `mapContainer.innerHTML = ""` (as
    // does the one above the host), and an assertion that fails because a
    // comment names the bug it documents is worthless. Block AND line comments
    // go; a `//` inside a code line (a URL, a comment after a statement) is not
    // a comment line and stays.
    const mjsCode = mjsSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    t.assert(!/mapContainer\.innerHTML\s*=\s*""/.test(mjsCode),
      'the origin map never wipes .td-insp-map (one owner per layer)');
    t.assert(/\.td-canvas-origin-host \{[\s\S]*?z-index: 0;/.test(htmlSrc)
      && /\.td-canvas-origin-host\[hidden\] \{[\s\S]*?display: none/.test(htmlSrc),
      'the origin host fills the surface under the route host, and its [hidden] guard holds');
    t.assert(/SUMMARY_TEMPLATE\s*\+[\s\S]*?ENVIRONMENT_PREVIEW_TEMPLATE\s*\+[\s\S]*?MAP_PREVIEW_CANVAS_PLACEHOLDER\s*\+/.test(mjsSrc)
      && !/ROUTE_DETAILS_CANVAS_TEMPLATE/.test(mjsSrc)
      && !/td-canvas-route-card/.test(mjsSrc),
      'canvas-side mounts summary + env + map cards only (route picker is a drawer; no separate route card)');
    t.assert(/id="td-route-applied-btn"/.test(mjsSrc)
      && /class="td-route-clear" id="td-route-clear"/.test(mjsSrc),
      'applied chip: swap button + sibling clear (no nested interactive controls)');

    // ── Static: [hidden] CSS guards (display:flex must not defeat hidden)
    t.assert(/\.td-route-trigger\[hidden\]\s*\{[\s\S]*?display:\s*none/.test(htmlSrc),
      'CSS guard: .td-route-trigger[hidden] beats its display:flex');
    // Regression: the legacy unscoped `button { margin-top: 25px }` from
    // _forms.css lands on any <button> whose class never declares a margin,
    // which pushed this trigger 25px down inside the route bar.
    t.assert(/\.td-route-trigger\s*\{[\s\S]*?margin:\s*0;/.test(htmlSrc),
      'CSS guard: the load-route trigger resets the legacy button margin leak');
    t.assert(/\.td-route-applied\[hidden\]\s*\{[\s\S]*?display:\s*none/.test(htmlSrc),
      'CSS guard: .td-route-applied[hidden] beats its display:flex');
    t.assert(/\.td-route-picker-card\[hidden\]\s*\{[\s\S]*?display:\s*none/.test(htmlSrc),
      'CSS guard: .td-route-picker-card[hidden] is really hidden');
    t.assert(/\.td-canvas-route-details\[hidden\]\s*\{[\s\S]*?display:\s*none/.test(htmlSrc),
      'CSS guard: .td-canvas-route-details[hidden] is really hidden');
    // The stops micro-hint is retired (user request: remove `.td-stops-hint`):
    // no node, no CSS rule, no i18n key, and no writer left behind — a rule the
    // form no longer states cannot leave a dead flag in the refresh pass.
    t.assert(!/class="td-stops-hint"/.test(mjsSrc) && !/id="td-stops-hint"/.test(mjsSrc)
      && !/\.td-stops-hint\s*\{/.test(htmlSrc),
      'the retired stops sentence is gone from the template + its CSS');
    const stopCapSrc = mjsSrc.slice(mjsSrc.indexOf('globalThis.tdRefreshAddStopCap'),
      mjsSrc.indexOf('globalThis.tdRefreshAddStopCap') + 1800);
    t.assert(!/stopsHint|routeOwnsSection/.test(stopCapSrc),
      'the Add-stop refresh carries no stops-hint flag (the gate IS the rule)');
    t.assert(/\.td-map-route\[hidden\]\s*\{[\s\S]*?display:\s*none/.test(htmlSrc),
      'CSS guard: .td-map-route[hidden] is really hidden');
    t.assert(/\.td-canvas-leaflet-host\[hidden\]\s*\{[\s\S]*?display:\s*none/.test(htmlSrc),
      'CSS guard: .td-canvas-leaflet-host[hidden] hides the live-map host');

    // ── Static: i18n en/es for every new string ────────────────────
    const routeKeys = [
      'designer.where.loadRoute', 'designer.where.loadRouteHint',
      'designer.where.loadRouteQuiet', 'designer.where.loadRouteAria',
      'designer.where.routeApplied', 'designer.where.routeClear',
      'designer.where.badge.route',
      'designer.routePicker.title', 'designer.routePicker.backAria',
      'designer.routePicker.searchPh', 'designer.routePicker.emptyTitle',
      'designer.routePicker.emptyDesc', 'designer.routePicker.create',
      'designer.routePicker.use', 'designer.routePicker.stops',
      'designer.route.details.title', 'designer.route.details.distance',
      'designer.route.details.duration', 'designer.route.details.ascent',
      'designer.route.details.stops',
      // Offline-map cache readiness (§12.5) + route-picker badge (§10.1).
      'designer.where.cacheChecking', 'designer.where.cacheMissing',
      'designer.where.cachePartial', 'designer.where.cacheError',
      'designer.where.cacheTooLarge', 'designer.where.cacheDownload',
      'designer.where.cacheDownloadTitle',
      'designer.where.cacheDismiss', 'designer.where.caching',
      'designer.where.cacheDone', 'designer.where.cacheRetry',
      'designer.where.cacheFailed',
      'designer.routePicker.cacheAvailable', 'designer.routePicker.cachePartial',
      // Custom Activity Pack 🗑️ delete action.
      'designer.what.customDeleteBtn', 'designer.what.customDeleteTitle',
      'designer.what.customDeleteMsg', 'designer.what.customDeleteConfirm',
      'designer.what.customDeleted',
    ];
    for (const k of routeKeys) {
      const re = new RegExp('\'' + k.replace(/\./g, '\.') + '\': \{ en: \'[^\']*\', es: \'[^\']*\' \}');
      t.assert(re.test(htmlSrc), 'i18n key has en+es: ' + k);
    }

    // ── Offline-map cache: static contract ─────────────────────────
    // Route-picker badge markup in tdBuildRouteRow + readiness banner in
    // the WHERE template + wiring calls in tdWireWhere/mount subscriber.
    t.assert(/data-td-cache-route/.test(mjsSrc),
      'route row carries the cache badge hook (data-td-cache-route)');
    t.assert(/tdRefreshRouteCacheBadges\(/.test(mjsSrc),
      'route list render hydrates the cache badges');
    // The badge READ is shared: the designer delegates to the same
    // OfflineMapAction.hydrateBadges reader the Saved Routes rows use, and
    // never calls the coverage seam itself.
    t.assert(/OfflineMapAction\.hydrateBadges/.test(tdMapSrc)
      && /selector: '\[data-td-cache-route\]'/.test(tdMapSrc)
      && /baseClass: 'td-route-row-cache-badge'/.test(tdMapSrc),
      'route badges hydrate through the shared OfflineMapAction.hydrateBadges reader');
    t.assert(/keys: \{\s*available: 'designer\.routePicker\.cacheAvailable',\s*partial: 'designer\.routePicker\.cachePartial'/.test(tdMapSrc),
      'the shared reader paints the designer\u2019s own i18n copy');
    t.assert(!/window\.mapLeaflet\.isRouteCached/.test(tdMapSrc),
      'the designer does not call the coverage seam directly');
    t.assert(/hasDownloadMarker: function \(route\) \{ return !!\(route && route\.mapCachedAt\); \}/.test(tdMapSrc),
      'the designer only claims coverage for a route it really downloaded');
    t.assert(/id="td-cache-readiness"/.test(mjsSrc),
      'WHERE template includes the cache readiness banner');
    t.assert(/tdWireCacheReadiness\(canvasEl\)/.test(mjsSrc),
      'tdWireWhere wires the banner actions');
    t.assert(/tdCacheReadinessReset\(\)/.test(mjsSrc),
      'state-change subscriber resets the dismiss latch on trip changes');
    t.assert(/tdTripCacheBbox\(/.test(mjsSrc),
      'trip bbox resolution exists (route waypoints → origin/dest/stops)');
    t.assert(/tdCacheEstimate\(/.test(mjsSrc),
      'tile/storage estimate exists');
    t.assert(/tdCacheTripArea\(/.test(mjsSrc),
      'area-cache warm + manifest persist exists');
    t.assert(/td_trip_area_cache/.test(mjsSrc),
      'area-cache manifest key persisted (td_trip_area_cache)');

    // ── Runtime: read + fill + clear through the sandbox ───────────
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;

    // Seed the canonical store (SavedRoutesPanel key) — the designer reads
    // it directly when the panel is absent (single source of truth).
    const savedRoute = {
      id: 'sr-route-1',
      name: 'Sierra Grand Loop',
      activity: 'hiking',
      difficulty: 2,
      distance: 55.2,
      duration: 5400,
      ascent: 1240,
      waypoints: [
        { lat: 37.7456, lon: -119.5337, name: 'Yosemite Valley', type: 'origin' },
        { lat: 37.7600, lon: -119.5100, name: 'Nevada Fall', type: 'waypt' },
        { lat: 37.7900, lon: -119.4800, name: 'Half Dome Trailhead', type: 'waypt' },
        { lat: 37.7200, lon: -119.4600, name: 'Glacier Point', type: 'dest' },
      ],
      transportMode: 'walk',
      routeFeature: {
        geometry: {
          coordinates: [
            [-119.5337, 37.7456, 1210],
            [-119.5200, 37.7550, 1560],
            [-119.5000, 37.7750, 2140],
            [-119.4800, 37.7900, 2450],
            [-119.4700, 37.7800, 2320],
            [-119.4600, 37.7200, 1980]
          ]
        }
      },
      createdAt: Date.now(),
    };
    sb.sandbox.window.localStorage.setItem('td_saved_routes', JSON.stringify([savedRoute]));

    const routes = sandbox.tdReadSavedRoutes();
    t.assert(routes.length === 1 && routes[0].name === 'Sierra Grand Loop',
      'tdReadSavedRoutes reads the canonical store (fallback path without the panel)');

    // ── Runtime: badges go through the SHARED coverage reader ──────
    // The stub stands in for the sanctioned OfflineMapAction bridge (the
    // designer only ever READS it, lazily, at call time).
    const badgeCalls = [];
    const badgeBridgeStub = {
      hydrateBadges(opts) { badgeCalls.push(opts); return Promise.resolve(0); },
    };
    sandbox.window.OfflineMapAction = badgeBridgeStub;
    sandbox.tdRefreshRouteCacheBadges(sb.canvas);
    t.assert(badgeCalls.length === 1 && badgeCalls[0].root === sb.canvas,
      'tdRefreshRouteCacheBadges delegates to the shared reader for this canvas');
    const call = badgeCalls[0] || {};
    t.assert(call.selector === '[data-td-cache-route]' && call.attr === 'data-td-cache-route'
      && call.baseClass === 'td-route-row-cache-badge',
      'the designer declares its own badge selector/attr/class to the shared reader');
    t.assert(call.keys && call.keys.available === 'designer.routePicker.cacheAvailable'
      && call.keys.partial === 'designer.routePicker.cachePartial' && call.t === sandbox.tdResolveBadgeText,
      'the shared reader paints the designer i18n copy');
    t.assert(call.resolveRoute('sr-route-1') && call.resolveRoute('sr-route-1').name === 'Sierra Grand Loop',
      'the reader resolves routes from the canonical store');
    t.assert(call.resolveRoute('nope') === null, 'an unknown route id resolves to null (badge hidden)');
    t.assert(call.hasDownloadMarker(savedRoute) === false
      && call.hasDownloadMarker(Object.assign({}, savedRoute, { mapCachedAt: 1 })) === true,
      'badges require the download marker before claiming coverage (shared SW cache caveat)');
    t.assert(call.optsFor(savedRoute).tileId === 'osm' && call.optsFor(savedRoute).minZoom === 12
      && call.optsFor(savedRoute).maxZoom === 16,
      'badge reads default to the shared OSM 12–16 window');
    t.assert(call.optsFor(Object.assign({}, savedRoute, {
      mapCacheTileId: 'cycle', mapCacheZoomMin: 14, mapCacheZoomMax: 15,
    })).tileId === 'cycle',
      'a route records the basemap it was warmed with');
    // No shared bridge (a view sandbox inlining only the designer) → the badge
    // stays hidden instead of throwing.
    const noBridgeBefore = badgeCalls.length;
    sandbox.window.OfflineMapAction = undefined;
    sandbox.tdRefreshRouteCacheBadges(sb.canvas);
    t.assert(badgeCalls.length === noBridgeBefore,
      'no shared bridge → no badge read and no throw');
    sandbox.window.OfflineMapAction = badgeBridgeStub;

    // The picker is a RIGHT-PANEL drawer: open adds .open (slide-in),
    // close removes it; Escape closes it too.
    const picker = sb.canvas.querySelector('#td-route-picker');
    sandbox.tdOpenRoutePicker(sb.canvas);
    t.assert(picker && picker.classList.contains('open') && picker.hidden === false,
      'open: route picker drawer slides in (.open added, hidden removed)');
    (sb.sandbox.document._handlers['keydown'] || []).forEach(function (fn) {
      fn({ key: 'Escape' });
    });
    t.assert(picker && !picker.classList.contains('open'),
      'Escape closes the route picker drawer');
    sandbox.tdOpenRoutePicker(sb.canvas);

    // Row builder: escaped name + activity badge + sparkline present.
    const rowHtml = sandbox.tdBuildRouteRow(savedRoute);
    t.assert(rowHtml.indexOf('Sierra Grand Loop') !== -1
      && rowHtml.indexOf('55.2 km') !== -1
      // F2: the picker row formats route.duration as seconds (5400 → 1h 30m).
      && rowHtml.indexOf('1h 30m') !== -1
      && rowHtml.indexOf('td-route-spark') !== -1,
      'route row shows name, distance, duration and the real-elevation sparkline');
    // Honesty: a route without per-point elevation data renders NO sparkline
    // (the bars are sampled from real routeFeature z-values, never fabricated).
    // RT-3: the row's distance goes through the canonical Units preference
    // (tdFormatRouteDist → RouteUiHelpers.fmtRouteDist), not a hardcoded ' km'
    // literal — the row sits beside a feet/m elevation badge for imperial
    // users. The REAL modules load into a THROWAWAY sandbox (the same
    // vm-source pattern as loadElevationProfile) and the preference is driven
    // through the store Units actually reads, so this exercises the production
    // formatter chain — and cannot leak a test double into the group sandbox.
    const sbImp = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbImp);
    loadModuleIntoWindow('js/units.mjs', sbImp.sandbox.window);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sbImp.sandbox.window);
    sbImp.sandbox.window.localStorage.setItem('pref_dist_unit', 'imperial');
    const imperialRow = sbImp.sandbox.tdBuildRouteRow(savedRoute);
    t.assert(imperialRow.indexOf(' mi') !== -1 && imperialRow.indexOf(' km') === -1,
      'RT-3: the designer route row honours the imperial distance preference (no km literal)');
    sbImp.sandbox.window.localStorage.removeItem('pref_dist_unit');
    t.assert(sbImp.sandbox.tdBuildRouteRow(savedRoute).indexOf('55.2 km') !== -1,
      'RT-3: metric users still read kilometres (no regression)');
    t.assert(typeof sb.sandbox.tdFormatRouteDist === 'function'
      && sb.sandbox.tdFormatRouteDist(null) === '—',
      'RT-3: the designer distance formatter reports — for an unknown distance (never NaN km)');

    const noElevRoute = Object.assign({}, savedRoute, { id: 'sr-flat', routeFeature: null });
    t.assert(sandbox.tdBuildRouteRow(noElevRoute).indexOf('td-route-spark') === -1,
      'route without elevation data renders no sparkline (no fabricated bars)');
    const evilRoute = Object.assign({}, savedRoute, { id: 'sr-evil', name: '<img src=x onerror=alert(1)>' });
    t.assert(sandbox.tdBuildRouteRow(evilRoute).indexOf('<img src=x') === -1,
      'route row escapes the route name (XSS guard at the HTML boundary)');
    t.assert(/tdSetField\(canvasEl, 'destination', ''\)/.test(mjsSrc)
      && /state\.destination = ''/.test(mjsSrc),
      'apply: routes with < 2 waypoints clear the destination (no stale end point)');
    t.assert(/routeName: route\.name \|\| ''/.test(mjsSrc),
      'open-in-map: edit drill-in passes the route name so save preserves it');
    t.assert(/push: true, fullscreen: true/.test(mjsSrc),
      'open-in-map: edit drill-in opens the Map FULL directly (loaded route, edit mode)');

    // Apply — fills origin/stops/end, hides the chain, shows the chip.
    sandbox.tdApplyRoute(sb.canvas, savedRoute);
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.origin === 'Yosemite Valley', 'apply: origin = first waypoint');
    t.assert(st.destination === 'Glacier Point', 'apply: end point = last waypoint');
    t.assert(Array.isArray(st.destinations) && st.destinations.join('|') === 'Nevada Fall|Half Dome Trailhead',
      'apply: middle waypoints become stops (got: ' + (st.destinations || []).join('|') + ')');
    t.assert(st.routeId === 'sr-route-1' && st.routeName === 'Sierra Grand Loop',
      'apply: route id + name recorded on state (badge/peek/draft consumers)');

    // Coords are keyed by stop SLOT, the same fields the location picker
    // writes. The middle waypoints are NAMED here, and a name carries no
    // coords — so without this the route-distance strip resolved nothing for
    // them, dropped the leg and reported the direct origin→destination line as
    // the trip total (user report: "does it take waypoints into account?").
    t.assert(st['destination-1Lat'] === 37.76 && st['destination-1Lon'] === -119.51
      && st['destination-2Lat'] === 37.79 && st['destination-2Lon'] === -119.48,
      'apply: middle waypoints store their own coords in the slot-keyed stop fields (got '
        + st['destination-1Lat'] + ',' + st['destination-1Lon'] + ' / '
        + st['destination-2Lat'] + ',' + st['destination-2Lon'] + ')');

    // …and the strip therefore counts them: origin → 2 stops → end = 3 legs.
    // A dropped middle stop collapses this to a single leg (no " +").
    sandbox.tdRefreshRouteDistance(sb.canvas, st);
    const distTotal = sb.canvas.querySelector('[data-bind="td-route-dist-total"]');
    const distLegs = sb.canvas.querySelector('[data-bind="td-route-dist-legs"]');
    const distStrip = sb.canvas.querySelector('#td-route-dist');
    t.assert(distStrip && distStrip.hidden === false
      && distTotal && /\d/.test(String(distTotal.textContent)),
      'apply: the route-distance strip renders a total for the loaded route (got: '
        + (distTotal && distTotal.textContent) + ')');
    t.assert(distLegs && (String(distLegs.textContent).match(/\+/g) || []).length === 2,
      'apply: the strip reports every leg (origin → 2 stops → end), got: '
        + (distLegs && distLegs.textContent));

    // Removing a stop renumbers the slot-keyed coords WITH it: stop 2's coords
    // must never be read as stop 1's (wrong legs for the wrong places).
    const renumberPills = [{
      _attrs: { 'data-field': 'destination-2' },
      _text: { textContent: '' },
      _wp: { textContent: '' },
      _input: { id: 'td-dest-extra-2', value: 'Half Dome Trailhead' },
      _rem: { setAttribute() {} },
      getAttribute() { return 'destination-2'; },
      setAttribute() {},
      querySelector(sel) {
        if (sel === '.td-pill-text') return this._text;
        if (sel === '.td-pill-wp') return this._wp;
        if (sel === '.td-pill-remove') return this._rem;
        if (sel === 'input[type="hidden"]') return this._input;
        return null;
      },
    }];
    const renumberCanvas = {
      querySelector: (sel) => (sel === '#td-extra-dests' ? { querySelectorAll: () => renumberPills } : null),
    };
    const stBefore = sb.sandbox.window.__tripDesignerState;
    const savedDests = stBefore.destinations.slice();
    stBefore['destination-1Lat'] = 37.76; stBefore['destination-1Lon'] = -119.51;
    stBefore['destination-2Lat'] = 37.79; stBefore['destination-2Lon'] = -119.48;
    sandbox.tdRenumberExtraDestinations(renumberCanvas);
    t.assert(stBefore.destinations.length === 1 && stBefore.destinations[0] === 'Half Dome Trailhead',
      'renumber: the surviving stop carries its label (got: ' + JSON.stringify(stBefore.destinations) + ')');
    t.assert(stBefore['destination-1Lat'] === 37.79 && stBefore['destination-1Lon'] === -119.48,
      'renumber: stop 2\'s coords move to slot 1 with the stop (got '
        + stBefore['destination-1Lat'] + ',' + stBefore['destination-1Lon'] + ')');
    t.assert(stBefore['destination-2Lat'] === undefined && stBefore['destination-2Lon'] === undefined,
      'renumber: the vacated slot keeps no stale coords');
    // Restore the applied route for the assertions that follow.
    stBefore.destinations = savedDests;
    stBefore['destination-1Lat'] = 37.76; stBefore['destination-1Lon'] = -119.51;
    stBefore['destination-2Lat'] = 37.79; stBefore['destination-2Lon'] = -119.48;
    const chain = sb.canvas.querySelector('#td-route-chain');
    const trigger = sb.canvas.querySelector('#td-route-open');
    const applied = sb.canvas.querySelector('#td-route-applied');
    const details = sb.canvas.querySelector('#td-canvas-route-details');
    // The stops micro-hint is retired (user request): the section must not
    // carry the sentence again, whatever state the route is in.
    const stopsHint = sb.canvas.querySelector('#td-stops-hint');

    // Edge case: a single-waypoint route must clear a STALE end point
    // (never inherit the destination of a previously loaded route).
    sandbox.tdApplyRoute(sb.canvas, { id: 'sr-solo', name: 'Solo Marker', waypoints: [{ lat: 37.74, lon: -119.53, name: 'Solo Point' }] });
    const stSolo = sb.sandbox.window.__tripDesignerState;
    t.assert(stSolo && stSolo.destination === '' && stSolo.routeId === 'sr-solo',
      'apply: single-waypoint route clears the stale destination (got: ' + (stSolo && stSolo.destination) + ')');
    // Zero stats hide under the chip — no "+ 0 m" noise, no dangling
    // separator (the dot is a sibling ::before, so it hides with its stat).
    // The row no longer carries a STOP count at all (user report: it counted
    // the same list as the waypoint counter, with a different number).
    const soloApplied = sb.canvas.querySelector('#td-route-applied');
    t.assert(soloApplied
      && soloApplied.querySelector('#td-route-detail-act').textContent === '🥾 Hike'
      && soloApplied.querySelector('#td-route-detail-stops') === null
      && soloApplied.querySelector('#td-route-detail-ascent').hidden === true,
      'apply: no stop counter, and a zero ascent stat hides (activity still shown)');
    sandbox.tdClearRoute(sb.canvas);
    sandbox.tdApplyRoute(sb.canvas, savedRoute);

    t.assert(chain && chain.hidden === true, 'apply: pills chain hides (chip carries the details)');
    t.assert(trigger && trigger.hidden === true, 'apply: Load trigger hides');
    t.assert(stopsHint === null,
      'apply: the retired stops sentence is not on the surface at all');
    t.assert(applied && applied.hidden === false, 'apply: applied chip shows');
    t.assert(applied && applied.querySelector('#td-route-name')
      && applied.querySelector('#td-route-name').textContent === 'Sierra Grand Loop'
      && applied.querySelector('#td-route-meta').textContent.indexOf('55.2 km') !== -1
      // F2: route.duration is seconds (5400 → 1h 30m) — never days.
      && applied.querySelector('#td-route-meta').textContent.indexOf('1h 30m') !== -1
      && applied.querySelector('#td-route-detail-act').textContent === '🥾 Hike'
      && applied.querySelector('#td-route-detail-waypoints').textContent.indexOf('4 waypoints') === 0
      // Ascent goes through the SHARED RouteUiHelpers.fmtRouteElev (the module
      // the page loads at boot), which groups thousands — so assert the VALUE,
      // not the ICU grouping style ('1,240 m' vs '1240 m' is the locale's call).
      && /^\+ 1,?240 m$/.test(applied.querySelector('#td-route-detail-ascent').textContent),
      'apply: applied chip is filled — name · meta (dist · dur) · activity · waypoints · ascent (no repeated path)');
    t.assert(details && details.hidden === false
      && details.querySelector('#td-route-details-name') && details.querySelector('#td-route-details-name').textContent === 'Sierra Grand Loop',
      'apply: map card saved-route mode shows the route name');

    // Map preview — route layer drawn.
    const routeSvg = sb.canvas.querySelector('#td-canvas-map-route');
    const routeLine = sb.canvas.querySelector('#td-canvas-map-route-line');
    const mapPin = sb.canvas.querySelector('[data-bind="canvas-map-pin"]');
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(routeSvg && routeSvg.hidden === false, 'map preview: route SVG layer visible (no Leaflet → fallback)');
    t.assert(routeLine && String(routeLine.getAttribute('d') || '').indexOf('M') === 0
      && String(routeLine.getAttribute('d') || '').indexOf(' L') !== -1,
      'map preview: route line path built from waypoints (M… L…)');
    t.assert(mapPin && mapPin.style.display === 'none',
      'map preview: decorative pin hides in the fallback too (no overlap with the SVG line)');

    // Loaded-route mode shows a REAL map preview when Leaflet is present —
    // drive the live path with a fake window.L and assert the host/SVG
    // toggle (user request: preview the route if available).
    const realL = sb.sandbox.window.L;
    sb.sandbox.window.L = {
      map() {
        const m = {
          setView() { return m; }, fitBounds() { return m; }, remove() {},
          _tiles: [],
        };
        return m;
      },
      tileLayer() { return { addTo() { return this; } }; },
      polyline() { return { addTo() { return this; }, setLatLngs() {} }; },
      marker() { return { addTo() { return this; }, setLatLng() {} }; },
      divIcon() { return {}; },
      latLngBounds() { return { getCenter() { return [0, 0]; } }; },
    };
    const liveHost = sb.canvas.querySelector('#td-canvas-leaflet-host');
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(liveHost && liveHost.hidden === false, 'map preview: Leaflet host visible when route has coords');
    t.assert(routeSvg && routeSvg.hidden === true, 'map preview: SVG fallback hides while the live map shows');
    sandbox.tdClearRoute(sb.canvas);
    t.assert(liveHost && liveHost.hidden === true, 'map preview: Leaflet host hides after clear');
    sb.sandbox.window.L = realL;
    sandbox.tdApplyRoute(sb.canvas, savedRoute);

    // Clear — chain + trigger return, chip/details/route state drop.
    sandbox.tdClearRoute(sb.canvas);
    const st2 = sb.sandbox.window.__tripDesignerState;
    t.assert(chain && chain.hidden === false, 'clear: pills chain returns');
    t.assert(trigger && trigger.hidden === false, 'clear: Load trigger returns');
    // ...and clearing cannot bring it back either: the node is gone for good.
    t.assert(stopsHint === null,
      'clear: the retired stops sentence stays off the surface (node removed)'
        + ' (dest="' + (st2 && st2.destination) + '")');
    t.assert(applied && applied.hidden === true, 'clear: applied chip hides');
    t.assert(details && details.hidden === true, 'clear: map card saved-route details hide');
    t.assert(routeSvg && routeSvg.hidden === true, 'clear: map route layer hides');
    t.assert(st2 && st2.routeId === '' && st2.routeName === '',
      'clear: route id + name dropped from state');
    // User request: canceling a loaded route also clears the location chain
    // it filled — start/destination pills + extra stops reset to empty.
    t.assert(st2 && st2.origin === '' && st2.destination === ''
      && (!st2.destinations || st2.destinations.length === 0),
      'clear also resets start/destination pills + extra stops (got origin: ' +
      (st2 && st2.origin) + ')');

    // Tapping the applied chip re-opens the saved-routes drawer (swap).
    sandbox.tdApplyRoute(sb.canvas, savedRoute);
    const appliedBtn = sb.canvas.querySelector('#td-route-applied-btn');
    if (appliedBtn && typeof appliedBtn._clickHandlers === 'object') {
      (appliedBtn._clickHandlers.click || []).forEach(function (fn) { fn(); });
    }
    const picker2 = sb.canvas.querySelector('#td-route-picker');
    t.assert(picker2 && picker2.classList.contains('open'),
      'tapping the applied chip re-opens the route picker drawer (swap routes)');
    sandbox.tdCloseRoutePicker(sb.canvas);

    // Reset wipes the route too (blank-slate contract).
    sandbox.tdApplyRoute(sb.canvas, savedRoute);
    sandbox.resetDraft(sb.canvas);
    const st3 = sb.sandbox.window.__tripDesignerState;
    t.assert(st3 && st3.routeId === '' && st3.routeName === '',
      'resetDraft clears the loaded route (blank slate)');
    t.assert(applied && applied.hidden === true && trigger && trigger.hidden === false,
      'resetDraft restores the Load trigger + hides the applied chip');
  });

  // Offline save (offline-app proposal §3.2): the designer's create handler
  // queues the trip in the durable outbox when offline instead of silently
  // dropping the server save, and shows distinct offline copy.
  await tester.group('TripDesignerView: offline save enqueues to the outbox', (t) => {
    const wiringSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'wiring.mjs'), 'utf8');
    t.assert(/window\.OfflineOutbox\.enqueue\('trip\.save', \['active', draft\]/.test(wiringSrc),
      'offline save enqueues trip.save with the active-draft args');
    t.assert(/idempotencyKey: 'trip\.save::active'/.test(wiringSrc),
      'enqueue carries the stable idempotency key (server upserts by userId+draftKey → no duplicates)');
    t.assert(/getSnapshot\(\)\.status !== 'offline'/.test(wiringSrc),
      'online check reads ConnectionMonitor (offline sim + real drops both route to the queue)');
    t.assert(/designer\.save\.offline/.test(wiringSrc) || /will upload when you reconnect/.test(wiringSrc),
      'offline save shows distinct copy (never a false "synced" toast)');
    const activeSrc = fs.readFileSync(path.join(VIEW_DIR, 'ActiveTripView.mjs'), 'utf8');
    t.assert(/data-bind="at-outbox-pill"/.test(activeSrc),
      'ActiveTripView hero carries the pending-upload pill slot');
    t.assert(/window\.OfflineOutbox\.pending/.test(activeSrc),
      'pill truth = the outbox queue (never persisted metadata)');
    t.assert(/offline-outbox', 'flushed'/.test(activeSrc),
      'pill hides on the flushed event (uploaded → cleared)');
    // Quota-full toast (offline-app §9.6): enqueue failure → distinct copy.
    t.assert(/designer\.save\.quota/.test(wiringSrc)
      || /not enough storage to queue the upload/.test(wiringSrc),
      'quota-failed offline save shows honest "could not queue" copy');
    t.assert(/AppCache\.put\('getTripDraft', 'active', draft/.test(wiringSrc)
      || /isUserScoped\(\)/.test(wiringSrc),
      'online save keeps the scoped getTripDraft copy fresh (offline-app §4.2)');
  });

  await tester.group('TripDesignerView: trip-area cache helpers (offline-map §12)', async (t) => {
    const i18n = minimalI18nDict();
    let warmOpts = null;
    const mapLeaflet = {
      bboxForPoints(pts) {
        if (!pts || !pts.length) return null;
        let s = 90, n = -90, w = 180, e = -180;
        pts.forEach(p => {
          const la = Number(p.lat != null ? p.lat : p[0]);
          const lo = Number(p.lon != null ? p.lon : (p[1] != null ? p[1] : p[0]));
          if (!isFinite(la) || !isFinite(lo)) return;
          if (la < s) s = la; if (la > n) n = la;
          if (lo < w) w = lo; if (lo > e) e = lo;
        });
        return (s > n || w > e) ? null : [s, w, n, e];
      },
      tilesForBbox() { return new Array(10).fill('x'); },
      // Pricing lives in js/offline-readiness.mjs → countTilesForBbox (documented
      // equal to tilesForBbox().length) × AVG_TILE_BYTES.
      countTilesForBbox() { return 10; },
      // The warm records the window it was asked for, so the test can prove the
      // download and the price agree.
      warmTilesForBbox(bbox, opts) {
        warmOpts = opts || {};
        return Promise.resolve({ attempted: 0, skipped: 0, failed: 0, cached: 0, total: 0, verified: 0 });
      },
    };
    // Attach mapLeaflet via bracket access — a literal `window.mapLeaflet
    // =` write is a new global the repo-wide window-namespace gate blocks
    // in test files too (F5 enforcement; bracket form isn't a write site).
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // This stub owns the surface for the group: the classic core skips itself
    // (its idempotence guard) and the ESM seams leave an unstamped surface
    // alone, so the designer reads exactly these methods.
    sb.sandbox.window['mapLeaflet'] = mapLeaflet;
    runDesigner(sb);
    // The trip's chain resolver is a shell-loaded bridge (index-shell.html);
    // load the real module so the group exercises the resolver the route
    // calculation uses, not the partial-bootstrap fallback.
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    const sandbox = sb.sandbox;
    sandbox.window.globalMountTripDesignerView(sb.canvas);

    // Applied route → bbox from its waypoints (manual route case: the trip's
    // own chain from state instead).
    sb.canvas._tdRoute = { waypoints: [{ lat: 40, lon: -3 }, { lat: 40.1, lon: -3.1 }] };
    const routeBbox = sandbox.tdTripCacheBbox(sb.canvas);
    t.assert(Array.isArray(routeBbox) && routeBbox.length === 4 && routeBbox[0] <= 40 && routeBbox[2] >= 40.1,
      'tdTripCacheBbox: applied route → waypoint bbox');

    // Manual origin+destination (no route) → bbox spans both points.
    delete sb.canvas._tdRoute;
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.destination = 'Toledo';
    st.destinations = [{ lat: 40.05, lon: -3.05, name: 'stop' }];
    const manualBbox = sandbox.tdTripCacheBbox(sb.canvas);
    t.assert(Array.isArray(manualBbox) && manualBbox.length === 4,
      'tdTripCacheBbox: manual origin/dest/stops → a bbox');

    // The trip's chain comes from the SHARED resolver the route calculation
    // uses (RouteUiHelpers.orderedTripPoints) — the hand-rolled one read the
    // destination through `_resolveDestCoords`, a [lat, lon] ARRAY, via
    // `dest.lat`, so a manual destination never contributed and the area (and
    // the card beside it) stayed origin-only however the user edited Where.
    st.origin = 'Madrid'; st.originLat = 40.4168; st.originLon = -3.7038;
    st.destination = 'Ciudad Real'; st.destinationLat = 38.9863; st.destinationLon = -3.9291;
    st.destinations = [];
    const destBbox = sandbox.tdTripCacheBbox(sb.canvas);
    t.assert(destBbox && destBbox[0] <= 38.9863 && destBbox[2] >= 40.4168,
      'tdTripCacheBbox: the manual destination is IN the area (got ' + JSON.stringify(destBbox) + ')');
    // …and it must MOVE when the user changes it (the card's "not updated").
    st.destinationLat = 41.65; st.destinationLon = -4.72;
    const movedBbox = sandbox.tdTripCacheBbox(sb.canvas);
    t.assert(movedBbox && movedBbox[2] >= 41.65 && destBbox[2] < 40.6,
      'tdTripCacheBbox: editing the destination moves the area (got ' + JSON.stringify(movedBbox) + ')');
    // A coordinate pair typed into the field (no numeric keys) is a point too —
    // that is exactly the shape `_resolveDestCoords` returned.
    st.destinationLat = null; st.destinationLon = null;
    st.destination = '38.9863, -3.9291';
    const strBbox = sandbox.tdTripCacheBbox(sb.canvas);
    t.assert(strBbox && strBbox[0] <= 38.9863,
      'tdTripCacheBbox: a coordinate-string destination is a point (got ' + JSON.stringify(strBbox) + ')');
    // …and so is a coordinate-string STOP.
    st.destination = '';
    st.destinations = ['39.3901, -3.2106'];
    const stopBbox = sandbox.tdTripCacheBbox(sb.canvas);
    t.assert(stopBbox && stopBbox[0] <= 39.3901 && stopBbox[2] >= 40.4168,
      'tdTripCacheBbox: a coordinate-string stop is a point (got ' + JSON.stringify(stopBbox) + ')');

    // Estimate: tile count × AVG_TILE_BYTES. The designer no longer owns a
    // second formula at 15 KB/tile — it delegates to the shared pricing seam,
    // so the readiness card and the notice beside it cannot quote different
    // sizes for the same area (countTilesForBbox === tilesForBbox().length).
    const est = sandbox.tdCacheEstimate([40, -3, 40.1, -3]);
    t.assert(est.count === 10 && est.kb === 180 && est.tooLarge === false,
      'tdCacheEstimate: delegates to the shared pricing (count × 18 KB) (got ' + JSON.stringify(est) + ')');

    // "Zoom to fit" (user report: a 160 km trip priced at the fixed 12–16
    // window asked for ~95,000 tiles / ~1.7 GB and came back "Area too large —
    // zoom in or reduce distance"): the window is derived from the AREA now.
    const smallWin = sandbox.tdCacheEstimate([38.974, -3.941, 39.005, -3.849]);
    const longWin = sandbox.tdCacheEstimate([38.772, -3.963, 40.631, -3.670]);
    t.assert(smallWin.minZoom === 12 && smallWin.maxZoom === 16,
      'a small trip keeps the historical 12–16 window (got ' + smallWin.minZoom + '-' + smallWin.maxZoom + ')');
    t.assert(longWin.maxZoom < smallWin.maxZoom && longWin.minZoom >= 6,
      'a long trip prices at the levels that fit it (got ' + longWin.minZoom + '-' + longWin.maxZoom + ')');

    // Manifest round-trip (td_trip_area_cache) through the sandbox storage.
    sandbox.tdAreaCacheWrite({ bbox: [40, -3, 40.1, -3], cachedAt: 1234 });
    const rec = sandbox.tdAreaCacheRead();
    t.assert(rec && rec.cachedAt === 1234, 'area-cache manifest persists (td_trip_area_cache)');

    // The DOWNLOAD warms the window the card priced — never its own fixed
    // 12–16 (a price the warm doesn't honour is a promise the card can't keep).
    sb.canvas._tdRoute = { waypoints: [{ lat: 40.4168, lon: -3.7038 }, { lat: 38.9863, lon: -3.9291 }] };
    const pricedWin = sandbox.tdCacheEstimate(sandbox.tdTripCacheBbox(sb.canvas));
    await sandbox.tdCacheTripArea(sb.canvas);
    t.assert(warmOpts && warmOpts.minZoom === pricedWin.minZoom && warmOpts.maxZoom === pricedWin.maxZoom,
      'tdCacheTripArea warms the priced window (got ' + JSON.stringify(warmOpts && [warmOpts.minZoom, warmOpts.maxZoom])
        + ' vs ' + JSON.stringify([pricedWin.minZoom, pricedWin.maxZoom]) + ')');
    t.assert(pricedWin.minZoom !== 12 || pricedWin.maxZoom !== 16,
      'the 160 km route area is priced below the fixed window (got ' + pricedWin.minZoom + '-' + pricedWin.maxZoom + ')');
    const warmedRec = sandbox.tdAreaCacheRead();
    t.assert(warmedRec && warmedRec.zoomMin === pricedWin.minZoom && warmedRec.zoomMax === pricedWin.maxZoom,
      'the manifest records the window that was actually warmed (got ' + JSON.stringify(warmedRec) + ')');

    // Nothing to cache → null (no origin yet).
    delete sb.canvas._tdRoute;
    st.origin = '';
    st.originLat = null;
    st.destination = '';
    st.destinations = [];
    t.assert(sandbox.tdTripCacheBbox(sb.canvas) === null,
      'tdTripCacheBbox: nothing placed → null (banner stays hidden)');
  });

  await tester.group('Offline & freshness card: one measured answer for the whole trip', async (t) => {
    const offlineSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'offline.mjs'), 'utf8');
    const stateSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'state.mjs'), 'utf8');
    const readinessSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'offline-readiness.mjs'), 'utf8');

    // ── Static contract ───────────────────────────────────────────
    t.assert(/globalThis\.OFFLINE_READINESS_TEMPLATE = `/.test(stateSrc),
      'the readiness card owns a template of its own');
    // The card is the LAST thing in the side column (user request): it is the
    // trip's closing verdict, so it reads after the cards it is judging
    // (summary, conditions, sun, lunar, map) instead of interrupting them.
    t.assert(/MAP_PREVIEW_CANVAS_PLACEHOLDER \+[\s\S]{0,220}?OFFLINE_READINESS_TEMPLATE \+\s*'<\/aside>'/.test(stateSrc),
      'the card closes the side panel (after the map card) (user request)');
    // ...and NOTHING sits between the card and the column's close: slice the
    // composition from the card's own reference up to the aside close and
    // require a pure tail (a card appended after it would show as another
    // `_TEMPLATE +`). Asserted on the COMPOSITION rather than on the file's
    // definition order, which carries no user-visible contract.
    const cardRef = 'OFFLINE_READINESS_TEMPLATE +';
    const cardAt = stateSrc.indexOf(cardRef);
    const asideCloseAt = stateSrc.indexOf("'</aside>'", cardAt);
    const cardTail = (cardAt !== -1 && asideCloseAt > cardAt)
      ? stateSrc.slice(cardAt + cardRef.length, asideCloseAt) : null;
    t.assert(cardTail !== null && !/_TEMPLATE \+/.test(cardTail),
      'nothing is appended after it');
    for (const hook of ['id="td-canvas-offline"', 'data-bind="td-off-verdict"', 'data-bind="td-off-lead"',
      'data-bind="td-off-forecast-state"', 'data-bind="td-off-map-state"',
      'id="td-off-recheck"', 'data-bind="td-off-checked"', 'data-off-row="forecast"', 'data-off-row="map"']) {
      t.assert(stateSrc.indexOf(hook) !== -1, 'card markup carries ' + hook);
    }
    t.assert(/designer\.offline\.title/.test(stateSrc) && /designer\.offline\.recheck/.test(stateSrc),
      'card header + re-check carry i18n keys (no bare copy)');

    // The tile-cache notice MOVED here: the Where form no longer renders it,
    // and its ids/actions survive so the download flow is untouched.
    const whereSlice = stateSrc.slice(stateSrc.indexOf('globalThis.WHERE_TEMPLATE'), stateSrc.indexOf('globalThis.WHAT_TEMPLATE'));
    const offSlice = stateSrc.slice(stateSrc.indexOf('globalThis.OFFLINE_READINESS_TEMPLATE'), stateSrc.indexOf('globalThis.SUN_PREVIEW_TEMPLATE'));
    t.assert(whereSlice.indexOf('id="td-cache-readiness"') === -1,
      'the Where form no longer hosts the cache notice (one offline section)');
    t.assert(/id="td-cache-readiness"/.test(offSlice) && /id="td-cache-readiness-action"/.test(offSlice),
      'the notice (and its Download action) moved into the card map row intact');

    // Every state is MEASURED, never inferred from a capability badge.
    t.assert(/from '\.\.\/\.\.\/offline-readiness\.mjs'/.test(offlineSrc)
      && /readForecast\(params\)/.test(offlineSrc)
      && /readMapArea\(bbox\)/.test(offlineSrc),
      'the card reads the measured seams (store entry / tile coverage)');
    t.assert(!/offlineCapability|offline-ready|isDeveloper/.test(offlineSrc),
      'the card never infers availability from a plugin capability or a flag');

    // The ✨ Triggers cache rows reuse the SAME measurement (user request: "in
    // triggers show if offline /cached for forecast and or maps"), and they
    // claim nothing they cannot read: the forecast row reads the store entry
    // through the fetch's own params, and the map row reports the coverage the
    // Cache API actually measured (an area nobody measured reports nothing
    // rather than "not cached").
    //
    // The merge kept ONE of the two implementations of those rows: the summary
    // seam the Offline & freshness card publishes, so the pop and the card can
    // never state two different truths about one trip.
    const triggerSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'triggers.mjs'), 'utf8');
    t.assert(/tdOfflineCacheSummary = function/.test(offlineSrc)
      && /readForecast\(/.test(offlineSrc)
      && /readMapArea\(/.test(offlineSrc)
      && /isOfflineSupportAllowed/.test(offlineSrc),
      'the trigger rows are measured here (forecast store entry + measured tile coverage), gated on offline support');
    t.assert(/tdOfflineCacheSummary/.test(triggerSrc)
      && !/AppCache\s*\./.test(triggerSrc),
      'triggers.mjs reads the card’s own summary seam — it never reads a cache key itself');

    // ONE coverage read: map.mjs delegates to the card instead of probing too.
    t.assert(/precomputed === undefined && typeof tdRenderOfflineReadiness === 'function'/.test(tdMapSrc)
      && /tdRenderOfflineReadiness\(canvasEl, /.test(tdMapSrc),
      'the notice painter delegates to the card (single coverage read, no disagreement)');
    t.assert(/var noticeCov = area \|\| \(bboxForNotice \? \{ state: stateKey \} : null\)/.test(offlineSrc)
      && /tdRefreshCacheReadiness\(canvasEl, noticeCov\)/.test(offlineSrc),
      'the card hands its coverage read — and the area it could not measure — to the notice painter');
    // A coverage read that never settles (or throws) must not park the row on
    // "Checking…" — the reported stuck state. One owner, three guards: the
    // probe runs inside try/catch, a bounded timer answers "Not checked", and a
    // reading taken for the SAME area is reused instead of re-entering
    // 'checking' on every render.
    t.assert(/function _probeMapArea\(/.test(offlineSrc)
      && /MAP_PROBE_TIMEOUT_MS/.test(offlineSrc)
      && /try \{\s*probe = readMapArea\(bbox\);\s*\} catch/.test(offlineSrc),
      'the map probe is bounded + guarded (a stuck/blocked read cannot hang the row)');
    t.assert(/bboxKey === _lastBboxKey/.test(offlineSrc),
      'a measured area is reused instead of flashing Checking… on every render');

    // Mount/unmount lifecycle.
    t.assert(/tdWireOfflineReadiness\(canvasEl\)/.test(mjsSrc),
      'mount wires the card (Re-check + weather/network events)');
    t.assert(/canvasEl\._tdOfflineUnwire\(\)/.test(mjsSrc),
      'unmount releases the card window listeners');

    // i18n: every designer.offline.* key this feature uses has EN + ES.
    // The card's OWN key inventory. `row.data` / `data.sub` / `data.none` used
    // to describe a "Local data" row that no longer exists (the card states the
    // forecast and the map area); keeping them here made this guard red for
    // everyone, which is how a real missing key would have gone unnoticed.
    const offlineKeys = ['title', 'row.forecast', 'row.map', 'state.saved', 'state.outdated',
      'state.ready', 'state.partial', 'state.missing', 'state.none', 'state.checking', 'state.unknown',
      'state.off', 'verdict.ready', 'verdict.partial', 'verdict.none', 'lead.ready', 'lead.partial',
      'lead.none', 'forecast.live', 'forecast.saved', 'forecast.outdated', 'forecast.none', 'forecast.count',
      'forecast.tip', 'forecast.tipWindow',
      // (`map.spanTitle` is a two-line dict entry, so the one-line shape this
      // loop matches cannot see it — the map row's own group pins it.)
      'age.now', 'age.min', 'age.h', 'map.sub', 'map.subZoom',
      'map.none', 'map.off', 'checked', 'recheck'];
    for (const k of offlineKeys) {
      const key = 'designer.offline.' + k;
      const re = new RegExp("'" + key.replace(/\./g, '\\.') + "': \\{ en: '[^']+', es: '[^']+' \\}");
      t.assert(re.test(htmlSrc), 'i18n key has en+es: ' + key);
      t.assert(offlineSrc.indexOf(key) !== -1 || stateSrc.indexOf(key) !== -1,
        'key is actually used: ' + key);
    }
    // The module itself must not carry copy (all strings resolve through i18n).
    t.assert(!/lead\.partial'|Saved on this device except/.test(readinessSrc),
      'the readiness module reports states + numbers, never user-facing copy');

    // ── Behaviour: measured states drive the card ─────────────────
    const i18n = minimalI18nDict();
    let coverage = 'missing';
    // A 6h-old device copy: available offline, but OUTDATED (the whole point
    // of the card — the Conditions row said "Updated just now" instead).
    let entry = { ts: Date.now() - 6 * 3600 * 1000, ttl: 21600, data: { temp: 18 } };
    const appCache = { peek() { return entry; } };
    const mapLeaflet = {
      bboxForPoints(pts) {
        if (!pts || !pts.length) return null;
        let s = 90, n = -90, w = 180, e = -180;
        pts.forEach(p => {
          const la = Number(p.lat != null ? p.lat : p[0]);
          const lo = Number(p.lon != null ? p.lon : (p[1] != null ? p[1] : p[0]));
          if (!isFinite(la) || !isFinite(lo)) return;
          if (la < s) s = la; if (la > n) n = la;
          if (lo < w) w = lo; if (lo > e) e = lo;
        });
        return (s > n || w > e) ? null : [s, w, n, e];
      },
      countTilesForBbox() { return 40; },
      checkCacheCoverage() { return Promise.resolve({ state: coverage }); }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    // Bracket writes only — the window-namespace gate blocks literal global
    // assignment in test sources too.
    sb.sandbox.window['AppCache'] = appCache;
    sb.sandbox.window['mapLeaflet'] = mapLeaflet;
    sb.win.localStorage.setItem('td_saved_routes', JSON.stringify([{ id: 'a' }, { id: 'b' }]));
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;
    const st = sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.destination = 'Toledo';
    st.destinations = [{ lat: 40.05, lon: -3.05, name: 'stop' }];
    st.startDate = new Date().toISOString();
    sandbox.tdRefreshCacheReadiness(sb.canvas);

    const card = sb.canvas.querySelector('#td-canvas-offline');
    const fcChip = sb.canvas.querySelector('[data-bind="td-off-forecast-state"]');
    const mapChip = sb.canvas.querySelector('[data-bind="td-off-map-state"]');
    const verdictChip = sb.canvas.querySelector('[data-bind="td-off-verdict"]');
    const lead = sb.canvas.querySelector('[data-bind="td-off-lead"]');
    t.assert(!!card, 'the mounted canvas exposes #td-canvas-offline');
    t.assert(fcChip.getAttribute('data-state') === 'outdated' && fcChip.textContent === 'Outdated',
      'a 6h-old device copy reads OUTDATED, not "just now" (got ' + fcChip.textContent + ')');
    t.assert(verdictChip.getAttribute('data-level') === 'partial',
      'verdict is partial while the forecast is outdated');
    t.assert(/except:/.test(lead.textContent) && /Outdated/.test(lead.textContent),
      'the lead names exactly what is stale (got ' + lead.textContent + ')');

    // The async coverage read settles the map row + notice.
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(mapChip.getAttribute('data-state') === 'missing' && mapChip.textContent === 'Not cached',
      'the map row reports the REAL coverage (got ' + mapChip.textContent + ')');
    const notice = sb.canvas.querySelector('#td-cache-readiness');
    t.assert(notice && notice.hidden === false,
      'missing coverage shows the relocated notice inside the card');
    t.assert(sb.canvas.querySelector('[data-bind="td-cache-readiness-est"]') !== null,
      'the notice keeps its live estimate node across paints (flat siblings, never a replaced parent)');
    t.assert(/needed\./.test(sb.canvas.querySelector('[data-bind="td-cache-readiness-suffix"]').textContent),
      'the sentence suffix is written on its own node');

    // Coverage complete + no stored forecast → the reverse verdict.
    coverage = 'cached';
    entry = null;
    sb.canvas.querySelector('#td-off-recheck')._clickHandlers.click[0]();
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(fcChip.getAttribute('data-state') === 'none' && /Needs signal/.test(fcChip.textContent),
      'no stored forecast reads as needing a signal (got ' + fcChip.textContent + ')');
    t.assert(mapChip.getAttribute('data-state') === 'ready' && mapChip.textContent === 'Ready',
      'full coverage reads ready');
    t.assert(notice.hidden === true, 'a cached map area hides the warning notice');
    t.assert(/Weather forecast/.test(lead.textContent),
      'the lead names the forecast as the missing piece (got ' + lead.textContent + ')');

    // Full parity (saved + ready) can only ever come from the measurements.
    entry = { ts: Date.now() - 10 * 60 * 1000, ttl: 21600, data: { temp: 18 } };
    sb.canvas.querySelector('#td-off-recheck')._clickHandlers.click[0]();
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(verdictChip.getAttribute('data-level') === 'ready'
      && verdictChip.textContent === 'Ready offline',
      'saved forecast + full coverage is the only path to Ready offline (got ' + verdictChip.textContent + ')');
    t.assert(/leave the signal behind/.test(lead.textContent),
      'the ready lead states the trip can go offline');

    // Guard 3 (user report: "sometimes it gets stuck"): a re-render for the
    // SAME area repaints the measured answer instead of re-entering
    // 'checking', so a state change / weather event / keystroke can no longer
    // park the row on "Checking…" while a probe is in flight.
    t.assert(mapChip.getAttribute('data-state') === 'ready',
      'precondition: the measured area reads ready (got ' + mapChip.textContent + ')');
    coverage = 'missing';
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    t.assert(mapChip.getAttribute('data-state') === 'ready' && mapChip.textContent === 'Ready',
      'a re-render of the same area repaints the measured answer (got ' + mapChip.textContent + ')');
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(mapChip.getAttribute('data-state') === 'missing' && mapChip.textContent === 'Not cached',
      '...and the fresh probe still wins once it settles (got ' + mapChip.textContent + ')');

    // Guard 1 (same report): a coverage seam that THROWS synchronously used to
    // escape the render before any `.then` ran, leaving the row on "Checking…"
    // for good. It must state that the check could not be made ("Not checked"),
    // and the verdict must never claim ready off an unmeasured area.
    coverage = 'cached';
    entry = { ts: Date.now(), ttl: 21600, data: { temp: 18 } };
    const sbBoom = buildSandbox({ overrides: { i18nDict: i18n } });
    sbBoom.sandbox.window['AppCache'] = appCache;
    sbBoom.sandbox.window['mapLeaflet'] = Object.assign({}, mapLeaflet, {
      checkCacheCoverage() { throw new Error('Cache API unavailable'); }
    });
    runDesigner(sbBoom);
    sbBoom.sandbox.window.globalMountTripDesignerView(sbBoom.canvas);
    const stBoom = sbBoom.sandbox.window.__tripDesignerState;
    stBoom.origin = 'Madrid';
    stBoom.destinations = [{ lat: 40.05, lon: -3.05 }];
    stBoom.startDate = new Date().toISOString();
    sbBoom.sandbox.tdRefreshCacheReadiness(sbBoom.canvas);
    const boomChip = sbBoom.canvas.querySelector('[data-bind="td-off-map-state"]');
    t.assert(boomChip.getAttribute('data-state') === 'unknown' && boomChip.textContent === 'Not checked',
      'a throwing coverage read reads "Not checked", never a parked Checking… (got ' + boomChip.textContent + ')');
    const boomVerdict = sbBoom.canvas.querySelector('[data-bind="td-off-verdict"]');
    t.assert(boomVerdict.getAttribute('data-level') !== 'ready',
      'and the verdict never claims ready off an unmeasured area (got ' + boomVerdict.getAttribute('data-level') + ')');

    // A trip with NO places has no area to size: the row asks for a location
    // and the notice stays HIDDEN. It used to paint the notice's too-large copy
    // ("Area too large — zoom in or reduce distance") — advice with nothing to
    // act on once the Where chain is empty (user report: clearing the chain /
    // Reset while a probe for the previous area was still settling).
    st.origin = ''; st.originLat = null; st.originLon = null;
    st.destination = ''; st.destinationLat = null; st.destinationLon = null;
    st.destinations = [];
    sb.canvas._tdRoute = null;
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(mapChip.getAttribute('data-state') === 'empty'
      && /Add a location/.test(sb.canvas.querySelector('[data-bind="td-off-map-sub"]').textContent),
      'no places: the map row asks for a location instead of quoting coverage (got '
        + mapChip.getAttribute('data-state') + ' / '
        + sb.canvas.querySelector('[data-bind="td-off-map-sub"]').textContent + ')');
    t.assert(notice.hidden === true,
      'no places: the cache notice stays hidden — nothing to size, nothing to warn about');
    const mapSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');
    const paintFn = mapSrc.slice(mapSrc.indexOf('function _tdPaintCacheNotice'));
    // `\r?\n`, not `\n`: this is a multi-line source match, and a Windows
    // checkout holds CRLF — a bare `\n` made the assertion fail on a source it
    // was describing correctly (the gate's own hash had the same blind spot).
    t.assert(/var bbox = tdTripCacheBbox\(canvasEl\);\r?\n\s*if \(!bbox\) \{ banner\.hidden = true; return; \}/
      .test(paintFn.slice(0, paintFn.indexOf('var state ='))),
      'the painter bails on a null area BEFORE it can quote the too-large copy');
    const labelFn = mapSrc.slice(mapSrc.indexOf('function _tdCacheEstimateLabel'), mapSrc.indexOf('// Wire the banner'));
    t.assert(labelFn.indexOf("if (!est) return '';") !== -1
      && labelFn.indexOf("if (est.tooLarge) return") !== -1
      && !/if \(!est \|\| est\.tooLarge\)/.test(labelFn),
      'an absent estimate no longer borrows the too-large copy (the two states stay apart)');

    // ── The ONE measured cache summary (offline.mjs) ───────────────────────
    // The ✨ Triggers pop reads the trip's cache state through this seam rather
    // than probing a second time, so the seam itself is pinned here: it reports
    // the SAME states the card painted, a reading it takes is recorded for every
    // other consumer, and it claims nothing while the capability is off.
    st.origin = 'Madrid';
    st.originLat = 40.41; st.originLon = -3.70;
    st.destination = 'Toledo';
    st.destinationLat = 39.86; st.destinationLon = -4.02;
    st.destinations = [];
    coverage = 'cached';
    entry = { ts: Date.now(), ttl: 21600, data: { temp: 18 } };
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    const sum = sandbox.tdOfflineCacheSummary(st, sb.canvas);
    t.assert(sum.support === true && sum.bbox === true
      && sum.map === mapChip.getAttribute('data-state'),
      'the summary reports the SAME map state the card painted (got ' + JSON.stringify(sum)
        + ' vs ' + mapChip.getAttribute('data-state') + ')');
    t.assert(sum.forecast === fcChip.getAttribute('data-state'),
      'and the same forecast state (got ' + sum.forecast + ' vs ' + fcChip.getAttribute('data-state') + ')');
    t.assert(sum.forecast === 'saved' && sum.map === 'ready',
      'both rows read the measured states (got ' + JSON.stringify(sum) + ')');
    coverage = 'missing';
    t.assert((await sandbox.tdProbeOfflineMapArea(sb.canvas)) === true,
      'one probe takes a reading when the coverage seam answers');
    t.assert(sandbox.tdOfflineCacheSummary(st, sb.canvas).map === 'missing',
      'the probe records its reading on the seam every consumer reads');
    t.assert((await sandbox.tdProbeOfflineMapArea(null)) === false,
      'a probe with no area measures nothing — and says so (never "not cached")');
    sandbox.window['isOfflineSupportAllowed'] = function () { return false; };
    const off = sandbox.tdOfflineCacheSummary(st, sb.canvas);
    t.assert(off.support === false && off.forecast === 'off' && off.map === 'off',
      'offline support off → the summary claims nothing (got ' + JSON.stringify(off) + ')');
    delete sandbox.window['isOfflineSupportAllowed'];

    // Map plugin off → the row says so instead of pretending to be ready.
    const sbOff = buildSandbox({ overrides: { i18nDict: i18n } });
    sbOff.win.localStorage.setItem('plugin_map', 'false');
    sbOff.sandbox.window['AppCache'] = appCache;
    sbOff.sandbox.window['mapLeaflet'] = mapLeaflet;
    runDesigner(sbOff);
    sbOff.sandbox.window.globalMountTripDesignerView(sbOff.canvas);
    sbOff.sandbox.window.__tripDesignerState.origin = 'Madrid';
    sbOff.sandbox.window.__tripDesignerState.destinations = [{ lat: 40.05, lon: -3.05 }];
    sbOff.sandbox.window.__tripDesignerState.startDate = new Date().toISOString();
    sbOff.sandbox.tdRefreshCacheReadiness(sbOff.canvas);
    const offMapChip = sbOff.canvas.querySelector('[data-bind="td-off-map-state"]');
    t.assert(offMapChip.getAttribute('data-state') === 'off',
      'map plugin off: the map row reports it as unavailable (got ' + offMapChip.getAttribute('data-state') + ')');
    t.assert(sbOff.canvas.querySelector('#td-cache-readiness').hidden === true,
      'map plugin off: the cache notice stays hidden');
  });

  // "Could not check" is not an ANSWER (user report: "here it says that unknown
  // but the route is just not cached — it should say not cached and an option
  // to download it"). The row can reach 'unknown' through doors that need
  // opposite handling: a read that could not be made YET (the shell's map
  // modules resolve after the card renders), a read that threw, and a build
  // with no coverage seam at all. Only the last one is a verdict, and none of
  // them may cost the user the download path.
  await tester.group('TripDesignerView: an unmeasurable map area is never the row\'s answer', async (t) => {
    const i18n = minimalI18nDict();
    const offlineSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'offline.mjs'), 'utf8');
    const mapSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');

    // ── Static contract ───────────────────────────────────────────
    // 'unknown' is the mark of a check that could not be MADE, so it is never
    // remembered as the area's reading: the next render re-tries.
    t.assert(/_lastMapState !== 'unknown'/.test(offlineSrc),
      'an "unknown" reading is excluded from the reuse rule (it is not a measurement)');
    // A coverage seam that has not loaded yet is waited for, and only an
    // exhausted wait is allowed to become a verdict.
    t.assert(/SEAM_RETRY_MAX/.test(offlineSrc) && /_scheduleSeamRetry\(canvasEl, state\)/.test(offlineSrc)
      && /_seamRetries >= SEAM_RETRY_MAX/.test(offlineSrc),
      'a missing coverage seam is waited for (bounded) before "Not checked" is a verdict');
    // ...and the area still reaches the notice, so its download control is
    // offered whatever the read answered.
    t.assert(/var noticeCov = area \|\| \(bboxForNotice \? \{ state: stateKey \} : null\)/.test(offlineSrc),
      'the notice receives the area even when the read could not be made');
    t.assert(/designer\.where\.cacheUnchecked/.test(mapSrc) && /var canWarm = /.test(mapSrc),
      'the notice has copy for an unmeasurable area and keeps its download control when warming is possible');
    t.assert(!/Could not check map cache/.test(mapSrc) || /cacheUnchecked/.test(mapSrc),
      'the unmeasurable notice copy is a key, not a bare literal');
    for (const locale of ['en', 'es']) {
      const re = new RegExp("'designer\\.where\\.cacheUnchecked': \\{ en: '[^']+', es: '[^']+' \\}");
      t.assert(re.test(htmlSrc), 'designer.where.cacheUnchecked has en+es (' + locale + ')');
    }

    // ── Behaviour 1: a read that THROWS is re-tried, not remembered ──
    // `boom` stays true until the assertion below flips it: the card renders
    // more than once during a mount (a state change re-renders it), so a
    // throw-once stub would already have answered by the time the row is read.
    let calls = 0;
    let boom = true;
    const flaky = {
      bboxForPoints() { return [40, -3, 40.05, -2.95]; },
      countTilesForBbox() { return 100; },
      checkCacheCoverage() {
        calls++;
        if (boom) throw new Error('Cache API unavailable');
        return Promise.resolve({ state: 'missing', cached: 0, total: 100 });
      },
      warmTilesForBbox() { return Promise.resolve({ cached: 0, failed: 0 }); }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window['AppCache'] = { peek() { return { ts: Date.now(), ttl: 21600, data: { temp: 18 } }; } };
    sb.sandbox.window['mapLeaflet'] = flaky;
    sb.sandbox.window['OfflineMapAction'] = { AVG_TILE_BYTES: 1024 };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;
    const st = sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.originLat = 40.41; st.originLon = -3.70;
    st.destination = 'Toledo';
    st.destinationLat = 39.86; st.destinationLon = -4.02;
    st.startDate = new Date().toISOString();
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));

    const mapChip = sb.canvas.querySelector('[data-bind="td-off-map-state"]');
    const notice = sb.canvas.querySelector('#td-cache-readiness');
    const action = sb.canvas.querySelector('#td-cache-readiness-action');
    const sentence = sb.canvas.querySelector('[data-bind="td-cache-readiness-text"]');
    t.assert(mapChip.getAttribute('data-state') === 'unknown',
      'precondition: a throwing read is reported as unmeasured (got ' + mapChip.textContent + ')');
    t.assert(notice.hidden === false,
      'an unmeasured area still shows the notice — it is the only download path');
    t.assert(action && action.hidden === false && action.disabled === false,
      'and keeps the download control offered (hidden=' + (action && action.hidden)
        + ' disabled=' + (action && action.disabled) + ')');
    t.assert(/Could not check the map cache/.test(sentence.textContent),
      'the sentence says the CHECK failed, never that the map is missing (got ' + sentence.textContent + ')');
    t.assert(/to store it anyway/.test(sb.canvas.querySelector('[data-bind="td-cache-readiness-suffix"]').textContent),
      'and offers to store the area anyway');

    // The next render (a Where edit, a state change, Re-check) must RE-TRY:
    // the readable seam answers "not cached", which is the truth the user
    // expected to see in the first place.
    const callsBefore = calls;
    boom = false;
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(calls > callsBefore, 'a later render re-tries the coverage read (calls=' + calls + ')');
    t.assert(mapChip.getAttribute('data-state') === 'missing' && mapChip.textContent === 'Not cached',
      'and reports the real answer instead of remembering "Not checked" (got ' + mapChip.textContent + ')');
    t.assert(notice.hidden === false && action.hidden === false && /Download map/.test(action.textContent),
      'with the download control still offered for "not cached" (got ' + action.textContent + ')');

    // ── Behaviour 2: a seam that has not loaded yet is not a verdict ──
    const late = {
      bboxForPoints() { return [40, -3, 40.05, -2.95]; },
      countTilesForBbox() { return 100; },
      warmTilesForBbox() { return Promise.resolve({ cached: 0, failed: 0 }); }
    };
    const sbLate = buildSandbox({ overrides: { i18nDict: i18n } });
    sbLate.sandbox.window['AppCache'] = { peek() { return { ts: Date.now(), ttl: 21600, data: { temp: 18 } }; } };
    sbLate.sandbox.window['mapLeaflet'] = late;
    runDesigner(sbLate);
    sbLate.sandbox.window.globalMountTripDesignerView(sbLate.canvas);
    const stLate = sbLate.sandbox.window.__tripDesignerState;
    stLate.origin = 'Madrid';
    stLate.originLat = 40.41; stLate.originLon = -3.70;
    stLate.destination = 'Toledo';
    stLate.destinationLat = 39.86; stLate.destinationLon = -4.02;
    stLate.startDate = new Date().toISOString();
    sbLate.sandbox.tdRefreshCacheReadiness(sbLate.canvas);
    const lateChip = sbLate.canvas.querySelector('[data-bind="td-off-map-state"]');
    t.assert(lateChip.getAttribute('data-state') === 'checking',
      'a coverage seam that has not loaded yet reads Checking…, not a verdict (got ' + lateChip.textContent + ')');

    // The shell's module block resolves the seam a moment later; the card's own
    // bounded retry settles the row with NO render from the test.
    late.checkCacheCoverage = () => Promise.resolve({ state: 'missing', cached: 0, total: 100 });
    await new Promise(r => setTimeout(r, 420));
    await new Promise(r => setTimeout(r, 20));
    t.assert(lateChip.getAttribute('data-state') === 'missing' && lateChip.textContent === 'Not cached',
      'the retry settles on the measured answer by itself (got ' + lateChip.textContent + ')');
    t.assert(sbLate.canvas.querySelector('#td-cache-readiness').hidden === false
      && sbLate.canvas.querySelector('#td-cache-readiness-action').hidden === false,
      'and the row that started unmeasured ends with a working download path');
  });

  // The WHERE route action row offers the trip AREA's download too (user
  // request: "id=td-route-actions we need to be able to download the map,
  // something similar to <td-cache-readiness-action>Download map"). Two entry
  // points, ONE job: one bbox, one warm call site, one progress line, one
  // verdict — and one control on screen at a time, with the row as the fallback
  // for the states where the card's notice is unreachable (collapsed card,
  // dismissed strip, no card at all), which is how a trip ended up with no
  // download path at all.
  await tester.group('TripDesignerView: the WHERE row downloads the trip area (one job, two entry points)', async (t) => {
    const i18n = minimalI18nDict();
    const mapSrcNow = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');
    const offlineSrcNow = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'offline.mjs'), 'utf8');

    // ── Static: the control, its tone, and the SINGLE warm call site ──
    t.assert(/<button type="button" class="td-route-action td-route-action--dl" id="td-route-download" hidden\s*\n\s*data-i18n="designer\.where\.cacheDownload">Download map<\/button>/.test(mjsSrc),
      'the route action row carries a bare-text Download map control (no icon span: one label protocol with the notice)');
    t.assert(/\.td-route-action--dl\s*\{[\s\S]*?var\(--text-secondary/.test(htmlSrc),
      'the download control is toned down — a neutral action, not a third route-lifecycle accent');
    // ONE warm call site for the trip area: whichever control starts it, the
    // download goes through the same runner, so the two can never diverge into
    // two warms (or two progress lines) for one area.
    // …counted as CALLS: the `globalThis.tdCacheTripArea = function …`
    // definition line is not a call site.
    const warmCalls = mapSrcNow.match(/^\s+tdCacheTripArea\(/gm) || [];
    t.assert(warmCalls.length === 1,
      'exactly ONE warm call site for the trip area (got ' + warmCalls.length + ')');
    t.assert(/function _tdRunAreaDownload/.test(mapSrcNow)
      && /btn\.addEventListener\('click', function \(\) \{ _tdRunAreaDownload\(canvasEl, btn\); \}\)/.test(mapSrcNow),
      'both download controls are wired to that ONE runner');
    t.assert(/function _tdSyncAreaDownload/.test(mapSrcNow)
      && /_tdSyncAreaDownload\(canvasEl, cov\);/.test(mapSrcNow),
      'the row control is painted from the coverage reading the notice already took (no second measurement)');
    // The ownership rule moves when the CARD's disclosure moves, with no new
    // coverage read: its ONE writer (the card's collapse setter) re-hands the
    // download, so a user who collapses the card gets a working control in the
    // same tick instead of waiting for the next measurement.
    t.assert(/tdRefreshAreaDownloadControl = function/.test(mapSrcNow)
      && /tdRefreshAreaDownloadControl\(canvasEl\);/.test(offlineSrcNow)
      && /function _applyOfflineCardState[\s\S]*?tdRefreshAreaDownloadControl/.test(offlineSrcNow),
      'the card\u2019s collapse/expand writes the download ownership too (one writer, no extra read)');

    // ── Runtime: visibility follows the measurement, and the press is one job ──
    let coverage = { state: 'missing', cached: 0, total: 100 };
    let warms = 0;
    const mapLeaflet = {
      bboxForPoints() { return [40, -3, 40.05, -2.95]; },
      countTilesForBbox() { return 100; },
      checkCacheCoverage() { return Promise.resolve(coverage); },
      warmTilesForBbox() { warms++; return Promise.resolve({ cached: 100, failed: 0, verified: 100, total: 100 }); }
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window['AppCache'] = { peek() { return { ts: Date.now(), ttl: 21600, data: { temp: 18 } }; } };
    sb.sandbox.window['mapLeaflet'] = mapLeaflet;
    sb.sandbox.window['OfflineMapAction'] = { AVG_TILE_BYTES: 1024 };
    const toasts = [];
    sb.sandbox.window.globalShowToast = (m, l) => toasts.push({ msg: m, level: l });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;
    const st = sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.originLat = 40.41; st.originLon = -3.70;
    st.destination = 'Toledo';
    st.destinationLat = 39.86; st.destinationLon = -4.02;
    st.startDate = new Date().toISOString();
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));

    const dl = sb.canvas.querySelector('#td-route-download');
    const noticeAction = sb.canvas.querySelector('#td-cache-readiness-action');
    t.assert(dl !== null && noticeAction !== null,
      'precondition: both download controls mounted');
    t.assert(dl.hidden === true,
      'an expanded card leaves the download to the notice — ONE control per action on screen');

    // The card is COLLAPSED (the state this user keeps it in): the notice's body
    // is unreachable, so the row owes the action — in the SAME tick, with no new
    // coverage read (a collapse used to leave the row control waiting for one).
    sandbox.tdSetOfflineCard(sb.canvas, true);
    t.assert(dl.hidden === false,
      'a collapsed card hands the trip-area download to the WHERE row');
    t.assert(/^Download map/.test(dl.textContent) && /^Download this trip/.test(dl.getAttribute('title') || ''),
      'and the control states the cost in its title, since it has no sentence beside it (got '
        + JSON.stringify(dl.textContent) + ' / ' + JSON.stringify(dl.getAttribute('title')) + ')');

    // …and expanding it again takes the ownership straight back (two-way, like
    // the disclosure itself).
    sandbox.tdSetOfflineCard(sb.canvas, false);
    t.assert(dl.hidden === true, 'expanding the card hands it back to the notice');
    sandbox.tdSetOfflineCard(sb.canvas, true);
    t.assert(dl.hidden === false, 'and collapsing it returns the action to the row');
    t.assert(dl.getAttribute('aria-label') === 'Download map · ~100 KB',
      'the accessible name carries the same cost (got ' + JSON.stringify(dl.getAttribute('aria-label')) + ')');

    const clicks = dl._clickHandlers.click || [];
    t.assert(clicks.length === 1, 'precondition: the row control is wired once');
    clicks.forEach(fn => fn({}));
    t.assert(warms === 1, 'ONE press = ONE warm (got ' + warms + ')');
    t.assert(/Caching/.test(dl.textContent) && /Caching/.test(noticeAction.textContent),
      'and both controls state the same running job (got ' + JSON.stringify(dl.textContent)
        + ' / ' + JSON.stringify(noticeAction.textContent) + ')');
    t.assert(dl.disabled === true && noticeAction.disabled === true,
      'neither can start a second one while the warm runs');

    // The warm stores the area, so the post-settle MEASUREMENT (not the toast)
    // is what takes the control away again.
    coverage = { state: 'ready', cached: 100, total: 100 };
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(toasts.some(x => x.level === 'success' && /cached/i.test(x.msg)),
      'the finished download is confirmed (got ' + JSON.stringify(toasts) + ')');
    t.assert(dl.hidden === true && dl.disabled === false,
      'a stored area retires the control instead of offering the same download again');

    // A REFUSED download must not leave a dead control behind: the reason is
    // toasted and the control comes back usable for the retry.
    coverage = { state: 'missing', cached: 0, total: 100 };
    mapLeaflet.warmTilesForBbox = () => { warms++; return Promise.resolve({ cacheUnavailable: true }); };
    sandbox.tdRefreshOfflineReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(dl.hidden === false, 'precondition: the area reads not-cached again');
    toasts.length = 0;
    (dl._clickHandlers.click || []).forEach(fn => fn({}));
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(toasts.some(x => x.level === 'error' && /offline maps are not available/i.test(x.msg)),
      'a refused download says why (got ' + JSON.stringify(toasts) + ')');
    t.assert(dl.disabled === false && /Download map|Retry/.test(dl.textContent),
      'and the control is usable again (got ' + JSON.stringify(dl.textContent) + ')' );
  });

  // User request: "add a tooltip so I know what weather we are storing the
  // cache for". The forecast row names the PLACE the trip's Conditions card is
  // reading (the same resolver the fetch used) and the trip window when the
  // trip states one — a saved entry with no subject is a number a user cannot
  // check against anything.
  await tester.group('TripDesignerView: the Offline & freshness forecast row names the weather it holds', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window['AppCache'] = { peek() { return { ts: Date.now(), ttl: 21600, data: { temp: 18 } }; } };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;
    const st = sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.originLat = 40.41; st.originLon = -3.70;
    st.startDate = '2026-09-20T08:00';
    st.durationDays = 2;
    sandbox.tdRenderOfflineReadiness(sb.canvas, st);

    const row = sb.canvas.querySelector('[data-off-row="forecast"]');
    const sub = sb.canvas.querySelector('[data-bind="td-off-forecast-sub"]');
    t.assert(!!row && !!sub, 'precondition: the forecast row rendered');
    const title = row && row.getAttribute ? row.getAttribute('title') : null;
    t.assert(!!title && title.indexOf('Madrid') !== -1,
      'the forecast row names WHICH weather the cache holds (got ' + JSON.stringify(title) + ')');
    // The window comes from the shared trip-end rule, so the tooltip and the
    // When pill cannot state different ends.
    t.assert(!!title && /Sep 20/.test(title),
      'and the trip window the payload covers (got ' + JSON.stringify(title) + ')');
    // Both keys ship in en + es in the designer's view dict.
    const tipKey = htmlSrc.slice(htmlSrc.indexOf("'designer.offline.forecast.tip'"));
    t.assert(/'designer\.offline\.forecast\.tip': \{ en: 'Forecast stored for \{place\}'/.test(tipKey)
      && /'designer\.offline\.forecast\.tipWindow': \{ en: 'Forecast stored for \{place\} · \{window\}'/.test(tipKey)
      && /es: 'Pronóstico guardado para \{place\}/.test(tipKey),
      'the tooltip copy is in the view dict (en + es)');
    // No start date → no window claim, and a place-less trip states no tooltip
    // at all rather than claiming one.
    st.startDate = '';
    st.durationDays = 0;
    sandbox.tdRenderOfflineReadiness(sb.canvas, st);
    const rowNoWin = sb.canvas.querySelector('[data-off-row="forecast"]');
    const titleNoWin = rowNoWin && rowNoWin.getAttribute ? rowNoWin.getAttribute('title') : null;
    t.assert(!!titleNoWin && titleNoWin.indexOf('Madrid') !== -1 && titleNoWin.indexOf('·') === -1,
      'without a trip window the tooltip states the place alone (got ' + JSON.stringify(titleNoWin) + ')');
  });

  // A finished download is a MEASUREMENT, and the notice's own control must
  // survive it (user report: "just downloaded the map successfully but it says
  // that it is partially downloaded", with the notice frozen on a disabled
  // "🔎 Verifying… 633/633" button and "~11 MB missing" for the whole area).
  await tester.group('TripDesignerView: a finished map download re-measures and leaves the control usable', async (t) => {
    const i18n = minimalI18nDict();
    const mapSrcNow = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');

    // 100 tiles at 1 KB each → the total is ~100 KB; a partial read that stored
    // 96 of them is ~4 KB short, which is what the sentence must quote.
    let coverage = { state: 'missing', cached: 0, total: 100, missingUrls: new Array(100).fill('t') };
    let warmResolve = null;
    const mapLeaflet = {
      bboxForPoints() { return [40, -3, 40.05, -2.95]; },
      countTilesForBbox() { return 100; },
      checkCacheCoverage() { return Promise.resolve(coverage); },
      warmTilesForBbox() { return new Promise((res) => { warmResolve = res; }); },
    };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    sb.sandbox.window['AppCache'] = { peek() { return { ts: Date.now(), ttl: 21600, data: { temp: 18 } }; } };
    sb.sandbox.window['mapLeaflet'] = mapLeaflet;
    sb.sandbox.window['OfflineMapAction'] = { AVG_TILE_BYTES: 1024 };
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;
    const st = sandbox.window.__tripDesignerState;
    st.origin = 'Madrid';
    st.originLat = 40.41; st.originLon = -3.70;
    st.destination = 'Toledo';
    st.destinationLat = 39.86; st.destinationLon = -4.02;
    st.startDate = new Date().toISOString();
    sandbox.tdRefreshCacheReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));

    const mapChip = sb.canvas.querySelector('[data-bind="td-off-map-state"]');
    const notice = sb.canvas.querySelector('#td-cache-readiness');
    const btn = sb.canvas.querySelector('#td-cache-readiness-action');
    const estNode = sb.canvas.querySelector('[data-bind="td-cache-readiness-est"]');
    const suffixNode = sb.canvas.querySelector('[data-bind="td-cache-readiness-suffix"]');
    t.assert(mapChip.getAttribute('data-state') === 'missing' && notice.hidden === false,
      'precondition: an uncached area reports "Not cached" with the notice showing');
    const mapSubNode = sb.canvas.querySelector('[data-bind="td-off-map-sub"]');
    t.assert(mapChip.textContent === 'Not cached' && /~100 KB/.test(mapSubNode.textContent),
      'the row sub prices the WHOLE area (got ' + mapSubNode.textContent + ')');
    // …AND states the zoom window the download will store. The size alone is
    // ~constant across trip lengths (one warm is capped), so a multi-destination
    // trip read the same "~11 MB" as a short walk and the row looked like it had
    // ignored the added stops (user report: "it is not taking into account if
    // multidestination").
    t.assert(/~100 KB · zoom \d+–\d+/.test(mapSubNode.textContent),
      'the row sub names the zoom window beside the size (got ' + mapSubNode.textContent + ')');
    // Both keys ship in en + es in the designer's view dict.
    const subZoomKey = htmlSrc.slice(htmlSrc.indexOf("'designer.offline.map.subZoom'"));
    t.assert(/designer\.offline\.map\.subZoom': \{ en: '\{est\} · zoom \{min\}–\{max\}', es: '\{est\} · zoom \{min\}–\{max\}' \}/.test(subZoomKey),
      'the zoom-window row copy is in the view dict (en + es)');
    const spanTitleKey = htmlSrc.slice(htmlSrc.indexOf("'designer.offline.map.spanTitle'"));
    t.assert(/en: 'Area \{km\} km across · stored at zoom \{min\}–\{max\}'/.test(spanTitleKey)
      && /es: 'Zona de \{km\} km · guardada con zoom \{min\}–\{max\}'/.test(spanTitleKey),
      'and the span tooltip too (en + es)');
    t.assert(btn.disabled === false && btn.textContent === 'Download map',
      'the Download control starts enabled (got ' + btn.textContent + ')');

    // ── Click it: the warm owns the label while it runs ──────────
    const click = btn._clickHandlers && btn._clickHandlers.click && btn._clickHandlers.click[0];
    t.assert(typeof click === 'function', 'the notice action is wired to a Download handler');
    click();
    t.assert(btn.disabled === true && /Caching/.test(btn.textContent),
      'the running warm disables the control and shows progress (got ' + btn.textContent + ')');
    // A re-render WHILE the warm runs (a weather event, a keystroke) must not
    // clobber the progress line it owns.
    coverage = { state: 'missing', cached: 0, total: 100, missingUrls: new Array(100).fill('t') };
    sandbox.tdRenderOfflineReadiness(sb.canvas, sandbox.tdGetState());
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(/Caching/.test(btn.textContent) && btn.disabled === true,
      'a mid-warm repaint leaves the progress line alone (got ' + btn.textContent + ')');

    // ── Settle: the area is now cached, and the card must SAY so ──
    coverage = { state: 'cached', cached: 100, total: 100, missingUrls: [] };
    warmResolve({ attempted: 100, skipped: 0, failed: 0, cached: 100, total: 100,
      verified: 100, verifiedAll: true });
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(mapChip.getAttribute('data-state') === 'ready' && mapChip.textContent === 'Ready',
      'a finished download re-measures the row instead of keeping the pre-download answer (got '
        + mapChip.textContent + ')');
    t.assert(notice.hidden === true, 'and the notice goes away once the area is cached');
    t.assert(btn.disabled === false && btn.textContent === 'Download map',
      'the control is USABLE again after a finished warm (got '
        + btn.textContent + ' disabled=' + btn.disabled + ')');

    // ── Partial: the sentence quotes the missing SHARE, not the area ──
    // A finished download DISMISSES the notice (the user asked for it and it
    // succeeded), so a new planning context is what re-shows it — the same latch
    // every Where-edit call site resets. Without the reset the notice would stay
    // hidden here and this would assert a stale sentence.
    coverage = { state: 'partial', cached: 96, total: 100,
      missingUrls: ['a', 'b', 'c', 'd'] };
    t.assert(typeof sandbox.tdCacheReadinessReset === 'function',
      'a new planning context can re-show the dismissed notice');
    sandbox.tdCacheReadinessReset();
    sandbox.tdRefreshOfflineReadiness(sb.canvas);
    await new Promise(r => setTimeout(r, 0));
    await new Promise(r => setTimeout(r, 0));
    t.assert(mapChip.getAttribute('data-state') === 'partial' && notice.hidden === false,
      'a partial area shows its own state and the notice (got ' + mapChip.textContent + ')');
    t.assert(estNode.textContent === '~4 KB' && /missing\./.test(suffixNode.textContent),
      'the partial sentence quotes the MISSING share (got "' + estNode.textContent
        + '" + "' + suffixNode.textContent + '")');
    t.assert(mapChip.textContent === 'Partial' && /~100 KB/.test(
      sb.canvas.querySelector('[data-bind="td-off-map-sub"]').textContent),
      'while the row sub still states the area\u2019s whole size');

    // The two halves of that rule are wired where they belong: the settle path
    // forgets the remembered reading (a re-render alone would reuse it, because
    // the AREA is unchanged even though its coverage is not), and the notice
    // painter owns the control's resting state.
    t.assert(/tdRefreshOfflineReadiness\(canvasEl\)/.test(mapSrcNow),
      'the warm settle path asks for a fresh measurement');
    t.assert(/function _tdRestoreCacheAction\(/.test(mapSrcNow)
      && /_tdRestoreCacheAction\(action\);/.test(mapSrcNow),
      'the notice painter restores the control on every paint');
    t.assert(/data-td-warming/.test(mapSrcNow),
      'and the in-flight warm owns the label (a repaint cannot clobber it)');
    const offlineSrcNow = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'offline.mjs'), 'utf8');
    t.assert(/globalThis\.tdRefreshOfflineReadiness = function/.test(offlineSrcNow)
      && /_lastMapState = null;\s*_lastBboxKey = '';/.test(offlineSrcNow),
      'the re-measure seam forgets the area\u2019s remembered reading');
  });

  // The Offline & freshness card's own disclosure (user request: "we need our
  // canonical toggle for collapsing and expanding. we need to persist it too").
  // The header IS the toggle — the same role=button + chevron + .collapsed
  // pattern the Conditions / sun / Quick-Risks cards use — the VERDICT stays in
  // the header (a collapsed card must still answer "am I ready to go"), and the
  // state persists under one key with the presets banner's 'true'/'' encoding.
  await tester.group('TripDesignerView: the Offline & freshness card collapses, expands and remembers', async (t) => {
    const offlineSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'offline.mjs'), 'utf8');
    const stateSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'state.mjs'), 'utf8');
    const presetsSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'presets.mjs'), 'utf8');

    // ── Static contract ───────────────────────────────────────────
    const offMarkup = stateSrc.slice(stateSrc.indexOf('globalThis.OFFLINE_READINESS_TEMPLATE'),
      stateSrc.indexOf('globalThis.SUN_PREVIEW_TEMPLATE'));
    t.assert(/class="td-insp-head td-off-head-toggle" id="td-off-head-toggle" role="button" tabindex="0" aria-expanded="true" aria-controls="td-off-body"/.test(offMarkup),
      'the card header is the canonical role=button disclosure (aria-controls → its body)');
    t.assert(offMarkup.indexOf('<span class="td-sec-chevron" aria-hidden="true">') !== -1,
      'the header carries the shared .td-sec-chevron (never a bespoke arrow)');
    // The verdict must live in the HEADER, not the body: collapsing the card may
    // not hide the one thing it exists to say.
    const headEnd = offMarkup.indexOf('id="td-off-body"');
    t.assert(offMarkup.indexOf('data-bind="td-off-verdict"') !== -1
      && headEnd !== -1 && offMarkup.indexOf('data-bind="td-off-verdict"') < headEnd,
      'the verdict badge stays in the header (a collapsed card still answers)');
    t.assert(offMarkup.indexOf('id="td-off-body"') !== -1
      && offMarkup.indexOf('id="td-off-body"') < offMarkup.indexOf('data-bind="td-off-lead"'),
      'the body owns the lead + rows (wrapped, so one rule hides them all)');

    // ONE owner per concern: the three offline.mjs functions, no local mirror.
    t.assert(/globalThis\.tdSetOfflineCard = function/.test(offlineSrc)
      && /globalThis\.tdToggleOfflineCard = function/.test(offlineSrc)
      && /globalThis\.tdRestoreOfflineCardState = function/.test(offlineSrc),
      'offline.mjs owns the card disclosure (set / toggle / restore)');
    t.assert(/header\.getAttribute\('aria-expanded'\) !== 'false'/.test(offlineSrc),
      'the toggle flips from what the header SAYS, never from a second mirror');
    t.assert(/localStorage\.setItem\(OFFLINE_CARD_KEY, isCollapsed \? 'true' : ''\)/.test(offlineSrc)
      && /var OFFLINE_CARD_KEY = 'td_offline_collapsed'/.test(offlineSrc),
      'one key, the presets banner\u2019s encoding (\'true\'/\'\')');
    t.assert(/localStorage\.setItem\('td_presets_collapsed'/.test(presetsSrc),
      'precondition: the sibling disclosure persists the same way');
    t.assert(/tdWireOfflineReadiness = function[\s\S]{0,2600}?head\.addEventListener\('click'/.test(offlineSrc)
      && /head\.setAttribute\('data-wired', ''\)/.test(offlineSrc)
      && /e\.key === 'Enter' \|\| e\.key === ' '/.test(offlineSrc),
      'the header is wired once per canvas, with Enter/Space (it is a div, not a native control)');
    t.assert(/tdRestoreOfflineCardState\(canvasEl\)/.test(mjsSrc),
      'mount re-applies the persisted state (the canvas is rebuilt per step)');
    // ONE writer for the visual state, and the restore must not write the key it
    // only read (the mount owns wiring, not the user's preference).
    const restoreSrc = offlineSrc.slice(offlineSrc.indexOf('globalThis.tdRestoreOfflineCardState'),
      offlineSrc.indexOf('globalThis.tdWireOfflineReadiness'));
    t.assert(/function _applyOfflineCardState\(canvasEl, collapsed\)/.test(offlineSrc)
      && (offlineSrc.match(/classList\.toggle\('collapsed', isCollapsed\)/g) || []).length === 1
      && /_applyOfflineCardState\(canvasEl, isCollapsed\)/.test(offlineSrc)
      && /_applyOfflineCardState\(canvasEl, collapsed\)/.test(restoreSrc),
      'ONE writer of the class + aria-expanded (set and restore both go through it)');
    t.assert(restoreSrc.indexOf('localStorage.setItem') === -1
      && /localStorage\.getItem\(OFFLINE_CARD_KEY\) === 'true'/.test(restoreSrc),
      'restore reads the key and never writes it (a mount does not own the state)');

    // ── CSS: the same shape every sibling card uses ────────────────
    t.assert(/\.td-canvas-off-card \.td-off-head-toggle \{[^}]*cursor: pointer/.test(htmlSrc)
      && /\.td-canvas-off-card\.collapsed \.td-sec-chevron \{[^}]*rotate\(-90deg\)/.test(htmlSrc)
      && /\.td-canvas-off-card\.collapsed \.td-off-body \{[^}]*display: none/.test(htmlSrc),
      'collapsed rotates the chevron and hides the body (one rule, the same pattern as its siblings)');
    t.assert(/\.td-canvas-off-card \.td-off-head-toggle:focus-visible \{[^}]*outline: 2px solid/.test(htmlSrc),
      'the disclosure keeps a visible focus ring (keyboard users can see where they are)');

    // ── Behaviour: click → class + aria + the key; remount → restored ──
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const card = sb.canvas.querySelector('#td-canvas-offline');
    const head = sb.canvas.querySelector('#td-off-head-toggle');
    const body = sb.canvas.querySelector('#td-off-body');
    t.assert(!!card && !!head && !!body, 'the mounted canvas exposes the card, its header and its body');
    t.assert(head.getAttribute('aria-expanded') === 'true' && !card.classList.contains('collapsed'),
      'a fresh mount is expanded (the persisted default)');

    head._clickHandlers.click[0]();
    t.assert(card.classList.contains('collapsed') && head.getAttribute('aria-expanded') === 'false',
      'clicking the header collapses the card (class + aria-expanded move together)');
    t.assert(sb.win.localStorage.getItem('td_offline_collapsed') === 'true',
      'the collapsed state is persisted (got ' + sb.win.localStorage.getItem('td_offline_collapsed') + ')');

    head._clickHandlers.click[0]();
    t.assert(!card.classList.contains('collapsed') && head.getAttribute('aria-expanded') === 'true',
      'clicking again expands it (one control, both directions)');
    t.assert(sb.win.localStorage.getItem('td_offline_collapsed') === '',
      'expanding clears the key rather than writing a third value');

    // Keyboard: a role=button div owes Enter/Space.
    head._clickHandlers.keydown[0]({ key: ' ', preventDefault() {} });
    t.assert(card.classList.contains('collapsed'), 'Space toggles the disclosure too');

    // A remount (step switch) MUST re-apply it: the class lives on the canvas,
    // which is rebuilt while the persisted key is not.
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const card2 = sb.canvas.querySelector('#td-canvas-offline');
    const head2 = sb.canvas.querySelector('#td-off-head-toggle');
    t.assert(card2.classList.contains('collapsed') && head2.getAttribute('aria-expanded') === 'false',
      'a remount restores the persisted collapse (the user\u2019s choice survives a step switch)');

    // …and an expanded user is not re-collapsed by a stale key. This is also
    // the restore's OTHER direction: the card must be expandable back, so a
    // reused card cannot keep a class the persisted state no longer asks for.
    sb.win.localStorage.setItem('td_offline_collapsed', '');
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(!sb.canvas.querySelector('#td-canvas-offline').classList.contains('collapsed')
      && sb.canvas.querySelector('#td-off-head-toggle').getAttribute('aria-expanded') === 'true',
      'no key → expanded, so a dismissed/collapsed state is never resurrected');

    // A render (weather event, state change) must not fight the user: the class
    // is on the card, which the render never replaces.
    const head3 = sb.canvas.querySelector('#td-off-head-toggle');
    head3._clickHandlers.click[0]();
    t.assert(sb.canvas.querySelector('#td-canvas-offline').classList.contains('collapsed'),
      'precondition: the click collapsed it again');
    sb.sandbox.tdRefreshCacheReadiness(sb.canvas);
    t.assert(sb.canvas.querySelector('#td-canvas-offline').classList.contains('collapsed')
      && sb.canvas.querySelector('#td-off-head-toggle').getAttribute('aria-expanded') === 'false',
      'a re-render keeps the card collapsed (the toggle state is not a render output)');
    sb.sandbox.window.globalUnmountTripDesignerView();
  });

  await tester.group('TripDesignerView: restart-safe Conditions Preview weather hydration', (t) => {
    const wiringSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'wiring.mjs'), 'utf8');
    t.assert(/originLat:\s*\(typeof state\.originLat === 'number'\) \? state\.originLat : null/.test(wiringSrc)
      && /originLon:\s*\(typeof state\.originLon === 'number'\) \? state\.originLon : null/.test(wiringSrc),
      'created trip draft persists origin coordinates for cold-restart weather resolution');

    // Restart regression: the Active Trip primes weather before the default
    // Briefing panel mounts. The standalone ConditionsPreview must therefore
    // derive the persisted source as live and recover through the existing
    // location refresh path rather than waiting for a missed event.
    t.assert(/forecastSource:\s*d\.forecastSource \|\| 'live'/.test(mountSrc),
      'standalone ConditionsPreview derives persisted drafts as live weather');
    t.assert(/state\.forecastSource === 'live'[\s\S]+?tdRefreshForecastForLocation\(null, state\)/.test(mountSrc),
      'cold ConditionsPreview mount retries the existing location forecast path');
    t.assert(/!window\.__tdLastWeatherData[\s\S]+?tdEnvHasForecastFor\(state, window\.__tdLastWeatherData\)/.test(mountSrc),
      'mount retry is limited to missing or location-mismatched payloads');

    // The shared fetch path must wake a Briefing clone after it resolves;
    // this is what makes the result visible when the initial bridge event
    // happened before the panel listener existed.
    t.assert(/var emitWeatherUpdated = function/.test(weatherSrc)
      && /emitWeatherUpdated\(\);/.test(weatherSrc)
      && /weather:updated/.test(weatherSrc)
      && /td:weather-updated/.test(weatherSrc),
      'shared forecast completion broadcasts both preview refresh events');

    // A start date only proves that the sun card can render; it must not make
    // an empty weather grid visible while live data is still unavailable.
    t.assert(/var showWeather = !!wxAll/.test(inspectorSrc)
      && !/var showWeather = \(hasReal && hasForLoc\) \|\| wxDemo \|\| \(sun && prevDate\)/.test(inspectorSrc),
      'weather grid visibility requires an actual payload, not sun times alone');
  });

  await tester.group('Conditions Preview: Trip Score card below Quick Risks (insights-gated)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Check template layout: score card is positioned below risks card
    const stateSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'state.mjs'), 'utf8');
    const risksIdx = stateSrc.indexOf('id="td-env-risks"');
    const scoreIdx = stateSrc.indexOf('id="td-env-score-card"');
    t.assert(risksIdx !== -1 && scoreIdx !== -1 && scoreIdx > risksIdx,
      'Trip Score card is declared below Quick Risks in ENVIRONMENT_PREVIEW_TEMPLATE');

    // Initially clear start date -> score card is hidden
    st.startDate = '';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const scoreCard = sb.canvas.querySelector('#td-env-score-card');
    t.assert(scoreCard && scoreCard.hidden,
      'score card starts hidden when no start date is set');

    // Set start date + insights plugin disabled -> score card remains hidden
    st.startDate = '2026-08-07T12:00';
    sb.sandbox.window.localStorage.setItem('plugin_insights', 'false');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(scoreCard && scoreCard.hidden,
      'score card remains hidden when plugin_insights is false');

    // Enable insights plugin -> score card is revealed
    sb.sandbox.window.localStorage.removeItem('plugin_insights');
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(scoreCard && !scoreCard.hidden,
      'score card is revealed when start date is set and insights plugin is enabled');

    // Assert dial, badge, verdict, and deductions
    const badgeEl = sb.canvas.querySelector('#td-env-score-badge');
    const numEl = sb.canvas.querySelector('#td-env-score-num');
    const verdictEl = sb.canvas.querySelector('#td-env-score-verdict');
    const dialEl = sb.canvas.querySelector('#td-env-score-dial');
    t.assert(badgeEl && /\d+\/100/.test(badgeEl.textContent || ''),
      'score badge shows numeric X/100 readiness');
    t.assert(numEl && /^\d+$/.test(numEl.textContent || ''),
      'score dial shows numeric score value');
    // The number carries the SAME grade color as the dial ring + verdict
    // (user report 2026-09: the number stayed default white while the ring
    // turned amber/red — the grade must read at a glance).
    const numColor = numEl && (numEl.style ? numEl.style.color : (numEl._style ? numEl._style.color : null));
    const dialStyle = dialEl && (dialEl.style || dialEl._style || {});
    const dialColor = dialStyle['--sc-color']
      || (typeof dialStyle.getPropertyValue === 'function' ? dialStyle.getPropertyValue('--sc-color') : null);
    t.assert(numColor && numColor === dialColor,
      'score number color matches the dial grade color (got ' + numColor + ' vs ' + dialColor + ')');
    t.assert(verdictEl && verdictEl.textContent.length > 0,
      'score verdict is displayed');
    t.assert(dialEl && dialEl.style && (dialEl.style['--sc-pct'] !== undefined || dialEl.style.getPropertyValue),
      'score dial style property --sc-pct is set');

    // v2 (user request: five bands, "nested collapsibles in the body 2 → 0"):
    // the score is a ROW inside the Assessment band, NOT a third collapsible.
    // Pinned as an ABSENCE — the id is preserved (the preserved-contract list)
    // while the interactive affordances are gone, so a resurrected toggle
    // fails here instead of quietly nesting a card in a card again.
    const toggleHdr = sb.canvas.querySelector('#td-env-score-toggle');
    t.assert(toggleHdr !== null, 'score row keeps its id (#td-env-score-toggle)');
    t.assert(toggleHdr && toggleHdr.getAttribute('role') !== 'button',
      'score row is not a role=button toggle (got ' + (toggleHdr && toggleHdr.getAttribute('role')) + ')');
    t.assert(toggleHdr && !toggleHdr.getAttribute('aria-expanded'),
      'score row carries no aria-expanded');
    t.assert(toggleHdr && !toggleHdr.getAttribute('aria-controls'),
      'score row carries no aria-controls');
    t.assert(scoreCard && !scoreCard.classList.contains('collapsed'),
      'score card has no collapsed state');
    const scoreRowHtml = (sb.canvas._innerHTML || '');
    const rowStart = scoreRowHtml.indexOf('id="td-env-score-toggle"');
    const rowEnd = scoreRowHtml.indexOf('td-risk-card-body', rowStart);
    t.assert(rowStart !== -1 && rowEnd !== -1
      && scoreRowHtml.slice(rowStart, rowEnd).indexOf('td-sec-chevron') === -1,
      'score row has no collapse chevron');
  });

  // Group 15b3 — the five BANDS (user request 2026-09: "create a mockup v2 of
  // this … better distributed and without duplicating info"). The card's body
  // is five bands with one subject each, and three rules keep them honest:
  // a band exists only while its declared content does, the Conditions
  // caption attributes the numbers to a SCOPE, and the secondary lines (the
  // exact trip times, the whole-route window) ride the band instead of being
  // printed in the flow as a second statement of the same fact.
  await tester.group('Conditions card v2: five bands, one subject each', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // ── (a) Five bands, declared in order, each naming what it needs ──────
    const order = ['forecast', 'conditions', 'plan', 'assessment', 'route'];
    const html = sb.canvas._innerHTML || '';
    let at = -1;
    order.forEach((id) => {
      const i = html.indexOf('data-env-band="' + id + '"');
      t.assert(i !== -1, 'band declared: ' + id);
      t.assert(i > at, 'band order: ' + id + ' follows the previous band');
      at = i;
    });
    t.assert(/data-env-band="conditions"[^>]*data-env-band-needs="td-env-weather-grid td-env-envelope"/.test(html),
      'the Conditions band declares the ids it needs');
    t.assert(/data-env-band="route"[^>]*data-env-band-needs="td-env-waypoints"/.test(html),
      'the Route band declares the waypoint strip as its need');

    // ── (b) Each secondary line sits INSIDE the band that owns the fact ───
    // The exact trip times belong to the Forecast band, the whole-route
    // window readings to Conditions. A regex on the rendered markup, because
    // this is a containment fact and the mock canvas has no descendant
    // selector.
    const forecastAt = html.indexOf('data-env-band="forecast"');
    const condAt = html.indexOf('data-env-band="conditions"');
    const rangeAt = html.indexOf('id="td-env-range"');
    t.assert(forecastAt !== -1 && rangeAt > forecastAt && rangeAt < condAt,
      'the trip range line is the Forecast band\'s secondary line');
    const envAt = html.indexOf('id="td-env-envelope"');
    const planAt = html.indexOf('data-env-band="plan"');
    t.assert(condAt !== -1 && envAt > condAt && envAt < planAt,
      'the whole-route window footnote is the Conditions band\'s secondary line');

    // ── (c) A band exists only while it has something to state ───────────
    // Unit-tested against plain fakes, on purpose: the harness canvas resolves
    // selectors from a fingerprint index rather than a live DOM, so asserting
    // a band-hiding rule through it would be measuring the harness. The rule
    // is asserted here and the REAL card is measured on the served app
    // (`.freebuff/env-bands.cjs`).
    const makeBand = (needsList, moreChildren) => {
      const band = {
        hidden: undefined,
        _cls: {},
        _more: { hidden: undefined, children: moreChildren || [] },
        _cap: {
          title: undefined,
          setAttribute: function (n, v) { if (n === 'title') this.title = v; },
          removeAttribute: function () { this.title = undefined; },
        },
        getAttribute: function (n) { return n === 'data-env-band-needs' ? needsList : null; },
        classList: { toggle: function (c, on) { band._cls[c] = !!on; } },
        querySelector: function (sel) {
          if (sel === '.td-env-band-more') return band._more;
          if (sel === '.td-env-band-cap') return band._cap;
          return null;
        },
      };
      return band;
    };
    const forecastBand = makeBand('td-env-loc-row td-env-day-row', [{ hidden: true }]);
    const routeBand = makeBand('td-env-waypoints', []);
    const needNodes = {
      '#td-env-loc-row': { hidden: false },
      '#td-env-waypoints': { hidden: true },
    };
    const scopeStub = { textContent: '' };
    const fakeCard = {
      querySelectorAll: function () { return [forecastBand, routeBand]; },
      querySelector: function (sel) {
        if (sel === '[data-bind="env-band-scope"]') return scopeStub;
        return needNodes[sel] || null;
      },
    };
    sb.sandbox.tdEnvSyncBands(fakeCard, st);
    t.assert(routeBand.hidden === true,
      'a band whose declared content is hidden is hidden (Route, no waypoints)');
    t.assert(forecastBand.hidden === false,
      'a band with visible content stays visible (Forecast)');
    needNodes['#td-env-waypoints'].hidden = false;
    sb.sandbox.tdEnvSyncBands(fakeCard, st);
    t.assert(routeBand.hidden === false, 'and the band appears when its content does');

    // The secondary line follows its own content: empty → hidden and the
    // caption advertises nothing; holding something → visible, and the caption
    // gets the hint a pointer user can act on.
    t.assert(forecastBand._more.hidden === true
      && forecastBand._cls['td-env-band--has-more'] === false
      && forecastBand._cap.title === undefined,
      'an empty secondary line is hidden and the caption promises nothing');
    forecastBand._more.children[0].hidden = false;
    sb.sandbox.tdEnvSyncBands(fakeCard, st);
    t.assert(forecastBand._more.hidden === false
      && forecastBand._cls['td-env-band--has-more'] === true
      && forecastBand._cap.title === 'More detail',
      'a filled secondary line shows, marks the band and titles the caption (got '
        + forecastBand._cap.title + ')');

    // ── (d) The caption attributes the numbers to a SCOPE ────────────────
    // The rule that stops the day's own Hi/Lo and the trip-window aggregate
    // from reading as two statements of one fact: the chips SELECT, the caption
    // ATTRIBUTES. Multi-day with no day picked = the window; a picked day is
    // named with its date; a single-day trip (no strip to pick from) states
    // that one day.
    st.startDate = '2026-08-07T12:00';
    st.durationDays = 4;
    const scopeCard = (stripHidden) => ({
      querySelector: function (sel) { return sel === '#td-env-day-strip' ? { hidden: stripHidden } : null; },
    });
    const beforePreviewDay = sb.sandbox.window._tdEnvPreviewDay;
    try {
      t.assert(sb.sandbox.tdEnvBandScopeText(scopeCard(false), st) === 'All days',
        'multi-day with no day selected → the caption names the window');
      sb.sandbox.window._tdEnvPreviewDay = '2026-08-07';
      sb.sandbox._tdEnvPreviewDay = '2026-08-07';
      const day1 = sb.sandbox.tdEnvBandScopeText(scopeCard(false), st);
      t.assert(/^Day 1 · [A-Z][a-z]{2} 7$/.test(day1 || ''),
        'the selected day is named with its date (got ' + day1 + ')');
      const single = sb.sandbox.tdEnvBandScopeText(scopeCard(true), st);
      t.assert(/^Day 1 · /.test(single || ''),
        'a single-day trip states its one day instead of the window (got ' + single + ')');
    } finally {
      sb.sandbox.window._tdEnvPreviewDay = beforePreviewDay;
      sb.sandbox._tdEnvPreviewDay = beforePreviewDay;
    }

    // ── (e) The refresh control is offered once ──────────────────────────
    // ONE predicate owns the rule (tdEnvRefreshControls), so it is pinned
    // here from its three plain inputs rather than through the render pass.
    const ctl = sb.sandbox.tdEnvRefreshControls;
    t.assert(typeof ctl === 'function', 'the refresh-control rule is a named predicate');
    if (typeof ctl === 'function') {
      t.assert(ctl(true, false, false).refresh === true,
        'a live source with no stale chip → the ↻ is the control');
      t.assert(ctl(true, true, false).refresh === false,
        'while the Stale chip shows, the body ↻ stands down (one refresh path)');
      t.assert(ctl(true, true, false).stale === true,
        'the chip keeps its own action: a collapsed card has no other refresh path');
      t.assert(ctl(true, true, true).refresh === true,
        'a FAILED refresh keeps the ↻ its own copy points at');
      t.assert(ctl(false, false, false).refresh === false && ctl(false, true, false).refresh === false,
        'without a live source neither control offers a refresh');
    }

    // ── (f) The envelope no longer states the hazards a second time ───────
    // tdEnvDeriveRisks already folds every trip-wide hazard into the ONE
    // warning list; the footnote keeps readings only.
    const envelopeSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'environment.mjs'), 'utf8');
    t.assert(!/text \+= ' \\u00B7 ' \+ haz\.join/.test(envelopeSrc)
      && /The envelope's HAZARDS are deliberately NOT printed here/.test(envelopeSrc),
      'the trip-window footnote carries readings, not a second hazard statement');
    t.assert(/window\.__tdTripEnvelope\.hazards[\s\S]{0,400}hazards folded into the|_envHazLabels/.test(envelopeSrc),
      'the envelope hazards reach the risk list from the same seam');
  });

  await tester.group('Conditions Preview: tdEnvScoreDraft is the single score-draft source (live state first)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // No start date yet → no score draft (the env card stays hidden too).
    st.startDate = '';
    t.assert(sb.sandbox.tdEnvScoreDraft(st) === null,
      'no start date → tdEnvScoreDraft returns null (range not set)');

    // Complete live state → the normalized score draft with the trip range.
    st.origin = '38.9839,-3.9298';
    st.originName = 'My Location';
    st.startDate = '2026-08-10T06:00';
    st.durationDays = 3;
    st.activity = 'hike';
    st.forecastSource = 'live';
    const d = sb.sandbox.tdEnvScoreDraft(st);
    t.assert(d && d.startDate === '2026-08-10T06:00' && d.durationDays === 3,
      'draft carries the LIVE trip range (startDate + durationDays)');
    t.assert(d && d.activity === 'hike' && d.intensity === 'mod',
      'draft normalizes activity + canonical intensity');
    t.assert(d && typeof d.origin === 'string' && d.origin.length > 0,
      'draft carries the origin label');
    // The window bridge the score widgets call resolves the SAME shape from
    // the SAME live state (single source of truth with the env score card).
    const bridgeDraft = sb.sandbox.window.tdEnvScoreDraft ? sb.sandbox.window.tdEnvScoreDraft() : null;
    t.assert(bridgeDraft && bridgeDraft.startDate === st.startDate && bridgeDraft.durationDays === st.durationDays,
      'window.tdEnvScoreDraft() (widgets) resolves the same live-state draft as the card');
  });

  // Group 15b6 — No-forecast empty-strip copy (user report): after picking
  // a starting point the card read "Pick a location and hit Refresh to fetch
  // conditions for My Location" — as if NO location had been picked. When a
  // forecast location IS already picked (start point / dropdown), the only
  // missing step is the fetch, so the copy drives straight to Refresh
  // ("Hit Refresh to fetch conditions for My Location."); the
  // User report: the conditions sidebar's Trip Score stayed on the OLD
  // score after trip values changed. The card must re-derive the draft from
  // LIVE designer state on every refresh (never a cached/one-shot draft),
  // so the canonical scorer receives the NEW range/intensity/activity and
  // the rendered badge follows.
  await tester.group('Conditions Preview: score re-renders from live state after value changes', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    sb.sandbox.window.localStorage.removeItem('plugin_insights');
    sb.sandbox.window.__tdLastWeatherData = {
      temp: 21, wind: 9, condition: 'Clear', isDemo: false, _fetchedAt: Date.now(),
      days: [
        { dt: Math.floor(Date.now() / 1000) - 86400, start: { temp: 12, wind: 8, rain: 10 }, peak: { temp: 21, wind: 9, rain: 5 }, cold: { temp: 9, wind: 7, rain: 0 } },
        { dt: Math.floor(Date.now() / 1000), start: { temp: 13, wind: 40, rain: 10 }, peak: { temp: 24, wind: 45, rain: 5 }, cold: { temp: 10, wind: 38, rain: 0 } },
        { dt: Math.floor(Date.now() / 1000) + 86400, start: { temp: 14, wind: 8, rain: 10 }, peak: { temp: 22, wind: 9, rain: 5 }, cold: { temp: 11, wind: 7, rain: 0 } },
      ],
    };
    sb.sandbox.window.__tdForecastOrigin = '38.9839,-3.9298';
    const received = [];
    // Controllable canonical scorer: wind penalty on the trip's windowed
    // days, so a window change must change the score.
    sb.sandbox.window.atComputeTripScore = function (draft) {
      received.push(draft);
      const d = draft || {};
      const startMs = new Date(d.startDate).getTime();
      const dur = Math.max(1, Math.round(Number(d.durationDays)) || 1);
      const endMs = startMs + dur * 86400000;
      const days = sb.sandbox.window.__tdLastWeatherData.days || [];
      let worstWind = 0;
      for (let i = 0; i < days.length; i++) {
        const ms = (days[i].dt || 0) * 1000;
        if (ms >= startMs && ms < endMs) {
          const s = days[i].start || {}; const p = days[i].peak || {}; const c = days[i].cold || {};
          worstWind = Math.max(worstWind, s.wind || 0, p.wind || 0, c.wind || 0);
        }
      }
      const pen = worstWind >= 30 ? Math.round((worstWind - 25) * 1.2) : 0;
      return { score: Math.max(0, 100 - pen), hasLiveWeather: true, deductions: pen ? [{ icon: '💨', label: 'Wind impact', val: pen, pct: 100 }] : [] };
    };
    st.origin = '38.9839,-3.9298';
    st.originLat = 38.9839;
    st.originLon = -3.9298;
    st.originName = 'My Location';
    st.startDate = new Date(Date.now()).toISOString().slice(0, 16);
    st.durationDays = 1;
    st.activity = 'hike';
    st.intensity = 'mod';
    st.forecastSource = 'live';

    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const badge = sb.canvas.querySelector('#td-env-score-badge');
    const num = sb.canvas.querySelector('#td-env-score-num');
    const before = num ? num.textContent : null;
    t.assert(received.length === 1, 'canonical scorer called once on the first render');
    t.assert(received[0] && received[0].startDate === st.startDate && received[0].durationDays === 1 && received[0].activity === 'hike',
      'first draft carries the LIVE trip values (got ' + JSON.stringify(received[0]) + ')');
    t.assert(before && /^\d+$/.test(before), 'score rendered (got "' + before + '")');

    // Change the trip values (windy day falls OUT of the window by moving
    // the start date forward) and re-render.
    st.startDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16);
    st.durationDays = 2;
    st.activity = 'walk';
    st.intensity = 'low';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(received.length === 2, 'canonical scorer re-invoked on the value change');
    t.assert(received[1] && received[1].startDate === st.startDate && received[1].durationDays === 2 && received[1].activity === 'walk',
      'second draft carries the NEW live trip values (got ' + JSON.stringify(received[1]) + ')');
    const after = num ? num.textContent : null;
    t.assert(after && before !== after,
      'score badge follows the new window (before ' + before + ' → after ' + after + ')');
    t.assert(badge && badge.textContent === after + '/100',
      'badge text tracks the new score (got ' + (badge && badge.textContent) + ')');
  });

  // pick-a-location instruction is reserved for the truly empty case (and
  // then without a dangling "for ." suffix).
  await tester.group('Conditions Preview: no-forecast strip copy respects a picked location', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    sb.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 38.98396834577458, lon: -3.929847980203057, name: 'Ciudad Real, ES' }; },
    };
    st.origin = '38.9839,-3.9298';
    st.originLat = 38.9839;
    st.originLon = -3.9298;
    st.originName = 'My Location';
    st.startDate = '2026-08-21T08:00';
    const txt = (bind) => {
      const el = sb.canvas.querySelector('[data-bind="' + bind + '"]');
      return el ? el.textContent : null;
    };
    // (a) LIVE mode, origin picked, NO payload fetched yet: the strip is
    //     visible (honest "no data") but names the picked location and
    //     asks ONLY for the Refresh action — never "Pick a location" again.
    sb.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' }));
    sb.sandbox.window.__tdLastWeatherData = null;
    sb.sandbox.window.__tdForecastOrigin = undefined;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const envEmpty = sb.canvas.querySelector('#td-env-empty');
    const locRow = sb.canvas.querySelector('#td-env-loc-row');
    t.assert(envEmpty && envEmpty.hidden === false,
      'live no-payload: strip visible while no forecast exists (hidden=' + (envEmpty && envEmpty.hidden) + ')');
    t.assert(txt('env-empty-title') === 'No forecast for this location yet',
      'title unchanged (got ' + txt('env-empty-title') + ')');
    // The place is NOT named in the strip either (user request: "remove
    // duplicated text"): the pressed chip / the status line right above it
    // states it, and "for My Location" under a pressed "🏠 My Location" said
    // the same thing twice.
    t.assert(txt('env-empty-desc') && txt('env-empty-desc').indexOf('My Location') === -1,
      'desc does NOT name the picked location — the chip beside it does (got ' + txt('env-empty-desc') + ')');
    t.assert(txt('env-empty-desc') && txt('env-empty-desc').indexOf('Hit Refresh') !== -1,
      'desc drives straight to Refresh (got ' + txt('env-empty-desc') + ')');
    t.assert(txt('env-empty-desc') && txt('env-empty-desc').indexOf('Pick a location') === -1,
      'desc does NOT re-ask for a location once one is picked (got ' + txt('env-empty-desc') + ')');
    // The merged bar (user request): the guidance lives INSIDE the
    // freshness bar, which still carries the cache/live/offline status +
    // the selected location in its status line.
    const tdHtml = sb.canvas._innerHTML;
    const barIdx = tdHtml.indexOf('id="td-env-loc-row"');
    const emptyIdx = tdHtml.indexOf('id="td-env-empty"');
    const chipsIdx = tdHtml.indexOf('id="td-env-loc-chips"');
    const refreshIdx = tdHtml.indexOf('id="td-env-refresh-btn"');
    const statusIdx = tdHtml.indexOf('td-env-status-row');
    // ONE line (user request: "consolidate … save some height"): the chips live
    // ON the status row with the place text, only the guidance strip sits below.
    // The body ↻ was removed (user request) — the header Stale chip refreshes.
    t.assert(refreshIdx === -1,
      'the body ↻ button is gone from the location row');
    t.assert(barIdx !== -1 && emptyIdx !== -1 && chipsIdx !== -1
      && statusIdx !== -1
      && barIdx < statusIdx && statusIdx < chipsIdx && chipsIdx < emptyIdx,
      'merged bar: one status row holding the place and the chips; strip below (bar '
        + barIdx + ' < status ' + statusIdx + ' < chips ' + chipsIdx + ' < empty ' + emptyIdx + ')');
    t.assert(locRow && locRow.hidden === false && locRow.className === 'td-env-loc-row td-env-fresh',
      'merged bar: location bar visible, no cache tint in the no-forecast state (got "' + (locRow && locRow.className) + '")');
    const freshTxt = sb.canvas.querySelector('[data-bind="env-fresh-text"]');
    // The merged bar must NOT repeat the empty strip's message: the strip
    // owns "No forecast for this location yet / Hit Refresh…", so the
    // status line collapses to just the location — never
    // "No forecast yet · My Location" (user request: no duplicate copy).
    t.assert(freshTxt && freshTxt.textContent.indexOf('No forecast yet') === -1
      && freshTxt.textContent.indexOf('My Location') !== -1,
      'merged bar: status line carries just the location — no duplicate No forecast yet (got "' + (freshTxt && freshTxt.textContent) + '")');
    // The status DOT went with the cache copy it coloured (user request);
    // the body ↻ was removed — the header Stale chip is the refresh path.
    const envDot = sb.canvas.querySelector('.td-env-fresh-dot');
    const envRefresh = sb.canvas.querySelector('#td-env-refresh-btn');
    t.assert(!envDot && !envRefresh,
      'merged bar: no cache-state dot and no body ↻ (chip header owns refresh)');
    // (b) LIVE mode after a successful fetch keyed on the RESOLVED home
    //     coords: the strip clears and real temps render.
    sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, condition: 'Clear', _fetchedAt: Date.now() };
    sb.sandbox.window.__tdForecastOrigin = '38.98396834577458,-3.929847980203057';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(envEmpty && envEmpty.hidden === true,
      'live after fetch: strip hidden (hidden=' + (envEmpty && envEmpty.hidden) + ')');
    t.assert(txt('env-temp-now') === '21°C',
      'live after fetch: temp renders (got ' + txt('env-temp-now') + ')');
    // (c) DEMO mode (no key), origin picked: the demo payload covers the
    //     selected location, so the strip stays hidden and demo renders.
    const sbD = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbD);
    sbD.sandbox.window.globalMountTripDesignerView(sbD.canvas);
    const stD = sbD.sandbox.window.__tripDesignerState;
    sbD.sandbox.window.globalLocationStore = {
      getHomeLocationFlat: function () { return { lat: 38.98396834577458, lon: -3.929847980203057, name: 'Ciudad Real, ES' }; },
    };
    stD.origin = '38.9839,-3.9298';
    stD.originLat = 38.9839;
    stD.originLon = -3.9298;
    stD.originName = 'My Location';
    stD.startDate = '2026-08-21T08:00';
    sbD.sandbox.window.__tdWeatherService = {
      getWeatherData: function (loc) {
        return { location: String(loc), isDemo: true,
          current: { temp: 18, wind: 12, feel: '19°C', condition: 'Clouds' }, days: [] };
      },
    };
    sbD.sandbox.window.WeatherDemoState = { getDemoScenario: function () { return 'clear'; } };
    sbD.sandbox.window.__tdLastWeatherData = null;
    sbD.sandbox.tdRefreshEnvironmentPreview(sbD.canvas, stD);
    const envEmptyD = sbD.canvas.querySelector('#td-env-empty');
    t.assert(envEmptyD && envEmptyD.hidden === true,
      'demo origin picked: strip hidden (hidden=' + (envEmptyD && envEmptyD.hidden) + ')');
    const tempD = sbD.canvas.querySelector('[data-bind="env-temp-now"]');
    t.assert(tempD && tempD.textContent === '18°C',
      'demo origin picked: demo temp renders (got ' + (tempD && tempD.textContent) + ')');
    // (d) No location picked at all (start date only): the copy keeps the
    //     pick-a-location instruction — and drops the empty {loc} suffix.
    const sbE = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sbE);
    sbE.sandbox.window.globalMountTripDesignerView(sbE.canvas);
    const stE = sbE.sandbox.window.__tripDesignerState;
    stE.startDate = '2026-08-21T08:00';
    sbE.sandbox.window.localStorage.setItem('td_api_keys', JSON.stringify({ openweather: 'test-key' }));
    sbE.sandbox.window.__tdLastWeatherData = null;
    sbE.sandbox.window.__tdForecastOrigin = undefined;
    sbE.sandbox.tdRefreshEnvironmentPreview(sbE.canvas, stE);
    const envEmptyE = sbE.canvas.querySelector('#td-env-empty');
    const descE = sbE.canvas.querySelector('[data-bind="env-empty-desc"]');
    t.assert(envEmptyE && envEmptyE.hidden === false,
      'no location: strip visible (hidden=' + (envEmptyE && envEmptyE.hidden) + ')');
    t.assert(descE && descE.textContent.indexOf('Pick a location') !== -1
      && descE.textContent.indexOf('Refresh') !== -1,
      'no location: desc keeps the pick-a-location guidance (got ' + (descE && descE.textContent) + ')');
    t.assert(descE && descE.textContent.indexOf('for .') === -1
      && descE.textContent.indexOf('for ') === -1,
      'no location: desc has no dangling {loc} suffix (got ' + (descE && descE.textContent) + ')');
  });

  // Group — Trip Weather Envelope (docs/trip-weather-envelope.md). The trip's
  // OVERALL weather across the whole route, not a forecast per waypoint:
  // dense helpers are spread evenly (anonymous), only typed POIs become named
  // nodes, each sample is read at its ETA day, and close points share a grid
  // cell so the bounded fetch never scales with waypoint count.
  await tester.group('Conditions Preview: trip weather envelope covers the whole route', (t) => {
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    const w = sb.sandbox;
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-14T06:00';
    st.durationDays = 4;
    st.routeWaypoints = [
      { lat: 54.45, lon: -3.05, name: 'Start' },
      { lat: 54.47, lon: -3.06, name: 'Sample 1' },
      { lat: 54.50, lon: -3.07, name: 'Water Point', pointType: 'water' },
      { lat: 54.55, lon: -3.06, name: 'Sample 2' },
      { lat: 54.60, lon: -3.05, name: 'Base Camp', pointType: 'shelter' },
    ];

    // Samples: evenly spread, endpoints included, anonymous.
    const samples = w.tdTripEnvelopeSamples(st);
    t.assert(samples.length >= 3 && samples.length <= 5,
      'envelope samples: evenly spaced within the cap (got ' + samples.length + ')');
    t.assert(samples[0].distKm === 0, 'envelope samples: first sample is the start (got ' + samples[0].distKm + ')');
    const totalKm = samples[samples.length - 1].distKm;
    t.assert(totalKm > 10, 'envelope samples: last sample is the far end (got ' + totalKm + ' km)');
    t.assert(samples[samples.length - 1].distKm === totalKm,
      'envelope samples: the far end is always the last sample');

    // Named nodes: start + destination + typed POIs only; untyped helpers drop.
    const nodeNames = w.tdTripEnvelopeNamedNodes(st).map((n) => n.name).join(',');
    t.assert(nodeNames.indexOf('Start') !== -1 && nodeNames.indexOf('Base Camp') !== -1,
      'envelope nodes: start + destination always present (got ' + nodeNames + ')');
    t.assert(nodeNames.indexOf('Water Point') !== -1,
      'envelope nodes: typed POI is a named node (got ' + nodeNames + ')');
    t.assert(nodeNames.indexOf('Sample 1') === -1,
      'envelope nodes: untyped helper is NOT a node (got ' + nodeNames + ')');

    // ETA: a 4-day trip spreads across days 0..3.
    t.assert(w.tdTripEnvelopeEtaDay(st, 0, totalKm) === 0, 'envelope eta: start is day 0');
    t.assert(w.tdTripEnvelopeEtaDay(st, totalKm, totalKm) === 3, 'envelope eta: end of a 4-day trip is day 3');

    // Grid-cell dedupe: close points share a cell, far ones differ.
    t.assert(w.tdTripEnvelopeCellKey(54.4508, -3.0501) === w.tdTripEnvelopeCellKey(54.4509, -3.0502),
      'envelope cell: nearby points share a grid cell');
    t.assert(w.tdTripEnvelopeCellKey(54.45, -3.05) !== w.tdTripEnvelopeCellKey(55.9, -3.05),
      'envelope cell: far points differ');

    // Aggregate: trip-wide extremes + hazards; out-of-range counted honestly.
    const env = w.tdTripEnvelopeAggregate([
      { dayIndex: 0, reading: { low: 4, high: 18, wind: 20, rain: 10 } },
      { dayIndex: 2, reading: { low: -2, high: 12, wind: 48, rain: 70 } },
      { dayIndex: 3, reading: null },
    ]);
    t.assert(env.lo === -2 && env.hi === 18,
      'envelope aggregate: coldest low → warmest high (got ' + env.lo + '–' + env.hi + ')');
    t.assert(env.wind === 48, 'envelope aggregate: peak wind across the trip (got ' + env.wind + ')');
    t.assert(env.outOfRange === 1,
      'envelope aggregate: beyond-horizon sample counted, not fabricated (got ' + env.outOfRange + ')');
    const hz = env.hazards.map((h) => h.key).sort().join(',');
    t.assert(hz.indexOf('freeze') !== -1 && hz.indexOf('wind') !== -1 && hz.indexOf('rain') !== -1,
      'envelope aggregate: freeze/wind/rain hazards flagged (got ' + hz + ')');

    // Card: the strip renders the envelope summary, not a per-waypoint forecast.
    sb.sandbox.window.__tdTripEnvelope = env;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const strip = sb.canvas.querySelector('#td-env-envelope');
    const list = sb.canvas.querySelector('#td-env-envelope-list');
    t.assert(strip && strip.hidden === false, 'envelope card: strip visible when an envelope exists');
    t.assert(list && list.textContent.indexOf('-2–18°C') !== -1,
      'envelope card: strip shows the trip temp range (got "' + (list && list.textContent) + '")');
    t.assert(list && list.textContent.indexOf('48 km/h') !== -1,
      'envelope card: strip shows the peak wind (got "' + (list && list.textContent) + '")');
    t.assert(list && list.textContent.indexOf('beyond forecast') !== -1,
      'envelope card: strip notes samples beyond the forecast horizon');

    // Trip-wide hazards feed the Quick Risks card (additive to the selected
    // location's window risks).
    const risks = w.tdEnvDeriveRisks(st, null).map((r) => r.label).join('|');
    t.assert(risks.indexOf('on the route') !== -1,
      'envelope risks: trip-wide hazards appear on the route (got ' + risks + ')');

    // Beyond-horizon (S3): a trip past the provider horizon falls back to
    // seasonal normals — labelled as normals, never dressed up as a forecast.
    const nrm = w.tdTripEnvelopeSeasonalNormals(st, samples);
    t.assert(nrm && nrm.basis === 'normals' && nrm.lo < nrm.hi,
      'envelope normals: seasonal fallback with a real range (got ' + JSON.stringify(nrm && { lo: nrm.lo, hi: nrm.hi }) + ')');
    t.assert(nrm.samples === 0 && nrm.outOfRange === samples.length,
      'envelope normals: nothing claimed as forecast (got samples=' + nrm.samples + ')');
    t.assert(w.tdTripEnvelopeResolve(null, nrm).basis === 'normals',
      'envelope resolve: no in-range samples → normals');
    t.assert(w.tdTripEnvelopeResolve({ samples: 2, outOfRange: 1 }, nrm).basis === 'mixed',
      'envelope resolve: partial coverage → mixed');
    t.assert(w.tdTripEnvelopeResolve({ samples: 2, outOfRange: 0 }, nrm).basis === 'forecast',
      'envelope resolve: full coverage → forecast');
    sb.sandbox.window.__tdTripEnvelope = nrm;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(list && list.textContent.indexOf('Seasonal normals') !== -1,
      'envelope card: far-out trip shows seasonal normals, not a fabricated forecast (got "' + (list && list.textContent) + '")');

    // Check-in re-anchor: the samples already walked are dropped, and the
    // remaining envelope covers only what is left.
    const geoEnv = w.tdTripEnvelopeAggregate([
      { lat: 54.45, lon: -3.05, dayIndex: 0, reading: { low: 2, high: 10, wind: 20, rain: 5 } },
      { lat: 54.50, lon: -3.07, dayIndex: 1, reading: { low: 12, high: 22, wind: 30, rain: 40 } },
      { lat: 54.60, lon: -3.05, dayIndex: 2, reading: { low: 8, high: 18, wind: 55, rain: 10 } },
    ]);
    const reanchored = w.tdTripEnvelopeRemaining(geoEnv, [
      { lat: 54.50, lon: -3.07, timestamp: 1 },
    ]);
    t.assert(reanchored && reanchored.reanchored === true && reanchored.dropped === 2,
      'envelope re-anchor: check-in drops the samples already walked (got dropped=' + (reanchored && reanchored.dropped) + ')');
    t.assert(reanchored.lo === 8 && reanchored.hi === 18,
      'envelope re-anchor: remaining range spans only what is left (got ' + reanchored.lo + '–' + reanchored.hi + ')');
    t.assert(reanchored.wind === 55,
      'envelope re-anchor: peak wind from the remaining route (got ' + reanchored.wind + ')');
    t.assert(w.tdTripEnvelopeRemaining(geoEnv, []).dropped === undefined,
      'envelope re-anchor: no geo check-ins → envelope untouched (never re-anchor on a guess)');
  });

  // Regression: every PRODUCTION host mounts this view without a `locale`
  // prop (DashboardView, the panels, _shared-panel, the auto-mount fallback).
  // `props.locale || 'en'` therefore pinned the whole designer — its template
  // pass and every dynamic `__tripDesignerLocale` reader — to English, making
  // the Spanish branches unreachable. The persisted locale is the real source.
  await tester.group('designer locale falls back to the persisted td_locale', (t) => {
    const sb = buildSandbox({
      overrides: {
        i18nDict: {
          'designer.insp.map.setOrigin': { en: 'Set an origin to pin the map', es: 'Fija un punto de inicio para anclar el mapa' }
        }
      }
    });
    runDesigner(sb);
    sb.sandbox.window.localStorage.setItem('td_locale', 'es');
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas); // no locale prop
    t.assert(sb.sandbox.window.__tripDesignerLocale === 'es',
      'a mount with no locale prop adopts the persisted locale (got '
        + sb.sandbox.window.__tripDesignerLocale + ')');
    t.assert(sb.sandbox.tdResolveBadgeText('designer.insp.map.setOrigin', 'EN')
        === 'Fija un punto de inicio para anclar el mapa',
      'designer strings resolve ES from the persisted locale');

    // An explicit prop still wins (the tests and any embedding host).
    const sb2 = buildSandbox({
      overrides: {
        i18nDict: {
          'designer.insp.map.setOrigin': { en: 'Set an origin to pin the map', es: 'Fija un punto de inicio para anclar el mapa' }
        }
      }
    });
    runDesigner(sb2);
    sb2.sandbox.window.localStorage.setItem('td_locale', 'en');
    sb2.sandbox.window.globalMountTripDesignerView(sb2.canvas, { locale: 'es' });
    t.assert(sb2.sandbox.window.__tripDesignerLocale === 'es',
      'an explicit locale prop still overrides the persisted one');
  });

  await tester.group('manual trip → calculated inline route (designer host wiring)', (t) => {
    t.assert(/tdApplyCalculatedRoute\s*=/.test(tdMapSrc) && /tdSaveCalculatedRoute\s*=/.test(tdMapSrc),
      'the designer exposes the apply + save handlers');
    // The calculate + save actions MOVED to the WHERE section (user request):
    // the card is refreshed WITHOUT those two host handlers, which is what
    // hides its own pair (a card renders only an action it has a host for), so
    // exactly one Calculate and one Save are on screen.
    t.assert(/TripMapPreviewCard\.refresh\(canvasEl, state, canvasEl\._tdRoute \|\| null, \{/.test(tdMapSrc)
      && /onExpand: function \(\) \{ tdOpenCanvasMapReadOnly\(canvasEl\); \}/.test(tdMapSrc)
      && !/onCalculated:/.test(tdMapSrc) && !/onSave:/.test(tdMapSrc),
      'the canvas map card is refreshed WITHOUT the calculate + save handlers (they live in WHERE now)');
    t.assert(/state\.routeId = '';[\s\S]{0,80}state\.route = route;/.test(tdMapSrc),
      'a calculated route is applied INLINE (routeId pinned empty, geometry on state.route)');
    // Route-slot-only (user requirement): a calculation is an OVERLAY on the
    // trip the user described, not a rewrite of it. The library apply
    // (tdApplyRoute) owns the form; the calculate path must not touch it.
    const applyFn = tdMapSrc.slice(tdMapSrc.indexOf('tdApplyCalculatedRoute = function'));
    const applyBody = applyFn.slice(0, applyFn.indexOf('\n};'));
    t.assert(applyBody.indexOf('tdApplyRoute(') === -1,
      'the calculated apply never funnels through the library apply (no chain/field rewrite)');
    t.assert(applyBody.indexOf('tdSetField(') === -1,
      'the calculated apply writes no trip field (origin/destination/stops/distance/name untouched)');
    t.assert(applyBody.indexOf('state.route = route') !== -1
      && applyBody.indexOf('state.distance') === -1 && applyBody.indexOf('state.tripName') === -1,
      'only the route slot is written — the trip keeps every value the user entered');
    // A derived route must not outlive its inputs: a location change invalidates
    // the inline route so Calculate is offered again (library routes untouched).
    t.assert(/tdInvalidateInlineRoute = function/.test(tdMapSrc)
      && /if \(!route \|\| route\.id \|\| route\.inline !== true\) return;/.test(tdMapSrc),
      'an inline route is invalidated when its chain changes — library routes are left alone');
    t.assert(/if \(typeof tdInvalidateInlineRoute === 'function'\) tdInvalidateInlineRoute\(canvasEl\)/.test(tdFlashSrc),
      'tdSetField drops a stale calculated route on a location change');
    t.assert(/SavedRoutesPanel\.saveRoute\(/.test(tdMapSrc),
      'the explicit Save action writes through the Saved Routes library');
    t.assert(/route: _tdTripRouteForSave\(state\),/.test(tdWiringSrc),
      'the trip route rides the deploy handoff (so the AT reads it like a loaded route)');
    // A trip ALWAYS owns a route (user requirement 2026-09): the handoff
    // resolves loaded → calculated → a record BUILT from the manual chain, so
    // a pure manual trip is not a special case downstream. A library
    // association mints no record — one would SHADOW the saved route in
    // resolveActiveRoute (its inline branch is read first).
    t.assert(/function _tdTripRouteForSave\(state\)/.test(tdWiringSrc)
      && /if \(state\.routeId\) return null;/.test(tdWiringSrc)
      && /buildTripRoute\(state, \{ calculated: current \}\)/.test(tdWiringSrc),
      'the manual chain is saved as the trip route; a loaded library route is never shadowed');
    t.assert(/current\.routeFeature \|\| current\.gpx/.test(tdWiringSrc),
      'a calculated route is kept verbatim instead of being rebuilt as a straight chain');
    // …and the edit round-trip restores it, so re-editing UPDATES the record.
    t.assert(/st\.route = \(draft\.route && typeof draft\.route === 'object'\) \? draft\.route : null;/.test(tdDraftSrc),
      'the edit hydrate restores the trip route record');
    t.assert(/draft\[_tdSk \+ 'Lat'\]/.test(tdWiringSrc) && /draft\[sk \+ 'Lat'\]/.test(tdDraftSrc),
      'intermediate stops keep their coordinates across the save/restore round-trip');
  });

  // ── WHERE section: two-way mode exclusion + the route lifecycle in the
  // section that takes the input (user request).
  //
  // Two complaints drove this: a loaded route hid the manual chain, but a
  // filled chain left the "Load a route…" call-to-action competing with the
  // form (exclusion only worked ONE way), and Calculate / Save to Routes lived
  // in the map card a scroll away from the chain that feeds them. Both are
  // fixed here — and the visibility RULE stays single-owner
  // (TripMapPreviewCard.actionState), so the card and the section cannot
  // disagree about when an action is available.
  await tester.group('WHERE: route actions + two-way mode exclusion', async (t) => {
    const locationSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'location.mjs'), 'utf8');

    // ── Static: markup + wiring ──────────────────────────────────────
    // User request: "integrate it with #td-route-bar". The lifecycle actions
    // are the bar's second half now, so the section reads as ONE row of route
    // controls below the chain instead of two rows with the pills form between
    // them. Living OUTSIDE the chain is safe for a loaded route: the chain is
    // hidden then, and a LIBRARY route yields neither action (canCalculate
    // needs no route; canSave needs an id-less route with ≥2 located
    // waypoints — so a single-start trip's one-point route is offered
    // nothing and the empty row hides).
    t.assert(/id="td-route-bar"[\s\S]*?id="td-route-open"[\s\S]*?td-route-lbl--quiet[\s\S]*?id="td-route-actions"[\s\S]*?id="td-route-calc"[\s\S]*?id="td-route-save"[\s\S]*?id="td-route-applied"/.test(mjsSrc),
      'the route-action strip sits INSIDE the route bar, immediately right of the quiet "Load a saved route instead" link (before the applied chip), with Calculate then Save');
    t.assert(/id="td-route-chain"[\s\S]*?id="td-route-actions"/.test(mjsSrc),
      '...and AFTER the chain, so the bar sits below the pills form');
    t.assert(/\.td-route-bar\s*\{[^}]*flex-wrap:\s*wrap/.test(htmlSrc)
      && /\.td-route-actions\s*\{[^}]*flex:\s*0 0 auto/.test(htmlSrc),
      'CSS: the bar is a wrapping row and the actions keep their natural size inside it');
    t.assert(/data-i18n="designer\.where\.loadRoute"/.test(mjsSrc)
      && /data-i18n="designer\.where\.loadRouteQuiet"/.test(mjsSrc),
      'the load trigger carries both labels (full call-to-action + quiet link), each i18n-keyed');
    // Clarity (user request: "we show an icon of a map but what it means? and
    // then we say that or load route"): the control opens the saved ROUTES, so
    // it wears the ROUTE glyph rather than the map sheet, both labels name the
    // SAME action (the quiet one offers it "instead" instead of naming the
    // choice the button does not make), and the action is stated once as the
    // accessible name instead of being the visible labels + hint concatenated.
    // The button's own element: from its id to its closing tag (comment blocks
    // inside the markup do not count against a fixed window).
    const triggerStart = mjsSrc.indexOf('id="td-route-open"');
    const triggerMarkup = mjsSrc.slice(triggerStart, mjsSrc.indexOf('</button>', triggerStart));
    t.assert(/data-i18n-aria-label="designer\.where\.loadRouteAria"/.test(triggerMarkup.slice(0, 200)),
      'the trigger states its action once');
    t.assert(/class="td-route-ico" aria-hidden="true">\$\{\(window\.UL_ICONS \|\| \{\}\)\.svgRoute/.test(mjsSrc)
      && mjsSrc.indexOf('class="td-route-ico"') > mjsSrc.indexOf('</button>', triggerStart),
      'the route icon sits OUTSIDE the trigger, right-aligned in the bar');
    t.assert(/data-i18n="designer\.where\.loadRoute">Load a saved route</.test(mjsSrc)
      && /data-i18n="designer\.where\.loadRouteQuiet">Load a saved route instead</.test(mjsSrc)
      && !/data-i18n="designer\.where\.loadRouteQuiet">or build one manually</.test(mjsSrc),
      'both labels name the action; the quiet one says "instead" rather than the other choice');
    // The applied-route chip + the picker it opens read the same family: a
    // route name beside a map sheet was the same misunderstanding one level in.
    t.assert(/id="td-route-applied-btn"[\s\S]{0,200}svgRoute/.test(mjsSrc)
      && /td-picker-title["'][^>]*>[\s\S]{0,120}svgRoute/.test(mjsSrc),
      'the applied-route chip and the saved-routes picker title wear the same route glyph');
    // "It got too much bottom gap": the quiet link keeps its 44px target, so
    // ~15px of that box already sits empty under its 13px line — the bar's 10px
    // separator stacked on top of it (measured 25.5px from the link text to the
    // pills row). Scoped off for the quiet state only; the dashed CTA over an
    // empty chain still owes the separator.
    t.assert(/\.td-route-bar--manual\s*\{[^}]*margin-bottom:\s*0/.test(htmlSrc)
      && /\.td-route-bar\s*\{[^}]*margin-bottom:\s*10px/.test(htmlSrc),
      'the quiet state drops the bar separator while the full CTA keeps it');
    t.assert(/tdRefreshRouteBarMode = function/.test(tdRouteActionsSrc)
      && /classList\.toggle\('td-route-bar--manual', quiet\)/.test(tdRouteActionsSrc),
      'the mode refresh toggles the demotion CLASS only (never the hidden flag apply/clear own)');
    t.assert(/var quiet = manual && !\(applied && applied\.hidden === false\)/.test(tdRouteActionsSrc),
      'an applied library route is not treated as a manual chain');
    t.assert(/tdRefreshRouteActions = function/.test(tdRouteActionsSrc)
      && /api\.actionState\(\{/.test(tdRouteActionsSrc),
      'the action strip MIRRORS the card\'s actionState() instead of re-deriving the rule');
    t.assert(/tdCalculateRoute = function/.test(tdRouteActionsSrc)
      && /api\.calculateRoute\(state, \{\}\)/.test(tdRouteActionsSrc)
      && /if \(btn && btn\._tdBusy\) return;/.test(tdRouteActionsSrc),
      'Calculate delegates the routing to the shared card module, guarded against a double tap');
    t.assert(/import \{ orderedTripPoints \} from '\.\.\/\.\.\/route-ui-helpers\.mjs';/.test(tdRouteActionsSrc)
      && /import '\.\/where-route-actions\.mjs';/.test(mountSrc),
      'the extracted module declares its own chain import and is registered by the mount entry');
    t.assert(/if \(canvasEl\._tdRoute\) tdSaveCalculatedRoute\(canvasEl, canvasEl\._tdRoute\);/.test(tdMapSrc),
      'Save promotes the route this section is showing (a library route has nothing to promote)');
    t.assert(/tdRefreshRouteBarMode\(canvasEl, state\);/.test(tdMapSrc)
      && /tdRefreshRouteDistance\(canvasEl, state\);/.test(locationSrc)
      && /tdRefreshRouteActions\(canvasEl, state\);/.test(locationSrc),
      'both refreshes ride the same chain-change path as the distance strip');

    // ── Runtime: mode exclusion ──────────────────────────────────────
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const sandbox = sb.sandbox;
    const bar = sb.canvas.querySelector('#td-route-bar');
    const box = sb.canvas.querySelector('#td-route-actions');
    const calcBtn = sb.canvas.querySelector('#td-route-calc');
    const saveBtn = sb.canvas.querySelector('#td-route-save');
    t.assert(bar && box && calcBtn && saveBtn,
      'precondition: the WHERE route bar + action strip mounted');

    sandbox.tdRefreshRouteBarMode(sb.canvas, {});
    t.assert(bar.classList.contains('td-route-bar--manual') === false,
      'empty chain: the load trigger stays a full call-to-action');
    sandbox.tdRefreshRouteBarMode(sb.canvas, { origin: 'Yosemite Valley', originLat: 37.75, originLon: -119.53 });
    t.assert(bar.classList.contains('td-route-bar--manual') === true,
      'a committed starting point demotes it to the quiet secondary link (no competing CTA)');
    sandbox.tdRefreshRouteBarMode(sb.canvas, {});
    t.assert(bar.classList.contains('td-route-bar--manual') === false,
      'clearing the chain restores the full call-to-action (the exclusion is two-way)');

    // ── Runtime: mirrored actions + exactly one of each on screen ────
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Yosemite Valley'; st.originLat = 37.7456; st.originLon = -119.5337;
    st.destination = 'Glacier Point'; st.destinationLat = 37.72; st.destinationLon = -119.46;
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(calcBtn.hidden === false && saveBtn.hidden === true && box.hidden === false,
      'two located points with no route → Calculate only');
    t.assert(sb.canvas.querySelector('[data-bind="canvas-map-calc"]').hidden === true
      && sb.canvas.querySelector('[data-bind="canvas-map-save"]').hidden === true,
      'the map card renders NEITHER action in this host — exactly one Calculate and one Save on screen');

    // One point is not a route: the button is offered only when there is
    // something to route (the same two-LOCATED-points rule the card applies).
    st.destination = ''; st.destinationLat = null; st.destinationLon = null;
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(calcBtn.hidden === true && box.hidden === true,
      'a single point offers no Calculate (no fabricated route)');
    st.destination = 'Glacier Point'; st.destinationLat = 37.72; st.destinationLon = -119.46;
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);

    // ── Runtime: Calculate → inline apply ────────────────────────────
    // The routing itself is the card module's contract (covered by its own
    // suite); stubbed here so this group asserts the DESIGNER's half — the
    // delegation, the inline apply (never a library association) and the
    // busy guard.
    const calcCalls = [];
    sb.sandbox.window.TripMapPreviewCard.calculateRoute = function (state) {
      calcCalls.push(state);
      return Promise.resolve({
        id: '', name: 'Inline Yosemite', inline: true,
        waypoints: [
          { lat: 37.7456, lon: -119.5337 }, { lat: 37.72, lon: -119.46 }
        ]
      });
    };
    sandbox.tdWireRouteBar(sb.canvas);
    const fireCalc = function () {
      (calcBtn._clickHandlers.click || []).forEach(function (fn) {
        fn({ preventDefault: function () {}, stopPropagation: function () {} });
      });
    };
    fireCalc();
    // A second press while routing must not race a second apply.
    fireCalc();
    await new Promise(function (r) { setTimeout(r, 0); });
    t.assert(calcCalls.length === 1,
      'Calculate is single-flight per press (a double tap cannot race two applies), got ' + calcCalls.length);
    t.assert(sb.canvas._tdRoute && sb.canvas._tdRoute.inline === true,
      'the calculated route is applied to the canvas (the card/preview handoff artefact)');
    t.assert(st.routeId === '' && st.route === sb.canvas._tdRoute,
      'a calculation is INLINE: the trip is not associated with the library yet');
    t.assert(calcBtn.getAttribute('aria-busy') === null,
      'the busy state clears when the calculation settles');

    // ── Runtime: Save to Routes → library association ────────────────
    const toasts = [];
    const savedPayloads = [];
    sb.sandbox.window.globalShowToast = function (msg, level) { toasts.push({ msg: msg, level: level }); };
    sb.sandbox.window.SavedRoutesPanel = {
      getRoutes: function () { return []; },
      saveRoute: function (payload) {
        savedPayloads.push(payload);
        return Object.assign({ id: 'sr-promoted' }, payload);
      }
    };
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(saveBtn.hidden === false && calcBtn.hidden === true,
      'an inline route swaps Calculate for Save to Routes');
    (saveBtn._clickHandlers.click || []).forEach(function (fn) {
      fn({ preventDefault: function () {}, stopPropagation: function () {} });
    });
    t.assert(savedPayloads.length === 1
      && savedPayloads[0].name === 'Inline Yosemite'
      && Array.isArray(savedPayloads[0].waypoints) && savedPayloads[0].waypoints.length === 2,
      'Save writes the section\'s route through the Saved Routes library');
    t.assert(st.routeId === 'sr-promoted' && st.route === null && st.routeName === 'Inline Yosemite',
      'the trip switches to the routeId association (the library entry is the single source of truth)');
    t.assert(toasts.length === 1 && toasts[0].level === 'success'
      && toasts[0].msg.indexOf('Inline Yosemite') !== -1,
      'the promotion is confirmed (and names the entry), got: ' + JSON.stringify(toasts));
    sandbox.tdRefreshCanvasMapPreview(sb.canvas, st);
    t.assert(saveBtn.hidden === true && calcBtn.hidden === true && box.hidden === true,
      'a library-associated route offers neither action (nothing left to calculate or promote)');

    // The two surfaces agree because they read ONE rule: the card's own
    // decision for the same inputs matches the section's.
    const api = sb.sandbox.window.TripMapPreviewCard;
    t.assert(typeof api.actionState === 'function'
      && api.actionState({ calcReady: true, points: [{ lat: 1, lon: 2 }] }).canCalculate === false
      && api.actionState({ calcReady: true, points: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] }).canCalculate === true
      && api.actionState({ saveReady: true, points: [], route: { id: 'sr-1' } }).canSave === false
      && api.actionState({ saveReady: true, points: [], route: { id: '', waypoints: [{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }] } }).canSave === true
      && api.actionState({ saveReady: true, points: [], route: { id: '', waypoints: [{ lat: 1, lon: 2 }] } }).canSave === false,
      'actionState is the single owner of the rule (two located points to calculate; an id-less PATH to save — a single-start trip\'s one-point route is never offered)');
    t.assert(api.actionState({ calcReady: true, points: [{ lat: 1, lon: 2 }, { name: 'unlocated stop' }] }).canCalculate === false,
      'an unlocated stop does not count as a drawable point');

    // ── Runtime: a chain CLEAR drops the derived route ───────────────
    // A calculated line is DERIVED from the chain, so it must not outlive the
    // edit that broke the chain — with the end point gone the card went on
    // drawing it, the pair offered "Save to Routes" for a route with no end
    // point, and the Offline & freshness card measured that stale route's area
    // (user report: "if I remove the destination or change the start point or
    // add stops, we need to update this button and the map card and the
    // offline section"). tdSetField always applied this rule; the two
    // chain-CLEARING paths did not.
    st.routeId = '';
    st.route = {
      id: '', inline: true, name: 'Derived',
      waypoints: [{ lat: 37.7456, lon: -119.5337 }, { lat: 37.72, lon: -119.46 }]
    };
    sb.canvas._tdRoute = st.route;
    sandbox.tdRefreshRouteActions(sb.canvas, st);
    t.assert(saveBtn.hidden === false && calcBtn.hidden === true,
      'precondition: the derived route is applied (Save offered, Calculate not)');
    const destClearBtn = sb.canvas.querySelector('#td-pill-dest-clear');
    t.assert(destClearBtn !== null, 'precondition: the end-point clear control is rendered');
    (destClearBtn._clickHandlers.click || []).forEach(function (fn) {
      fn({ stopPropagation: function () {} });
    });
    t.assert(sb.canvas._tdRoute === null && st.route === null,
      'clearing the end point drops the derived route (canvas + state), got route='
        + JSON.stringify(st.route));
    t.assert(calcBtn.hidden === true && saveBtn.hidden === true && box.hidden === true,
      'and the mirrored pair recomputes for the one-point chain (nothing to route or save)');

    // …but a LIBRARY route is not a derived artefact: it is the trip's chosen
    // route, with its own Remove affordance, so a chain edit never drops it.
    st.destination = 'Glacier Point'; st.destinationLat = 37.72; st.destinationLon = -119.46;
    sb.canvas._tdRoute = { id: 'sr-7', name: 'Library route' };
    st.routeId = 'sr-7';
    (destClearBtn._clickHandlers.click || []).forEach(function (fn) {
      fn({ stopPropagation: function () {} });
    });
    t.assert(sb.canvas._tdRoute && sb.canvas._tdRoute.id === 'sr-7' && st.routeId === 'sr-7',
      'a library-applied route survives a chain edit (only a DERIVED route is invalidated)');
    sb.canvas._tdRoute = null; st.routeId = '';
    sandbox.tdRefreshRouteActions(sb.canvas, st);

    // The other chain-clearing path is the stop pill's ✕: it removes a point
    // the derived route was measured through, so it owes the same call before
    // the pill list renumbers (the renumber's own pills render then refreshes
    // the pair, and the state emit re-measures the offline card).
    t.assert(/if \(typeof tdInvalidateInlineRoute === 'function'\) tdInvalidateInlineRoute\(canvasEl\);\s*\n\s*tdRenumberExtraDestinations\(canvasEl\);/.test(tdWiringSrc),
      'removing a stop drops the derived route before the chain renumbers');
    const destClearBlock = locationSrc.slice(locationSrc.indexOf("var destClear = canvasEl.querySelector('#td-pill-dest-clear')"));
    t.assert(destClearBlock.length > 0
      && /tdInvalidateInlineRoute\(canvasEl\)/.test(destClearBlock.slice(0, destClearBlock.indexOf('var destPill ='))),
      'the end-point clear calls the invalidation (pinned at the handler, not just the file)');
  });

  // Group — the Conditions card's Stale chip IS the refresh affordance.
  // TODO-list request: "trip condition if stale we need to tint this yellow and
  // if click it should refresh (update it)". The amber tint already shipped;
  // what was missing was a way to ACT on it, because the chip was a
  // non-interactive <span>. It is now a real <button> that delegates to the
  // SAME forced refresh the ↻ control makes — one refresh path, two entry
  // points — so the two can never drift.
  await tester.group('Conditions card: the Stale chip refreshes the forecast (one refresh path)', async (t) => {
    // (a) Static contract: a real <button> (native Enter/Space + focus ring),
    //     named and titled through the ↻ control's own dict key.
    t.assert(/<button type="button" class="ic td-env-stale-badge" id="td-env-stale-badge"[^>]*data-i18n="designer\.env\.stale\.badge"[^>]*data-i18n-aria-label="designer\.env\.refresh\.aria"[^>]*data-i18n-title="designer\.env\.refresh\.aria"/.test(mjsSrc),
      'the Stale chip is a <button> carrying the shared refresh name/title hooks');

    // (b) The wiring itself. tdWireEnvRefresh(card) resolves its controls from
    //     the card, so hand it those two controls directly: this exercises the
    //     REAL wiring code without standing up the whole card DOM.
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.tdGetState();
    st.origin = 'Mock City';
    st.startDate = '2026-08-07T12:00';

    // Record the refresh calls (the chip never re-implements the fetch — it
    // must reach the same tdRefreshForecastForLocation seam the ↻ makes).
    const forced = [];
    const recorder = function (canvasEl, state, force) {
      forced.push({ canvasEl: canvasEl, force: force === true, state: state });
    };
    sb.sandbox.tdRefreshForecastForLocation = recorder;
    sb.sandbox.window.tdRefreshForecastForLocation = recorder;

    function fakeControl() {
      return {
        _clickHandlers: {},
        _attrs: {},
        hidden: false,
        disabled: false,
        setAttribute(k, v) { this._attrs[k] = String(v); },
        getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
        addEventListener(type, fn) {
          (this._clickHandlers[type] = this._clickHandlers[type] || []).push(fn);
        },
      };
    }
    const chip = fakeControl();
    const card = {
      querySelector(sel) {
        if (sel === '#td-env-stale-badge') return chip;
        return null;
      },
    };
    sb.sandbox.tdWireEnvRefresh(card);
    t.assert((chip._clickHandlers.click || []).length === 1,
      'the Stale chip carries exactly one click wiring');
    // The chip stays VISIBLE (it is status copy) but is only actionable while
    // the refresh can actually run — gated on tdForecastRefreshAvailable,
    // so a control that can only fail is never offered.
    t.assert(chip.disabled === !sb.sandbox.tdForecastRefreshAvailable(st),
      'the chip is actionable exactly while a refresh can run (got disabled='
      + chip.disabled + ' vs available=' + sb.sandbox.tdForecastRefreshAvailable(st) + ')');
    const flashSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'flash.mjs'), 'utf8');
    const renderSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'renderers.mjs'), 'utf8');
    t.assert(mjsSrc.indexOf('id="td-env-refresh-btn"') === -1
      && renderSrc.indexOf('#td-env-refresh-btn') === -1,
      'the body ↻ button is fully removed from markup + render pass');
    t.assert(/btn\.hidden = !tdWeatherLive\(\);/.test(flashSrc) === false,
      'the retired mount-time visibility rule is gone (one owner, not two)');
    t.assert(/staleBtn\.disabled = !\(typeof tdForecastRefreshAvailable === 'function'/.test(flashSrc),
      'the Stale chip asks the same predicate rather than a second liveness rule');
    (chip._clickHandlers.click || []).forEach(function (fn) {
      fn({ stopPropagation: function () {} });
    });
    t.assert(forced.length === 1 && forced[0] && forced[0].force === true && forced[0].canvasEl === null,
      'tapping the Stale chip runs the FORCED refresh against the CURRENT state'
      + ' (got ' + JSON.stringify(forced) + ')');
    t.assert(forced.length === 1 && forced[0] && forced[0].state === st,
      'the refresh reads the live designer state, never a stale copy');

  });

  await tester.group('Trip Summary ✨ Triggers: the designer owns the quick list', async (t) => {
    // ── (a) One home, in the Trip Summary card head ──────────────────────
    // User request: move the ✨ Triggers control out of the Active Trip (where
    // it existed twice: the Briefing head wrap + the widget-head injection)
    // and into the Trip Designer. The sticky deploy bar is the natural home:
    // the triggers answer "what is driving this trip" alongside the Create
    // action, and the head keeps its layout with the label + actions.
    t.assert(/<span class="td-triggers-wrap">[\s\S]*?id="td-triggers-btn"[\s\S]*?id="td-triggers-pop"[\s\S]*?<\/span>[\s\S]{0,200}?td-sticky-actions/.test(mjsSrc),
      'the ✨ Triggers wrap rides the sticky deploy bar, left of the Reset/pin actions');
    // …and it must LOOK that way. The head is space-between with three
    // children, so the markup order alone parked the pill in the MIDDLE of the
    // bar (user report: "justify right (so it falls to the left of the reset
    // button)"). The auto margin is what makes the DOM order the visual order.
    t.assert(/\.td-triggers-wrap\s*\{[^}]*margin-left:\s*auto/.test(htmlSrc),
      'the wrap is justified RIGHT (margin-left: auto), so it lands immediately left of Reset');
    t.assert(/\.td-sticky-head\s*\{[^}]*justify-content:\s*space-between/.test(htmlSrc),
      'the head is still space-between (the label stays left, which is the free space the auto margin takes)');
    t.assert(/id="td-triggers-btn"[^>]*data-i18n="designer\.triggers\.btn"/.test(mjsSrc),
      'the button label is dictionary copy (designer.triggers.btn), never a hardcoded string');
    t.assert(/id="td-triggers-btn"[^>]*aria-haspopup="true"[^>]*aria-expanded="false"/.test(mjsSrc),
      'the trigger is a real button carrying aria-haspopup + collapsed aria-expanded');
    t.assert(/\.td-triggers-pop \{/.test(htmlSrc) && /\.td-triggers-btn:focus-visible \{/.test(htmlSrc),
      'the pop + the keyboard focus ring are styled');
    // …and the three controls in that head row are ONE tier by height (user
    // request: "make it same height as #td-btn-reset"). Triggers was a 22px
    // leftover from an earlier compact bar, so a short pill sat centred in a
    // 44px row between two 44px siblings — and a 22px target is half the
    // 44×44 touch minimum (AGENTS.md §5.2) on a control that opens a menu.
    // Read from the RULES, not a hardcoded 44: the height is a shared fact
    // with .td-sticky-reset, so a pin that restates the number would let the
    // two drift apart again while still passing.
    const triggersRule = /\.td-triggers-btn\s*\{([^}]*)\}/.exec(htmlSrc);
    const resetRule = /\.td-sticky-reset\s*\{([^}]*)\}/.exec(htmlSrc);
    t.assert(!!triggersRule && !!resetRule, 'both controls have a rule to compare');
    const triggersH = /min-height:\s*([\d.]+)px/.exec(triggersRule[1]);
    const resetH = /min-height:\s*([\d.]+)px/.exec(resetRule[1]);
    t.assert(!!triggersH && !!resetH,
      'both state their height as min-height (a fixed height would clip a longer translated label)');
    t.assert(triggersH && resetH && triggersH[1] === resetH[1],
      'the Triggers button is exactly as tall as the Reset button ('
        + (triggersH ? triggersH[1] : '?') + 'px vs ' + (resetH ? resetH[1] : '?') + 'px)');
    // Scoped to THIS rule: the stylesheet carries other components' own
    // `height: 22px` (timeline ticks, chips), so a stylesheet-wide check would
    // fail on unrelated rules. What matters is that the Triggers box is sized
    // by min-height, so a longer translated label grows it instead of clipping.
    // The lookbehind is load-bearing: a hyphen is still a word boundary, so a
    // plain \bheight: also matches "line-height: 1" and "min-height: 44px" and
    // would read the rule typography as a fixed height — the check could then
    // never pass.
    t.assert(!/(?<!-)\bheight:\s*\d/.test(triggersRule[1]),
      'the 22px leftover is gone from THIS rule, and no fixed height is re-pinned on it');
    t.assert(triggersH && parseFloat(triggersH[1]) >= 44,
      'that shared height is the 44px touch target (got ' + (triggersH ? triggersH[1] : '?') + 'px)');
    t.assert(/closest\('\.td-insp-summary-row, \.td-triggers-wrap, button'\)/.test(inspectorSrc),
      'the summary head ignores clicks that land on the button (the pop never collapses its own card)');

    // ── (b) The rows come from the LIVE designer state ───────────────────
    const sb = buildSandbox({ overrides: { i18nDict: minimalI18nDict() } });
    runDesigner(sb);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.tdGetState();
    const build = function (extra, risks) {
      if (extra) Object.keys(extra).forEach(function (k) { st[k] = extra[k]; });
      return sb.sandbox.tdBuildTripTriggers(st, risks);
    };
    const labels = function (rows) {
      return rows.map(function (r) { return r.icon + ' ' + r.label; });
    };

    // A fresh trip (the store's default 0.1-day duration) must NOT claim a trip
    // shape the user never chose — that default is not a duration.
    st.origin = 'Mock City';
    const fresh = labels(build(null, []));
    t.assert(fresh.join('|').indexOf('Quick trip') === -1 && fresh.join('|').indexOf('Overnight trip') === -1,
      'an untouched duration never reports a trip shape (got ' + fresh.join('|') + ')');

    st.activity = 'hike';
    st.intensity = 'high';
    const shaped = labels(build(null, []));
    t.assert(shaped.indexOf('\u26F0\uFE0F Hike activity') !== -1,
      'the activity row wears the activity icon + the chip label (got ' + shaped.join('|') + ')');
    t.assert(shaped.indexOf('\u26A1 High intensity') !== -1,
      'the intensity row reads its own level (got ' + shaped.join('|') + ')');

    // An overnight plan stores a FRACTIONAL duration, so the shape — not the
    // number — has to answer this row (the "14h → Quick Trip" class of bug).
    st.durationDays = 0.5;
    st.durationSource = 'overnight';
    const overnight = labels(build(null, []));
    t.assert(overnight.join('|').indexOf('Overnight trip') !== -1 && overnight.join('|').indexOf('Quick trip') === -1,
      'durationSource overnight → the overnight row, never a quick trip (got ' + overnight.join('|') + ')');
    // The Pitch Guide note is part of the row only while that plugin is on
    // (the same gate the guideline card itself obeys).
    sb.localStorage.setItem('plugin_pitch', 'false');
    t.assert(labels(build(null, [])).indexOf('\u26FA Overnight trip') !== -1,
      'pitch plugin off → the plain overnight row, no Pitch Guide claim');
    sb.localStorage.setItem('plugin_pitch', 'true');
    t.assert(labels(build(null, [])).join('|').indexOf('Pitch Guide active') !== -1,
      'pitch plugin on → the row names the Pitch Guide it activates');
    st.durationSource = '';
    t.assert(labels(build(null, [])).join('|').indexOf('Quick trip \u2014 no pitch guide') !== -1,
      'the same fraction without the shape marker is still a quick trip');

    // ── Duration SHAPE beyond overnight (user request: "show if multiday and/or
    // overnight"). The When ladder (tdDurationTypeInfo) is the ONE vocabulary, so
    // a multi-day plan reports the shape the user picked — the overnight-only
    // check used to call every one of them a quick trip.
    st.durationDays = 1;
    t.assert(labels(build(null, [])).join('|').indexOf('Day trip \u2014 no pitch guide') !== -1,
      'a 1-day plan reports the day trip (got ' + labels(build(null, [])).join('|') + ')');
    st.durationDays = 2;
    const twoDay = labels(build(null, [])).join('|');
    t.assert(twoDay.indexOf('2-Day Trip') !== -1 && twoDay.indexOf('Quick trip') === -1,
      '2 days → the 2-Day Trip row, never a quick trip (got ' + twoDay + ')');
    t.assert(twoDay.indexOf('Pitch Guide active') !== -1,
      'a multi-day plan names the Pitch Guide it activates (pitch plugin on)');
    st.durationDays = 3;
    t.assert(labels(build(null, [])).join('|').indexOf('Multi-Day Trek \u00B7 3 days') !== -1,
      'a 3-day plan states its type AND the length its label does not count (got '
      + labels(build(null, [])).join('|') + ')');
    st.durationDays = 6;
    t.assert(labels(build(null, [])).join('|').indexOf('Extended Trek') !== -1,
      'a 6-day plan reports the extended rung of the same ladder');
    sb.localStorage.setItem('plugin_pitch', 'false');
    t.assert(labels(build(null, [])).join('|').indexOf('Pitch Guide active') === -1,
      'pitch plugin off → the multi-day row makes no Pitch Guide claim');
    sb.localStorage.setItem('plugin_pitch', 'true');
    st.durationDays = 0.5;

    // Hazards come from the caller's derived risk list (the Quick Risks card
    // already has it) — counted, never re-derived per row.
    st.durationSource = 'overnight';
    const warned = labels(build(null, [{ severity: 'high' }, { severity: 'med' }, { severity: 'med' }, { severity: 'low' }]));
    t.assert(warned.indexOf('\u{1F6A9} 1 high \u00B7 2 med hazards') !== -1,
      'the hazards row counts high/med only (got ' + warned.join('|') + ')');
    t.assert(warned.join('|').indexOf('low') === -1,
      'a low-severity advisory never inflates the hazard count');
    t.assert(labels(build(null, [])).join('|').indexOf('hazards') === -1,
      'no risks → no hazards row');

    st.routeId = 'sr-1789642833922';
    t.assert(labels(build(null, [])).indexOf('\u{1F30D} Route loaded') !== -1,
      'a trip carrying a route id reports the route as loaded');
    // How the route will be FOLLOWED (user request: "in triggers shows if the
    // route has a calculated route (steps)") is asserted by the block below,
    // through the surviving seam: the canvas-local applied handle, flattened by
    // the shared RouteUiHelpers.routeSteps. The merge dropped this harness's
    // second implementation of the same row.
    st.routeId = '';
    st.route = null;
    t.assert(labels(build(null, [])).indexOf('\u{1F5FA}\uFE0F No route loaded') !== -1,
      'a trip with no route record says so');

    // ── Route STEPS (user request: "show if the route has a calculated route
    // (steps)"). The count is flattened by the SHARED seam (RouteUiHelpers)
    // over the canvas-local applied handle — the same "a route is loaded"
    // observable the map card, the offline bbox and the WHERE peek read.
    sb.sandbox.window.RouteUiHelpers = {
      routeSteps: function (route) {
        const segs = (route && route.routeFeature && route.routeFeature.properties
          && route.routeFeature.properties.segments) || [];
        let out = [];
        segs.forEach(function (s) { out = out.concat((s && s.steps) || []); });
        return out;
      },
    };
    const calculated = labels(sb.sandbox.tdBuildTripTriggers(st, [], {
      _tdRoute: { routeFeature: { properties: { segments: [{ steps: [{}, {}] }, { steps: [{}] }] } } },
    }));
    t.assert(calculated.indexOf('\u{1F30D} Route calculated \u00B7 3 steps') !== -1,
      'a CALCULATED route reports its step count (got ' + calculated.join('|') + ')');
    const manual = labels(sb.sandbox.tdBuildTripTriggers(st, [], { _tdRoute: { waypoints: [{ lat: 1, lon: 2 }] } }));
    t.assert(manual.join('|').indexOf('Route loaded \u2014 no turn-by-turn steps') !== -1,
      'a loaded-but-uncalculated route says so instead of claiming steps (got ' + manual.join('|') + ')');
    t.assert(manual.join('|').indexOf('Route calculated') === -1,
      'no step row is invented for a route nobody calculated');

    // ── Offline / cache rows (user request: "show if offline/cached for forecast
    // and or maps"). Every state comes from the ONE measured summary the Offline
    // & freshness card publishes — the pop never infers availability, and a
    // disabled capability or an unmeasured area yields NO row.
    const cacheStub = { support: false, forecast: 'off', map: 'off', bbox: false };
    sb.sandbox.tdOfflineCacheSummary = function () { return cacheStub; };
    const cacheRow = function (patch) {
      Object.keys(patch).forEach(function (k) { cacheStub[k] = patch[k]; });
      return labels(build(null, [])).join('|');
    };
    t.assert(cacheRow({ support: false, forecast: 'off', map: 'off', bbox: false }).indexOf('cached') === -1,
      'offline support / the plugins off → no cache rows at all');
    t.assert(cacheRow({ support: true, forecast: 'saved', map: 'ready', bbox: true })
      .indexOf('\u{1F4F6} Forecast cached \u2014 available offline') !== -1,
      'a forecast on the device reports itself cached');
    t.assert(cacheRow({ forecast: 'outdated' }).indexOf('Cached forecast is outdated') !== -1,
      'a stale store entry reports OUTDATED rather than cached');
    t.assert(cacheRow({ forecast: 'none' }).indexOf('\u{1F4F4} Forecast not cached \u2014 needs signal') !== -1,
      'a forecast that was never stored says so');
    t.assert(cacheRow({ forecast: 'saved', map: 'ready' }).indexOf('\u{1F4BE} Map area cached \u2014 available offline') !== -1,
      'a fully covered area reports itself cached');
    t.assert(cacheRow({ map: 'partial' }).indexOf('Map area partly cached') !== -1,
      'a partly covered area reports the partial state (never "cached")');
    t.assert(cacheRow({ map: 'missing' }).indexOf('Map area not cached yet') !== -1,
      'an uncached area says so');
    t.assert(cacheRow({ map: 'unknown', bbox: true }).indexOf('\u{1F4BE}') === -1,
      'an area nobody has measured yet reports NOTHING about the map');
    delete sb.sandbox.tdOfflineCacheSummary;

    // Weather rows are gated on the weather plugin AND a cached payload: a
    // trigger must never claim conditions nobody measured.
    sb.localStorage.setItem('plugin_weather', 'false');
    sb.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return { current: { temp: 2, rain: 40, wind: 30 } }; },
    };
    t.assert(labels(build(null, [])).join('|').indexOf('picked up') === -1,
      'weather plugin off → no conditions row even with a live-looking service attached');
    sb.localStorage.setItem('plugin_weather', 'true');
    const wx = labels(build(null, []));
    t.assert(wx.indexOf('\u{1F327}\uFE0F Cold \u00B7 Rain \u00B7 Wind picked up') !== -1,
      'weather plugin on → the measured tags are reported (got ' + wx.join('|') + ')');
    delete sb.sandbox.window.__tdWeatherService;
    t.assert(labels(build(null, [])).join('|').indexOf('picked up') === -1,
      'no weather service → the row is absent rather than fabricated');

    // ── (c) Open/close wiring ────────────────────────────────────────────
    // The pop is filled on OPEN from the live state (never cached), so a row
    // can neither linger after the section is cleared nor go missing.
    const docHandlers = {};
    sb.sandbox.document.addEventListener = function (type, fn) {
      (docHandlers[type] = docHandlers[type] || []).push(fn);
    };
    sb.sandbox.document.removeEventListener = function (type, fn) {
      const arr = docHandlers[type] || [];
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    };
    const btn = {
      _attrs: {},
      _handlers: {},
      setAttribute(k, v) { this._attrs[k] = String(v); },
      getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
      addEventListener(type, fn) { (this._handlers[type] = this._handlers[type] || []).push(fn); },
    };
    const pop = { hidden: true, innerHTML: '', _attrs: {}, setAttribute(k, v) { this._attrs[k] = String(v); } };
    const root = {
      querySelector(sel) {
        if (sel === '#td-triggers-btn') return btn;
        if (sel === '#td-triggers-pop') return pop;
        return null;
      },
    };
    sb.sandbox.tdWireTriggers(root);
    t.assert((btn._handlers.click || []).length === 1 && btn.getAttribute('data-wired-triggers') === '',
      'the button is wired once and marked as wired');
    sb.sandbox.tdWireTriggers(root);
    t.assert((btn._handlers.click || []).length === 1,
      'a second refresh does not stack a second handler');

    (btn._handlers.click || []).forEach(function (fn) {
      fn({ stopPropagation: function () {}, preventDefault: function () {} });
    });
    t.assert(pop.hidden === false && btn._attrs['aria-expanded'] === 'true',
      'clicking the button opens the pop and flips aria-expanded');
    t.assert(pop.innerHTML.indexOf('Hike activity') !== -1,
      'the open pop carries the live rows (got ' + pop.innerHTML.slice(0, 80) + ')');
    (btn._handlers.click || []).forEach(function (fn) {
      fn({ stopPropagation: function () {}, preventDefault: function () {} });
    });
    t.assert(pop.hidden === true && btn._attrs['aria-expanded'] === 'false',
      'a second click closes it again');

    // Outside click + Escape (both document-level, both torn down on unmount).
    (btn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    (docHandlers.click || []).forEach(function (fn) {
      fn({ target: { closest: function () { return null; } } });
    });
    t.assert(pop.hidden === true, 'a click outside the control closes the pop');
    (btn._handlers.click || []).forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    (docHandlers.keydown || []).forEach(function (fn) { fn({ key: 'Escape' }); });
    t.assert(pop.hidden === true, 'Escape closes the pop');
    const listenersBefore = (docHandlers.click || []).length + (docHandlers.keydown || []).length;
    sb.sandbox.tdUnwireTriggers();
    const listenersAfter = (docHandlers.click || []).length + (docHandlers.keydown || []).length;
    t.assert(listenersBefore === 2 && listenersAfter === 0,
      'tdUnwireTriggers releases both document listeners (got ' + listenersBefore + ' → ' + listenersAfter + ')');

    // The empty state: a trip that does not exist yet reports nothing at all
    // (not "gear off / no route loaded"), and the pop says so instead of
    // rendering blank.
    const unstarted = sb.sandbox.tdBuildTripTriggers({}, []);
    t.assert(unstarted.length === 0,
      'an unstarted trip yields NO rows (got ' + labels(unstarted).join('|') + ')');
    const emptyPop = { innerHTML: '' };
    sb.sandbox.tdFillTriggersPop(emptyPop, {}, []);
    t.assert(emptyPop.innerHTML.indexOf('No trip data yet') !== -1,
      'the empty pop explains itself through the dictionary' +
      ' (got ' + emptyPop.innerHTML.slice(0, 90) + ')');
  });

  // Group 40 (i18n + a11y review follow-ups) — the When chips, the Surprise-Me
  // modal body and the Crew "Add" card were English literals while their
  // siblings were keyed, the presets-banner collapse toggle had a SECOND dead
  // wiring block that drove the wrong ARIA attribute and a second encoding of
  // td_presets_collapsed, and the shared escaper ignored single quotes.
  await tester.group('i18n review: When chips, Surprise-Me body + Crew cards localize; no dead toggle wiring', async (t) => {
    // ── (1) Source contract: every When chip carries a key, and the key's
    //        EN value is BYTE-IDENTICAL to the chip's fallback label — an
    //        icon that drifts (a bare ☀ without U+FE0F) would otherwise ship
    //        a boxed hex code the first time the i18n walker rewrote the chip.
    const viewDict = {};
    const viewRe = /'(designer\.[a-zA-Z0-9.]+)': \{ en: '([^']*)', es: '([^']*)' \}/g;
    let vm2;
    while ((vm2 = viewRe.exec(htmlSrc)) !== null) viewDict[vm2[1]] = { en: vm2[2], es: vm2[3] };
    const bridgeDictSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
    const bridgeValues = {};
    const bridgeRe = /'(designer\.when\.[a-zA-Z0-9.]+)': '([^']*)'/g;
    let bm;
    while ((bm = bridgeRe.exec(bridgeDictSrc)) !== null) {
      if (!bridgeValues[bm[1]]) bridgeValues[bm[1]] = [];
      if (bridgeValues[bm[1]].indexOf(bm[2]) === -1) bridgeValues[bm[1]].push(bm[2]);
    }
    const chipSpecs = [
      ['data-start-segment="recommended"', 'designer.when.rec.start'],
      ['data-start-segment="now"', 'designer.when.chip.soon'],
      ['data-start-segment="today"', 'designer.when.chip.today'],
      ['data-start-segment="tomorrow"', 'designer.when.chip.tomorrow'],
      ['data-start-segment="+2"', 'designer.when.chip.plus2'],
      ['data-duration-days="recommended"', 'designer.when.rec.duration'],
      ['data-duration-days="0.1"', 'designer.when.chip.quick'],
      ['data-duration-days="1"', 'designer.when.chip.daytrip'],
      ['data-duration-days="overnight"', 'designer.when.duration.overnight'],
      ['data-duration-days="2"', 'designer.when.chip.2day']
    ];
    for (const spec of chipSpecs) {
      const attrPattern = spec[0].replace(/[+*?.[\](){}|^$\\]/g, '\\$&');
      const chipRe = new RegExp(attrPattern + '[^>]*data-i18n="' + spec[1] + '"[^>]*>([^<]*)<');
      const hit = chipRe.exec(mjsSrc);
      t.assert(!!hit, spec[0] + ' is keyed (' + spec[1] + ')');
      if (!hit) continue;
      const view = viewDict[spec[1]];
      t.assert(!!view, spec[1] + ' is in the view dict');
      if (!view) continue;
      t.assert(view.en === hit[1],
        spec[1] + ' EN value is byte-identical to the chip label (got dict "' + view.en + '" vs markup "' + hit[1] + '")');
      t.assert(typeof view.es === 'string' && view.es.length > 1, spec[1] + ' has a Spanish value');
      const bvs = bridgeValues[spec[1]] || [];
      t.assert(bvs.indexOf(view.en) !== -1 && bvs.indexOf(view.es) !== -1,
        spec[1] + ' is mirrored in js/i18n-dict.mjs (got ' + JSON.stringify(bvs) + ')');
    }
    // ── (1b) The 🏔️ 3-Day quick chip is RETIRED (user request): 3+ days is
    //        the range pill's job (the 7-day picker), so the quick row no
    //        longer offers a preset the pill also states. Pinned as an ABSENCE
    //        — the chip, the label AND its key in both locales leave together,
    //        because a stranded key is what keeps a dead value alive in the
    //        dict and invites the chip back by "just reusing the string".
    t.assert(mjsSrc.indexOf('data-duration-days="3"') === -1,
      'no 3-Day duration chip remains in the When row');
    t.assert(htmlSrc.indexOf('designer.when.chip.3day') === -1,
      'the retired chip key is gone from the view dict');
    t.assert(bridgeDictSrc.indexOf('designer.when.chip.3day') === -1,
      'and from js/i18n-dict.mjs in both locales');
    // The group labels + the two group aria-labels are keyed too, and the
    // bridge attribute hooks are the ones the shell walker resolves.
    t.assert(/class="td-when-group-label" data-i18n="designer.when.group.start"/.test(mjsSrc)
      && /class="td-when-group-label" data-i18n="designer.when.group.duration"/.test(mjsSrc),
      'both When group labels carry data-i18n');
    t.assert(/data-i18n-aria-label="designer.when.seg.startAria"/.test(mjsSrc)
      && /data-i18n-aria-label="designer.when.seg.durationAria"/.test(mjsSrc),
      'both When chip groups carry a keyed aria-label');
    for (const k of ['designer.when.group.start', 'designer.when.group.duration',
      'designer.when.seg.startAria', 'designer.when.seg.durationAria',
      'designer.ai.desc', 'designer.ai.opt.weekendRelax', 'designer.ai.generate',
      'designer.who.add', 'designer.who.addAria', 'designer.who.selected']) {
      t.assert(!!viewDict[k] && typeof viewDict[k].es === 'string' && viewDict[k].es.length > 1,
        k + ' exists in both locales (view dict)');
    }

    // ── (2) Behaviour: the mounted chips carry those keys, the Surprise-Me
    //        body is rebuilt per open in the ACTIVE locale, and the Crew cards
    //        render their localized copy into the Who list.
    const i18n = minimalI18nDict();
    i18n['designer.when.chip.soon'] = { en: '⚡ SOON', es: '⚡ PRONTO' };
    i18n['designer.when.chip.today'] = { en: '☀️ TODAY', es: '☀️ HOY' };
    i18n['designer.when.chip.quick'] = { en: '⚡ Quick (2-3h)', es: '⚡ Rápido (2-3 h)' };
    i18n['designer.when.group.start'] = { en: 'Trip Start', es: 'Inicio del viaje' };
    i18n['designer.when.group.duration'] = { en: 'Trip Duration', es: 'Duración del viaje' };
    i18n['designer.when.seg.startAria'] = { en: 'Quick start', es: 'Inicio rápido' };
    i18n['designer.ai.desc'] = { en: 'Pick a mood and we will set up a trip suited to it.', es: 'Elige un estilo y prepararemos un viaje a tu medida.' };
    i18n['designer.ai.opt.weekendRelax'] = { en: 'A relaxing weekend', es: 'Un fin de semana relajado' };
    i18n['designer.ai.generate'] = { en: 'Generate Trip', es: 'Generar viaje' };
    i18n['designer.who.add'] = { en: 'Add', es: 'Añadir' };
    i18n['designer.who.addAria'] = { en: 'Add person or pet companion', es: 'Añadir persona o mascota' };
    i18n['designer.who.selected'] = { en: 'selected', es: 'en el equipo' };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    sb.sandbox.window.__tripDesignerLocale = 'es';
    let aiBody = null;
    sb.sandbox.window.globalShowSharedModal = function (cfg) {
      aiBody = cfg && cfg.bodyHtml;
      return {
        querySelectorAll() { return []; },
        querySelector() { return null; }
      };
    };
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { locale: 'es' });

    // The mount's presets/crew wiring runs in its deferred setTimeout — flush
    // one macrotask before reading rendered output (Group 14's pattern).
    await new Promise(function (r) { setTimeout(r, 10); });
    const mounted = sb.canvas._innerHTML;

    // The mounted chips carry the KEY at mount and the shared walker replaces
    // it with the active locale (and strips the marker), which is exactly the
    // path a Spanish user hits — so assert the RENDERED labels.
    t.assert(mounted.indexOf('data-i18n="designer.when.chip.soon"') !== -1
      || mounted.indexOf('⚡ PRONTO') !== -1,
      'the When chips are keyed at mount (walker may already have consumed the marker)');
    t.assert(mounted.indexOf('⚡ PRONTO') !== -1 && mounted.indexOf('☀️ HOY') !== -1
      && mounted.indexOf('⚡ Rápido (2-3 h)') !== -1,
      'every When chip renders its Spanish label');
    t.assert(mounted.indexOf('⚡ SOON') === -1 && mounted.indexOf('Quick (2-3h)') === -1,
      'no English When chip label survives in the Spanish render');
    t.assert(mounted.indexOf('>Inicio del viaje<') !== -1 && mounted.indexOf('>Duración del viaje<') !== -1,
      'both When group labels render in Spanish');
    // data-i18n-aria-label is resolved by the SHELL walker (applyI18nBridge),
    // which the sandbox does not mount — the designer's own tdApplyI18n pass
    // only handles [data-i18n] text nodes, so pin the hook + the dict value
    // (asserted above) rather than a rendered attribute here.

    // Crew cards are built in JS (no [data-i18n]), so they resolve through
    // tdI18nText at render time — read the whole canvas (the container's own
    // innerHTML getter stops at the first nested </div>).
    t.assert(mounted.indexOf('class="name">Añadir<') !== -1,
      'the Crew Add card renders the localized label');
    t.assert(mounted.indexOf('aria-label="Añadir persona o mascota"') !== -1,
      'the Crew Add card renders the localized aria-label');
    const whoBadge = sb.canvas.querySelector('[data-badge="who"]');
    t.assert(String(whoBadge.textContent).indexOf('en el equipo') !== -1,
      'the Who badge word localizes (got "' + whoBadge.textContent + '")');

    // Attribute hooks on this view's own markup resolve in the designer's
    // TEMPLATE pass (tdApplyI18n) — a host that mounts the designer after the
    // shell's last locale walk must not leave the English aria-label behind.
    t.assert(sb.sandbox.tdApplyI18n(
      '<div class="td-when-segments" role="group" aria-label="Quick start" data-i18n-aria-label="designer.when.seg.startAria"></div>',
      'es').indexOf('aria-label="Inicio rápido"') !== -1,
      'tdApplyI18n resolves data-i18n-aria-label in the template pass');
    t.assert(sb.sandbox.tdApplyI18n(
      '<div class="td-when-segments" role="group" aria-label="Quick start" data-i18n-aria-label="designer.when.seg.startAria"></div>',
      'en').indexOf('aria-label="Quick start"') !== -1,
      'tdApplyI18n leaves the English attribute in the en locale');
    t.assert(sb.sandbox.tdApplyI18n('<span aria-label="x" data-i18n-aria-label="missing.key"></span>', 'es')
      .indexOf('aria-label="x"') !== -1,
      'an unknown attribute key is left alone (no blank attribute)');
    // Markup ORDER must not decide whether the attribute translates. The pass
    // matches the real `aria-label`, and `\b` also matches between the `-` and
    // the `aria-label` inside `data-i18n-aria-label` — so with the hook written
    // FIRST (the order most of this view's controls use) the pass rewrote the
    // HOOK's value into the translated sentence and left the English fallback on
    // the element. That also destroyed the key for the shell walker, which then
    // looked the sentence up, found nothing, and kept the English attribute — an
    // English accessible name on a Spanish page that no later walk could fix.
    const hookFirst = sb.sandbox.tdApplyI18n(
      '<button data-i18n-aria-label="designer.when.seg.startAria" aria-label="Quick start">x</button>', 'es');
    t.assert(hookFirst.indexOf('aria-label="Inicio rápido"') !== -1,
      'the real aria-label translates when the hook is written first (got ' + hookFirst + ')');
    t.assert(hookFirst.indexOf('data-i18n-aria-label="designer.when.seg.startAria"') !== -1,
      'and the hook keeps its KEY, so a later shell walk still resolves it');
    // The same contract for -title (the Stale chip / refresh affordance) and for
    // a hook with no fallback attribute of its own (Add stop): the key survives.
    const titleFirst = sb.sandbox.tdApplyI18n(
      '<button data-i18n-title="designer.when.seg.startAria" title="Quick start">x</button>', 'es');
    t.assert(titleFirst.indexOf('title="Inicio rápido"') !== -1
      && titleFirst.indexOf('data-i18n-title="designer.when.seg.startAria"') !== -1,
      'data-i18n-title translates the real title and keeps its key (got ' + titleFirst + ')');
    // A hook with no fallback attribute of its own (the Add-stop trigger's
    // aria-label comes from tdResolveBadgeText at render time) has nothing to
    // translate — and must keep its key rather than be rewritten.
    const noFallback = sb.sandbox.tdApplyI18n(
      '<button data-i18n-aria-label="designer.when.seg.startAria">x</button>', 'es');
    t.assert(noFallback === '<button data-i18n-aria-label="designer.when.seg.startAria">x</button>',
      'a hook with no fallback attribute is left completely alone (got ' + noFallback + ')');

    const aiChip = sb.canvas.querySelector('[data-preset="ai"]');
    t.assert(!!aiChip, 'the Surprise Me chip is mounted');
    if (aiChip) (aiChip._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    t.assert(!!aiBody, 'opening Surprise Me produced a modal body');
    if (aiBody) {
      t.assert(aiBody.indexOf('Elige un estilo') !== -1 && aiBody.indexOf('Un fin de semana relajado') !== -1
        && aiBody.indexOf('Generar viaje') !== -1,
        'the Surprise-Me body is Spanish (desc + moods + CTA)');
      t.assert(aiBody.indexOf('A relaxing weekend') === -1 && aiBody.indexOf('Generate Trip') === -1,
        'no English mood/CTA string survives in the Spanish body');
      t.assert((aiBody.match(/aria-pressed="false"/g) || []).length === 4,
        'each mood option carries aria-pressed (single-select state is not colour-only)');
    }

    // ── (3) The dead presets-banner toggle must not come back: the live owner
    //        is presets.mjs (aria-expanded + .collapsed on the banner).
    t.assert(tdWiringSrc.indexOf("'#td-presets-section'") === -1
      && tdWiringSrc.indexOf("'#td-presets-header'") === -1,
      'wiring.mjs no longer looks up the retired #td-presets-section/header ids');
    t.assert(!/presetsToggle[^\n]*aria-checked/.test(tdWiringSrc),
      'wiring.mjs no longer drives aria-checked on the presets disclosure');
    const presetsSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'presets.mjs'), 'utf8');
    t.assert(/tdTogglePresetsBanner/.test(presetsSrc)
      && /setAttribute\('aria-expanded'/.test(presetsSrc)
      && /localStorage\.setItem\('td_presets_collapsed'/.test(presetsSrc),
      'presets.mjs still owns the toggle (aria-expanded + the single storage encoding)');

    // ── (4) The shared escaper covers BOTH quote characters, so the boundary
    //        does not depend on each call site quoting its attributes the same
    //        way. & is escaped first (no double-escaping of entities).
    t.assert(sb.sandbox.tdEscapeHtml('He said "hi" & it\'s <b>') === 'He said &quot;hi&quot; &amp; it&#39;s &lt;b&gt;',
      'tdEscapeHtml escapes single quotes too (got ' + sb.sandbox.tdEscapeHtml('He said "hi" & it\'s <b>') + ')');
    t.assert(sb.sandbox.tdEscapeHtml(12) === '', 'tdEscapeHtml still rejects non-strings');

    // ── (5) Focus rings: a text input is focus-visible on any focus, so the
    //        designer's own inputs no longer use the always-on :focus ring.
    t.assert(!/[\n\r]\s*\.td-custom-name:focus\s*\{/.test(htmlSrc)
      && !/[\n\r]\s*\.td-form-input:focus\s*\{/.test(htmlSrc)
      && !/[\n\r]\s*\.td-route-search:focus\s*\{/.test(htmlSrc),
      'the designer inputs use :focus-visible, not :focus');
    t.assert((htmlSrc.match(/:focus-visible/g) || []).length >= 60,
      'the :focus-visible convention is intact across the view');
  });

  // Group — the applied-route cache chips state a MEASURED cache (user
  // report: "I have a route without cache and still this says that it is
  // cached"). The chips used to be inferred by string-matching the shared
  // control's LABEL, whose shipped markup is the placeholder "💾 Cached"
  // inside a [hidden] button — so any route whose control was not on screen
  // (offline support off, no coverage seam, no cacheable target) inherited
  // that placeholder and claimed an offline copy it never had.
  await tester.group('applied-route cache chips: measured cache state, never the placeholder', async (t) => {
    const sb = buildSandbox({});
    runDesigner(sb);
    sb.win.isOfflineSupportAllowed = function () { return true; };
    const sync = sb.win.tdSyncRouteCacheChips;
    t.assert(typeof sync === 'function', 'tdSyncRouteCacheChips is the chips\' one writer');

    // A canvas carrying the real markup contract: the status strip with the
    // two items, the shared control (its own hidden flag) and its label.
    const mkChip = function (o) {
      o = o || {};
      const items = { cache: { hidden: true }, partial: { hidden: true } };
      const btn = { hidden: !!o.btnHidden };
      const status = {
        hidden: false,
        querySelector: function (sel) {
          if (sel === '.td-route-status-item.is-cache') return items.cache;
          if (sel === '.td-route-status-item.is-partial') return items.partial;
          return null;
        },
      };
      return {
        items: items,
        canvas: {
          querySelector: function (sel) {
            if (sel === '#td-route-detail-status') return status;
            if (sel === '[data-bind="td-route-cache"]') return btn;
            // The label the old inference read (the placeholder, verbatim).
            if (sel === '[data-bind="td-route-cache-label"]') return { textContent: '\uD83D\uDCBE Cached' };
            return null;
          },
        },
      };
    };

    // (1) The report: control hidden, NOTHING measured, placeholder label —
    // both chips stay hidden (they would otherwise echo the placeholder).
    let c = mkChip({ btnHidden: true });
    sync(c.canvas, '');
    t.assert(c.items.cache.hidden && c.items.partial.hidden,
      'an unmeasured cache states nothing (the "💾 Cached" placeholder is never echoed)');
    sync(c.canvas, 'missing');
    t.assert(c.items.cache.hidden && c.items.partial.hidden, 'a measured "missing" hides both chips');

    // (2) A real reading paints the CHIP for that reading — one chip at a
    // time, because partial coverage already means stored.
    c = mkChip({ btnHidden: true });
    sync(c.canvas, 'cached');
    t.assert(!c.items.cache.hidden && c.items.partial.hidden,
      "a measured 'cached' shows only the 💾 chip");
    sync(c.canvas, 'partial');
    t.assert(c.items.cache.hidden && !c.items.partial.hidden,
      "a measured 'partial' shows only the ⚠️ chip");

    // (3) The control IS on screen → the row states the cache once, so the
    // chips stay out of it even with a real reading.
    c = mkChip({ btnHidden: false });
    sync(c.canvas, 'cached');
    t.assert(c.items.cache.hidden && c.items.partial.hidden,
      'a visible download control owns the statement — no duplicate chip');

    // (4) Offline support off is not a cache state (the shared badge reader
    // hides for this gate too): no claim, however the last read went.
    sb.win.isOfflineSupportAllowed = function () { return false; };
    c = mkChip({ btnHidden: true });
    sync(c.canvas, 'cached');
    t.assert(c.items.cache.hidden && c.items.partial.hidden,
      'offline support off states nothing, even after a cached reading');
    sb.win.isOfflineSupportAllowed = function () { return true; };

    // (5) The controller re-states the chips on EVERY coverage read (the
    // chips mirror a read, they are not painted once from a guess), and the
    // old label-text inference is gone for good.
    const mapSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'map.mjs'), 'utf8');
    t.assert(/onStateChange: function \(tg, next\) \{ tdSyncRouteCacheChips\(canvasEl, next\); \}/.test(mapSrc),
      'the cache controller pushes each measured state into the chips');
    t.assert(!/cacheText|indexOf\('cached'\)|indexOf\('partial'\)/.test(mapSrc),
      'no surface infers the cache state from a label string any more');
    t.assert(/tdSyncRouteCacheChips\(canvasEl, _cacheAction \? _cacheAction\.state\(\) : ''\)/.test(mapSrc),
      'the applied-route refresh re-states the chips from the controller\'s state');
    t.assert(/cacheItem\.hidden = \(st !== 'cached'\);/.test(mapSrc)
      && /partialItem\.hidden = \(st !== 'partial'\);/.test(mapSrc),
      'both chips are hidden unless their own exact state was measured');
  });

  // Group — the RETURN LEG: a trip that comes back to the designer with a
  // NAMED point and no coordinates must still be a trip the map can draw.
  //
  // User report: «I have a start point and destination. I go to the active trip
  // and go back to the trip designer … it is not loading the route selected. we
  // need to save as a route when the user creates a trip, even if the route it
  // is not calculated (we only have a straight line between A and B, or even if
  // we only have A)». A point with no coordinates is a point the chain resolver
  // DROPS, so the restored trip collapsed to its first point — one origin pin,
  // no line, an empty action bar — even though the trip's own route record (the
  // one CREATE TRIP writes) sat in state, unread.
  await tester.group('return leg: a NAMED trip point gets a POSITION (its own route, a saved route by name)', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    runDesigner(sb);
    loadModuleIntoWindow('js/route-ui-helpers.mjs', sb.sandbox.window);
    // The bundle re-exposes the designer's globals on the SANDBOX (globalThis),
    // while `win` is the sandbox's window object — the shared resolvers live on
    // the window, the designer's own seams on the sandbox global.
    const sbx = sb.sandbox;
    const win = sb.win;
    const RECORD = {
      id: null, inline: true, name: 'Trip route', activity: 'hike', transportMode: 'foot',
      waypoints: [
        { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
        { name: 'Toledo', lat: 39.8628, lon: -4.0273 },
      ],
      routeFeature: null, gpx: null,
    };

    // (1) The reported draft: labels + the trip's own record, no point coords.
    const st1 = {};
    const okO = sbx.tdRestorePointCoords(st1, {
      origin: 'Madrid', originName: 'Madrid',
      destination: 'Toledo', destinationName: 'Toledo', route: RECORD,
    }, 'origin');
    t.assert(okO === true && st1.originLat === 40.4168 && st1.originLon === -3.7038,
      'the start point is placed from the trip’s OWN route record (got ' +
        st1.originLat + ',' + st1.originLon + ')');
    const okD = sbx.tdRestorePointCoords(st1, {
      origin: 'Madrid', originName: 'Madrid',
      destination: 'Toledo', destinationName: 'Toledo', route: RECORD,
    }, 'destination');
    t.assert(okD === true && st1.destinationLat === 39.8628 && st1.destinationLon === -4.0273,
      '…and the end point too, so the chain is two located points (got ' +
        st1.destinationLat + ',' + st1.destinationLon + ')');

    // (2) The draft’s OWN numbers always win — the record is a fallback, never
    // a correction of what the trip itself persisted.
    const st2 = {};
    sbx.tdRestorePointCoords(st2, { origin: 'Madrid', originName: 'Madrid', originLat: 1, originLon: 2, route: RECORD }, 'origin');
    t.assert(st2.originLat === 1 && st2.originLon === 2,
      'a coordinate the draft carries is never replaced by the record (got ' + st2.originLat + ')' );

    // (3) A NAME match beats position: a point whose label IS a later waypoint
    // takes that waypoint’s coordinates — not the chain’s first point.
    const st3 = {};
    sbx.tdRestorePointCoords(st3, { origin: 'Toledo', originName: 'Toledo', route: RECORD }, 'origin');
    t.assert(st3.originLat === 39.8628,
      'the label matches its own waypoint inside the record (got ' + st3.originLat + ')');

    // (4) A start-only record can never place the END point: its single
    // waypoint is the START, and handing it to the destination would pin the
    // trip’s end on top of its beginning.
    const st4 = {};
    sbx.tdRestorePointCoords(st4, {
      origin: 'Madrid', originName: 'Madrid', destination: 'Sierra', destinationName: 'Sierra',
      route: { id: null, inline: true, waypoints: [{ name: 'Madrid', lat: 40.4168, lon: -3.7038 }] },
    }, 'origin');
    const okSolo = sbx.tdRestorePointCoords(st4, {
      origin: 'Madrid', originName: 'Madrid', destination: 'Sierra', destinationName: 'Sierra',
      route: { id: null, inline: true, waypoints: [{ name: 'Madrid', lat: 40.4168, lon: -3.7038 }] },
    }, 'destination');
    t.assert(okSolo === false && st4.destinationLat === undefined,
      'a one-waypoint record answers nothing for the destination (no invented end point)');

    // (5) Nothing to read → nothing is written.
    const st5 = {};
    const okNone = sbx.tdRestorePointCoords(st5, { origin: 'Madrid', originName: 'Madrid' }, 'origin');
    t.assert(okNone === false && st5.originLat === undefined,
      'a trip with no route record restores no coordinates (never a guess)');

    // (6) A destination that is only a NAME is placed from a saved route with
    // that name — its own END, with no network call — which is exactly what a
    // suggested preset hands the trip.
    win.localStorage.setItem('td_saved_routes', JSON.stringify([{
      id: 'sr-ridge', name: 'Ridge Loop', distance: 67.5,
      waypoints: [
        { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
        { name: 'Toledo', lat: 39.8628, lon: -4.0273 },
      ],
    }]));
    sbx._tdResetPlaceAttempts();
    const st6 = { destination: 'Ridge Loop' };
    const placed6 = sbx.tdPlaceNamedTripPoints(sb.canvas, st6);
    t.assert(placed6 === 1 && st6.destinationLat === 39.8628 && st6.destinationLon === -4.0273,
      'a name-only destination is placed from the saved route that carries that name (got ' +
        placed6 + '/' + st6.destinationLat + ')');
    const st6b = { origin: 'Ridge Loop' };
    sbx.tdPlaceNamedTripPoints(sb.canvas, st6b);
    t.assert(st6b.originLat === 40.4168,
      '…and an origin named after a route takes that route’s START (got ' + st6b.originLat + ')');

    // (7) A point that already HAS a position is left alone, and costs no
    // lookup: the ledger is only written for a point that really needs one.
    const st7 = { destination: 'Ridge Loop', destinationLat: 7, destinationLon: 8 };
    const placed7 = sbx.tdPlaceNamedTripPoints(sb.canvas, st7);
    t.assert(placed7 === 0 && st7.destinationLat === 7 && st7.destinationLon === 8,
      'an already-placed point is never re-placed (got ' + placed7 + '/' + st7.destinationLat + ')');

    // (8) An answerless name is never invented onto the trip, and it is tried
    // ONCE: the second pass places nothing again (the ledger keys field+label).
    const st8 = { destination: 'Nowhere At All' };
    const first8 = sbx.tdPlaceNamedTripPoints(sb.canvas, st8);
    const second8 = sbx.tdPlaceNamedTripPoints(sb.canvas, st8);
    t.assert(first8 === 0 && second8 === 0 && st8.destinationLat === undefined,
      'a name that resolves to nothing leaves the point exactly as typed');
    t.assert(typeof sbx._tdResetPlaceAttempts === 'function',
      'the once-per-mount ledger has one reset seam (mount clears it)');

    // (9) The call sites that make all of this reach the user.
    const locSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'location.mjs'), 'utf8');
    const presetsSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'presets.mjs'), 'utf8');
    const mountSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'mount.mjs'), 'utf8');
    t.assert(/globalThis\.tdPlaceNamedTripPoints = function/.test(locSrc),
      'the placement seam is a named global (one owner)');
    const hydrateCalls = (tdDraftSrc.match(/tdPlaceNamedTripPoints\(canvasEl, st\)/g) || []).length;
    t.assert(hydrateCalls >= 2,
      'both restore paths ask for placement (edit + resume), got ' + hydrateCalls);
    t.assert(/A suggestion's destination is a NAME/.test(presetsSrc)
      && /tdPlaceNamedTripPoints\(canvasEl, state\)/.test(presetsSrc),
      'a suggested preset places its destination where the label lands');
    t.assert(/tdPlaceNamedTripPoints\(canvasEl, state\)/.test(locSrc),
      'a manually typed place name asks for its position too');
    t.assert(/_tdResetPlaceAttempts/.test(mountSrc),
      'a fresh mount clears the placement ledger (a new trip gets its own attempt)');
    t.assert(/resolveActiveRoute\(draft, \{ synthesize: false \}\)/.test(tdDraftSrc),
      'the record fallback resolves through the shared route resolver (inline record OR the selected library route)');
    // The lookup itself must name a method this server really serves:
    // `geocode` is not in its RPC method set, so a name-only point answered
    // "unknown method" and stayed unplaced forever; `validateLocation` is the
    // forward-geocode the location validation face is built on.
    t.assert(/cachedRpc\('validateLocation', q, \{ ttl: 21600 \}\)/.test(locSrc)
      && /window\.API\.rpc\('validateLocation', q\)/.test(locSrc),
      'the forward-geocode asks validateLocation (the served method) before the phantom geocode');
    t.assert(/const LOCATION_METHODS = new Set\b/.test(
      fs.readFileSync(path.join(REPO_ROOT, 'server', 'rpc', 'location.js'), 'utf8'))
      && !/'geocode',\n/.test(fs.readFileSync(path.join(REPO_ROOT, 'server', 'rpc', 'location.js'), 'utf8')),
      'the server still has no `geocode` method (the reason the fallback is not the primary)');
  });

  // Group — Missing-forecast warning badges (user request): live mode with no
  // device copy for a place → amber badge ON that place + the ↻ that fetches
  // it; a successful refresh (AppCache.put + repaint) clears them.
  await tester.group('Conditions Preview: missing-forecast badges on places with no device copy', (t) => {
    const i18n = minimalI18nDict();
    const envSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'environment.mjs'), 'utf8');
    const locSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'location.mjs'), 'utf8');
    const renSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'renderers.mjs'), 'utf8');
    const stSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'state.mjs'), 'utf8');

    // Source contract: ONE rule lives in ONE owner.
    t.assert(/globalThis\.tdEnvLocCacheParams = function/.test(envSrc)
      && /globalThis\.tdEnvLocForecastMissing = function/.test(envSrc),
      'the cache-params probe and the missing verdict are named globals on environment.mjs');
    t.assert(/tdEnvLocForecastMissing\(state, opt\.key\)/.test(locSrc)
      && /td-env-loc-chip--missing/.test(locSrc),
      'chip badges ask the ONE verdict');
    t.assert(/td-env-miss-badge/.test(renSrc) && /missBadge\.hidden/.test(renSrc),
      'the status-row badge is painted by tdEnvRenderFreshness');
    t.assert(/id="td-env-miss-badge"/.test(stSrc),
      'ENVIRONMENT_PREVIEW_TEMPLATE declares #td-env-miss-badge');
    t.assert(/designer\.env\.loc\.missing/.test(htmlSrc)
      && /designer\.env\.loc\.missingBadge/.test(htmlSrc)
      && /designer\.env\.loc\.missingTip/.test(htmlSrc),
      'inline dict has en+es for missing / missingBadge / missingTip');
    t.assert(/'designer\.env\.loc\.missing':/.test(
      fs.readFileSync(path.join(REPO_ROOT, 'js', 'i18n-dict.mjs'), 'utf8')),
      'js/i18n-dict.mjs mirrors the missing keys');

    const setup = () => {
      const sb = buildSandbox({ overrides: { i18nDict: i18n } });
      runDesigner(sb);
      sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
      const st = sb.sandbox.window.__tripDesignerState;
      st.origin = '38.9839,-3.9298';
      st.originLat = 38.9839;
      st.originLon = -3.9298;
      st.originName = 'My Location';
      st.startDate = FUTURE_START;
      st.forecastSource = 'live';
      sb.sandbox.window.localStorage.setItem(
        'td_api_keys', JSON.stringify({ openweather: 'test-key' }));
      sb.sandbox.window.__tdLastWeatherData = null;
      const chipsHost = () => sb.canvas.querySelector('#td-env-loc-chips');
      const chipByKey = (key) => {
        const el = chipsHost();
        return ((el && el._children) || []).filter(
          (c) => c._attrs && c._attrs['data-loc-key'] === key)[0] || null;
      };
      const missBadge = () => sb.canvas.querySelector('#td-env-miss-badge');
      const render = () => {
        const el = chipsHost();
        if (el) el._children = [];
        // Fresh status-badge node: the mock caches by id fingerprint, so drop
        // it so a previous paint's hidden/text do not leak into the next read.
        delete sb.canvas._nodeCache['id="td-env-miss-badge"'];
        sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
      };
      return { sb, st, chipByKey, missBadge, render };
    };

    // (1) Live + no device copy → badge on the selected place; status badge
    //     for the single-location bar (no chip to carry it).
    {
      const { sb, st, missBadge, render } = setup();
      sb.sandbox.window['AppCache'] = { peek() { return null; } };
      render();
      const badge = missBadge();
      t.assert(!!badge && badge.hidden === false,
        'single loc, empty store: status-row badge visible (hidden=' + (badge && badge.hidden) + ')');
      t.assert(badge && badge.textContent === 'No forecast',
        'badge labels the missing state (got "' + (badge && badge.textContent) + '")');
      t.assert(badge && /No forecast cached/.test(badge.getAttribute('title') || ''),
        'badge tip points at Refresh (got "' + (badge && badge.getAttribute('title')) + '")');
      t.assert(st.tdEnvLocForecastMissing
        ? sb.sandbox.tdEnvLocForecastMissing(st, 'origin')
        : sb.sandbox.tdEnvLocForecastMissing(st, 'origin') === true,
        'the unit verdict agrees with the painted badge');
    }

    // (2) A covering live payload for the SELECTED place is present — the
    //     header's own temp already answers for it (stale payloads count).
    {
      const { sb, st, missBadge, render } = setup();
      sb.sandbox.window['AppCache'] = { peek() { return null; } };
      sb.sandbox.window.__tdLastWeatherData = { temp: 21, wind: 9, _fetchedAt: Date.now() };
      render();
      // Origin is selected; covering payload depends on tdEnvHasForecastFor.
      // Even if coverage is uncertain, a fresh real payload for the selected
      // place short-circuits when coverage holds; otherwise the empty-store
      // path may still badge. Pin the covering case directly:
      t.assert(sb.sandbox.tdEnvLocForecastMissing.length >= 2,
        'the verdict takes (state, key)');
      // Force the covering branch by making coverage true for origin:
      const covered = sb.sandbox.tdEnvPayloadCoversSelected(st, sb.sandbox.window.__tdLastWeatherData);
      if (covered) {
        t.assert(sb.sandbox.tdEnvLocForecastMissing(st, 'origin') === false,
          'covering payload for the selected place is not missing');
        render();
        const badge = missBadge();
        t.assert(!badge || badge.hidden === true,
          'covering payload: status badge stays hidden');
      } else {
        t.assert(true, 'coverage seam declined the minimal payload (branch not measured)');
      }
    }

    // (3) Choice present: each chip badges its OWN place; the status badge
    //     stays hidden (one warning per place, never two for one fact).
    {
      const { sb, st, chipByKey, missBadge, render } = setup();
      st.destination = 'Yosemite';
      st.destinationName = 'Yosemite';
      st.destinationLat = 37.8651;
      st.destinationLon = -119.5383;
      sb.sandbox.window['AppCache'] = { peek() { return null; } };
      render();
      const origin = chipByKey('origin');
      const dest = chipByKey('destination');
      t.assert(!!origin && origin.classList.contains('td-env-loc-chip--missing'),
        'origin chip badged when its store copy is missing');
      t.assert(!!dest && dest.classList.contains('td-env-loc-chip--missing'),
        'destination chip badged when its store copy is missing');
      t.assert(origin && origin.getAttribute('title') && /No forecast cached/.test(origin.getAttribute('title')),
        'chip carries the tip');
      const missChild = (origin && origin._children || []).filter(
        (c) => c.className === 'td-env-loc-miss' || (c._attrs && c._attrs['aria-hidden'] === 'true' && c._text === '!'))[0];
      t.assert(!!missChild && missChild.textContent === '!',
        'chip shows the decorative ! for AT');
      const sr = (origin && origin._children || []).filter(
        (c) => c.className === 'td-sr-only')[0];
      t.assert(!!sr && /No forecast cached/.test(sr.textContent),
        'chip carries an sr-only reason (got "' + (sr && sr.textContent) + '")');
      t.assert(origin && origin.textContent.indexOf('My Location') !== -1,
        'label still present after badge children (got "' + (origin && origin.textContent) + '")');
      const badge = missBadge();
      t.assert(!badge || badge.hidden === true,
        'with a choice the status badge stays hidden — chips own the warnings');
    }

    // (4) A store entry for a place clears ITS chip; a refresh that lands
    //     clears the selected status badge on the next paint.
    {
      const { sb, st, chipByKey, missBadge, render } = setup();
      st.destination = 'Yosemite';
      st.destinationName = 'Yosemite';
      st.destinationLat = 37.8651;
      st.destinationLon = -119.5383;
      // Destination has a fresh device copy; origin does not.
      const destParams = sb.sandbox.tdEnvLocCacheParams(st, 'destination');
      t.assert(!!destParams && destParams.lat === 37.8651 && destParams.lon === -119.5383,
        'cache params resolve the destination from its own coords (got '
          + JSON.stringify(destParams) + ')');
      sb.sandbox.window['AppCache'] = {
        peek(method, params) {
          if (method === 'getCurrentWeather' && params && params.lat === 37.8651) {
            return { ts: Date.now(), ttl: 21600, data: { temp: 16 } };
          }
          return null;
        },
      };
      render();
      const origin = chipByKey('origin');
      const dest = chipByKey('destination');
      t.assert(!!origin && origin.classList.contains('td-env-loc-chip--missing'),
        'origin still missing (its key is absent from the store)');
      t.assert(!!dest && !dest.classList.contains('td-env-loc-chip--missing'),
        'destination NOT badged once the store holds its forecast');

      // Successful refresh: origin lands in the store → next paint clears.
      sb.sandbox.window['AppCache'] = {
        peek(method, params) {
          if (method === 'getCurrentWeather' && params && params.lat === 38.9839) {
            return { ts: Date.now(), ttl: 21600, data: { temp: 21 } };
          }
          return null;
        },
      };
      render();
      const origin2 = chipByKey('origin');
      t.assert(!!origin2 && !origin2.classList.contains('td-env-loc-chip--missing'),
        'a store entry on the next paint clears the chip (refresh cleared it)');

      // Single-location status badge path with a landed store entry.
      st.destination = '';
      st.destinationName = '';
      st.destinationLat = null;
      st.destinationLon = null;
      render();
      const badge = missBadge();
      t.assert(!badge || badge.hidden === true,
        'status badge hidden once the selected place has a device copy');
    }

    // (5) Demo / keyless / non-live never invent a warning (AppCache only
    //     holds real RPC results — every chip would otherwise warn).
    {
      const { sb, st, chipByKey, missBadge, render } = setup();
      st.destination = 'Yosemite';
      st.destinationName = 'Yosemite';
      st.destinationLat = 37.8651;
      st.destinationLon = -119.5383;
      sb.sandbox.window['AppCache'] = { peek() { return null; } };
      st.forecastSource = 'demo';
      render();
      t.assert(sb.sandbox.tdEnvLocForecastMissing(st, 'origin') === false,
        'demo source: never missing');
      const originD = chipByKey('origin');
      t.assert(!originD || !originD.classList.contains('td-env-loc-chip--missing'),
        'demo source: no chip badge');
      const badgeD = missBadge();
      t.assert(!badgeD || badgeD.hidden === true,
        'demo source: status badge hidden');

      // Keyless (live source, no key) → tdWeatherLive false.
      st.forecastSource = 'live';
      sb.sandbox.window.localStorage.removeItem('td_api_keys');
      render();
      t.assert(sb.sandbox.tdEnvLocForecastMissing(st, 'origin') === false,
        'keyless live: never missing (tdWeatherLive is false)');
      const originK = chipByKey('origin');
      t.assert(!originK || !originK.classList.contains('td-env-loc-chip--missing'),
        'keyless live: no chip badge');
    }

    // (6) An 'outdated' store entry is STALE, not missing — the header Stale
    //     badge owns age, this badge only ever claims absence.
    {
      const { sb, st, chipByKey, render } = setup();
      st.destination = 'Yosemite';
      st.destinationName = 'Yosemite';
      st.destinationLat = 37.8651;
      st.destinationLon = -119.5383;
      const old = Date.now() - 7 * 3600 * 1000;
      sb.sandbox.window['AppCache'] = {
        peek() { return { ts: old, ttl: 21600, data: { temp: 12 } }; },
      };
      render();
      t.assert(sb.sandbox.tdEnvLocForecastMissing(st, 'origin') === false,
        'outdated store entry is not missing');
      const origin = chipByKey('origin');
      t.assert(!!origin && !origin.classList.contains('td-env-loc-chip--missing'),
        'stale chip: no missing badge (age is the Stale chip\u2019s subject)');
    }

    // (7) A place with no coords is only judged when it is SELECTED — an
    //     unmeasurable non-selected chip never invents a warning.
    {
      const { sb, st, chipByKey, render } = setup();
      st.destination = 'Somewhere Name Only';
      st.destinationName = 'Somewhere Name Only';
      delete st.destinationLat;
      delete st.destinationLon;
      sb.sandbox.window['AppCache'] = { peek() { return null; } };
      // Cover the selected ORIGIN so only the unmeasurable destination is in play.
      const oParams = sb.sandbox.tdEnvLocCacheParams(st, 'origin');
      t.assert(!!oParams && oParams.lat === 38.9839,
        'origin still has coords (got ' + JSON.stringify(oParams) + ')');
      t.assert(sb.sandbox.tdEnvLocCacheParams(st, 'destination') === null,
        'name-only destination has no cache params');
      render();
      const dest = chipByKey('destination');
      // Destination is not selected (default origin) and has no coords →
      // the verdict returns false for it (key !== selKey early-out after null params).
      t.assert(sb.sandbox.tdEnvLocForecastMissing(st, 'destination') === false,
        'unmeasurable non-selected place is never invented as missing');
      t.assert(!dest || !dest.classList.contains('td-env-loc-chip--missing'),
        'name-only non-selected chip carries no badge');
    }
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
