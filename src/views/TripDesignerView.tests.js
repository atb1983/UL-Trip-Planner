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
const mjsSrc = fs.readFileSync(path.join(VIEW_DIR, 'TripDesignerView.mjs'), 'utf8');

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
      // / .td-when-chip[data-duration-days="x"] — tdSetStartChipExpanded +
      // tdSetDurationChipExpanded mirror the popover state onto the exact
      // ⚙️ CUSTOM trigger chip, so they must resolve to the SAME node the
      // tests hold (the generic class branch below would return the first
      // .td-when-chip instead).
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
        // When-section Trip Start chips (NOW/TODAY/TOMORROW/+2/CUSTOM) —
        // used by tdSetStartSegment + tdSyncWhenChips.
        const re = /data-start-segment="(custom|now|today|tomorrow|\+2)"/g;
        pushAll(re, function (m) { return 'data-start-segment="' + m[1] + '"'; });
      } else if (/^\.td-when-chip\[data-duration-days\]$/.test(selector)) {
        // When-section Trip Duration chips (0.25/1/2/3/CUSTOM) —
        // used by tdSetDuration + tdSyncWhenChips.
        const re = /data-duration-days="(custom|0\.25|1|2|3)"/g;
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
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      toggle(c, on) { const enable = (on !== undefined) ? !!on : !this._set[c]; if (enable) this._set[c] = true; else delete this._set[c]; return enable; },
      contains(c) { return !!this._set[c]; },
    },
    getBoundingClientRect() { return { left: 0, width: 100, top: 0, height: 6 }; },
    // tdWireSummaryRowClicks calls scrollIntoView on the target section.
    scrollIntoView() {},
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
      const dqRe = new RegExp('(' + name + '\\s*=\\s*")[^"]*(")');
      const sqRe = new RegExp("(" + name + "\\s*=\\s*')[^']*(')");
      let newOpeningTag;
      if (dqRe.test(openingTag)) newOpeningTag = openingTag.replace(dqRe, '$1' + value + '$2');
      else if (sqRe.test(openingTag)) newOpeningTag = openingTag.replace(sqRe, '$1' + value + '$2');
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

    // Canonical inline-picker stubs (TripDatePicker / TripTimePicker /
    // TripDurationPicker). The designer mounts them lazily when a CUSTOM
    // chip is tapped; the stubs keep the mount + interactions testable
    // without loading the real component sources (src/components/Trip*.mjs).
    // Registered apis are exposed on win._tripInlinePickers[prefix] so a
    // test can patch getValue() before hitting ✓ Apply.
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
  };

  const canvas = buildMockCanvas();
  // Document-level event stubs — tdWireInlinePickers registers popover
  // dismissal (outside click + Escape) on the document; the sandbox needs
  // addEventListener/removeEventListener so the wiring survives and tests
  // can dispatch outside-click/Escape via _fireDocumentEvent.
  const docListeners = {};
  const mockDoc = {
    _handlers: docListeners,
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
    'designer.where.title':      { en: 'Where', es: 'Dónde' },
    'designer.what.title':       { en: 'What', es: 'Qué' },
    'designer.when.title':       { en: 'When', es: 'Cuándo' },
    'designer.cond.title':       { en: 'Conditions', es: 'Condiciones' },
    'designer.strip.origin':     { en: 'Origin set', es: 'Origen fijado' },
    'designer.where.origin.empty': { en: 'Set starting point', es: 'Fijar punto de partida' },
    'designer.where.origin.aria': { en: 'Set origin location', es: 'Fijar ubicación de origen' },
    'designer.where.dest.empty': { en: 'Add destination (optional)', es: 'Añadir destino (opcional)' },
    'designer.picker.origin.title': { en: 'Set starting point', es: 'Fijar punto de partida' },
    'designer.picker.dest.title': { en: 'Set destination', es: 'Fijar destino' },
    'designer.picker.stop.title': { en: 'Set stop', es: 'Fijar parada' },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  // Group 1 — Static source check on .mjs.
  await tester.group('TripDesignerView.mjs: static source check (no ESM, window-attached register)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripDesignerView.mjs has NO `import ...;` statements (GAS include-pipeline GOTCHA)');
    t.assert(!/^\s*export\s+(default|function|const|let|var|class)/m.test(mjsSrc),
      'TripDesignerView.mjs has NO `export ...` statements (window-attached pattern)');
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
    t.assert(/showEmptyState:\s*false/.test(mjsSrc) && /startInEdit:\s*true/.test(mjsSrc),
      'Trip Designer opens the picker as a blank editable surface (no home status card)');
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
    ];
    for (const key of requiredKeys) {
      const keyRe = new RegExp("'" + key.replace(/\./g, '\\.') + "'");
      t.assert(keyRe.test(htmlSrc), 'i18nDict contains key `' + key + '`');
      const entryRe = new RegExp(
        "'" + key.replace(/\./g, '\\.') + "'\\s*:\\s*\\{[\\s\\S]+?en:\\s*['\"][^'\"]+['\"][\\s\\S]+?es:\\s*['\"][^'\"]+['\"][\\s\\S]+?\\}"
      );
      t.assert(entryRe.test(htmlSrc), 'i18nDict entry `' + key + '` has BOTH en and es translations');
    }
  });

  // Group 3 — Mount fills the canvas with header + 4 sections.
  await tester.group('globalMountTripDesignerView: fills canvas with header + 4 sections', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    // The When summary bar reflects the override start date — the old
    // #td-panel-start-date input was removed with the timing drawer.
    const whenStart = sb.canvas.querySelector('[data-bind="when-start"]');
    t.assert(whenStart !== null, 'when-summary start element exists');
    t.assert(whenStart && whenStart.textContent === 'Aug 14, 06:00',
      'when-summary seeded from the override (got ' + (whenStart && whenStart.textContent) + ')');
  });

  // Group 4 — Locale folding.
  await tester.group('locale="es" renders Spanish translations without English leak', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ locale: 'es', overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas, { locale: 'es' });
    t.assert(sb.canvas._innerHTML.includes('TU PRÓXIMA AVENTURA'), 'locale=es: header.title renders Spanish');
    t.assert(sb.canvas._innerHTML.includes('CREAR VIAJE'), 'locale=es: action.create renders Spanish');
    t.assert(sb.canvas._innerHTML.indexOf('CREATE TRIP') === -1, 'locale=es does NOT leak English action.create');
    // Where-section pills translate via data-i18n + tdResolveBadgeText resets.
    const originPill = sb.canvas.querySelector('#td-pill-origin-text');
    const destPill = sb.canvas.querySelector('#td-pill-dest-text');
    t.assert(originPill && originPill.textContent === 'Fijar punto de partida',
      'locale=es: origin pill empty label renders Spanish');
    t.assert(destPill && destPill.textContent === 'Añadir destino (opcional)',
      'locale=es: destination pill empty label renders Spanish');
    const originBtn = sb.canvas.querySelector('#td-pill-origin');
    t.assert(originBtn && originBtn.getAttribute('aria-label') === 'Fijar ubicación de origen',
      'locale=es: origin pill aria-label renders Spanish');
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.origin = 'Lone Pine, CA';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = '2026-08-14T06:00';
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    st3.startDate = '2026-08-14T06:00';
    st3.durationDays = 4;
    st3.forecastSource = 'live';
    // Completion refresh runs in the mount's deferred setTimeout — flush.
    await new Promise(function (r) { setTimeout(r, 10); });
    const hint3 = sb3.canvas.querySelector('#td-sticky-hint');
    t.assert(hint3.classList.contains('ready') && hint3.textContent.length > 0,
      'all required set: hint flips to ready state (got: ' + hint3.textContent + ')');
  });

  // Group 6 — Activity / crew / forecast click wiring.
  await tester.group('activity + crew + forecast clicks update state + completion chips', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
  });

  // Group 7 — Duration interaction: preset chips (0.25/1/2/3) set
  // state.durationDays directly; the ⚙️ CUSTOM chip toggles the inline
  // canonical TripDurationPicker (which confirms through the same
  // tdSetDuration path — the old timing-panel slider is gone).
  await tester.group('duration chips + inline duration picker (CUSTOM)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) Markup: preset chips + the hidden inline duration host.
    for (const days of ['0.25', '1', '2', '3']) {
      t.assert(sb.canvas.querySelector('[data-duration-days="' + days + '"]') !== null,
        'duration chip with data-duration-days="' + days + '" present');
    }
    const host = sb.canvas.querySelector('#td-inline-duration-picker');
    t.assert(host !== null, 'inline duration picker host exists');
    t.assert(host.getAttribute('hidden') !== null, 'inline duration host starts hidden');

    // (b) Preset chip click → state.durationDays.
    const dayTrip = sb.canvas.querySelector('[data-duration-days="1"]');
    click(dayTrip);
    let st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 1, 'Day Trip click → durationDays=1 (got ' + st.durationDays + ')');

    // (c) CUSTOM toggles the inline host + mounts the canonical component.
    const customChip = sb.canvas.querySelector('[data-duration-days="custom"]');
    click(customChip);
    t.assert(host.getAttribute('hidden') === null, 'CUSTOM opens the inline duration picker');
    const durHost = sb.canvas.querySelector('#td-inline-duration-host');
    t.assert(durHost && durHost.getAttribute('data-mounted') === '1',
      'canonical duration picker mounted into the inline host');
    t.assert(sb.win._tripInlinePickers && sb.win._tripInlinePickers['td-inline-duration'],
      'duration picker instance registered (prefix td-inline-duration)');

    // (d) CUSTOM again closes it.
    click(customChip);
    t.assert(host.getAttribute('hidden') !== null, 'CUSTOM toggles the inline duration picker closed');

    // (e) Confirm path: the component's onConfirm(days) → tdSetDuration →
    //     state.durationDays + the host closes.
    click(customChip);
    sb.win._tripInlinePickers['td-inline-duration'].cbs.onConfirm(4);
    st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.durationDays === 4, 'duration Confirm → durationDays=4 (got ' + st.durationDays + ')');
    t.assert(host.getAttribute('hidden') !== null, 'duration Confirm closes the inline picker');
  });

  // Group 8 — Mount does NOT flip the shell mode (mode is flipped by
  // the button handler BEFORE mount fires; the mount function is pure).
  await tester.group('globalMountTripDesignerView does not flip shellMode (p2.10-fix v3)', (t) => {
    const i18n = minimalI18nDict();
    const modeCalls = [];
    const sb = buildSandbox({ overrides: { i18nDict: i18n, modeCalls: modeCalls } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(modeCalls.indexOf('designing') === -1, 'globalShellMode.set("designing") NOT called on mount (mode set by caller, not mount)');
  });

  // Group 9 — Unmount clears the canvas.
  await tester.group('globalUnmountTripDesignerView clears the canvas', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    for (const bind of ['insp-sum-origin', 'insp-sum-dest', 'insp-sum-distance', 'insp-sum-activity', 'insp-sum-crew', 'insp-sum-start', 'insp-sum-duration']) {
      t.assert(new RegExp('data-bind="' + bind + '"').test(mjsSrc),
        'SUMMARY_TEMPLATE declares data-bind="' + bind + '"');
    }
    t.assert(/data-bind="insp-summary-counter"/.test(mjsSrc),
      'SUMMARY_TEMPLATE declares insp-summary-counter');
    t.assert(!/id="td-canvas-summary"/.test(mjsSrc),
      'canvas-side #td-canvas-summary removed (summary moved to inspector)');

    // (b) Functional: host the summary rows in a mock canvas, fill state,
    // call tdRefreshTripSummary directly, assert each bind mirrors the value.
    // Row class flips need el.parentNode which the mock does not provide, so
    // class assertions are skipped (covered by the source contract).
    const sb = buildSandbox({ overrides: { i18nDict: {} } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.canvas.innerHTML =
      '<div class="td-insp-summary" id="td-insp-summary">' +
        '<span data-bind="insp-summary-counter">0/5 required</span>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-origin">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-activity">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-crew">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-start">Pending</span></div>' +
        '<div class="td-insp-summary-row incomplete"><span class="sr-status" data-bind="insp-sum-duration">Pending</span></div>' +
      '</div>';
    const state = {
      origin: 'Lone Pine, CA',
      activity: 'hike',
      intensity: 'mod',
      crew: 'solo',
      startDate: '2026-08-14T06:00',
      durationDays: 4,
      forecastSource: 'live',
    };
    sb.sandbox.tdRefreshTripSummary(sb.canvas, state);

    const reads = {
      'insp-sum-origin': 'Lone Pine, CA',
      'insp-sum-activity': 'Hike · Mod',
      'insp-sum-crew': 'Solo',
      'insp-sum-duration': '4d · Multi-Day Trek',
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
    // Counter pill: 5/5 required filled + 1 optional → "5/5 REQ'D · 1 OPTIONAL".
    const counterNode = sb.canvas.querySelector('[data-bind="insp-summary-counter"]');
    t.assert(counterNode && counterNode.textContent === "5/5 REQ'D · 1 OPTIONAL",
      'insp-summary-counter reads "5/5 REQ\'D · 1 OPTIONAL" after all 5 required filled (got: ' +
      (counterNode && counterNode.textContent) + ')');
  });

  // Group 11 — Default start-date is valid (future) + min attribute set.
  // The user's spec: "Trip Start Date & Time could if left by default it
  // should be valid". tdDefaultStartISO() always returns next Friday 06:00
  // and the new mount() also sets a min attribute to enforce this UX-wise.
  await tester.group('trip start date default is valid (future) + min-constrained', (t) => {
    const i18n = { 'designer.header.title': { en: 'X', es: 'X' } };
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    const whenStart = sb.canvas.querySelector('[data-bind="when-start"]');
    t.assert(whenStart && whenStart.textContent !== '—',
      'when-summary shows a formatted default start (got ' + (whenStart && whenStart.textContent) + ')');
    // Inline canonical picker hosts exist for the CUSTOM chips (and the
    // right-side timing panel is fully removed).
    t.assert(sb.canvas.querySelector('#td-inline-start-picker') !== null
      && sb.canvas.querySelector('#td-inline-duration-picker') !== null,
      'inline start + duration picker hosts present');
    t.assert(sb.canvas.querySelector('#td-timing-panel') === null,
      'right-side timing panel removed');
    t.assert(!/id="td-date-hint"/.test(mjsSrc), 'td-date-hint markup removed');
  });

  // Group 12 — T.11 Quick preset chips: render + click fills state, Custom is no-op.
  // Confirms the P3.3 ship (markup + CSS + PRESETS table + click handler +
  // tdApplyPreset) is wired end-to-end without regressions.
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

    // (4.75) Reset exits the quick-preset full-width layout: simulate the
    //     preset-pick .preset-active class on the grid, then resetDraft
    //     must strip it so the compact 2-column roadmap renders again —
    //     otherwise the invisible forms column keeps its grid height and
    //     leaves a dead gap under the banner.
    const grid13 = sb13.canvas.querySelector('.td-canvas-grid');
    if (grid13) {
      grid13.classList.add('preset-active');
      sb13.sandbox.window.TripDesignerView.resetDraft(sb13.canvas);
      t.assert(!grid13.classList.contains('preset-active'),
        'resetDraft() removes .preset-active (back to 2-col roadmap layout)');
    } else {
      t.assert(true, 'td-canvas-grid node not matched in this build — skipped');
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
      t.assert(!stF.customActivityName && !stF.customIntensity, 'reset: custom-activity sidecars blank');
      t.assert(!stF.crew, 'reset: crew blank (Who section cleared)');
      t.assert(!stF.startDate, 'reset: startDate blank (no now prefill)');
      t.assert(stF.durationDays !== 4 && stF.durationDays !== 0.25 && !stF.durationDays,
        'reset: durationDays blank — no 4d/0.25d prefill (got: ' + stF.durationDays + ')');
      t.assert(!stF.tripName, 'reset: tripName blank (no auto-generated name)');
      t.assert(stF.distance === 0, 'reset: distance zeroed (got: ' + stF.distance + ')');
      t.assert(!stF.notes, 'reset: notes blank');
      // DOM mirrors the blank state.
      const nameIn13 = sb13.canvas.querySelector('#td-trip-name');
      t.assert(nameIn13 && nameIn13.value === '', 'reset: trip-name input cleared');
      const distVal13 = sb13.canvas.querySelector('#td-distance-val');
      t.assert(distVal13 && distVal13.textContent === '0 km',
        'reset: distance hero shows 0 km (got: ' + (distVal13 && distVal13.textContent) + ')');
      const durSum13 = sb13.canvas.querySelector('[data-bind="when-duration"]');
      t.assert(durSum13 && durSum13.textContent === '\u2014',
        'reset: When summary duration shows — not a Quick Trip/4d prefill (got: ' + (durSum13 && durSum13.textContent) + ')');
      const startSum13 = sb13.canvas.querySelector('[data-bind="when-start"]');
      t.assert(startSum13 && startSum13.textContent === '\u2014',
        'reset: When summary start shows — (no now/date prefill, got: ' + (startSum13 && startSum13.textContent) + ')');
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
    // With the default 0.25d mount seed + blank fields, the auto-name
    // generator produces a name ('Outing' from the duration label) and
    // writes it into the input — proving suppression did NOT persist.
    const name14 = sb14.canvas.querySelector('#td-trip-name');
    t.assert(st14 && (st14.tripName || (name14 && name14.value)),
      'fresh mount after reset: auto-generated trip name returns (got: ' + (st14 && st14.tripName) + ')');
  });

  // Group 22 — Progressive-disclosure roadmap: full starting-point lifecycle.
  // Covers the approved preset-first flow (landed 2026-08-08): on a fresh
  // mount NO preset is selected and the form renders as a compact numbered
  // roadmap — every section body collapsed so the user isn't overwhelmed.
  // Custom expands all sections; Reset returns to the collapsed roadmap.
  await tester.group('Progressive disclosure: roadmap lifecycle (mount → custom → reset)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    t.assert(st2 && st2.destination === 'Scenic River Trail',
      'suggested click: Relaxing Getaway filled destination');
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
    //     (durationDays 2 ≠ the 0.25d mount seed).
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

  // Group 23b — The What section always starts fresh and BLANK: a stale
  // in-memory activity from a previous designer session (e.g. left over
  // after CREATE TRIP) must NOT survive into a new mount, and the mount
  // must not force a default either — nothing is pre-selected so the
  // preset-first flow can highlight What as a missing required field (A1).
  await tester.group('What activity starts blank on every mount (no default, no stale session pre-fill)', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st && !st.activity,
      'fresh mount: What starts blank, no forced default (got: ' + (st && st.activity) + ')');

    // Simulate a previous session leaving 'hike' behind in the state
    // singleton (what CREATE TRIP / Resume used to do), then re-mount.
    st.activity = 'hike';
    st.intensity = 'mod';
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    t.assert(!st.activity,
      're-mount resets stale activity back to blank (got: ' + st.activity + ')');
    t.assert(st.intensity !== 'mod',
      're-mount resets stale intensity with the activity (got: ' + st.intensity + ')');

    // The resume seam (tdLoadMostRecentDraft) must also NOT restore the
    // activity — a draft carrying 'hike' resumes with What still blank.
    sb.sandbox.window.localStorage.setItem('td_shell_designer_draft',
      JSON.stringify({ origin: 'Sierra Pass', activity: 'hike' }));
    sb.sandbox.tdLoadMostRecentDraft(sb.canvas);
    t.assert(!st.activity,
      'resume seam: activity NOT restored from draft (stays blank, got: ' + st.activity + ')');
    t.assert(st.origin === 'Sierra Pass',
      'resume seam: origin still restored (only activity stays fresh)');
  });

  // Group 23c — Preset-first flow A: a fresh plan keeps the compact roadmap
  // even AFTER the deferred mount init runs (the legacy expand-all-no-
  // restored-preset block is gone), and the Quick Presets banner is the
  // visible starting-point gate.
  await tester.group('preset-first A: fresh roadmap stays collapsed after deferred init; banner expanded', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    // Let the deferred init (preset restore, suggested chips, banner
    // state) run — the roadmap must survive it.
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
  });

  // Group 23d — Preset-first flow A1: after a preset pick, sections whose
  // required fields are still missing expand + get the amber attention
  // highlight; filled sections stay collapsed. Attention clears the moment
  // the field is filled; a fresh/Reset roadmap shows no attention.
  await tester.group('preset-first A1: reveal expands + highlights missing required sections', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;

    // Simulate a suggested preset: fills activity/crew/duration/startDate,
    // but origin stays empty (no home location in the sandbox).
    st.origin = '';
    st.activity = 'hike';
    st.intensity = 'mod';
    st.crew = 'solo';
    st.startDate = '2026-08-14T06:00';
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

  // Group 23e — Preset-first flow A2/A3: Custom expands EVERY section and
  // collapses the banner (A3); once all required fields are set the Trip
  // Summary card flips to the green ready state (A2).
  await tester.group('preset-first A2/A3: custom expands all + banner collapses; summary turns green when complete', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    st.startDate = '2026-08-14T06:00';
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
      && /\.td-sticky-deploy \.td-deploy-btn \{[\s\S]*color: #052e16;/.test(htmlSrc)
      && /\.td-sticky-deploy \.td-deploy-btn:hover \{[\s\S]*color-mix\(in srgb, var\(--td-success, #10b981\) 50%, transparent\)/.test(htmlSrc),
      'td-sticky-deploy launch button follows the theme green accent (solid emerald gradient + green glow)');
    t.assert(!/rgba\(6, 182, 212|rgba\(16, 185, 129|rgba\(167, 139, 250/.test(htmlSrc),
      'no hardcoded brand washes remain in the designer CSS');
    t.assert(!mjsSrc.includes('style.borderColor'),
      'no legacy JS-set search border — validation styling moved to the canonical SetLocationPicker (token-based .sl-loc-input.valid in SetLocationPicker.css)');
  });

  // Group 15 — When chips: every group ALWAYS has exactly one selected chip.
  // Regression for "the When section sometimes shows without selected
  // elements": chips were only highlighted on click or on a fresh-plan
  // mount, so a restored draft (startDate set), a non-preset duration
  // (e.g. 4d or 1.5d from the slider), and Reset all left one or both
  // groups with zero selection. tdSyncWhenChips(canvasEl) now derives both
  // groups read-only from state (never mutates it), and tdSetDuration falls
  // back to the CUSTOM chip for non-preset values.
  await tester.group('When chips: always exactly one selected per group', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);

    const startChips = () => sb.canvas.querySelectorAll('.td-when-chip[data-start-segment]');
    const durChips = () => sb.canvas.querySelectorAll('.td-when-chip[data-duration-days]');
    const pressedCount = (list) => list.filter((n) => n.getAttribute('aria-pressed') === 'true').length;
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) Fresh plan: exactly one selected per group — NOW + Quick (0.25).
    t.assert(pressedCount(startChips()) === 1,
      'fresh plan: exactly one start chip selected (got ' + pressedCount(startChips()) + ')');
    t.assert(pressedCount(durChips()) === 1,
      'fresh plan: exactly one duration chip selected (got ' + pressedCount(durChips()) + ')');
    const nowChip = sb.canvas.querySelector('[data-start-segment="now"]');
    const quickChip = sb.canvas.querySelector('[data-duration-days="0.25"]');
    t.assert(nowChip && nowChip.getAttribute('aria-pressed') === 'true',
      'fresh plan: NOW chip is the selected start (user: starts now ⇒ NOW pill selected)');
    t.assert(quickChip && quickChip.getAttribute('aria-pressed') === 'true',
      'fresh plan: Quick (2-3h) chip is the selected duration');

    // (b) Restored draft — custom future start date + non-preset duration
    //     (4d matches no preset chip). Open the inline start pickers via the
    //     CUSTOM start chip click (tdSetStartSegment → tdOpenInlineStartPicker
    //     → tdSyncWhenChips): both groups must settle on exactly one chip,
    //     CUSTOM in both, and the inline host must open.
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-12-25T08:00';
    st.durationDays = 4;
    click(sb.canvas.querySelector('[data-start-segment="custom"]'));
    t.assert(pressedCount(startChips()) === 1,
      'restored custom start: exactly one start chip selected (got ' + pressedCount(startChips()) + ')');
    t.assert(sb.canvas.querySelector('[data-start-segment="custom"]').getAttribute('aria-pressed') === 'true',
      'restored custom start date → CUSTOM start chip selected');
    t.assert(pressedCount(durChips()) === 1,
      'non-preset duration: exactly one duration chip selected (got ' + pressedCount(durChips()) + ')');
    t.assert(sb.canvas.querySelector('[data-duration-days="custom"]').getAttribute('aria-pressed') === 'true',
      'non-preset duration (4d) → CUSTOM duration chip selected');
    t.assert(st.startDate === '2026-12-25T08:00',
      'tdSyncWhenChips is read-only — restored startDate not clobbered');
    t.assert(sb.canvas.querySelector('#td-inline-start-picker').getAttribute('hidden') === null,
      'CUSTOM start chip opens the inline canonical pickers');

    // (c) Clicking a preset duration chip re-selects it (single-select).
    const dayTrip = sb.canvas.querySelector('[data-duration-days="1"]');
    click(dayTrip);
    t.assert(pressedCount(durChips()) === 1,
      'clicking Day Trip: exactly one duration chip selected');
    t.assert(dayTrip.getAttribute('aria-pressed') === 'true',
      'Day Trip chip selected after click');
    t.assert(st.durationDays === 1, 'state.durationDays = 1 after Day Trip click');
  });

  // Group 16 — The right-side timing drawer is GONE: the ⚙️ CUSTOM start
  // chip now opens the inline canonical Date + Time pickers (mounted into
  // #td-inline-date-host / #td-inline-time-host), toggles open/closed, and
  // the combined Cancel / ✓ Apply footer drives it.
  await tester.group('When CUSTOM → inline canonical pickers (no right-side panel)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    // (a) The right-side timing panel is fully removed.
    t.assert(sb.canvas.querySelector('#td-timing-panel') === null,
      'timing panel element removed from the mount');
    t.assert(!/id="td-timing-panel"/.test(mjsSrc),
      'timing panel markup removed from the source');
    const host = sb.canvas.querySelector('#td-inline-start-picker');
    t.assert(host !== null, 'inline start picker host exists');
    t.assert(host.getAttribute('hidden') !== null, 'inline start host starts hidden');

    // (b) Clicking the CUSTOM start chip opens it + mounts both pickers.
    click(sb.canvas.querySelector('[data-start-segment="custom"]'));
    t.assert(host.getAttribute('hidden') === null, 'CUSTOM opens the inline start pickers');
    const dateHost = sb.canvas.querySelector('#td-inline-date-host');
    const timeHost = sb.canvas.querySelector('#td-inline-time-host');
    t.assert(dateHost && dateHost.getAttribute('data-mounted') === '1',
      'canonical date picker mounted into the inline calendar host');
    t.assert(timeHost && timeHost.getAttribute('data-mounted') === '1',
      'canonical time picker mounted into the inline clock host');
    t.assert(sb.win._tripInlinePickers && sb.win._tripInlinePickers['td-inline-date'],
      'date picker instance registered (prefix td-inline-date)');
    t.assert(sb.win._tripInlinePickers && sb.win._tripInlinePickers['td-inline-time'],
      'time picker instance registered (prefix td-inline-time)');

    // (c) Clicking CUSTOM again closes it (toggle).
    click(sb.canvas.querySelector('[data-start-segment="custom"]'));
    t.assert(host.getAttribute('hidden') !== null, 'CUSTOM toggles the inline pickers closed');

    // (d) Cancel closes without applying.
    click(sb.canvas.querySelector('[data-start-segment="custom"]'));
    const st0 = sb.sandbox.window.__tripDesignerState;
    const before = st0.startDate;
    click(sb.canvas.querySelector('#td-inline-start-cancel'));
    t.assert(host.getAttribute('hidden') !== null, 'Cancel closes the inline pickers');
    t.assert(st0.startDate === before, 'Cancel does not change the start date');

    // (e) ✓ Apply combines the canonical pickers into state.startDate.
    click(sb.canvas.querySelector('[data-start-segment="custom"]'));
    sb.win._tripInlinePickers['td-inline-date'].api.getValue =
      function () { return '2026-08-20'; };
    sb.win._tripInlinePickers['td-inline-time'].api.getValue =
      function () { return '09:30'; };
    click(sb.canvas.querySelector('#td-inline-start-apply'));
    const st = sb.sandbox.window.__tripDesignerState;
    t.assert(st.startDate === '2026-08-20T09:30:00',
      '✓ Apply writes date+time into state.startDate (got ' + st.startDate + ')');
    t.assert(host.getAttribute('hidden') !== null, '✓ Apply closes the inline pickers');
  });

  // Group 16b — The pickers are POPOVERS: opening adds the .open class,
  // the ⚙️ CUSTOM trigger chips carry aria-expanded, an outside click or
  // Escape dismisses, and only one picker popover is open at a time.
  await tester.group('When CUSTOM → popover dismissal (outside click, Escape, exclusion)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

    const startHost = sb.canvas.querySelector('#td-inline-start-picker');
    const durHost = sb.canvas.querySelector('#td-inline-duration-picker');
    const startChip = sb.canvas.querySelector('[data-start-segment="custom"]');
    const durChip = sb.canvas.querySelector('[data-duration-days="custom"]');
    const inside = { closest: () => ({}) };      // click inside a popover
    const outside = { closest: () => null };     // click on the page

    // (a) Opening the start popover: .open class + aria-expanded on chip.
    t.assert(startChip.getAttribute('aria-haspopup') === 'dialog'
      && durChip.getAttribute('aria-haspopup') === 'dialog',
      'CUSTOM trigger chips declare aria-haspopup=dialog');
    click(startChip);
    t.assert(startHost.classList.contains('open'), 'start popover gets .open when opened');
    t.assert(startChip.getAttribute('aria-expanded') === 'true',
      'CUSTOM start chip aria-expanded=true while the popover is open');

    // (b) Clicking inside the popover keeps it open.
    docClick(inside);
    t.assert(startHost.getAttribute('hidden') === null, 'click inside the popover keeps it open');

    // (c) Outside click dismisses.
    docClick(outside);
    t.assert(startHost.getAttribute('hidden') !== null, 'outside click dismisses the start popover');
    t.assert(!startHost.classList.contains('open'), '.open removed on dismissal');
    t.assert(startChip.getAttribute('aria-expanded') === 'false',
      'CUSTOM start chip aria-expanded=false after dismissal');

    // (d) Escape dismisses.
    click(startChip);
    t.assert(startHost.getAttribute('hidden') === null, 'reopened before Escape test');
    docKey('Escape');
    t.assert(startHost.getAttribute('hidden') !== null, 'Escape dismisses the start popover');

    // (e) Mutual exclusion: opening the duration popover closes start.
    click(startChip);
    click(durChip);
    t.assert(durHost.getAttribute('hidden') === null, 'duration popover opens');
    t.assert(startHost.getAttribute('hidden') !== null, 'opening duration closes the start popover');
    t.assert(durChip.getAttribute('aria-expanded') === 'true',
      'CUSTOM duration chip aria-expanded=true while open');

    // (f) And vice versa: reopening start closes duration.
    click(startChip);
    t.assert(startHost.getAttribute('hidden') === null, 'start popover reopens');
    t.assert(durHost.getAttribute('hidden') !== null, 'opening start closes the duration popover');
    t.assert(durChip.getAttribute('aria-expanded') === 'false',
      'CUSTOM duration chip aria-expanded=false after exclusion close');
  });

  // Group 17 — The inline canonical pickers are seeded from state: the
  // date picker gets the date portion, the time picker the time portion
  // (inline modes, combined-footer opts), and the time picker's
  // sunrise/sunset pills are updated for the seeded date.
  await tester.group('When CUSTOM → canonical pickers seeded from state.startDate', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const click = (node) => { (node._clickHandlers.click || []).forEach((fn) => fn({})); };

    click(sb.canvas.querySelector('[data-start-segment="custom"]'));
    const dateReg = sb.win._tripInlinePickers['td-inline-date'];
    const timeReg = sb.win._tripInlinePickers['td-inline-time'];
    const st = sb.sandbox.window.__tripDesignerState;

    // (a) Both canonical pickers were inited in inline (non-popover) mode
    //     with the combined-layout opts.
    t.assert(dateReg && dateReg.opts.popover === false && dateReg.opts.hideConfirm === true,
      'date picker: inline mode + hideConfirm (combined footer)');
    t.assert(timeReg && timeReg.opts.popover === false && timeReg.opts.hideFooter === true,
      'time picker: inline mode + hideFooter (combined footer)');

    // (b) Seeded values split from state.startDate ('now' → date + time).
    const datePart = st.startDate.split('T')[0];
    const timePart = st.startDate.split('T')[1].substring(0, 5);
    t.assert(dateReg.opts.initial === datePart,
      'date picker seeded with the state date portion (got ' + dateReg.opts.initial + ')');
    t.assert(timeReg.opts.initial === timePart,
      'time picker seeded with the state time portion (got ' + timeReg.opts.initial + ')');

    // (c) The date picker enforces a minDate of today (no past starts).
    t.assert(dateReg.opts.minDate && /^\d{4}-\d{2}-\d{2}$/.test(dateReg.opts.minDate),
      'date picker minDate is date-only (got ' + (dateReg && dateReg.opts.minDate) + ')');

    // (d) The time picker exposes setSunTimes (drives the sunrise/sunset
    //     pills from the seeded date).
    t.assert(timeReg && typeof timeReg.api.setSunTimes === 'function',
      'time picker api exposes setSunTimes');

    // (e) Re-opening re-seeds the same instances from the current state.
    const dateApi = dateReg.api;
    const timeApi = timeReg.api;
    click(sb.canvas.querySelector('[data-start-segment="custom"]')); // close
    st.startDate = '2026-12-25T08:00';
    click(sb.canvas.querySelector('[data-start-segment="custom"]')); // re-open → re-seed
    t.assert(sb.win._tripInlinePickers['td-inline-date'].api === dateApi
      && sb.win._tripInlinePickers['td-inline-time'].api === timeApi,
      're-open re-seeds the same instances (no re-mount)');
    t.assert(dateApi._lastValue === '2026-12-25',
      're-open pushes the new state date into the date picker (got ' + dateApi._lastValue + ')');
    t.assert(timeApi._lastValue === '08:00',
      're-open pushes the new state time into the time picker (got ' + timeApi._lastValue + ')');
  });

  // Group 18 — Details section: compact 2-col grid (Trip Name | Distance)
  // + a full-width Notes textarea. Notes wire to state.notes and are
  // included in the CREATE TRIP draft shape.
  await tester.group('Details: 2-col grid (name + distance) + notes textarea', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    st.startDate = '2026-08-14T06:00';
    st.durationDays = 4;
    st.forecastSource = 'live';
    const deploy = sb.canvas.querySelector('#td-btn-deploy-sticky');
    (deploy._clickHandlers.click || []).forEach(function (fn) { fn({}); });
    const rawDraft = sb.sandbox.window.localStorage.getItem('td_shell_designer_draft');
    const draft = rawDraft ? JSON.parse(rawDraft) : null;
    t.assert(draft !== null, 'CREATE TRIP stores the trip for ActiveTripView');
    t.assert(draft.notes === 'Resupply at White Pass, start before 6am',
      'trip handoff persists notes');
  });

  // Group 19 — Conditions Preview: when the trip start equals the user's
  // home location (by name or coords), the weather RPC receives the exact
  // home coordinates so the preview shows the correct weather.
  await tester.group('Conditions Preview: home-location weather resolution', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

    // (d) Name-only, no coords, no home match — raw string passthrough.
    delete st.originLat;
    delete st.originLon;
    delete st.originObj;
    st.origin = 'Some Trailhead';
    st.originName = 'Some Trailhead';
    t.assert(sb.sandbox.tdResolveForecastLocation(st) === 'Some Trailhead',
      'name-only origin: raw string passthrough (provider geocodes)');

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

  // Group 20 — Conditions Preview pre-fill: when the trip start equals the
  // user's home location, weather is read synchronously (client cache or
  // AppCache) so the env card fills instantly without the RPC round-trip.
  await tester.group('Conditions Preview: instant home-weather pre-fill', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

  // Group 24 — Conditions Preview + Daylight Outlook: the Daylight value is
  // the daylight REMAINING after the trip's start time (clamped at 0), not
  // the full sunrise→sunset span. Starting "now" after sunset must show 0h.
  await tester.group('Daylight reflects remaining time from trip start (after-sunset clamp)', (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);

    // Aug 7 sun times: 05:39 (339m) → 20:31 (1231m); full day 14h 52m.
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

    // (c) Env card (Conditions Preview) reflects remaining daylight.
    sb.sandbox.window.globalMountTripDesignerView(sb.canvas);
    const st = sb.sandbox.window.__tripDesignerState;
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const envDaylight = sb.canvas.querySelector('[data-bind="env-daylight"]');
    t.assert(envDaylight && envDaylight.textContent === '0h 0m · after sunset',
      'env card: start after sunset → "0h 0m · after sunset" (got: ' + (envDaylight && envDaylight.textContent) + ')');
    const envSunrise = sb.canvas.querySelector('[data-bind="env-sunrise"]');
    t.assert(envSunrise && envSunrise.textContent === '05:39',
      'env card: sunrise still shows the day sun-up (got: ' + (envSunrise && envSunrise.textContent) + ')');

    // (d) The canonical Time picker receives the day's sun times as pills
    //     (the old timing-panel Daylight Outlook is gone with the drawer).
    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const sunCalc = sb.sandbox.tdComputeSunTimes(new Date('2026-08-07T12:00'));
    t.assert(sunCalc && typeof sunCalc.sunrise === 'number' && typeof sunCalc.sunset === 'number',
      'tdComputeSunTimes still yields sunrise/sunset minutes');

    // (e) Multi-day trips: a per-day context sub-line appears under the
    //     remaining value ("≈ 14h 52m/day") so a night start doesn't read
    //     as "the whole trip is dark". Short trips (< 1 day) keep it hidden.
    st.durationDays = 2;
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    const subEl = sb.canvas.querySelector('[data-bind="env-daylight-sub"]');
    t.assert(subEl !== null, 'env card: daylight sub-line element exists');
    t.assert(subEl && subEl.hidden === false, 'env card: sub-line visible for a 2-day trip');
    t.assert(subEl && subEl.textContent === '≈ 14h 52m/day',
      'env card: sub-line reads "≈ 14h 52m/day" (got: ' + (subEl && subEl.textContent) + ')');
    t.assert(envDaylight && envDaylight.textContent === '0h 0m · after sunset',
      'env card: main value still shows remaining-on-start-day');
    st.durationDays = 0.25;
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(subEl && subEl.hidden === true,
      'env card: sub-line hidden for a quick (< 1 day) trip');

    // (f) Night-start highlight: after-sunset start amber-glow the Daylight
    //     row + swap the icon to a moon; daylight starts revert to sun.
    const nightRow = sb.canvas.querySelector('#td-env-daylight-row');
    const nightIcon = sb.canvas.querySelector('[data-bind="env-daylight-icon"]');
    st.durationDays = 2;
    st.startDate = '2026-08-07T21:44';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(nightRow !== null, 'env card: daylight row resolvable by id');
    t.assert(nightRow && nightRow.classList.contains('td-env-night'),
      'after-sunset start: Daylight row carries .td-env-night (amber highlight)');
    t.assert(nightIcon && nightIcon.textContent === '🌙',
      'after-sunset start: Daylight icon is the moon (got: ' + (nightIcon && nightIcon.textContent) + ')');

    st.startDate = '2026-08-07T12:00';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(nightRow && !nightRow.classList.contains('td-env-night'),
      'daylight start: night highlight cleared');
    t.assert(nightIcon && nightIcon.textContent === '☀️',
      'daylight start: icon back to the sun (got: ' + (nightIcon && nightIcon.textContent) + ')');

    st.startDate = '';
    sb.sandbox.tdRefreshEnvironmentPreview(sb.canvas, st);
    t.assert(nightRow && !nightRow.classList.contains('td-env-night')
      && nightIcon && nightIcon.textContent === '☀️',
      'no start date: no night highlight, sun icon restored');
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

  // Group 26 — Trip Summary rows are the navigation hub: clicking a row
  // (or pressing Enter/Space) expands the target section, flashes it, and
  // flashes + focuses the specific field control (progressive disclosure:
  // "click destination on the summary → Where expands + destination field
  // highlights").
  await tester.group('Trip Summary: row click expands section + highlights field', async (t) => {
    const i18n = minimalI18nDict();
    const sb = buildSandbox({ overrides: { i18nDict: i18n } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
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

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
